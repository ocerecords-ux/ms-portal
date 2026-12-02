/**
 * SLEDOVÁNÍ TEXTU V AUDIOTAGGERU (zadání 2. 12. 2026: „dejme do audiotaggeru
 * sledování textu… bude se posouvat text a zároveň označovat daný řádek").
 *
 * Dva režimy, obojí staví na tomhle souboru:
 *  1. interní přeposlech — text se veze podle přehrávače,
 *  2. natáčení — přehrávač není, text klouže tempem, které drží zvukař.
 *
 * TADY JE JEN POČÍTÁNÍ, žádný DOM a žádné React: ať se to dá spočítat
 * a ověřit bez prohlížeče. Vykreslování řeší KlouzaciText.tsx.
 *
 * ZÁKLADNÍ MYŠLENKA: text knihy je jeden dlouhý pás znaků. Místo v knize
 * se proto neměří řádkem (ten se mění podle šířky okna), ale POŘADÍM ZNAKU
 * od začátku. Z toho vyjde plynulá hodnota - a jen z plynulé hodnoty umí
 * text klouzat místo skákat po řádcích.
 */

export type StranaTextu = { strana: number; odstavce: string[] };

export type RadekTextu = {
  text: string;
  /** Stránka PDF, ze které řádek pochází - kvůli „za kolik stran". */
  strana: number;
  /** Pořadí prvního znaku řádku v celé knize. */
  odZnaku: number;
  znaku: number;
  /** Nadpis kapitoly, když řádek kapitolu otevírá. */
  kapitola: string | null;
  /** Prázdný řádek mezi odstavci - vykresluje se jako mezera. */
  mezera: boolean;
};

/** Místo v textu: který řádek a jak hluboko v něm (0-1). Plynulé. */
export type MistoVTextu = { index: number; zlomek: number };

/**
 * Nadpis kapitoly. Schválně široce: v PDF od korektora stojí „KAPITOLA 18.",
 * „18. kapitola" i „Kapitola devatenáctá". Co projde omylem, zvukař přeskočí;
 * co neprojde, chybí v panelu - a to je horší.
 */
const NADPIS = [
  /^\s*(\d{1,3})\.\s*kapitola\b/i,
  /^\s*kapitola\s+([\dIVXLC]{1,6}|[a-zá-ž]+)\b/i,
  /^\s*(\d{1,3})\.\s*(?:část|dil|díl)\b/i,
  /^\s*(?:část|díl)\s+([\dIVXLC]{1,6})\b/i,
];

export function nadpisKapitoly(text: string): string | null {
  const ocistene = text.trim();
  if (!ocistene || ocistene.length > 80) return null;
  return NADPIS.some((vzor) => vzor.test(ocistene)) ? ocistene : null;
}

/**
 * Odstavec na kousky, které se vejdou na řádek. Láme se PŘEDNOSTNĚ NA KONCI
 * VĚTY a teprve pak v mezeře - zvýrazněný kus pak dává smysl i sám o sobě.
 */
export function rozdelOdstavec(text: string, maxZnaku = 90): string[] {
  const ocisteny = text.replace(/\s+/g, ' ').trim();
  if (!ocisteny) return [];
  if (ocisteny.length <= maxZnaku) return [ocisteny];

  const kusy: string[] = [];
  let zbytek = ocisteny;

  while (zbytek.length > maxZnaku) {
    const okno = zbytek.slice(0, maxZnaku + 1);
    // Konec věty co nejdál, ale ne hned na začátku - jinak by vznikaly drobky.
    const veta = Math.max(
      okno.lastIndexOf('. '),
      okno.lastIndexOf('! '),
      okno.lastIndexOf('? '),
      okno.lastIndexOf('… '),
    );
    const mezera = okno.lastIndexOf(' ');
    const rez = veta > maxZnaku * 0.45 ? veta + 1 : mezera > 0 ? mezera : maxZnaku;
    kusy.push(zbytek.slice(0, rez).trim());
    zbytek = zbytek.slice(rez).trim();
  }
  if (zbytek) kusy.push(zbytek);
  return kusy;
}

/** Stránky z PDF na řádky, se kterými pracuje zbytek souboru. */
export function naRadky(strany: StranaTextu[], maxZnaku = 90): RadekTextu[] {
  const radky: RadekTextu[] = [];
  let znaku = 0;

  for (const strana of strany) {
    for (const odstavec of strana.odstavce) {
      for (const kus of rozdelOdstavec(odstavec, maxZnaku)) {
        radky.push({
          text: kus,
          strana: strana.strana,
          odZnaku: znaku,
          znaku: kus.length,
          kapitola: nadpisKapitoly(kus),
          mezera: false,
        });
        znaku += kus.length + 1;
      }
      // Mezera mezi odstavci. Znaky nepřidává - v nahrávce je to pauza,
      // ne čtený text, a tempo by se o ni rozházelo.
      radky.push({
        text: '',
        strana: strana.strana,
        odZnaku: znaku,
        znaku: 0,
        kapitola: null,
        mezera: true,
      });
    }
  }

  while (radky.length && radky[radky.length - 1].mezera) radky.pop();
  return radky;
}

export function celkemZnaku(radky: RadekTextu[]): number {
  const posledni = radky[radky.length - 1];
  return posledni ? posledni.odZnaku + posledni.znaku : 0;
}

export function pocetStran(radky: RadekTextu[]): number {
  return radky.length ? radky[radky.length - 1].strana : 0;
}

/** Kolik znaků se v téhle knize vejde na stránku - na odpočty v panelu. */
export function znakuNaStranu(radky: RadekTextu[]): number {
  const stran = pocetStran(radky);
  return stran > 0 ? celkemZnaku(radky) / stran : 1800;
}

/* ---------------------------------------------------------------- kotvy */

/**
 * KOTVA říká: „v téhle vteřině nahrávky se četl tenhle znak." Z jedné kotvy
 * a tempa vyjde místo v textu kdykoliv; ze dvou kotev vyjde i tempo samo.
 *
 * Proč vůbec: nahrávka je jedna stopa, PDF je celá kniha a nikdo je nikdy
 * nespároval. Hádat to z názvů souborů by vedlo k tichému posunu o kapitolu.
 * Takhle zvukař jednou klepne do textu („tady jsem") a dál to jede samo.
 */
export type Kotva = { cas: number; znak: number };

export const TEMPO_VYCHOZI = 14;

/**
 * Tempo ze dvou (a více) kotev. Bere první a poslední - mezilehlé opravy by
 * při průměrování ubíraly váhu té nejnovější, a ta je vždycky ta nejlepší.
 */
export function tempoZKotev(kotvy: Kotva[], vychozi = TEMPO_VYCHOZI): number {
  if (kotvy.length < 2) return vychozi;
  const serazene = [...kotvy].sort((a, b) => a.cas - b.cas);
  const prvni = serazene[0];
  const posledni = serazene[serazene.length - 1];
  const dobaS = posledni.cas - prvni.cas;
  const znaku = posledni.znak - prvni.znak;
  if (dobaS < 5 || znaku <= 0) return vychozi;
  const tempo = znaku / dobaS;
  // Mimo rozumné meze to není tempo, ale překlep v kotvě.
  return tempo >= 4 && tempo <= 40 ? tempo : vychozi;
}

/** Který znak se čte v dané vteřině. Plynulé, bez schodů. */
export function znakVCase(kotvy: Kotva[], tempo: number, cas: number): number {
  if (kotvy.length === 0) return Math.max(0, cas * tempo);
  const serazene = [...kotvy].sort((a, b) => a.cas - b.cas);
  // Poslední kotva PŘED časem; před první se počítá zpátky od ní.
  let opora = serazene[0];
  for (const k of serazene) if (k.cas <= cas) opora = k;
  return Math.max(0, opora.znak + (cas - opora.cas) * tempo);
}

/* ------------------------------------------------------- místo v textu */

/**
 * Znak → řádek a zlomek v něm. Binárně, protože se to volá na každý snímek
 * obrazovky a řádků je u knihy klidně patnáct tisíc.
 */
export function mistoZeZnaku(radky: RadekTextu[], znak: number): MistoVTextu {
  if (radky.length === 0) return { index: 0, zlomek: 0 };
  let od = 0;
  let do_ = radky.length - 1;
  while (od < do_) {
    const stred = (od + do_ + 1) >> 1;
    if (radky[stred].odZnaku <= znak) od = stred;
    else do_ = stred - 1;
  }
  const radek = radky[od];
  const delka = Math.max(1, radek.znaku);
  const zlomek = Math.min(1, Math.max(0, (znak - radek.odZnaku) / delka));
  return { index: od, zlomek };
}

export function znakZMista(radky: RadekTextu[], misto: MistoVTextu): number {
  const radek = radky[Math.min(radky.length - 1, Math.max(0, misto.index))];
  if (!radek) return 0;
  return radek.odZnaku + radek.znaku * misto.zlomek;
}

/* ----------------------------------------------------------- upozornění */

export type DruhZnacky = 'KAPITOLA' | 'JINGL';

export type BlizkaZnacka = {
  druh: DruhZnacky;
  popis: string;
  /** Za kolik stran to přijde. Plynulé, ať odpočet neskáče po jedné. */
  stran: number;
  radek: number;
};

/**
 * Nejbližší kapitola a jingl před námi. Jingly se nikde neberou samy -
 * zvukař si je označí v textu a drží se v `jingly` (čísla řádků).
 */
export function blizkeZnacky(
  radky: RadekTextu[],
  znak: number,
  jingly: number[],
): BlizkaZnacka[] {
  const naStranu = znakuNaStranu(radky);
  const nalez: BlizkaZnacka[] = [];

  const kapitola = radky.find((r, i) => r.kapitola && r.odZnaku > znak && i >= 0);
  if (kapitola) {
    nalez.push({
      druh: 'KAPITOLA',
      popis: kapitola.kapitola ?? '',
      stran: (kapitola.odZnaku - znak) / naStranu,
      radek: radky.indexOf(kapitola),
    });
  }

  const dalsiJingl = [...jingly]
    .sort((a, b) => a - b)
    .find((i) => radky[i] && radky[i].odZnaku > znak);
  if (dalsiJingl !== undefined) {
    nalez.push({
      druh: 'JINGL',
      popis: radky[dalsiJingl].text.slice(0, 40),
      stran: (radky[dalsiJingl].odZnaku - znak) / naStranu,
      radek: dalsiJingl,
    });
  }

  return nalez;
}

/** Kolikátá kapitola to je a kolik jich kniha má. */
export function kapitolaVMiste(radky: RadekTextu[], znak: number): { cislo: number; celkem: number; popis: string | null } {
  let cislo = 0;
  let celkem = 0;
  let popis: string | null = null;
  for (const radek of radky) {
    if (!radek.kapitola) continue;
    celkem += 1;
    if (radek.odZnaku <= znak) {
      cislo = celkem;
      popis = radek.kapitola;
    }
  }
  return { cislo, celkem, popis };
}

/* ---------------------------------------------------------- výslovnosti */

export type Vyslovnost = { slovo: string; jak: string };

/**
 * Výslovnosti si zvukař píše sám, řádek po řádku: „Zbraslavská = ZBRA-slav-ská".
 * Oddělovač bere rovnítko i dvojtečku - podle toho, co komu padne pod ruku.
 */
export function nactiVyslovnosti(text: string): Vyslovnost[] {
  return text
    .split('\n')
    .map((radek) => {
      const rozdeleno = /^(.+?)\s*[=:]\s*(.+)$/.exec(radek.trim());
      if (!rozdeleno) return null;
      const slovo = rozdeleno[1].trim();
      const jak = rozdeleno[2].trim();
      return slovo && jak ? { slovo, jak } : null;
    })
    .filter((v): v is Vyslovnost => v !== null);
}

/** Bez diakritiky a malými - „Žitavský" se musí najít i jako „zitavsky". */
function srovnej(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Které výslovnosti se objeví v nejbližších řádcích. Pořadí je podle toho,
 * jak daleko slovo je - co je na řadě, svítí nahoře.
 */
export function vyslovnostiPred(
  radky: RadekTextu[],
  index: number,
  seznam: Vyslovnost[],
  dopredu = 14,
): (Vyslovnost & { zaRadku: number })[] {
  if (seznam.length === 0) return [];
  const nalez: (Vyslovnost & { zaRadku: number })[] = [];
  const videno = new Set<string>();
  const konec = Math.min(radky.length, index + dopredu);

  for (let i = Math.max(0, index); i < konec; i += 1) {
    const text = srovnej(radky[i].text);
    if (!text) continue;
    for (const v of seznam) {
      const klic = srovnej(v.slovo);
      if (videno.has(klic) || !text.includes(klic)) continue;
      videno.add(klic);
      nalez.push({ ...v, zaRadku: i - index });
    }
  }
  return nalez;
}
