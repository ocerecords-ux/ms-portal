import type { Zarovnani } from '@/lib/zarovnani';

/**
 * PRAVIDLA PROTI SKÁKÁNÍ (3. 12. 2026, přepis z kolegova BookReaderu).
 *
 * Samotné zarovnání je dobré, ale asi jednou za tři minuty ukáže o řádek
 * výš. Důvody jsou dva a oba jdou spravit tady, ne v zarovnání:
 *
 *  - poslední slovo v okně bývá useknuté, takže shoda vyjde o slovo nebo dvě
 *    dřív, než se doopravdy čte,
 *  - v knize se opakují jména a fráze, takže o pár vět zpátky občas sedne
 *    skoro stejně dobře jako tady.
 *
 * Proto: DOPŘEDU SE JDE HNED, ZPÁTKY AŽ PO POTVRZENÍ. Couvnutí o jedno až tři
 * slova je skoro jistě ten useknutý konec a ignoruje se úplně. Větší návrat
 * (zvukař nechal herce opakovat) se zapamatuje a provede se, teprve když ho
 * další rozpoznání potvrdí - zpoždění je asi půl vteřiny a za to stojí.
 */

export type StavSledovani = {
  /** Index dalšího očekávaného slova knihy. */
  slovo: number;
  /** Návrat, který čeká na potvrzení. */
  ceka: { slovo: number; cas: number } | null;
  /** Kolik rozpoznání po sobě se nechytlo - podle toho se nabízí záchrana. */
  neuspechu: number;
  /** Vteřina posledního rozpoznání, kterému se věřilo. */
  potvrzenoV: number;
};

/** Couvnutí nanejvýš o tolik slov je useknutý konec okna, ne oprava. */
export const ZPET_IGNOROVAT = 3;

/** Jak dlouho se čeká na potvrzení návratu. */
export const POTVRZENI_S = 4;

/** V jakém rozmezí slov musí potvrzení padnout, aby šlo o totéž místo. */
export const POTVRZENI_PRED = 3;
export const POTVRZENI_ZA = 15;

/** Po kolika marných pokusech za sebou má smysl hledat v celé knize. */
export const NEUSPECHU_NA_ZACHRANU = 3;

export function zacni(slovo: number, cas: number): StavSledovani {
  return { slovo, ceka: null, neuspechu: 0, potvrzenoV: cas };
}

export function slysel(
  stav: StavSledovani,
  nalez: Zarovnani | null,
  cas: number,
): StavSledovani {
  if (!nalez) {
    return { ...stav, neuspechu: stav.neuspechu + 1 };
  }

  const nove = nalez.konec + 1;
  const rozdil = nove - stav.slovo;

  // Dopředu (a na místě) se jde hned - to je běžné čtení.
  if (rozdil >= 0) {
    return { slovo: nove, ceka: null, neuspechu: 0, potvrzenoV: cas };
  }

  // Drobné couvnutí = useknutý konec okna. Pozice se nehýbe.
  if (rozdil >= -ZPET_IGNOROVAT) {
    return { ...stav, ceka: null, neuspechu: 0, potvrzenoV: cas };
  }

  // Větší návrat jen po potvrzení druhým rozpoznáním.
  const ceka = stav.ceka;
  if (
    ceka &&
    cas - ceka.cas <= POTVRZENI_S &&
    nove >= ceka.slovo - POTVRZENI_PRED &&
    nove <= ceka.slovo + POTVRZENI_ZA
  ) {
    return { slovo: nove, ceka: null, neuspechu: 0, potvrzenoV: cas };
  }

  return { ...stav, ceka: { slovo: nove, cas }, neuspechu: 0, potvrzenoV: cas };
}

/**
 * Skok podle hledání v celé knize - taky až po dvojím potvrzení. Jediný nález
 * nestačí: při rozprávění mimo text (předmluva, režijní poznámka) se v knize
 * najde skoro cokoliv.
 */
export function zachrana(
  stav: StavSledovani,
  slovo: number,
  cas: number,
): StavSledovani {
  const ceka = stav.ceka;
  if (ceka && slovo >= ceka.slovo - 2 && slovo <= ceka.slovo + POTVRZENI_ZA) {
    return { slovo, ceka: null, neuspechu: 0, potvrzenoV: cas };
  }
  return { ...stav, ceka: { slovo, cas } };
}
