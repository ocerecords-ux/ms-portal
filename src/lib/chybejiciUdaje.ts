/**
 * CO HERCI CHYBÍ K VYPLACENÍ (zadání 2. 12. 2026: „potřebuju, ať nemusím
 * otvírat všechny karty uživatelů u herců, aby se někde v přehledu objevily
 * informace o tom, že tam chybí číslo účtu nebo telefon nebo RČ nebo IČ.
 * Chceme ty údaje u herců doplnit, tak ať víme, kde co chybí teď").
 *
 * Hlídají se tři věci, protože bez nich se honorář nevyplatí a smlouva
 * nenapíše:
 *  - číslo účtu — bez něj není kam poslat peníze,
 *  - telefon — bez něj se s hercem nedomluví frekvence,
 *  - RČ NEBO IČ — stačí jedno. Kdo fakturuje, má IČ; kdo dělá na dohodu, má
 *    rodné číslo. Chtít obojí by znamenalo hlásit chybu u každého.
 *
 * Adresa se schválně nehlídá: je sice na smlouvě, ale doplňuje se sama
 * z formuláře údajů a není kvůli ní potřeba nikoho honit.
 */

export type HerecSUdaji = {
  bankAccount?: string | null;
  phone?: string | null;
  birthNumber?: string | null;
  ic?: string | null;
};

export type ChybejiciUdaj = 'ucet' | 'telefon' | 'rcNeboIc';

export const POPIS_UDAJE: Record<ChybejiciUdaj, string> = {
  ucet: 'číslo účtu',
  telefon: 'telefon',
  rcNeboIc: 'RČ/IČ',
};

/** Prázdné je i pole s mezerami - to v databázi vzniká snadno. */
function vyplneno(hodnota: string | null | undefined): boolean {
  return typeof hodnota === 'string' && hodnota.trim().length > 0;
}

export function chybejiciUdaje(herec: HerecSUdaji): ChybejiciUdaj[] {
  const chybi: ChybejiciUdaj[] = [];
  if (!vyplneno(herec.bankAccount)) chybi.push('ucet');
  if (!vyplneno(herec.phone)) chybi.push('telefon');
  // Jedno z dvojice stačí - viz hlavička souboru.
  if (!vyplneno(herec.birthNumber) && !vyplneno(herec.ic)) chybi.push('rcNeboIc');
  return chybi;
}

/** Krátký výčet do řádku tabulky: „číslo účtu, telefon". */
export function popisChybejicich(chybi: ChybejiciUdaj[]): string {
  return chybi.map((u) => POPIS_UDAJE[u]).join(', ');
}
