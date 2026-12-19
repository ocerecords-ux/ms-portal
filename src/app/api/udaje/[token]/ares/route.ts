import { NextRequest, NextResponse } from 'next/server';
import { najdiVAresu } from '@/lib/ares';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';
import { najdiPlatnou } from '@/lib/pozvankaUdaju';

/**
 * VYHLEDÁNÍ FIRMY V ARESU Z VEŘEJNÉHO FORMULÁŘE (zadání 16. 9. 2026:
 * „u firem IČ — tam jim to dovolí vyhledat z databáze ARES").
 *
 * Ptát se registru smí jen ten, kdo drží platný odkaz. Bez té podmínky by
 * z portálu byla veřejná čtečka ARESu pro kohokoliv.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const pozvanka = await najdiPlatnou(params.token);
  if (!pozvanka) return odpovedChyby('chybaApi.odkazUzNeplati', 404);

  // Důvod z registru chodí klíčem (dávka 7as) - formulář údajů si ho přeloží
  // sám, i když na něm žádný provider není: jazyk má propem z adresy.
  const vysledek = await najdiVAresu(req.nextUrl.searchParams.get('ico'));
  if (!vysledek.ok) {
    return vysledek.hodnoty
      ? odpovedChybyS(vysledek.klic, vysledek.hodnoty, vysledek.status)
      : odpovedChyby(vysledek.klic, vysledek.status);
  }
  return NextResponse.json(vysledek.udaje);
}
