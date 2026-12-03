/**
 * ZAROVNÁNÍ SLYŠENÉHO S TEXTEM (3. 12. 2026).
 *
 * Tohle je přepis jádra kolegovy aplikace BookReader, která na stejné úloze
 * - zvukař nahrává audioknihu a aplikace sama drží řádek, který herec zrovna
 * čte - roky běží a je doladěná na skutečném provozu. Konstanty v tomhle
 * souboru proto NEJSOU odhad; jsou převzaté a nemá smysl si je vymýšlet znovu.
 *
 * ČÍM SE TO LIŠÍ OD TOHO, CO TU BYLO:
 *
 * Předchozí pokus hledal slyšený úryvek v CELÉ knize naráz a doufal, že
 * správné místo vyhraje hlasováním. Jenže v knize se fráze opakují, takže
 * vodítko skákalo po knize náhodně. Správně se hledá JEN V OKOLÍ místa, kde
 * právě jsme (osmdesát slov zpátky, devadesát dopředu) - čte se popořadě,
 * takže dál to být nemůže. Hledání v celé knize zůstává, ale jen jako záchrana
 * na vyžádání, a se dvojím potvrzením.
 *
 * JAK: lokální zarovnání (Smith-Waterman) posledních ≤ 12 rozpoznaných slov
 * s tím oknem textu. Podobnost slov je měkká, protože rozpoznávání plete
 * koncovky a vlastní jména - „Žitavského" a „žitavskeho" musí sednout, zato
 * „a" a „i" nikdy.
 *
 * Bez Reactu a bez DOM, aby se to dalo spočítat a ověřit.
 */

/** Bez diakritiky, malými, jen písmena a číslice. */
export function normSlovo(slovo: string): string {
  return slovo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function naSlovaNorm(text: string): string[] {
  return text.split(/\s+/).map(normSlovo).filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let radek = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) radek[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    const dalsi = new Array<number>(b.length + 1);
    dalsi[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cena = a[i - 1] === b[j - 1] ? 0 : 1;
      dalsi[j] = Math.min(dalsi[j - 1] + 1, radek[j] + 1, radek[j - 1] + cena);
    }
    radek = dalsi;
  }
  return radek[b.length];
}

/**
 * Jak moc si dvě slova odpovídají, 0-1. Nula znamená „to nejsou tatáž slova".
 *
 * KRÁTKÁ SLOVA JEN PŘESNĚ: u „a", „se", „to" by měkká shoda spojila cokoliv
 * s čímkoliv a zarovnání by se chytlo kdekoliv.
 */
export function podobnostSlov(a: string, b: string): number {
  if (a === b) return 1;
  const kratsi = Math.min(a.length, b.length);
  if (kratsi <= 2) return 0;
  // Useknutá koncovka („Žitavsk" vs „Žitavského") - typický výstup rozpoznávání.
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.8;
  const shoda = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const prah = kratsi <= 4 ? 0.74 : 0.6;
  return shoda >= prah ? shoda : 0;
}

/* ------------------------------------------------------------ konstanty */

/** Okno textu kolem aktuální pozice, ve slovech. */
export const ZPET = 80;
export const DOPREDU = 90;
/** Srážka za každé slovo, o které by se šlo zpátky. */
export const ZPET_ZA_SLOVO = 0.08;
/** Skóre, bez kterého se nesmí couvnout ani skočit daleko dopředu (~4 jasná slova). */
export const SKORE_NA_SKOK = 7;
/** Z rozpoznaného textu se bere jen konec - starší slova už sedla dřív. */
export const SLYSENYCH_NEJVIC = 12;

export type Zarovnani = {
  /** Index posledního vysloveného slova v knize. */
  konec: number;
  /** Surové skóre zarovnání - podle něj se povolují skoky. */
  skore: number;
  /** Kolik slov doopravdy sedlo. */
  shod: number;
  /** O kolik slov dopředu (záporně dozadu) proti očekávané pozici. */
  posun: number;
};

/**
 * Najde, kde v okně kolem `pos` slyšená slova končí. `pos` je index DALŠÍHO
 * očekávaného slova; vrácený `konec + 1` je nová pozice.
 *
 * `null` znamená „tomuhle se nedá věřit" - pozice se pak nehýbe. To je
 * schválně: stát je lepší než dělat, že čte.
 */
export function zarovnej(
  slovaKnihy: string[],
  pos: number,
  slysenaVse: string[],
): Zarovnani | null {
  const slysena = slysenaVse.slice(-SLYSENYCH_NEJVIC);
  const k = slysena.length;
  if (k === 0 || slovaKnihy.length === 0) return null;

  const od = Math.max(0, pos - ZPET);
  const doKonce = Math.min(slovaKnihy.length, pos + DOPREDU);
  const m = doKonce - od;
  if (m <= 0) return null;

  // Smith-Waterman. Vedle skóre se veze i počet skutečných shod - podle něj
  // se nález přijímá, protože vysoké skóre se dá nasbírat i samými „skoro".
  const sirka = k + 1;
  const H = new Float64Array((m + 1) * sirka);
  const S = new Int32Array((m + 1) * sirka);

  let nejSkore = -Infinity;
  let nejSurove = 0;
  let nejKonec = -1;
  let nejShod = 0;
  const ocekavano = pos - 1;

  for (let i = 1; i <= m; i += 1) {
    const slovoKnihy = slovaKnihy[od + i - 1];
    for (let j = 1; j <= k; j += 1) {
      const sim = podobnostSlov(slovoKnihy, slysena[j - 1]);
      const sikmo = H[(i - 1) * sirka + (j - 1)] + (sim > 0 ? 2 * sim : -1);
      const nahoru = H[(i - 1) * sirka + j] - 0.8;
      const vlevo = H[i * sirka + (j - 1)] - 0.8;

      let skore = 0;
      let shod = 0;
      if (sikmo >= nahoru && sikmo >= vlevo && sikmo > 0) {
        skore = sikmo;
        shod = S[(i - 1) * sirka + (j - 1)] + (sim > 0 ? 1 : 0);
      } else if (nahoru >= vlevo && nahoru > 0) {
        skore = nahoru;
        shod = S[(i - 1) * sirka + j];
      } else if (vlevo > 0) {
        skore = vlevo;
        shod = S[i * sirka + (j - 1)];
      }
      H[i * sirka + j] = skore;
      S[i * sirka + j] = shod;

      if (skore <= 0) continue;

      /*
       * ÚPRAVA SKÓRE KANDIDÁTA. Samo o sobě by vyhrálo každé místo, které
       * sedí líp - jenže ne každé je stejně pravděpodobné:
       *  - zhoda má končit u NEJNOVĚJŠÍHO slyšeného slova, jinak vodítko
       *    zaostává o půl věty,
       *  - velký skok dopředu je podezřelý,
       *  - couvání ještě víc (text se čte dopředu).
       */
      const konec = od + i - 1;
      const posun = konec - ocekavano;
      let upravene = skore - 0.5 * (k - j);
      if (posun > 4) upravene -= 0.035 * (posun - 4);
      if (posun < 0) upravene -= ZPET_ZA_SLOVO * -posun;

      if (upravene > nejSkore) {
        nejSkore = upravene;
        nejSurove = skore;
        nejKonec = konec;
        nejShod = shod;
      }
    }
  }

  if (nejKonec < 0) return null;

  const posun = nejKonec - ocekavano;
  const shodNejmene = slysenaVse.length < 3 ? 1 : 2;

  if (nejShod < shodNejmene) return null;
  // Jediné shodné slovo je náhoda - leda že bychom se o ně jen posunuli.
  if (nejShod === 1 && (posun < 0 || posun > 3)) return null;
  // Couvnutí o víc než slovo a velký skok dopředu chtějí pořádný důkaz.
  if (posun < -1 && nejSurove < SKORE_NA_SKOK) return null;
  if (posun > 25 && nejSurove < SKORE_NA_SKOK) return null;

  return { konec: nejKonec, skore: nejSurove, shod: nejShod, posun };
}
