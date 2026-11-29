import { STAVY_PROJEKTU, type KodStavu } from '@/lib/stavyProjektu';

/**
 * MAPA PRŮBĚHU PROJEKTU (zadání 29. 11. 2026: „potřeboval bych u každého
 * projektu udělat nějaký grafický přehled. U každého klienta si nastavit
 * různý typ průběhu projektu. Tak nějak po bodech nějakou horizontální
 * mapu - progres").
 *
 * BODY SI POJMENUJE KAŽDÁ FIRMA PO SVÉM. Stavů je jedenáct a jsou psané pro
 * nás; „Dotočeno/stříháme" je přesné, ale jako bod na mapě je to šum. Firma
 * si proto stavy seskupí a pojmenuje: Audiotéka chce pět bodů, Jota tři,
 * u reklamy je cesta jiná úplně.
 *
 * MAPA SE POSOUVÁ SAMA (volba 29. 11. 2026: „ne, jen ukázat"). Nic se
 * neodškrtává - bod ví, které stavy do něj spadají, a podle stavu projektu
 * se pozná, kde se zrovna stojí. Stav se dál přehazuje stávající nabídkou.
 */

export type Milnik = {
  id: string;
  nazev: string;
  popis: string | null;
  poradi: number;
  /** Kódy stavů, které do bodu spadají. */
  stavy: string[];
};

export type BodMapy = {
  id: string;
  nazev: string;
  popis: string | null;
  /** hotovo = už se jím prošlo, ted = tady projekt stojí, ceka = teprve přijde. */
  stav: 'hotovo' | 'ted' | 'ceka';
  /** Názvy stavů v tomhle bodě - do bubliny, ať je vidět, co se za bodem skrývá. */
  stavy: string[];
};

/**
 * VÝCHOZÍ PRŮBĚH - natáčení a postprodukce audioknihy, jak ho popisuje
 * dokument „Cesta projektu" z 10. 9. 2026. Firma, která si body nenastavila,
 * dostane tenhle, takže mapu má každý projekt od prvního dne.
 */
export const VYCHOZI_MILNIKY: Omit<Milnik, 'id'>[] = [
  {
    nazev: 'Příprava',
    popis: 'Objednávka došla, projekt je založený a čeká na termíny s hercem.',
    poradi: 0,
    stavy: ['V_PRIPRAVE'] satisfies KodStavu[] as string[],
  },
  {
    nazev: 'Plánujeme',
    popis: 'Domlouvají se frekvence s herci.',
    poradi: 1,
    stavy: ['PLANUJEME'] satisfies KodStavu[] as string[],
  },
  {
    nazev: 'Natáčení',
    popis: 'Točí se ve studiu, někdy se už mezitím stříhá.',
    poradi: 2,
    stavy: ['NATACIME', 'NATACIME_STRIHAME'] satisfies KodStavu[] as string[],
  },
  {
    nazev: 'Střih',
    popis: 'S hercem je dotočeno a pracuje se na zvuku.',
    poradi: 3,
    stavy: ['DOTOCENO', 'DOTOCENO_STRIHAME'] satisfies KodStavu[] as string[],
  },
  {
    nazev: 'U klienta',
    popis: 'Všechny tracky jsou k poslechu a čeká se na připomínky.',
    poradi: 4,
    stavy: ['DOKONCENO_KE_SCHVALENI', 'CEKAME_NA_OPRAVY'] satisfies KodStavu[] as string[],
  },
  {
    nazev: 'Opravy',
    popis: 'Zapracovávají se připomínky klienta.',
    poradi: 5,
    stavy: ['OPRAVUJEME'] satisfies KodStavu[] as string[],
  },
  {
    nazev: 'Hotovo',
    popis: 'Schváleno a jde se fakturovat.',
    poradi: 6,
    stavy: ['SCHVALENO_K_FAKTURACI', 'VYFAKTUROVANO'] satisfies KodStavu[] as string[],
  },
];

/** Co přišlo z formuláře nebo z databáze, očištěné na použitelný tvar. */
export function ocistiMilniky(vstup: unknown): Omit<Milnik, 'id'>[] {
  if (!Array.isArray(vstup)) return [];
  const znameStavy = new Set(STAVY_PROJEKTU.map((s) => s.kod as string));
  const hotove: Omit<Milnik, 'id'>[] = [];
  for (const radek of vstup.slice(0, 20)) {
    if (!radek || typeof radek !== 'object') continue;
    const r = radek as Record<string, unknown>;
    const nazev = String(r.nazev ?? '').trim().slice(0, 60);
    if (!nazev) continue;
    const stavy = Array.isArray(r.stavy)
      ? Array.from(new Set(r.stavy.map((x) => String(x)).filter((x) => znameStavy.has(x))))
      : [];
    hotove.push({
      nazev,
      popis: String(r.popis ?? '').trim().slice(0, 300) || null,
      poradi: hotove.length,
      stavy,
    });
  }
  return hotove;
}

/** Název stavu podle kódu - do bubliny u bodu. */
function nazevStavu(kod: string): string {
  return STAVY_PROJEKTU.find((s) => s.kod === kod)?.nazev ?? kod;
}

/**
 * Mapa pro jeden projekt. Bod, do kterého spadá současný stav, je „ted";
 * co je před ním, je hotové. Když stav do žádného bodu nespadá (firma si ho
 * do průběhu nedala), nesvítí nic a všechno čeká - lhát o tom, kde projekt
 * stojí, je horší než přiznat, že to z téhle mapy nejde poznat.
 */
export function mapaProjektu(milniky: Milnik[], kodStavu: string | null): BodMapy[] {
  const serazene = milniky.slice().sort((a, b) => a.poradi - b.poradi);
  const kde = kodStavu ? serazene.findIndex((m) => m.stavy.includes(kodStavu)) : -1;

  return serazene.map((m, i) => ({
    id: m.id,
    nazev: m.nazev,
    popis: m.popis,
    stav: kde < 0 ? 'ceka' : i < kde ? 'hotovo' : i === kde ? 'ted' : 'ceka',
    stavy: m.stavy.map(nazevStavu),
  }));
}

/** Kolik procent cesty je za námi - do proužku pod mapou. */
export function hotovoProcent(body: BodMapy[]): number {
  if (body.length === 0) return 0;
  const hotovo = body.filter((b) => b.stav === 'hotovo').length;
  const ted = body.some((b) => b.stav === 'ted') ? 0.5 : 0;
  return Math.round(((hotovo + ted) / body.length) * 100);
}
