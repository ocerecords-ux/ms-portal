/**
 * PLYNULÉ VEDENÍ VODÍTKA (oprava 2. 12. 2026: „vybere si to místo a pak to
 * přeskakuje po řádcích").
 *
 * Rozpoznávání dává polohu po kouscích a nepřesně - jednou o řádek dopředu,
 * podruhé o řádek zpátky. Kdyby se vodítko po každém nálezu přeneslo rovnou
 * tam, poskakuje: přesně to se dělo.
 *
 * Tady se proto nedrží poloha, ale JÍZDA: odkud se vyjelo, kdy, a jak rychle
 * se čte. Poloha se z toho kdykoliv dopočítá, takže mezi nálezy plyne sama.
 * Nález polohu nepřepíše - jen ji POOPRAVÍ:
 *
 *  - malá odchylka (pár řádků) → přitáhne se jen z části a hlavně se o kousek
 *    upraví tempo, takže se chyba sama dorovná a nikde to necukne,
 *  - velká odchylka → to už není nepřesnost, ale přetočení jinam nebo
 *    jiná kapitola, a tam se vodítko přenese rovnou,
 *  - couvnutí o kousek zpátky se ignoruje: text se čte dopředu, takže
 *    nález „o řádek zpět" je skoro vždycky přeslech.
 *
 * Je to schválně bez Reactu a bez DOM, aby se to dalo spočítat a ověřit.
 */

export type Vedeni = {
  /** Znak, na kterém jízda začala. */
  znak0: number;
  /** Vteřina stopy, ve které tam vodítko bylo. */
  cas0: number;
  /** Znaků za vteřinu. */
  tempo: number;
  /**
   * Nález, který chtěl skočit daleko a čeká na potvrzení. Jeden takový
   * nález nestačí - v nahrávce je hudba, pauzy i přeřeky a rozpoznávání
   * z nich umí vyrobit větu, která se v knize někde najde. Teprve když to
   * druhý nález potvrdí, vodítko se přenese.
   */
  cekaNaSkok?: { znak: number; cas: number } | null;
  /** Vteřina posledního nálezu, kterému se věřilo. */
  potvrzenoV: number;
};

/**
 * Jak dlouho se smí jet „po paměti". Když se model tak dlouho netrefí,
 * vodítko se zastaví a řekne to - jet dál by znamenalo DĚLAT, ŽE ČTE
 * (oprava 2. 12. 2026: „skočí si to na nějaké místo v PDF a tam to dělá
 * jako, že čte"). Stát a přiznat se je použitelnější než plynulý nesmysl.
 */
export const BEZ_POTVRZENI_S = 20;

/** Odchylka, od které už to není nepřesnost, ale skok jinam. */
export const SKOK_ZNAKU = 1200;

/** Meze tempa - mimo ně to není čtená řeč, ale chyba v nálezu. */
export const TEMPO_MIN = 4;
export const TEMPO_MAX = 40;

/** Jak velký kus odchylky se přitáhne hned. Zbytek dorovná tempo. */
const PRITAZENI = 0.35;

/** O kolik se smí tempo upravit jedním nálezem. */
const KROK_TEMPA = 1.2;

export function zacni(znak: number, cas: number, tempo: number): Vedeni {
  return { znak0: znak, cas0: cas, tempo: omez(tempo), cekaNaSkok: null, potvrzenoV: cas };
}

export function pozice(v: Vedeni, cas: number): number {
  // Bez čerstvého potvrzení se dál nejede - viz BEZ_POTVRZENI_S.
  const kam = Math.min(cas, v.potvrzenoV + BEZ_POTVRZENI_S);
  return Math.max(0, v.znak0 + (kam - v.cas0) * v.tempo);
}

/** Jede vodítko podle slyšeného, nebo už jen stojí a čeká na potvrzení? */
export function ztraceno(v: Vedeni, cas: number): boolean {
  return cas > v.potvrzenoV + BEZ_POTVRZENI_S;
}

function omez(tempo: number): number {
  if (!Number.isFinite(tempo)) return 14;
  return Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, tempo));
}

/**
 * Zapracuje nález. Vrací nové vedení - `null` znamená „tenhle nález se
 * zahazuje", protože by vodítko jen rozhoupal.
 */
export function oprav(
  v: Vedeni,
  cas: number,
  nalezenyZnak: number,
): Vedeni | null {
  const ocekavano = pozice(v, cas);
  const chyba = nalezenyZnak - ocekavano;

  // Skok jinam (jiná kapitola, přetočení) - ale až na druhý nález, který
  // ho potvrdí. Jediný nález na to nestačí, viz `cekaNaSkok`.
  if (Math.abs(chyba) > SKOK_ZNAKU) {
    const ceka = v.cekaNaSkok;
    if (ceka) {
      const kamByDojel = ceka.znak + (cas - ceka.cas) * v.tempo;
      if (Math.abs(nalezenyZnak - kamByDojel) <= SKOK_ZNAKU) {
        return { znak0: nalezenyZnak, cas0: cas, tempo: v.tempo, cekaNaSkok: null, potvrzenoV: cas };
      }
    }
    // Zapamatuje se a jede se dál po svém.
    return { ...v, cekaNaSkok: { znak: nalezenyZnak, cas } };
  }

  // Couvnutí o kousek je skoro vždycky přeslech - text jde dopředu.
  if (chyba < -120) return null;

  /*
   * Tempo se upraví podle toho, jak dlouho jízda běží. Když nález přijde
   * po deseti vteřinách a jsme o sto znaků napřed, znamená to deset znaků
   * za vteřinu navíc - ale opatrně, po malých krocích, ať se to nerozkmitá.
   */
  const doba = Math.max(1, cas - v.cas0);
  const uprava = Math.max(-KROK_TEMPA, Math.min(KROK_TEMPA, chyba / doba));
  const noveTempo = omez(v.tempo + uprava);

  // Nová jízda začíná tam, kde jsme teď, posunutá o část odchylky. Nikdy
  // ne zpátky: to by bylo to poskakování.
  const posunuto = Math.max(ocekavano, ocekavano + chyba * PRITAZENI);
  return { znak0: posunuto, cas0: cas, tempo: noveTempo, cekaNaSkok: null, potvrzenoV: cas };
}
