import { prisma } from '@/lib/db';
import { brunoNapisSoukrome } from '@/lib/brunoOznameni';
import { druhDatumu, rozhodneDatum } from '@/lib/datumProjektu';
import { nazevTypuAudioknihy } from '@/lib/priceList';
import { anthropicHlavicky, MODEL_VYCHOZI } from '@/lib/anthropic';

/**
 * BRUNO HLÍDÁ (zadání 29. 11. 2026: „potřebovali bychom z Bruna udělat
 * takového asistenta, který by hlídal spoustu věcí… a hlídá věci").
 *
 * ČTYŘI RODINY KONTROL:
 *   1. termíny projektů  - blíží se datum vydání a projekt není hotový
 *   2. doklady a faktury - po splatnosti, nebo hotový projekt bez faktury
 *   3. díry v datech     - projekt bez manažera, bez herce, bez data vydání,
 *                          a dokončení naplánované až po vydání
 *   4. vlastní hlídky    - co mu kdo řekl, ať hlídá (BrunoHlidka)
 *
 * KAŽDÝ NÁLEZ JEN JEDNOU (`BrunoNalez`). Hlídka běží každou čtvrthodinu
 * a faktura po splatnosti je po splatnosti pořád; bez záznamu by Bruno hlásil
 * totéž donekonečna a nikdo by ho po druhém dni nečetl. Klíč je druh a to,
 * čeho se to týká. Když nález pomine (faktura zaplacená, tracklist doplněný),
 * zavře se - a kdyby se to pokazilo znovu, ohlásí se to znovu.
 *
 * KOMU TO PÍŠE: lidem, kteří ho smějí učit (příznak `uciBruna`). Je to týž
 * okruh - kdo Brunovi říká, jak co dělat, ten chce vědět, co našel.
 *
 * HLÁSÍ SE HNED (volba 29. 11. 2026: „všechno hned"), ne v ranním souhrnu.
 */

/** Kolik dní dopředu se ozývá u termínu. */
const DNI_PRED_TERMINEM = 3;
/** Kolik nálezů se nejvýš ohlásí v jednom běhu - ať to není zeď textu. */
const STROP_BEHU = 12;

type Nalez = {
  klic: string;
  druh: string;
  text: string;
  odkaz?: string | null;
  caflouProjectId?: string | null;
};

const DEN = 24 * 60 * 60 * 1000;

function dnu(od: Date, do_: Date): number {
  return Math.round((do_.getTime() - od.getTime()) / DEN);
}

function datum(d: Date): string {
  return d.toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' });
}

/* ------------------------------------------------------------------ *
 * 1. TERMÍNY PROJEKTŮ
 * ------------------------------------------------------------------ */

async function terminyProjektu(ted: Date): Promise<Nalez[]> {
  const hranice = new Date(ted.getTime() + DNI_PRED_TERMINEM * DEN);
  /**
   * HLÍDÁ SE TO DATUM, KTERÉ U TYPU PLATÍ (oprava 2. 12. 2026). Do teď se
   * koukalo jen na `releaseDate`, takže reklamy - které žádné vydání nemají -
   * neuhlídal Bruno vůbec. Teď u audioknihy vydání, u ostatních dokončení;
   * jedno pravidlo pro celý portál leží v lib/datumProjektu.ts.
   */
  const [typAudioknihy, projekty] = await Promise.all([
    nazevTypuAudioknihy(),
    prisma.projectMeta.findMany({
      where: {
        finished: false,
        OR: [{ releaseDate: { not: null, lte: hranice } }, { endDate: { not: null, lte: hranice } }],
      },
      select: {
        caflouProjectId: true,
        name: true,
        projectType: true,
        releaseDate: true,
        endDate: true,
      },
      take: 50,
    }) as Promise<
      {
        caflouProjectId: string;
        name: string | null;
        projectType: string | null;
        releaseDate: Date | null;
        endDate: Date | null;
      }[]
    >,
  ]);

  return projekty
    .map((p) => ({ p, datum: rozhodneDatum(p, typAudioknihy) }))
    .filter((x) => x.datum !== null && x.datum.getTime() <= hranice.getTime())
    .map(({ p, datum: termin }) => {
      const kolik = dnu(ted, termin as Date);
      const vydava = druhDatumu(p.projectType, typAudioknihy) === 'vydani';
      const kdy =
        kolik < 0
          ? `termín byl ${datum(termin as Date)}`
          : kolik === 0
            ? vydava
              ? 'vychází dnes'
              : 'má být hotový dnes'
            : `${vydava ? 'vychází' : 'má být hotový'} za ${kolik} ${
                kolik === 1 ? 'den' : 'dny'
              } (${datum(termin as Date)})`;
      return {
        klic: `termin:${p.caflouProjectId}`,
        druh: 'Termín',
        text: `${p.name || 'Projekt'} ${kdy} a pořád není hotový.`,
        odkaz: `/projekty/${p.caflouProjectId}`,
        caflouProjectId: p.caflouProjectId,
      };
    });
}

/* ------------------------------------------------------------------ *
 * 2. DOKLADY A FAKTURY
 * ------------------------------------------------------------------ */

async function faktury(ted: Date): Promise<Nalez[]> {
  const poSplatnosti = (await prisma.invoice.findMany({
    where: { paidAt: null, dueDate: { not: null, lt: ted } },
    select: { id: true, number: true, dueDate: true, projectName: true },
    orderBy: [{ dueDate: 'asc' }],
    take: 30,
  })) as { id: string; number: string; dueDate: Date | null; projectName: string | null }[];

  const nalezy: Nalez[] = poSplatnosti.map((f) => ({
    klic: `faktura-po-splatnosti:${f.id}`,
    druh: 'Faktura',
    text: `Faktura ${f.number}${f.projectName ? ` (${f.projectName})` : ''} je po splatnosti — byla splatná ${f.dueDate ? datum(f.dueDate) : 'dřív'}.`,
    odkaz: '/admin/doklady',
  }));

  // Hotový projekt, ke kterému nestojí žádná faktura.
  const hotove = (await prisma.projectMeta.findMany({
    where: { finished: true, updatedAt: { gte: new Date(ted.getTime() - 60 * DEN) } },
    select: { caflouProjectId: true, name: true },
    take: 80,
  })) as { caflouProjectId: string; name: string | null }[];

  if (hotove.length > 0) {
    const sFakturou = (await prisma.invoice.findMany({
      where: { caflouProjectId: { in: hotove.map((p) => p.caflouProjectId) } },
      select: { caflouProjectId: true },
    })) as { caflouProjectId: string | null }[];
    const maji = new Set(sFakturou.map((f) => f.caflouProjectId));
    for (const p of hotove) {
      if (maji.has(p.caflouProjectId)) continue;
      nalezy.push({
        klic: `bez-faktury:${p.caflouProjectId}`,
        druh: 'Faktura',
        text: `${p.name || 'Projekt'} je hotový, ale nestojí k němu žádná faktura.`,
        odkaz: `/projekty/${p.caflouProjectId}`,
        caflouProjectId: p.caflouProjectId,
      });
    }
  }

  return nalezy;
}

/* ------------------------------------------------------------------ *
 * 3. DÍRY V DATECH PROJEKTU
 * ------------------------------------------------------------------ */

async function diry(): Promise<Nalez[]> {
  const [typAudioknihy, projekty] = (await Promise.all([
    nazevTypuAudioknihy(),
    prisma.projectMeta.findMany({
      where: { finished: false },
      select: {
        caflouProjectId: true,
        name: true,
        managerUserId: true,
        projectType: true,
        releaseDate: true,
        endDate: true,
        herci: { select: { id: true } },
      },
      take: 150,
    }),
  ])) as [string | null, {
    caflouProjectId: string;
    name: string | null;
    managerUserId: string | null;
    projectType: string | null;
    releaseDate: Date | null;
    endDate: Date | null;
    herci: { id: string }[];
  }[]];

  const nalezy: Nalez[] = [];
  for (const p of projekty) {
    /**
     * DOKONČENÍ PO VYDÁNÍ (pravidlo 30. 11. 2026). Nové se takhle uložit
     * nedá, ale starší projekty tu dvojici mají z dřívějška - a nikdo si jí
     * nevšimne, dokud na ni neupozorní.
     */
    if (p.endDate && p.releaseDate && p.endDate.getTime() > p.releaseDate.getTime()) {
      nalezy.push({
        klic: `terminy:${p.caflouProjectId}`,
        druh: 'Termíny',
        text: `${p.name || 'Projekt'} má dokončení ${datum(p.endDate)}, ale vydání už ${datum(p.releaseDate)}.`,
        odkaz: `/projekty/${p.caflouProjectId}`,
        caflouProjectId: p.caflouProjectId,
      });
    }

    const chybi: string[] = [];
    if (!p.managerUserId) chybi.push('manažer');
    if (p.herci.length === 0) chybi.push('herec');
    /**
     * CHCE SE TO DATUM, KTERÉ U TYPU PLATÍ (oprava 2. 12. 2026: „a Bruno tím
     * pádem nemůže řvát, že nemáme datum vydání"). U reklamy žádné vydání
     * není, takže Bruno hlídá dokončení; u audioknihy naopak.
     */
    if (druhDatumu(p.projectType, typAudioknihy) === 'vydani') {
      if (!p.releaseDate) chybi.push('datum vydání');
    } else if (!p.endDate) {
      chybi.push('datum dokončení');
    }
    if (chybi.length === 0) continue;
    nalezy.push({
      // Klíč nese i to, co chybí - když se doplní manažer a zůstane herec,
      // je to jiný nález a ohlásí se znovu.
      klic: `diry:${p.caflouProjectId}:${chybi.join('-')}`,
      druh: 'Chybí údaj',
      text: `${p.name || 'Projekt'} nemá vyplněno: ${chybi.join(', ')}.`,
      odkaz: `/projekty/${p.caflouProjectId}`,
      caflouProjectId: p.caflouProjectId,
    });
  }
  return nalezy;
}

/* ------------------------------------------------------------------ *
 * 4. VLASTNÍ HLÍDKY
 * ------------------------------------------------------------------ */

async function vlastni(ted: Date): Promise<Nalez[]> {
  const hlidky = (await prisma.brunoHlidka.findMany({
    where: { splnenoAt: null },
    select: { id: true, text: true, doKdy: true, caflouProjectId: true, kdoJmeno: true },
    take: 50,
  })) as {
    id: string;
    text: string;
    doKdy: Date | null;
    caflouProjectId: string | null;
    kdoJmeno: string | null;
  }[];

  return hlidky
    .filter((h) => !h.doKdy || h.doKdy.getTime() <= ted.getTime() + DEN)
    .map((h) => ({
      klic: `hlidka:${h.id}`,
      druh: 'Hlídka',
      text: `${h.text}${h.doKdy ? ` (termín ${datum(h.doKdy)})` : ''}${h.kdoJmeno ? ` — zadal ${h.kdoJmeno}` : ''}`,
      odkaz: h.caflouProjectId ? `/projekty/${h.caflouProjectId}` : '/admin/bruno',
      caflouProjectId: h.caflouProjectId,
    }));
}

/* ------------------------------------------------------------------ *
 * BĚH
 * ------------------------------------------------------------------ */

/** Komu nálezy chodí: kdo smí Bruna učit. */
async function komuHlasit(): Promise<{ id: string; name: string | null }[]> {
  const lide = (await prisma.user.findMany({
    where: { active: true, OR: [{ uciBruna: true }, { superadmin: true }] },
    select: { id: true, name: true },
    take: 20,
  })) as { id: string; name: string | null }[];
  return lide;
}

/**
 * MLUVÍ BRUNO VŮBEC? (oprava 7. 12. 2026.)
 *
 * Anthropic vyřadil 30. 11. 2026 model, kterým portál mluvil, a od té chvíle
 * dostával Bruno na každou zprávu 404. Vypadalo to ale úplně stejně jako
 * když se nemá k čemu vyjádřit — mlčel. Týden si toho nikdo nevšiml, až to
 * padlo jako „Bruno nám nějak spí".
 *
 * Nestačí tedy, aby se chyba zapsala do logu: musí se ozvat tam, kam se lidi
 * dívají. Hlídka proto jednou za čtvrthodinu pošle modelu jedno slovo. Když
 * se to nepovede, je z toho normální nález jako každý jiný — ohlásí se
 * jednou a zavře se sám, jakmile to zase jede.
 *
 * Stojí to jeden token za čtvrthodinu, což je proti týdnu hluchého Bruna nic.
 */
async function mluviBrunoVubec(): Promise<Nalez[]> {
  const klic = process.env.ANTHROPIC_API_KEY;
  if (!klic) {
    return [
      {
        klic: 'bruno-nema-klic',
        druh: 'bruno-nemluvi',
        text: 'Bruno nemá klíč k API (ANTHROPIC_API_KEY), takže neodpoví na nic. Nastavuje se na Vercelu.',
        odkaz: '/admin/bruno',
      },
    ];
  }

  try {
    const odpoved = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: anthropicHlavicky(klic),
      body: JSON.stringify({
        model: process.env.BRUNO_MODEL || MODEL_VYCHOZI,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'ok' }],
      }),
    });
    // Došlý kredit i vyřazený model vrací chybu; 429 je přetížení, ne porucha.
    if (odpoved.ok || odpoved.status === 429) return [];

    const proc = await odpoved.text().catch(() => '');
    return [
      {
        klic: `bruno-nemluvi:${odpoved.status}`,
        druh: 'bruno-nemluvi',
        text: `Bruno se nedovolá k API (${odpoved.status}). ${proc.slice(0, 200)}`,
        odkaz: '/admin/bruno',
      },
    ];
  } catch (err: unknown) {
    console.error('Kontrola Brunova spojení selhala:', err);
    // Spadlá síť není porucha Bruna - mlčky se to zkusí za čtvrt hodiny.
    return [];
  }
}

export async function obejdiHlidky(): Promise<{
  nalezeno: number;
  nove: number;
  zavreno: number;
}> {
  const ted = new Date();

  const vsechny = [
    ...(await terminyProjektu(ted).catch(() => [] as Nalez[])),
    ...(await faktury(ted).catch(() => [] as Nalez[])),
    ...(await diry().catch(() => [] as Nalez[])),
    ...(await vlastni(ted).catch(() => [] as Nalez[])),
    ...(await mluviBrunoVubec().catch(() => [] as Nalez[])),
  ];
  const ziveKlice = new Set(vsechny.map((n) => n.klic));

  // Co pominulo, zavřeme - a kdyby se to pokazilo znovu, ohlásí se znovu.
  const otevrene = (await prisma.brunoNalez.findMany({
    where: { pominulAt: null },
    select: { id: true, klic: true },
  })) as { id: string; klic: string }[];
  let zavreno = 0;
  for (const o of otevrene) {
    if (ziveKlice.has(o.klic)) continue;
    await prisma.brunoNalez
      .update({ where: { id: o.id }, data: { pominulAt: ted } })
      .then(() => {
        zavreno += 1;
      })
      .catch(() => null);
  }

  const uzOtevrene = new Set(otevrene.map((o) => o.klic));
  const nove = vsechny.filter((n) => !uzOtevrene.has(n.klic));

  if (nove.length === 0) return { nalezeno: vsechny.length, nove: 0, zavreno };

  for (const n of nove) {
    await prisma.brunoNalez
      .upsert({
        where: { klic: n.klic },
        create: {
          klic: n.klic,
          druh: n.druh,
          text: n.text,
          odkaz: n.odkaz ?? null,
          caflouProjectId: n.caflouProjectId ?? null,
          nahlasenoAt: ted,
        },
        update: { pominulAt: null, text: n.text, nahlasenoAt: ted },
      })
      .catch((err) => console.error('Bruno: nález se nepodařilo uložit:', err));
  }

  const kProjeti = nove.slice(0, STROP_BEHU);
  const zprava = [
    kProjeti.length === 1 ? 'Něco jsem našel:' : `Našel jsem ${kProjeti.length} věcí:`,
    '',
    ...kProjeti.map((n) => `• **${n.druh}** — ${n.text}${n.odkaz ? ` (${n.odkaz})` : ''}`),
    nove.length > kProjeti.length
      ? `\nA ještě ${nove.length - kProjeti.length} dalších, ty napíšu příště.`
      : '',
  ]
    .filter((r) => r !== '')
    .join('\n');

  for (const clovek of await komuHlasit()) {
    await brunoNapisSoukrome(clovek.id, zprava).catch(() => null);
  }

  return { nalezeno: vsechny.length, nove: nove.length, zavreno };
}
