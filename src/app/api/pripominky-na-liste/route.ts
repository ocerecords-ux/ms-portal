import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * KARTY PŘIPOMÍNEK U PRAVÉ HRANY (zadání 4. 12. 2026: „ať mi to vyskočí
 * u toho chatu místo toho kolečka nějaký obdélník, kde uvidím, o co jde
 * a můžu to odkliknout a zmizí to").
 *
 * GET vrátí, co se má ukazovat teď. DELETE odklikne jednu kartu.
 *
 * KARTY SAMY VYPRŠÍ. Drží se jen chvíli po začátku události - připomínka
 * na natáčení, které už hodinu běží, nikomu nepomůže a nikdo by ji
 * neodklikával. Název cesty je `pripominky-na-liste`, protože
 * `/api/pripominky` už patří zpětné vazbě k portálu.
 */
export const dynamic = 'force-dynamic';

/** Po začátku události se karta ještě chvíli drží - ať ji člověk stihne. */
const PO_ZACATKU_MINUT = 20;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ pripominky: [] });

  const odKdy = new Date(Date.now() - PO_ZACATKU_MINUT * 60_000);
  const pripominky = await prisma.pripominkaNaListe
    .findMany({
      where: { userId: session.user.id, odkliknutoAt: null, zacatek: { gt: odKdy } },
      orderBy: { zacatek: 'asc' },
      take: 5,
      select: { id: true, nadpis: true, text: true, odkaz: true },
    })
    .catch(() => []);

  return NextResponse.json({ pripominky });
}

const smazat = z.object({ id: z.string().trim().min(1) });

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = smazat.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  // Jen svoje: `userId` je v podmínce, ne jen v kontrole nad ní.
  await prisma.pripominkaNaListe
    .updateMany({
      where: { id: parsed.data.id, userId: session.user.id },
      data: { odkliknutoAt: new Date() },
    })
    .catch(() => null);

  return NextResponse.json({ ok: true });
}
