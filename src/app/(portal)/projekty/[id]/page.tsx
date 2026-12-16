import { nazevTypuAudioknihy } from '@/lib/priceList';
import { firmaChceUvodZaver } from '@/lib/uvodZaver';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { smiNaKartyFirem } from '@/lib/pristupyServer';
import { smiMenitStavProjektu } from '@/lib/stavProjektuPravo';
import { hotovoProcent, mapaProjektu } from '@/lib/prubehProjektu';
import { maVlastniPrubeh, milnikyFirmy } from '@/lib/prubehServer';
import { kodStavu } from '@/lib/stavyProjektu';
import { MapaPrubehu } from './MapaPrubehu';
import {
  canEditProjectMeta,
  canManageCalendar,
  canViewProjectBudget,
  canViewProjectBusinessInfo,
  canViewProjectDocuments,
  isInternalRole,
  vidiProjektyVPriprave,
} from '@/lib/roles';
import { jeVPriprave } from '@/lib/stavyProjektu';
import { STAV_ODEVZDANO, dnuDoPreklopeni, kdyVstoupilDoStavu } from '@/lib/cekameNaOpravyServer';
import { listProjectTypeOptions, listRodnyListProjectTypes, mapaIkonTypu } from '@/lib/priceList';
import { druhNotifikaceFirmy } from '@/lib/notifikaceFirmy';
import { DEFAULT_BUDGET_SETTINGS, computeBudget } from '@/lib/budget';
import { durationMinutes, entryAmount, toHours } from '@/lib/timesheets';
import { CasProjektu } from './CasProjektu';
import { nactiCasProjektu, soucetHodin } from '@/lib/casProjektuServer';
import { ProjectBudget } from './ProjectBudget';
import { ProjectBudgetZakazka } from './ProjectBudgetZakazka';
import { StatusPill } from '../shared';
import { ProjectMetaForm } from './ProjectMetaForm';
import { NabidkaStav } from './NabidkaStav';
import { ProjectDocuments, invoiceStatus, offerStatus, type ProjectDocRow } from './ProjectDocuments';
import { ZnackaZWebu } from '@/components/ZnackaZWebu';
import { navrhNabidkyZObjednavky, objednavkaProjektu } from '@/lib/nabidkaZObjednavky';
import { stavyNabidekZDokladu } from '@/lib/nabidkaStavServer';
import { dokladyUProjektu } from '@/lib/dokladyUProjektuServer';
import { ZnackyDokladu } from '@/lib/dokladyUProjektu';
import { CONTRACT_STATUS_CLASSES, CONTRACT_STATUS_LABELS } from '@/lib/contracts';
import { computeTotals } from '@/lib/doklady';
import { nactiSerieFirmy } from '@/lib/serieServer';
import { TagySekce } from './TagySekce';
import { Tracklist } from './Tracklist';
import { VyzvaTracklistu } from './VyzvaTracklistu';
import { HudbaSekce } from './HudbaSekce';
import { nactiHudbu } from '@/lib/hudbaProjektuServer';
import { stavVyzvy } from '@/lib/vyzvaHudbaServer';
import { srovnejSerii } from '@/lib/hudbaSerieServer';
import { firmaDodavaHudbu, vyzvaPujdeSama } from '@/lib/hudbaOdKlienta';
import { jeTypBezHudby } from '@/lib/priceList';
import { dropboxNastaven } from '@/lib/dropbox';
import { nactiTracklist, generovaniZTextuPovoleno, castPatriDoNazvuStopy } from '@/lib/tracklistServer';
import { jeReklamaProjekt } from '@/lib/reklamniProjektServer';
import { nactiTagy, tagovaniPovoleno } from '@/lib/tagyServer';
import { NazevProjektu } from './NazevProjektu';
import { expenseTotalMinor } from '@/lib/expenses';
import { sessionsForPages } from '@/lib/calendar';
import { loadCalendarSettings, loadStudios } from '@/lib/calendarServer';
import { RecordingSection } from './RecordingSection';
import { HosteNataceni } from './HosteNataceni';
import { nactiNataceniProjektu } from '@/lib/hosteNataceniServer';
import { ProjectTabs, type ProjectTab } from './ProjectTabs';
import { PrezentaceSection } from './PrezentaceSection';
import { nactiPrezentaceProjektu } from '@/lib/prezentaceServer';
import { nactiKnihovnu } from '@/lib/ukazkyServer';
import { ProtokolNataceni } from './ProtokolNataceni';
import { VykazyProjektu, type BonusRadek, type VykazRadek } from './VykazyProjektu';
import { CerpaniPoDruzich } from './CerpaniPoDruzich';
import { RodnyListSection } from './RodnyListSection';
import { TechnickeParametryKarta } from './TechnickeParametryKarta';
import { parametryProjektu, smiSpravovatParametry } from '@/lib/technickeParametryServer';
import { VystupySection } from './VystupySection';
import { LicencniListSection } from './LicencniListSection';
import { PrilohaObjednavky } from '@/components/PrilohaObjednavky';
import { nactiLicencniListy, vychoziLicencniList } from '@/lib/licencniListServer';
import { HistorieProjektu } from './HistorieProjektu';
import { Preposlech } from './Preposlech';
import { OdkazProKlienta } from './OdkazProKlienta';
import { ZapracovaniPripominek } from './ZapracovaniPripominek';
import { nactiPreposlech, nactiPreposlechPrehled } from '@/lib/preposlechServer';
import { OdznakPreposlechu } from '@/components/OdznakPreposlechu';
import { stavOdkazu, zajistiOdkaz } from '@/lib/preposlechOdkaz';
import { nactiPripominky, seznamSpotu } from '@/lib/reklamaPripominky';
import { stavSchvaleni } from '@/lib/schvaleniKlientem';
import { SpotTagger } from '@/app/pripominkovat/[token]/VideoTagger';
import { nactiHistoriiProjektu } from '@/lib/projektLogServer';
import { findInternalProject } from '@/lib/projektySeznamServer';
import { nabidkaManazeru } from '@/lib/manazeriServer';
import { loadRodneListy } from '@/lib/rodnyListServer';
import { hudbaProRodnyList } from '@/lib/hudbaProjektuServer';
import { vystupyProProjekt } from '@/lib/vystupyServer';
import { sDedenim } from '@/lib/vystupy';
import { bezStarePredpony, dnesniDatum, vychoziNazevSpotu, VYCHOZI_REZIE } from '@/lib/rodnyList';
import { nactiPenizeProjektu } from '@/lib/projektPenizeServer';
import { natoceniProjektu } from '@/lib/brunoServer';
import { nactiPoznamkyProjektu } from '@/lib/poznamkyProjektuServer';
import { PoznamkyProjektu } from './PoznamkyProjektu';
import { nactiProgresNataceni } from '@/lib/progresNataceniServer';
import { ProgresNataceniKarta } from './ProgresNataceniKarta';
import { bezTitulu } from '@/lib/jmena';
import { nactiRozliseniHercu } from '@/lib/rozliseniHercu';
import { nactiJazyk } from '@/lib/jazykServer';
import { ukazkyKNavrhum } from '@/lib/ukazkyHercuServer';
import { formatDatum, formatDatumCas, prelozit, prelozitS } from '@/lib/jazyk';

// Detail projektu (zadani 5. 9. 2026). Od 11. 9. 2026 projekt zije v portalu -
// tady se ctou jeho zakladni udaje a k nim se pripojuji NASE interni
// atributy (odkaz na KZ, manazer, priorita, typ projektu - model ProjectMeta).
//
// Vidi to jen interni ucty Mediaspace; menit smi jen Produkce a Zuzo-labuzo,
// zvukar ma nahled ke cteni (viz lib/roles.ts).
export const dynamic = 'force-dynamic';

export default async function ProjectDetailPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session || !isInternalRole(session.user.role)) redirect('/projekty');

  const caflouProjectId = params.id;
  const canEdit = canEditProjectMeta(session.user.role);
  /**
   * Stav projektu smí přehodit i zvukař se zaškrtávátkem na kartě (17. 11.
   * 2026) - zbytek karty mu zůstane jen ke čtení. Viz
   * lib/stavProjektuPravo.ts.
   */
  const muzeMenitStav = canEdit || (await smiMenitStavProjektu(session.user.id, session.user.role));
  // Jazyk pro odznaky stavu u dokladů (dávka 4, 27. 9. 2026).
  const jazyk = nactiJazyk();

  // Kdo co smi videt - musi se vedet driv, nez se pro to pojede do databaze.
  //
  // DVA RUZNE KRUHY (zadani 16. 9. 2026: „povol Helce, at vidi polozky
  // rozpoctu v detailu projektu. Nemela by videt doklady jako nabidky
  // a faktury"): rozpocet vidi Zuzo-labuzo i produkce, doklady jen
  // Zuzo-labuzo. Zvukar ani jedno.
  const showDocuments = canViewProjectDocuments(session.user.role);
  const showRozpocet = canViewProjectBudget(session.user.role);

  // POZOR NA PORADI (zprava 9. 9. 2026: "web se mi zdá zpomalený"): drive se
  // tady cekalo postupne na tri skupiny dotazu za sebou, a teprve pak na dalsi.
  // Kazda takova bariera znamena dalsi kolecko tam a zpet do Supabase - a
  // protoze si kazda instance funkce drzi jen JEDNO spojeni (viz lib/db.ts),
  // scitalo se to. Ted jde do databaze vsechno naraz, takze se ceka jen na to
  // nejpomalejsi z toho.
  const [
    zSeznamu,
    meta,
    managers,
    klientiUctu,
    klientskeFirmy,
    herciUctu,
    projectTypeOptions,
    rodnyListTypy,
    penize,
    recordingRequests,
    herci,
    studia,
    calendarSettings,
    historie,
    dotoceniHercu,
    normostranyHercu,
    ikonyTypu,
    natoceno,
    druhyLicence,
  ] = await Promise.all([
    // Projekt tak, jak se ukazuje v prehledu (lib/projektySeznamServer.ts).
    findInternalProject(caflouProjectId),
    prisma.projectMeta.findUnique({
      where: { caflouProjectId },
      include: {
        manager: { select: { id: true, name: true, email: true } },
        // Herci projektu (zadani 10. 9. 2026) - muze jich byt vic.
        herci: { select: { id: true } },
        // Druhy licence zaskrtnute u projektu (zadani 18. 9. 2026).
        licence: { select: { id: true } },
      },
    }),
    // Manazer projektu - jen ucty, ktere to maji na karte zaskrtnute
    // (zadani 10. 9. 2026). Viz lib/manazeriServer.ts.
    nabidkaManazeru(),
    // Ucty klientu - z nich se u projektu vybira, ci ten projekt je
    // (zadani 10. 9. 2026). Firma se zamerne neomezuje: u koprodukci sedi
    // u projektu clovek z jine firmy.
    prisma.user.findMany({
      where: { role: 'CLIENT', active: true },
      select: { id: true, name: true, email: true, companyId: true, company: { select: { name: true } } },
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
    }),
    // Klientske firmy - pro kterou se projekt dela (zadani 10. 9. 2026:
    // "chci mit u projektu klienta i firmu").
    prisma.company.findMany({
      where: { type: 'KLIENT' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    // Ucty hercu - herec u projektu je konkretni osoba (zadani 10. 9. 2026).
    prisma.user.findMany({
      where: { role: 'HEREC', active: true },
      select: { id: true, name: true, email: true },
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
    }),
    listProjectTypeOptions(),
    // Typy projektu, u kterych se dela Rodny list - tedy radiove spoty.
    listRodnyListProjectTypes(),
    // Rozpocet a doklady - jen pro toho, kdo na ne ma pravo. Viz
    // lib/projektPenizeServer.ts; zvukari se ta cisla ani nenactou.
    //
    // Ridi se to rozpoctem, ne doklady: produkce rozpocet vidi, a ten se bez
    // nabidky nebo faktury nespocita (cena zakazky je z nich). Doklady same
    // se ji ale nikde nevypisuji - viz zalozka Doklady nize.
    showRozpocet ? nactiPenizeProjektu(caflouProjectId) : null,
    // Natacecí frekvence (zadani 8. 9. 2026) - nabidky terminu k tomuhle
    // projektu, seznam hercu a studii pro zalozeni nove.
    prisma.recordingRequest.findMany({
      where: { caflouProjectId },
      orderBy: { createdAt: 'desc' },
      include: {
        studio: { select: { name: true } },
        /**
         * KONKRÉTNÍ TERMÍNY, NE JEN POČTY (zadání 25. 11. 2026: „potřebuju,
         * ať někde v natáčecím plánu jde zkopírovat všechny frekvence
         * s vybraným hercem - jen studio, jméno herce a datum a čas od kdy do
         * kdy"). Studio se bere u termínu, ne u nabídky - herec si může
         * vybrat místo v jiném studiu téhož města.
         */
        slots: {
          orderBy: { start: 'asc' },
          select: {
            state: true,
            start: true,
            end: true,
            studio: { select: { name: true, timezone: true } },
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { role: 'HEREC', active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, email: true },
    }),
    loadStudios(),
    loadCalendarSettings(),
    // Historie projektu (zadani 10. 9. 2026) - jede spolu se vsim ostatnim,
    // aby detail nemel dalsi kolecko do databaze navic.
    nactiHistoriiProjektu(caflouProjectId),
    // Kdo z hercu ma dotoceno (zadani 11. 9. 2026).
    prisma.herecDotocen.findMany({
      where: { caflouProjectId },
      select: { userId: true, dotocenoAt: true },
    }),
    // Normostrany jednotlivých herců (23. 9. 2026) - podle nich se plánují
    // frekvence, když je kniha dělená mezi víc herců.
    prisma.herecNormostrany
      .findMany({ where: { caflouProjectId }, select: { userId: true, pageCount: true } })
      .catch(() => []),
    // Ikony typu projektu z Ceniku - do odznaku u typu (zadani 10. 9. 2026).
    mapaIkonTypu(),
    // Natacecí protokol - vede ho Bruno z chatu (zadani 12. 9. 2026).
    natoceniProjektu(caflouProjectId),
    /**
     * DRUHY LICENCE (zadani 18. 9. 2026). Nabizeji se aktivni druhy - a k tomu
     * ty, ktere uz projekt ma, i kdyby je nekdo mezitim vyradil. Jinak by
     * zaskrtnuta licence z karty tise zmizela.
     */
    prisma.druhLicence.findMany({
      where: { OR: [{ active: true }, { projekty: { some: { caflouProjectId } } }] },
      orderBy: [{ poradi: 'asc' }, { nazev: 'asc' }],
      select: { id: true, nazev: true, ikona: true },
    }),
  ]);

  // Dotoceni hercu do tvaru, ve kterem s tim pracuji komponenty: ucet -> datum.
  const dotoceniPodleHerce: Record<string, string> = Object.fromEntries(
    dotoceniHercu.map((d) => [d.userId, d.dotocenoAt.toISOString()]),
  );
  /** Normostrany podle herce (23. 9. 2026) - ID účtu -> NS. */
  const normostranyPodleHerce: Record<string, number> = Object.fromEntries(
    (normostranyHercu as { userId: string; pageCount: number }[]).map((n) => [n.userId, n.pageCount]),
  );

  // Zapisy Bruna jako zaznamy (zadani 13. 9. 2026: „v detailu bych to delal
  // jako zaznamy: Datum a strana"). Od nejnovejsiho; herec muze chybet, kdyz
  // se ve zprave nevyjasnil.
  const zaznamyNatoceni = natoceno.map((n) => ({
    id: n.id,
    strana: n.strana,
    kdy: n.createdAt.toISOString(),
    userId: n.userId,
    jmeno: n.user ? n.user.name || n.user.email : null,
  }));

  // Firma projektu. Od 11. 9. 2026 ji projekt drzi primo (ProjectMeta.companyId);
  // dohledani podle stareho ID z Caflou zustava jen pro projekty, ktere jeste
  // vlastni firmu vyplnenou nemaji.
  const company = meta?.companyId
    ? await prisma.company.findUnique({
        where: { id: meta.companyId },
        select: {
          id: true,
          name: true,
          driveFolderUrl: true,
          ratePerPage: true,
          mena: true,
          dealsAudiobooks: true,
          dealsAds: true,
          audioknihyNaKlic: true,
          // Hudbu k audioknihám téhle firmy vybírá klient (17. 10. 2026)
          // a od kdy to platí - zpětně se výzvy neposílají.
          hudbuDodavaKlient: true,
          hudbaKlientOd: true,
          // Tracklist dodává klient taky (19. 11. 2026) - podle toho se na
          // záložce Tracklist ukáže panel s výzvou.
          tracklistOdKlienta: true,
        },
      })
    : zSeznamu?.caflouCompanyId
      ? await prisma.company.findFirst({
          where: { caflouCompanyId: zSeznamu.caflouCompanyId },
          select: {
          id: true,
          name: true,
          driveFolderUrl: true,
          ratePerPage: true,
          mena: true,
          dealsAudiobooks: true,
          dealsAds: true,
          audioknihyNaKlic: true,
          hudbuDodavaKlient: true,
          hudbaKlientOd: true,
          // Tracklist dodává klient taky (19. 11. 2026) - podle toho se na
          // záložce Tracklist ukáže panel s výzvou.
          tracklistOdKlienta: true,
        },
        })
      : null;

  const project = zSeznamu?.project ?? null;

  // Projekt v pripravě zvukar nevidi ani na primy odkaz (zadani 15. 9. 2026) -
  // jinak by staci otevrit adresu a seznam by ho chranil jen naoko.
  if (
    !vidiProjektyVPriprave(session.user.role) &&
    jeVPriprave(meta?.statusName ?? project?.statusName ?? null)
  ) {
    redirect('/projekty');
  }


  // Rodny list i Hudba ve spotu se delaji jen u radiovych spotu (upresneni
  // 9. 9. 2026, rozsireno 10. 9. 2026) - pozna se to podle typu projektu,
  // ne podle firmy. U ostatnich projektu se zalozka vubec neukazuje.
  const jeRadiovySpot = rodnyListTypy.includes(meta?.projectType ?? '');
  const rodneListy = jeRadiovySpot ? await loadRodneListy(caflouProjectId) : [];
  // Meta se cte znovu, protoze synchronizace vyse mohla zapsat chybu.
  const metaPoSync = await prisma.projectMeta.findUnique({
    where: { caflouProjectId },
    include: { company: { select: { name: true } } },
  });
  // Firma projektu tak, jak je vyplnena v portalu.
  const firmaProjektu = metaPoSync?.company ?? null;

  /**
   * SÉRIE (14. 10. 2026) - díly téhož titulu do oknénka u kolečka
   * a návrhy do našeptávače v úpravě názvu. Viz lib/serieServer.ts.
   */
  /**
   * Našeptávač sérií bere celý portál (18. 10. 2026) - série zavedená kolegou
   * u jiného vydavatele se musí nabídnout taky, jinak vznikne stejný název
   * podruhé v jiné podobě. Klientská objednávka zůstává u sérií své firmy.
   */
  /**
   * MAPA PRŮBĚHU (zadání 29. 11. 2026). Body si pojmenovala firma (karta
   * firmy → Průběh projektu); kdo si je nenastavil, jede na výchozí cestě
   * audioknihy, takže mapu má každý projekt.
   */
  const idFirmy = metaPoSync?.companyId ?? meta?.companyId ?? company?.id ?? null;
  const [milnikyProjektu, firmaMaVlastni] = await Promise.all([
    milnikyFirmy(idFirmy),
    idFirmy ? maVlastniPrubeh(idFirmy) : Promise.resolve(false),
  ]);
  const bodyMapy = mapaProjektu(
    milnikyProjektu,
    kodStavu(metaPoSync?.statusName ?? meta?.statusName ?? project?.statusName ?? null),
  );

  const serieFirmy = await nactiSerieFirmy(metaPoSync?.companyId, metaPoSync?.serie, {
    vsechnySerie: true,
  });

  /**
   * ZA KOLIK DNÍ SE STAV PŘEKLOPÍ SÁM (zadání 16. 9. 2026: „bylo by dobré tam
   * mít o tom nějaký údaj, za kolik dní se to překlopí").
   *
   * Počítá se jen u projektu, který v tom stavu opravdu je a není ukončený -
   * jinde by to bylo číslo bez významu. Odkdy v něm je, se bere z historie
   * projektu; viz lib/cekameNaOpravyServer.ts.
   */
  // U reklamy se nepřeklápí vůbec (22. 9. 2026) - viz cekameNaOpravyServer.
  const dnuDoOprav =
    metaPoSync?.statusName === STAV_ODEVZDANO && !metaPoSync?.finished && !jeRadiovySpot
      ? dnuDoPreklopeni(await kdyVstoupilDoStavu(caflouProjectId, STAV_ODEVZDANO))
      : null;

  // Rozpocet (zadani 6. 9. 2026) - jen u audioknih, kde zname pocet normostran.
  // Vidi ho Zuzo-labuzo a od 16. 9. 2026 i produkce; zvukar se k cislum
  // nedostane (zadani 11. 9. 2026) - viz canViewProjectBudget v lib/roles.ts.
  const { budgetSettings, timesheets, offers, invoices, expenses, contracts, naklady } = penize ?? {
    budgetSettings: null,
    timesheets: [],
    offers: [],
    invoices: [],
    expenses: [],
    contracts: [],
    naklady: [],
  };
  const nakladovePolozky = naklady.map((n) => ({ nazev: n.nazev, castka: n.castka }));

  /**
   * PROGRES NATÁČENÍ (zadání 19. 9. 2026: „hlavně my v detailu projektu").
   * U reklam se nenatáčí podle stran textu, tam se karta neukazuje.
   */
  const herciProjektu = seradHerce(meta?.herci ?? [], meta?.actorUserId ?? null);
  const ukazatProgres = druhNotifikaceFirmy(company) !== 'REKLAMA' && !jeRadiovySpot;
  const progresNataceni = ukazatProgres
    ? ((await nactiProgresNataceni([{ id: caflouProjectId, herciIds: herciProjektu }])).get(caflouProjectId) ?? null)
    : null;
  /**
   * Dva herci téhož jména se v bublinách rozliší městem (9. 10. 2026).
   * Na kartě herce ani na dokladech se jméno nemění - viz lib/rozliseniHercu.ts.
   */
  const rozlis = await nactiRozliseniHercu();
  const jmenoHerce = new Map<string, string>(
    herciUctu.map((h) => [h.id, rozlis(h.id, bezTitulu(h.name) || h.email)] as [string, string]),
  );

  /**
   * Jména herců k našeptávání u položkových nákladů (zadání 14. 9. 2026).
   * Je to jen nápověda - do políčka jde napsat i někdo, kdo v portálu účet
   * nemá, nebo úplně jiná položka. Viz NakladyProjektu.
   *
   * ROVNOU S ROZLIŠENÍM SOUJMENOVCŮ (30. 11. 2026: „když dělám rozpočty, tak
   * se mi neukazuje, kterého Ondru Nováka tam dávám. Jestli Praha nebo
   * Brno"). Nápověda i bublina u položky tak ukazují totéž co bubliny
   * u projektu - viz lib/rozliseniHercu.ts. Město se dopisuje jen ke jménům,
   * která nosí víc lidí, takže u ostatních se nic nemění.
   */
  const jmenaHercu = herci.map((h) => rozlis(h.id, bezTitulu(h.name) || h.email)).filter(Boolean);

  const settings = budgetSettings ?? DEFAULT_BUDGET_SETTINGS;
  const showBudget =
    showRozpocet && company?.dealsAudiobooks === true && (project?.pageCount ?? 0) > 0;
  const budget = showBudget ? computeBudget(project!.pageCount!, settings) : null;
  const spent = timesheets.reduce(
    (sum, e) => sum + entryAmount(e.startMinutes, e.endMinutes, e.hourlyRateSnapshot),
    0,
  );
  const hoursLogged = timesheets.reduce((sum, e) => sum + toHours(durationMinutes(e.startMinutes, e.endMinutes)), 0);

  /**
   * ČAS NAD KNIHOU (zadání 17. 11. 2026) - plán v hodinách a kolik se jich
   * zapsalo. Vidí to i zvukař, protože v tom není jediná koruna ani sazba.
   *
   * Kdo rozpočet vidí, má výkazy stejně načtené - tomu se jen sečtou. Komu se
   * nenačetly (zvukař), tomu se dotáhnou zvlášť dotazem, který vybírá POUZE
   * minuty a druh práce. Viz lib/casProjektuServer.ts.
   */
  const jeAudiokniha = company?.dealsAudiobooks === true && (project?.pageCount ?? 0) > 0;
  const casNadKnihou = !jeAudiokniha
    ? null
    : showRozpocet
      ? soucetHodin(timesheets, computeBudget(project!.pageCount!, settings).plannedHours)
      : await nactiCasProjektu(caflouProjectId, project!.pageCount!);
  /**
   * Výnos od klienta ze sazby a normostran.
   *
   * SPODNÍ HRANICE SEM NEPATŘÍ (14. 10. 2026: „žádné nabídky neměň! Ta spodní
   * hranice se týká objednávek z webu nových až od teď"). Minimální cena je
   * pravidlo pro NOVOU objednávku, ne pro přepočet už běžících zakázek -
   * jinak portál u starého projektu ukazuje cenu, na které se nikdo nedomluvil,
   * a vleze i do návrhu nabídky.
   */
  const revenue =
    budget && company?.ratePerPage != null ? budget.pageCount * company.ratePerPage : null;

  // Datum dokladu britsky 13/09/2026, česky 13. 9. 2026 (dávka 7b).
  const dokladDatum = (date: Date | null) => formatDatum(jazyk, date, '');

  /**
   * ODKAZY NA DOKLADY NESOU `?projekt=` (upřesnění 7. 10. 2026: „když se
   * dostanu na nabídku přes projekt, tak zůstanu na kartě Doklady v rámci
   * projektu. Nechci se dostat do sekce Doklady na hlavní liště, abych nikam
   * neutíkal"). Doklad podle toho pozná, odkud se sem šlo, a „zpět" vrátí
   * člověka na záložku Doklady u projektu místo do seznamu v sekci Doklady.
   */
  const offerRows: ProjectDocRow[] = offers.map((o) => {
    const stav = offerStatus(o.status, jazyk);
    return {
      id: o.id,
      href: `/admin/doklady/nabidky/${o.id}?projekt=${encodeURIComponent(caflouProjectId)}`,
      title: o.subject || prelozit(jazyk, 'projekt.bezNazvu'),
      number: o.number,
      date: dokladDatum(o.issueDate),
      amountMinor: computeTotals(o.items, o).incVat,
      currency: o.currency,
      statusLabel: stav.label,
      statusClass: stav.className,
    };
  });

  const invoiceRows: ProjectDocRow[] = invoices.map((i) => {
    const stav = invoiceStatus(i.status, jazyk);
    return {
      id: i.id,
      href: `/admin/doklady/faktury/${i.id}?projekt=${encodeURIComponent(caflouProjectId)}`,
      kodStavu: i.status,
      title: i.subject || prelozit(jazyk, 'projekt.bezNazvu'),
      number: i.number,
      date: dokladDatum(i.issueDate),
      amountMinor: computeTotals(i.items, i).incVat,
      currency: i.currency,
      statusLabel: stav.label,
      statusClass: stav.className,
    };
  });

  const expenseRows: ProjectDocRow[] = expenses.map((e) => ({
    id: e.id,
    href: `/admin/doklady/vydaje/${e.id}?projekt=${encodeURIComponent(caflouProjectId)}`,
    title: e.description || prelozit(jazyk, 'projekt.bezNazvu'),
    number: e.number || '',
    date: dokladDatum(e.issueDate),
    amountMinor: expenseTotalMinor(e.amountExVatMinor, e.vatRate),
    currency: e.currency,
    statusLabel: prelozit(jazyk, e.paid ? 'vydaj.stavUhrazeno' : 'vydaj.stavNeuhrazeno'),
    statusClass: e.paid ? 'bg-okTint text-status-done' : 'bg-tint text-brand-purpleDark',
  }));

  const contractRows: ProjectDocRow[] = contracts.map((c) => ({
    id: c.id,
    href: `/admin/doklady/smlouvy/${c.id}?projekt=${encodeURIComponent(caflouProjectId)}`,
    title: c.title,
    number: c.number,
    date: dokladDatum(c.createdAt),
    amountMinor: 0,
    currency: 'CZK' as never,
    statusLabel: CONTRACT_STATUS_LABELS[c.status] ?? c.status,
    statusClass: CONTRACT_STATUS_CLASSES[c.status] ?? 'bg-field text-muted',
  }));

  // Souctuje se po menach - jablka s hruskami se nescitaji. Stornovane
  // faktury se do fakturovaneho nepocitaji.
  const soucet = (rows: ProjectDocRow[], skip: (row: ProjectDocRow) => boolean = () => false) => {
    const map = new Map<string, number>();
    for (const row of rows) {
      if (skip(row)) continue;
      map.set(row.currency, (map.get(row.currency) ?? 0) + row.amountMinor);
    }
    return Array.from(map.entries()).map(([currency, minor]) => ({ currency: currency as never, minor }));
  };
  // STORNO SE POZNÁ PODLE KÓDU, ne podle popisku (dávka 7b). Popisek je od
  // dávky 4 přeložený, takže porovnání s českým slovem by v anglickém portálu
  // tiše přestalo platit a stornované faktury by se počítaly do fakturovaného.
  const invoicedByCurrency = soucet(invoiceRows, (r) => r.kodStavu === 'CANCELLED');
  const costsByCurrency = soucet(expenseRows);

  /**
   * TECHNICKÉ PARAMETRY VÝROBY (zadání 27. 9. 2026). Sada se bere podle
   * klienta - viz lib/technickeParametryServer.ts. Zvukař ji má ke čtení,
   * měnit ji smí jen ten, kdo na to má na kartě příznak.
   */
  const [technickeParametry, smiMenitParametry] = await Promise.all([
    parametryProjektu(caflouProjectId),
    smiSpravovatParametry(session.user.id),
  ]);

  /**
   * NÁVRHY HERCŮ (zadání 22. 10. 2026). Šedý blok pod obsazením - vidí ho
   * jen admin a produkce, ostatním se ani nenačítá.
   */
  const navrhyHercu = canEdit
    ? ((await prisma.navrhHerce
        .findMany({
          where: { caflouProjectId },
          orderBy: [{ poradi: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            poradi: true,
            userId: true,
            jmeno: true,
            poznamka: true,
            autorJmeno: true,
            preferovany: true,
            odKlienta: true,
            odeslanoKlientoviAt: true,
            vybranoAt: true,
            vybralKdo: true,
            user: { select: { name: true, email: true } },
          },
        })
        .catch(() => [])) as {
        id: string;
        poradi: number;
        userId: string | null;
        jmeno: string | null;
        poznamka: string | null;
        autorJmeno: string | null;
        preferovany: boolean;
        odKlienta: boolean;
        odeslanoKlientoviAt: Date | null;
        vybranoAt: Date | null;
        vybralKdo: string | null;
        user: { name: string | null; email: string } | null;
      }[])
    : [];

  /**
   * Dema navrzenych hercu z knihovny ukazek (22. 10. 2026: „měl bych vědět,
   * než budu posílat na klienta, jestli máme ukázku toho herce"). Jen metadata
   * - zvuk se tahá až po kliknutí na přehrávač.
   */
  const ukazkyNavrhu = navrhyHercu.length > 0 ? await ukazkyKNavrhum(navrhyHercu) : {};

  // Zalozky (zprava uzivatele 8. 9. 2026: "u projektu uz to zacina byt trochu
  // neprehledne... Natacecí frekvence a doklady by mohly byt nahore v
  // zalozce"). Obsah se vykresli na serveru a do zalozek prijde hotovy.
  const prehled = (
    <>
      {ukazatProgres && (
        <ProgresNataceniKarta
          progres={progresNataceni}
          herci={herciProjektu.map((id) => ({
            id,
            jmeno: jmenoHerce.get(id) ?? prelozit(jazyk, 'projekt.zalohaHerce'),
          }))}
          jazyk={jazyk}
        />
      )}
      {/* Karta "Z Caflou" je od 10. 9. 2026 pryc (zadani). Ukazovala tytez
          udaje, ktere jsou hned pod ni ve formulari - jen ve verzi, kterou uz
          portal needituje. Dokud projekt zil v Caflou, mela smysl jako
          kontrola; ted, kdyz o projektu rozhoduje portal, by z ni byl jen
          druhy udaj vedle toho spravneho. Data z Caflou se porad ctou jako
          zaloha pro projekty, ktere jeste neprosly prenosem - jen se
          nevypisuji zvlast. */}

      {/* jeReklamniFirma: u reklamni firmy odejde jedina zprava (zadani
          14. 9. 2026) - at tlacitko „Poslat zpravu znovu" nenabizi stav,
          ve kterem stejne nic neodejde. */}
      <ProjectMetaForm
        caflouProjectId={caflouProjectId}
        canEdit={canEdit}
        muzeMenitStav={muzeMenitStav}
        managers={managers}
        klienti={klientiUctu.map((k) => ({
          id: k.id,
          // Jen jmeno, bez firmy (zadani 19. 9. 2026: „nazev firmy je
          // zbytecny") - firma je hned vedle ve vlastnim poli a lide z ni
          // jsou v nabidce nahore ve skupine „Z vybrane firmy".
          label: k.name || k.email,
          companyId: k.companyId,
        }))}
        firmy={klientskeFirmy.map((f) => ({ id: f.id, label: f.name }))}
        herci={herciUctu.map((h) => ({ id: h.id, label: rozlis(h.id, bezTitulu(h.name) || h.email) }))}
        navrhyHercu={navrhyHercu.map((n) => ({
          ...n,
          odeslanoKlientoviAt: n.odeslanoKlientoviAt ? n.odeslanoKlientoviAt.toISOString() : null,
          vybranoAt: n.vybranoAt ? n.vybranoAt.toISOString() : null,
        }))}
        ukazkyNavrhu={ukazkyNavrhu}
        smiNavrhy={canEdit}
        dotoceniHercu={dotoceniPodleHerce}
        normostranyHercu={normostranyPodleHerce}
        natoceniZaznamy={zaznamyNatoceni}
        smiNaKartuFirmy={await smiNaKartyFirem()}
        vidiKlienta={canViewProjectBusinessInfo(session.user.role)}
        nabizetUvodZaver={firmaChceUvodZaver(firmaProjektu?.name ?? company?.name)}
        firmaDelaReklamy={Boolean(company?.dealsAds)}
        typAudioknihy={await nazevTypuAudioknihy()}
        ukonceny={metaPoSync?.finished ?? project?.finished ?? false}
        dnuDoOprav={dnuDoOprav}
        herecZCaflou={meta?.narrator ?? project?.narrator ?? null}
        klientNameZCaflou={meta?.klientName ?? null}
        companyDriveFolderUrl={company?.driveFolderUrl ?? null}
        projectTypeOptions={projectTypeOptions}
        jeReklamniFirma={druhNotifikaceFirmy(company) === 'REKLAMA'}
        rodnyListTypy={rodnyListTypy}
        ikonyTypu={ikonyTypu}
        druhyLicence={druhyLicence}
        initial={{
          driveUrl: meta?.driveUrl ?? '',
          managerUserId: meta?.managerUserId ?? '',
          priority: meta?.priority ?? '',
          projectType: meta?.projectType ?? '',
          // Stav a herec: prednost ma to, co je v portalu. Dokud neprobehne
          // prenos, je tam prazdno a pouzije se posledni hodnota z Caflou.
          statusName: meta?.statusName ?? project?.statusName ?? '',
          // Poradi: hlavni herec (actorUserId) prvni, zbytek za nim. Vazba
          // sama poradi nedrzi, drzi ho prave tenhle sloupec.
          actorUserIds: seradHerce(meta?.herci ?? [], meta?.actorUserId ?? null),
          klientUserId: meta?.klientUserId ?? '',
          companyId: meta?.companyId ?? company?.id ?? '',
          // Data jsou v databazi ulozena jako pulnoc UTC, at se den neposune
          // podle pasma - do policka jdou proto uriznuta z ISO, ne pres
          // lokalni formatovani.
          endDate: naDatumPole(meta?.endDate ?? null),
          releaseDate: naDatumPole(meta?.releaseDate ?? null),
          // Normostrany jdou od 29. 9. 2026 přepsat rovnou tady.
          pageCount: meta?.pageCount != null ? String(meta.pageCount) : '',
          // Ucel a uzemi uziti licence - predvyplni se do smlouvy (17. 9. 2026).
          licenceUziti: meta?.licenceUziti ?? '',
          licenceIds: (meta?.licence ?? []).map((l) => l.id),
          uvodKnihy: meta?.uvodKnihy ?? '',
          zaverKnihy: meta?.zaverKnihy ?? '',
        }}
      />
    </>
  );

  /**
   * Rozpocet ma vlastni zalozku (zadani 11. 9. 2026: „rozpocet v detailu
   * projektu dej do zalozky") a je U KAZDEHO PROJEKTU (zadani tyz den:
   * „rozpocet dej do kazde karty projektu, bude se to akorat lisit tim,
   * jestli je to audiokniha nebo reklama").
   *
   * Audiokniha: portal rozpocet SPOCITA z normostran (frekvence, strih,
   * bonus). Reklama: normostrany nejsou a cena se s klientem dohodne, takze
   * se bere z toho, co je na papire - z faktury, a dokud zadna neni,
   * z nabidky. Proti ni stoji vykazy a vydaje.
   */
  const vCzk = (mena: string) => mena === 'CZK';
  const korunyBezDph = (minor: number) => minor / 100;
  const cenaZFaktur = invoices
    // POROVNÁVÁ SE KÓD, NE POPISEK (dávka 4, 27. 9. 2026). Do teď se tu stav
    // hledal podle českého slova „Stornovaná"; jakmile se popisek přeloží,
    // přestal by filtr platit a stornované faktury by se počítaly do ceny.
    .filter((i) => vCzk(i.currency) && i.status !== 'CANCELLED')
    .reduce((soucet, i) => soucet + korunyBezDph(computeTotals(i.items, i).exVat), 0);
  const cenaZNabidek = offers
    .filter((o) => vCzk(o.currency))
    .reduce((soucet, o) => soucet + korunyBezDph(computeTotals(o.items, o).exVat), 0);
  const vydajeCelkem = expenses
    .filter((e) => vCzk(e.currency))
    .reduce((soucet, e) => soucet + korunyBezDph(e.amountExVatMinor), 0);

  // Prednost ma NABIDKA (zadani 11. 9. 2026: „bude si brat cenu z nabidky").
  // Faktura je zaloha pro projekty, kde se nabidka nedelala.
  const cenaZakazky = cenaZNabidek > 0 ? cenaZNabidek : cenaZFaktur > 0 ? cenaZFaktur : null;
  const zdrojCeny = cenaZNabidek > 0 ? ('nabidka' as const) : cenaZFaktur > 0 ? ('faktura' as const) : null;

  // Vykazy pod rozpoctem (zadani 13. 9. 2026). Date se do klientske
  // komponenty posilat neda, proto ISO retezec.
  const vykazyRadky: VykazRadek[] = timesheets.map((t) => ({
    id: t.id,
    den: t.date.toISOString(),
    odMinut: t.startMinutes,
    doMinut: t.endMinutes,
    sazba: t.hourlyRateSnapshot,
    druh: t.workType,
    poznamka: t.note,
    kdo: t.user?.name || t.user?.email || '—',
  }));

  /**
   * Schvalene bonusy k projektu (zadani 15. 9. 2026: „ani v detailu projektu
   * v zalozce vykazy nevidime bonusy"). Jen schvalene - navrh, o kterem se
   * jeste nerozhodlo, nikomu nepatri.
   */
  const bonusyRadky: BonusRadek[] = showRozpocet
    ? (
        await prisma.bonusZvukare
          .findMany({
            where: { caflouProjectId, stav: 'SCHVALENO' },
            orderBy: { rozhodnutoAt: 'desc' },
            include: { user: { select: { name: true, email: true } } },
          })
          .catch(() => [])
      ).map((b) => ({
        id: b.id,
        kdo: b.user.name || b.user.email,
        castka: b.castka,
        schvalenoDen: b.rozhodnutoAt ? b.rozhodnutoAt.toISOString() : null,
        poznamka: b.poznamka,
      }))
    : [];

  // Vykazane penize zvlast za nataceni a zvlast za strih (zadani 14. 9. 2026).
  // „Ostatni" se nepocita - ten druh prace k projektu nepatri.
  const castka = (e: (typeof timesheets)[number]) =>
    entryAmount(e.startMinutes, e.endMinutes, e.hourlyRateSnapshot);
  const vykazanoNataceni = timesheets
    .filter((e) => e.workType === 'RECORDING')
    .reduce((sum, e) => sum + castka(e), 0);
  const vykazanoStrih = timesheets
    .filter((e) => e.workType === 'EDITING')
    .reduce((sum, e) => sum + castka(e), 0);
  const vykazanoOpravy = timesheets
    .filter((e) => e.workType === 'REPAIRS')
    .reduce((sum, e) => sum + castka(e), 0);

  const rozpocet = !showRozpocet ? null : budget ? (
    <ProjectBudget
      budget={budget}
      spent={spent}
      revenue={revenue}
      ratePerPage={company?.ratePerPage ?? null}
      // Měna klienta (12. 10. 2026) - sazba za normostranu je v ní.
      mena={company?.mena ?? 'CZK'}
      hoursLogged={hoursLogged}
      /**
       * KOLIK Z ČERPÁNÍ DĚLAJÍ VYŠŠÍ SAZBY (17. 11. 2026). Rozpočet se počítá
       * základní sazbou z Ceníků; kdo má na kartě vlastní, čerpá jinak. Bez
       * tohohle řádku vypadá kniha dražší „protože se protáhla", i když se
       * odpracovalo přesně podle plánu - jen na ní dělal někdo dražší.
       */
      rozdilSazeb={Math.round(spent - hoursLogged * settings.hourlyRate)}
      caflouProjectId={caflouProjectId}
      pocatecniPolozky={nakladovePolozky}
      jmenaHercu={jmenaHercu}
      naKlic={company?.audioknihyNaKlic === true}
      cenaZDokladu={cenaZakazky}
      zdrojCeny={zdrojCeny}
      vykazanoOpravy={vykazanoOpravy}
    />
  ) : (
    <ProjectBudgetZakazka
      caflouProjectId={caflouProjectId}
      cena={cenaZakazky}
      zdrojCeny={zdrojCeny}
      spent={spent}
      hoursLogged={hoursLogged}
      vydaje={vydajeCelkem}
      pocatecniPolozky={nakladovePolozky}
      jmenaHercu={jmenaHercu}
    />
  );

  // Vykazy visi pod rozpoctem, at je to jedna obrazovka: „kolik to melo stat"
  // hned nad „kdo si co zapsal". Plati pro obe podoby rozpoctu (audiokniha
  // i zakazka), proto se to sklada az tady, ne uvnitr nich.
  /**
   * Graf cerpani stoji VEDLE rozpoctu (zadani 14. 9. 2026: „prehled muze byt
   * treba napravo vedle rozpoctu"). Jen u audioknihy - jinde rozpocet delenim
   * na nataceni a strih neprochazi, takze by graf nemel co ukazat.
   */
  const grafCerpani = budget ? (
    <CerpaniPoDruzich
      rozpocetNataceni={budget.recordingCost}
      rozpocetStrih={budget.editingCost}
      vykazanoNataceni={vykazanoNataceni}
      vykazanoStrih={vykazanoStrih}
      vykazanoOpravy={vykazanoOpravy}
    />
  ) : null;

  const rozpocetSVykazy = rozpocet && (
    <div className="flex flex-col gap-6">
      {/* Na sirokem okne rozpocet vlevo a graf vpravo, na uzkem pod sebou.
          STEJNE VYSOKE RAMECKY (zadani 14. 9. 2026: „jen srovnej ty ramecky,
          at nejsou ruzne velke"). Drive tu bylo items-start, takze si kazda
          karta vzala svou vysku a vedle sebe pak pusobily jako dva ruzne
          vysoke schody. Vychozi natahovani mrizky je srovna - vyssi z nich
          urcuje vysku radku a druha ji dorovna. */}
      {grafCerpani ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {rozpocet}
          {grafCerpani}
        </div>
      ) : (
        rozpocet
      )}
      <VykazyProjektu vykazy={vykazyRadky} bonusy={bonusyRadky} />
    </div>
  );

  /**
   * HOSTÉ NA NATÁČENÍ (zadání 30. 9. 2026). Termíny se berou z kalendáře
   * studia, ne z vlastního seznamu - viz HosteNataceni.tsx.
   */
  const nataceniSHosty = await nactiNataceniProjektu(caflouProjectId);

  /**
   * NABÍDKOVÁ PREZENTACE (zadání 11. 10. 2026: „potřebuju udělat takový maker
   * cenových nabídek obrandovaných, které pošlu jedním odkazem na klienta…
   * asi bych to chtěl tvořit někde pod projektem").
   *
   * Načítá se jen pro vlastní lidi - klient na projektu tuhle záložku nemá
   * co hledat, prezentaci dostává hotovou odkazem.
   */
  const prezentace = isInternalRole(session.user.role) ? (
    <PrezentaceSection
      caflouProjectId={caflouProjectId}
      pocatecni={await nactiPrezentaceProjektu(caflouProjectId)}
      knihovna={await nactiKnihovnu()}
      nabidky={(
        await prisma.offer
          .findMany({
            where: { caflouProjectId },
            orderBy: { issueDate: 'desc' },
            select: { id: true, number: true, subject: true },
          })
          .catch(() => [])
      ).map((n) => ({ id: n.id, cislo: n.number, predmet: n.subject }))}
      zakladAdresy={(process.env.NEXTAUTH_URL || 'https://www.msportal.cz').replace(/\/$/, '')}
    />
  ) : null;

  const frekvence = (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-2xl text-ink m-0">{prelozit(jazyk, 'hoste.nadpis')}</h2>
          <p className="text-sm font-body text-muted m-0">{prelozit(jazyk, 'hoste.popis')}</p>
        </div>
        <HosteNataceni
          caflouProjectId={caflouProjectId}
          nataceni={nataceniSHosty}
          canManage={canManageCalendar(session.user.role)}
        />
      </section>

    <RecordingSection
          caflouProjectId={caflouProjectId}
          projectName={
            project?.name ?? prelozitS(jazyk, 'projekt.zaloha.nazev', { id: caflouProjectId })
          }
          companyId={company?.id ?? null}
          pageCount={project?.pageCount ?? null}
          sessionsFromPages={sessionsForPages(project?.pageCount ?? 0, calendarSettings.pagesPerSession)}
          stranNaFrekvenci={calendarSettings.pagesPerSession}
          narratorFromCaflou={project?.narrator ?? null}
          jeReklama={jeRadiovySpot || druhNotifikaceFirmy(company) === 'REKLAMA'}
          herci={herci.map((h) => ({ id: h.id, label: rozlis(h.id, bezTitulu(h.name) || h.email) }))}
          studios={studia.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
          defaultActorUserId={meta?.actorUserId ?? null}
          normostranyHercu={normostranyPodleHerce}
          datumOdevzdani={naDatumPole(meta?.endDate ?? null) || null}
          requests={recordingRequests.map((r) => ({
            id: r.id,
            actorName: r.actorName,
            studioName: r.studio.name,
            requiredSessions: r.requiredSessions,
            offeredCount: r.slots.filter((s) => s.state === 'OFFERED').length,
            selectedCount: r.slots.filter((s) => s.state === 'SELECTED').length,
            confirmedCount: r.slots.filter((s) => s.state === 'CONFIRMED').length,
            status: r.status,
            createdAt: r.createdAt.toISOString(),
            terminy: r.slots.map((s) => ({
              state: s.state,
              start: s.start.toISOString(),
              end: s.end.toISOString(),
              studioName: s.studio.name,
              timezone: s.studio.timezone,
            })),
          }))}
      canManage={canManageCalendar(session.user.role)}
    />
    </div>
  );

  /**
   * OBJEDNÁVKA Z WEBU (zadání 18. 9. 2026). Podle ní se v hlavičce ukáže
   * značka „z webu" a v Dokladech předvyplněná nabídka. Poznává se podle
   * objednávky, ne podle příznaku na projektu - `zdroj` je „PORTAL" i
   * u projektu, který v portálu založila produkce.
   */
  const objednavkaZWebu = await objednavkaProjektu(caflouProjectId);
  // Nabidka je jen pro Zuzo-labuzo, stejne jako zbytek dokladu.
  const navrhNabidky = showDocuments ? await navrhNabidkyZObjednavky(caflouProjectId) : null;

  const doklady = (
    <ProjectDocuments
      offers={offerRows}
      invoices={invoiceRows}
      expenses={expenseRows}
      contracts={contractRows}
      invoicedByCurrency={invoicedByCurrency}
      costsByCurrency={costsByCurrency}
      caflouProjectId={caflouProjectId}
      companyId={meta?.companyId ?? company?.id ?? null}
      navrhNabidky={navrhNabidky}
      jazyk={jazyk}
    />
  );

  // Nazev firmy i projektu bereme Z PORTALU, ne pres Caflou. Projekt zalozeny
  // v portalu zadne caflouCompanyId nema, takze klient zustaval prazdny - a
  // protoze je klient povinny udaj, neslo u nej RL vyrobit vubec (zadani
  // 10. 9. 2026). Caflou zustava jako zaloha pro projekty pred prenosem.
  /**
   * HUDBA DO RODNÉHO LISTU Z KARTY HUDBA (17. 10. 2026: „a dokazeme u projektu
   * reklam z tech udaju o hudbe udelat rovnou rodny list?"). Karta má název
   * i autora přečtené ze štítků souboru, takže se do listu předvyplní - ručně
   * vyplněné hodnoty mají přednost a nikdy se nepřepíšou.
   */
  const hudbaZKarty = await hudbaProRodnyList(caflouProjectId);

  /**
   * VÝSTUPY PROJEKTU (zadání 26. 9. 2026: „u jednoho projektu máme více
   * výstupů… u Strabagu jsme teď dělali 4 různé délky a v každém spotu jiní
   * herci").
   *
   * Záložka je u reklam - tedy tam, kde se dělají spoty a voiceovery. Projekt,
   * který vznikl ještě před výstupy, si při prvním otevření založí jeden
   * výstup ze svých dosavadních polí (viz vystupyProProjekt).
   */
  const jeReklamniProjekt = jeRadiovySpot || druhNotifikaceFirmy(company) === 'REKLAMA';
  const vystupy = jeReklamniProjekt
    ? await vystupyProProjekt(caflouProjectId, metaPoSync?.name || project?.name || '')
    : [];
  // Rodné listy: u rádiového spotu jsou načtené výš, u ostatních reklam se
  // dotáhnou až tady - bez nich by u výstupu nebylo vidět, co už je hotové.
  const rodneListyProjektu =
    rodneListy.length > 0 || !jeReklamniProjekt ? rodneListy : await loadRodneListy(caflouProjectId);

  /**
   * DÉLKA SPOTU SE ZADÁVÁ U VÝSTUPU (23. 11. 2026: „když vyplním délku
   * výstupu, tak by se to mělo propsat do RL"). Pole na záložce Rodný list
   * zůstává z doby jednoho spotu na projekt - když je prázdné, předvyplní se
   * délkou hlavního výstupu, ať záložka nehlásí chybějící údaj, který je
   * o kus vedle vyplněný. Ručně zadaná délka u projektu má přednost.
   */
  const delkaZVystupu =
    (vystupy.find((v) => !v.odvozenoZId && (v.delkaSekund ?? 0) > 0) ??
      vystupy.find((v) => (v.delkaSekund ?? 0) > 0))?.delkaSekund ?? null;

  const rodnyList = (
    <RodnyListSection
      caflouProjectId={caflouProjectId}
      canEdit={canEdit}
      nazevFirmy={firmaProjektu?.name ?? company?.name ?? ''}
      projectName={
        metaPoSync?.name ||
        project?.name ||
        prelozitS(jazyk, 'projekt.zaloha.nazev', { id: caflouProjectId })
      }
      jeRadiovySpot={jeRadiovySpot}
      hudbaZKarty={hudbaZKarty}
      rlError={metaPoSync?.rlError ?? null}
      rlAgentura={metaPoSync?.rodnyListAgentura ?? false}
      rodneListy={rodneListy.map((rl) => ({
        id: rl.id,
        version: rl.version,
        fileName: rl.fileName,
        createdAt: rl.createdAt.toISOString(),
        driveUrl: rl.driveUrl,
        driveError: rl.driveError,
      }))}
      initial={{
        clientName: metaPoSync?.rlClientName || firmaProjektu?.name || company?.name || '',
        spotName: bezStarePredpony(
          metaPoSync?.spotName || vychoziNazevSpotu(metaPoSync?.name || project?.name || ''),
          metaPoSync?.name || project?.name || '',
        ),
        spotLengthSeconds:
          metaPoSync?.spotLengthSeconds != null
            ? String(metaPoSync.spotLengthSeconds)
            : delkaZVystupu != null
              ? String(delkaZVystupu)
              : '',
        // Rezie se predvyplnuje (zadani 10. 9. 2026) - jen kdyz u projektu
        // jeste zadna neni, at se rucne zadana nikdy neprepise.
        directorName: metaPoSync?.directorName || VYCHOZI_REZIE,
        musicTitle: (metaPoSync?.musicTitle || '').trim() || hudbaZKarty?.nazev || '',
        musicAuthor: (metaPoSync?.musicAuthor || '').trim() || hudbaZKarty?.autor || '',
        noMusic: metaPoSync?.noMusic ?? false,
        // Datum vyroby se predvyplnuje na dnesek (zadani 10. 9. 2026) -
        // prazdne bylo nejcastejsi duvod, proc RL neslo vyrobit.
        productionDate: metaPoSync?.productionDate
          ? metaPoSync.productionDate.toISOString().slice(0, 10)
          : dnesniDatum(),
      }}
    />
  );

  const vystupySekce = (
    <VystupySection
      caflouProjectId={caflouProjectId}
      canEdit={canEdit}
      vystupy={vystupy}
      // Vybírá se z herců projektu - ve výstupu se jméno nezadává znovu.
      herci={herciProjektu.map((id) => ({ id, name: jmenoHerce.get(id) || '—' }))}
      druhyLicence={druhyLicence}
      typy={projectTypeOptions.map((nazev) => ({
        nazev,
        rodnyList: rodnyListTypy.includes(nazev),
      }))}
      muzeNabidku={showDocuments}
      rodneListy={rodneListyProjektu.map((rl) => ({
        id: rl.id,
        vystupId: rl.vystupId ?? null,
        version: rl.version,
        fileName: rl.fileName,
        driveUrl: rl.driveUrl,
      }))}
      nazevProjektu={metaPoSync?.name || project?.name || ''}
      nataceniUrl={(metaPoSync as { nataceniDocUrl?: string | null } | null)?.nataceniDocUrl ?? null}
    />
  );

  const tabs: ProjectTab[] = [
    { key: 'prehled', label: prelozit(jazyk, 'projekt.zalozka.prehled'), content: prehled },
  ];

  /**
   * TECHNICKÉ PARAMETRY MAJÍ VLASTNÍ ZÁLOŽKU (zadání 27. 9. 2026: „dej mi to
   * jako záložku v detailu projektu"). Hned za Přehledem - je to první věc,
   * kterou zvukař u projektu potřebuje vědět, a v Přehledu by se to mezi
   * poli formuláře ztratilo.
   */
  if (technickeParametry) {
    tabs.push({
      key: 'technicke-parametry',
      label: prelozit(jazyk, 'projekt.zalozka.technickeParametry'),
      content: (
        <TechnickeParametryKarta
          parametry={technickeParametry}
          smiMenit={smiMenitParametry}
          jazyk={jazyk}
        />
      ),
    });
  }
  if (jeReklamniProjekt && isInternalRole(session.user.role)) {
    tabs.push({
      key: 'vystupy',
      label: prelozit(jazyk, 'projekt.zalozka.vystupy'),
      count: vystupy.length,
      content: vystupySekce,
    });
  }
  /**
   * ČAS (zadání 17. 11. 2026) - záložka pro VŠECHNY naše lidi, zvukaře
   * včetně. Je v ní plán v hodinách a kolik se jich zapsalo; peníze ani sazby
   * v ní nejsou, takže se nemá co prozradit. Jen u audioknih, kde známe
   * normostrany - jinde se plán spočítat nedá.
   */
  if (casNadKnihou && isInternalRole(session.user.role)) {
    tabs.push({
      key: 'cas',
      label: prelozit(jazyk, 'projekt.zalozka.cas'),
      content: <CasProjektu cas={casNadKnihou} />,
    });
  }
  // Zalozka je u kazdeho projektu, ale jen pro toho, kdo na cisla ma pravo
  // (canViewProjectBudget) - Zuzo-labuzo a produkce ano, zvukar ne.
  if (rozpocet) {
    tabs.push({
      key: 'rozpocet',
      label: prelozit(jazyk, 'projekt.zalozka.rozpocet'),
      content: rozpocetSVykazy,
    });
  }
  if (isInternalRole(session.user.role)) {
    tabs.push({
      key: 'frekvence',
      label: prelozit(jazyk, 'projekt.zalozka.frekvence'),
      count: recordingRequests.length,
      content: frekvence,
    });
  }
  if (prezentace) {
    tabs.push({
      key: 'prezentace',
      label: prelozit(jazyk, 'projekt.zalozka.prezentace'),
      content: prezentace,
    });
  }
  // Zalozka JEN u radioveho spotu (zadani 10. 9. 2026: "hudba ve spotu bude
  // jen u typu projektu Radiovy spot").
  //
  // Do ted byla u vsech projektu - u spotu jako Rodny list, jinde aspon jako
  // Hudba ve spotu. U audioknihy ale zadny spot neni, takze to byla zalozka,
  // do ktere nikdo nemel co vyplnit.
  //
  // Radiovy spot se pozna podle typu projektu, a ten je polozka Ceniku
  // s priznakem "Rodny list" - neni to nikde v kodu napevno.
  if (jeRadiovySpot) {
    tabs.push({
      key: 'rodny-list',
      label: prelozit(jazyk, 'projekt.zalozka.rodnyList'),
      count: rodneListy.length,
      content: rodnyList,
    });
  }
  // AudioTagger - preposlech nahravky proti textu (zadani 11. 9. 2026).
  // Jen pro tym Mediaspace; zaznamy chyb patri tomuhle projektu.
  //
  // U REKLAMY JSOU TO PŘIPOMÍNKY (zadání 19. 9. 2026: „když jde o reklamu,
  // tak by se ta karta měla jmenovat Připomínky a mělo by to vypadat jako na
  // straně klienta. Tzn. vlevo tracky a napravo připomínky. Když tam bude
  // video, tak i náhled toho videa a informace o tom, jestli je schváleno").
  //
  // Reklama se nepřeposlouchává proti textu - klient si pustí spot a píše
  // k času, co drhne. Karta proto ukazuje TENTÝŽ tagger, který má klient na
  // odkazu, se stejnými připomínkami; jen bez tlačítka „Odeslat", které
  // patří klientovi. Reklama = firma má zaškrtnuté Reklamy, stejné pravidlo
  // jako u mailů.
  const jeReklama = druhNotifikaceFirmy(company) === 'REKLAMA';

  /**
   * STAV NABÍDKY (zadání 23. 9. 2026: „chtěl bych někde vidět (jen já)
   * v přehledu i v detailu projektu, že je nabídka schválena. Jen u reklam").
   * Kdo ji vidí, se zaškrtává na kartě uživatele - zatím jen Ondřej.
   */
  const vidiNabidku =
    isInternalRole(session.user.role) && jeReklama
      ? Boolean(
          (
            await prisma.user.findUnique({
              where: { id: session.user.id },
              select: { nabidkyReklam: true },
            })
          )?.nabidkyReklam,
        )
      : false;

  /**
   * Schválená nabídka v Dokladech přebíjí ruční značku (25. 9. 2026: „když dám
   * schválit nabídku ručně, tak je taky prostě schválená").
   */
  const nabidkaZDokladu = vidiNabidku
    ? (await stavyNabidekZDokladu([caflouProjectId])).get(caflouProjectId) ?? null
    : null;

  /**
   * IKONY DOKLADŮ U NÁZVU (zadání 25. 9. 2026: „ať mi to tam svítí a vím
   * rovnou, co je vyfakturováno a co ne. Uvidím to jen já a Barbora Šíblová").
   * Rozhoduje „Vidí Banku" na kartě uživatele - tatáž dvojice, tytéž peníze.
   */
  const dokladyZakazky = isInternalRole(session.user.role)
    ? (
        await prisma.user.findUnique({ where: { id: session.user.id }, select: { vidiBanku: true } })
      )?.vidiBanku
      ? (await dokladyUProjektu([caflouProjectId], jazyk)).get(caflouProjectId) ?? null
      : null
    : null;

  /**
   * LICENČNÍ LIST (zadání 22. 9. 2026: „u reklam budeme klientovi vystavovat
   * licenční listy, netýká se to rádiových spotů"). Záložka u projektů firem,
   * které dělají reklamy, kromě rádiového spotu (ten má Rodný list).
   */
  if (isInternalRole(session.user.role) && (jeReklama || Boolean(company?.dealsAds)) && !jeRadiovySpot) {
    const [listy, vychoziLL] = await Promise.all([
      nactiLicencniListy(caflouProjectId),
      vychoziLicencniList(caflouProjectId),
    ]);
    tabs.push({
      key: 'licencni-list',
      label: prelozit(jazyk, 'projekt.zalozka.licencniList'),
      count: listy.length,
      content: (
        <LicencniListSection
          caflouProjectId={caflouProjectId}
          canEdit={canEdit}
          listy={listy.map((l) => ({
            ...l,
            createdAt: l.createdAt.toISOString(),
            vystupId: (l as { vystupId?: string | null }).vystupId ?? null,
            nazevSpotu: (l as { nazevSpotu?: string }).nazevSpotu ?? '',
          }))}
          vychozi={vychoziLL}
          /**
           * NÁVAZNOST NA VÝSTUPY (27. 9. 2026). Licence se sjednává ke
           * konkrétnímu spotu - u zkrácené verze se bere, co zdědila po
           * hlavním výstupu, ať v listu nechybí média ani herci.
           */
          vystupy={vystupy.map((vy) => {
            const s = sDedenim(
              vy,
              vy.odvozenoZId ? vystupy.find((x) => x.id === vy.odvozenoZId) ?? null : null,
            );
            return {
              id: vy.id,
              nazev: s.nazev,
              media: s.licenceIds
                .map((id) => druhyLicence.find((d) => d.id === id)?.nazev || '')
                .filter(Boolean)
                .join(', '),
              herci: s.herciIds.map((id) => ({ id, jmeno: jmenoHerce.get(id) || '' })).filter((h) => h.jmeno),
              mesicu: s.licenceMesicu ?? null,
              datumVyroby: s.datumVyroby ?? null,
            };
          })}
        />
      ),
    });
  }

  if (isInternalRole(session.user.role) && jeReklama) {
    /**
     * Tagger chodí pro soubory a připomínky přes token odkazu pro klienta -
     * stejnou cestou jako klient, takže vidíme přesně to, co on. Když odkaz
     * ještě není, založí se (klientovi nic neodchází, dokud mu ho někdo
     * nepošle).
     */
    const [odkaz, spoty, schvaleni, token] = await Promise.all([
      // U reklamy vede odkaz pro klienta do taggeru spotu - je v něm
      // tlačítko Schválit (oprava 23. 9. 2026).
      stavOdkazu(caflouProjectId, 'pripominky'),
      seznamSpotu(caflouProjectId),
      stavSchvaleni(caflouProjectId),
      zajistiOdkaz(caflouProjectId, session.user.name),
    ]);
    const prvni = spoty[0]?.id ?? '';
    const pripominky = prvni ? await nactiPripominky(caflouProjectId, prvni) : [];
    const kdySchvaleno = schvaleni.schvalenoAt
      ? formatDatumCas(jazyk, new Date(schvaleni.schvalenoAt), '')
      : null;

    tabs.push({
      key: 'pripominky',
      label: prelozit(jazyk, 'projekt.zalozka.pripominky'),
      count: pripominky.filter((p) => !p.vyrizeno).length,
      content: (
        <div className="flex flex-col gap-4">
          {/* Schvaleni klientem - jen informace, schvaluje klient. */}
          {kdySchvaleno ? (
            <div className="rounded-card border border-brand-green bg-okTint px-4 py-3 flex items-center gap-2.5 flex-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 text-status-done shrink-0" aria-hidden="true">
                <path d="M4 12l6 6L20 6" />
              </svg>
              <span className="font-heading font-semibold text-sm text-ink">
                {prelozit(jazyk, 'projekt.schvaleno')}
              </span>
              <span className="text-xs font-body text-muted">{kdySchvaleno}</span>
            </div>
          ) : (
            <div className="rounded-card border border-line bg-surface px-4 py-3 flex items-center gap-2.5 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-status-progress shrink-0" aria-hidden="true" />
              <span className="font-heading font-semibold text-sm text-ink">
                {prelozit(jazyk, 'projekt.neschvaleno')}
              </span>
              <span className="text-xs font-body text-muted">
                {prelozit(jazyk, 'projekt.jakSeSchvaluje')}
              </span>
            </div>
          )}

          <OdkazProKlienta caflouProjectId={caflouProjectId} pocatecni={odkaz} />

          {/* ZAPRACOVANÉ PŘIPOMÍNKY (20. 10. 2026) - tlačítko, zpráva klientovi
              a historie kol. Stav projektu se tím nemění. */}
          <ZapracovaniPripominek caflouProjectId={caflouProjectId} canEdit={canEdit} />

          {!token ? (
            <p className="text-sm font-body text-muted m-0">
              {prelozit(jazyk, 'projekt.odkazSeNepovedl')}
            </p>
          ) : spoty.length === 0 ? (
            <p className="text-sm font-body text-muted m-0">
              {prelozit(jazyk, 'projekt.zadnyZvukAniVideo')}
            </p>
          ) : (
            <SpotTagger
              token={token}
              spoty={spoty}
              vybranyId={prvni}
              pocatecni={pripominky}
              jsemZTymu
              vKarteProjektu
              jazyk={jazyk}
            />
          )}
        </div>
      ),
    });
  } else if (isInternalRole(session.user.role)) {
    const [preposlech, odkaz] = await Promise.all([
      nactiPreposlech(caflouProjectId),
      stavOdkazu(caflouProjectId),
    ]);
    tabs.push({
      key: 'preposlech',
      label: prelozit(jazyk, 'projekt.zalozka.preposlech'),
      count: preposlech.chyby.length,
      content: (
        <div className="flex flex-col gap-4">
          {/* Odkaz, kterym klient posloucha - viz OdkazProKlienta.tsx. */}
          <OdkazProKlienta caflouProjectId={caflouProjectId} pocatecni={odkaz} />
          <Preposlech
            caflouProjectId={caflouProjectId}
            projectName={
              metaPoSync?.name ||
              project?.name ||
              prelozitS(jazyk, 'projekt.zaloha.nazev', { id: caflouProjectId })
            }
            pocatecniStav={preposlech}
            // Hláška o chybějících stopách se ukáže až od odevzdání
            // (30. 11. 2026) - ve střihu chybí schválně.
            statusName={metaPoSync?.statusName ?? meta?.statusName ?? project?.statusName ?? null}
          />
        </div>
      ),
    });
  }
  /**
   * TRACKLIST (zadání 15. 10. 2026: „vytvoř v detailu každého projektu, který
   * je audiokniha, ještě záložku tracklist. Tam bude seznam tracků
   * editovatelný").
   *
   * JEN U AUDIOKNIHY - u reklamy žádné kapitoly nejsou. Rozhoduje o tom totéž
   * pravidlo jako jinde v portálu (lib/reklamniProjekt.ts), ne název projektu.
   * Zatím jen náš tým: je to výrobní podklad, podle kterého se pojmenují
   * finální soubory.
   */
  if (isInternalRole(session.user.role) && !(await jeReklamaProjekt(caflouProjectId))) {
    tabs.push({
      key: 'tracklist',
      label: prelozit(jazyk, 'projekt.zalozka.tracklist'),
      content: await (async () => {
        const tracky = await nactiTracklist(caflouProjectId);
        /**
         * VÝZVA KLIENTOVI NA TRACKLIST (19. 11. 2026) - jen u firem, které
         * tracklisty dodávají. Automaticky jde jedna výzva na hudbu
         * i tracklist; tohle je ruční tlačítko jen na tracklist.
         */
        const stav = (company as { tracklistOdKlienta?: boolean } | null)?.tracklistOdKlienta
          ? await stavVyzvy(caflouProjectId)
          : null;
        return (
          <div className="flex flex-col gap-4">
            {stav && (
              <VyzvaTracklistu
                caflouProjectId={caflouProjectId}
                vyzva={stav}
                maTracklist={tracky.length > 0}
              />
            )}
            <Tracklist
              caflouProjectId={caflouProjectId}
              nazevProjektu={metaPoSync?.name || project?.name || ''}
              pocatecni={tracky}
              zTextu={await generovaniZTextuPovoleno(caflouProjectId)}
              // Část do názvu stopy jen tam, kde ji klient chce (16. 12. 2026).
              castDoNazvuStopy={await castPatriDoNazvuStopy(caflouProjectId)}
            />
          </div>
        );
      })(),
    });
  }

  /**
   * KLIENT SI HUDBU A TRACKLIST VKLÁDÁ NA VLASTNÍ STRÁNCE (20. 11. 2026:
   * „klientka Veronika z Melvil nemůže vložit nebo upravovat tu hudbu
   * u projektu"). Do detailu projektu se klient vůbec nedostane - stránka
   * pouští jen interní účty - takže záložka tady by pro něj byla neviditelná.
   * Jeho místo je /hudba-tracklist.
   */

  /**
   * HUDBA (zadání 16. 10. 2026: „potřebuju u projektů mít kartu, kde budu
   * vkládat hudbu, kterou vyberu pro daný projekt").
   *
   * JEN NÁŠ TÝM (rozhodnuto 16. 10. 2026) - klient o kartě neví, stejně jako
   * o natáčecím plánu. Soubory leží v Dropboxu, ne v portálu: jeden WAV má
   * kolem padesáti megabajtů a přes Vercel by neprošel (viz lib/dropbox.ts).
   *
   * A U TYPŮ, KDE SE HUDBA NEŘEŠÍ, ZÁLOŽKA NENÍ (zadání 2. 11. 2026: „když je
   * to Náběr audioknihy jako u Umění vydávat peníze, tak hudbu neřešíme, ani
   * ji nedodává klient"). Prázdná karta s výzvou klientovi je u náběru jen
   * návod, jak udělat chybu. Rozhoduje příznak u položky ceníku
   * (PriceListItem.bezHudby), ne název typu v kódu.
   */
  if (isInternalRole(session.user.role) && !(await jeTypBezHudby(meta?.projectType))) {
    /**
     * SÉRIE SE SROVNÁ SAMA (17. 10. 2026: „melo by to fungovat tak, ze kdyz to
     * vlozim k jedne knize a je soucasti, tak se to ukaze u knih v cele
     * serii"). Srovnává se to na obě strany - co má díl navíc, jde do série,
     * co má série navíc, se doplní dílu.
     *
     * ČEKÁ SE NA TO. Dřív to běželo na pozadí a hudba se objevila až při
     * druhém otevření karty, což vypadalo, že to nefunguje. Když je všechno
     * v pořádku, jsou to dva rychlé dotazy.
     */
    if (meta?.serie) {
      await srovnejSerii({
        caflouProjectId,
        serie: meta.serie,
        companyId: meta.companyId ?? null,
        pridalId: session.user.id,
      }).catch(() => 0);
    }

    tabs.push({
      key: 'hudba',
      label: prelozit(jazyk, 'projekt.zalozka.hudba'),
      content: (
        <HudbaSekce
          caflouProjectId={caflouProjectId}
          pocatecni={await nactiHudbu(caflouProjectId)}
          dropboxNastaven={dropboxNastaven()}
          /* Hudbu u téhle firmy vybírá klient (17. 10. 2026) - karta pak
             místo vkládání ukazuje, jak je na tom výzva. */
          hudbuDodavaKlient={firmaDodavaHudbu(company)}
          vyzvaPujdeSama={vyzvaPujdeSama(company, meta?.createdAt)}
          vyzva={firmaDodavaHudbu(company) ? await stavVyzvy(caflouProjectId) : null}
        />
      ),
    });
  }

  /**
   * TAGY FINÁLNÍ NAHRÁVKY (zadání 14. 10. 2026: „potřebuju nějak pořešit to,
   * abychom mohli finální nahrávku otagovat. Mělo by to fungovat u Albatrosu
   * jen zatím").
   *
   * Záložka je JEN NÁŠ TÝM a jen u firem, které to mají zapnuté v Administraci
   * → Firmy. Je to výrobní krok těsně před předáním - klientovi by k ničemu
   * nebyla a u ostatních firem by to byla jen záložka navíc.
   */
  if (isInternalRole(session.user.role) && (await tagovaniPovoleno(caflouProjectId))) {
    const tagy = await nactiTagy(caflouProjectId);
    tabs.push({
      key: 'tagy',
      label: prelozit(jazyk, 'projekt.zalozka.tagy'),
      content: (
        <TagySekce
          caflouProjectId={caflouProjectId}
          tracklist={await nactiTracklist(caflouProjectId)}
          pocatecni={tagy}
        />
      ),
    });
  }

  // NATACECÍ PROTOKOL MA VLASTNI ZALOZKU (zadani 13. 9. 2026: „Natacecí
  // protokol presunme do zvlastni zalozky a nechme i v detailu u toho herce
  // jen odznak"). Drive visel pod hercem v prehledu projektu a u delsiho
  // nataceni odtlacil vsechno ostatni dolu.
  //
  // Zalozka je i kdyz je protokol prazdny - tam se clovek docte, ze se strany
  // beru z chatu. Kdyby se schovavala, vypadalo by to jako chybejici funkce.
  if (isInternalRole(session.user.role)) {
    tabs.push({
      key: 'protokol',
      label: prelozit(jazyk, 'projekt.zalozka.protokol'),
      count: zaznamyNatoceni.length,
      content: <ProtokolNataceni zaznamy={zaznamyNatoceni} jazyk={jazyk} />,
    });
  }
  /**
   * POZNÁMKY (zadání 23. 9. 2026: „udělal bych u projektu taky v detailu
   * Poznámky, kde se bude dát vložit poznámka. Primárně bych tam propisoval
   * i poznámky z objednávek. Vidíme jen Žůžo-labůžo a produkce").
   *
   * Zvukaři se záložka vůbec neukáže - má detail projektu ke čtení a tohle
   * jsou naše vnitřní věci. Poznámka z objednávky se do seznamu čte rovnou
   * z objednávky, takže je i u zakázek přijatých dřív.
   */
  if (canEdit) {
    const poznamky = await nactiPoznamkyProjektu(caflouProjectId);
    tabs.push({
      key: 'poznamky',
      label: prelozit(jazyk, 'projekt.zalozka.poznamky'),
      count: poznamky.length,
      content: (
        <PoznamkyProjektu
          caflouProjectId={caflouProjectId}
          pocatecni={poznamky}
          jaId={session.user.id}
          jsemAdmin={session.user.role === 'ADMIN'}
        />
      ),
    });
  }
  // Historie je jen pro nas - klient se na detail projektu stejne nedostane,
  // ale zvukar ano a jemu se ukazuje ke cteni jako zbytek detailu.
  if (isInternalRole(session.user.role)) {
    tabs.push({
      key: 'historie',
      label: prelozit(jazyk, 'projekt.zalozka.historie'),
      count: historie.length,
      content: <HistorieProjektu udalosti={historie} jazyk={jazyk} />,
    });
  }
  // DOKLADY ZUSTAVAJI JEN ZUZO-LABUZO (zadani 16. 9. 2026: „nemela by videt
  // doklady jako nabidky a faktury"). Produkce ma o zalozku vys rozpocet, ale
  // seznam nabidek, faktur, vydaju a smluv se ji tu neukaze - a odkazy z nej
  // vedou do /admin, kam ji middleware stejne nepusti.
  if (showDocuments) {
    tabs.push({
      key: 'doklady',
      label: prelozit(jazyk, 'projekt.zalozka.doklady'),
      count: offerRows.length + invoiceRows.length + expenseRows.length + contractRows.length,
      content: doklady,
    });
  }

  /**
   * STAV PŘEPOSLECHU DO HLAVIČKY (zadání 25. 9. 2026). Čte se stejnou funkcí
   * jako přehled projektů, takže sluchátka na obou místech říkají totéž -
   * a nemusí se kvůli tomu otevírat záložka Přeposlech.
   */
  const stavPreposlechu = isInternalRole(session.user.role)
    ? (await nactiPreposlechPrehled([caflouProjectId])).get(caflouProjectId) ?? null
    : null;

  // Detail je citaci a formularova stranka, ne tabulka - proto je omezeny
  // sirkou a vycentrovany (zadani 10. 9. 2026: "zbytecne dlouhe radky, kdyz
  // tam nic neni"). Seznam projektu zustava na celou obrazovku.
  return (
    <section className="flex flex-col gap-6 w-full max-w-[1180px] mx-auto">
      <div>
        <Link href="/projekty" className="text-muted text-sm font-heading no-underline">
          {prelozit(jazyk, 'projekt.zpetNaProjekty')}
        </Link>
        <div className="flex items-center gap-4 flex-wrap mt-2">
          <NazevProjektu
            caflouProjectId={caflouProjectId}
            nazev={
              metaPoSync?.name ||
              project?.name ||
              prelozitS(jazyk, 'projekt.zaloha.nazev', { id: caflouProjectId })
            }
            serie={metaPoSync?.serie ?? null}
            serieDil={metaPoSync?.serieDil ?? null}
            navrhySerii={serieFirmy.navrhy}
            muzeMenit={canEdit}
          />
          {/* Stav z portalu ma prednost - od 10. 9. 2026 ho prehazuje clovek. */}
          {project && (
            <StatusPill
              finished={meta?.statusName ? meta.finished : project.finished}
              statusName={meta?.statusName ?? project.statusName}
              jazyk={jazyk}
            />
          )}
          {/* Jak daleko je přeposlech (25. 9. 2026) - sluchátka rovnou
              v hlavičce, ať se kvůli tomu nemusí otevírat záložka. */}
          {isInternalRole(session.user.role) && (
            <OdznakPreposlechu stav={stavPreposlechu} varianta="odznak" />
          )}
          {/* Zakazka z objednavky na webu (zadani 18. 9. 2026). */}
          {objednavkaZWebu && <ZnackaZWebu objednanoAt={objednavkaZWebu.createdAt} />}
          {/* Nabídka u reklamy - značka jen pro toho, kdo ji má zapnutou. */}
          {/* Nabídka / faktura u zakázky (25. 9. 2026) - jen pro ty dva. */}
          <ZnackyDokladu doklady={dokladyZakazky} velikost={17} dvojklik jazyk={jazyk} />
          {vidiNabidku && (
            <NabidkaStav
              caflouProjectId={caflouProjectId}
              stav={metaPoSync?.nabidkaStav ?? null}
              muzeMenit={canEdit}
              zDokladu={nabidkaZDokladu}
            />
          )}
        </div>
        {company && <p className="text-muted text-sm font-body mt-1">{company.name}</p>}
        {/* Text z objednávky - odkaz a stav kopie na Disku (22. 9. 2026). */}
        {objednavkaZWebu?.attachmentUrl && isInternalRole(session.user.role) && (
          <div className="mt-1">
            <PrilohaObjednavky
              orderId={objednavkaZWebu.id}
              nazev={objednavkaZWebu.attachmentName || prelozit(jazyk, 'projekt.priloha')}
              naDisku={Boolean(objednavkaZWebu.diskPrilohaId)}
              chyba={objednavkaZWebu.diskPrilohaChyba}
              muzeZkusit={canEdit}
            />
          </div>
        )}
        {/* Další přílohy objednávky (16. 10. 2026) - jen odkazy, stav na
            Disku se hlídá u hlavní přílohy (viz lib/prilohaObjednavkyServer.ts). */}
        {objednavkaZWebu && objednavkaZWebu.dalsiPrilohy.length > 0 && isInternalRole(session.user.role) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            {objednavkaZWebu.dalsiPrilohy.map((priloha) => (
              <a
                key={priloha.id}
                href={`/api/orders/${objednavkaZWebu.id}/priloha?p=${priloha.id}`}
                target="_blank"
                rel="noopener"
                className="text-sm font-body text-brand-purple hover:underline"
              >
                {priloha.nazev}
              </a>
            ))}
          </div>
        )}
      </div>

      {/* KDE PROJEKT STOJÍ (zadání 29. 11. 2026: „grafický přehled… po bodech
          nějakou horizontální mapu - progres"). Nad záložkami, ať je to první,
          co je po hlavičce vidět. */}
      <MapaPrubehu body={bodyMapy} procent={hotovoProcent(bodyMapy)} vlastni={firmaMaVlastni} />

      <ProjectTabs tabs={tabs} />
    </section>
  );
}

/**
 * Herci projektu v pořadí: hlavní první.
 *
 * Vazba mezi projektem a herci pořadí sama nedrží — drží ho sloupec
 * `actorUserId` (hlavní herec). Ostatní jdou za ním tak, jak přijdou.
 */
function seradHerce(herci: { id: string }[], hlavni: string | null): string[] {
  const ids = herci.map((h) => h.id);
  if (!hlavni || !ids.includes(hlavni)) return ids;
  return [hlavni, ...ids.filter((id) => id !== hlavni)];
}

/**
 * Datum z databáze do políčka ve formuláři: „RRRR-MM-DD", nebo prázdno.
 *
 * Schválně přes ISO, ne přes lokální formátování - data se ukládají jako
 * půlnoc UTC a `getDate()` by v západním pásmu vrátilo den předtím.
 */
function naDatumPole(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : '';
}
