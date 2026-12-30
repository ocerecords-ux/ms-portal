/**
 * DANOVE CISLO ZAHRANICNI FIRMY (zadani 30. 12. 2026)
 *
 * Doma mame dve kolonky - IC a DIC. V cizine se tomu rika pokazde jinak a
 * casto je to jen jedno cislo: britsky zivnostnik ma UTR, American EIN, Polak
 * NIP. Nacpat UTR do kolonky "IC" by vypadalo na fakture spatne, proto ma
 * firma jednu kolonku navic a NAZEV se bere podle zeme z adresy.
 *
 * Kdyz zemi v tabulce nemame, rekne se tomu obecne "Danove cislo" - pole tim
 * nezmizi, jen se nepojmenuje presne. Doplnit zemi znamena pridat radek sem.
 */

/** Zeme, kde se poradi IC + DIC, takze kolonka navic nedava smysl. */
const TUZEMSKE_ZEME = ['CZ', 'SK'];

/** Nazev mistniho danoveho cisla. Klic je ISO kod zeme z adresy firmy. */
const NAZVY: Record<string, { cs: string; en: string }> = {
  GB: { cs: 'UTR', en: 'UTR' },
  IE: { cs: 'PPS / Tax number', en: 'PPS / Tax number' },
  US: { cs: 'EIN', en: 'EIN' },
  DE: { cs: 'Steuernummer', en: 'Steuernummer' },
  AT: { cs: 'Steuernummer', en: 'Steuernummer' },
  CH: { cs: 'UID', en: 'UID' },
  PL: { cs: 'NIP', en: 'NIP' },
  HU: { cs: 'Adószám', en: 'Adószám' },
  FR: { cs: 'SIRET', en: 'SIRET' },
  ES: { cs: 'NIF', en: 'NIF' },
  IT: { cs: 'Codice fiscale', en: 'Codice fiscale' },
  NL: { cs: 'KvK / BTW', en: 'KvK / BTW' },
  BE: { cs: 'Ondernemingsnummer', en: 'Enterprise number' },
  DK: { cs: 'CVR', en: 'CVR' },
  SE: { cs: 'Organisationsnummer', en: 'Organisation number' },
  NO: { cs: 'Organisasjonsnummer', en: 'Organisation number' },
  FI: { cs: 'Y-tunnus', en: 'Business ID' },
  PT: { cs: 'NIF', en: 'NIF' },
  RO: { cs: 'CUI', en: 'CUI' },
  SI: { cs: 'Davčna številka', en: 'Tax number' },
  HR: { cs: 'OIB', en: 'OIB' },
  CA: { cs: 'BN', en: 'BN' },
  AU: { cs: 'ABN', en: 'ABN' },
};

const OBECNE = { cs: 'Daňové číslo', en: 'Tax ID' };

/** Ceska nebo slovenska firma - tam staci IC a DIC. */
export function tuzemskaZeme(zeme?: string | null): boolean {
  return TUZEMSKE_ZEME.includes((zeme || 'CZ').trim().toUpperCase());
}

/** Jak se v dane zemi jmenuje danove cislo. */
export function nazevDanovehoCisla(zeme?: string | null, jazyk: 'cs' | 'en' = 'cs'): string {
  const kod = (zeme || '').trim().toUpperCase();
  const nalez = NAZVY[kod] ?? OBECNE;
  return jazyk === 'en' ? nalez.en : nalez.cs;
}
