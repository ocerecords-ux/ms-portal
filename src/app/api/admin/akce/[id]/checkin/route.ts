import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { smiSpravovatAkce } from '@/lib/akceServer';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * ODKAZ NA ONLINE CHECK-IN U JEDNÉ POZVÁNKY (zadání 30. 11. 2026: „mám tady
 * ještě odkazy na online check-in pro hosty, kteří mají hotel. Ten je
 * unikátní").
 *
 * Vlastní routa, ne součást úpravy akce: odkaz patří k člověku, ne k akci,
 * a ukládá se po jednom, jak se vyplňuje políčko u jména.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  pozvankaId: z.string().trim().min(1),
  odkaz: z.string().trim().max(1000).nullable(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !(await smiSpravovatAkce(session.user.id))) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  try {
    // Přes akceId, ať se odkaz nedá zapsat do cizí akce.
    const vysledek = await prisma.pozvankaNaAkci.updateMany({
      where: { id: parsed.data.pozvankaId, akceId: params.id },
      data: { checkinOdkaz: parsed.data.odkaz?.trim() || null },
    });
    if (vysledek.count === 0) return odpovedChyby('chybaApi.neplatnaData', 404);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Odkaz na check-in se nepodařilo uložit:', err);
    return odpovedChyby('chybaApi.ulozeniNepodarilo', 500);
  }
}
