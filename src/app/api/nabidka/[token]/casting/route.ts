import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { notify } from '@/lib/notifications';
import { nactiObsazeni, propisVybraneDoProjektu } from '@/lib/obsazeniNabidkyServer';
import { sendCastingRozhodnutiEmail } from '@/lib/email';
import { zaznamenejMail } from '@/lib/notifications';

/**
 * ROZHODNUTÍ O CASTINGU (zadání 5. 12. 2026: „ještě může nastat varianta, že
 * klient odsouhlasí cenu a nevybere hlas a naopak. Měla by tam být možnost
 * schválit hlas a nebo i žádný jsem nevybral").
 *
 * `ZADNY` se od 8. 12. 2026 jmenuje klientovi „Chci další hlasy" - je to
 * pokyn, ne stížnost, a takhle je rovnou jasné, co se po nás chce. Uvnitř
 * zůstává stejná hodnota, ať se nemusí přepisovat, co už je v databázi.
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
      // Zvoneček i mail - „chci další hlasy" je práce navíc a nesmí čekat,
      // až se někdo podívá do portálu (zadání 8. 12. 2026).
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
        // Do mailu patří i to, co je vybrané - jinak se musí klikat do portálu
        // jen kvůli jednomu jménu (8. 12. 2026).
        vybrani:
          akce === 'POTVRDIT'
            ? await nactiObsazeni(offer.id)
                .then((role) =>
                  role.flatMap((r) =>
                    r.hlasy.filter((h) => h.vybrano).map((h) => (r.nazev.trim() ? `${r.nazev}: ${h.jmeno}` : h.jmeno)),
                  ),
                )
                .catch(() => [])
            : [],
      }).catch(() => undefined);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('POST /api/nabidka/[token]/casting selhalo:', err);
    return NextResponse.json({ error: 'Rozhodnutí se nepodařilo uložit.' }, { status: 500 });
  }
}

/**
 * ZVONEČEK A MAIL O ROZHODNUTÍ. Stejný adresát jako u schválení nabídky:
 * manažer projektu, a když ho nabídka nemá, ten, kdo ji odeslal.
 *
 * „Chci další hlasy" je důležitější zpráva než potvrzení - znamená to
 * připravit a nahrát další ukázky - proto je v titulku poznat na první
 * pohled.
 *
 * MAIL AŽ OD 8. 12. 2026 („mělo by mi to zařvat ve zvonečku a dojít do
 * mailu"). Samotný zvoneček stačí na zprávu, kterou si člověk přečte, až se
 * podívá; tohle je ale pokyn k práci a ten musí dojít za člověkem.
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
  /** Jména vybraných hlasů - do mailu u potvrzení. */
  vybrani: string[];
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

    const upozorneni = await notify({
      userId: prijemce,
      kind: n.zadny ? 'casting-dalsi-hlasy' : 'casting-potvrzen',
      title: n.zadny
        ? `Klient chce další hlasy: ${n.nazev}`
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

    /*
     * MAIL ZA ZVONEČKEM. Nikdy nevyhazuje: rozhodnutí klienta je zapsané
     * dávno před tímhle a neodeslaná zpráva ho nesmí shodit. Výsledek od
     * pošty se zapisuje k upozornění, ať jde za měsíc dohledat, jestli mail
     * opravdu odešel (viz lib/notifications.ts).
     */
    const adresa = await prisma.user
      .findUnique({ where: { id: prijemce }, select: { email: true } })
      .catch(() => null);
    if (adresa?.email?.trim()) {
      const zaklad = (process.env.NEXTAUTH_URL || 'https://www.msportal.cz').replace(/\/$/, '');
      const vysledek = await sendCastingRozhodnutiEmail({
        to: adresa.email.trim(),
        dalsiHlasy: n.zadny,
        nazev: n.nazev,
        cislo: n.cislo,
        firma: n.firma,
        kdo: n.kdo,
        vybrani: n.vybrani,
        odkaz: `${zaklad}/admin/doklady/nabidky/${n.id}`,
      }).catch((err: unknown) => {
        console.error('Mail o rozhodnutí castingu selhal:', err);
        return { sent: false as const, reason: err instanceof Error ? err.message : 'chyba odeslání' };
      });
      await zaznamenejMail(upozorneni, vysledek);
    }
  } catch (err) {
    console.error('Zvonecek o rozhodnuti castingu selhal:', err);
  }
}
