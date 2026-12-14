import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { nastavZapnuti } from '@/lib/oznameniServer';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * Nastavení měsíčního přehledu zvukařům - kdy odchází a co v něm je
 * (zadání 21. 9. 2026). Vypínač celé zprávy je sdílený se Zprávami portálu.
 *
 * HLÁŠKY CHODÍ KLÍČEM (dávka 7aq, 14. 12. 2026). Věta o neuloženém nastavení
 * je tatáž, kterou si obrazovka drží jako záložní, takže jde ven jejím klíčem
 * `zvukari.nastaveniNeulozeno` - ve slovníku má jediné místo.
 */
const schema = z.object({
  den: z.number().int().min(1).max(28),
  castky: z.boolean(),
  druhy: z.boolean(),
  projekty: z.boolean(),
  bonusy: z.boolean(),
  poznamka: z.string().max(2000).nullable(),
  zapnuto: z.boolean(),
});

export async function PATCH(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatneNastaveni', 400);
  const d = parsed.data;
  const kdo = session.user?.name || session.user?.email || null;

  try {
    const data = {
      den: d.den,
      castky: d.castky,
      druhy: d.druhy,
      projekty: d.projekty,
      bonusy: d.bonusy,
      poznamka: d.poznamka?.trim() || null,
      zmenilJmeno: kdo,
    };
    await prisma.nastaveniPrehleduZvukaru.upsert({
      where: { id: 'vychozi' },
      create: { id: 'vychozi', ...data },
      update: data,
    });
    await nastavZapnuti('MESICNI_PREHLED', d.zapnuto, kdo);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Uložení nastavení přehledu zvukařům selhalo:', err);
    return odpovedChyby('zvukari.nastaveniNeulozeno', 500);
  }
}
