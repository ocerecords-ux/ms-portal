import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/adminGuard';
import { MAX_PRODLEVA_S, nactiProdlevu, nastavProdlevu } from '@/lib/prodlevaNotifikaciServer';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

/** Prodleva zpráv klientovi po změně stavu (zadání 22. 9. 2026) - pro všechny firmy. */
export const dynamic = 'force-dynamic';

/**
 * HLÁŠKY CHODÍ KLÍČEM (dávka 7aq, 14. 12. 2026). Věta o rozsahu je TATÁŽ,
 * kterou si obrazovka hlídá sama, takže jde ven jejím klíčem `prodleva.rozsah`
 * (sjednocení podle slovníčku, ne nová hláška) - číslo do značky je jazykově
 * neutrální, proto `odpovedChybyS` (dávka 7q).
 */

const schema = z.object({ sekund: z.number().int().min(0).max(MAX_PRODLEVA_S) });

export async function GET() {
  if (!(await requireAdmin())) return odpovedChyby('chybaApi.bezOpravneni', 403);
  return NextResponse.json({ sekund: await nactiProdlevu() });
}

export async function PUT(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return odpovedChybyS('prodleva.rozsah', { max: MAX_PRODLEVA_S }, 400);
  }
  const sekund = await nastavProdlevu(parsed.data.sekund, session.user.name || session.user.email || null);
  return NextResponse.json({ ok: true, sekund });
}
