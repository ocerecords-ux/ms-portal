import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { expandNumberFormat, nazevFaktury } from '@/lib/doklady';
import { getRateForCurrency } from '@/lib/cnb';
import { resolveProject } from '@/lib/projectOptions';
import { castPodlePoradi } from '@/lib/fakturaCast';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Zalozeni faktury (zadani 6. 9. 2026). Cislo se bere z ciselne rady vlastni
// firmy a rada se rovnou posune.
//
// Faktura muze vzniknout i z odsouhlasene nabidky - pak se prevezme odberatel,
// mena, predmet i vsechny polozky, aby se nic neprepisovalo rucne.
// Kdyz faktura vznika z nabidky, chodi sem uz UPRAVENY doklad - stranka
// /admin/doklady/faktury/nova ho necha projit a teprve Ulozit posle tohle
// (zadani 8. 9. 2026). Co neprijde, se dopocita z nabidky jako driv.
const itemSchema = z.object({
  description: z.string().trim().min(1),
  quantity: z.number(),
  unit: z.string().trim().max(20).optional(),
  unitPriceMinor: z.number().int(),
  vatRate: z.number().int(),
});

const schema = z.object({
  issuerCompanyId: z.string().trim().min(1, 'Vyberte, za kterou firmu fakturujete.').optional(),
  companyId: z.string().trim().min(1, 'Vyberte odběratele.').optional(),
  subject: z.string().trim().max(200).optional(),
  offerId: z.string().trim().min(1).optional(),
  caflouProjectId: z.string().trim().nullable().optional(),
  note: z.string().trim().max(2000).optional(),
  variableSymbol: z.string().trim().max(20).optional(),
  bankAccountId: z.string().trim().min(1).nullable().optional(),
  issueDate: z.string().trim().optional(),
  taxDate: z.string().trim().nullable().optional(),
  dueDate: z.string().trim().nullable().optional(),
  // Rezim DPH a jazyk vytisteneho dokladu (zadani 10. 9. 2026).
  rezimDph: z.enum(['STANDARD', 'PRENESENA', 'MIMO_PREDMET']).optional(),
  jazyk: z.enum(['CS', 'EN']).optional(),
  // Sleva na celem dokladu (zadani 14. 9. 2026).
  slevaProcent: z.number().min(0).max(100).optional(),
  slevaMinor: z.number().int().min(0).optional(),
  slevaPopis: z.string().trim().max(200).optional(),
  items: z.array(itemSchema).max(100).optional(),
});

/** "2026-09-08" -> Date; co neni datum, bereme jako nevyplnene. */
function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function POST(req: NextRequest) {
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
    const input = parsed.data;

    // Z nabidky prebirame vsechno - a to jen z odsouhlasene.
    let offer = null;
    if (input.offerId) {
      offer = await prisma.offer.findUnique({
        where: { id: input.offerId },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!offer) return odpovedChyby('chybaApi.nabidkaNenalezena', 404);
      // Puvodne slo fakturovat jen z odsouhlasene nabidky. Schvalovani pres
      // odkaz je ale dobrovolne a casto se domlouva jinak (telefon, e-mail),
      // takze cekat na nej znamenalo, ze fakturu z nabidky nesel vystavit
      // vubec (zadani 8. 9. 2026: "potreboval bych, aby z nabidky sla
      // vytvorit faktura"). Brani se uz jen odmitnuta nabidka.
      if (offer.status === 'REJECTED') {
        return odpovedChyby('chybaApi.nabidkuKlientOdmitl', 409);
      }
      /**
       * Z JEDNE NABIDKY MUZE BYT VIC FAKTUR (zadani 15. 9. 2026: „kdyz bude
       * nabidka na nejakou cenu a my to pak castecne vyfakturujeme... jestli
       * to bude v pohode, kdyz z jedne nabidky udelam dve faktury").
       *
       * Do 15. 9. 2026 se druha faktura odmitla. U vetsich zakazek se ale
       * bezne fakturuje po castech - zaloha nezalohova, proste dva ostre
       * doklady. Kolik uz je z nabidky vyfakturovano a kolik zbyva, ukazuje
       * nabidka sama (viz OfferEditor).
       */
    }

    const issuerCompanyId = offer?.issuerCompanyId ?? input.issuerCompanyId;
    const companyId = offer?.companyId ?? input.companyId;
    if (!issuerCompanyId || !companyId) {
      return odpovedChyby('chybaApi.chybiVystavovatelNeboOdberatel', 400);
    }

    const issuer = await prisma.issuerCompany.findUnique({ where: { id: issuerCompanyId } });
    if (!issuer) return odpovedChyby('chybaApi.vlastniFirmaNenalezena', 404);

    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) return odpovedChyby('chybaApi.odberatelNenalezen', 404);

    /**
     * PRVNÍ, NEBO DRUHÁ ČÁST (zadání 29. 9. 2026). Jen předvyplnění podle
     * počtu faktur, které už z té nabídky jsou - přesně takhle běží zakázka
     * u Albatrosu: nabídka na celek, po podpisu smlouvy polovina, zbytek
     * potom. Dá se přepsat na faktuře; nic se z toho netiskne.
     *
     * JEN U FIRMY, KTERÁ TO TAK MÁ (zadání 30. 9. 2026: „ty části faktur mají
     * být jen u Albatrosu"). Do teď značku dostala každá faktura z nabídky,
     * takže se objevila i u klientů, kterým se fakturuje najednou.
     */
    const castZakazky =
      input.offerId && company.fakturujeNaCasti
        ? castPodlePoradi(
            await prisma.invoice.count({
              where: { offerId: input.offerId, status: { not: 'CANCELLED' } },
            }),
          )
        : null;

    const currency = offer?.currency ?? issuer.defaultCurrency;

    // Denni kurz CNB k dnesnimu dni. Kdyz se CNB nepodari zeptat, ulozime 1 a
    // kurz jde doplnit rucne - kvuli tomu faktura padat nebude.
    const rate = await getRateForCurrency(currency);

    // Datumy z formulare maji prednost; kdyz neprijdou, plati dnesek a
    // splatnost podle karty odberatele.
    const issueDate = toDate(input.issueDate) ?? new Date();
    const dueDate =
      toDate(input.dueDate) ??
      (() => {
        const d = new Date(issueDate);
        d.setDate(d.getDate() + (company.paymentTermDays ?? 14));
        return d;
      })();
    const taxDate = toDate(input.taxDate) ?? issueDate;

    // Ucet z formulare, jinak vychozi ve mene dokladu.
    const account =
      input.bankAccountId === undefined
        ? await prisma.bankAccount.findFirst({
            where: { issuerCompanyId, currency },
            orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
            select: { id: true },
          })
        : input.bankAccountId
          ? await prisma.bankAccount.findFirst({
              where: { id: input.bankAccountId, issuerCompanyId },
              select: { id: true },
            })
          : null;

    // Polozky: upravene z formulare, jinak presne ty z nabidky.
    const polozky =
      input.items ??
      (offer?.items ?? []).map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unit: item.unit,
        unitPriceMinor: item.unitPriceMinor,
        vatRate: item.vatRate,
      }));

    // Vazba na projekt: co prislo z formulare, jinak to, co bylo u nabidky.
    const projekt = await resolveProject(
      input.caflouProjectId === undefined ? offer?.caflouProjectId : input.caflouProjectId,
    );

    let created = null;
    let sequence = issuer.invoiceNextNumber;
    for (let attempt = 0; attempt < 20 && !created; attempt++) {
      const number = expandNumberFormat(issuer.invoiceNumberFormat, sequence);
      const exists = await prisma.invoice.findUnique({ where: { number }, select: { id: true } });
      if (exists) {
        sequence += 1;
        continue;
      }
      const seq = sequence;
      created = await prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.create({
          data: {
            number,
            // Variabilni symbol = cislo faktury bez necislic. Podle nej se pak
            // budou parovat platby z banky.
            variableSymbol: input.variableSymbol?.trim() || number.replace(/\D/g, '') || String(seq),
            issuerCompanyId,
            companyId,
            bankAccountId: account?.id ?? null,
            currency,
            exchangeRate: rate?.rate ?? 1,
            exchangeRateDate: rate ? new Date() : null,
            issueDate,
            taxDate,
            dueDate,
            // Název nese i projekt (16. 12. 2026) - viz nazevFaktury
            // v lib/doklady.ts. Předmět vyplněný ručně zůstává, jak je
            // napsaný; dopisuje se jen ten převzatý z nabídky.
            subject: input.subject ?? nazevFaktury(offer?.subject ?? null, projekt.projectName),
            note: input.note ?? offer?.note ?? null,
            offerId: offer?.id ?? null,
            interniCast: castZakazky,
            caflouProjectId: projekt.caflouProjectId,
            projectName: projekt.projectName,
            rezimDph: input.rezimDph ?? 'STANDARD',
            // Bez vyberu plati jazyk nasi firmy (19. 10. 2026).
            jazyk: input.jazyk ?? offer?.jazyk ?? issuer.defaultJazyk,
            // Pri prevodu nabidky na fakturu se sleva prenese s ni - klient
            // ji videl v nabidce a na fakture ji ceka taky.
            slevaProcent: input.slevaProcent ?? offer?.slevaProcent ?? 0,
            slevaMinor: input.slevaMinor ?? offer?.slevaMinor ?? 0,
            slevaPopis: input.slevaPopis || offer?.slevaPopis || null,
            ...(polozky.length > 0
              ? {
                  items: {
                    create: polozky.map((item, index) => ({
                      description: item.description,
                      quantity: item.quantity,
                      unit: item.unit || 'ks',
                      unitPriceMinor: item.unitPriceMinor,
                      vatRate: item.vatRate,
                      sortOrder: (index + 1) * 10,
                    })),
                  },
                }
              : {}),
          },
        });
        await tx.issuerCompany.update({
          where: { id: issuerCompanyId },
          data: { invoiceNextNumber: seq + 1 },
        });
        return invoice;
      });
    }

    if (!created) {
      return odpovedChyby('chybaApi.cisloFakturyNeprideleno', 409);
    }

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error('POST /api/admin/invoices selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.zalozeniNezdariloS', { zprava: message }, 500);
  }
}
