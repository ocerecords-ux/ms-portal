import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { withVat } from '@/lib/priceList';
import { jeKlicIkony } from '@/lib/ikonyTypu';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Zalozeni polozky ceniku (zadani 5. 9. 2026).
const schema = z.object({
  name: z.string().trim().min(1, 'Název položky je povinný.').max(200),
  priceExVat: z.string().trim().optional(),
  priceIncVat: z.string().trim().optional(),
  /** Radiovy spot - jen u nej se vyrabi Rodny list. */
  rodnyList: z.boolean().optional(),
  /** U tohohle typu se hudba neresi - naber audioknihy (2. 11. 2026). */
  bezHudby: z.boolean().optional(),
  /** Ikona typu projektu - klic z lib/ikonyTypu.tsx (zadani 10. 9. 2026). */
  ikona: z.string().trim().max(40).optional(),
});

function toIntOrNull(v?: string): number | null {
  if (!v) return null;
  const n = parseInt(v.replace(/\s/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      // Vetu u povinneho nazvu si pise schema vys a jde ven bez klice jako
      // dosud (vzor davky 7ai); bez ni odejde obecna hlaska klicem.
      const zod = parsed.error.issues[0]?.message;
      if (zod) return NextResponse.json({ error: zod }, { status: 400 });
      return odpovedChyby('chybaApi.neplatnaData', 400);
    }

    const name = parsed.data.name;
    const exists = await prisma.priceListItem.findUnique({ where: { name } });
    if (exists) {
      return odpovedChyby('chybaApi.polozkaCenikuJeTam', 409);
    }

    const priceExVat = toIntOrNull(parsed.data.priceExVat);
    // Cenu s DPH dopocitame, kdyz ji admin nevyplni - prepsat ji jde kdykoliv.
    const priceIncVat = toIntOrNull(parsed.data.priceIncVat) ?? (priceExVat != null ? withVat(priceExVat) : null);

    const last = await prisma.priceListItem.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });

    const item = await prisma.priceListItem.create({
      data: {
        name,
        priceExVat,
        priceIncVat,
        rodnyList: parsed.data.rodnyList ?? false,
        bezHudby: parsed.data.bezHudby ?? false,
        ikona: parsed.data.ikona && jeKlicIkony(parsed.data.ikona) ? parsed.data.ikona : null,
        sortOrder: (last?.sortOrder ?? 0) + 10,
      },
    });
    return NextResponse.json(item, { status: 201 });
  } catch (err) {
    console.error('POST /api/admin/pricelist selhalo:', err);
    // Technicky duvod jde do znacky bez klice (vzor davky 7s); kdyz zadny
    // neni, odejde veta portalu sama.
    const message = err instanceof Error ? err.message : '';
    return message
      ? odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500)
      : odpovedChyby('chybaApi.ulozeniNezdarilo', 500);
  }
}
