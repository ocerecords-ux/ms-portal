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
/**
 * ČESKÝ NÁZEV SKUPINY JE KÓD, NE POPISEK (dávka 7av, 28. 12. 2026).
 *
 * Název jde z iPadu na server jako název položky, ověřuje se proti seznamu
 * a ukládá se k akci - přeložit ho by znamenalo, že se v angličtině na nic
 * netrefí a v databázi leží hlášky ve dvou jazycích. Překládá se proto až
 * při vykreslení, podle `klic` (vzor `textPristupu`, dávka 7k).
 */
type Skupina = { nazev: string; klic: string; kam: Castka; slova: string[] };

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
  { nazev: 'Pivo', klic: 'akcePanel.pivo', kam: 'piti', slova: ['piv', 'beer'] },
  { nazev: 'Víno', klic: 'akcePanel.vino', kam: 'piti', slova: ['vin', 'wine'] },
  { nazev: 'Sekt', klic: 'akcePanel.sekt', kam: 'piti', slova: ['sekt', 'prosecco', 'bublink', 'champagne', 'sampan'] },
  { nazev: 'Pálenka', klic: 'akcePanel.palenka', kam: 'piti', slova: ['palenk', 'slivovic', 'hruskovic', 'merunkovic', 'destilat'] },
  { nazev: 'Whiskey', klic: 'akcePanel.whiskey', kam: 'piti', slova: ['whiskey', 'whisky', 'bourbon'] },
  { nazev: 'Rum', klic: 'akcePanel.rum', kam: 'piti', slova: ['rum'] },
  { nazev: 'Vodka', klic: 'akcePanel.vodka', kam: 'piti', slova: ['vodka'] },
  { nazev: 'Gin', klic: 'akcePanel.gin', kam: 'piti', slova: ['gin'] },
  { nazev: 'Tequila', klic: 'akcePanel.tequila', kam: 'piti', slova: ['tequila'] },
  { nazev: 'Likér', klic: 'akcePanel.liker', kam: 'piti', slova: ['liker', 'becherovka', 'fernet'] },
  { nazev: 'Nealko', klic: 'akcePanel.nealko', kam: 'piti', slova: ['nealko', 'limo', 'kofol', 'cola', 'dzus', 'juice'] },
  { nazev: 'Voda', klic: 'akcePanel.voda', kam: 'piti', slova: ['vod', 'mineralk'] },
  { nazev: 'Káva a čaj', klic: 'akcePanel.kavaCaj', kam: 'piti', slova: ['kav', 'coffee', 'caj', 'tea'] },
  { nazev: 'Led', klic: 'akcePanel.led', kam: 'piti', slova: ['led', 'ice'] },
  // --- jídlo ---
  { nazev: 'Chlebíčky', klic: 'akcePanel.chlebicky', kam: 'jidlo', slova: ['chlebic', 'jednohub', 'canape'] },
  { nazev: 'Uzeniny', klic: 'akcePanel.uzeniny', kam: 'jidlo', slova: ['sunk', 'salam', 'uzenin', 'prosciutto', 'slanin', 'klobas', 'parek', 'parky', 'spekac'] },
  { nazev: 'Sýry', klic: 'akcePanel.syry', kam: 'jidlo', slova: ['syr', 'cheese', 'hermelin', 'eidam'] },
  { nazev: 'Maso', klic: 'akcePanel.maso', kam: 'jidlo', slova: ['maso', 'steak', 'gril', 'kure', 'veprov', 'hovez', 'ryb', 'losos', 'kapr'] },
  { nazev: 'Pečivo', klic: 'akcePanel.pecivo', kam: 'jidlo', slova: ['peciv', 'chleb', 'rohlik', 'baget', 'housk'] },
  { nazev: 'Přílohy', klic: 'akcePanel.prilohy', kam: 'jidlo', slova: ['brambor', 'hranolk', 'ryze', 'testovin'] },
  { nazev: 'Zelenina a ovoce', klic: 'akcePanel.zeleninaOvoce', kam: 'jidlo', slova: ['salat', 'zelenin', 'okurk', 'rajc', 'paprik', 'ovoc', 'jablk', 'hrozn'] },
  { nazev: 'Slané', klic: 'akcePanel.slane', kam: 'jidlo', slova: ['chips', 'orisk', 'tycink', 'slan', 'popcorn', 'krekr'] },
  { nazev: 'Dezerty', klic: 'akcePanel.dezerty', kam: 'jidlo', slova: ['dezert', 'zakus', 'dort', 'kolac', 'cukrovi', 'sladk', 'bonbon', 'cokolad', 'vanock'] },
  { nazev: 'Dipy a omáčky', klic: 'akcePanel.dipy', kam: 'jidlo', slova: ['dip', 'omack', 'kecup', 'tatark', 'horcic'] },
  { nazev: 'Polévka', klic: 'akcePanel.polevka', kam: 'jidlo', slova: ['polevk'] },
  // --- kolem stolu ---
  { nazev: 'Ubrousky', klic: 'akcePanel.ubrousky', kam: 'ostatni', slova: ['ubrous', 'servitk'] },
  { nazev: 'Nádobí', klic: 'akcePanel.nadobi', kam: 'ostatni', slova: ['kelim', 'sklenic', 'talir', 'pribor', 'brcka'] },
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

/**
 * Jedna část panelu - pití, jídlo, zbytek. `nazev` je český kód (viz výš),
 * `klic` je to, čím se část pojmenuje na obrazovce.
 */
export type SekcePanelu = { nazev: string; klic: string; tlacitka: string[] };

/**
 * Klíč do slovníku podle názvu skupiny (dávka 7av). Co ve slovníku není, je
 * vlastní položka z nákupu nebo tlačítko navíc od pořadatele - ta se
 * nepřekládají, jsou to data (pravidlo 4).
 */
export const KLIC_SKUPINY: Record<string, string> = Object.fromEntries(
  SKUPINY.map((s) => [s.nazev, s.klic]),
);

/** Klíč tlačítka, nebo null u vlastní položky. */
export function klicTlacitka(nazev: string): string | null {
  return KLIC_SKUPINY[nazev] ?? null;
}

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
    { nazev: 'Pití', klic: 'akcePanel.castPiti', tlacitka: podleCasti('piti') },
    { nazev: 'Jídlo', klic: 'akcePanel.castJidlo', tlacitka: podleCasti('jidlo') },
    { nazev: 'Ostatní', klic: 'akcePanel.castOstatni', tlacitka: ostatni.slice(0, 40) },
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

/**
 * Tlačítko na volný text - vždycky poslední, ať se vejde i to, co nikdo
 * nečekal. Český text je kód jako u skupin (jde na server a ukládá se),
 * na obrazovce ho pojmenuje `KLIC_JINE`.
 */
export const JINE = 'Něco jiného';
export const KLIC_JINE = 'akcePanel.jine';

/** Jedna hláška z panelu, jak se ukazuje v administraci. */
export type HlaskaPrehled = {
  id: string;
  polozka: string;
  poznamka: string | null;
  /** ISO - do češtiny se to převádí až v prohlížeči. */
  kdy: string;
  vyrizeno: boolean;
};
