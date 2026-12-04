import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChybyVJazyce } from '@/lib/chybyApi';
import { instagramNastaven, odkazPrihlaseni } from '@/lib/instagramServer';
import { nactiJazyk } from '@/lib/jazykServer';

/** Začátek připojení Instagramu (22. 9. 2026) - přesměruje na přihlášení u Instagramu. */
export const dynamic = 'force-dynamic';

export async function GET() {
  /**
   * Jazyk z cookie (vzor dávky 7r): na tuhle routu se chodí ODKAZEM
   * „Připojit Instagram" v novém okně, takže chybu nemá kdo přeložit -
   * prohlížeč ukáže rovnou ten JSON. Klik z prohlížeče to je vždycky,
   * nikdy cron, takže jazyk k ruce je.
   */
  const jazyk = nactiJazyk();
  if (!(await requireAdmin())) return odpovedChybyVJazyce(jazyk, 'chybaApi.bezOpravneni', 403);
  if (!instagramNastaven()) {
    return odpovedChybyVJazyce(jazyk, 'chybaApi.instagramChybiNastaveni', 503);
  }
  const state = randomBytes(16).toString('hex');
  const res = NextResponse.redirect(odkazPrihlaseni(state));
  res.cookies.set('ig_state', state, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/' });
  return res;
}
