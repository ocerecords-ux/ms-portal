import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { CURRENCIES } from '@/lib/doklady';
import { resolveProject } from '@/lib/projectOptions';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Uprava nabidky (zadani 6. 9. 2026). Polozky se posilaji vzdy cele - editor
// s nimi pracuje jako s jednim celkem, takze je jednodussi je prepsat nez
// dohledavat, co presne se zmenilo.
const itemSchema = z.object({
  description: z.string().trim().min(1, 'Vyplňte popis položky.').max(300),
  quantity: z.number().finite().min(0),
  unit: z.string().trim().max(20).optional(),
  unitPriceMinor: z.number().int(),
  vatRate: z.number().int().min(0).max(100),
});

const schema = z.object({
  issuerCompanyId: z.string().trim().min(1).optional(),
  companyId: z.string().trim().min(1).optional(),
  currency: z.enum(CURRENCIES).optional(),
  issueDate: z.string().trim().min(8).optional(),
  validUntil: z.string().trim().nullable().optional(),
  subject: z.string().trim().max(200).optional(),
  note: z.string().trim().max(3000).optional(),
  caflouProjectId: z.string().trim().nullable().optional(),
  // Jazyk vytistene nabidky (zadani 10. 9. 2026).
  jazyk: z.enum(['CS', 'EN']).optional(),
  // Sleva na celem dokladu (zadani 14. 9. 2026).
  slevaProcent: z.number().min(0).max(100).optional(),
  slevaMinor: z.number().int().min(0).optional(),
  slevaPopis: z.string().trim().max(200).optional(),
  // Licence z projektu se maji vytisknout na nabidce (4. 12. 2026).
  zobrazitLicence: z.boolean().optional(),
  /**
   * Další adresy jen pro tuhle nabídku (16. 12. 2026). Přičítají se k těm,
   * které portál najde sám; ukládá se, co prošlo kontrolou tvaru.
   */
  dalsiPrijemci: z.array(z.string().trim().email()).max(10).optional(),
  items: z.array(itemSchema).max(100).optional(),
});

function toDate(value: string): Date | null {
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      // Vlastní věta ze `zod` schématu je česky a klíč nemá (schválně, stejně
      // jako v dávkách 7s-7ag); klíč dostává jen záložní „Neplatná data.".
      const vlastni = parsed.error.issues[0]?.message;
      if (vlastni) return NextResponse.json({ error: vlastni }, { status: 400 });
      return odpovedChyby('chybaApi.neplatnaData', 400);
    }
    const d = parsed.data;

    const offer = await prisma.offer.findUnique({
      where: { id: params.id },
      select: { id: true, status: true, approvedAt: true, approvedByName: true },
    });
    if (!offer) return odpovedChyby('chybaApi.nabidkaNenalezena', 404);

    const data: Record<string, unknown> = {};
    if (d.issuerCompanyId !== undefined) data.issuerCompanyId = d.issuerCompanyId;
    if (d.companyId !== undefined) data.companyId = d.companyId;
    if (d.currency !== undefined) data.currency = d.currency;
    if (d.subject !== undefined) data.subject = d.subject || null;
    if (d.note !== undefined) data.note = d.note || null;
    if (d.jazyk !== undefined) data.jazyk = d.jazyk;
    if (d.slevaProcent !== undefined) data.slevaProcent = d.slevaProcent;
    if (d.slevaMinor !== undefined) data.slevaMinor = d.slevaMinor;
    if (d.slevaPopis !== undefined) data.slevaPopis = d.slevaPopis || null;
    if (d.zobrazitLicence !== undefined) data.zobrazitLicence = d.zobrazitLicence;
    if (d.dalsiPrijemci !== undefined) {
      // Duplicity a velikost písmen pryč - adresa je adresa.
      data.dalsiPrijemci = [...new Set(d.dalsiPrijemci.map((e) => e.toLowerCase()))];
    }
    if (d.caflouProjectId !== undefined) {
      const projekt = await resolveProject(d.caflouProjectId);
      data.caflouProjectId = projekt.caflouProjectId;
      data.projectName = projekt.projectName;
    }

    if (d.issueDate !== undefined) {
      const date = toDate(d.issueDate);
      if (!date) return odpovedChyby('chybaApi.neplatneDatumVystaveni', 400);
      data.issueDate = date;
    }
    if (d.validUntil !== undefined) {
      if (!d.validUntil) {
        data.validUntil = null;
      } else {
        const date = toDate(d.validUntil);
        if (!date) return odpovedChyby('chybaApi.neplatnaPlatnostDo', 400);
        data.validUntil = date;
      }
    }

    /**
     * ZMĚNA SCHVÁLENÉ NABÍDKY SHODÍ SCHVÁLENÍ (zadání 11. 12. 2026: „uprav to
     * tak, ať to můžu ještě měnit a projeví se to i u něj").
     *
     * Do teď server úpravu schválené nabídky odmítl a bylo to po všem. Teď
     * měnit jde - jenže stránka pro klienta je živá, takže by se mu znění pod
     * rukama přepsalo a u nabídky by dál stálo, že ji schválil. Odsouhlasil
     * ale něco jiného. Proto schválení padá: stav se vrací na Odeslaná a
     * klient schvaluje znovu. Kdo a kdy to měl schválené předtím, zůstává
     * zapsané, ať je po úpravě poznat, že k tomu došlo.
     *
     * Hlídá se stav PŘED uložením, ne co přišlo v těle - editor posílá celý
     * formulář a o schválení nic neví.
     */
    const padaSchvaleni = offer.status === 'APPROVED';
    if (padaSchvaleni) {
      data.status = 'SENT';
      data.approvedAt = null;
      data.approvedByName = null;
      data.zmenenoPoSchvaleniAt = new Date();
      data.drivSchvalenoAt = offer.approvedAt;
      data.drivSchvalilKdo = offer.approvedByName;
    }

    await prisma.$transaction(async (tx) => {
      await tx.offer.update({ where: { id: params.id }, data });
      if (d.items) {
        await tx.offerItem.deleteMany({ where: { offerId: params.id } });
        if (d.items.length > 0) {
          await tx.offerItem.createMany({
            data: d.items.map((item, index) => ({
              offerId: params.id,
              description: item.description,
              quantity: item.quantity,
              unit: item.unit || null,
              unitPriceMinor: item.unitPriceMinor,
              vatRate: item.vatRate,
              sortOrder: (index + 1) * 10,
            })),
          });
        }
      }
    });

    // Editor podle toho řekne, že klient musí schválit znovu.
    return NextResponse.json({ ok: true, schvaleniZruseno: padaSchvaleni });
  } catch (err) {
    console.error('PATCH /api/admin/offers/[id] selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const offer = await prisma.offer.findUnique({ where: { id: params.id }, select: { status: true } });
    if (!offer) return odpovedChyby('chybaApi.nabidkaNenalezena', 404);
    if (offer.status === 'APPROVED') {
      return odpovedChyby('chybaApi.schvalenouNabidkuNejdeSmazat', 409);
    }

    await prisma.offer.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/offers/[id] selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.smazaniNezdariloS', { zprava: message }, 500);
  }
}
