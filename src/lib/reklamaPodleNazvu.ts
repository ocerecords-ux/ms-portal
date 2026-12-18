/**
 * JE TO REKLAMA? POZNÁ SE TO Z NÁZVU PROJEKTU (zadání 18. 12. 2026:
 * „musíš to brát podle názvu").
 *
 * Pravidlo `jeReklamniProjekt` z lib/reklamniProjekt.ts stojí na typu projektu
 * z ceníku a na zaškrtávátkách firmy - a ta u starých zakázek z Caflou
 * vyplněná nejsou, takže ve výročním přehledu vyšlo deset reklam místo
 * stovek. Pro POČÍTÁNÍ se proto rozhoduje podle názvu zakázky, kde slovo
 * „spot" nebo „znělka" stojí skoro vždycky.
 *
 * Pozor, tohle je JEN PRO PŘEHLED. Na stavy projektu, rodný list a notifikace
 * se dál používá původní pravidlo: tam by hádání podle názvu bylo nebezpečné
 * (přejmenovaná zakázka by si přepnula celou cestu projektu), kdežto ve
 * výročním součtu je špatně zařazený řádek vidět a dá se opravit slovem navíc.
 *
 * Diakritika a velikost písmen nehrají roli - „ZNĚLKA" i „znelka" projdou.
 */

/**
 * Slova, po kterých je zakázka reklama. Krátká slova mají hranici slova, ať
 * se „tv" nechytne uprostřed jiného; kmeny jako „reklam" se hledají kdekoliv,
 * aby pokryly všechny pády.
 */
export const SLOVA_REKLAMY: { slovo: string; vzor: RegExp }[] = [
  { slovo: 'spot', vzor: /\bspot/ },
  { slovo: 'reklama', vzor: /reklam/ },
  { slovo: 'znělka', vzor: /znelk/ },
  { slovo: 'jingle', vzor: /jingl/ },
  { slovo: 'kampaň', vzor: /kampan/ },
  { slovo: 'upoutávka', vzor: /upoutav/ },
  { slovo: 'trailer', vzor: /\btrailer/ },
  { slovo: 'teaser', vzor: /\bteaser/ },
  { slovo: 'promo', vzor: /\bpromo/ },
  { slovo: 'rozhlas', vzor: /rozhlas/ },
  { slovo: 'rádio', vzor: /\bradio/ },
  { slovo: 'TV', vzor: /\btv\b/ },
  { slovo: 'sponzorský vzkaz', vzor: /sponzor/ },
  { slovo: 'podcast', vzor: /podcast/ },
];

/** Malá písmena bez diakritiky - „ZNĚLKA" a „znelka" mají vyjít stejně. */
export function bezDiakritiky(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Které slovo v názvu rozhodlo, že je to reklama. `null` = žádné, tedy
 * audiokniha. Slovo se vrací schválně: v přehledu je u každé reklamy vidět,
 * proč tam je, takže se špatné zařazení pozná na první pohled.
 */
export function slovoReklamy(nazev: string | null | undefined): string | null {
  const text = bezDiakritiky(nazev?.trim() ?? '');
  if (!text) return null;
  for (const s of SLOVA_REKLAMY) {
    if (s.vzor.test(text)) return s.slovo;
  }
  return null;
}
