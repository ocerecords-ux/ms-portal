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

export type Castka = 'piti' | 'jidlo' | 'ostatni';
type Skupina = { nazev: string; kam: Castka; slova: string[] };

/**
 * Pořadí je pořadí na iPadu. Panel je rozdělený na PITÍ a JÍDLO (zadání
 * 29. 11. 2026: „rozděl to na tom panelu na pití a jídlo"), zbytek kolem
 * stolu spadne do Ostatního.
 *
 * TVRDÝ ALKOHOL SE NESLUČUJE (zadání 29. 11. 2026: „položka tvrdý alkohol
 * je tam zbytečná, rozdělme to podle typu - Pálenka, Whiskey, Rum, Vodka").
 * U jídla dává slučování smysl - dort i cukroví jsou dezert a doplňují se
 * stejně. U tvrdého je to naopak: kdo jde pro rum, nepřinese vodku.
 *
 * Slova jsou kmeny bez háčků, hledá se v nich podřetězec - stejná logika
 * jako u odhadů v lib/akce.ts.
 */
const SKUPINY: Skupina[] = [
  // --- pití ---
  { nazev: 'Pivo', kam: 'piti', slova: ['piv', 'beer'] },
  { nazev: 'Víno', kam: 'piti', slova: ['vin', 'wine'] },
  { nazev: 'Sekt', kam: 'piti', slova: ['sekt', 'prosecco', 'bublink', 'champagne', 'sampan'] },
  { nazev: 'Pálenka', kam: 'piti', slova: ['palenk', 'slivovic', 'hruskovic', 'merunkovic', 'destilat'] },
  { nazev: 'Whiskey', kam: 'piti', slova: ['whiskey', 'whisky', 'bourbon'] },
  { nazev: 'Rum', kam: 'piti', slova: ['rum'] },
  { nazev: 'Vodka', kam: 'piti', slova: ['vodka'] },
  { nazev: 'Gin', kam: 'piti', slova: ['gin'] },
  { nazev: 'Tequila', kam: 'piti', slova: ['tequila'] },
  { nazev: 'Likér', kam: 'piti', slova: ['liker', 'becherovka', 'fernet'] },
  { nazev: 'Nealko', kam: 'piti', slova: ['nealko', 'limo', 'kofol', 'cola', 'dzus', 'juice'] },
  { nazev: 'Voda', kam: 'piti', slova: ['vod', 'mineralk'] },
  { nazev: 'Káva a čaj', kam: 'piti', slova: ['kav', 'coffee', 'caj', 'tea'] },
  { nazev: 'Led', kam: 'piti', slova: ['led', 'ice'] },
  // --- jídlo ---
  { nazev: 'Chlebíčky', kam: 'jidlo', slova: ['chlebic', 'jednohub', 'canape'] },
  { nazev: 'Uzeniny', kam: 'jidlo', slova: ['sunk', 'salam', 'uzenin', 'prosciutto', 'slanin', 'klobas', 'parek', 'parky', 'spekac'] },
  { nazev: 'Sýry', kam: 'jidlo', slova: ['syr', 'cheese', 'hermelin', 'eidam'] },
  { nazev: 'Maso', kam: 'jidlo', slova: ['maso', 'steak', 'gril', 'kure', 'veprov', 'hovez', 'ryb', 'losos', 'kapr'] },
  { nazev: 'Pečivo', kam: 'jidlo', slova: ['peciv', 'chleb', 'rohlik', 'baget', 'housk'] },
  { nazev: 'Přílohy', kam: 'jidlo', slova: ['brambor', 'hranolk', 'ryze', 'testovin'] },
  { nazev: 'Zelenina a ovoce', kam: 'jidlo', slova: ['salat', 'zelenin', 'okurk', 'rajc', 'paprik', 'ovoc', 'jablk', 'hrozn'] },
  { nazev: 'Slané', kam: 'jidlo', slova: ['chips', 'orisk', 'tycink', 'slan', 'popcorn', 'krekr'] },
  { nazev: 'Dezerty', kam: 'jidlo', slova: ['dezert', 'zakus', 'dort', 'kolac', 'cukrovi', 'sladk', 'bonbon', 'cokolad', 'vanock'] },
  { nazev: 'Dipy a omáčky', kam: 'jidlo', slova: ['dip', 'omack', 'kecup', 'tatark', 'horcic'] },
  { nazev: 'Polévka', kam: 'jidlo', slova: ['polevk'] },
  // --- kolem stolu ---
  { nazev: 'Ubrousky', kam: 'ostatni', slova: ['ubrous', 'servitk'] },
  { nazev: 'Nádobí', kam: 'ostatni', slova: ['kelim', 'sklenic', 'talir', 'pribor', 'brcka'] },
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

/**
 * KRÁTKÉ KMENY JEN NA ZAČÁTKU SLOVA. „rum", „gin", „led" nebo „vod" se
 * trefí doprostřed spousty nevinných slov (originál, sledě, průvodce),
 * a tlačítko Gin u originální bagety by bylo k smíchu. Delší kmeny jsou
 * dost specifické na to, aby stačil podřetězec kdekoliv.
 */
function sediSlovo(text: string, slovo: string): boolean {
  if (slovo.length > 3) return text.includes(slovo);
  return new RegExp(`(^|[^a-z0-9])${slovo}`).test(text);
}

/** Do jaké skupiny položka patří. Null = patří k stolu, ale skupinu nemá. */
export function skupinaPolozky(nazev: string): { nazev: string; kam: Castka } | null {
  const text = bezHacku(nazev);
  if (!text) return null;
  for (const s of SKUPINY) {
    if (s.slova.some((slovo) => sediSlovo(text, slovo))) return { nazev: s.nazev, kam: s.kam };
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

/** Jedna část panelu - pití, jídlo, zbytek. */
export type SekcePanelu = { nazev: string; tlacitka: string[] };

/**
 * Tlačítka pro iPad rozdělená na pití, jídlo a ostatní. Skupiny jdou
 * v pořadí podle SKUPINY, pak položky bez skupiny pod svým jménem, nakonec
 * vlastní tlačítka navíc. Duplicity se vyhazují - pořadatel může napsat
 * „Led", i když už v nákupu je. Prázdné části se nevracejí.
 */
export function sekcePanelu(nakup: PolozkaNakupu[], extra: string[]): SekcePanelu[] {
  const zeSkupin = new Set<string>();
  const bezSkupiny: string[] = [];

  for (const p of nakup) {
    if (!patriNaStul(p.nazev)) continue;
    const skupina = skupinaPolozky(p.nazev);
    if (skupina) {
      zeSkupin.add(skupina.nazev);
      continue;
    }
    const nazev = p.nazev.trim().slice(0, 40);
    if (nazev && !bezSkupiny.some((b) => b.toLowerCase() === nazev.toLowerCase())) {
      bezSkupiny.push(nazev);
    }
  }

  const podleCasti = (kam: Castka) =>
    SKUPINY.filter((s) => s.kam === kam && zeSkupin.has(s.nazev)).map((s) => s.nazev);

  const ostatni = [...podleCasti('ostatni'), ...bezSkupiny];
  for (const e of extra) {
    const uz = [...podleCasti('piti'), ...podleCasti('jidlo'), ...ostatni];
    if (!uz.some((v) => v.toLowerCase() === e.toLowerCase())) ostatni.push(e);
  }

  return [
    { nazev: 'Pití', tlacitka: podleCasti('piti') },
    { nazev: 'Jídlo', tlacitka: podleCasti('jidlo') },
    { nazev: 'Ostatní', tlacitka: ostatni.slice(0, 40) },
  ].filter((s) => s.tlacitka.length > 0);
}

/** Všechna tlačítka za sebou - na ověření, že přišlo něco, co na panelu je. */
export function tlacitkaPanelu(nakup: PolozkaNakupu[], extra: string[]): string[] {
  return sekcePanelu(nakup, extra).flatMap((s) => s.tlacitka);
}

/**
 * KOLIK LAHVÍ (zadání 29. 11. 2026: „u alkoholu musíme zohlednit i
 * množství" — a hned nato „ne že každý vypije 14 lahví").
 *
 * POČÍTÁ SE Z CELKU, NE Z DÁVKY NA OSOBU. Dávka na osobu je dvě deci;
 * lahve se kupují na celý večer. Čtvrt litru krát šestnáct lidí jsou čtyři
 * litry, tedy šest lahví - ne šest lahví na hlavu.
 *
 * Zaokrouhluje se nahoru: obchod načatou lahev neprodá.
 */
const OBJEM_LAHVE: Record<string, number> = {
  'Víno': 0.75,
  Sekt: 0.75,
  'Pálenka': 0.7,
  Whiskey: 0.7,
  Rum: 0.7,
  Vodka: 0.7,
  Gin: 0.7,
  Tequila: 0.7,
  'Likér': 0.5,
};

export function lahvePolozky(
  nazev: string,
  jednotka: string,
  celkem: number,
): { pocet: number; objem: number } | null {
  const jedn = bezHacku(jednotka);
  if (jedn !== 'l' && jedn !== 'litr' && jedn !== 'litry' && jedn !== 'litru') return null;
  if (!(celkem > 0)) return null;
  const skupina = skupinaPolozky(nazev);
  const objem = skupina ? OBJEM_LAHVE[skupina.nazev] : undefined;
  if (!objem) return null;
  return { pocet: Math.ceil(celkem / objem), objem };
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
