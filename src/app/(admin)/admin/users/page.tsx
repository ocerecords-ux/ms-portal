import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { NewUserForm } from './NewUserForm';
import { UsersTable, type UsersColumn, type UserRow } from './UsersTable';
import { USER_TABS } from '@/lib/roles';
import { AdminSearch } from '../AdminSearch';
import { NovaPozvankaHerce } from '@/components/NovaPozvankaHerce';
import { nactiJazyk } from '@/lib/jazykServer';
import { odkazNaFotku } from '@/lib/fotky';
import { formatDatum, prelozit, prelozitKolem } from '@/lib/jazyk';
import { chybejiciUdaje, POPIS_UDAJE } from '@/lib/chybejiciUdaje';
import { bezTitulu } from '@/lib/jmena';

// Nazev zalozky se bere podle KODU zalozky, ne podle ceskeho popisku z
// lib/roles.ts - ten zustava cesky pro zbytek aplikace.
const ZALOZKY_KLICE: Record<string, string> = {
  mediaspace: 'uzivatel.zalozkaMediaspace',
  klienti: 'uzivatel.zalozkaKlienti',
  herci: 'uzivatel.zalozkaHerci',
  tabule: 'uzivatel.zalozkaTabule',
  studio: 'uzivatel.zalozkaStudio',
};

// Bez companyId (default pohled) se uzivatele tridi do 3 zalozek podle
// zadani 5. 9. 2026 (upresneni) - Mediaspace / Klienti / Herci. Dodavatele uz
// tu nejsou, presunuly se pod sekci Firmy. Filtr podle konkretni firmy
// (prichozi z detailu firmy) tyto zalozky obchazi a zustava puvodni plocha
// tabulka - ale ted uz jen pro klienty, protoze jen ti maji companyId.
export default async function UsersAdminPage({
  searchParams,
}: {
  searchParams: { companyId?: string; tab?: string; q?: string };
}) {
  const jazyk = nactiJazyk();
  const companyId = searchParams?.companyId;
  // Hledani napric jmenem, e-mailem, telefonem a kodem uctu (zadani 6. 9. 2026).
  const q = searchParams?.q?.trim() || '';
  const searchWhere = q
    ? {
        OR: [
          { name: { contains: q, mode: 'insensitive' as const } },
          { email: { contains: q, mode: 'insensitive' as const } },
          { phone: { contains: q, mode: 'insensitive' as const } },
          { code: { contains: q, mode: 'insensitive' as const } },
        ],
      }
    : {};
  /**
   * JEN HERCI PRO TOHO, KDO NENÍ ŽŮŽO-LABŮŽO (zadání 20. 10. 2026: „Helča by
   * měla vidět uživatele - herce. Ostatní uživatele by ale neměla mít právo
   * měnit").
   *
   * Do administrace uživatelů se dostane i produkce se zaškrtnutými Herci
   * (viz sekce HERCI v lib/pristupy.ts) - ale vidí jen záložku Herci a dotaz
   * do databáze se omezí na ně. Ostatní účty tedy neuvidí ani adresou
   * `?tab=mediaspace`; karta jiného než herce se jí navíc vůbec neotevře.
   */
  const session = await getServerSession(authOptions);
  const jenHerci = session?.user?.role !== 'ADMIN';
  const zalozky = jenHerci ? USER_TABS.filter((t) => t.key === 'herci') : USER_TABS;
  const activeTab = jenHerci
    ? (zalozky[0] ?? USER_TABS[2])
    : (USER_TABS.find((t) => t.key === searchParams?.tab) ?? USER_TABS[0]);

  const [users, companies, roleCounts] = await Promise.all([
    prisma.user.findMany({
      where:
        companyId && !jenHerci
          ? { companyId, ...searchWhere }
          : { role: { in: activeTab.roles }, ...searchWhere },
      // Studia zvukare (zadani 20. 9. 2026) - v zalozce Mediaspace se
      // ukazuji ve sloupci Lokace, stejne jako mesta u hercu.
      include: { company: true, zvukarStudia: { select: { shortName: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.company.findMany({ where: { type: 'KLIENT' }, orderBy: { name: 'asc' } }),
    prisma.user.groupBy({ by: ['role'], _count: { role: true } }),
  ]);

  const filteredCompany = companyId ? companies.find((c) => c.id === companyId) : null;
  const countFor = (roles: string[]) =>
    roleCounts.filter((r) => roles.includes(r.role)).reduce((sum, r) => sum + r._count.role, 0);

  // Jedna tabulka pro vsechny zalozky (zadani 9. 9. 2026) - lisi se uz jen
  // tim, ktere sloupce si zalozka vyzada. Jmeno je vzdycky prvni.
  const rows: UserRow[] = users.map((u) => ({
    id: u.id,
    code: u.code,
    // Bez titulu (4. 12. 2026) - v seznamu je jmeno jmenem, titul patri na doklad.
    name: bezTitulu(u.name),
    email: u.email,
    phone: u.phone,
    roleLabel: prelozit(jazyk, `role.${u.role}`),
    active: u.active,
    /**
     * FOTKA SE BERE PŘES /api/uzivatele/<id>/fotka (oprava 28. 9. 2026:
     * „Tomáš Moravec a Tomáš Ilavský mají stejné fotky").
     *
     * Do teď se do tabulky posílala adresa z `photoUrl`, jenže ta u novějších
     * účtů míří na ROZHRANÍ R2, které bez podpisu nic nevydá - prohlížeč
     * dostal 401 a nakreslil svůj zástupný čtvereček. Ten vypadá u všech
     * stejně, takže to působilo jako jedna fotka u dvou lidí. Endpoint adresu
     * podepíše a u fotek uložených v databázi navíc ušetří stovky kB v HTML.
     */
    photoUrl: odkazNaFotku(u.id, u.photoUrl),
    superadmin: Boolean((u as { superadmin?: boolean }).superadmin),
    birthDate: u.birthDate ? formatDatum(jazyk, u.birthDate) : null,
    birthDateMs: u.birthDate ? u.birthDate.getTime() : null,
    // U zvukare jsou to jeho studia, u herce mesta, ve kterych toci.
    ...(() => {
      const lokace = u.role === 'ZVUKAR' ? u.zvukarStudia.map((x) => x.shortName) : u.studioLocations;
      return { studioLocations: lokace.length > 0 ? lokace.join(', ') : null, lokace };
    })(),
    companyName: u.company?.name ?? null,
    companyId: u.company?.id ?? null,
    /**
     * CO HERCI CHYBÍ (2. 12. 2026). Počítá se na serveru, ne v prohlížeči:
     * pravidlo („RČ nebo IČ stačí jedno") má být na jednom místě, viz
     * lib/chybejiciUdaje.ts. U jiných rolí se sloupec stejně neukazuje.
     */
    chybi:
      u.role === 'HEREC'
        ? chybejiciUdaje(u as { bankAccount?: string | null; phone?: string | null; birthNumber?: string | null; ic?: string | null }).map(
            (co) => POPIS_UDAJE[co],
          )
        : undefined,
  }));

  /** Kolik herců má něco nevyplněného - do věty nad tabulkou. */
  const hercuSChybou = rows.filter((r) => (r.chybi?.length ?? 0) > 0).length;

  const sloupce: UsersColumn[] = filteredCompany
    ? ['jmeno', 'kod', 'email', 'telefon', 'role', 'aktivni']
    : activeTab.key === 'mediaspace'
      ? ['jmeno', 'kod', 'email', 'telefon', 'role', 'lokace', 'narozeni', 'aktivni']
      : activeTab.key === 'herci'
        ? ['jmeno', 'kod', 'email', 'telefon', 'lokace', 'chybi', 'aktivni']
        : ['jmeno', 'kod', 'email', 'telefon', 'firma', 'aktivni'];

  const zalozitUzivatele = (
    <NewUserForm
      // key vynuti remount pri prepnuti zalozky/filtru - jinak si klientsky
      // komponent drzi svuj puvodni useState(role) z prvniho mountu (bug
      // nahlaseny 5. 9. 2026: na zalozce Herci se po prepnuti z jine
      // zalozky ukazovala stara role/pole).
      key={filteredCompany ? `company:${filteredCompany.id}` : `tab:${activeTab.key}`}
      companies={companies.map((c) => ({ id: c.id, name: c.name }))}
      defaultCompanyId={companyId}
      defaultRole={filteredCompany ? 'CLIENT' : activeTab.roles[0]}
    />
  );

  return (
    <section className="flex flex-col gap-8">
      {/* Zalozeni uctu patri nahoru (zadani 9. 9. 2026) - drive bylo az pod
          tabulkou, kde ho pri delsim seznamu nebylo videt. */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="hidden sm:block font-display text-3xl text-ink m-0">
            {prelozit(jazyk, 'uzivatel.nadpis')}
          </h1>
          {filteredCompany &&
            (() => {
              // Veta je jeden klic, tucny nazev firmy se z ni vykroji az tady.
              const [pred, po] = prelozitKolem(jazyk, 'uzivatel.filtrFirma', 'firma');
              return (
                <p className="text-sm font-heading mt-2">
                  {pred}
                  <strong>{filteredCompany.name}</strong>
                  {po}{' '}
                  <Link href="/admin/users" className="text-brand-purple">
                    {prelozit(jazyk, 'uzivatel.zrusitFiltr')}
                  </Link>
                </p>
              );
            })()}
        </div>
        <div className="flex items-start gap-3 flex-wrap max-w-3xl w-full sm:w-auto justify-end">
          {/* Novy herec se nezaklada rucne, ale pozvankou (zadani 16. 9. 2026:
              „v Uzivatelich, hercich bude nahore tlacitko Nova pozvanka") -
              jmeno a cislo uctu si vyplni sam, at se to neopisuje z telefonu. */}
          {!filteredCompany && activeTab.key === 'herci' && <NovaPozvankaHerce />}
          {/* Účet ručně zakládá jen Žůžo-labůžo (20. 10. 2026). Produkce zve
              herce pozvánkou vedle - jméno a číslo účtu si vyplní sám. */}
          {!jenHerci && zalozitUzivatele}
        </div>
      </div>

      {!filteredCompany && (
        <div className="flex items-end justify-between gap-4 flex-wrap border-b border-line">
          <div className="flex items-center gap-1">
          {zalozky.map((tab) => {
            const active = tab.key === activeTab.key;
            return (
              <Link
                key={tab.key}
                href={`/admin/users?tab=${tab.key}`}
                className={`px-4 py-2.5 text-sm font-heading font-semibold rounded-t-lg -mb-px border border-b-0 transition-colors ${
                  active
                    ? 'bg-surface border-line text-brand-purple'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {ZALOZKY_KLICE[tab.key] ? prelozit(jazyk, ZALOZKY_KLICE[tab.key]) : tab.label}{' '}
                <span className="tabular-nums">({countFor(tab.roles)})</span>
              </Link>
            );
          })}
          </div>
          <div className="mb-2">
            <AdminSearch placeholder={prelozit(jazyk, 'uzivatel.hledatPlaceholder')} />
          </div>
        </div>
      )}

      {/* Kolik je práce - ať je to vidět bez počítání řádků (2. 12. 2026).
          Doplňuje se to po dávkách, takže součet je tu užitečnější než
          samotné odznaky v řádcích. */}
      {activeTab.key === 'herci' && !filteredCompany && rows.length > 0 && (
        <p
          className={`text-sm font-body mb-2 ${hercuSChybou > 0 ? 'text-danger' : 'text-status-done'}`}
        >
          {hercuSChybou === 0
            ? 'Všichni herci mají vyplněné číslo účtu, telefon i RČ nebo IČ.'
            : `Nevyplněné údaje má ${hercuSChybou} z ${rows.length} herců. Klepnutím na „Chybí“ se seřadí odshora.`}
        </p>
      )}

      <UsersTable
        rows={rows}
        columns={sloupce}
        emptyText={prelozit(jazyk, q ? 'uzivatel.hledaniPrazdne' : 'uzivatel.zadnyUzivatel')}
      />
    </section>
  );
}
