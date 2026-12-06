import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { notify } from '@/lib/notifications';
import { propisVybraneDoProjektu } from '@/lib/obsazeniNabidkyServer';

/**
 * ROZHODNUTÍ O CASTINGU (zadání 5. 12. 2026: „ještě může nastat varianta, že
 * klient odsouhlasí cenu a nevybere hlas a naopak. Měla by tam být možnost
 * schválit hlas a nebo i žádný jsem nevybral").
 *
 * ODDĚLENÉ OD CENY, SCHVÁLNĚ. Cenu klient odklepne tlačítkem u nabídky,
 * casting tímhle. Čekání na jedno nesmí držet druhé - „cena ok, hlasy ještě
 * probereme" je běžná odpověď a stejně tak „hlas máme, o ceně se ještě
 * bavíme".
 *
 * BEZ PŘIHLÁŠENÍ, jako zbytek stránky - pouští sem jen token v odkazu.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  akce: z.enum(['POTVRDIT', 'ZADNY', 'ZPET']),
  jmeno: z.string().trim().max(120).optional(),
});

export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Neplatný požadavek.' }, { status: 400 });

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

    const { akce, jmeno } = parsed.data;
    await prisma.offer.update({
      where: { id: offer.id },
      data:
        akce === 'ZPET'
          ? { castingRozhodnutoAt: null, castingBezVyberu: false, castingKdo: null }
          : {
              castingRozhodnutoAt: new Date(),
              castingBezVyberu: akce === 'ZADNY',
              castingKdo: jmeno || null,
            },
    });

    /*
     * Potvrzení je ta chvíle, kdy výběr platí - projekt se srovná s ním.
     * Propsání je přičítací, takže opakované potvrzení nic nerozbije.
     */
    const doProjektu =
      akce === 'POTVRDIT'
        ? await propisVybraneDoProjektu(offer.id, offer.caflouProjectId).catch(() => ({
            pridano: 0,
            bezUctu: [] as string[],
          }))
        : { pridano: 0, bezUctu: [] as string[] };

    if (akce !== 'ZPET') {
      void zvonek({
        id: offer.id,
        nazev: offer.projectName || offer.subject || offer.number,
        cislo: offer.number,
        firma: offer.company?.name ?? null,
        caflouProjectId: offer.caflouProjectId,
        odeslalUserId: offer.odeslalUserId,
        zadny: akce === 'ZADNY',
        kdo: jmeno || null,
        bezUctu: doProjektu.bezUctu,
      }).catch(() => undefined);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('POST /api/nabidka/[token]/casting selhalo:', err);
    return NextResponse.json({ error: 'Rozhodnutí se nepodařilo uložit.' }, { status: 500 });
  }
}

/**
 * ZVONEČEK O ROZHODNUTÍ. Stejný adresát jako u schválení nabídky: manažer
 * projektu, a když ho nabídka nemá, ten, kdo ji odeslal.
 *
 * „Žádný nesedí" je důležitější zpráva než potvrzení - znamená to připravit
 * jiné hlasy - proto je v titulku poznat na první pohled.
 */
async function zvonek(n: {
  id: string;
  nazev: string;
  cislo: string;
  firma: string | null;
  caflouProjectId: string | null;
  odeslalUserId: string | null;
  zadny: boolean;
  kdo: string | null;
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
      kind: n.zadny ? 'casting-zadny-hlas' : 'casting-potvrzen',
      title: n.zadny
        ? `Klientovi nesedí žádný hlas: ${n.nazev}`
        : `Klient potvrdil casting: ${n.nazev}`,
      body: [
        n.firma,
        n.kdo,
        n.cislo,
        n.bezUctu.length > 0 ? `do projektu se nepropsalo: ${n.bezUctu.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      url: `/admin/doklady/nabidky/${n.id}`,
    });
  } catch (err) {
    console.error('Zvonecek o rozhodnuti castingu selhal:', err);
  }
}
