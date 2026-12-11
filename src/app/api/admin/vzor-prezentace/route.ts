import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { isInternalRole } from '@/lib/roles';
import { ulozVzorPrezentace } from '@/lib/prezentaceVzor';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * Uložení vzoru textů nabídkové prezentace (11. 10. 2026).
 *
 * Hlasky chodi klicem (davka 7ap, 10. 12. 2026) - vzor z davky 7o. Editor
 * vzoru chybu z routy necte, ukazuje svou vlastni prelozenou vetu, takze
 * klice tu jsou pro poradek: v agende nema zustat cesky zbytek (stejna
 * uvaha jako u `doklady/cenik` v davce 7ao).
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  navrhReseni: z.string().max(20_000),
  podminky: z.string().max(20_000),
});

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !isInternalRole(session.user.role)) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  const ok = await ulozVzorPrezentace({
    navrhReseni: parsed.data.navrhReseni.trim() || null,
    podminky: parsed.data.podminky.trim() || null,
  });
  if (!ok) return odpovedChyby('chybaApi.ulozeniNezdarilo', 500);
  return NextResponse.json({ ok: true });
}
