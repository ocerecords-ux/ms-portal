/**
 * TELEFONNÍ ČÍSLA V JEDNOM TVARU (zadání 19. 12. 2026: „pojďme předělat ty
 * tel. čísla v jednotném formátu").
 *
 * V seznamu lidí stálo vedle sebe „+420 775 939 457", „+420604121823",
 * „776371768" a „+37129985597". Každý to psal po svém, podle toho, odkud to
 * zkopíroval. Špatně se to čte, nedá se podle toho hledat a hlavně se na
 * takové číslo nedá nic poslat - SMS brána chce tvar +420777123456.
 *
 * JEDEN TVAR PRO VŠECHNO: `+420 777 123 456` - mezinárodní předvolba a za ní
 * trojice číslic. U zahraničních čísel stejně: `+371 299 855 97` není hezké,
 * takže se zbytek dělí po trojicích a poslední skupina si vezme i zbytek
 * (`+33 638 258 221`). Důležité je, že je to pokaždé stejné.
 *
 * ČESKÉ ČÍSLO BEZ PŘEDVOLBY dostane +420 - devět číslic je u nás jednoznačné.
 * Co nedává smysl (šest číslic, písmena, dvě čísla v jednom poli), se NECHÁ
 * BÝT tak, jak to člověk napsal: radši nesjednocené než vymyšlené. Proto
 * funkce vrací původní text, když si neví rady.
 */

/**
 * Předvolby, které umíme oddělit od zbytku čísla. Hledá se nejdelší shoda,
 * takže „420" vyhraje nad „42". Seznam je schválně krátký - jsou v něm země,
 * odkud máme lidi a klienty; co v něm není, se jen zapíše s plusem a rozdělí
 * po trojicích.
 */
const PREDVOLBY = [
  '420', // Česko
  '421', // Slovensko
  '43', // Rakousko
  '44', // Velká Británie
  '48', // Polsko
  '49', // Německo
  '31', // Nizozemsko
  '32', // Belgie
  '33', // Francie
  '34', // Španělsko
  '36', // Maďarsko
  '39', // Itálie
  '40', // Rumunsko
  '41', // Švýcarsko
  '45', // Dánsko
  '46', // Švédsko
  '47', // Norsko
  '351', // Portugalsko
  '352', // Lucembursko
  '353', // Irsko
  '358', // Finsko
  '359', // Bulharsko
  '370', // Litva
  '371', // Lotyšsko
  '372', // Estonsko
  '380', // Ukrajina
  '385', // Chorvatsko
  '386', // Slovinsko
  '1', // USA a Kanada
  '7', // Rusko a Kazachstán
  '52', // Mexiko
  '55', // Brazílie
  '61', // Austrálie
  '81', // Japonsko
  '82', // Jižní Korea
  '86', // Čína
  '91', // Indie
  '971', // Spojené arabské emiráty
  '972', // Izrael
];

/** Zbytek čísla po trojicích; poslední skupina spolkne osamocenou číslici. */
function poTrojicich(cislice: string): string {
  const skupiny: string[] = [];
  let zbytek = cislice;
  while (zbytek.length > 4) {
    skupiny.push(zbytek.slice(0, 3));
    zbytek = zbytek.slice(3);
  }
  if (zbytek) skupiny.push(zbytek);
  return skupiny.join(' ');
}

/**
 * Jednotný tvar čísla, nebo původní text, když se nepozná.
 * `null` jen u prázdného vstupu.
 */
export function sjednotTelefon(vstup: string | null | undefined): string | null {
  const puvodni = String(vstup ?? '').trim();
  if (!puvodni) return null;

  // Písmena (linka, poznámka „po 18h") jsou znamení, že to není jen číslo.
  if (/[a-zA-Zá-žÁ-Ž]/.test(puvodni)) return puvodni;

  let text = puvodni.replace(/[^\d+]/g, '');
  if (text.startsWith('00')) text = `+${text.slice(2)}`;
  const melPlus = text.startsWith('+');
  const cislice = text.replace(/\D/g, '');
  if (!cislice) return puvodni;

  let mezinarodni: string;
  if (melPlus) {
    mezinarodni = cislice;
  } else if (cislice.length === 9) {
    // Devítimístné bez předvolby je české (mobil i pevná linka).
    mezinarodni = `420${cislice}`;
  } else if (cislice.length === 12 && cislice.startsWith('420')) {
    mezinarodni = cislice;
  } else {
    // Krátké, dlouhé, nebo nejasné - nechat tak, jak to člověk napsal.
    return puvodni;
  }

  if (mezinarodni.length < 8 || mezinarodni.length > 15) return puvodni;

  const predvolba = PREDVOLBY.filter((p) => mezinarodni.startsWith(p)).sort(
    (a, b) => b.length - a.length,
  )[0];
  if (!predvolba) return `+${mezinarodni}`;

  const zbytek = mezinarodni.slice(predvolba.length);
  if (!zbytek) return `+${mezinarodni}`;
  return `+${predvolba} ${poTrojicich(zbytek)}`;
}

/**
 * Tvar pro stroje: `+420777123456` bez mezer. Tohle chce SMS brána i odkaz
 * `tel:`; pro oko je od toho `sjednotTelefon`.
 */
export function telefonProStroj(vstup: string | null | undefined): string | null {
  const sjednocene = sjednotTelefon(vstup);
  if (!sjednocene) return null;
  const text = sjednocene.replace(/[^\d+]/g, '');
  return text.startsWith('+') && text.length >= 9 ? text : null;
}
