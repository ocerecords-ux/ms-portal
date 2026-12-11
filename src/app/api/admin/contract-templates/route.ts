import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Sablony smluv - ciselnik, ktery si admin sam spravuje.
/**
 * HLASKY CHODI KLICEM (davka 7ap, 10. 12. 2026) - vzor z davky 7o: vedle
 * ceske vety jde ven KLIC a obrazovka si text prelozi sama. Veta ze `zod`
 * schematu dostala klic podle davky 7ao - prazdne policko je to, na co
 * uzivatel narazi nejcasteji, takze ve schematu stoji KLIC a routa ho posle
 * dal. Cesky text se tim nemeni, vykresli ho `odpovedChyby` ze slovniku.
 */
const schema = z.object({
  name: z.string().trim().min(1, 'chybaApi.vyplnteNazevSablony').max(160),
  body: z.string().max(60000).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      const klic = parsed.error.issues[0]?.message ?? '';
      return odpovedChyby(klic.startsWith('chybaApi.') ? klic : 'chybaApi.neplatnaData', 400);
    }

    const exists = await prisma.contractTemplate.findUnique({ where: { name: parsed.data.name } });
    if (exists) return odpovedChyby('chybaApi.sablonaStejnehoNazvuExistuje', 409);

    const last = await prisma.contractTemplate.findFirst({
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });

    const template = await prisma.contractTemplate.create({
      data: {
        name: parsed.data.name,
        body: parsed.data.body ?? '',
        sortOrder: (last?.sortOrder ?? 0) + 10,
      },
    });
    return NextResponse.json(template, { status: 201 });
  } catch (err) {
    console.error('POST /api/admin/contract-templates selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}
