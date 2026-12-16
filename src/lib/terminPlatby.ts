/**
 * PŘEDPOKLÁDANÝ TERMÍN PLATBY FAKTURY OD TÝMU (zadání 16. 12. 2026:
 * „u týmu nastavit předpokládaný termín platby faktury. Defaultně datum
 * podle splatnosti, kterou uvedou na faktuře, a s možností, že ho nastavím
 * ručně, když budu vědět, že nejsem schopen do té doby zaplatit").
 *
 * JEDNO MÍSTO PRO VÝPOČET. Výchozí termín je splatnost z faktury a ruční
 * termín ji přebíjí. V databázi leží jen ten ruční (viz `Expense.terminPlatby`
 * ve schématu), takže se výchozí sám hýbe, když účetní splatnost opraví.
 * Obrazovka v Dokladech i přehled ve Výkazech musí počítat stejně - proto
 * to není napsané dvakrát.
 */

export type ZdrojTerminu = 'RUCNI' | 'SPLATNOST' | 'ZADNY';

export type Termin = {
  /** Kdy to podle nás odejde. `null` = faktura nemá ani splatnost. */
  datum: Date | null;
  /** Odkud datum je - podle toho se liší popisek na obrazovce. */
  zdroj: ZdrojTerminu;
};

/** Spočítá termín platby z dokladu. Ruční termín má přednost před splatností. */
export function terminPlatby(doklad: {
  dueDate?: Date | string | null;
  terminPlatby?: Date | string | null;
}): Termin {
  const rucni = naDatum(doklad.terminPlatby);
  if (rucni) return { datum: rucni, zdroj: 'RUCNI' };

  const splatnost = naDatum(doklad.dueDate);
  if (splatnost) return { datum: splatnost, zdroj: 'SPLATNOST' };

  return { datum: null, zdroj: 'ZADNY' };
}

/**
 * SMÍ SE TERMÍN U TOHOHLE DOKLADU VŮBEC ŘEŠIT? (rozhodnutí 16. 12. 2026:
 * „jen faktury od týmu"). Doklad ze schránky ani drobná účtenka termín
 * nemají - není komu ho slibovat.
 */
export function jeFakturaOdTymu(doklad: { nahralId?: string | null }): boolean {
  return Boolean(doklad.nahralId);
}

function naDatum(hodnota: Date | string | null | undefined): Date | null {
  if (!hodnota) return null;
  const d = hodnota instanceof Date ? hodnota : new Date(hodnota);
  return Number.isNaN(d.getTime()) ? null : d;
}
