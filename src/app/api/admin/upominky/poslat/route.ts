import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { userLabel } from '@/lib/chatServer';
import { fakturyPoSplatnosti, posliUpominku } from '@/lib/upominkyServer';

/**
 * RUČNÍ ODESLÁNÍ UPOMÍNKY (25. 9. 2026). Nečeká se na denní úlohu ani na to,
 * kolikátý je den po splatnosti - kdo klikne, ten posílá. Dvakrát tutéž
 * upomínku to ale nepošle: pořadí se bere z toho, co už odešlo.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({ invoiceId: z.string().trim().min(1) });

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  const faktury = await fakturyPoSplatnosti();
  const faktura = faktury.find((f) => f.id === parsed.data.invoiceId);
  if (!faktura) {
    return odpovedChyby('chybaApi.fakturaNeniPoSplatnosti', 404);
  }

  const vysledek = await posliUpominku(faktura, {
    vynutit: true,
    kdo: userLabel({ name: session.user?.name ?? null, email: session.user?.email ?? '' }),
  });

  if (vysledek.stav === 'odeslano') {
    return NextResponse.json({ ok: true, komu: vysledek.komu, poradi: vysledek.poradi });
  }
  if (vysledek.stav === 'chybi-prijemce') {
    return odpovedChyby('chybaApi.fakturaNemaKomuPoslat', 400);
  }
  // Technicky duvod od posty jde ven, jak prisel (klic na nej neni); vetu, kterou
  // sklada portal, nese klic z lib/upominkyServer.ts.
  if (vysledek.stav === 'chyba') {
    if (vysledek.klic) return odpovedChyby(vysledek.klic, 500);
    return NextResponse.json({ error: vysledek.zprava }, { status: 500 });
  }
  return odpovedChyby('chybaApi.upominkaNeodeslana', 500);
}
