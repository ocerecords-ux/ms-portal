import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isInternalRole } from '@/lib/roles';
import { nactiVystupy } from '@/lib/vystupyServer';

/**
 * TEXT PROJEKTU PRO PŘEPOSLECH (zadání 2. 12. 2026: „musí to brát text
 * z portálu, jak jsme se bavili. Proč to ještě načítá?").
 *
 * Přeposlech do teď hledal text jen ve složce projektu na Disku - PDF s `_RE`
 * v názvu (lib/preposlechDriveServer.ts, pravidlo z 11. 9. 2026). Jenže od
 * 30. 9. se text píše rovnou v portálu u výstupů, takže u projektů, které
 * žádné PDF na Disku nemají, hlásil přeposlech prázdno, přestože text byl
 * v portálu hned vedle.
 *
 * Vrací se SYROVÝ TEXT se značkami, ne hotové HTML: přeposlech si ho láme na
 * řádky, staví nad nimi rejstřík k hledání a vodítko po nich vede. Náhled
 * listu (`../nahled`) zůstává, kde byl - ten je na dívání, tohle na práci.
 */
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Nepřihlášeno.' }, { status: 401 });
  if (!isInternalRole(session.user.role as never)) {
    return NextResponse.json({ error: 'Nemáte oprávnění.' }, { status: 403 });
  }

  const { id } = await params;
  const vystupy = await nactiVystupy(id);

  return NextResponse.json(
    {
      vystupy: vystupy
        .filter((v) => (v.text ?? '').trim().length > 0)
        .map((v) => ({ id: v.id, nazev: v.nazev, text: v.text ?? '' })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
