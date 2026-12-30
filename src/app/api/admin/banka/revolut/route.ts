import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { smiDoBanky } from '@/lib/bankaPristup';
import { revolutNastaven, sesynchronizujRevolut, zkouskaRevolutu } from '@/lib/revolutServer';

/**
 * REVOLUT NA OBRAZOVCE BANKA (30. 12. 2026).
 *
 * GET  - zkouška: funguje klíč, jaké účty pod ním vidíme a co portál přečetl
 *        z posledních pohybů. Nic neukládá, slouží k ověření dřív, než přijde
 *        opravdová platba.
 * POST - stáhnout pohyby hned, bez čekání na úlohu každou čtvrthodinu.
 *
 * Obojí smí jen ten, kdo na banku vidí.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (!(await smiDoBanky())) return odpovedChyby('chybaApi.bezOpravneni', 403);

  try {
    return NextResponse.json({ nastaveno: revolutNastaven(), ...(await zkouskaRevolutu()) });
  } catch (err) {
    console.error('Zkouška Revolutu selhala:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}

export async function POST() {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (!(await smiDoBanky())) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (!revolutNastaven()) return odpovedChyby('chybaApi.napojeniNeniNastavene', 503);

  try {
    return NextResponse.json(await sesynchronizujRevolut());
  } catch (err) {
    console.error('Stažení pohybů z Revolutu selhalo:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}
