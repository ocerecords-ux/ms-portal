import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { odpovedChyby } from '@/lib/chybyApi';
import { ocistiMilniky } from '@/lib/prubehProjektu';
import { ulozMilniky } from '@/lib/prubehServer';

/** Průběh projektu u firmy (29. 11. 2026). Ukládá se celý seznam najednou. */
export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== 'ADMIN') return odpovedChyby('chybaApi.bezOpravneni', 403);

  const telo = (await req.json().catch(() => null)) as { milniky?: unknown } | null;
  const milniky = ocistiMilniky(telo?.milniky);
  if (milniky.length === 0) return odpovedChyby('chybaApi.neplatnaData', 400);

  const ok = await ulozMilniky(params.id, milniky);
  if (!ok) return odpovedChyby('chybaApi.ulozeniNepodarilo', 500);
  return NextResponse.json({ ok: true, pocet: milniky.length });
}
