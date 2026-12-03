import type { RadekTextu } from '@/lib/sledovaniTextu';
import { naSlovaNorm, normSlovo } from '@/lib/zarovnani';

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
  /**
   * Pořadí prvního slova každého ŘÁDKU (-1 u prázdných). Podle toho se
   * z klepnutí do textu pozná, odkud se čte - zvukař tím říká „tady jsem"
   * a je to nejspolehlivější údaj, jaký kdy dostaneme.
   */
  prvniSlovo: number[];
};

/** Srovnání slov je společné se zarovnáním - dvě různá by se rozešla. */
export { normSlovo as srovnejSlovo, naSlovaNorm as naSlova };

/**
 * Trojice se stejně často opakují („a tak se stalo") a pak nic neříkají.
 * Takové se z rejstříku vyhazují - vyhledávání by jen zdržovaly a hlasovaly
 * by pro každý kout knihy.
 */
const PRILIS_CASTA = 40;

export function postavIndex(radky: RadekTextu[]): IndexKnihy {
  const slova: string[] = [];
  const znaky: number[] = [];
  const prvniSlovo: number[] = [];

  for (const radek of radky) {
    if (radek.mezera || !radek.text) {
      prvniSlovo.push(-1);
      continue;
    }
    prvniSlovo.push(slova.length);
    let posun = 0;
    for (const kus of radek.text.split(/\s+/)) {
      if (!kus) continue;
      const kde = radek.text.indexOf(kus, posun);
      posun = (kde === -1 ? posun : kde) + kus.length;
      const slovo = normSlovo(kus);
      if (!slovo) continue;
      slova.push(slovo);
      znaky.push(radek.odZnaku + (kde === -1 ? 0 : kde));
    }
    // Řádek bez použitelného slova (jen číslo strany) na nic neukazuje.
    if (prvniSlovo[prvniSlovo.length - 1] === slova.length) {
      prvniSlovo[prvniSlovo.length - 1] = -1;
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

  return { slova, znaky, trojice, prvniSlovo };
}

/** Opačně: pořadí slova, které na daném znaku stojí (nebo hned za ním). */
export function slovoZeZnaku(index: IndexKnihy, znak: number): number {
  const znaky = index.znaky;
  if (znaky.length === 0) return 0;
  let od = 0;
  let do_ = znaky.length - 1;
  while (od < do_) {
    const stred = (od + do_ + 1) >> 1;
    if (znaky[stred] <= znak) od = stred;
    else do_ = stred - 1;
  }
  return od;
}

/** Který znak v knize odpovídá pořadí slova. */
export function znakSlova(index: IndexKnihy, slovo: number): number {
  if (index.znaky.length === 0) return 0;
  const kde = Math.min(index.znaky.length - 1, Math.max(0, slovo));
  return index.znaky[kde];
}

export type Nalez = {
  /** Znak v knize, na kterém slyšený úsek začíná. */
  znak: number;
  /** Kolik trojic sedlo, 0-1. */
  shoda: number;
  /** Kolik trojic pro tohle místo hlasovalo - ABSOLUTNĚ, ne v poměru. */
  hlasu: number;
  /** Pozice ve slovech - pro navazující hledání. */
  slovo: number;
};

/**
 * Nejmenší počet slov, se kterým má smysl hledat. Pod tím je to loterie:
 * ze tří slov je jedna jediná trojice, ta se někde v knize najde skoro
 * vždycky a shoda vyjde 100 %, i když je to úplně jiné místo. Přesně tím
 * vodítko skákalo „náhodně" (oprava 2. 12. 2026).
 */
export const SLOV_NEJMENE = 8;

/** A nejmenší počet trojic, které se musí shodnout. */
export const HLASU_NEJMENE = 3;

/**
 * Jak daleko od očekávaného místa se smí nález přijmout bez dalšího ptaní.
 * Čte se dopředu a plynule, takže skok o půl knihy je skoro jistě přeslech.
 */
export const OKNO_ZNAKU = 4000;

/** Kolik hlasů musí mít nález, který chce skočit MIMO okno (přetočení). */
export const HLASU_NA_SKOK = 6;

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

  const znakNa = (zacatek: number) =>
    index.znaky[Math.min(index.znaky.length - 1, Math.max(0, zacatek))] ?? 0;

  /*
   * BLÍZKÉ MÍSTO MÁ PŘEDNOST, ne jen při remíze (oprava 2. 12. 2026:
   * „skáče to random, náhodně").
   *
   * Dřív vyhrál kterýkoliv kout knihy, když měl o hlas víc - a protože
   * rozpoznaná řeč je plná přeslechů, stávalo se to pořád. Jenže text se
   * čte popořadě: místo kousek od toho minulého je mnohem pravděpodobnější
   * než shoda o dvě stě stran dál. Blízký nález proto dostane přídavek,
   * vzdálený musí být o to průkaznější.
   */
  let nejlepsi = -1;
  let nejvic = -1;
  for (const zacatek of hlasy.keys()) {
    const hlasu = sousedni(zacatek);
    const blizko =
      kolemZnaku !== null && Math.abs(znakNa(zacatek) - kolemZnaku) <= OKNO_ZNAKU;
    const vaha = hlasu + (blizko ? 2 : 0);
    if (vaha > nejvic) {
      nejvic = vaha;
      nejlepsi = zacatek;
    }
  }

  if (nejlepsi < 0) return null;

  return {
    znak: znakNa(nejlepsi),
    shoda: Math.min(1, sousedni(nejlepsi) / trojicCelkem),
    hlasu: sousedni(nejlepsi),
    slovo: nejlepsi,
  };
}

/**
 * Má se nálezu věřit? Drží to pohromadě tři podmínky, které musí platit
 * zároveň - každá sama o sobě jde obejít:
 *
 *  - dost slyšených slov (z pár slov se trefí kamkoliv),
 *  - dost shodných trojic (jedna náhodná shoda nestačí),
 *  - a buď je to kousek od místa, kde jsme, nebo je důkazů tolik, že to
 *    vypadá na přetočení jinam.
 */
export function verohodny(
  nalez: Nalez | null,
  slov: number,
  ocekavanyZnak: number | null,
): boolean {
  if (!nalez) return false;
  if (slov < SLOV_NEJMENE) return false;
  if (nalez.hlasu < HLASU_NEJMENE) return false;
  if (ocekavanyZnak === null) return nalez.hlasu >= HLASU_NA_SKOK;
  const dalekoOd = Math.abs(nalez.znak - ocekavanyZnak);
  return dalekoOd <= OKNO_ZNAKU || nalez.hlasu >= HLASU_NA_SKOK;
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
