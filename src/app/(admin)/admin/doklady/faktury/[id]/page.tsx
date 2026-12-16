import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { jeCastFaktury } from '@/lib/fakturaCast';
import { InvoiceEditor } from './InvoiceEditor';
import { listProjectOptions } from '@/lib/projectOptions';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit, prelozitS } from '@/lib/jazyk';
import { prijemciUpominek, stavyUpominek } from '@/lib/upominkyServer';
import { kdyOdesla, kdyPujde, popisPoradi } from '@/lib/upominkaStav';
import { PoslatUpominku, ZastavitUpominky } from '../PoslatUpominku';
import { DrobeckyDokladu } from '@/components/DrobeckyDokladu';
import { HlavickaProjektu } from '@/components/HlavickaProjektu';
import { nactiKontextProjektu } from '@/lib/kontextProjektu';
import { smiNaKartyFirem } from '@/lib/pristupyServer';
import { formatDatumCas } from '@/lib/jazyk';

// Detail faktury - stejny "vypada jako doklad" editor jako u nabidek.
export const dynamic = 'force-dynamic';

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  /** `?projekt=` nesou odkazy z projektu - viz DrobeckyDokladu. */
  searchParams?: { projekt?: string };
}) {
  const jazyk = nactiJazyk();

  const invoice = await prisma.invoice.findUnique({
    where: { id: params.id },
    include: {
      issuer: { include: { bankAccounts: { orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }] } } },
      company: true,
      offer: { select: { id: true, number: true } },
      items: { orderBy: { sortOrder: 'asc' } },
      // Komu a kdy faktura odesla (zadani 15. 9. 2026).
      odeslani: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!invoice) notFound();

  const projects = await listProjectOptions();

  const smiNaFirmu = await smiNaKartyFirem();
  /* Hlavicka projektu nad dokladem (zadani 7. 10. 2026) - jen kdyz se sem
     prislo z projektu; viz lib/kontextProjektu.ts. */
  const kontextProjektu = await nactiKontextProjektu(searchParams?.projekt, jazyk);

  /**
   * UPOMÍNKA U FAKTURY PO SPLATNOSTI (zadání 10. 12. 2026: „potřebuji mít
   * možnost posílat upomínky i ručně nějakým tlačítkem" → „Chci to u faktury
   * v Dokladech"). Proužek nad dokladem říká, co už odešlo a co půjde samo,
   * a dává tlačítko poslat hned - ať se kvůli jednomu mailu nechodí na
   * Doklady → Upomínky.
   */
  const poSplatnosti = Boolean(
    invoice.status === 'SENT' && !invoice.paidAt && invoice.dueDate && invoice.dueDate < new Date(),
  );
  /**
   * ZASTAVIT UPOMÍNKY (14. 12. 2026) jde u odeslané nezaplacené faktury,
   * schválně i PŘED splatností - „tuhle neupomínejte" se domlouvá dopředu.
   * Proto se pruh ukazuje i u faktury, která po splatnosti ještě není.
   */
  const lzeZastavitUpominky = invoice.status === 'SENT' && !invoice.paidAt;
  const pruhUpominky = poSplatnosti || lzeZastavitUpominky;
  const stavUpominek = pruhUpominky ? (await stavyUpominek([invoice.id])).get(invoice.id) ?? null : null;
  const komuUpominka = poSplatnosti
    ? (await prijemciUpominek([invoice.id])).get(invoice.id) ?? null
    : null;
  const posledniUpominka = stavUpominek?.odeslane[0] ?? null;
  const upominkyZastaveny = invoice.upominkyZastaveny === true;

  const companies = await prisma.company.findMany({
    where: { active: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, ic: true },
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Linka historie misto holeho „zpet" (pripominka 7. 10. 2026). */}
      {kontextProjektu && <HlavickaProjektu kontext={kontextProjektu} jazyk={jazyk} />}

      {/* NEODESLANÁ FAKTURA (29. 10. 2026) - červeně a na prvním místě, aby
          se tu nedalo klikat dál a nevšimnout si toho. Zmizí samo, jakmile
          faktura odejde; viz lib/neodeslaneFaktury.ts. */}
      {invoice.chybaOdeslani && (
        <div className="bg-dangerTint border border-danger rounded-card px-5 py-4">
          <p className="font-heading font-semibold text-danger text-sm m-0 uppercase tracking-wide">
            {prelozit(jazyk, 'faktura.neodeslaNadpisJedna')}
          </p>
          <p className="text-sm font-body text-ink m-0 mt-1">{invoice.chybaOdeslani}</p>
          <p className="text-xs font-body text-muted m-0 mt-1">
            {invoice.chybaOdeslaniAt ? `${formatDatumCas(jazyk, invoice.chybaOdeslaniAt)} · ` : ''}
            {prelozit(jazyk, 'faktura.neodeslaPoznamka')}
          </p>
        </div>
      )}

      <DrobeckyDokladu
        zpetHref="/admin/doklady/faktury"
        zpetPopisek={prelozit(jazyk, 'faktura.zpetNaFaktury')}
        projekt={
          invoice.caflouProjectId ? { id: invoice.caflouProjectId, nazev: invoice.projectName ?? '' } : null
        }
        firma={{ id: invoice.companyId, nazev: invoice.company.name }}
        smiNaFirmu={smiNaFirmu}
        zProjektu={Boolean(searchParams?.projekt)}
        jazyk={jazyk}
      />

      {pruhUpominky && (
        <div className="bg-surface border border-line rounded-card px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <p
              className={`font-heading font-semibold text-sm m-0 uppercase tracking-wide ${
                poSplatnosti && !upominkyZastaveny ? 'text-danger' : 'text-muted'
              }`}
            >
              {/* Nadpis říká to hlavní: zastavené upomínky přebijí i to, že
                  je faktura po splatnosti (14. 12. 2026). Věta je zatím tady,
                  ne ve slovníku - lib/jazyk.ts má rozpracovanou překladovou
                  dávku a přesune se, až doběhne. */}
              {upominkyZastaveny
                ? jazyk === 'en'
                  ? 'Reminders stopped'
                  : 'Upomínky zastavené'
                : poSplatnosti
                  ? prelozit(jazyk, 'upominky.poSplatnosti')
                  : jazyk === 'en'
                    ? 'Reminders'
                    : 'Upomínky'}
            </p>
            <p className="text-xs font-body text-muted m-0 mt-1">
              {[
                upominkyZastaveny
                  ? jazyk === 'en'
                    ? `nothing goes out on its own${
                        invoice.upominkyZastavilKdo ? ` — stopped by ${invoice.upominkyZastavilKdo}` : ''
                      }`
                    : `samo nic nepůjde${
                        invoice.upominkyZastavilKdo ? ` — zastavil ${invoice.upominkyZastavilKdo}` : ''
                      }`
                  : null,
                posledniUpominka
                  ? prelozitS(jazyk, 'faktura.upominkaSla', {
                      poradi: posledniUpominka.poradi,
                      kdy: kdyOdesla(posledniUpominka.kdy, jazyk),
                    })
                  : null,
                stavUpominek?.dalsi
                  ? `${popisPoradi(stavUpominek.dalsi.poradi, jazyk)} ${kdyPujde(stavUpominek.dalsi, jazyk)}`
                  : null,
                poSplatnosti ? komuUpominka ?? prelozit(jazyk, 'upominky.neniKomuPoslat') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* U zastavené faktury se ruční odeslání nenabízí - kdo ji
                upomínat chce, nejdřív upomínky zase spustí. */}
            {poSplatnosti && !upominkyZastaveny && (
              <PoslatUpominku invoiceId={invoice.id} komu={komuUpominka} />
            )}
            {lzeZastavitUpominky && (
              <ZastavitUpominky invoiceId={invoice.id} zastaveno={upominkyZastaveny} />
            )}
          </div>
        </div>
      )}

      <InvoiceEditor
        issuerCompanyId={invoice.issuerCompanyId}
        invoice={{
          id: invoice.id,
          number: invoice.number,
          variableSymbol: invoice.variableSymbol,
          status: invoice.status,
          interniCast: jeCastFaktury(invoice.interniCast) ? invoice.interniCast : null,
          /**
           * Značka 1. / 2. část se nabízí jen u firmy, která na dvě části
           * opravdu fakturuje (zadání 30. 9. 2026). Faktura, která značku
           * z dřívějška má, ji ukáže i tak - ať se dá alespoň zrušit.
           */
          nabidnoutCast: invoice.company?.fakturujeNaCasti === true || jeCastFaktury(invoice.interniCast),
          companyId: invoice.companyId,
          bankAccountId: invoice.bankAccountId,
          currency: invoice.currency,
          exchangeRate: invoice.exchangeRate,
          exchangeRateDate: invoice.exchangeRateDate ? invoice.exchangeRateDate.toISOString() : null,
          issueDate: invoice.issueDate.toISOString().slice(0, 10),
          taxDate: invoice.taxDate ? invoice.taxDate.toISOString().slice(0, 10) : '',
          dueDate: invoice.dueDate ? invoice.dueDate.toISOString().slice(0, 10) : '',
          subject: invoice.subject ?? '',
          note: invoice.note ?? '',
          sentAt: invoice.sentAt ? invoice.sentAt.toISOString() : null,
          odeslani: invoice.odeslani.map((o) => ({
            id: o.id,
            prijemci: o.prijemci,
            odeslalJmeno: o.odeslalJmeno,
            sRodnymListem: o.sRodnymListem,
            kdy: o.createdAt.toISOString(),
          })),
          paidAt: invoice.paidAt ? invoice.paidAt.toISOString() : null,
          offerNumber: invoice.offer?.number ?? null,
          caflouProjectId: invoice.caflouProjectId ?? '',
          projectName: invoice.projectName,
          rezimDph: invoice.rezimDph,
          jazyk: invoice.jazyk,
          slevaProcent: invoice.slevaProcent,
          slevaMinor: invoice.slevaMinor,
          slevaPopis: invoice.slevaPopis,
          items: invoice.items.map((i) => ({
            description: i.description,
            quantity: i.quantity,
            unit: i.unit ?? '',
            unitPriceMinor: i.unitPriceMinor,
            vatRate: i.vatRate,
          })),
        }}
        issuer={{
          name: invoice.issuer.name,
          ic: invoice.issuer.ic,
          dic: invoice.issuer.dic,
          vatPayer: invoice.issuer.vatPayer,
          addressStreet: invoice.issuer.addressStreet,
          addressCity: invoice.issuer.addressCity,
          addressZip: invoice.issuer.addressZip,
        }}
        company={{
          name: invoice.company.name,
          ic: invoice.company.ic,
          dic: invoice.company.dic,
          contactEmail: invoice.company.contactEmail,
          addressStreet: invoice.company.addressStreet,
          addressCity: invoice.company.addressCity,
          addressZip: invoice.company.addressZip,
        }}
        companies={companies}
        bankAccounts={invoice.issuer.bankAccounts.map((a) => ({
          id: a.id,
          label: a.label,
          accountNumber: a.accountNumber,
          iban: a.iban,
          currency: a.currency,
        }))}
        projects={projects.map((p) => ({ id: p.id, label: p.label, finished: p.finished }))}
      />
    </div>
  );
}
