import { najdiVKnize, naSlova, SHODA_STACI, type IndexKnihy } from '@/lib/lokalizaceTextu';

/**
 * ČASOVÁ OSA STOPY (zadání 2. 12. 2026: „potřebuju, ať to prostě poslouchá
 * ten text z přehrávače a hledá ho v PDF a podle toho ho posouvá").
 *
 * Tohle je ta spojka, která z rozpoznaných slov udělá odpověď na otázku
 * „v kolikáté vteřině se čte který znak". Vzniká JEDNOU na stopu, ne za běhu:
 * prohlížeč stopu projde, osa se uloží a vodítko z ní pak jen čte. Nic
 * neposlouchá, nic neběží na pozadí a přetáčení funguje samo od sebe.
 *
 * JAK SE TO PÁRUJE: rozpoznaná slova se berou po oknech (osm slov, posun
 * o čtyři) a každé okno se hledá v textu. Co se najde dost jistě, to je bod
 * osy. Okna se překrývají schválně - rozpoznávání vlastní jména plete
 * a jednotlivé okno se netrefí; sousední ale ano, a špatný bod pak vypadne
 * jako nespojitost.
 *
 * MEZI BODY SE DOPOČÍTÁVÁ. Mezi dvěma body se čte rovnoměrně, takže vodítko
 * klouže a neskáče; za posledním bodem se pokračuje posledním tempem.
 */

export type BodOsy = { cas: number; znak: number };

export type SlovoSCasem = { slovo: string; cas: number };

const OKNO = 8;
const POSUN = 4;

/**
 * Z rozpoznaných slov a textu udělá osu. Body jsou setříděné podle času
 * a rostoucí i ve znacích - couvnutí zpátky znamená, že se okno netrefilo.
 */
export function sestavOsu(slova: SlovoSCasem[], index: IndexKnihy): BodOsy[] {
  const body: BodOsy[] = [];

  for (let i = 0; i + OKNO <= slova.length; i += POSUN) {
    const okno = slova.slice(i, i + OKNO);
    const hledana = naSlova(okno.map((s) => s.slovo).join(' '));
    const posledni = body[body.length - 1];
    const nalez = najdiVKnize(index, hledana, posledni ? posledni.znak : null);
    if (!nalez || nalez.shoda < SHODA_STACI) continue;
    body.push({ cas: okno[0].cas, znak: nalez.znak });
  }

  return ocisti(body);
}

/**
 * Vyhodí body, které couvají. Čtený text jde dopředu, takže bod ukazující
 * zpátky je přeslech - a jeden takový by vodítko vrátil o stránku zpět.
 */
export function ocisti(body: BodOsy[]): BodOsy[] {
  const serazene = [...body].sort((a, b) => a.cas - b.cas);
  const cisto: BodOsy[] = [];
  for (const bod of serazene) {
    const posledni = cisto[cisto.length - 1];
    if (posledni && bod.znak <= posledni.znak) continue;
    if (posledni && bod.cas - posledni.cas < 0.2) continue;
    cisto.push(bod);
  }
  return cisto;
}

/**
 * Který znak se čte v dané vteřině. Mezi body rovnoměrně, za posledním bodem
 * posledním známým tempem - jinak by vodítko na konci stopy stálo.
 */
export function znakVCaseOsy(osa: BodOsy[], cas: number, zalozniTempo: number): number {
  if (osa.length === 0) return Math.max(0, cas * zalozniTempo);
  if (cas <= osa[0].cas) {
    // Před prvním bodem se počítá zpátky - začátek stopy bývá znělka nebo
    // ticho, takže tam ještě žádné slovo nepadlo.
    return Math.max(0, osa[0].znak - (osa[0].cas - cas) * zalozniTempo);
  }

  // Binárně: osa má u kapitoly klidně stovky bodů a čte se každý snímek.
  let od = 0;
  let do_ = osa.length - 1;
  while (od < do_) {
    const stred = (od + do_ + 1) >> 1;
    if (osa[stred].cas <= cas) od = stred;
    else do_ = stred - 1;
  }

  const a = osa[od];
  const b = osa[od + 1];
  if (!b) {
    const tempo = tempoOsy(osa, zalozniTempo);
    return a.znak + (cas - a.cas) * tempo;
  }
  const podil = (cas - a.cas) / Math.max(0.001, b.cas - a.cas);
  return a.znak + (b.znak - a.znak) * podil;
}

/** Průměrné tempo osy - na dopočítání za posledním bodem. */
export function tempoOsy(osa: BodOsy[], zalozni: number): number {
  if (osa.length < 2) return zalozni;
  const prvni = osa[0];
  const posledni = osa[osa.length - 1];
  const doba = posledni.cas - prvni.cas;
  const znaku = posledni.znak - prvni.znak;
  return doba > 1 && znaku > 0 ? znaku / doba : zalozni;
}

/** Jak velký kus stopy se povedlo spárovat - 0 až 1. Pod 0,3 je to k ničemu. */
export function pokrytiOsy(osa: BodOsy[], delkaStopy: number): number {
  if (osa.length < 2 || delkaStopy <= 0) return 0;
  return Math.min(1, (osa[osa.length - 1].cas - osa[0].cas) / delkaStopy);
}
