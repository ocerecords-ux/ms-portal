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

/**
 * Řádek tak, jak stojí v PDF - i s tím, které kousky textové vrstvy ho
 * skládají. Bez téhle vazby by se vodítko nemělo čeho chytit a muselo by se
 * text přepsat nanovo (a to právě nechceme, viz hlavička souboru).
 */
export type RadekPdf = {
  strana: number;
  text: string;
  /** Pořadí prvního a za-posledního kousku textové vrstvy na té stránce. */
  odPolozky: number;
  doPolozky: number;
};

export type RadekTextu = RadekPdf & {
  /** Pořadí prvního znaku řádku v celé knize. */
  odZnaku: number;
  znaku: number;
  /** Nadpis kapitoly, když řádek kapitolu otevírá. */
  kapitola: string | null;
  /** Prázdný řádek - v PDF mezera mezi odstavci. */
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
 * Řádky z PDF doplní o pořadí znaků a o nadpisy kapitol. SKLÁDÁNÍ ŘÁDKŮ SE
 * NEMĚNÍ: jsou přesně takové, jak stojí v dokumentu, protože vodítko svítí
 * nad vykresleným PDF a muselo by jinak zvýrazňovat něco jiného, než co
 * člověk vidí.
 */
export function naRadky(radky: RadekPdf[]): RadekTextu[] {
  const hotove: RadekTextu[] = [];
  let znaku = 0;

  for (const radek of radky) {
    const text = radek.text.trim();
    const mezera = text.length === 0;
    hotove.push({
      ...radek,
      text,
      odZnaku: znaku,
      // Prázdný řádek je v nahrávce pauza, ne čtený text - tempo by se
      // o něj rozházelo, takže znaky nepřidává.
      znaku: text.length,
      kapitola: mezera ? null : nadpisKapitoly(text),
      mezera,
    });
    if (!mezera) znaku += text.length + 1;
  }

  return hotove;
}

export type UkotveniStopy = {
  znak: number;
  tempo: number;
  kapitola: number | null;
  /** Kam až stopa sahá. Dál vodítko nesmí - jinak vjede do dalšího spotu. */
  doZnaku?: number;
};

/** Znaků za vteřinu, když se nic lepšího spočítat nedá. */
export const TEMPO_VYCHOZI = 14;

/** Kolik znaků má normostrana - podle ní se u textu z portálu počítají strany. */
export const ZNAKU_NA_NORMOSTRANU = 1800;

/**
 * Text z portálu (od výstupů) na řádky. U reklam žádné PDF není, text se píše
 * rovnou v portálu - tohle je pro ně ta samá vstupní branka, jakou je u knih
 * textová vrstva PDF.
 *
 * Vrací i ÚSEKY: kde v textu který výstup začíná a končí. Na tom stojí
 * sledování u reklam - jedna stopa je jeden spot, takže se dá přesně říct,
 * od kterého do kterého znaku se v ní čte.
 *
 * `odPolozky`/`doPolozky` zůstávají nulové: nemají na co ukazovat, protože
 * tady žádná textová vrstva není a vodítko si svítí na vlastní uzly.
 * Stránkuje se po normostranách, aby odpočet „za kolik stran" dával smysl
 * i tam, kde stránky nejsou.
 */
export function zTextuProjektu(
  kusy: { nazev: string; text: string }[],
): { radky: RadekPdf[]; useky: { od: number; do: number }[] } {
  const radky: RadekPdf[] = [];
  const useky: { od: number; do: number }[] = [];
  let znaku = 0;

  const pridej = (text: string) => {
    radky.push({
      strana: Math.floor(znaku / ZNAKU_NA_NORMOSTRANU) + 1,
      text,
      odPolozky: 0,
      doPolozky: 0,
    });
    znaku += text.trim().length + (text.trim() ? 1 : 0);
  };

  kusy.forEach((kus, i) => {
    if (i > 0) pridej('');
    const od = znaku;
    // Nadpis výstupu se čte taky (je to první, co v listu stojí), ale do
    // úseku se nepočítá - v nahrávce ho nikdo nenamluví.
    pridej(kus.nazev);
    const odTextu = znaku;
    for (const radek of kus.text.replace(/\r/g, '').split('\n')) pridej(radek);
    useky.push({ od: odTextu, do: znaku });
    void od;
  });

  return { radky, useky };
}

/**
 * KDE SE ČTE U REKLAMY (oprava 2. 12. 2026: „proč pořád nefunguje to
 * sledování textu?").
 *
 * U knihy se stopa navázala na kapitolu podle názvu. U reklamy žádné kapitoly
 * nejsou - zato platí něco lepšího: JEDNA STOPA JE JEDEN SPOT. Když tedy sedí
 * počet nahrávek a počet výstupů, ví se úplně přesně, od kterého do kterého
 * znaku se v té stopě čte, a tempo vyjde z délky textu a délky nahrávky.
 * Žádný odhad, žádné klepání do textu.
 *
 * Když počty nesedí (někdo nahrál dvě verze jednoho spotu), bere se celý text
 * dohromady - to je horší, ale pořád lepší než konstanta.
 */
export function ukotviZPortalu(
  useky: { od: number; do: number }[],
  celkem: number,
  pocetStop: number,
  index: number,
  delkaStopy: number,
): UkotveniStopy | null {
  const usek =
    useky.length === pocetStop && useky[index] ? useky[index] : { od: 0, do: celkem };
  const znaku = Math.max(1, usek.do - usek.od);
  /*
   * TADY SE TEMPO NEPOMĚŘUJE S NIČÍM (oprava 2. 12. 2026). U knihy se hlídalo,
   * jestli vychází jako lidská řeč - tam je to pojistka proti špatně navázané
   * kapitole. Tady je ale text se stopou SPÁROVANÝ, takže správné tempo je
   * přesně tohle, ať vyjde jakkoliv: ve spotu jsou pauzy, podkres a režijní
   * poznámky („Znělka."), které nikdo nenamluví, takže třicetivteřinová
   * reklama vychází klidně na čtyři znaky za vteřinu. Pojistka ji dřív
   * přebila náhradní čtrnáctkou a vodítko spot přeběhlo za osm vteřin.
   */
  const tempo = delkaStopy >= 1 ? znaku / delkaStopy : TEMPO_VYCHOZI;
  return { znak: usek.od, tempo, kapitola: null, doZnaku: usek.do };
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

/* ------------------------------------------------------- kapitoly a stopy */

/**
 * Číslo kapitoly z nadpisu nebo z názvu stopy.
 *
 * V názvech souborů stojí dvě čísla („26. KAPITOLA 18., Cast 1.mp3") a plete
 * se to: 26 je pořadí stopy, 18 je kapitola. Proto se nejdřív hledá číslo
 * ZA slovem kapitola a teprve když tam žádné není, bere se to před ním
 * („18. kapitola").
 */
export function cisloKapitoly(text: string): number | null {
  const za = /kapitola\s*(?:č\.|c\.)?\s*(\d{1,3})/i.exec(text);
  if (za) return Number(za[1]);
  const pred = /(\d{1,3})\.\s*kapitola/i.exec(text);
  return pred ? Number(pred[1]) : null;
}

/** Která část stopy to je („Cast 2" → 2). Bez označení je to první. */
export function cisloCasti(nazev: string): number {
  const nalez = /(?:[cč]ást|cast|part)\s*(\d{1,2})/i.exec(nazev);
  return nalez ? Number(nalez[1]) : 1;
}

/** Začátky kapitol v knize - číslo kapitoly a znak, na kterém začíná. */
export function zacatkyKapitol(radky: RadekTextu[]): { cislo: number | null; znak: number }[] {
  return radky
    .filter((r) => r.kapitola)
    .map((r) => ({ cislo: cisloKapitoly(r.kapitola ?? ''), znak: r.odZnaku }));
}

/**
 * KDE V KNIZE ZAČÍNÁ TAHLE STOPA (oprava 2. 12. 2026: „a vyhledáváš v celé
 * knize nebo jen na dané stránce? Pořád to nefunguje").
 *
 * Tohle byla ta chybějící část. Vodítko hledalo v celé knize a začínalo vždy
 * od prvního znaku - jenže stopa je jedna kapitola, takže u šestadvacáté
 * ukazovalo o dvě stě stran vedle a vypadalo to, že se nic neděje.
 *
 * Teď se stopa naváže podle svého názvu: z „26. KAPITOLA 18., Cast 1.mp3"
 * vyjde kapitola 18, k ní se v knize najde nadpis a od něj se počítá. Tempo
 * se bere z délky té kapitoly a délky nahrávek, co ji pokrývají - kratší
 * kapitola přečtená za stejný čas se posouvá pomaleji.
 *
 * Kapitolu rozdělenou na víc souborů to zvládne taky: druhá část začíná tam,
 * kam dočetla první (podle její délky), ne znovu od nadpisu.
 */
export function ukotviStopu(
  radky: RadekTextu[],
  nazvy: string[],
  delky: Record<number, number>,
  index: number,
): UkotveniStopy | null {
  const nazev = nazvy[index];
  if (!nazev || radky.length === 0) return null;

  const kapitola = cisloKapitoly(nazev);
  if (kapitola === null) return null;

  const zacatky = zacatkyKapitol(radky);
  const kde = zacatky.findIndex((z) => z.cislo === kapitola);
  if (kde === -1) return null;

  const zacatek = zacatky[kde].znak;
  const konec = zacatky[kde + 1]?.znak ?? celkemZnaku(radky);
  const znakuKapitoly = Math.max(1, konec - zacatek);

  // Stopy téže kapitoly, seřazené podle čísla části.
  const casti = nazvy
    .map((n, i) => ({ i, kapitola: cisloKapitoly(n), cast: cisloCasti(n) }))
    .filter((x) => x.kapitola === kapitola)
    .sort((a, b) => a.cast - b.cast);

  const delkaCasti = (i: number) => delky[i + 1] ?? 0;
  const celkovaDoba = casti.reduce((soucet, x) => soucet + delkaCasti(x.i), 0);
  const pred = casti
    .slice(0, Math.max(0, casti.findIndex((x) => x.i === index)))
    .reduce((soucet, x) => soucet + delkaCasti(x.i), 0);

  const tempo =
    celkovaDoba > 30 && znakuKapitoly / celkovaDoba >= 4 && znakuKapitoly / celkovaDoba <= 40
      ? znakuKapitoly / celkovaDoba
      : TEMPO_VYCHOZI;

  return { znak: zacatek + pred * tempo, tempo, kapitola };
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
export type Kotva = {
  /** Pořadí stopy, ke které kotva patří. Čas je v ní místní, ne v knize -
      bez tohohle by se kotva ze stopy 1 použila na čas stopy 5. */
  stopa: number;
  cas: number;
  znak: number;
};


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
