import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChybyVJazyce } from '@/lib/chybyApi';
import { pripojUcet, type ChybaInstagramu } from '@/lib/instagramServer';
import { nactiJazyk } from '@/lib/jazykServer';

/** Návrat z přihlášení u Instagramu (22. 9. 2026) - uloží token a vrátí do Studií. */
export const dynamic = 'force-dynamic';

/**
 * DŮVOD JDE DO ADRESY VEDLE SVÉHO KLÍČE (dávka 7am, 4. 12. 2026).
 *
 * Routa nepošle JSON, ale přesměruje do Studií a důvod podá v adrese -
 * překládá si ho až obrazovka, stejně jako u `{ error, klic }` z dávky 7o.
 * Proto jsou v adrese tři parametry: `instagram` je hotová věta (zdroj
 * pravdy, pravidlo 1 - a u hlášek od Mety to je jediné, co máme),
 * `instagramKlic` je klíč do slovníku, když si větu píše portál sám,
 * a `instagramStav` je číslo do značky `{stav}`.
 */
function duvodDoAdresy(zpet: URL, duvod: ChybaInstagramu): void {
  zpet.searchParams.set('instagram', duvod.chyba);
  if (duvod.klic) zpet.searchParams.set('instagramKlic', duvod.klic);
  const stav = duvod.hodnoty?.stav;
  if (stav !== undefined) zpet.searchParams.set('instagramStav', String(stav));
}

export async function GET(req: NextRequest) {
  const zpet = new URL('/admin/studia', req.url);
  // Jazyk z cookie (vzor davky 7r): sem se vraci prohlizec po prihlaseni
  // u Instagramu, takze JSON s chybou by uvidel clovek rovnou.
  if (!(await requireAdmin())) return odpovedChybyVJazyce(nactiJazyk(), 'chybaApi.bezOpravneni', 403);
  const kod = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  if (!kod || !state || state !== req.cookies.get('ig_state')?.value) {
    const odMety = req.nextUrl.searchParams.get('error_description');
    duvodDoAdresy(
      zpet,
      odMety
        ? { ok: false, chyba: odMety }
        : { ok: false, chyba: 'Přihlášení se nepovedlo nebo vypršelo.', klic: 'chybaApi.instagramPrihlaseniNevyslo' },
    );
    return NextResponse.redirect(zpet);
  }
  const vysledek = await pripojUcet(kod);
  if (vysledek.ok) zpet.searchParams.set('instagram', 'ok');
  else duvodDoAdresy(zpet, vysledek);
  const res = NextResponse.redirect(zpet);
  res.cookies.delete('ig_state');
  return res;
}
