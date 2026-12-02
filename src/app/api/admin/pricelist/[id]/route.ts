import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { withVat } from '@/lib/priceList';
import { jeKlicIkony } from '@/lib/ikonyTypu';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

const schema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  priceExVat: z.string().trim().optional(),
  priceIncVat: z.string().trim().optional(),
  active: z.boolean().optional(),
  rodnyList: z.boolean().optional(),
  /** U tohohle typu se hudba neresi - naber audioknihy (2. 11. 2026). */
  bezHudby: z.boolean().optional(),
  proObjednavkyAudioknih: z.boolean().optional(),
  /** Klic ikony z lib/ikonyTypu.tsx; prazdny retezec = zadna ikona. */
  ikona: z.string().trim().max(40).optional(),
});

function toIntOrNull(v?: string): number | null {
  if (!v) return null;
  const n = parseInt(v.replace(/\s/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      // Na rozdil od POST tu schema zadnou vlastni vetu nema (jen min/max),
      // takze neni co poslat bez klice - odchazi obecna hlaska.
      return odpovedChyby('chybaApi.neplatnaData', 400);
    }
    const data = parsed.data;

    const item = await prisma.priceListItem.findUnique({ where: { id: params.id } });
    if (!item) return odpovedChyby('chybaApi.polozkaCenikuNenalezena', 404);

    // Ulozit jde jen ikona z nasi nabidky - jinak by v databazi zustal klic,
    // ke kteremu uz zadna kresba neni, a v prehledu by bylo prazdne misto.
    if (data.ikona && !jeKlicIkony(data.ikona)) {
      return odpovedChyby('chybaApi.ikonuNezname', 400);
    }

    if (data.name && data.name !== item.name) {
      const taken = await prisma.priceListItem.findUnique({ where: { name: data.name } });
      if (taken) return odpovedChyby('chybaApi.polozkaCenikuJeTam', 409);
    }

    const priceExVat = data.priceExVat !== undefined ? toIntOrNull(data.priceExVat) : undefined;
    let priceIncVat = data.priceIncVat !== undefined ? toIntOrNull(data.priceIncVat) : undefined;
    if (priceIncVat === null && priceExVat != null) priceIncVat = withVat(priceExVat);

    // Typ pro objednane audioknihy smi byt jen jeden - zaskrtnuti jinde se
    // zhasne, at portal nema dva rovnocenne typy a nemusel mezi nimi hadat.
    if (data.proObjednavkyAudioknih === true) {
      await prisma.priceListItem.updateMany({
        where: { proObjednavkyAudioknih: true, NOT: { id: params.id } },
        data: { proObjednavkyAudioknih: false },
      });
    }

    const updated = await prisma.priceListItem.update({
      where: { id: params.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(priceExVat !== undefined ? { priceExVat } : {}),
        ...(priceIncVat !== undefined ? { priceIncVat } : {}),
        ...(data.active !== undefined ? { active: data.active } : {}),
        ...(data.rodnyList !== undefined ? { rodnyList: data.rodnyList } : {}),
        ...(data.bezHudby !== undefined ? { bezHudby: data.bezHudby } : {}),
        ...(data.proObjednavkyAudioknih !== undefined
          ? { proObjednavkyAudioknih: data.proObjednavkyAudioknih }
          : {}),
        ...(data.ikona !== undefined ? { ikona: data.ikona || null } : {}),
      },
    });

    // Kdyz se polozka prejmenuje, prejmenujeme i typ projektu u projektu,
    // ktere ji uz maji prirazenou - jinak by v nich zustal starý nazev.
    if (data.name && data.name !== item.name) {
      await prisma.projectMeta.updateMany({
        where: { projectType: item.name },
        data: { projectType: data.name },
      });
    }

    return NextResponse.json(updated);
  } catch (err) {
    console.error('PATCH /api/admin/pricelist/[id] selhalo:', err);
    // Technicky duvod jde do znacky bez klice (vzor davky 7s).
    const message = err instanceof Error ? err.message : '';
    return message
      ? odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500)
      : odpovedChyby('chybaApi.ulozeniNezdarilo', 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const item = await prisma.priceListItem.findUnique({ where: { id: params.id } });
    if (!item) return odpovedChyby('chybaApi.polozkaCenikuNenalezena', 404);


    /**
     * Polozku, kterou uz nekdo pouzil jako typ projektu, radeji nemazeme -
     * jen ji vyradime, at se u historickych projektu typ neztrati.
     *
     * VRACIME I JMENA PROJEKTU (zadani 15. 9. 2026: „nejde mi smazat Zvukova
     * postprodukce, pritom u zadneho projektu neni"). Samotny pocet clovek
     * neoveri - musel by projit vsechny projekty a hledat, ktery to je.
     */
    const pouzivaji = await prisma.projectMeta.findMany({
      where: { projectType: item.name },
      select: { caflouProjectId: true, name: true },
      orderBy: { name: 'asc' },
      take: 20,
    });
    if (pouzivaji.length > 0) {
      const updated = await prisma.priceListItem.update({
        where: { id: params.id },
        data: { active: false },
      });
      return NextResponse.json({
        ...updated,
        deactivatedInsteadOfDeleted: true,
        usedByProjects: pouzivaji.length,
        // Nazev je DATA (pravidlo 4). Kdyz projekt zadny nema, dosadi si
        // obrazovka `cenik.projektBezNazvu` ve svem jazyce (davka 7aj).
        projekty: pouzivaji.map((p) => ({ id: p.caflouProjectId, name: p.name ?? '' })),
      });
    }

    await prisma.priceListItem.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/pricelist/[id] selhalo:', err);
    const message = err instanceof Error ? err.message : '';
    return message
      ? odpovedChybyS('chybaApi.smazaniNezdariloS', { zprava: message }, 500)
      : odpovedChyby('chybaApi.smazaniNezdarilo', 500);
  }
}
