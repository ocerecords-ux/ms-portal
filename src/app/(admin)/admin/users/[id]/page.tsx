import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { isInternalRole } from '@/lib/roles';
import { UserEditForm } from './UserEditForm';
import { ZalozkyKarty } from './ZalozkyKarty';
import { InviteButton } from '../InviteButton';
import { nactiJazyk } from '@/lib/jazykServer';
import { formatDatum, formatDatumCas, prelozit, prelozitS } from '@/lib/jazyk';

export default async function UserEditPage({ params }: { params: { id: string } }) {
  const jazyk = nactiJazyk();
  const session = await getServerSession(authOptions);
  const [user, companies, studia, ja, slozkyDisku, naseFirmy, upozorneni] = await Promise.all([
    prisma.user.findUnique({
      where: { id: params.id },
      // Firma-dodavatel zalozena z herce (zadani 16. 9. 2026) - podle ni se
      // na karte ukazuje bud tlacitko „Prenest do dodavatelu", nebo odkaz.
      include: {
        dodavatelCompany: { select: { id: true, name: true, code: true } },
        // Studia zvukare (zadani 20. 9. 2026) - zaskrtavatka na karte.
        zvukarStudia: { select: { id: true } },
        vedeStudia: { select: { id: true } },
        tabulePristup: { select: { id: true } },
        // Složky na Disku, které ten člověk vidí (zadání 30. 9. 2026).
        slozkyDisku: { select: { id: true } },
      },
    }),
    prisma.company.findMany({ where: { type: 'KLIENT' }, orderBy: { name: 'asc' } }),
    prisma.studio.findMany({
      where: { active: true },
      select: { id: true, shortName: true, name: true, color: true },
      orderBy: { sortOrder: 'asc' },
    }),
    /**
     * Přístupy do sekcí rozdává jen superadmin (zadání 28. 9. 2026: „super
     * admin jsem já a druhý bude Peter Drátva"). Ostatním se zaškrtávátka
     * vůbec nevykreslí - a i kdyby si je někdo dokreslil, API je od nikoho
     * jiného nepřijme.
     */
    session?.user?.id
      ? (prisma.user.findUnique({
          where: { id: session.user.id },
          select: { superadmin: true },
        }) as Promise<{ superadmin: boolean } | null>)
      : Promise.resolve(null),
    /**
     * Složky na Disku k rozdávání (zadání 30. 9. 2026). Vypnuté se nenabízejí:
     * zaškrtnout se dá jen složka, která se pak opravdu ukáže.
     */
    prisma.diskovaSlozka.findMany({
      where: { aktivni: true },
      select: { id: true, nazev: true, popis: true },
      orderBy: [{ poradi: 'asc' }, { nazev: 'asc' }],
    }),
    /** Naše firmy (12. 10. 2026) - z nich se zaškrtává, které účet vidí. */
    prisma.issuerCompany.findMany({
      where: { active: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true },
    }) as Promise<{ id: string; name: string }[]>,
    /**
     * CO MU PORTÁL POSLAL DO ZVONKU (19. 10. 2026: „potrebuju vedet, jestli
     * a kdy se Bare Siblive ukazaly notifikace o tom, ze muzeme fakturovat
     * projekt Kuchari smrti").
     *
     * Upozornění se do té doby dala přečíst jen z účtu toho člověka, takže na
     * otázku „dostal to a viděl to?" nebylo kde vzít odpověď. Tady je to
     * k nahlédnutí: kdy upozornění vzniklo a kdy si ho adresát v portálu
     * rozkliknul. Jen ke čtení - nic se odsud neposílá ani nemaže.
     */
    prisma.notification.findMany({
      where: { userId: params.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        readAt: true,
        emailedAt: true,
        emailChyba: true,
      },
    }) as Promise<
      {
        id: string;
        title: string;
        body: string | null;
        createdAt: Date;
        readAt: Date | null;
        emailedAt: Date | null;
        emailChyba: string | null;
      }[]
    >,
  ]);
  if (!user) notFound();

  /**
   * CIZÍ KARTU NEOTEVŘE (zadání 20. 10. 2026: „ostatní uživatele by ale
   * neměla mít právo měnit").
   *
   * Do administrace uživatelů se dostane i produkce se zaškrtnutými Herci.
   * Seznam jí ukazuje jen herce, ale adresa se dá napsat ručně - karta
   * kohokoliv jiného se jí proto tváří, že není. Totéž hlídá i API, takže
   * ani odeslaný formulář nic nezmění.
   */
  if (session?.user?.role !== 'ADMIN' && user.role !== 'HEREC') notFound();

  /**
   * HISTORIE SAZBY (zadání 17. 12. 2026: „chci vidět nějakou historii u toho
   * uživatele, od kdy jsme to změnili"). Od nejnovější; datumy se formátují
   * tady, formulář je jen vypíše.
   */
  const historieSazby = (
    await prisma.sazbaZvukare
      .findMany({ where: { userId: params.id }, orderBy: { platiOd: 'desc' }, take: 20 })
      .catch(() => [])
  ).map((h) => ({
    id: h.id,
    sazba: h.sazba,
    platiOd: formatDatum(jazyk, h.platiOd),
    zapsalJmeno: h.zapsalJmeno,
    zapsanoAt: formatDatum(jazyk, h.zapsanoAt),
    prepsanoVykazu: h.prepsanoVykazu,
  }));

  return (
    <section className="flex flex-col gap-6 max-w-2xl">
      <div>
        <Link href="/admin/users" className="text-muted text-sm font-heading">
          ← {prelozit(jazyk, 'uzivatel.zpetNaSeznam')}
        </Link>
        <div className="flex items-center gap-4 mt-2">
          {/* Fotku vedou jen interni ucty Mediaspace - u ostatnich se misto ni
              nic nezobrazuje (zadani 6. 9. 2026). */}
          {/* FOTKA SE BERE PŘES /api/uzivatele/<id>/fotka (20. 9. 2026:
              „prověř zobrazování profilových fotek"). Přímá adresa z
              `photoUrl` ukazuje u novějších účtů do úložiště R2, které bez
              podpisu nikomu nic nevydá - fotka byla nahraná, ale na kartě
              i v „Můj účet" zůstal prázdný kolečko, takže to vypadalo, že se
              nenahrála. Endpoint adresu podepíše (a u fotek uložených
              v databázi navíc ušetří desítky kB v HTML). */}
          {isInternalRole(user.role) &&
            (user.photoUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={`/api/uzivatele/${user.id}/fotka`}
                alt=""
                className="w-16 h-16 rounded-full object-cover border border-line shrink-0"
              />
            ) : (
              <span className="w-16 h-16 rounded-full bg-field border border-line flex items-center justify-center text-muted text-xl shrink-0">
                {(user.name || user.email).trim().charAt(0).toUpperCase()}
              </span>
            ))}
          <h1 className="font-display text-3xl text-ink m-0">
            {user.name || user.email} {user.code && <span className="text-muted text-lg font-heading">({user.code})</span>}
          </h1>
        </div>
      </div>

      {/* ZÁLOŽKY (zadání 17. 11. 2026: „tu historii upozornění u uživatelů
          bychom mohli dát zvlášť do záložky… už je to nepřehledné, jak je tam
          toho moc teď"). Karta se rolovala celou minutu, protože pod údaji
          visela ještě padesátiřádková historie upozornění.

          Přepíná se v prohlížeči, adresa se nemění - formulář je jeden a
          ukládá se najednou. Viz ZalozkyKarty.tsx. */}
      <ZalozkyKarty
        zalozky={[
          {
            klic: 'karta',
            nazev: prelozit(jazyk, 'uzivatel.zalozkaKarta'),
            obsah: (
              <div className="flex flex-col gap-6">
      {/* Pozvanka do portalu (zadani 5. 9. 2026) - uzivateli prijde e-mail s
          odkazem, kde si sam nastavi heslo. */}
      <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="font-heading font-semibold text-sm text-ink m-0">
            {prelozit(jazyk, 'uzivatel.pozvankaNadpis')}
          </p>
          <p className="text-muted text-xs font-body m-0 mt-1">
            {user.invitedAt
              ? prelozitS(jazyk, 'uzivatel.pozvankaNaposledy', { datum: formatDatum(jazyk, user.invitedAt) })
              : prelozit(jazyk, 'uzivatel.pozvankaNeodeslana')}
            {user.passwordSetAt && ` ${prelozit(jazyk, 'uzivatel.hesloNastaveno')}`}
          </p>
        </div>
        <InviteButton
          userId={user.id}
          invitedAtLabel={user.invitedAt ? formatDatum(jazyk, user.invitedAt) : null}
          variant="button"
        />
      </div>

      <UserEditForm
        historieSazby={historieSazby}
        // key = user.id: bez toho by pri prechodu z editace jednoho uzivatele
        // na druheho (Link, ne plny reload) klientsky formular mohl zustat s
        // puvodnimi hodnotami - stejna trida bugu jako na /admin/users (viz
        // key na NewUserForm tamtez, nahlaseno 5. 9. 2026).
        key={user.id}
        user={{
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone,
          role: user.role,
          companyId: user.companyId,
          active: user.active,
          birthDate: user.birthDate ? user.birthDate.toISOString().slice(0, 10) : null,
          // Do formuláře jde jen adresa, ne samotná data - viz výš.
          photoUrl: user.photoUrl ? `/api/uzivatele/${user.id}/fotka` : null,
          hourlyRate: user.hourlyRate,
          naDohodu: user.naDohodu ?? false,
          mzdyEmail: user.mzdyEmail,
          viditelneFirmy: user.viditelneFirmy ?? [],
          dalsiFirmy: user.dalsiFirmy ?? [],
          podilNaObratu: user.podilNaObratu,
          manazerProjektu: user.manazerProjektu,
          smlouvyPodepisuje: user.smlouvyPodepisuje,
          prijimaDotazyKlientu: user.prijimaDotazyKlientu,
          kopieNabidekTerminu: user.kopieNabidekTerminu ?? false,
          fakturaceProjektu: user.fakturaceProjektu ?? false,
          tracklistKlienta: user.tracklistKlienta ?? false,
          spravujeAkce: (user as { spravujeAkce?: boolean | null }).spravujeAkce ?? false,
          uciBruna: (user as { uciBruna?: boolean | null }).uciBruna ?? false,
          vidiBanku: user.vidiBanku,
          vidiPokladnu: user.vidiPokladnu,
          spravujeTechParametry: user.spravujeTechParametry,
          meniStavProjektu: (user as { meniStavProjektu?: boolean }).meniStavProjektu ?? false,
          sledujeZmenyProjektu: user.sledujeZmenyProjektu,
          jenNahled: user.jenNahled,
          dostavaDotoceno: user.dostavaDotoceno,
          dostavaVyberTerminu: user.dostavaVyberTerminu,
          dostavaPotvrzeniTerminu: user.dostavaPotvrzeniTerminu,
          vidiPozadavkyStudii: user.vidiPozadavkyStudii,
          schvaleniReklam: user.schvaleniReklam,
          planovaniTerminu: user.planovaniTerminu,
          statusZKalendare: user.statusZKalendare,
          strihaExterne: user.strihaExterne,
          nabidkyReklam: user.nabidkyReklam,
          dostavaDotocenoKlient: user.dostavaDotocenoKlient,
          dostavaZmenuTerminuKlient: user.dostavaZmenuTerminuKlient,
          dostavaObjednavky: user.dostavaObjednavky,
          takyZvukar: user.takyZvukar,
          vykazyJenAudioknihy: user.vykazyJenAudioknihy ?? false,
          dostavaVyplneneUdaje: user.dostavaVyplneneUdaje,
          vychoziManazerAudioknih: user.vychoziManazerAudioknih,
          // Starsi zapisy („MS Studio - Brno II") se ctou jako mesto (15. 9. 2026).
          studioLocations: user.studioLocations,
          // Ve kterych studiich zvukar toci (zadani 20. 9. 2026).
          zvukarStudia: user.zvukarStudia.map((s) => s.id),
          vedeStudia: (user.vedeStudia as { id: string }[]).map((s) => s.id),
          tabulePristup: (user.tabulePristup as { id: string }[]).map((s) => s.id),
          // Složky na Disku (30. 9. 2026).
          slozkyDisku: (user.slozkyDisku as { id: string }[]).map((s) => s.id),
          birthNumber: user.birthNumber,
          ic: user.ic,
          dic: user.dic,
          vatPayer: user.vatPayer,
          bankAccount: user.bankAccount,
          addressStreet: user.addressStreet,
          addressCity: user.addressCity,
          addressZip: user.addressZip,
          addressCountry: user.addressCountry,
          // Do kterých sekcí smí (28. 9. 2026).
          pristupy: (user.pristupy as string[]) ?? [],
          superadmin: user.superadmin,
          // Firma-dodavatel zalozena z tohohle herce (zadani 16. 9. 2026).
          dodavatel: user.dodavatelCompany
            ? {
                id: user.dodavatelCompany.id,
                name: user.dodavatelCompany.name,
                code: user.dodavatelCompany.code,
              }
            : null,
        }}
        companies={companies.map((c) => ({ id: c.id, name: c.name }))}
        studia={studia}
        slozkyDisku={slozkyDisku as { id: string; nazev: string; popis: string | null }[]}
        // Které naše firmy účet vidí v Dokladech (12. 10. 2026).
        naseFirmy={naseFirmy}
        jsemSuperadmin={Boolean(ja?.superadmin)}
      />
              </div>
            ),
          },
          {
            klic: 'upozorneni',
            nazev: prelozit(jazyk, 'uzivatel.zalozkaUpozorneni'),
            obsah: (
              /**
               * UPOZORNĚNÍ V PORTÁLU (19. 10. 2026). Jen ke čtení - od toho,
               * kdy se co komu ukázalo. „Přečteno" znamená, že adresát
               * v portálu rozbalil zvoneček; dokud to neudělá, visí
               * upozornění jako nepřečtené.
               */
      <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-3">
        <div>
          <p className="font-heading font-semibold text-sm text-ink m-0">
            {prelozit(jazyk, 'uzivatel.upozorneniNadpis')}
          </p>
          <p className="text-muted text-xs font-body m-0 mt-1">
            {prelozit(jazyk, 'uzivatel.upozorneniPopis')}
          </p>
        </div>

        {upozorneni.length === 0 ? (
          <p className="text-sm font-body text-muted m-0">{prelozit(jazyk, 'uzivatel.upozorneniZadna')}</p>
        ) : (
          <ul className="list-none p-0 m-0 flex flex-col divide-y divide-line">
            {upozorneni.map((u) => (
              <li key={u.id} className="py-2 flex flex-col gap-0.5">
                <span className="text-sm font-body text-ink">{u.title}</span>
                {u.body && <span className="text-xs font-body text-muted">{u.body}</span>}
                <span className="text-xs font-body text-muted">
                  {formatDatumCas(jazyk, u.createdAt)} ·{' '}
                  {u.readAt
                    ? prelozitS(jazyk, 'uzivatel.upozorneniPrecteno', {
                        datum: formatDatumCas(jazyk, u.readAt),
                      })
                    : prelozit(jazyk, 'uzivatel.upozorneniNeprecteno')}
                </span>
                {/**
                  * JESTLI K TOMU ODEŠEL MAIL (19. 10. 2026). Starší řádky to
                  * nevědí - tam se nepíše nic, protože „nevíme" a „nedošel"
                  * nejsou totéž.
                  */}
                {u.emailedAt && (
                  <span className="text-xs font-body text-muted">
                    {prelozitS(jazyk, 'uzivatel.upozorneniMailOdeslan', {
                      datum: formatDatumCas(jazyk, u.emailedAt),
                    })}
                  </span>
                )}
                {u.emailChyba && (
                  <span className="text-xs font-body text-danger">
                    {prelozitS(jazyk, 'uzivatel.upozorneniMailChyba', { duvod: u.emailChyba })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
            ),
          },
        ]}
      />
    </section>
  );
}
