import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { listProjectOptions } from '@/lib/projectOptions';
import { mapaHercuProjektu, mapaKlientuProjektu } from '@/lib/prijemceNabidky';
import { projektProDoklad } from '@/lib/projektProDoklad';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';
import { OfferEditor } from '../[id]/OfferEditor';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { dostupneFirmy, firmaProNovyDoklad, vybranaFirma } from '@/lib/naseFirmyServer';

/**
 * Nová nabídka BEZ mezikroku (zadání 10. 9. 2026: „dej pryč ten mezikrok při
 * vystavování dokladu, rovnou po kliknutí ukaž náhled").
 *
 * Nic se tu nezakládá - stránka jen otevře prázdný doklad s náhledem vedle.
 * Teprve Uložit pošle POST /api/admin/offers, který nabídku založí a přidělí
 * jí číslo z řady. Kdo si to rozmyslí, nenechá po sobě prázdnou nabídku ani
 * díru v číselné řadě.
 */
export const dynamic = 'force-dynamic';

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export default async function NovaNabidkaPage({
  searchParams,
}: {
  searchParams: { firma?: string; vydavatel?: string; predmet?: string; projekt?: string };
}) {
  const jazyk = nactiJazyk();
  // Nabídka založená z detailu projektu (zadání 18. 9. 2026) - projekt,
  // klient i předmět se předvyplní, ať se nevybírá to, co portál ví.
  const projekt = await projektProDoklad(searchParams?.projekt);
  /**
   * POD KTEROU NAŠI FIRMU SE VYSTAVUJE (12. 10. 2026). Rozhoduje KLIENT -
   * účetnictví se dělí podle něj, viz lib/naseFirmy.ts. Když klient ještě
   * vybraný není, vezme se firma z přepínače v liště Dokladů a pak výchozí.
   */
  const session = await getServerSession(authOptions);
  const naseFirmy = await dostupneFirmy(session?.user?.id);
  const vydavatelId = await firmaProNovyDoklad({
    vydavatel: searchParams?.vydavatel,
    companyId: searchParams?.firma || projekt?.companyId || null,
    caflouProjectId: searchParams?.projekt || null,
    zPrepinace: vybranaFirma(naseFirmy),
  });
  const vydavatel = vydavatelId
    ? await prisma.issuerCompany.findUnique({ where: { id: vydavatelId } })
    : null;
  if (!vydavatel) redirect('/admin/doklady/moje-firmy');

  const [issuers, companies, bankAccounts, projects, klientiProjektu, herciProjektu] = await Promise.all([
    prisma.issuerCompany.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.company.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, ic: true } }),
    prisma.bankAccount.findMany({
      where: { issuerCompanyId: vydavatel.id },
      orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }],
      select: { label: true, accountNumber: true, iban: true },
    }),
    listProjectOptions(),
    // Komu nabidka poleti - viz lib/prijemceNabidky.ts (zadani 17. 9. 2026).
    mapaKlientuProjektu(),
    mapaHercuProjektu(),
  ]);

  const firmaId = searchParams?.firma || projekt?.companyId || null;
  const odberatel = firmaId ? await prisma.company.findUnique({ where: { id: firmaId } }) : null;

  const dnes = new Date();
  const platnost = new Date(dnes);
  platnost.setDate(platnost.getDate() + 30);

  return (
    <OfferEditor
      offer={{
        id: 'nova',
        // Zatim bez cisla - to nabidka dostane z rady az pri ulozeni. V hlavicce
        // editoru je misto nej popisek, takze se preklada (cisla se nemeni).
        number: prelozit(jazyk, 'nabidka.nova'),
        status: 'DRAFT',
        issuerCompanyId: vydavatel.id,
        // Nikdo predvybrany, stejne jako u faktury (zadani 13. 9. 2026).
        companyId: odberatel?.id ?? '',
        currency: vydavatel.defaultCurrency,
        issueDate: iso(dnes),
        validUntil: iso(platnost),
        subject: searchParams?.predmet ?? projekt?.nazev ?? '',
        note: '',
        approvalToken: '',
        sentAt: null,
        approvedAt: null,
        approvedByName: null,
        rejectedAt: null,
        zmenenoPoSchvaleniAt: null,
        drivSchvalenoAt: null,
        drivSchvalilKdo: null,
        caflouProjectId: projekt?.caflouProjectId ?? '',
        projectName: projekt?.nazev ?? null,
        // Jazyk podle nasi firmy (19. 10. 2026) - viz IssuerCompany.defaultJazyk.
        jazyk: vydavatel.defaultJazyk,
        slevaProcent: 0,
        slevaMinor: 0,
        slevaPopis: null,
        // Nová nabídka licence netiskne, dokud se to nezaškrtne (4. 12. 2026).
        zobrazitLicence: false,
        // Adresy navíc se přidávají až u uložené nabídky (16. 12. 2026).
        dalsiPrijemci: [],
        // Nova nabidka zadnou fakturu jeste nema.
        faktury: [],
        items: [],
      }}
      issuer={{
        name: vydavatel.name,
        ic: vydavatel.ic,
        dic: vydavatel.dic,
        vatPayer: vydavatel.vatPayer,
        addressStreet: vydavatel.addressStreet,
        addressCity: vydavatel.addressCity,
        addressZip: vydavatel.addressZip,
      }}
      company={{
        name: odberatel?.name ?? '',
        ic: odberatel?.ic ?? null,
        dic: odberatel?.dic ?? null,
        vatPayer: odberatel?.vatPayer ?? false,
        contactEmail: odberatel?.contactEmail ?? null,
        // Adresy zvlášť na nabídky (12. 10. 2026) - ať je v editoru vidět, komu to půjde.
        nabidkyEmaily: odberatel?.nabidkyEmaily ?? [],
        addressStreet: odberatel?.addressStreet ?? null,
        addressCity: odberatel?.addressCity ?? null,
        addressZip: odberatel?.addressZip ?? null,
      }}
      issuers={issuers}
      companies={companies}
      bankAccounts={bankAccounts}
      projects={projects.map((p) => ({ id: p.id, label: p.label, finished: p.finished }))}
      klientiProjektu={klientiProjektu}
      herciProjektu={herciProjektu}
    />
  );
}
