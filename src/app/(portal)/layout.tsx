import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { prisma } from '@/lib/db';
import { pocetOtevrenychPripominek } from '@/lib/pripominkyServer';
import { pocetKonfliktu } from '@/lib/konfliktyServer';
import { pocetBonusuKeSchvaleni } from '@/lib/bonusyServer';
import { authOptions } from '@/lib/auth';
import { Topbar } from './components/Topbar';
import { RozdeleneOkno } from './components/RozdeleneOkno';
import { TaskDock } from './components/TaskDock';
import { QuickDock } from './components/QuickDock';
import { SiteDock } from './components/SiteDock';
import { PribehNaTelefonu } from './components/PribehNaTelefonu';
import { ChatDock } from './components/ChatDock';
import { PotrebujemeDock } from './components/PotrebujemeDock';
import { PrehledDne } from './components/PrehledDne';
import { PoutkoDoku } from './components/PoutkoDoku';
import { SloupecVedleDoku } from './components/SloupecVedleDoku';
import { DotazyDock } from './components/DotazyDock';
import { loadMenuEntries, pageOptionsFor, sTabuli, seStudiem, visibleFor } from '@/lib/menuServer';
import { loadMyTasks } from '@/lib/tasksServer';
import { countUnread } from '@/lib/notifications';
import { loadQuickActions } from '@/lib/quickActionsServer';
import { quickActionsFor } from '@/lib/quickActions';
import { nactiDokSiti } from '@/lib/pribehyServer';
import { isInternalRole } from '@/lib/roles';
import { odkazNaFotku } from '@/lib/fotky';
import { zkusDatabazi } from '@/lib/dbZnovu';
import { nactiJazyk } from '@/lib/jazykServer';
import { JazykProvider } from './components/JazykProvider';
import { NeulozenoProvider } from './components/NeulozeneZmeny';
import { PrepinacNahledu } from './components/PrepinacNahledu';
import { PrepinacFirem } from './components/PrepinacFirem';
import { nahledZHodnoty } from '@/lib/nahledRole';
import { maStudioSRezervacemi } from '@/lib/bookingServer';
import { maVanocniVyzdobu } from '@/lib/vanoceServer';
import { zkratkaNaAkci } from '@/lib/akceServer';
import { VanocniOzdoby } from './components/VanocniOzdoby';
import { NabidkaAplikace } from './components/NabidkaAplikace';
import { bezTitulu } from '@/lib/jmena';

// Jediné místo, které chrání celou klientskou sekci portálu. Session je
// zdroj pravdy o tom, kdo je přihlášen a pod jakou firmu (companyId) patří
// - jednotlivé stránky pak vždy filtrují data podle session.user.companyId,
// nikdy podle čehokoliv poslaného z prohlížeče.
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/login');
  // Účet obrazovky ve studiu do portálu nesmí - jen na svou tabuli (22. 9. 2026).
  if (session.user.role === 'TABULE') redirect('/tabule/moje');
  // Klient studia (muzikant, producent) má z celého portálu jen svůj
  // kalendář rezervací - zadání 25. 9. 2026.
  if (session.user.role === 'BOOKING') redirect('/studio');

  const role = session.user.role;
  const internal = isInternalRole(role);
  // Jazyk portalu (zadani 13. 9. 2026). Cte se z cookie, takze stranka prijde
  // ze serveru rovnou prelozena.
  const jazyk = nactiJazyk();

  // Lišta je editovatelná (viz Topbar) a patří KONKRÉTNÍMU uživateli - úprava
  // se nikomu jinému nepromítne (zadani 8. 9. 2026). Co v ní vůbec smí být se
  // nenastavuje, řídí se právy ke stránce (lib/menu.ts > PAGE_ACCESS).
  //
  // NOUZOVÝ REŽIM (zadání 12. 9. 2026: „nedokážem tam zobrazit v tyto případy
  // alespoň nějaký nouzový režim? Nebo aspoň zprávu, o co jde?").
  //
  // Když se nepovede načíst lištu, celý portál dřív spadl na bílou stránku s
  // „Application error". Přitom je to skoro vždycky přeplněný pooler Supabase,
  // který se za pár set milisekund uvolní. Dotaz se proto párkrát zopakuje a
  // když ani pak neprojde, stránka se vykreslí bez lišty a s pruhem, který
  // říká, co se děje - obsah samotné stránky může mít data z jiného zdroje a
  // fungovat dál.
  let entries: Awaited<ReturnType<typeof loadMenuEntries>> = [];
  let entriesMobil: Awaited<ReturnType<typeof loadMenuEntries>> = [];
  let tasks: Awaited<ReturnType<typeof loadMyTasks>> = [];
  let unread = 0;
  // Stub Prismy vrací celý User; zajímají nás jen tyhle tři věci.
  let ucet:
    | {
        maFotku: boolean;
        udajeDoplneny: boolean;
        tabulePristup?: { id: string }[];
        superadmin?: boolean;
        pristupy?: string[];
        navodAplikaceOdkliknut?: Date | null;
      }
    | null = null;
  let quickActions: Awaited<ReturnType<typeof loadQuickActions>> = [];
  let nouzovyRezim = false;
  try {
    [entries, tasks, unread, ucet, quickActions, entriesMobil] = await zkusDatabazi(() =>
      Promise.all([
        loadMenuEntries(session.user.id),
        loadMyTasks(session.user.id, role),
        countUnread(session.user.id),
        // Fotka do lišty (zadani 9. 9. 2026) - v session není, bere se z karty účtu.
        // Jen priznak, ne samotna fotka - ta se vydava zvlast a prohlizec si
        // ji drzi v mezipameti (12. 9. 2026, egress na Supabase).
        prisma.user.findUnique({
          where: { id: session.user.id },
          // `udajeDoplneny` je brana nize - herec, ktery prisel pozvankou,
          // ma napred vyplnit sve udaje (zadani 16. 9. 2026).
          // Tabule v liště (23. 9. 2026) - stačí vědět, jestli nějakou má.
          // Zaškrtávátka sekcí (28. 9. 2026) - podle nich se lišta skládá,
          // viz lib/pristupy.ts. Role je od téhle chvíle jen výchozí sada.
          select: {
            maFotku: true,
            udajeDoplneny: true,
            tabulePristup: { select: { id: true } },
            superadmin: true,
            pristupy: true,
            // Nabídka „dejte si portál na plochu" (16. 12. 2026) - ukazuje se,
            // dokud ji člověk neodklepne; viz components/NabidkaAplikace.tsx.
            navodAplikaceOdkliknut: true,
          },
        }) as Promise<{
          maFotku: boolean;
          udajeDoplneny: boolean;
          tabulePristup?: { id: string }[];
          superadmin?: boolean;
          pristupy?: string[];
          navodAplikaceOdkliknut?: Date | null;
        } | null>,
        // Rychle volby v levem panelu (zadani 9. 9. 2026).
        loadQuickActions(session.user.id, role),
        // Lista pro mobil (zadani 19. 9. 2026) - kdo si ji neupravil, ma
        // stejnou jako na pocitaci.
        loadMenuEntries(session.user.id, 'MOBIL'),
      ]),
    );
  } catch (err) {
    console.error('Layout portálu: databáze neodpovídá, jedu v nouzovém režimu.', err);
    nouzovyRezim = true;
  }

  /**
   * Tabule v liště (23. 9. 2026) - komu ji admin na kartě povolil. Admin ji
   * má vždycky: vybere si na /tabule/moje, kterou pobočku chce (oprava
   * 23. 9. 2026: „když kliknu na odkaz tabule na hlavní liště, tam mě to
   * přesměruje na projekty").
   */
  const maTabuli = role === 'ADMIN' || ((ucet?.tabulePristup ?? []) as { id: string }[]).length > 0;

  /**
   * ZÁLOŽKA SÍTĚ POD RYCHLÝMI VOLBAMI (zadání 6. 10. 2026). Natáhá se až
   * tady, mimo společný `Promise.all` - v nouzovém režimu (nefunkční databáze)
   * se záložka prostě neukáže a portál jede dál. Sama funkce taky nikdy
   * nevyhazuje, vrací null.
   */
  const dokSiti =
    internal && !nouzovyRezim ? await nactiDokSiti({ id: session.user.id, role }) : null;

  /**
   * KDO CO VIDÍ V LIŠTĚ (zadání 28. 9. 2026). Zaškrtávátka z karty uživatele -
   * viz lib/pristupy.ts. V nouzovém režimu (`ucet` chybí) se nepředává nic
   * a rozhoduje dál role: nefunkční databáze nemá nikomu brát přístup.
   */
  const kdoPristupy = ucet
    ? { role, superadmin: ucet.superadmin ?? false, pristupy: ucet.pristupy ?? [] }
    : undefined;

  /**
   * ODKAZ STUDIO V LIŠTĚ (zadání 25. 9. 2026: „měl by mít nastavený i odkaz
   * Studia na hlavním panelu"). Dostane ho ten, kdo spravuje studio se
   * zapnutými rezervacemi - tedy produkce, Žůžo-labůžo a vedoucí pobočky.
   */
  const maStudio = await maStudioSRezervacemi({ id: session.user.id, role });

  /**
   * NOVÝ HEREC NEJDŘÍV DOPLNÍ ÚDAJE (zadání 16. 9. 2026: „po tom, co si herec
   * nastaví heslo, ho to vyzve, ať doplní údaje").
   *
   * Brána stojí tady, ne až po nastavení hesla: herec se po pozvánce přihlásí
   * jako každý jiný a rovnou z přihlášení jde do portálu. Zastaví ho to
   * i v případě, že formulář poprvé zavřel.
   *
   * V nouzovém režimu (`ucet` chybí) se nezastavuje nikdo - nefunkční
   * databáze nesmí zavřít portál.
   */
  if (role === 'HEREC' && ucet && !ucet.udajeDoplneny) redirect('/doplnit-udaje');

  // Bonusy ke schvaleni do odznaku v liste (zadani 15. 9. 2026). Vlastni
  // dotaz mimo blok vys: kdyz nevyjde, lista se kvuli nemu nema rozbit.
  const bonusyKeSchvaleni = role === 'ADMIN' ? await pocetBonusuKeSchvaleni() : 0;
  // Pripominky k portalu ceka vyridit jen Zuzo-labuzo (zadani 15. 9. 2026).
  const pripominkyKVyrizeni = role === 'ADMIN' ? await pocetOtevrenychPripominek() : 0;

  /**
   * KONFLIKTY V KALENDÁŘI (zadání 23. 9. 2026: „měla by být notifikace
   * u ikony kalendáře na hlavním panelu", upřesnění „na tom panelu by to
   * mohlo být možná jen červené kolečko").
   *
   * V liště je jen tečka, ne číslo: lišta se dívá čtrnáct dní dopředu,
   * kalendář na zobrazený týden - dvě různá čísla vedle sebe mátla.
   */
  const konflikty = internal ? await pocetKonfliktu(session.user.id, role) : 0;
  /**
   * Otazník Nápovědy (zadání 19. 9. 2026: „herci a klienti by neměli vidět
   * naše interní nápovědy"). Tým ho má vždy; herec a klient jen tehdy, když
   * je zveřejněný návod zaškrtnutý přímo pro jejich roli.
   */
  /**
   * PŘEPÍNAČ FIRMY (zadání 15. 10. 2026: „máme jednoho klienta, který by
   * potřeboval přepínat mezi firmami Audiolibrix a Čti mi!").
   *
   * Načítá se jen tomu, kdo nějakou firmu navíc má - u všech ostatních se
   * nejde do databáze vůbec. Jména firem jsou kvůli liště, vybranou firmu
   * drží session (viz lib/auth.ts).
   */
  const firmyKPrepnuti =
    (session.user.dalsiFirmy?.length ?? 0) > 0
      ? await prisma.company
          .findMany({
            where: {
              id: {
                in: [session.user.domovskaFirma, ...(session.user.dalsiFirmy ?? [])].filter(
                  Boolean,
                ) as string[],
              },
            },
            select: { id: true, name: true },
            orderBy: { name: 'asc' },
          })
          .catch(() => [])
      : [];

  /** Vánoční výzdoba (27. 11. 2026) - datum, vypínač portálu a vypínač u mě. */
  const vanoce = await maVanocniVyzdobu(session.user.id);
  /** Zkratka na firemní akci v liště (27. 11. 2026) - mizí den po akci. */
  const zkratkaAkce = await zkratkaNaAkci(session.user.id);

  const maNapovedu = internal
    ? true
    : await prisma.navod
        .count({ where: { zverejneno: true, proRole: { has: role } } })
        .then((n) => n > 0)
        .catch(() => false);

  return (
    <JazykProvider jazyk={jazyk}>
    {/* POJISTKA PROTI ZTRÁTĚ ROZDĚLANÉ PRÁCE (15. 10. 2026) - viz
        components/NeulozeneZmeny.tsx. Formulář řekne „mám neuložené změny"
        a tenhle obal se při odchodu zeptá, jestli je má uložit. */}
    <NeulozenoProvider>
    <div className="min-h-screen bg-paper">
      {/* odznaky: kolik bonusu ceka na schvaleni u odkazu Vykazy (zadani
          15. 9. 2026). Tyka se jen Zuzo-labuzo - zvukar bonusy neschvaluje. */}
      <Topbar
        userLabel={bezTitulu(session.user.name) || session.user.email}
        userPhotoUrl={odkazNaFotku(session.user.id, ucet?.maFotku)}
        items={seStudiem(
          sTabuli(visibleFor(entries, role, kdoPristupy), maTabuli, vychoziLista(entries)),
          maStudio,
          vychoziLista(entries),
        )}
        itemsMobil={seStudiem(
          sTabuli(visibleFor(entriesMobil, role, kdoPristupy), maTabuli, vychoziLista(entriesMobil)),
          maStudio,
          vychoziLista(entriesMobil),
        )}
        pageOptions={pageOptionsFor(role, maTabuli, maStudio, kdoPristupy)}
        unreadNotifications={unread}
        odznaky={bonusyKeSchvaleni > 0 ? { '/vykazy': bonusyKeSchvaleni } : undefined}
        tecky={konflikty > 0 ? ['/kalendar'] : undefined}
        pripominky={pripominkyKVyrizeni}
        spravcePripominek={role === 'ADMIN'}
        interni={internal}
        napoveda={maNapovedu}
        vanoce={vanoce}
        akce={zkratkaAkce}
      />
      {/* VÁNOČNÍ VÝZDOBA (zadání 27. 11. 2026). Sníh a světýlka přes celou
          stránku; vypíná se v Mém účtu, v lednu zhasne sama. */}
      {vanoce && <VanocniOzdoby />}
      {/* Pruh náhledového účtu (zadání 18. 9. 2026). Vidí ho jen ten jeden
          účet - ostatním se nevykreslí vůbec. */}
      {session.user.jenNahled && (
        <PrepinacNahledu volba={nahledZHodnoty(session.user.nahledVolba)} />
      )}
      {/* Pruh s firmami (15. 10. 2026) - jen u účtu, který jich má víc. */}
      {firmyKPrepnuti.length > 1 && (
        <PrepinacFirem firmy={firmyKPrepnuti} aktivni={session.user.companyId} />
      )}
      {/* Panel Úkolů je připnutý na pravé hraně okna, takže obsahu vpravo
          uvolníme místo - jinak se přes něj tabulky "usekávaly"
          (zadani 8. 9. 2026). */}
      {nouzovyRezim && (
        <p className="m-0 px-4 sm:px-6 py-2.5 bg-warnTint border-b border-line text-sm font-body text-status-progress text-center">
          {jazyk === 'en'
            ? 'The database is busy right now, so the portal is running in reduced mode — the menu and tasks may be incomplete. Your data is safe; please refresh in a moment.'
            : 'Databáze má zrovna plno, takže portál jede v nouzovém režimu — nabídka a úkoly nemusí být úplné. Data jsou v pořádku, za chvíli dejte F5.'}
        </p>
      )}
      <div
        // Odsazeni na doky plati az od md - na telefonu zadne doky nejsou
        // (viz nize), takze by z nich zbyl jen prazdny pruh po stranach.
        className={`obsah-portalu w-full px-4 sm:px-6 pt-3 pb-8 sm:py-12 md:pl-16 ${internal ? 'md:pr-20' : ''}`}
      >
        {/* DEJTE SI PORTÁL NA PLOCHU (16. 12. 2026: „ať se tam po prvním
            přihlášení někde ukáže postup, jak uložit jako webovou aplikaci
            do mobilu"). Nad obsahem, ne jako okno přes obrazovku - kdo přijde
            pozvánkou, většinou někam míří a vyskakovací okno by jen zavazelo.
            Zmizí po odklepnutí, a sám i tomu, kdo portál pouští z plochy. */}
        {!ucet?.navodAplikaceOdkliknut && <NabidkaAplikace />}
        {internal ? <RozdeleneOkno>{children}</RozdeleneOkno> : children}
      </div>
      {/* Úkoly po ruce na každé stránce - vysouvací panel na pravé hraně
          (zadani 8. 9. 2026). Jen pro tým Mediaspace. */}
      {/* Rychle volby na leve hrane - zatazene jsou to jen zelene ikony
          na fialovem podkladu (zadani 9. 9. 2026). */}
      {/* RYCHLE VOLBY JSOU JEN PRO TYM (zadani 12. 9. 2026: „dal bych pryc cele
          ty rychle volby na leve strane stranky i s tim vysouvacim menu").
          Klient ma misto nich dok dotazu u prave hrany - jednu vec na jednom
          miste, ne dva vysouvaci panely na dvou stranach. */}
      {/* NA TELEFONU ŽÁDNÉ DOKY (zadání 14. 9. 2026: „v aplikaci MS portal bych
          dal pryč chat a úkoly, na to máme samostatnou aplikaci… a rychlé
          volby nalevo taky smaž").
          
          Chat a úkoly mají vlastní aplikaci MS Chat, takže je portál na
          telefonu nemá zdvojovat. Rychlé volby jsou navíc panel, který se
          vysouvá z levé hrany — na šířku telefonu zabíral pruh přes celou
          výšku a překrýval tabulku.

          Schované šířkou, ne smazané: na počítači zůstávají všechny. Obal
          `hidden md:block` je kvůli tomu, že panely samy jsou `position:
          fixed` — schovat se musí přes rodiče, jinak by dál visely nad
          stránkou. */}
      {/* Okno s přehledem dne (23. 9. 2026) - otevře se samo jednou za den
          tomu, kdo si ho zapnul v Můj účet. Na mobilu taky, proto je mimo
          obal doků. */}
      {internal && <PrehledDne />}
      {/* PŘÍBĚH NA INSTAGRAM Z TELEFONU (zadání 6. 10. 2026) - tlačítko
          v tmavém pruhu pod lištou, u pravé hrany. Je mimo obal doků
          schválně: doky jsou na telefonu schované a tohle je právě jejich
          mobilní náhrada. Ukáže se jen tomu, kdo příběhy posílat smí. */}
      {internal && dokSiti?.smiPoslat && (
        <PribehNaTelefonu pocet={dokSiti.cekajici.length} vicNez={dokSiti.vicNez} />
      )}
      <div data-doky className="hidden md:block">
        {internal && <QuickDock actions={quickActions} available={quickActionsFor(role)} />}
        {/* Sítě pod rychlými volbami (zadání 6. 10. 2026) - záložka se ukáže
            jen tomu, kdo na sítě vůbec má přístup; viz nactiDokSiti. */}
        {internal && dokSiti && <SiteDock dok={dokSiti} />}
        {internal && <TaskDock tasks={tasks} />}
        {/* Chat týmu - stejný vysouvací panel, jen u spodní hrany
            (zadani 8. 9. 2026). Taky jen pro tým Mediaspace. */}
        {internal && <ChatDock />}
        {/* Treti panel na prave hrane - co je potreba ve studiich
            (17. 11. 2026). Vykresli se jen tomu, kdo na seznam ma pravo. */}
        {internal && <PotrebujemeDock />}
        {/* Poutko na prave hrane, kterym se panel otevira. Vykresluje ho layout,
            ne nektery z panelu - oprava 11. 9. 2026, viz PoutkoDoku.tsx. */}
        {internal && <PoutkoDoku />}
        {/* Sloupec nalevo od poutka: karty připomínek a pod nimi tváře
            nepřečtených rozhovorů (zadání 12. 9. a 4. 12. 2026). */}
        {internal && <SloupecVedleDoku />}
      </div>
      {/* Klientsky dok dotazu k projektum (zadani 12. 9. 2026) - vypada jako
          nas dok, ale mluvi jen s /api/dotazy, kde se u kazdeho pozadavku
          overuje, ze projekt patri firme prihlaseneho klienta. */}
      {!internal && role === 'CLIENT' && <DotazyDock />}
    </div>
    </NeulozenoProvider>
    </JazykProvider>
  );
}

/** Lišta, kterou si uživatel nikdy neupravoval - položky mají výchozí id. */
function vychoziLista(entries: { id: string }[]): boolean {
  return entries.every((e) => e.id.startsWith('default-'));
}
