import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChybyVJazyce } from '@/lib/chybyApi';
import { nactiJazyk } from '@/lib/jazykServer';
import { buildBonusHtml } from '@/lib/email';
import { zakladPortalu } from '@/lib/preposlechOdkaz';

/**
 * Náhled mailu o schváleném bonusu (zadání 15. 9. 2026: „ukaž mi pak i jak
 * bude vypadat mail"). Nic neodesílá - jen ukázková data, ať je vidět, co
 * zvukaři dorazí.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  // Náhledové okno se otevírá odkazem, ne fetchem - chybu si nemá kdo
  // přeložit, takže odejde hotová v jazyce z cookie (vzor z dávky 7p).
  const session = await requireAdmin();
  if (!session) return odpovedChybyVJazyce(nactiJazyk(), 'chybaApi.bezOpravneni', 403);

  const html = buildBonusHtml({
    to: '',
    projekt: 'ANNIE BOT',
    castka: '1 040 Kč',
    podilProcent: 93,
    poznamka: null,
    schvalil: 'Petr Dratva',
    odkaz: `${zakladPortalu()}/vykazy?zalozka=bonusy`,
  });

  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
