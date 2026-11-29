import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * Pravidla, která Bruna někdo naučil (29. 11. 2026). Vznikají v chatu;
 * tady se jen vypínají a mažou, a jen Žůžo-labůžo.
 */
export const dynamic = 'force-dynamic';

async function smi(): Promise<boolean> {
  const session = await getServerSession(authOptions);
  return session?.user?.role === 'ADMIN';
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await smi())) return odpovedChyby('chybaApi.bezOpravneni', 403);
  const telo = (await req.json().catch(() => ({}))) as { platne?: unknown };
  if (typeof telo.platne !== 'boolean') return odpovedChyby('chybaApi.neplatnaData', 400);
  try {
    await prisma.brunoPravidlo.update({
      where: { id: params.id },
      data: { platne: telo.platne },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Bruno: pravidlo se nepodařilo změnit:', err);
    return odpovedChyby('chybaApi.ulozeniNepodarilo', 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await smi())) return odpovedChyby('chybaApi.bezOpravneni', 403);
  try {
    await prisma.brunoPravidlo.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Bruno: pravidlo se nepodařilo smazat:', err);
    return odpovedChyby('chybaApi.ulozeniNepodarilo', 500);
  }
}
