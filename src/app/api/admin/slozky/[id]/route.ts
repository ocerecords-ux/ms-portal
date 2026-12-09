import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { extractDriveFolderId } from '@/lib/googleDrive';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

/**
 * Úprava a vypnutí složky na Disku (zadání 30. 9. 2026).
 *
 * MAZÁNÍ TU SCHVÁLNĚ NENÍ: smazáním by zmizela i zaškrtnutí u všech účtů
 * a nedalo by se vrátit. Vypnutá složka se nikomu nenabízí, ale komu byla
 * přidělená, to zůstane zapsané - když šlo o dočasné skrytí, stačí ji zase
 * zapnout a nikdo nic nenastavuje znovu.
 */
const schema = z.object({
  nazev: z.string().trim().min(1, 'chybaApi.vyplnteNazevSlozky').max(80).optional(),
  driveUrl: z.string().trim().min(10).max(500).optional(),
  popis: z.string().trim().max(200).nullable().optional(),
  poradi: z.number().int().optional(),
  aktivni: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      const klic = parsed.error.issues[0]?.message ?? '';
      return odpovedChyby(klic.startsWith('chybaApi.') ? klic : 'chybaApi.neplatnaData', 400);
    }

    if (parsed.data.driveUrl && !extractDriveFolderId(parsed.data.driveUrl)) {
      return odpovedChyby('chybaApi.zOdkazuNejdeVycistSlozka', 400);
    }

    const slozka = await prisma.diskovaSlozka.update({
      where: { id: params.id },
      data: {
        ...(parsed.data.nazev !== undefined ? { nazev: parsed.data.nazev } : {}),
        ...(parsed.data.driveUrl !== undefined ? { driveUrl: parsed.data.driveUrl } : {}),
        ...(parsed.data.popis !== undefined ? { popis: parsed.data.popis || null } : {}),
        ...(parsed.data.poradi !== undefined ? { poradi: parsed.data.poradi } : {}),
        ...(parsed.data.aktivni !== undefined ? { aktivni: parsed.data.aktivni } : {}),
      },
    });

    return NextResponse.json(slozka);
  } catch (err) {
    console.error('PATCH /api/admin/slozky/[id] selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}
