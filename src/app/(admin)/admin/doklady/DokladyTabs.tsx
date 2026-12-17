import { ZalozkyLista } from '@/components/ZalozkyLista';
import { prisma } from '@/lib/db';
import { poradiZalozek } from '@/lib/zalozkyServer';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';
import { ZALOZKY_DOKLADU } from './zalozkyDokladu';

/**
 * Záložky sekce Doklady.
 *
 * Od 29. 9. 2026 je vykreslování i přeskládávání společné pro celý portál -
 * viz components/ZalozkyLista.tsx. Tady zůstává jen seznam záložek a to, kdo
 * kterou vidí.
 */

/**
 * `banka` = vidí tenhle člověk sekci Banka? Párování plateb a napojení účtu
 * vidí jen ten, kdo to má dovolené u účtu (zadání 17. 9. 2026: „nastavení
 * a párování banky bych měl vidět jen já a Bára Šiblová").
 *
 * `pokladna` = totéž pro hotovostní pokladnu (23. 10. 2026). Je to vlastní
 * právo, ne tentýž příznak: hotovost a bankovní účet se můžou rozejít.
 */
export async function DokladyTabs({
  banka = false,
  pokladna = false,
}: {
  banka?: boolean;
  pokladna?: boolean;
}) {
  const jazyk = nactiJazyk();

  /**
   * ODZNAK U VÝDAJŮ (zadání 17. 12. 2026: „kdyby mi ve Výdajích u nápisu
   * záložky visel nějaký odznak, že tam má nezařazené výdaje").
   *
   * Nezařazené doklady jsou jediná věc v Dokladech, která opravdu čeká na
   * člověka - dokud je někdo neprojde, nejsou v součtech ani v přehledech.
   * Počítají se napříč firmami schválně: u čerstvě došlé pošty ještě není
   * vyplněné, čí je, takže by je přepínač firmy schoval.
   */
  const nezarazenych = await prisma.expense
    .count({ where: { stav: 'NEZARAZENY' } })
    .catch(() => 0);

  const zalozky = ZALOZKY_DOKLADU.filter(
    (z) => (z.klic !== 'banka' || banka) && (z.klic !== 'pokladna' || pokladna),
  ).map((z) => ({
    klic: z.klic,
    href: z.href,
    nazev: prelozit(jazyk, z.preklad),
    odznak: z.klic === 'vydaje' ? nezarazenych : undefined,
  }));

  return <ZalozkyLista sekce="doklady" zalozky={zalozky} poradi={await poradiZalozek('doklady')} />;
}
