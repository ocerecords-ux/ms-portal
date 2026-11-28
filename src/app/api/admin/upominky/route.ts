import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';
import { userLabel } from '@/lib/chatServer';
import { fakturyPoSplatnosti, nactiNastaveniUpominek, ulozNastaveniUpominek } from '@/lib/upominkyServer';

/**
 * NASTAVENÍ UPOMÍNEK (zadání 25. 9. 2026: „potřebuji nastavit upomínky na
 * faktury po splatnosti. Chci je někde editovat, včetně náhledu emailu").
 *
 * GET vrací nastavení i seznam faktur, které jsou zrovna po splatnosti -
 * stránka tak na jedno načtení ukáže, co se komu chystá poslat.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  zapnuto: z.boolean(),
  /** Po kolika dnech po splatnosti jde která upomínka. */
  dny: z.array(z.number().int().min(0).max(365)).min(1).max(6),
  predmet: z.string().trim().max(200),
  text: z.string().trim().max(4000),
  kopie: z.array(z.string().trim().max(200)).max(10),
});

export async function GET() {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const [nastaveni, faktury] = await Promise.all([nactiNastaveniUpominek(), fakturyPoSplatnosti()]);
  return NextResponse.json({ nastaveni, faktury });
}

export async function PUT(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    // Vlastni veta ze schematu jde ven bez klice jako dosud, bez ni odejde klic.
    const ze = parsed.error.issues[0]?.message;
    if (ze) return NextResponse.json({ error: ze }, { status: 400 });
    return odpovedChyby('chybaApi.neplatnaData', 400);
  }

  try {
    await ulozNastaveniUpominek(parsed.data, userLabel({ name: session.user?.name ?? null, email: session.user?.email ?? '' }));
    return NextResponse.json({ ok: true, nastaveni: await nactiNastaveniUpominek() });
  } catch (err) {
    console.error('PUT /api/admin/upominky selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}
