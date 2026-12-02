import type { RadekTextu } from '@/lib/sledovaniTextu';

/**
 * LOKALIZACE TEXTU V CELÉ KNIZE (zadání 2. 12. 2026: „no ale to by mělo
 * hledat v celé knize. Ať prostě lokalizuje text").
 *
 * Dosavadní pokusy se o místo v knize opíraly zvenčí - jednou o tempo, pak
 * o číslo kapitoly v názvu souboru. Obojí je berlička: kdo přetočí doprostřed
 * stopy, přejmenuje soubor nebo pustí kus, který se natáčel dvakrát, má
 * vodítko špatně. Správně se má místo NAJÍT - vzít pár slyšených slov
 * a zjistit, kde v knize stojí.
 *
 * JAK TO HLEDÁ: kniha se rozloží na slova a nad nimi se postaví rejstřík
 * trojic („na počátku čtrnáctého" → pozice 0). Slyšená slova se rozloží
 * stejně a každá jejich trojice řekne, o kolik je potřeba se posunout, aby
 * seděla. Shodné posuny se sčítají a vyhraje ten, na kterém se trojice
 * shodnou nejčastěji. Jedna dvě přeslechnutá slova tím propadnou sítem a na
 * výsledek nemají vliv - a právě s tím se u rozpoznané řeči počítá.
 *
 * Proč trojice a ne celá věta: rozpoznávání řeči plete koncovky a vlastní
 * jména, takže na přesnou shodu delšího úseku by se nikdy netrefilo. Trojice
 * je dost krátká, aby jich pár vyšlo správně, a dost dlouhá, aby se
 * v půlmilionu slov neopakovala každou chvíli.
 */

export type IndexKnihy = {
  /** Slova knihy po sobě, srovnaná na porovnání. */
  slova: string[];
  /** Na kterém znaku knihy které slovo začíná. */
  znaky: number[];
  /** Trojice slov → pozice, na kterých v knize začínají. */
  trojice: Map<string, number[]>;
};

/** Bez diakritiky, malými, bez interpunkce - „Žitavský," a „zitavsky" sedí. */
export function srovnejSlovo(slovo: string): string {
  return slovo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function naSlova(text: string): string[] {
  return text.split(/\s+/).map(srovnejSlovo).filter(Boolean);
}

/**
 * Trojice se stejně často opakují („a tak se stalo") a pak nic neříkají.
 * Takové se z rejstříku vyhazují - vyhledávání by jen zdržovaly a hlasovaly
 * by pro každý kout knihy.
 */
const PRILIS_CASTA = 40;

export function postavIndex(radky: RadekTextu[]): IndexKnihy {
  const slova: string[] = [];
  const znaky: number[] = [];

  for (const radek of radky) {
    if (radek.mezera || !radek.text) continue;
    let posun = 0;
    for (const kus of radek.text.split(/\s+/)) {
      if (!kus) continue;
      const kde = radek.text.indexOf(kus, posun);
      posun = (kde === -1 ? posun : kde) + kus.length;
      const slovo = srovnejSlovo(kus);
      if (!slovo) continue;
      slova.push(slovo);
      znaky.push(radek.odZnaku + (kde === -1 ? 0 : kde));
    }
  }

  const trojice = new Map<string, number[]>();
  for (let i = 0; i + 2 < slova.length; i += 1) {
    const klic = `${slova[i]} ${slova[i + 1]} ${slova[i + 2]}`;
    const kde = trojice.get(klic);
    if (kde) kde.push(i);
    else trojice.set(klic, [i]);
  }
  for (const [klic, kde] of trojice) {
    if (kde.length > PRILIS_CASTA) trojice.delete(klic);
  }

  return { slova, znaky, trojice };
}

export type Nalez = {
  /** Znak v knize, na kterém slyšený úsek začíná. */
  znak: number;
  /** Kolik slov úseku sedlo, 0-1. Pod 0,3 se tomu nedá věřit. */
  shoda: number;
  /** Pozice ve slovech - pro navazující hledání. */
  slovo: number;
};

/**
 * Najde, kde v knize slyšený úsek stojí.
 *
 * `kolemZnaku` je místo, kde si myslíme, že jsme. Není to omezení hledání -
 * hledá se pořád celá kniha - jen rozhodne remízu: když dvě místa sedí stejně
 * (a u věty jako „otevřel dveře a vyšel ven" sedí klidně pět), vyhraje to
 * blíž. Bez toho by vodítko skákalo mezi kapitolami, které si jsou podobné.
 */
export function najdiVKnize(
  index: IndexKnihy,
  slysena: string[],
  kolemZnaku: number | null = null,
): Nalez | null {
  if (slysena.length < 3 || index.slova.length === 0) return null;

  /** Posun → kolik trojic pro něj hlasovalo. */
  const hlasy = new Map<number, number>();
  let trojicCelkem = 0;

  for (let i = 0; i + 2 < slysena.length; i += 1) {
    const klic = `${slysena[i]} ${slysena[i + 1]} ${slysena[i + 2]}`;
    const kde = index.trojice.get(klic);
    trojicCelkem += 1;
    if (!kde) continue;
    for (const pozice of kde) {
      const zacatek = pozice - i;
      if (zacatek < 0) continue;
      hlasy.set(zacatek, (hlasy.get(zacatek) ?? 0) + 1);
    }
  }

  if (hlasy.size === 0 || trojicCelkem === 0) return null;

  // Rozpoznávání občas slovo vynechá nebo přidá, takže sousední posuny patří
  // k témuž místu - sečtou se, jinak by se hlasy roztříštily.
  const sousedni = (zacatek: number) =>
    (hlasy.get(zacatek - 1) ?? 0) + (hlasy.get(zacatek) ?? 0) + (hlasy.get(zacatek + 1) ?? 0);

  let nejlepsi = -1;
  let nejvic = 0;
  for (const zacatek of hlasy.keys()) {
    const soucet = sousedni(zacatek);
    if (soucet > nejvic) {
      nejvic = soucet;
      nejlepsi = zacatek;
      continue;
    }
    if (soucet === nejvic && kolemZnaku !== null && nejlepsi >= 0) {
      const znakA = index.znaky[Math.min(index.znaky.length - 1, zacatek)] ?? 0;
      const znakB = index.znaky[Math.min(index.znaky.length - 1, nejlepsi)] ?? 0;
      if (Math.abs(znakA - kolemZnaku) < Math.abs(znakB - kolemZnaku)) nejlepsi = zacatek;
    }
  }

  if (nejlepsi < 0) return null;

  return {
    znak: index.znaky[Math.min(index.znaky.length - 1, nejlepsi)] ?? 0,
    shoda: Math.min(1, nejvic / trojicCelkem),
    slovo: nejlepsi,
  };
}

/** Pod touhle shodou se nálezu nevěří a vodítko zůstane, kde bylo. */
export const SHODA_STACI = 0.34;

/**
 * Kolik znaků za vteřinu se podle nálezů čte. Počítá se ze dvou nálezů
 * od sebe - z toho pak vodítko plyne i mezi nimi, místo aby po každém
 * rozpoznání poskočilo.
 */
export function tempoZNalezu(
  drive: { cas: number; znak: number },
  ted: { cas: number; znak: number },
  vychozi: number,
): number {
  const doba = ted.cas - drive.cas;
  const znaku = ted.znak - drive.znak;
  if (doba < 3 || znaku <= 0) return vychozi;
  const tempo = znaku / doba;
  return tempo >= 4 && tempo <= 40 ? tempo : vychozi;
}
