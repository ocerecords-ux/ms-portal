import { NeprecteneVedleDoku } from './NeprecteneVedleDoku';
import { PripominkyVedleDoku } from './PripominkyVedleDoku';

/**
 * SLOUPEC U PRAVÉ HRANY, VEDLE POUTKA PANELU.
 *
 * Visí tu dvě věci: nahoře karty připomínek na režii a schůzku (zadání
 * 4. 12. 2026), pod nimi kolečka nepřečtených rozhovorů (zadání 12. 9. 2026).
 *
 * PROČ JEDEN OBAL: do 4. 12. 2026 si každá komponenta držela vlastní
 * `fixed` - karty na `top-6`, kolečka na `top-28`. Karty tím skončily pod
 * horní lištou a nebyly vůbec vidět. Teď o umístění rozhoduje jedno místo
 * a obojí se skládá pod sebe: karta odroluje kolečka níž, ne přes ně.
 *
 * `top-28` je kousek pod horní lištou, `right-[52px]` nalevo od poutka
 * panelu - stejná svislice, na kterou je člověk zvyklý.
 */
export function SloupecVedleDoku() {
  return (
    <div className="fixed right-[52px] top-28 z-40 flex flex-col items-end gap-2.5">
      <PripominkyVedleDoku />
      <NeprecteneVedleDoku />
    </div>
  );
}
