import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { drivePouziteRole, nactiObsazeni, ulozObsazeni } from '@/lib/obsazeniNabidkyServer';

/**
 * OBSAZENÍ NABÍDKY (zadání 5. 12. 2026: „potřebuju v některých případech
 * poslat s nabídkou na klienta i výběr hlasů").
 *
 * VLASTNÍ ADRESA, NE SOUČÁST ULOŽENÍ NABÍDKY. Obsazení je vnořený seznam
 * (role → hlasy) a nabídka se ukládá jedním velkým PATCHem s položkami;
 * přibalit tam ještě tohle by znamenalo, že překlep v ceně shodí i obsazení.
 * Takhle se ukládá samo a nabídka o něm nemusí vědět.
 *
 * GET vrací i dřív použité názvy rolí - do našeptávače.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  role: z
    .array(
      z.object({
        id: z.string().trim().max(64).nullable().optional(),
        /**
         * NÁZEV ROLE JE NEPOVINNÝ (5. 12. 2026: „někdy je to jen jeden hlas,
         * v 90 % případů"). U jednoho hlasu není co pojmenovávat; role se
         * vyplňuje, teprve když se rozepisuje obsazení spotu.
         */
        nazev: z.string().trim().max(80),
        hlasy: z
          .array(
            z.object({
              id: z.string().trim().max(64).nullable().optional(),
              jmeno: z.string().trim().min(1, 'Hlas musí mít jméno.').max(120),
              herecId: z.string().trim().max(64).nullable().optional(),
              ukazkaIds: z.array(z.string().trim().min(1).max(64)).max(30).optional(),
              poznamka: z.string().trim().max(300).nullable().optional(),
              /** Naše hvězdička; víc než jedna v roli se ořízne při ukládání. */
              doporuceny: z.boolean().nullable().optional(),
            }),
          )
          .max(20),
      }),
    )
    .max(30),
});

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  /*
   * Rozhodnutí klienta chodí s obsazením (5. 12. 2026). Je to to první, co
   * u castingu někdo hledá - jestli už klient odklepl, nebo mu nesedí nic -
   * a nemá smysl na to druhý dotaz.
   */
  const nabidka = await prisma.offer
    .findUnique({
      where: { id: params.id },
      select: { castingRozhodnutoAt: true, castingBezVyberu: true, castingKdo: true },
    })
    .catch(() => null);

  return NextResponse.json({
    obsazeni: await nactiObsazeni(params.id),
    nazvyRoli: await drivePouziteRole(),
    rozhodnuti: nabidka
      ? {
          at: nabidka.castingRozhodnutoAt ? nabidka.castingRozhodnutoAt.toISOString() : null,
          bezVyberu: nabidka.castingBezVyberu,
          kdo: nabidka.castingKdo,
        }
      : null,
  });
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const nabidka = await prisma.offer
    .findUnique({ where: { id: params.id }, select: { id: true, status: true } })
    .catch(() => null);
  if (!nabidka) return odpovedChyby('chybaApi.dokladNenalezen', 404);
  /**
   * I U SCHVÁLENÉ NABÍDKY JDE CASTING MĚNIT (11. 12. 2026: „uprav to tak, ať
   * to můžu ještě měnit a projeví se to i u něj"). Dřív to tu stálo na tvrdém
   * zákazu - jenže schválená je CENA, a připravit klientovi další hlasy je
   * jiné rozhodnutí; čekat kvůli tomu na novou nabídku nedává smysl.
   * Schválení ceny tím nepadá, na to je úprava položek (viz ../route.ts).
   */

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return parsed.error.issues[0]?.message
      ? NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 })
      : odpovedChyby('chybaApi.neplatnaData', 400);
  }

  try {
    await ulozObsazeni(nabidka.id, parsed.data.role);
  } catch (err) {
    console.error('Uložení obsazení nabídky selhalo:', err);
    return NextResponse.json({ error: 'Obsazení se nepodařilo uložit.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true, obsazeni: await nactiObsazeni(nabidka.id) });
}
