import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { OfferEditor } from './OfferEditor';
import { listProjectOptions } from '@/lib/projectOptions';
import { mapaHercuProjektu, mapaKlientuProjektu } from '@/lib/prijemceNabidky';
import { computeTotals } from '@/lib/doklady';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';
import { DrobeckyDokladu } from '@/components/DrobeckyDokladu';
import { HlavickaProjektu } from '@/components/HlavickaProjektu';
import { nactiKontextProjektu } from '@/lib/kontextProjektu';
import { smiNaKartyFirem } from '@/lib/pristupyServer';

// Detail nabidky - editor, ktery vypada jako samotny doklad (zadani 8. 9. 2026:
// "hlavně, ať je vše přehledné a intuitivní").
export const dynamic = 'force-dynamic';

export default async function OfferDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  /** `?projekt=` nesou odkazy z projektu - viz DrobeckyDokladu. */
  searchParams?: { projekt?: string };
}) {
  const jazyk = nactiJazyk();
  const [offer, issuers, companies] = await Promise.all([
    prisma.offer.findUnique({
      where: { id: params.id },
      include: {
        issuer: true,
        company: true,
        items: { orderBy: { sortOrder: 'asc' } },
        // Faktury vystavene z teto nabidky - muze jich byt vic (zadani
        // 15. 9. 2026: fakturuje se i po castech).
        invoices: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            number: true,
            status: true,
            slevaProcent: true,
            slevaMinor: true,
            items: { select: { quantity: true, unitPriceMinor: true, vatRate: true } },
          },
        },
      },
    }),
    prisma.issuerCompany.findMany({ where: { active: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }),
    prisma.company.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, ic: true } }),
  ]);
  if (!offer) notFound();

  const projects = await listProjectOptions();

  const smiNaFirmu = await smiNaKartyFirem();
  /* Hlavicka projektu nad dokladem (zadani 7. 10. 2026) - jen kdyz se sem
     prislo z projektu; viz lib/kontextProjektu.ts. */
  const kontextProjektu = await nactiKontextProjektu(searchParams?.projekt, jazyk);
  // Komu nabidka poleti - viz lib/prijemceNabidky.ts (zadani 17. 9. 2026).
  const [klientiProjektu, herciProjektu] = await Promise.all([mapaKlientuProjektu(), mapaHercuProjektu()]);

  /**
   * VŠICHNI HERCI DO CASTINGU (zadání 15. 12. 2026: „nenajde mi to všechny
   * herce, když hledám v castingu").
   *
   * V poli u hlasu se do teď nabízeli jen herci, kteří mají v knihovně
   * nahrané demo - ostatní se museli vypsat rukou a nebylo poznat, že
   * existují. Seznam je tu celý; u koho demo je, se přidá samo.
   */
  const vsichniHerci = await prisma.user
    .findMany({
      where: { role: 'HEREC', active: true, name: { not: null } },
      select: { name: true },
      orderBy: { name: 'asc' },
    })
    .then((r) => r.map((u) => (u.name ?? '').trim()).filter(Boolean))
    .catch(() => [] as string[]);

  const bankAccounts = await prisma.bankAccount.findMany({
    where: { issuerCompanyId: offer.issuerCompanyId, currency: offer.currency },
    orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Linka historie misto holeho „zpet" (pripominka 7. 10. 2026). */}
      {kontextProjektu && <HlavickaProjektu kontext={kontextProjektu} jazyk={jazyk} />}

      <DrobeckyDokladu
        zpetHref="/admin/doklady/nabidky"
        zpetPopisek={prelozit(jazyk, 'nabidka.zpetNaNabidky')}
        projekt={offer.caflouProjectId ? { id: offer.caflouProjectId, nazev: offer.projectName ?? '' } : null}
        firma={{ id: offer.companyId, nazev: offer.company.name }}
        smiNaFirmu={smiNaFirmu}
        zProjektu={Boolean(searchParams?.projekt)}
        jazyk={jazyk}
      />

      <OfferEditor
        offer={{
          id: offer.id,
          number: offer.number,
          status: offer.status,
          issuerCompanyId: offer.issuerCompanyId,
          companyId: offer.companyId,
          currency: offer.currency,
          issueDate: offer.issueDate.toISOString().slice(0, 10),
          validUntil: offer.validUntil ? offer.validUntil.toISOString().slice(0, 10) : '',
          subject: offer.subject ?? '',
          note: offer.note ?? '',
          approvalToken: offer.approvalToken,
          sentAt: offer.sentAt ? offer.sentAt.toISOString() : null,
          approvedAt: offer.approvedAt ? offer.approvedAt.toISOString() : null,
          approvedByName: offer.approvedByName,
          rejectedAt: offer.rejectedAt ? offer.rejectedAt.toISOString() : null,
          // Změna po schválení (11. 12. 2026) - viz /api/admin/offers/[id].
          zmenenoPoSchvaleniAt: offer.zmenenoPoSchvaleniAt
            ? offer.zmenenoPoSchvaleniAt.toISOString()
            : null,
          drivSchvalenoAt: offer.drivSchvalenoAt ? offer.drivSchvalenoAt.toISOString() : null,
          drivSchvalilKdo: offer.drivSchvalilKdo,
          caflouProjectId: offer.caflouProjectId ?? '',
          projectName: offer.projectName,
          jazyk: offer.jazyk,
          faktury: offer.invoices.map((f) => ({
            id: f.id,
            number: f.number,
            status: f.status,
            celkemMinor: computeTotals(f.items, {
              slevaProcent: f.slevaProcent,
              slevaMinor: f.slevaMinor,
              slevaPopis: null,
            }).incVat,
          })),
          slevaProcent: offer.slevaProcent,
          slevaMinor: offer.slevaMinor,
          slevaPopis: offer.slevaPopis,
          // Licence z projektu na nabídce (4. 12. 2026).
          zobrazitLicence: offer.zobrazitLicence,
          // Další adresy jen pro tuhle nabídku (16. 12. 2026).
          dalsiPrijemci: offer.dalsiPrijemci ?? [],
          items: offer.items.map((i) => ({
            description: i.description,
            quantity: i.quantity,
            unit: i.unit ?? '',
            unitPriceMinor: i.unitPriceMinor,
            vatRate: i.vatRate,
          })),
        }}
        issuer={{
          name: offer.issuer.name,
          ic: offer.issuer.ic,
          dic: offer.issuer.dic,
          vatPayer: offer.issuer.vatPayer,
          addressStreet: offer.issuer.addressStreet,
          addressCity: offer.issuer.addressCity,
          addressZip: offer.issuer.addressZip,
        }}
        company={{
          name: offer.company.name,
          ic: offer.company.ic,
          dic: offer.company.dic,
          contactEmail: offer.company.contactEmail,
          // Adresy zvlášť na nabídky (12. 10. 2026) - ať je v editoru vidět, komu to půjde.
          nabidkyEmaily: offer.company.nabidkyEmaily,
          // Další kontakty firmy (20. 10. 2026) - server je posílá všechny,
          // tak ať je v editoru vidět celý seznam (16. 12. 2026).
          kontaktEmaily: offer.company.kontaktEmaily,
          addressStreet: offer.company.addressStreet,
          addressCity: offer.company.addressCity,
          addressZip: offer.company.addressZip,
        }}
        issuers={issuers.map((i) => ({ id: i.id, name: i.name }))}
        companies={companies}
        bankAccounts={bankAccounts.map((a) => ({
          label: a.label,
          accountNumber: a.accountNumber,
          iban: a.iban,
        }))}
        projects={projects.map((p) => ({ id: p.id, label: p.label, finished: p.finished }))}
        klientiProjektu={klientiProjektu}
        herciProjektu={herciProjektu}
        vsichniHerci={vsichniHerci}
      />
    </div>
  );
}
