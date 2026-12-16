import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth';
import { odpovedChyby } from '@/lib/chybyApi';
import { prisma } from '@/lib/db';
import { notifyMany } from '@/lib/notifications';

/**
 * ROZHODNUTÍ O ŽÁDOSTI O DŘÍVĚJŠÍ ÚHRADU (zadání 16. 12. 2026).
 *
 * Schválení není platba: posune `Expense.terminPlatby` na domluvený den -
 * na totéž místo, kam se termín píše ručně - a tím se den objeví i ve
 * Výkazech u toho, kdo žádal. Peníze pak odejdou z banky jako vždycky.
 *
 * ZAMÍTNUTÍ POKUS NEBERE (viz lib/proplaceni.ts): do tří za rok se počítají
 * jen žádosti, které čekají nebo prošly.
 *
 * SMÍ TO JEN ŽŮŽO-LABŮŽO, a stejně jako u samotného termínu jen superadmin -
 * je to slib o penězích.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== 'ADMIN') {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }

  const telo = (await req.json().catch(() => null)) as {
    schvalit?: unknown;
    datum?: unknown;
    odpoved?: unknown;
  } | null;

  const schvalit = telo?.schvalit === true;
  const odpoved = typeof telo?.odpoved === 'string' ? telo.odpoved.trim().slice(0, 500) : '';
  const datumText = typeof telo?.datum === 'string' ? telo.datum : '';

  const zadost = await prisma.zadostOProplaceni
    .findUnique({
      where: { id: params.id },
      select: { id: true, stav: true, userId: true, expenseId: true, castkaMinor: true },
    })
    .catch(() => null);

  if (!zadost) return odpovedChyby('chybaApi.dokladNenalezen', 404);
  if (zadost.stav !== 'CEKA') return odpovedChyby('proplaceni.chybaUzRozhodnuto', 400);

  /**
   * DEN, NA KTERÝ TO SLIBUJEME. Bez vyplněného data platí dnešek - „okamžité
   * proplacení" se bez něj těžko slibuje na neurčito.
   */
  let slibenoNa: Date | null = null;
  if (schvalit) {
    const dnes = new Date();
    dnes.setHours(0, 0, 0, 0);
    slibenoNa = /^\d{4}-\d{2}-\d{2}$/.test(datumText) ? new Date(`${datumText}T00:00:00.000Z`) : dnes;
    if (Number.isNaN(slibenoNa.getTime())) slibenoNa = dnes;
  }

  const jmeno = session.user.name || session.user.email || null;

  const ulozeno = await prisma
    .$transaction(async (tx) => {
      await tx.zadostOProplaceni.update({
        where: { id: zadost.id },
        data: {
          stav: schvalit ? 'SCHVALENO' : 'ZAMITNUTO',
          rozhodnutoAt: new Date(),
          rozhodlId: session.user.id,
          rozhodlJmeno: jmeno,
          odpoved: odpoved || null,
          slibenoNa,
        },
      });

      if (schvalit && slibenoNa) {
        await tx.expense.update({
          where: { id: zadost.expenseId },
          data: { terminPlatby: slibenoNa, terminPlatbyKdo: jmeno, terminPlatbyAt: new Date() },
        });
      }
    })
    .then(() => true)
    .catch(() => false);

  if (!ulozeno) return odpovedChyby('proplaceni.chybaUlozeni', 500);

  await notifyMany([zadost.userId], {
    kind: 'ZADOST_O_PROPLACENI_ROZHODNUTA',
    title: schvalit ? 'Dřívější úhradu jsme schválili' : 'Dřívější úhradu jsme teď nezvládli',
    body: odpoved || null,
    url: '/vykazy',
  }).catch(() => null);

  return NextResponse.json({ ok: true });
}
