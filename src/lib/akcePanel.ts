import { type PolozkaNakupu } from '@/lib/akce';

/**
 * PANEL U STOLU (zadání 29. 11. 2026: „jednoduchá tlačítka na iPad, který
 * bude stát u jídla a pití a když něco dojde, tak to může libovolný člověk
 * zmáčknout a dojde to vybraným osobám z týmu").
 *
 * TLAČÍTKA SE NEPÍŠÍ ZNOVU, SKLÁDAJÍ SE ZE SEZNAMU NÁKUPU - ale ve
 * skupinách (zadání: „jo ale zjednodušeně u jídla, ať tam není milion
 * položek. Třeba sladkosti bych napsal jednoduše jako Dezerty"). Nákup má
 * klidně třicet řádků; na iPadu u stolu nikdo nehledá mezi „Cukroví",
 * „Vánočka" a „Dortíky" - zmáčkne Dezerty.
 *
 * Co se do žádné skupiny netrefí, zůstane pod svým jménem. Ubytování se
 * vynechává - hotel u stolu nedojde.
 */

type Skupina = { nazev: string; slova: string[] };

/**
 * Pořadí je pořadí na iPadu: nejdřív pití, pak jídlo, nakonec věci kolem
 * stolu. Slova jsou kmeny bez háčků, hledá se v nich podřetězec - stejná
 * logika jako u odhadů v lib/akce.ts.
 */
const SKUPINY: Skupina[] = [
  { nazev: 'Pivo', slova: ['piv', 'beer'] },
  { nazev: 'Víno', slova: ['vin', 'wine', 'sekt', 'prosecco', 'bublink', 'champagne'] },
  {
    nazev: 'Tvrdý alkohol',
    slova: ['whiskey', 'whisky', 'rum', 'gin', 'vodka', 'tequila', 'destilat', 'palenk', 'slivovic', 'becherovka', 'likér', 'liker'],
  },
  { nazev: 'Nealko', slova: ['nealko', 'limo', 'kofol', 'cola', 'dzus', 'juice', 'vod', 'mineralk'] },
  { nazev: 'Káva a čaj', slova: ['kav', 'coffee', 'caj', 'tea'] },
  { nazev: 'Led', slova: ['led', 'ice'] },
  { nazev: 'Chlebíčky', slova: ['chlebic', 'jednohub', 'canape'] },
  { nazev: 'Uzeniny', slova: ['sunk', 'salam', 'uzenin', 'prosciutto', 'slanin', 'klobas', 'parek', 'parky', 'spekac'] },
  { nazev: 'Sýry', slova: ['syr', 'cheese', 'hermelin', 'eidam'] },
  { nazev: 'Maso', slova: ['maso', 'steak', 'gril', 'kure', 'veprov', 'hovez', 'ryb', 'losos', 'kapr'] },
  { nazev: 'Pečivo', slova: ['peciv', 'chleb', 'rohlik', 'baget', 'housk'] },
  { nazev: 'Přílohy', slova: ['brambor', 'hranolk', 'ryze', 'testovin'] },
  { nazev: 'Zelenina a ovoce', slova: ['salat', 'zelenin', 'okurk', 'rajc', 'paprik', 'ovoc', 'jablk', 'hrozn'] },
  { nazev: 'Slané', slova: ['chips', 'orisk', 'tycink', 'slan', 'popcorn', 'krekr'] },
  { nazev: 'Dezerty', slova: ['dezert', 'zakus', 'dort', 'kolac', 'cukrovi', 'sladk', 'bonbon', 'cokolad', 'vanock'] },
  { nazev: 'Dipy a omáčky', slova: ['dip', 'omack', 'kecup', 'tatark', 'horcic'] },
  { nazev: 'Polévka', slova: ['polevk'] },
  { nazev: 'Ubrousky', slova: ['ubrous', 'servitk'] },
  { nazev: 'Nádobí', slova: ['kelim', 'sklenic', 'talir', 'pribor', 'brcka'] },
];

/** Co u stolu nedojde - hotel se nedoplňuje přinesením bedny. */
const MIMO_STUL = ['pokoj', 'ubytovan', 'hotel', 'postel', 'nocleh'];

function bezHacku(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Do jaké skupiny položka patří. Null = patří k stolu, ale skupinu nemá. */
export function skupinaPolozky(nazev: string): string | null {
  const text = bezHacku(nazev);
  if (!text) return null;
  for (const s of SKUPINY) {
    if (s.slova.some((slovo) => text.includes(slovo))) return s.nazev;
  }
  return null;
}

/** Patří položka vůbec na stůl? */
export function patriNaStul(nazev: string): boolean {
  const text = bezHacku(nazev);
  return !MIMO_STUL.some((slovo) => text.includes(slovo));
}

/** Tlačítka navíc, jak je pořadatel napsal - jedno na řádek. */
export function ocistiExtraTlacitka(vstup: unknown): string[] {
  const radky = Array.isArray(vstup)
    ? vstup
    : typeof vstup === 'string'
      ? vstup.split('\n')
      : [];
  const hotove: string[] = [];
  for (const radek of radky.slice(0, 40)) {
    const nazev = String(radek ?? '').trim().slice(0, 40);
    if (!nazev) continue;
    if (hotove.some((h) => h.toLowerCase() === nazev.toLowerCase())) continue;
    hotove.push(nazev);
  }
  return hotove;
}

/**
 * Seznam tlačítek pro iPad: skupiny ze seznamu nákupu v pořadí podle SKUPINY,
 * pak položky bez skupiny pod svým jménem, nakonec vlastní tlačítka navíc.
 * Duplicity se vyhazují - pořadatel může napsat „Led" i když už v nákupu je.
 */
export function tlacitkaPanelu(nakup: PolozkaNakupu[], extra: string[]): string[] {
  const zeSkupin = new Set<string>();
  const bezSkupiny: string[] = [];

  for (const p of nakup) {
    if (!patriNaStul(p.nazev)) continue;
    const skupina = skupinaPolozky(p.nazev);
    if (skupina) {
      zeSkupin.add(skupina);
      continue;
    }
    const nazev = p.nazev.trim().slice(0, 40);
    if (nazev && !bezSkupiny.some((b) => b.toLowerCase() === nazev.toLowerCase())) {
      bezSkupiny.push(nazev);
    }
  }

  const serazene = SKUPINY.filter((s) => zeSkupin.has(s.nazev)).map((s) => s.nazev);
  const vysledek = [...serazene, ...bezSkupiny];
  for (const e of extra) {
    if (!vysledek.some((v) => v.toLowerCase() === e.toLowerCase())) vysledek.push(e);
  }
  return vysledek.slice(0, 40);
}

/** Zaškrtnutí příjemců - pole id uživatelů, očištěné. */
export function ocistiPrijemce(vstup: unknown): string[] {
  if (!Array.isArray(vstup)) return [];
  const hotove: string[] = [];
  for (const radek of vstup.slice(0, 60)) {
    const id = String(radek ?? '').trim().slice(0, 40);
    if (!id || hotove.includes(id)) continue;
    hotove.push(id);
  }
  return hotove;
}

/** Tlačítko na volný text - vždycky poslední, ať se vejde i to, co nikdo nečekal. */
export const JINE = 'Něco jiného';

/** Jedna hláška z panelu, jak se ukazuje v administraci. */
export type HlaskaPrehled = {
  id: string;
  polozka: string;
  poznamka: string | null;
  /** ISO - do češtiny se to převádí až v prohlížeči. */
  kdy: string;
  vyrizeno: boolean;
};
