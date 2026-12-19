import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { najdiVAresu } from '@/lib/ares';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Nacteni udaju firmy z ARES podle ICO (zadani 6. 9. 2026: "bylo by dobré,
// kdyby šlo údaje načíst z registru podle IČ").
//
// Samotne dotazovani sedi v lib/ares.ts - ptaji se na nej dve mista, tohle je
// to pro prihlaseneho cloveka v administraci.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  // Důvod z registru chodí klíčem (dávka 7as) - formulář firmy si ho přeloží
  // přes `hlaskaChyby`, stejně jako u ostatních rout od dávky 7o.
  const vysledek = await najdiVAresu(req.nextUrl.searchParams.get('ico'));
  if (!vysledek.ok) {
    return vysledek.hodnoty
      ? odpovedChybyS(vysledek.klic, vysledek.hodnoty, vysledek.status)
      : odpovedChyby(vysledek.klic, vysledek.status);
  }
  return NextResponse.json(vysledek.udaje);
}
