import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { odpovedChyby } from '@/lib/chybyApi';

/** Odškrtnutí vlastní hlídky (29. 11. 2026). Nemaže se, jen se uzavře. */
export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== 'ADMIN') return odpovedChyby('chybaApi.bezOpravneni', 403);
  try {
    await prisma.brunoHlidka.update({
      where: { id: params.id },
      data: { splnenoAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Bruno: hlídku se nepodařilo odškrtnout:', err);
    return odpovedChyby('chybaApi.ulozeniNepodarilo', 500);
  }
}
