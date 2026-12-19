import type { WorkType } from '@prisma/client';
import { prisma } from '@/lib/db';
import { notify } from '@/lib/notifications';
import { posliPush } from '@/lib/pushServer';
import { jeReklamaPodleMeta, nactiCiselnikReklam } from '@/lib/reklamniProjektServer';

/**
 * NABÍDKA VÝKAZU PO SKONČENÉ PRÁCI (zadání 20. 9. 2026: „nastavit to
 * nabídnutí výkazu zvukařům po skončené frekvenci… nabídnout by to mělo
 * 5 min. před skončením… objeví se to ve zvonečku a ve výkazech + notifikace
 * do aplikace na mobilu, žádný mail").
 *
 * Z kalendáře se berou:
 *  - potvrzené frekvence z nabídky, kde je zvukař doplněný,
 *  - ručně zapsané natáčení, střih a casting se zvukařem.
 *
 * Návrh vznikne 5 minut PŘED koncem - zvukař tak má výkaz po ruce, ještě než
 * vstane od pultu. Jeden zdroj = jeden návrh (`zdroj` je unikátní na
 * uživatele), takže opakované spuštění nic nezdvojí a zapsaný ani odmítnutý
 * návrh se znovu nenabídne.
 *
 * Produkce s tím nemá nic společného (zadání) - je to čistě mezi kalendářem
 * a zvukařem.
 */

/** Kolik minut před koncem práce se výkaz nabídne. */
export const NABIDNOUT_MINUT_PRED_KONCEM = 5;

/**
 * Od kdy se nabízí. Starší práci nikdo dohledávat nechce (zadání: „můžeš to
 * nabízet od zítra"), a bez téhle hranice by se po nasazení vysypaly stovky
 * návrhů za celou historii kalendáře.
 */
export const NABIZET_OD = new Date('2026-09-21T00:00:00.000Z');

/**
 * Druh práce ve výkazu podle události v kalendáři. Casting bez projektu jde
 * jako „Ostatní" - projekt je u výkazu povinný všude jinde a u castingu se
 * projekt nezadává (20. 9. 2026).
 */
function druhPrace(kind: string, maProjekt: boolean): 'RECORDING' | 'EDITING' | 'OTHER' {
  if (kind === 'STRIH') return 'EDITING';
  if (kind === 'CASTING') return maProjekt ? 'RECORDING' : 'OTHER';
  return 'RECORDING';
}

export type NavrhProZvukare = {
  id: string;
  start: string;
  end: string;
  /**
   * Cely vycet, ne jen tri hodnoty: v databazi je sloupec typu WorkType
   * a od 30. 9. 2026 v nem muze byt i REPAIRS. Navrh z kalendare opravu
   * nikdy nevyrobi (pretaceni se do kalendare nezapisuje), ale typ ma
   * odpovidat tomu, co ze sloupce muze prijit.
   */
  workType: WorkType;
  caflouProjectId: string | null;
  projectName: string | null;
  studioName: string | null;
  actorName: string | null;
};

function hraniceCasu(ted: Date): Date {
  return new Date(ted.getTime() + NABIDNOUT_MINUT_PRED_KONCEM * 60000);
}

/**
 * Projde kalendář a doplní chybějící návrhy. Vrací nově založené - o těch se
 * dává vědět. Dá se pustit pro jednoho zvukaře (otevřel si Výkazy) i pro
 * všechny (úloha každých 5 minut).
 */
export async function pripravNavrhy(userId?: string): Promise<{ nove: number; ids: string[] }> {
  const ted = new Date();
  const doKdy = hraniceCasu(ted);
  const cas = { start: { gte: NABIZET_OD }, end: { lte: doKdy } };

  const [sloty, bloky] = await Promise.all([
    prisma.recordingSlot.findMany({
      where: {
        state: 'CONFIRMED',
        zvukarUserId: userId ? userId : { not: null },
        ...cas,
      },
      select: {
        id: true,
        start: true,
        end: true,
        zvukarUserId: true,
        studio: { select: { shortName: true, name: true } },
        request: { select: { projectName: true, actorName: true, caflouProjectId: true } },
      },
      take: 500,
    }),
    prisma.studioBlock.findMany({
      where: {
        kind: { in: ['NATACENI', 'STRIH', 'CASTING'] },
        zvukarUserId: userId ? userId : { not: null },
        ...cas,
      },
      select: {
        id: true,
        kind: true,
        start: true,
        end: true,
        zvukarUserId: true,
        caflouProjectId: true,
        projectName: true,
        actorName: true,
        studio: { select: { shortName: true, name: true } },
      },
      take: 500,
    }),
  ]);

  const kratce = (s: { shortName: string | null; name: string } | null) =>
    s ? (s.shortName ?? s.name.split(' - ').pop() ?? s.name).trim() : null;

  const navrhy = [
    ...sloty.map((s) => ({
      userId: s.zvukarUserId!,
      zdroj: `slot:${s.id}`,
      start: s.start,
      end: s.end,
      workType: 'RECORDING' as const,
      caflouProjectId: s.request.caflouProjectId ?? null,
      projectName: s.request.projectName ?? null,
      studioName: kratce(s.studio),
      actorName: s.request.actorName ?? null,
    })),
    ...bloky.map((b) => ({
      userId: b.zvukarUserId!,
      zdroj: `blok:${b.id}`,
      start: b.start,
      end: b.end,
      workType: druhPrace(b.kind, Boolean(b.projectName || b.caflouProjectId)),
      caflouProjectId: b.caflouProjectId,
      projectName: b.projectName,
      studioName: kratce(b.studio),
      actorName: b.actorName,
    })),
  ];

  /**
   * ZVUKAŘ, KTERÝ UŽ V PORTÁLU NENÍ (19. 12. 2026). V kalendáři zůstaly
   * termíny se zapsaným zvukařem, jehož účet mezitím zmizel. Návrh výkazu se
   * u nich pokaždé pokusil založit, pokaždé spadl na cizí klíč a úloha každých
   * pět minut psala do logu chybu, ve které se pak ztrácelo všechno ostatní.
   * Účty se proto ověří jedním dotazem a termíny po smazaných lidech se tiše
   * přeskočí - není komu návrh nabídnout.
   */
  const komu = Array.from(new Set(navrhy.map((n) => n.userId).filter(Boolean)));
  const ucty = komu.length
    ? await prisma.user.findMany({ where: { id: { in: komu } }, select: { id: true } })
    : [];
  const existuji = new Set(ucty.map((u) => u.id));

  const ids: string[] = [];
  for (const n of navrhy) {
    if (!existuji.has(n.userId)) continue;
    try {
      // Uz existujici navrh se nepřepisuje - zvukar uz ho treba odmitl nebo
      // si v nem opravil cas.
      const uz = await prisma.navrhVykazu.findUnique({
        where: { userId_zdroj: { userId: n.userId, zdroj: n.zdroj } },
        select: { id: true },
      });
      if (uz) continue;
      const vytvoreny = await prisma.navrhVykazu.create({ data: n, select: { id: true } });
      ids.push(vytvoreny.id);
    } catch (err) {
      console.error('Návrh výkazu se nepodařilo založit:', err);
    }
  }

  return { nove: ids.length, ids };
}

/** Čekající návrhy jednoho zvukaře, od nejnovějšího. */
export async function nactiNavrhy(userId: string): Promise<NavrhProZvukare[]> {
  try {
    const radky = await prisma.navrhVykazu.findMany({
      where: { userId, stav: 'CEKA' },
      orderBy: { start: 'desc' },
      take: 50,
    });

    /**
     * JEN AUDIOKNIHY (zadání 19. 11. 2026: „u Petera nenabízej zapsat výkaz
     * u reklam. Nech to jen u audioknih"). Zaškrtávátko na kartě uživatele,
     * ne jméno v kódu; kdo ho nemá, vidí návrhy jako dřív.
     */
    const jenKnihy =
      (
        await prisma.user
          .findUnique({ where: { id: userId }, select: { vykazyJenAudioknihy: true } })
          .catch(() => null)
      )?.vykazyJenAudioknihy ?? false;
    let vybrane = radky;
    if (jenKnihy) {
      const idProjektu = Array.from(
        new Set(radky.map((n) => n.caflouProjectId).filter((x): x is string => !!x)),
      );
      const [projekty, ciselnik] = await Promise.all([
        idProjektu.length > 0
          ? prisma.projectMeta
              .findMany({
                where: { caflouProjectId: { in: idProjektu } },
                select: {
                  caflouProjectId: true,
                  projectType: true,
                  company: { select: { dealsAds: true, dealsAudiobooks: true } },
                },
              })
              .catch(() => [])
          : Promise.resolve([]),
        nactiCiselnikReklam(),
      ]);
      const reklamy = new Set(
        projekty.filter((p) => jeReklamaPodleMeta(p, ciselnik)).map((p) => p.caflouProjectId),
      );
      // Práce bez projektu (casting) zůstává - není to reklama, jen ještě
      // nikdo nevybral, ke které knize patří.
      vybrane = radky.filter((n) => !n.caflouProjectId || !reklamy.has(n.caflouProjectId));
    }

    return vybrane.map((n) => ({
      id: n.id,
      start: n.start.toISOString(),
      end: n.end.toISOString(),
      workType: n.workType,
      caflouProjectId: n.caflouProjectId,
      projectName: n.projectName,
      studioName: n.studioName,
      actorName: n.actorName,
    }));
  } catch (err) {
    console.error('Návrhy výkazů se nepodařilo načíst:', err);
    return [];
  }
}

const PRAHA = 'Europe/Prague';

function kdy(start: Date, end: Date): string {
  const den = new Intl.DateTimeFormat('cs-CZ', {
    timeZone: PRAHA,
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
  }).format(start);
  const cas = (d: Date) =>
    new Intl.DateTimeFormat('cs-CZ', { timeZone: PRAHA, hour: 'numeric', minute: '2-digit' }).format(d);
  return `${den} ${cas(start)}–${cas(end)}`;
}

/**
 * Dá zvukařům vědět o návrzích, o kterých ještě nevědí: zvoneček v portálu
 * a upozornění do telefonu. ŽÁDNÝ E-MAIL (zadání 20. 9. 2026).
 */
export async function oznamNavrhy(): Promise<{ oznameno: number }> {
  let oznameno = 0;
  try {
    const cekajici = await prisma.navrhVykazu.findMany({
      where: { stav: 'CEKA', oznamenoAt: null },
      orderBy: { start: 'asc' },
      take: 200,
    });
    if (cekajici.length === 0) return { oznameno: 0 };

    // Po zvukarich - kdyz skonci dve veci naraz, prijde jedno upozorneni.
    const podleZvukare = new Map<string, typeof cekajici>();
    for (const n of cekajici) {
      const seznam = podleZvukare.get(n.userId) ?? [];
      seznam.push(n);
      podleZvukare.set(n.userId, seznam);
    }

    for (const [userId, seznam] of podleZvukare) {
      const prvni = seznam[0];
      const nazev = prvni.projectName ?? prvni.actorName ?? (prvni.workType === 'EDITING' ? 'Střih' : 'Natáčení');
      const titulek = seznam.length === 1 ? 'Přidejte si výkaz' : `Přidejte si výkaz (${seznam.length}×)`;
      const text =
        seznam.length === 1
          ? `${nazev} · ${kdy(prvni.start, prvni.end)}${prvni.studioName ? ` · ${prvni.studioName}` : ''}`
          : `${nazev} a další · ${kdy(prvni.start, prvni.end)}`;

      await notify({ userId, kind: 'vykaz-navrh', title: titulek, body: text, url: '/vykazy' });
      await posliPush([userId], {
        titulek,
        text,
        odkaz: '/vykazy',
        // Nova nabidka prepise tu predchozi, at se na zamcene obrazovce
        // nekupi sloupec upozorneni.
        znacka: 'vykaz-navrh',
      });
      await prisma.navrhVykazu.updateMany({
        where: { id: { in: seznam.map((n) => n.id) } },
        data: { oznamenoAt: new Date() },
      });
      oznameno += seznam.length;
    }
  } catch (err) {
    console.error('Upozornění na návrhy výkazů selhalo:', err);
  }
  return { oznameno };
}

/** Celý běh úlohy: doplnit návrhy a dát o nich vědět. */
export async function zpracujNavrhyVykazu(): Promise<{ nove: number; oznameno: number }> {
  const { nove } = await pripravNavrhy();
  const { oznameno } = await oznamNavrhy();
  return { nove, oznameno };
}
