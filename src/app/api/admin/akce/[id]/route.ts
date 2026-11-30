import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { smiSpravovatAkce } from '@/lib/akceServer';
import { ocistiNakup, ocistiOtazky, datumZPrahy } from '@/lib/akce';
import { ocistiExtraTlacitka, ocistiPrijemce } from '@/lib/akcePanel';
import { odpovedChyby } from '@/lib/chybyApi';

/** Úprava akce - viz ../route.ts. */
export const dynamic = 'force-dynamic';

const schema = z.object({
  nazev: z.string().trim().min(1).max(200).optional(),
  kdy: z.string().trim().max(40).nullable().optional(),
  misto: z.string().trim().max(300).nullable().optional(),
  mapa: z.string().trim().max(500).nullable().optional(),
  /** Hotel pro ubytované (30. 11. 2026) - název a odkaz na cestu. */
  hotelNazev: z.string().trim().max(200).nullable().optional(),
  hotelMapa: z.string().trim().max(500).nullable().optional(),
  text: z.string().trim().max(8000).nullable().optional(),
  textPotvrzeni: z.string().trim().max(8000).nullable().optional(),
  textPripomenuti: z.string().trim().max(8000).nullable().optional(),
  odpovedDo: z.string().trim().max(40).nullable().optional(),
  otazky: z.array(z.record(z.unknown())).max(30).optional(),
  nakup: z.array(z.record(z.unknown())).max(100).optional(),
  /** Tlačítka navíc pro panel u stolu (29. 11. 2026) - jedno na řádek. */
  panelExtra: z.string().max(2000).nullable().optional(),
  /** Komu chodí hlášky z panelu (29. 11. 2026) - pole id uživatelů. */
  panelPrijemci: z.array(z.string().max(40)).max(60).optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !(await smiSpravovatAkce(session.user.id))) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);
  const d = parsed.data;

  try {
    await prisma.akce.update({
      where: { id: params.id },
      data: {
        ...(d.nazev !== undefined ? { nazev: d.nazev } : {}),
        ...(d.kdy !== undefined ? { kdy: datumZPrahy(d.kdy) } : {}),
        ...(d.misto !== undefined ? { misto: d.misto || null } : {}),
        ...(d.mapa !== undefined ? { mapa: d.mapa || null } : {}),
        ...(d.hotelNazev !== undefined ? { hotelNazev: d.hotelNazev || null } : {}),
        ...(d.hotelMapa !== undefined ? { hotelMapa: d.hotelMapa || null } : {}),
        ...(d.text !== undefined ? { text: d.text || null } : {}),
        ...(d.textPotvrzeni !== undefined ? { textPotvrzeni: d.textPotvrzeni || null } : {}),
        ...(d.textPripomenuti !== undefined ? { textPripomenuti: d.textPripomenuti || null } : {}),
        ...(d.odpovedDo !== undefined ? { odpovedDo: datumZPrahy(d.odpovedDo) } : {}),
        ...(d.otazky !== undefined ? { otazky: ocistiOtazky(d.otazky) } : {}),
        ...(d.nakup !== undefined ? { nakup: ocistiNakup(d.nakup) } : {}),
        ...(d.panelExtra !== undefined
          ? { panelExtra: ocistiExtraTlacitka(d.panelExtra ?? '') }
          : {}),
        ...(d.panelPrijemci !== undefined
          ? { panelPrijemci: ocistiPrijemce(d.panelPrijemci) }
          : {}),
      },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('PATCH /api/admin/akce/[id] selhalo:', err);
    return odpovedChyby('chybaApi.ulozeniNepodarilo', 500);
  }
}
