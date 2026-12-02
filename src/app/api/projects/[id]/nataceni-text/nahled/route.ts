import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isInternalRole } from '@/lib/roles';
import { htmlNataceciTextu } from '@/lib/nataceniTextServer';
import { odpovedChybyVJazyce } from '@/lib/chybyApi';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';

/**
 * NÁHLED NATÁČECÍHO TEXTU (zadání 26. 9. 2026: „pod tím seznamem výstupů mít
 * ten dokument obrandovaný v náhledu, jako u nabídek a faktur").
 *
 * Vrací rovnou HTML, ne JSON - záložka Výstupy ho ukazuje v rámečku, takže
 * list vypadá stejně jako dokument, který pak vznikne na Disku. Je to TÁŽ
 * cesta jako u vyrábění; kdyby měl náhled vlastní, dřív nebo později by
 * ukazoval něco jiného, než co se uloží.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  /**
   * JAZYK Z COOKIE (vzor nahledovych oken z davky 7p). Na routu se nechodi
   * fetchem, ale rameckem `iframe` v zalozce Vystupy, takze chybu uz si nema
   * kdo prelozit - veta musi odejit hotova. Cookie je tu k ruce: chodi sem
   * vyhradne klik z prohlizece, nikdy cron.
   */
  const jazyk = nactiJazyk();
  const session = await getServerSession(authOptions);
  if (!session) return odpovedChybyVJazyce(jazyk, 'chybaApi.neprihlaseno', 401);
  if (!isInternalRole(session.user.role as never)) {
    return odpovedChybyVJazyce(jazyk, 'chybaApi.bezOpravneni', 403);
  }

  const { id } = await params;
  const vzorId = req.nextUrl.searchParams.get('vzor');
  // true = obalit list bílou A4; náhled má držet formát stránky (26. 9. 2026).
  const podklad = await htmlNataceciTextu(id, vzorId, true);

  if (!podklad.ok) {
    // I chyba je HTML - rámeček s náhledem ji rovnou ukáže místo prázdna.
    // Vetu si pise knihovna a posila s ni klic, tady se prelozi do jazyka
    // z cookie; co klic nema, projde cesky jako dosud (davka 7ak).
    const veta = podklad.klic ? prelozit(jazyk, podklad.klic) : podklad.duvod;
    return new NextResponse(
      `<!DOCTYPE html><html><head><meta charset="utf-8"></head>` +
        `<body style="font-family:Arial,sans-serif;color:#6b6880;font-size:13px;padding:16px;margin:0">` +
        `${veta}</body></html>`,
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
    );
  }

  return new NextResponse(podklad.html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
