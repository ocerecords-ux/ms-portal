import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { jeKlicIkony } from '@/lib/ikonyTypu';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * ČÍSELNÍK DRUHŮ LICENCE (zadání 18. 9. 2026: „ty druhy licencí bych
 * potřeboval taky někde přidávat a editovat").
 *
 * Stejný princip jako u typů projektu: hodnoty nejsou v kódu, tým si je
 * spravuje sám v Cenících. Projekt jich může mít víc naráz.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  nazev: z.string().trim().min(1, 'Napište název druhu licence.').max(60),
  ikona: z.string().trim().optional(),
  poradi: z.number().int().optional(),
});

export async function GET() {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  const druhy = await prisma.druhLicence.findMany({ orderBy: [{ poradi: 'asc' }, { nazev: 'asc' }] });
  return NextResponse.json({ druhy });
}

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    // Vetu u povinneho nazvu si pise schema vys a jde ven bez klice jako
    // dosud (vzor davky 7ai a 7aj); bez ni odejde obecna hlaska klicem.
    const zod = parsed.error.issues[0]?.message;
    if (zod) return NextResponse.json({ error: zod }, { status: 400 });
    return odpovedChyby('chybaApi.neplatnaData', 400);
  }
  const { nazev, ikona, poradi } = parsed.data;

  // Dvakrát tentýž druh by u projektu nešlo rozeznat.
  const uz = await prisma.druhLicence.findUnique({ where: { nazev } });
  if (uz) return odpovedChyby('chybaApi.druhLicenceJeTam', 409);

  const druh = await prisma.druhLicence.create({
    data: {
      nazev,
      ikona: ikona && jeKlicIkony(ikona) ? ikona : null,
      poradi: poradi ?? 100,
    },
  });
  return NextResponse.json({ druh }, { status: 201 });
}
