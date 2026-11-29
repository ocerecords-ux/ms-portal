import { randomBytes } from 'crypto';
import { prisma } from '@/lib/db';
import { zakladniAdresa } from '@/lib/aplikace';
import { ocistiNakup } from '@/lib/akce';
import {
  JINE,
  ocistiExtraTlacitka,
  ocistiPrijemce,
  sekcePanelu,
  tlacitkaPanelu,
  type HlaskaPrehled,
  type SekcePanelu,
} from '@/lib/akcePanel';
import { sendDosloEmail } from '@/lib/email';
import { jazykPodleEmailu } from '@/lib/jazykPrijemce';
import { notifyMany } from '@/lib/notifications';
import { posliPush } from '@/lib/pushServer';

/**
 * PANEL U STOLU - serverová část (zadání 29. 11. 2026: „jednoduchá tlačítka
 * na iPad, který bude stát u jídla a pití a když něco dojde, tak to může
 * libovolný člověk zmáčknout a dojde to vybraným osobám z týmu").
 *
 * KDO HLÁŠKY DOSTÁVÁ: zaškrtnutí lidé v kartě akce (29. 11. 2026: „dodělej
 * zaškrtávátka"). Dokud nikdo zaškrtnutý není, jdou hlášky všem, kdo mají
 * na kartě *Spravuje akce* - panel má fungovat i u akce, kde to nikdo
 * nenastavil.
 *
 * TŘI CESTY NARÁZ: mail, zvonek v portálu a upozornění do telefonu
 * (zadání 29. 11. 2026: „chci, ať se mi ukáže na mobilu přes web apku MS
 * portálu a když kliknu na notifikaci, tak se mi ukáže, co chybí").
 * Upozornění do telefonu chodí na zařízení, která si ho v portálu povolila;
 * kdo si ho nepovolil, dostane aspoň mail.
 *
 * PROČ TICHO NA DESET MINUT: u stolu stojí deset lidí a pivo dojde jednou.
 * Kdyby každé zmáčknutí poslalo mail, přišlo by jich deset a jedenáctý už
 * nikdo nečte. Hláška se zapíše vždycky, pošta odejde jednou za deset minut
 * na tutéž položku.
 */

/** Jak dlouho se na tutéž položku mlčí. */
const TICHO_MINUT = 10;

/** Vyrobí odkaz na panel, když ho akce ještě nemá. */
export async function zajistiPanelToken(akceId: string): Promise<string | null> {
  try {
    const akce = (await prisma.akce.findUnique({
      where: { id: akceId },
      select: { panelToken: true },
    })) as { panelToken: string | null } | null;
    if (!akce) return null;
    if (akce.panelToken) return akce.panelToken;

    const token = randomBytes(18).toString('base64url');
    await prisma.akce.update({ where: { id: akceId }, data: { panelToken: token } });
    return token;
  } catch (err) {
    console.error('Odkaz na panel se nepodařilo založit:', err);
    return null;
  }
}

/** Celá adresa pro iPad - tahle se dává do QR kódu. */
export function adresaPanelu(token: string): string {
  return `${zakladniAdresa()}/stul/${token}`;
}

export type { HlaskaPrehled };

export type PanelAkce = {
  id: string;
  nazev: string;
  /** Pití, jídlo, ostatní (29. 11. 2026) - prázdné části se nevracejí. */
  sekce: SekcePanelu[];
};

/** Co má iPad ukázat. Null = odkaz neplatí. */
export async function panelPodleTokenu(token: string): Promise<PanelAkce | null> {
  try {
    const akce = (await prisma.akce.findUnique({
      where: { panelToken: token },
      select: { id: true, nazev: true, nakup: true, panelExtra: true },
    })) as { id: string; nazev: string; nakup: unknown; panelExtra: unknown } | null;
    if (!akce) return null;
    return {
      id: akce.id,
      nazev: akce.nazev,
      sekce: sekcePanelu(ocistiNakup(akce.nakup), ocistiExtraTlacitka(akce.panelExtra)),
    };
  } catch (err) {
    console.error('Panel se nepodařilo načíst:', err);
    return null;
  }
}

type Prijemce = { id: string; email: string; name: string | null };

/**
 * Komu hlášky chodí: zaškrtnutí lidé, a dokud nikdo zaškrtnutý není, všichni,
 * kdo spravují akce, plus zakladatel té akce.
 */
async function prijemciHlasek(
  zalozilId: string | null,
  vybrani: string[],
): Promise<Prijemce[]> {
  const kde =
    vybrani.length > 0
      ? { active: true, id: { in: vybrani } }
      : {
          active: true,
          OR: [{ spravujeAkce: true }, ...(zalozilId ? [{ id: zalozilId }] : [])],
        };
  const lide = (await prisma.user.findMany({
    where: kde,
    select: { id: true, email: true, name: true },
  })) as { id: string; email: string | null; name: string | null }[];

  const hotovi: Prijemce[] = [];
  for (const l of lide) {
    if (!l.email) continue;
    if (hotovi.some((h) => h.id === l.id)) continue;
    hotovi.push({ id: l.id, email: l.email, name: l.name });
  }
  return hotovi;
}

export type VysledekHlasky =
  | { ok: true; polozka: string; poslano: boolean }
  | { ok: false; duvod: 'neplatny-odkaz' | 'neznama-polozka' | 'chyba' };

/**
 * Zmáčknuté tlačítko. Název se bere ze seznamu, ne z toho, co přišlo po
 * drátě - jinak by kdokoliv s odkazem posílal týmu libovolný text.
 */
export async function nahlasDosle(
  token: string,
  polozka: string,
  poznamka: string | null,
): Promise<VysledekHlasky> {
  try {
    const akce = (await prisma.akce.findUnique({
      where: { panelToken: token },
      select: {
        id: true,
        nazev: true,
        nakup: true,
        panelExtra: true,
        panelPrijemci: true,
        zalozilId: true,
      },
    })) as
      | {
          id: string;
          nazev: string;
          nakup: unknown;
          panelExtra: unknown;
          panelPrijemci: unknown;
          zalozilId: string | null;
        }
      | null;
    if (!akce) return { ok: false, duvod: 'neplatny-odkaz' };

    const nabidka = [
      ...tlacitkaPanelu(ocistiNakup(akce.nakup), ocistiExtraTlacitka(akce.panelExtra)),
      JINE,
    ];
    const vybrana = nabidka.find((t) => t.toLowerCase() === polozka.trim().toLowerCase());
    if (!vybrana) return { ok: false, duvod: 'neznama-polozka' };

    const text = vybrana === JINE ? (poznamka ?? '').trim().slice(0, 200) || null : null;

    // Mlčení na tutéž položku - viz komentář nahoře.
    const hranice = new Date(Date.now() - TICHO_MINUT * 60 * 1000);
    const nedavna = await prisma.hlaskaPanelu.findFirst({
      where: { akceId: akce.id, polozka: vybrana, poslanoAt: { gte: hranice } },
      select: { id: true },
    });
    const poslat = !nedavna;

    const ted = new Date();
    await prisma.hlaskaPanelu.create({
      data: {
        akceId: akce.id,
        polozka: vybrana,
        poznamka: text,
        poslanoAt: poslat ? ted : null,
      },
    });

    if (!poslat) return { ok: true, polozka: vybrana, poslano: false };

    const prijemci = await prijemciHlasek(akce.zalozilId, ocistiPrijemce(akce.panelPrijemci));
    const odkaz = `${zakladniAdresa()}/admin/akce?id=${encodeURIComponent(akce.id)}`;
    const nadpis = text ? `${vybrana}: ${text}` : vybrana;

    const vPortalu = `/admin/akce?id=${encodeURIComponent(akce.id)}`;
    await notifyMany(
      prijemci.map((p) => p.id),
      {
        kind: 'akce-doslo',
        title: `Došlo u stolu: ${nadpis}`,
        body: akce.nazev,
        url: vPortalu,
      },
    );

    // Do telefonu. Značka je společná pro celou akci, takže se na zamčené
    // obrazovce nekupí sloupec hlášek - poslední přepíše předchozí.
    await posliPush(
      prijemci.map((p) => p.id),
      {
        titulek: `Došlo: ${nadpis}`,
        text: akce.nazev,
        odkaz: vPortalu,
        znacka: `akce-doslo-${akce.id}`,
      },
    );

    for (const p of prijemci) {
      try {
        await sendDosloEmail({
          to: p.email,
          jmenoPrijemce: p.name,
          nazevAkce: akce.nazev,
          polozka: vybrana,
          poznamka: text,
          kdy: ted,
          odkaz,
          jazyk: await jazykPodleEmailu(p.email),
        });
      } catch (err) {
        console.error('Hlášku se nepodařilo odeslat na', p.email, err);
      }
    }

    return { ok: true, polozka: vybrana, poslano: true };
  } catch (err) {
    console.error('Hlášku z panelu se nepodařilo zpracovat:', err);
    return { ok: false, duvod: 'chyba' };
  }
}

/** Posledních pár hlášek do administrace. */
export async function hlaskyAkce(akceId: string, kolik = 20): Promise<HlaskaPrehled[]> {
  try {
    const radky = (await prisma.hlaskaPanelu.findMany({
      where: { akceId },
      orderBy: { createdAt: 'desc' },
      take: kolik,
      select: {
        id: true,
        polozka: true,
        poznamka: true,
        createdAt: true,
        vyrizenoAt: true,
      },
    })) as {
      id: string;
      polozka: string;
      poznamka: string | null;
      createdAt: Date;
      vyrizenoAt: Date | null;
    }[];
    return radky.map((r) => ({
      id: r.id,
      polozka: r.polozka,
      poznamka: r.poznamka,
      kdy: r.createdAt.toISOString(),
      vyrizeno: Boolean(r.vyrizenoAt),
    }));
  } catch (err) {
    console.error('Hlášky se nepodařilo načíst:', err);
    return [];
  }
}
