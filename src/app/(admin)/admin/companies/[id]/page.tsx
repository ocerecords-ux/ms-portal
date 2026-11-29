import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { CompanyForm } from './CompanyForm';
import { VYCHOZI_MILNIKY } from '@/lib/prubehProjektu';
import { PrubehPanel } from './PrubehPanel';
import { NotifikaceFirmyPanel } from './NotifikaceFirmyPanel';
import { PriraditKlientaPanel } from './PriraditKlientaPanel';
import { ZakazkyFirmyPanel, type ZakazkaRadek } from './ZakazkyFirmyPanel';
import { nazevRole } from '@/lib/roles';
import { nactiJazyk } from '@/lib/jazykServer';
import { formatDatum, prelozit } from '@/lib/jazyk';

// Uzivatele se od 5. 9. 2026 zakladaji a edituji centralne na /admin/users
// (parujou se s firmou vyberem, viz NewUserForm/UserEditForm) - tady je jen
// prehled uctu teto firmy s odkazem na editaci.
/**
 * Zalozky na karte firmy (zadani 10. 9. 2026: "ty notifikace u firmy udelej
 * jako samostatnou zalozku nahore").
 *
 * Zalozka se drzi v adrese (?zalozka=notifikace), ne ve stavu komponenty:
 * stranka tak zustava serverova, da se na konkretni zalozku poslat odkaz
 * a po ulozeni se clovek vrati tam, kde byl.
 */
type Zalozka = 'udaje' | 'notifikace' | 'prubeh' | 'ucty' | 'zakazky';

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { zalozka?: string };
}) {
  const jazyk = nactiJazyk();
  const company = await prisma.company.findUnique({
    where: { id: params.id },
    include: { users: { orderBy: { createdAt: 'asc' } } },
  });
  if (!company) notFound();

  /** Naše firmy - z nich se vybírá, pod kterou klient patří (12. 10. 2026). */
  const naseFirmy = (await prisma.issuerCompany
    .findMany({
      where: { active: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true },
    })
    .catch(() => [])) as unknown as { id: string; name: string }[];

  // Dodavatel nema projekty ani prihlasovaci ucty - zbyde mu jen jedna
  // zalozka a lista se u nej vubec neukazuje.
  const jeKlient = company.type === 'KLIENT';

  /** Body průběhu projektu u téhle firmy (29. 11. 2026). */
  const milniky = jeKlient
    ? ((await prisma.milnikFirmy
        .findMany({
          where: { companyId: company.id },
          orderBy: [{ poradi: 'asc' }],
          select: { nazev: true, popis: true, poradi: true, stavy: true },
        })
        .catch(() => [])) as { nazev: string; popis: string | null; poradi: number; stavy: string[] }[])
    : [];
  const zalozky: { klic: Zalozka; label: string }[] = jeKlient
    ? [
        { klic: 'udaje', label: prelozit(jazyk, 'firma.zalozkaUdaje') },
        { klic: 'notifikace', label: prelozit(jazyk, 'firma.zalozkaNotifikace') },
        // Průběh projektu - body vodorovné mapy u projektů téhle firmy (29. 11. 2026).
        { klic: 'prubeh', label: 'Průběh projektu' },
        { klic: 'ucty', label: prelozit(jazyk, 'firma.zalozkaUcty') },
        // Doplneni herce a dokladu k zakazkam firmy potichu (25. 9. 2026).
        { klic: 'zakazky', label: prelozit(jazyk, 'firma.zalozkaZakazky') },
      ]
    : [{ klic: 'udaje', label: prelozit(jazyk, 'firma.zalozkaUdaje') }];

  const zvolena: Zalozka = zalozky.some((z) => z.klic === searchParams?.zalozka)
    ? (searchParams?.zalozka as Zalozka)
    : 'udaje';

  /**
   * ZAKÁZKY FIRMY (zadání 25. 9. 2026) - herec, nabídka a faktura k doplnění
   * potichu. Načítá se jen pro tu jednu záložku, ať karta firmy nezdržuje.
   *
   * Starší projekty mívají u sebe jen NÁZEV firmy (přenos z Caflou), proto se
   * berou i podle názvu - stejné pravidlo jako u hromadného přiřazení klienta.
   */
  const patriFirme = {
    OR: [
      { companyId: company.id },
      { companyId: null, companyName: { equals: company.name, mode: 'insensitive' as const } },
    ],
  };
  const [projektyFirmy, herci, nabidkyFirmy, fakturyFirmy, typyProjektu] =
    jeKlient && zvolena === 'zakazky'
      ? await Promise.all([
          prisma.projectMeta.findMany({
            where: patriFirme,
            orderBy: { name: 'asc' },
            select: {
              caflouProjectId: true,
              name: true,
              actorUserId: true,
              projectType: true,
              actor: { select: { name: true, email: true } },
            },
          }),
          prisma.user.findMany({
            where: { role: 'HEREC' },
            orderBy: { name: 'asc' },
            select: { id: true, name: true, email: true },
          }),
          prisma.offer.findMany({
            where: { companyId: company.id },
            orderBy: { issueDate: 'desc' },
            select: { id: true, number: true, subject: true, caflouProjectId: true },
          }),
          prisma.invoice.findMany({
            where: { companyId: company.id },
            orderBy: { issueDate: 'desc' },
            select: { id: true, number: true, subject: true, caflouProjectId: true },
          }),
          // Typ projektu = položka ceníku (viz lib/projectTypes.ts).
          prisma.priceListItem.findMany({
            where: { active: true },
            orderBy: { name: 'asc' },
            select: { name: true },
          }),
        ])
      : [[], [], [], [], []];

  const popisDokladu = (d: { number: string; subject: string | null }) =>
    [d.number, d.subject].filter(Boolean).join(' · ');

  const zakazky: ZakazkaRadek[] = projektyFirmy.map((p) => {
    const nabidka = nabidkyFirmy.find((n) => n.caflouProjectId === p.caflouProjectId) ?? null;
    const faktura = fakturyFirmy.find((f) => f.caflouProjectId === p.caflouProjectId) ?? null;
    return {
      caflouProjectId: p.caflouProjectId,
      nazev: p.name ?? p.caflouProjectId,
      herecId: p.actorUserId ?? null,
      herecJmeno: p.actor ? p.actor.name || p.actor.email : null,
      typ: p.projectType ?? null,
      nabidka: nabidka ? { id: nabidka.id, popis: popisDokladu(nabidka) } : null,
      faktura: faktura ? { id: faktura.id, popis: popisDokladu(faktura) } : null,
    };
  });

  return (
    <section className="flex flex-col gap-8">
      <div>
        <Link href={`/admin?tab=${company.type === 'DODAVATEL' ? 'dodavatele' : 'klienti'}`} className="text-muted text-sm font-heading">
          {prelozit(jazyk, 'firma.zpetNaSeznam')}
        </Link>
        <h1 className="font-display text-3xl text-ink m-0 mt-2">
          {company.name} {company.code && <span className="text-muted text-lg font-heading">({company.code})</span>}
        </h1>
      </div>

      {zalozky.length > 1 && (
        <div className="flex items-center gap-1 border-b border-line -mb-4">
          {zalozky.map((z) => (
            <Link
              key={z.klic}
              href={`/admin/companies/${company.id}?zalozka=${z.klic}`}
              scroll={false}
              className={`px-4 py-2.5 text-sm font-heading font-semibold no-underline border-b-2 -mb-px transition-colors ${
                zvolena === z.klic
                  ? 'border-brand-purple text-brand-purple'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {z.label}
            </Link>
          ))}
        </div>
      )}

      {zvolena === 'udaje' && (
      <div>
        {/* key = company.id - stejny duvod jako key na UserEditForm
            (/admin/users/[id]/page.tsx): bez nej by pri prechodu mezi firmami
            klientsky formular mohl zustat s puvodnimi hodnotami. */}
        <CompanyForm
          key={company.id}
          company={company}
          // Z koho se vybírá režisér klienta (12. 10. 2026) - účty téhle firmy.
          ucty={company.users.map((u) => ({ id: u.id, name: u.name, email: u.email }))}
          // Pod kterou naši firmu klient patří (12. 10. 2026).
          naseFirmy={naseFirmy}
        />
      </div>
      )}

      {/* Notifikace klientovi podle stavu projektu (zadani 10. 9. 2026).
          U dodavatele nedava smysl - zadne projekty pod sebou nema. */}
      {jeKlient && zvolena === 'notifikace' && <NotifikaceFirmyPanel companyId={company.id} />}

      {/* PRŮBĚH PROJEKTU (zadání 29. 11. 2026: „u každého klienta si nastavit
          různý typ průběhu projektu"). Body, ze kterých se v detailu projektu
          kreslí vodorovná mapa. */}
      {jeKlient && zvolena === 'prubeh' && (
        <PrubehPanel
          companyId={company.id}
          maVlastni={milniky.length > 0}
          pocatecni={
            milniky.length > 0
              ? milniky.map((m) => ({
                  nazev: m.nazev,
                  popis: m.popis,
                  poradi: m.poradi,
                  stavy: m.stavy,
                }))
              : VYCHOZI_MILNIKY.map((m) => ({ ...m }))
          }
        />
      )}

      {/* Herec, nabidka a faktura k zakazkam firmy - potichu (25. 9. 2026). */}
      {jeKlient && zvolena === 'zakazky' && (
        <ZakazkyFirmyPanel
          companyId={company.id}
          zakazky={zakazky}
          herci={herci.map((h) => ({ id: h.id, label: h.name ? `${h.name} (${h.email})` : h.email }))}
          typy={typyProjektu.map((t) => t.name)}
          volneNabidky={nabidkyFirmy
            .filter((n) => !n.caflouProjectId)
            .map((n) => ({ id: n.id, popis: popisDokladu(n) }))}
          volneFaktury={fakturyFirmy
            .filter((f) => !f.caflouProjectId)
            .map((f) => ({ id: f.id, popis: popisDokladu(f) }))}
        />
      )}

      {/* Dodavatel nema pod sebou zadne uzivatelske ucty - to maji jen
          klientske firmy (viz COMPANY_ROLES v lib/roles.ts). */}
      {jeKlient && zvolena === 'ucty' && (
        <div className="flex flex-col gap-6">
          {/* Kontakt ke vsem zakazkam firmy (24. 9. 2026) - potichu, bez
              notifikaci a bez zapisu do historie projektu. */}
          <PriraditKlientaPanel
            companyId={company.id}
            ucty={company.users
              .filter((u) => u.role === 'CLIENT')
              .map((u) => ({ id: u.id, label: u.name ? `${u.name} (${u.email})` : u.email }))}
          />

          <div>
          <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
            <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">{prelozit(jazyk, 'firma.zalozkaUcty')}</h2>
            <Link href={`/admin/users?companyId=${company.id}`} className="text-brand-purple text-sm font-heading font-semibold">
              {prelozit(jazyk, 'firma.spravovatUzivatele')}
            </Link>
          </div>
          <div className="bg-surface rounded-card border border-line overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse">
                <thead>
                  <tr className="bg-field text-ink font-heading text-xs">
                    <th className="text-left px-4 py-3">{prelozit(jazyk, 'firma.sloupecJmeno')}</th>
                    <th className="text-left px-4 py-3">{prelozit(jazyk, 'firma.sloupecEmail')}</th>
                    <th className="text-left px-4 py-3">{prelozit(jazyk, 'firma.sloupecTelefon')}</th>
                    <th className="text-left px-4 py-3">{prelozit(jazyk, 'firma.sloupecPristup')}</th>
                    <th className="text-left px-4 py-3">{prelozit(jazyk, 'firma.sloupecZalozen')}</th>
                  </tr>
                </thead>
                <tbody>
                  {company.users.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-muted text-sm font-body">
                        {prelozit(jazyk, 'firma.bezUctu')}
                      </td>
                    </tr>
                  )}
                  {company.users.map((u) => (
                    <tr key={u.id} className="border-t border-line">
                      <td className="px-4 py-3 text-sm font-heading font-semibold">
                        <Link href={`/admin/users/${u.id}`} className="text-ink hover:text-brand-purple no-underline">
                          {u.name || u.email}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-sm font-heading">{u.email}</td>
                      <td className="px-4 py-3 text-sm font-heading tabular-nums">{u.phone || '—'}</td>
                      <td className="px-4 py-3 text-sm font-heading">{nazevRole(u.role, jazyk)}</td>
                      <td className="px-4 py-3 text-sm font-heading text-muted tabular-nums">
                        {formatDatum(jazyk, u.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          </div>
        </div>
      )}
    </section>
  );
}
