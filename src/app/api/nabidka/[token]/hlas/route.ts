import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { notify } from '@/lib/notifications';
import { prepniHlas, propisVybraneDoProjektu } from '@/lib/obsazeniNabidkyServer';

/**
 * VÝBĚR HLASU KLIENTEM (zadání 5. 12. 2026: „dáváme na výběr třeba někdy
 * i tři hlasy").
 *
 * BEZ PŘIHLÁŠENÍ, jako schvalování nabídky vedle - klient přišel z mailu
 * odkazem. Token je jediná věc, která sem pouští: nabídka se hledá výhradně
 * podle něj a role se pak dohledává uvnitř ní, takže cizím tokenem se do
 * cizího obsazení sáhnout nedá.
 *
 * VÝBĚR JDE ZMĚNIT, dokud nabídka není schválená. Klient si pustí tři hlasy,
 * klikne, pak si to rozmyslí - ztvrdnout by to mělo až s nabídkou samotnou.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  roleId: z.string().trim().min(1).max(64),
  hlasId: z.string().trim().min(1).max(64),
});

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Neplatný požadavek.' }, { status: 400 });

    /*
     * JEN ODKAZ NA NABÍDKU. Přeposlaná stránka s hlasy (/hlasy/<token>) sem
     * nechodí: klient agentury si casting neodklepává (8. 12. 2026).
     */
    const offer = await prisma.offer.findUnique({
      where: { approvalToken: params.token },
      select: {
        id: true,
        status: true,
        number: true,
        subject: true,
        projectName: true,
        caflouProjectId: true,
        odeslalUserId: true,
        company: { select: { name: true } },
      },
    });
    if (!offer) return NextResponse.json({ error: 'Nabídka nenalezena.' }, { status: 404 });
    if (offer.status === 'APPROVED') {
      return NextResponse.json({ error: 'Tahle nabídka už je schválená.' }, { status: 409 });
    }

    const vysledek = await prepniHlas(offer.id, parsed.data.roleId, parsed.data.hlasId);
    if (!vysledek) return NextResponse.json({ error: 'Role nenalezena.' }, { status: 404 });

    /*
     * VYBRANÉ HLASY ROVNOU DO PROJEKTU (5. 12. 2026). Jde to i při
     * odškrtnutí - propisuje se celý současný výběr, a protože se do
     * projektu jen přidává, odškrtnutí nikoho nevyhodí.
     */
    const doProjektu = await propisVybraneDoProjektu(offer.id, offer.caflouProjectId).catch(() => ({
      pridano: 0,
      bezUctu: [] as string[],
    }));

    // Zvoneček jen při zapnutí - odškrtnutí nikoho budit nemusí.
    if (vysledek.vybrano) {
      void zvonekOVyberu({
        id: offer.id,
        nazev: offer.projectName || offer.subject || offer.number,
        cislo: offer.number,
        firma: offer.company?.name ?? null,
        caflouProjectId: offer.caflouProjectId,
        odeslalUserId: offer.odeslalUserId,
        role: vysledek.role,
        jmeno: vysledek.jmeno,
        bezUctu: doProjektu.bezUctu,
      }).catch(() => undefined);
    }

    return NextResponse.json({ ok: true, vybrano: vysledek.vybrano });
  } catch (err) {
    console.error('POST /api/nabidka/[token]/hlas selhalo:', err);
    return NextResponse.json({ error: 'Výběr se nepodařilo uložit.' }, { status: 500 });
  }
}

/**
 * ZVONEČEK O VYBRANÉM HLASU. Stejný adresát jako u schválení nabídky vedle:
 * manažer projektu, a když ho nabídka nemá, ten, kdo ji odeslal.
 *
 * Bez tohohle se klientův výběr pozná jen tím, že si někdo otevře nabídku -
 * a plánovat se s ním má hned, protože vybraný hlas musí mít čas ve studiu.
 *
 * Nikdy nevyhazuje: zvoneček nesmí shodit výběr, na který klient právě klepl.
 */
async function zvonekOVyberu(n: {
  id: string;
  nazev: string;
  cislo: string;
  firma: string | null;
  caflouProjectId: string | null;
  odeslalUserId: string | null;
  role: string;
  jmeno: string;
  /** Jména, pro která se nenašel účet herce - do projektu se nepropsala. */
  bezUctu: string[];
}): Promise<void> {
  try {
    const meta = n.caflouProjectId
      ? await prisma.projectMeta.findUnique({
          where: { caflouProjectId: n.caflouProjectId },
          select: { managerUserId: true },
        })
      : null;
    const prijemce = meta?.managerUserId || n.odeslalUserId;
    if (!prijemce) return;

    await notify({
      userId: prijemce,
      kind: 'nabidka-vybrany-hlas',
      title: n.role ? `Klient vybral hlas: ${n.role} — ${n.jmeno}` : `Klient vybral hlas: ${n.jmeno}`,
      body: [
        n.nazev,
        n.firma,
        n.cislo,
        // Bez účtu se hlas do projektu nepropsal - ať se to nezjistí až při
        // plánování frekvencí.
        n.bezUctu.length > 0 ? `do projektu se nepropsalo: ${n.bezUctu.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      url: `/admin/doklady/nabidky/${n.id}`,
    });
  } catch (err) {
    console.error('Zvonecek o vyberu hlasu selhal:', err);
  }
}
