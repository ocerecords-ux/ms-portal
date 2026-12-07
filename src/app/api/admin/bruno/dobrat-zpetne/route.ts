import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { doberZpetne } from '@/lib/brunoZmeskaneServer';

/**
 * ZPĚTNÉ DOBRÁNÍ ZPRÁV, KTERÉ BRUNOVI UTEKLY (7. 12. 2026: „a proč to Bruno
 * teda zpětně nezapíše teď?").
 *
 * Při nasazení opravy dostaly razítko všechny existující zprávy, aby se Bruno
 * neprobral nad celým archivem - jenže mezi nimi jsou i ty, které kvůli chybě
 * minul. Tohle je projde znovu, MLČKY: zapíše se do karty projektu, do kanálu
 * se nenapíše nic. Viz lib/brunoZmeskaneServer.ts.
 *
 * RUČNĚ, NE ÚLOHOU. Je to jednorázový úklid po chybě, ne něco, co má běžet
 * pořád; a každá zpráva je dotaz na model, takže ať je vidět, kdo ho pustil.
 *
 * Po dávkách: `preskocit` posune začátek, ať se dlouhé období dá projít
 * po kusech, aniž by jeden běh vypršel.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const schema = z.object({
  dny: z.number().int().min(1).max(90),
  strop: z.number().int().min(1).max(60).optional(),
  preskocit: z.number().int().min(0).max(5000).optional(),
});

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  try {
    return NextResponse.json({ ok: true, ...(await doberZpetne(parsed.data)) });
  } catch (err) {
    console.error('Zpětné dobrání Bruna selhalo:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}
