import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { DEFAULT_BUDGET_SETTINGS } from '@/lib/budget';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Parametry vypoctu rozpoctu (zadani 6. 9. 2026) - jediny radek v databazi.
/**
 * HLASKY CHODI KLICEM (davka 7aq, 14. 12. 2026) - vzor z davky 7o. Schema ma
 * jen technicke hranice (`min`, `max`), tedy zadnou vlastni vetu: zustava bez
 * klice jako v davkach 7ai a 7aj a routa posle `chybaApi.neplatnaData`.
 */
const schema = z.object({
  pagesPerSession: z.coerce.number().int().min(1).max(500),
  sessionHours: z.coerce.number().int().min(1).max(24),
  editingCoefficient: z.coerce.number().int().min(0).max(1000),
  bonusPerPage: z.coerce.number().int().min(0).max(10000),
  hourlyRate: z.coerce.number().int().min(0).max(100000),
});

export async function PATCH(req: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      const klic = parsed.error.issues[0]?.message ?? '';
      return odpovedChyby(klic.startsWith('chybaApi.') ? klic : 'chybaApi.neplatnaData', 400);
    }

    const saved = await prisma.budgetSettings.upsert({
      where: { id: 'default' },
      create: { id: 'default', ...DEFAULT_BUDGET_SETTINGS, ...parsed.data },
      update: parsed.data,
    });
    return NextResponse.json(saved);
  } catch (err) {
    console.error('PATCH /api/admin/budget-settings selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}
