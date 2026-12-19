import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { smiDoBanky } from '@/lib/bankaPristup';
import { zkouskaParovani } from '@/lib/bankaZkouskaServer';

/**
 * ZKOUŠKA PÁROVÁNÍ (19. 12. 2026: „a nemůžeme to nějak vytestovat? Třeba
 * napodobit nějaký mail z banky a vytvořit fiktivní fakturu").
 *
 * Celé se to odehraje na zkušebních datech, která po sobě portál zase smaže -
 * viz lib/bankaZkouskaServer.ts. Smí to pustit jen ten, kdo na banku vidí.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (!(await smiDoBanky())) return odpovedChyby('chybaApi.bezOpravneni', 403);

  try {
    return NextResponse.json(await zkouskaParovani());
  } catch (err) {
    console.error('Zkouška párování selhala:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}
