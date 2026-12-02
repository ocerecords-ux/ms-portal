/**
 * KTERÉ DATUM JE U PROJEKTU TO ROZHODNÉ (zadání 2. 12. 2026: „když zadávám
 * nový projekt a je to reklama, tak mi to nabídne jen datum vydání, což je
 * špatně. Máme tam mít jen datum dokončení" a hned k tomu „a Bruno tím pádem
 * nemůže řvát, že nemáme datum vydání").
 *
 * Projekt má dvě data: `endDate` je NÁŠ termín dokončení a `releaseDate` den,
 * kdy to vydá klient. Dávají smysl každé jinde:
 *
 *  - u AUDIOKNIHY je rozhodné vydání - podle něj se plánuje celá výroba,
 *  - u všeho ostatního (reklamy, spoty, dabing) žádné „vydání" není. Klient
 *    si spot pustí, kdy chce; nás zavazuje datum, kdy ho odevzdáme.
 *
 * PROČ TO MÁ VLASTNÍ SOUBOR: dokud tohle pravidlo žilo zvlášť v zakládacím
 * formuláři a zvlášť v Brunovi, rozešlo se. Formulář se ptal podle toho, jestli
 * má položka ceníku zaškrtnutý „Rodný list" - kdo to u typu reklamy zapomněl
 * zaškrtnout, dostal kolonku „datum vydání". A Bruno pak u téže reklamy hlásil,
 * že datum vydání chybí, přestože tam nikdy být nemělo. Teď se obojí ptá tady.
 */

/** Je ten typ projektu audiokniha? Rozhoduje položka ceníku, ne název. */
export function jeAudiokniha(
  projectType: string | null | undefined,
  typAudioknihy: string | null | undefined,
): boolean {
  return Boolean(projectType) && Boolean(typAudioknihy) && projectType === typAudioknihy;
}

/**
 * Které z obou dat se u projektu vyplňuje a sleduje.
 * `vydani` jen u audioknih, jinak vždycky `dokonceni`.
 */
export function druhDatumu(
  projectType: string | null | undefined,
  typAudioknihy: string | null | undefined,
): 'vydani' | 'dokonceni' {
  return jeAudiokniha(projectType, typAudioknihy) ? 'vydani' : 'dokonceni';
}

/**
 * Rozhodné datum projektu - to, podle kterého se hlídá termín. U audioknihy
 * vydání, jinak dokončení. `null` znamená, že projekt termín nemá.
 */
export function rozhodneDatum(
  projekt: {
    projectType?: string | null;
    endDate?: Date | null;
    releaseDate?: Date | null;
  },
  typAudioknihy: string | null | undefined,
): Date | null {
  return druhDatumu(projekt.projectType, typAudioknihy) === 'vydani'
    ? (projekt.releaseDate ?? null)
    : (projekt.endDate ?? null);
}
