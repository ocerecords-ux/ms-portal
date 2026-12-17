import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { isInternalRole } from '@/lib/roles';
import { rezimVanocPortalu } from '@/lib/vanoceServer';
import { jeVanocniObdobi, rezimZHodnoty } from '@/lib/vanoce';
import { MyAccountForm } from './MyAccountForm';
import { FakturaceKarta } from './FakturaceKarta';
import { UpozorneniKarta } from './UpozorneniKarta';
import { RanniPrehledKarta } from './RanniPrehledKarta';
import { PripominkyKarta } from './PripominkyKarta';
import { PodpisKarta } from './PodpisKarta';
import { UdajeHerceKarta } from './UdajeHerceKarta';
import { VanoceKarta } from './VanoceKarta';
import { mojePripominky, vsechnyPripominky } from '@/lib/pripominkyServer';
import Link from 'next/link';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit, prelozitS } from '@/lib/jazyk';

// "Můj účet" - kazdy prihlaseny uzivatel si tu upravi svoje udaje (zadani
// 5. 9. 2026). Role, kod uctu a firma jsou tu jen k precteni; menit je smi
// vyhradne administrace.
//
// Ukoly tymu Mediaspace uz tu nejsou - presunuly se do vysouvaciho panelu na
// prave hrane obrazovky, ktery je na kazde strance portalu (zadani 8. 9. 2026,
// viz components/TaskDock.tsx).
export const dynamic = 'force-dynamic';

export default async function MyAccountPage() {
  const session = await getServerSession(authOptions);
  const jazyk = nactiJazyk();
  if (!session?.user?.id) redirect('/login');

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: { company: { select: { name: true, contactEmail: true, fakturyKlientovi: true } } },
  });
  if (!user) redirect('/login');

  const internal = isInternalRole(user.role);

  // Zpetna vazba k portalu (zadani 15. 9. 2026): vsechny pripominky vidi jen
  // Zuzo-labuzo ve svem profilu, kazdy jiny tu ma jen svoje.
  const jsemSpravce = user.role === 'ADMIN';

  /**
   * ZKRATKA NA WIKIPEDII (zadání 22. 9. 2026: „dej mi tu zkratku na wikipedii
   * někde, když kliknu na upravit svůj profil ... a uvidím to jen já").
   * Ukazuje se jen tomu, kdo si v modulu koncept opravdu založil - ostatním
   * v účtu nepřibude nic.
   */
  /** Tabule, které si smí otevřít pod svým účtem (23. 9. 2026). */
  const tabuli = await prisma.user
    .findUnique({ where: { id: user.id }, select: { tabulePristup: { select: { id: true } } } })
    .then((u) => ((u?.tabulePristup ?? []) as { id: string }[]).length)
    .catch(() => 0);

  /** Režim vánoční výzdoby pro celý portál (27. 11. 2026). */
  const vanoceRezim = await rezimVanocPortalu();

  const maWiki = Boolean(
    await prisma.wikiClanek.findUnique({ where: { userId: user.id }, select: { id: true } }).catch(() => null),
  );
  const pripominky = jsemSpravce
    ? await vsechnyPripominky()
    : { otevrene: await mojePripominky(user.id), hotove: [] };

  return (
    <section className="flex flex-col gap-6 max-w-2xl">
      <div>
        <h1 className="hidden sm:block font-display text-3xl sm:text-4xl text-ink m-0">{prelozit(jazyk, 'mujUcet.nadpis')}</h1>
      </div>

      <div className="bg-surface rounded-card border border-line shadow-sm p-5">
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-4 m-0">
          <div>
            <dt className="text-xs font-heading text-muted uppercase tracking-wide">{prelozit(jazyk, 'mujUcet.kodUctu')}</dt>
            <dd className="text-sm font-heading text-ink m-0 mt-1 tabular-nums">{user.code || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-heading text-muted uppercase tracking-wide">
              {prelozit(jazyk, 'mujUcet.typPristupu')}
            </dt>
            {/* Název role je ve slovníku pod klíčem role.* - viz lib/jazyk.ts. */}
            <dd className="text-sm font-heading text-ink m-0 mt-1">{prelozit(jazyk, `role.${user.role}`)}</dd>
          </div>
          {/* Firma se ukazuje jen u klientu - interni ucty Mediaspace ani herci
              pod zadnou firmu nepatri (zadani 5. 9. 2026), takze by tu bylo
              natvrdo jen prazdne pole. */}
          {user.company && (
            <div>
              <dt className="text-xs font-heading text-muted uppercase tracking-wide">{prelozit(jazyk, 'mujUcet.firma')}</dt>
              <dd className="text-sm font-heading text-ink m-0 mt-1">{user.company.name}</dd>
            </div>
          )}
        </dl>
      </div>

      <MyAccountForm
        internal={internal}
        initial={{
          name: user.name ?? '',
          email: user.email,
          phone: user.phone ?? '',
          birthDate: user.birthDate ? user.birthDate.toISOString().slice(0, 10) : '',
        }}
        // Adresa, ne samotná fotka: u fotek v úložišti R2 se přímý odkaz
        // bez podpisu nenačte a vypadalo to, že se fotka neuložila
        // (20. 9. 2026).
        photoUrl={user.photoUrl ? `/api/uzivatele/${user.id}/fotka` : null}
      />

      {/* MOJE ÚDAJE U HERCE (zadání 17. 12. 2026: „nastav, aby herci viděli
          své kompletní údaje… abychom mohli kdyžtak měnit, když se jim to
          změní"). Vyplnil je jednou v průvodci po prvním přihlášení a pak
          se k nim nedostal; stěhování nebo nové číslo účtu se muselo hlásit
          mailem. */}
      {user.role === 'HEREC' && (
        <UdajeHerceKarta
          initial={{
            studioLocations: user.studioLocations ?? [],
            addressStreet: user.addressStreet ?? '',
            addressCity: user.addressCity ?? '',
            addressZip: user.addressZip ?? '',
            addressCountry: user.addressCountry ?? '',
            ic: user.ic ?? '',
            dic: user.dic ?? '',
            vatPayer: user.vatPayer ?? false,
            bankAccount: user.bankAccount ?? '',
          }}
        />
      )}

      {/* Fakturaci si spravuje klient sam (zadani 13. 9. 2026) - u internich
          uctu ani hercu nema co delat, ti pod zadnou firmou nejsou. */}
      {!internal && user.company && (
        <FakturaceKarta
          firma={user.company.name}
          initial={{
            contactEmail: user.company.contactEmail ?? '',
            fakturyKlientovi: user.company.fakturyKlientovi,
          }}
        />
      )}

      {/* Co ma klientovi chodit (zadani 16. 9. 2026: „klienti by meli mit
          moznost si to pak zapnout v portalu individualne"). Jen klient - my
          i herci mame upozorneni jinde a jinak. */}
      {user.role === 'CLIENT' && (
        <UpozorneniKarta
          komu="KLIENT"
          initial={{
            dotoceno: user.dostavaDotocenoKlient,
            zmenaTerminu: user.dostavaZmenuTerminuKlient,
          }}
        />
      )}

      {/* Co má chodit NÁM (připomínka Heleny 5. 10. 2026: „potřebuju dostávat
          mailem notifikace o vyplnění termínů" - poslala ji odsud, kde si to
          chtěla zapnout a nenašla to). Dřív to zapínala jen administrace na
          kartě uživatele; teď si to každý přepne u sebe. */}
      {/* ZVUKAŘI TUHLE KARTU NEMAJÍ (17. 12. 2026: „tohle zvukaři vůbec nemají
          mít"). Jsou to upozornění o plánování s herci - výběr termínů,
          potvrzení hercovi, dotočeno. To řeší produkce a Žůžo-labůžo; zvukaři
          by přepínali něco, co jim stejně nechodí. */}
      {internal && user.role !== 'ZVUKAR' && (
        <UpozorneniKarta
          komu="TYM"
          initial={{
            tymVyberTerminu: user.dostavaVyberTerminu,
            tymPotvrzeniTerminu: user.dostavaPotvrzeniTerminu,
            tymDotoceno: user.dostavaDotoceno,
          }}
        />
      )}

      {/* Ranní přehled od Bruna (23. 9. 2026) - jen pro tým; klient ani herec
          v kalendáři nic svého nemá. */}
      {internal && <RanniPrehledKarta initial={user.ranniPrehled} />}

      {/* Vánoční výzdoba (27. 11. 2026) - svítí všem, vypnout si ji smí
          každý sám; správce ji může zhasnout celému portálu. */}
      <VanoceKarta
        uMe={rezimZHodnoty((user as { vanoceRezim?: string | null }).vanoceRezim)}
        rezim={vanoceRezim}
        jsemSpravce={jsemSpravce}
        bezi={jeVanocniObdobi()}
      />

      {/* Tabule ve studiu - jen komu ji admin povolil (23. 9. 2026). */}
      {tabuli > 0 && (
        <Link
          href="/tabule/moje"
          className="bg-surface rounded-card border border-line shadow-sm p-5 no-underline hover:border-brand-purple transition-colors flex items-center justify-between gap-4"
        >
          <span className="min-w-0">
            <span className="block font-heading font-semibold text-base text-ink">
              {prelozit(jazyk, 'mujUcet.tabule')}
            </span>
            <span className="block text-sm font-body text-muted mt-1">
              {tabuli === 1
                ? prelozit(jazyk, 'mujUcet.tabuleJedna')
                : prelozitS(jazyk, 'mujUcet.tabuleVic', { pocet: tabuli })}
            </span>
          </span>
          <span className="text-brand-purple font-heading text-sm whitespace-nowrap">
            {prelozit(jazyk, 'mujUcet.otevrit')}
          </span>
        </Link>
      )}

      {/* Zkratka do modulu Wikipedie - jen pro toho, kdo tam koncept ma
          (zadani 22. 9. 2026). */}
      {maWiki && (
        <Link
          href="/admin/wikipedie"
          className="bg-surface rounded-card border border-line shadow-sm p-5 no-underline hover:border-brand-purple transition-colors flex items-center justify-between gap-4"
        >
          <span className="min-w-0">
            <span className="block font-heading font-semibold text-base text-ink">
              {prelozit(jazyk, 'mujUcet.wikipedie')}
            </span>
            <span className="block text-sm font-body text-muted mt-1">
              {prelozit(jazyk, 'mujUcet.wikipediePopis')}
            </span>
          </span>
          <span className="text-brand-purple font-heading text-sm whitespace-nowrap">
            {prelozit(jazyk, 'mujUcet.otevrit')}
          </span>
        </Link>
      )}

      {/* PODPIS NA SMLOUVY - jen ten, kdo smlouvy za Mediaspace doopravdy
          podepisuje (zadání 15. 9. 2026, zúženo 17. 12. 2026: „tohle zvukaři
          vůbec nemají mít").
          Rozhoduje zaškrtávátko *Podepisuje smlouvy za Mediaspace* na kartě
          účtu, ne role - podepisovat může kdokoliv z týmu, komu se to zapne.
          Správce ji má vždycky, aby si ji nemohl omylem zavřít sám sobě. */}
      {internal && (user.smlouvyPodepisuje || user.role === 'ADMIN') && (
        <PodpisKarta
          ulozeny={user.podpisSmluv}
          jmeno={user.name || user.email}
          podepisujeSmlouvy={user.smlouvyPodepisuje}
        />
      )}

      <PripominkyKarta
        otevrene={pripominky.otevrene}
        hotove={pripominky.hotove}
        jsemSpravce={jsemSpravce}
      />
    </section>
  );
}
