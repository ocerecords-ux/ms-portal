import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { userLabel } from '@/lib/chatServer';

/**
 * ZASTAVENÍ UPOMÍNEK U JEDNÉ FAKTURY (zadání 14. 12. 2026: „ještě potřebuji
 * zastavit upomínky mít možnost u faktur").
 *
 * Do teď se upomínky daly vypnout jen všechny naráz, přepínačem v nastavení.
 * Důvod ale bývá u jedné faktury: klient se domluvil na splátkách, čeká se na
 * dobropis, faktura visí schválně. Kvůli jedné se vypínaly všem - a pak se
 * zapomnělo zapnout je zpátky.
 *
 * Zastaví to jen RANNÍ AUTOMAT. Ruční tlačítko u faktury posílá dál: kdo na
 * něj klikne, dělá to záměrně.
 *
 * Zapisuje se i KDO to zastavil - u faktury, která nechodí upomínat, se po
 * měsíci nikdo nevzpomene, proč.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  invoiceId: z.string().trim().min(1),
  zastavit: z.boolean(),
});

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  const faktura = await prisma.invoice
    .findUnique({ where: { id: parsed.data.invoiceId }, select: { id: true } })
    .catch(() => null);
  if (!faktura) return odpovedChyby('chybaApi.fakturaNenalezena', 404);

  const kdo = userLabel({
    name: session.user?.name ?? null,
    email: session.user?.email ?? '',
  });

  await prisma.invoice.update({
    where: { id: faktura.id },
    data: parsed.data.zastavit
      ? {
          upominkyZastaveny: true,
          upominkyZastavilKdo: kdo,
          upominkyZastavenoAt: new Date(),
        }
      : {
          upominkyZastaveny: false,
          upominkyZastavilKdo: null,
          upominkyZastavenoAt: null,
        },
  });

  return NextResponse.json({ ok: true, zastaveno: parsed.data.zastavit, kdo });
}
