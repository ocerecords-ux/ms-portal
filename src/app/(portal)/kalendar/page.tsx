import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { canManageCalendar, canViewCalendar } from '@/lib/roles';
import { spravovanaStudia, spravujeNeco } from '@/lib/spravaKalendare';
import { loadOccupancy, loadStudios, releaseExpiredHolds } from '@/lib/calendarServer';
import { loadInternalProjects } from '@/lib/projektySeznamServer';
import {
  BLOCK_KIND_LABELS,
  addDays,
  startOfMonth,
  startOfWeek,
  utcParts,
  zonedToUtc,
  ZADNE_STUDIO,
  SOLO_MIMO,
  type CalendarView,
} from '@/lib/calendar';
import { CalendarBrowser, type CalendarEvent, type CalendarDay } from './CalendarBrowser';
import { NabidkyKPotvrzeni } from './NabidkyKPotvrzeni';
import { nabidkyKPotvrzeni } from '@/lib/nabidkyNaPotvrzeni';
import { KALENDAR_MIMO, KALENDAR_PORADY, KALENDAR_SCHUZKY } from '@/lib/vychoziKalendare';
import { bezTitulu } from '@/lib/jmena';
import { nactiRozliseniHercu } from '@/lib/rozliseniHercu';
import { INTERNAL_ROLES } from '@/lib/roles';
import type { NepritomnostVKalendari } from '@/lib/nepritomnost';
import { SOLO_PORADY } from '@/lib/porady';
import { SOLO_MOJE, SOLO_NATACENI, SOLO_STRIH } from '@/lib/calendar';
import { nactiPorady } from '@/lib/poradyServer';
import { SOLO_SCHUZKY } from '@/lib/porady';
import { najdiPrvniFrekvence, oznacRezii } from '@/lib/rezieOnlineServer';
import { nactiReziseryKlientu, prijdeRezieKlienta } from '@/lib/rezieKlientaServer';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';

/**
 * Kalendář studií (zadani 8. 9. 2026, upraveno 9. 9. 2026). Den / týden /
 * měsíc, a nově se dají studia PROLNOUT — každé má svou barvu a jde
 * zaškrtnout, která jsou vidět.
 *
 * Vidí ho tým Mediaspace: Produkce a Žůžo-labůžo i zapisují, zvukař jen čte.
 * Herec má vlastní, užší pohled (/moje-terminy) — sem nesmí.
 */
export const dynamic = 'force-dynamic';

function parseView(value?: string): CalendarView {
  return value === 'den' || value === 'mesic' ? value : 'tyden';
}

function parseDate(value?: string): Date {
  if (value) {
    const d = new Date(`${value}T12:00:00.000Z`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}

export default async function KalendarPage({
  searchParams,
}: {
  searchParams: {
    studia?: string;
    studio?: string;
    pohled?: string;
    datum?: string;
    /** „0" = kalendář Mimo studio je vypnutý (zadání 19. 9. 2026). */
    nepritomnost?: string;
    /**
     * Prozatímní sólo jednoho kalendáře (zadání 20. 9. 2026): id studia nebo
     * „mimo". `studia` a `nepritomnost` zůstávají netknuté, takže odebráním
     * `solo` se vrátí zaškrtnutí, jaké bylo před kliknutím.
     */
    solo?: string;
    /** Klouzavý týden (19. 11. 2026) - „1" = týden začíná vybraným dnem. */
    klouzavy?: string;
    /** „0" = kalendář Porady je vypnutý (zadání 21. 9. 2026). */
    porady?: string;
    /** „0" = kalendář Další schůzky je vypnutý (zadání 23. 9. 2026). */
    schuzky?: string;
  };
}) {
  const session = await getServerSession(authOptions);
  if (!session || !canViewCalendar(session.user.role)) redirect('/projekty');

  const jazyk = nactiJazyk();

  // Termíny, které herec vybral a produkce je včas nepotvrdila, se vrací do
  // nabídky. Vercel nemá nic, co by běželo samo, tak se to dělá tady.
  //
  // Úklid a načtení studií spolu nesouvisí, takže běží najednou (zpráva
  // 9. 9. 2026 o zpomaleném webu). Dřív se čekalo nejdřív na úklid a teprve
  // pak na studia - dvě kolečka do databáze za sebou tam, kde stačí jedno.
  const [, studios, ja] = await Promise.all([
    releaseExpiredHolds(),
    loadStudios(),
    /**
     * VLASTNÍ VÝCHOZÍ ZAPNUTÍ KALENDÁŘŮ (zadání Helči, 15. 10. 2026: „prosím
     * o možnost nastavit si výchozí zapnutí kalendářů"). Čte se jen to, co
     * svítí, když v adrese nic není - sdílený odkaz s parametry má přednost.
     */
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        vychoziKalendare: true,
        vychoziKalendareNastaveno: true,
        // Hvězdička si od 30. 11. 2026 pamatuje celý pohled, ne jen kalendáře.
        vychoziKalendarPohled: true,
        vychoziKalendarKlouzavy: true,
        vychoziKalendarSolo: true,
      },
    }),
  ]);
  if (studios.length === 0) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="hidden sm:block font-display text-3xl sm:text-4xl text-ink m-0">
          {prelozit(jazyk, 'kalendarStranka.nadpis')}
        </h1>
        <p className="text-sm font-body text-muted m-0">{prelozit(jazyk, 'kalendarStranka.zadneStudio')}</p>
      </section>
    );
  }

  // Vybraná studia: seznam v adrese, jinak všechna. `studio` je stará podoba
  // odkazu s jedním studiem - ať fungují uložené odkazy dál.
  const parametrStudii = (searchParams?.studia ?? searchParams?.studio ?? '').trim();
  const zAdresy = parametrStudii
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const vybrana = studios.filter((s) => zAdresy.includes(s.id));
  // Značka „zadne" = všechna studia zhasnutá, v kalendáři zbyl jen Mimo
  // studio (klik na jeho název, 20. 9. 2026). Prázdný parametr dál znamená
  // „všechna studia", aby zkrácené odkazy fungovaly jako dřív.
  /**
   * Vlastní výchozí zapnutí se použije jen tam, kde adresa mlčí. Každý
   * kalendář se rozhoduje zvlášť: v odkazu bývá jen `studia`, a kdyby tím
   * zmizely Porady, přišel by člověk o schůzky, aniž by na ně sáhl.
   */
  const vychozi = ja?.vychoziKalendareNastaveno ? new Set(ja.vychoziKalendare) : null;
  const vychoziStudia = vychozi ? studios.filter((s) => vychozi.has(s.id)) : null;

  const puvodni =
    parametrStudii === ZADNE_STUDIO
      ? []
      : vybrana.length > 0
        ? vybrana
        : (vychoziStudia ?? studios);
  const puvodniNepritomnost =
    searchParams?.nepritomnost !== undefined
      ? searchParams.nepritomnost !== '0'
      : (vychozi?.has(KALENDAR_MIMO) ?? true);

  // SÓLO (20. 9. 2026) - dočasně svítí jen jeden kalendář, původní výběr
  // zůstává v adrese a vrátí se, jakmile sólo zmizí.
  /**
   * POHLED, KLOUZAVÝ TÝDEN A FILTR SI TAKY PAMATUJE HVĚZDIČKA (zadání
   * 30. 11. 2026: „ať tou hvězdičkou v kalendáři bere ohled na všechna
   * nastavení i na filtry atd"). Odkaz s parametrem má dál přednost -
   * sdílený odkaz musí všem ukázat totéž.
   */
  const klouzavy =
    searchParams?.klouzavy !== undefined
      ? searchParams.klouzavy === '1'
      : Boolean(ja?.vychoziKalendareNastaveno && ja.vychoziKalendarKlouzavy);
  const soloZAdresy = (
    searchParams?.solo !== undefined
      ? searchParams.solo
      : (ja?.vychoziKalendareNastaveno ? ja.vychoziKalendarSolo : null) ?? ''
  ).trim();
  const soloStudio = studios.find((s) => s.id === soloZAdresy) ?? null;
  const soloMimo = soloZAdresy === SOLO_MIMO;
  const soloPorady = soloZAdresy === SOLO_PORADY;
  const soloSchuzky = soloZAdresy === SOLO_SCHUZKY;
  // JEN MOJE (zadání 22. 9. 2026: „ikona, na kterou když kliknou, tak se jim
  // zobrazí jen jejich události v kalendáři. Fungovat by to mělo jako sólo").
  // Svítí všechna studia, Mimo studio i Porady, ale jen to, kde je přihlášený
  // zvukař nebo herec (a jeho vlastní nepřítomnost).
  const soloMoje = soloZAdresy === SOLO_MOJE;
  /**
   * JEN NATÁČENÍ / JEN STŘIHY (19. 11. 2026, připomínka Petera 18. 11.: „na
   * dlhodobé plánovanie dopredu by som potreboval v kalendári vedieť
   * vyfiltrovať zvlášť natáčanie a zvlášť strihy").
   *
   * Na rozdíl od sóla jednoho studia tu zůstanou VŠECHNA studia - smysl je
   * vidět jeden druh práce napříč pobočkami, ne jednu pobočku.
   */
  const soloNataceni = soloZAdresy === SOLO_NATACENI;
  const soloStrih = soloZAdresy === SOLO_STRIH;
  const solo = soloStudio
    ? soloStudio.id
    : soloMimo
      ? SOLO_MIMO
      : soloPorady
        ? SOLO_PORADY
        : soloSchuzky
          ? SOLO_SCHUZKY
          : soloMoje
            ? SOLO_MOJE
            : soloNataceni
              ? SOLO_NATACENI
              : soloStrih
                ? SOLO_STRIH
                : '';
  const puvodniPorady =
    searchParams?.porady !== undefined
      ? searchParams.porady !== '0'
      : (vychozi?.has(KALENDAR_PORADY) ?? true);
  const puvodniSchuzky =
    searchParams?.schuzky !== undefined
      ? searchParams.schuzky !== '0'
      : (vychozi?.has(KALENDAR_SCHUZKY) ?? true);

  const aktivni =
    soloMoje || soloNataceni || soloStrih
      ? studios
      : solo
        ? soloStudio
          ? [soloStudio]
          : []
        : puvodni;
  // Mřížka (pásmo a otevírací doba) se musí o něco opřít i bez studií.
  const mrizkaPodle = aktivni[0] ?? puvodni[0] ?? studios[0];

  const view = parseView(
    searchParams?.pohled ??
      (ja?.vychoziKalendareNastaveno ? ja.vychoziKalendarPohled ?? undefined : undefined),
  );
  const anchor = parseDate(searchParams?.datum);
  // Mřížka se kreslí v pásmu prvního vybraného studia; u víc studií naráz se
  // musí zvolit jedno, jinak by sloupce nesouhlasily.
  const tz = mrizkaPodle.timezone;

  const anchorParts = utcParts(anchor, tz);
  const anchorLocal = new Date(anchorParts.year, anchorParts.month - 1, anchorParts.day);

  /**
   * JEDEN DLOUHÝ PÁS (zadání 20. 9. 2026: „chci to posouvat, jako by to byl
   * jeden dlouhý pás").
   *
   * Kalendář se neposouvá po stránkách - vedle sebe leží TŘI období
   * (předchozí, zobrazené, následující) a rolují se jako jeden pruh. Proto se
   * ze serveru posílají všechna tři: kdyby se soused načítal až po švihnutí,
   * pás by měl na kraji díru.
   */
  function dnyObdobi(prvni: Date, pocet: number, mesicPodle: Date): CalendarDay[] {
    const vysledek: CalendarDay[] = [];
    for (let i = 0; i < pocet; i++) {
      const d = addDays(prvni, i);
      const start = zonedToUtc(d.getFullYear(), d.getMonth() + 1, d.getDate(), 0, tz);
      const end = zonedToUtc(d.getFullYear(), d.getMonth() + 1, d.getDate() + 1, 0, tz);
      const weekday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getDay();
      // Pracovní doba se bere z prvního studia - u prolnutých kalendářů je to
      // jen vodítko, ne zákaz.
      const pravidlo = mrizkaPodle.hours.find((h) => h.weekday === weekday);
      vysledek.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        startIso: start.toISOString(),
        endIso: end.toISOString(),
        // „Patří do měsíce" se u každého pásu měří k JEHO měsíci, ne
        // k zobrazenému - jinak by sousední měsíc byl celý zašedlý.
        inMonth: d.getMonth() === mesicPodle.getMonth() && d.getFullYear() === mesicPodle.getFullYear(),
        byArrangement: pravidlo?.byArrangement ?? false,
        openFrom: pravidlo?.startMinutes ?? null,
        openTo: pravidlo?.endMinutes ?? null,
      });
    }
    return vysledek;
  }

  /** Začátek období, které je o `posun` dál (-1 dozadu, +1 dopředu). */
  function obdobi(posun: number): { prvni: Date; pocet: number; mesic: Date } {
    if (view === 'den') {
      const d = addDays(anchorLocal, posun);
      return { prvni: d, pocet: 1, mesic: d };
    }
    if (view === 'tyden') {
      /**
       * KLOUZAVÝ TÝDEN (zadání 19. 11. 2026: „aby se mi prolínaly týdny.
       * Čtvrtek 19. 11. a zároveň bych viděl část dalšího týdne do středy
       * 25. 11."). Sedm dní od vybraného dne, posun po jednom dni; běžný
       * režim zůstává ten druhý - týden od pondělí a posun po týdnech.
       */
      /**
       * KLOUZAVÝ TÝDEN = DLOUHÝ PÁS DNÍ (upřesnění 19. 11. 2026: „ať zůstane
       * tam, kde si ho zastavím posunutím myši").
       *
       * Místo sedmi dní se vykreslí jednadvacet a mřížka je trojnásobně
       * široká, takže na obrazovce je pořád týden - ale rolování je plynulé
       * a zastaví se, kde ho člověk pustí, bez dorovnávání na celé týdny.
       * Pás období pak listuje po třech týdnech.
       */
      if (klouzavy) {
        const d = addDays(anchorLocal, -7 + 21 * posun);
        return { prvni: d, pocet: 21, mesic: d };
      }
      const d = addDays(startOfWeek(anchorLocal), 7 * posun);
      return { prvni: d, pocet: 7, mesic: d };
    }
    const m = new Date(anchorLocal.getFullYear(), anchorLocal.getMonth() + posun, 1);
    // šest týdnů, ať měsíc vždycky vyjde celý
    return { prvni: startOfWeek(startOfMonth(m)), pocet: 42, mesic: m };
  }

  const panely = [-1, 0, 1].map((posun) => {
    const o = obdobi(posun);
    const dny = dnyObdobi(o.prvni, o.pocet, o.mesic);
    return { klic: dny[0].key, days: dny };
  });
  const days = panely[1].days;

  // Rozsah dat pokrývá celý pás, ne jen prostřední období.
  const from = new Date(panely[0].days[0].startIso);
  const to = new Date(panely[2].days[panely[2].days.length - 1].endIso);

  // NABÍDNUTÁ MÍSTA SE V KALENDÁŘI NEUKAZUJÍ (19. 9. 2026: „nejdou mi upravit
  // ani smazat"). Od chvíle, kdy se nabídka skládá sama ze VŠECH volných míst,
  // by kalendář zaplnily desítky bloků „Nabídnuto" - nejsou to rezervace,
  // studio nezabírají a upravit ani smazat nejdou (obnova nabídky by je
  // vrátila). V kalendáři je jen to, co opravdu platí: termín, který si herec
  // vybral (drženo), a potvrzená frekvence - ty jdou dvojklikem upravit.
  const occupancy = await loadOccupancy(aktivni.map((s) => s.id), from, to);

  /**
   * Nabídka do ručně zapsané události (zadání 14. 9. 2026) - projekt, herec
   * a zvukař. Načítá se jen tomu, kdo do kalendáře smí psát; zvukař ho jen
   * čte, takže by tahal seznamy, se kterými nic neudělá.
   */
  // Produkce všude, vedoucí pobočky ve svých studiích (22. 9. 2026).
  const sprava = await spravovanaStudia(session.user.id, session.user.role);
  const muzeZapisovat = spravujeNeco(sprava);
  const [projektyProUdalost, lideProUdalost] = muzeZapisovat
    ? await Promise.all([
        loadInternalProjects()
          .then(({ projects }) =>
            projects
              .map((p) => ({
                id: String(p.id),
                // V nabídce firma zůstává (odliší dva stejné názvy), do popisku
                // události jde jen `nazev` - viz popisUdalosti.
                label: p.companyName ? `${p.name} — ${p.companyName}` : p.name,
                nazev: p.name,
                dokonceny: p.finished,
              }))
              .sort((a, b) => a.label.localeCompare(b.label, 'cs')),
          )
          .catch(() => []),
        prisma.user
          .findMany({
            // „Může být i zvukař" (22. 9. 2026) - např. Peter Dratva.
            where: { active: true, OR: [{ role: { in: ['HEREC', 'ZVUKAR'] } }, { takyZvukar: true }] },
            // Studia zvukare (zadani 20. 9. 2026) - podle nich se v nabidce
            // radi nejdriv ti, kteri v tom studiu toci.
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              takyZvukar: true,
              // Kdo stříhá externě, nesedí v žádné místnosti (1. 10. 2026).
              strihaExterne: true,
              zvukarStudia: { select: { id: true } },
            },
            orderBy: [{ name: 'asc' }],
          })
          .catch(() => []),
      ])
    : [[], []];

  // Tituly pred a za jmenem se u hercu nevypisuji (zadani 15. 9. 2026).
  // Soujmenovci se v nabídce rozliší městem (9. 10. 2026) - jinak nejde
  // poznat, kterého Ondřeje Nováka do události zapisuji.
  const rozlis = await nactiRozliseniHercu();
  const herci = lideProUdalost
    .filter((u) => u.role === 'HEREC')
    .map((u) => ({ id: u.id, label: rozlis(u.id, bezTitulu(u.name) || u.email) }));
  const zvukari = lideProUdalost
    .filter((u) => u.role === 'ZVUKAR' || u.takyZvukar)
    /**
     * KDO SE NABÍZÍ VŠUDE (opraveno 1. 10. 2026: „a proč Matěj Suk nejde
     * zapsat do kalendáře?", upřesněno 29. 10. 2026).
     *
     * Do 1. 10. 2026 platilo „všude" jen pro toho, kdo NENÍ v roli zvukař
     * (Peter Dratva). Zvukař bez zaškrtnutého studia tím vypadl ze všech
     * studií naráz a nešel vybrat nikde - což potkalo Matěje Suka, který
     * stříhá externě a v žádné místnosti nesedí.
     *
     * Rozhoduje tedy jediná věc: PRÁZDNÝ SEZNAM STUDIÍ. Žádné zaškrtnuté
     * studio znamená „nikam ho to neváže", ne „nikam nepatří".
     *
     * `strihaExterne` sem 29. 10. 2026 přestalo mluvit („v Brně I se objevuje
     * v kalendáři Matěj Suk, i když má zaškrtlou jen Prahu"). Přebíjelo to
     * zaškrtnutá studia, takže kdo stříhá externě, lezl do nabídky i tam, kam
     * ho nikdo nepustil. Externí střih znamená „nezabírá místnost" - a to se
     * řeší jinde (letadlo u události a konflikty studia), ne tím, kam ho jde
     * zapsat. Kdo má mít Brno, dostane v kartě zaškrtnuté Brno.
     */
    .map((u) => ({
      id: u.id,
      label: u.name || u.email,
      studia: u.zvukarStudia.map((s) => s.id),
      vsude: u.zvukarStudia.length === 0,
    }));

  /**
   * KALENDÁŘ MIMO STUDIO (zadání 19. 9. 2026). Vlastní kalendář vedle
   * studií - dá se zapnout a vypnout stejně jako studio, ve výchozím stavu
   * je vidět: při plánování natáčení je to přesně to, co člověk potřebuje
   * vědět, kdo zrovna není.
   *
   * Načítá se všechno, co do zobrazeného rozsahu aspoň zasahuje - i dovolená,
   * která začala minulý týden a končí ve středu.
   */
  const ukazNepritomnost = solo ? soloMimo || soloMoje : puvodniNepritomnost;
  // PORADY (21. 9. 2026) - jen ty, na které je přihlášený pozvaný.
  const ukazPorady = solo ? soloPorady || soloMoje : puvodniPorady;
  /**
   * DALŠÍ SCHŮZKY (zadání 23. 9. 2026) - od 8. 10. 2026 JEN SVÉ. Do té doby
   * viděla produkce a admini všechny schůzky; teď nactiPorady vrací jen ty,
   * u kterých je člověk účastníkem, takže se štítek může nabídnout komukoliv -
   * i zvukaři, kterého produkce na schůzku pozvala. Zakládat a měnit je dál
   * smí jen produkce (`muzeSchuzky` níže).
   */
  const spravceKalendare = canManageCalendar(session.user.role);
  const ukazSchuzky = solo ? soloSchuzky || soloMoje : puvodniSchuzky;

  // Oba kalendáře čte jeden dotaz - rozdělí se až tady podle druhu.
  const vsechnyPorady =
    ukazPorady || ukazSchuzky
      ? await nactiPorady(session.user.id, from, to)
      : [];
  const porady = ukazPorady ? vsechnyPorady.filter((p) => p.druh !== 'SCHUZKA') : [];
  const schuzky = ukazSchuzky ? vsechnyPorady.filter((p) => p.druh === 'SCHUZKA') : [];
  const [radkyNepritomnosti, lidiTymu] = await Promise.all([
    ukazNepritomnost
      ? prisma.nepritomnost
          .findMany({
            where: { start: { lt: to }, end: { gt: from }, ...(soloMoje ? { userId: session.user.id } : {}) },
            orderBy: [{ start: 'asc' }, { jmeno: 'asc' }],
          })
          .catch(() => [])
      : Promise.resolve([]),
    // Z koho se v okně Mimo studio vybírá - pro všechny (19. 9. 2026).
    prisma.user
      .findMany({
        where: { active: true, role: { in: INTERNAL_ROLES } },
        select: { id: true, name: true, email: true },
        orderBy: [{ name: 'asc' }],
      })
      .catch(() => []),
  ]);
  const nepritomnosti: NepritomnostVKalendari[] = radkyNepritomnosti.map((n) => ({
    id: n.id,
    userId: n.userId,
    jmeno: n.jmeno,
    druh: n.druh,
    celyDen: n.celyDen,
    start: n.start.toISOString(),
    end: n.end.toISOString(),
    poznamka: n.poznamka,
    muzeUpravit:
      spravceKalendare || n.userId === session.user.id || n.zapsalId === session.user.id,
  }));

  const barvaStudia = new Map(studios.map((s) => [s.id, s.color]));
  /**
   * Odkaz na videohovor studia (23. 9. 2026) - u události s režií na dálku
   * se z něj v kalendáři stane ikonka, na kterou se dá kliknout.
   */
  const odkazHovoru = new Map(studios.map((s) => [s.id, s.hovorOdkaz ?? null]));
  const nazevStudia = new Map(studios.map((s) => [s.id, s.shortName]));

  /**
   * REŽIE ONLINE (zadání 23. 9. 2026) - ikona u první frekvence každého herce
   * na projektu. Počítá se z kalendáře, ruční výjimka u události má přednost.
   *
   * Počítá se z CELÉHO kalendáře, ne až z vyfiltrovaného (12. 10. 2026):
   * „první frekvence" se pozná jen vůči ostatním událostem, a v sólo režimu
   * se podle ní teprve rozhoduje, co se má ukázat.
   */
  const proRezii = [
    ...occupancy.slots.map((s) => ({
      id: s.id,
      caflouProjectId: s.caflouProjectId,
      actorUserId: s.actorUserId,
      actorName: s.actorName,
      rezieOnline: s.rezieOnline,
    })),
    ...occupancy.blocks
      .filter((b) => b.kind === 'NATACENI' || b.kind === 'CASTING')
      .map((b) => ({
        id: b.id,
        caflouProjectId: b.caflouProjectId,
        actorUserId: b.actorUserId,
        actorName: b.actorName,
        rezieOnline: b.rezieOnline,
        // Casting má režii pokaždé (23. 9. 2026), natáčení jen to první.
        vzdy: b.kind === 'CASTING',
      })),
  ];
  /**
   * První frekvence se počítají JEDNOU a dělí se o ně naše režie na dálku
   * a režie klienta (12. 10. 2026) - je to dotaz přes celou historii
   * kalendáře, nemá smysl ho dělat dvakrát.
   */
  const prvniFrekvence = await najdiPrvniFrekvence(proRezii);
  const sRezii = await oznacRezii(proRezii, prvniFrekvence);

  /**
   * REŽII SI CHODÍ DĚLAT KLIENT (zadání 12. 10. 2026: „u klienta Jan Melvil
   * si chodí režírovat Veronika González první frekvence vždy sama. Takže já
   * u režie na dálku nejsem… My bychom měli vidět v kalendáři jako
   * Režie: Veronika González").
   *
   * U firmy, která to má na kartě nastavené, NEPATŘÍ první frekvence nám:
   * místo našeho telefonu na dálku se u události ukáže jméno toho, kdo
   * přijde od klienta. Ručně zaškrtnutá naše režie (`rezieOnline === true`)
   * zůstává - to je výslovné „jedeme tam taky".
   */
  const reziseriKlientu = await nactiReziseryKlientu(
    [...occupancy.slots, ...occupancy.blocks].map((u) => u.caflouProjectId),
  );
  /** Jméno režiséra od klienta u jednotlivých událostí. */
  const rezieKlientu = new Map<string, string>();
  if (reziseriKlientu.size > 0) {
    for (const u of [...occupancy.slots, ...occupancy.blocks]) {
      const kdo = u.caflouProjectId ? reziseriKlientu.get(u.caflouProjectId) : undefined;
      if (!kdo) continue;
      if (!prijdeRezieKlienta(u.rezieKlienta, prvniFrekvence.has(u.id))) continue;
      rezieKlientu.set(u.id, kdo.jmeno);
      // Naše režie na dálku na takovou frekvenci nechodí, pokud si ji tam
      // někdo výslovně nezaškrtl.
      if (u.rezieOnline !== true) sRezii.delete(u.id);
    }
  }

  /**
   * SÓLO: I REŽIE NA DÁLKU (zadání 12. 10. 2026: „tady bych měl vidět všechny
   * své události i režie, u kterých jsem na dálku").
   *
   * Do teď „moje" znamenalo jen to, kde člověk sedí jako zvukař nebo stí
   * před mikrofonem jako herec. Jenže na první frekvenci se produkce připojuje
   * jako režie - a ta událost ze sóla vypadla, přestože na ní člověk má být.
   *
   * ČÍ REŽIE TO JE, se pozná podle MANAŽERA PROJEKTU - u události samotné se
   * režisér neukládá (je to značka, ne osoba). Projekt bez manažera nikomu
   * do sóla nepřibude.
   */
  const projektySRezii = new Set<string>();
  if (soloMoje) {
    for (const u of [...occupancy.slots, ...occupancy.blocks]) {
      if (sRezii.has(u.id) && u.caflouProjectId) projektySRezii.add(u.caflouProjectId);
    }
  }
  const mojeProjektyRezie = new Set<string>(
    projektySRezii.size > 0
      ? (
          await prisma.projectMeta
            .findMany({
              where: {
                caflouProjectId: { in: Array.from(projektySRezii) },
                managerUserId: session.user.id,
              },
              select: { caflouProjectId: true },
            })
            .catch(() => [] as { caflouProjectId: string }[])
        ).map((p) => p.caflouProjectId)
      : [],
  );

  const jeMoje = (u: {
    id: string;
    zvukarUserId: string | null;
    actorUserId: string | null;
    caflouProjectId: string | null;
  }) =>
    u.zvukarUserId === session.user.id ||
    u.actorUserId === session.user.id ||
    (sRezii.has(u.id) && !!u.caflouProjectId && mojeProjektyRezie.has(u.caflouProjectId));

  /**
   * Sólo na druh práce (19. 11. 2026): termíny z nabídek jsou vždycky
   * natáčení, takže u „jen střihy" vypadnou celé; ručně psané události se
   * poznají podle `kind`.
   */
  const sloty = soloMoje
    ? occupancy.slots.filter(jeMoje)
    : soloStrih
      ? []
      : occupancy.slots;
  const bloky = soloMoje
    ? occupancy.blocks.filter(jeMoje)
    : soloNataceni
      ? occupancy.blocks.filter((b) => b.kind === 'NATACENI')
      : soloStrih
        ? occupancy.blocks.filter((b) => b.kind === 'STRIH')
        : occupancy.blocks;

  /**
   * KDO STŘÍHÁ EXTERNĚ (zadání 23. 9. 2026: „u Matěje by defaultně mohla
   * svítit ikona s letadlem, ať je to jasné. Ale Matěj se píše pod Prahu").
   * Jeho práce se do kalendáře píše pod studio, ale v tom studiu nesedí.
   */
  const externiZvukari = new Set(
    (
      await prisma.user
        .findMany({ where: { strihaExterne: true }, select: { id: true } })
        .catch(() => [])
    ).map((u) => u.id),
  );
  const jeExterni = (zvukarUserId: string | null) =>
    Boolean(zvukarUserId && externiZvukari.has(zvukarUserId));

  const events: CalendarEvent[] = [
    ...sloty.map((s) => ({
      id: s.id,
      kind: 'SLOT' as const,
      studioId: s.studioId,
      studioName: nazevStudia.get(s.studioId) ?? '',
      color: barvaStudia.get(s.studioId) ?? '#7B55FF',
      start: s.start.toISOString(),
      end: s.end.toISOString(),
      state: s.state,
      // Zvukar primo v nadpisu, stejne jako u rucne zapsane udalosti.
      // „ZVUKAŘ:" tu ZŮSTÁVÁ ČESKY schválně (dávka 5): není to jen popisek,
      // ale značka, podle které se řádek pozná jinde v kódu
      // (bezPredponyZvukar v lib/calendar.ts, CalendarBrowser). Přeložit se dá
      // teprve tehdy, až jméno zvukaře půjde do kalendáře vlastním polem.
      title: s.zvukarName ? `${s.label}\nZVUKAŘ: ${s.zvukarName}` : s.label,
      href: `/kalendar/nabidka/${s.requestId}`,
      poznamka: s.note,
      rezie: sRezii.has(s.id),
      rezieRucne: s.rezieOnline,
      rezieKlient: rezieKlientu.get(s.id) ?? null,
      rezieKlientFirmy: reziseriKlientu.get(s.caflouProjectId)?.jmeno ?? null,
      externi: jeExterni(s.zvukarUserId),
      hovorOdkaz: odkazHovoru.get(s.studioId) ?? null,
      udalost: {
        caflouProjectId: s.caflouProjectId,
        projectName: s.projectName,
        actorUserId: s.actorUserId,
        actorName: s.actorName,
        zvukarUserId: s.zvukarUserId,
        zvukarName: s.zvukarName,
      },
    })),
    ...bloky.map((b) => ({
      id: b.id,
      kind: 'BLOCK' as const,
      studioId: b.studioId,
      studioName: nazevStudia.get(b.studioId) ?? '',
      color: barvaStudia.get(b.studioId) ?? '#7B55FF',
      start: b.start.toISOString(),
      end: b.end.toISOString(),
      state: b.kind,
      // Zvukar i herec primo v bubline, stejne jako u frekvence z nabidky
      // (20. 9. 2026: „nejsou tam nikde videt zvukari").
      // Popis převzatých událostí už řádek se zvukařem obsahuje (skládá ho
      // popisUdalosti), takže se nesmí přidat podruhé (20. 9. 2026).
      title: [
        b.actorName && !b.title.includes(b.actorName) ? `${b.title} – ${b.actorName}` : b.title,
        b.zvukarName && !b.title.includes('ZVUKAŘ:') ? `ZVUKAŘ: ${b.zvukarName}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
      subtitle: BLOCK_KIND_LABELS[b.kind] ?? 'Blokace',
      poznamka: b.note,
      rezie: sRezii.has(b.id),
      rezieRucne: b.rezieOnline,
      rezieKlient: rezieKlientu.get(b.id) ?? null,
      rezieKlientFirmy: b.caflouProjectId
        ? (reziseriKlientu.get(b.caflouProjectId)?.jmeno ?? null)
        : null,
      externi: jeExterni(b.zvukarUserId),
      hovorOdkaz: odkazHovoru.get(b.studioId) ?? null,
      // Hosté na natáčení (9. 10. 2026) - v detailu události se ukáže, v kolik
      // se klient připojí a na jaké maily pozvánka šla.
      hoste: b.hoste,
      // Rozepsané údaje pro úpravu události (zadání 14. 9. 2026).
      udalost: {
        caflouProjectId: b.caflouProjectId,
        projectName: b.projectName,
        actorUserId: b.actorUserId,
        actorName: b.actorName,
        zvukarUserId: b.zvukarUserId,
        zvukarName: b.zvukarName,
      },
    })),
  ];

  /**
   * VÝBĚRY HERCŮ, KTERÉ ČEKAJÍ NA NÁS (16. 11. 2026). Červený pruh nad
   * kalendářem - viz lib/nabidkyNaPotvrzeni.ts.
   *
   * JEN TOMU, KDO TERMÍNY HLÍDÁ (19. 11. 2026: „ty červené hlášky ohledně
   * herců nech jen Helčí"). Rozhoduje zaškrtávátko *Dostává výběr termínů* na
   * kartě uživatele - tedy ten, komu o hercově výběru chodí i mail. Ostatním
   * červený pruh přes půl obrazovky jen překážel; potvrdit to stejně nejde
   * odnikud jinud než z nabídky.
   */
  const hlidaTerminy = muzeZapisovat
    ? ((
        await prisma.user
          .findUnique({
            where: { id: session.user.id },
            select: { dostavaVyberTerminu: true },
          })
          .catch(() => null)
      )?.dostavaVyberTerminu ?? false)
    : false;
  const cekajiciNabidky = hlidaTerminy ? await nabidkyKPotvrzeni() : [];

  return (
    <div className="flex flex-col gap-4">
      <NabidkyKPotvrzeni nabidky={cekajiciNabidky} jazyk={jazyk} />
    <CalendarBrowser
      studios={studios.map((s) => ({
        id: s.id,
        shortName: s.shortName,
        name: s.name,
        timezone: s.timezone,
        color: s.color,
      }))}
      selectedStudioIds={aktivni.map((s) => s.id)}
      puvodniStudioIds={puvodni.map((s) => s.id)}
      puvodniNepritomnost={puvodniNepritomnost}
      solo={solo}
      klouzavy={klouzavy}
      timezone={tz}
      view={view}
      anchorIso={anchorLocal.toISOString().slice(0, 10)}
      days={days}
      panely={panely}
      events={events}
      canManage={muzeZapisovat}
      spravovanaStudia={sprava === 'vse' ? null : sprava}
      projekty={projektyProUdalost}
      herci={herci}
      zvukari={zvukari}
      nepritomnosti={nepritomnosti}
      ukazNepritomnost={ukazNepritomnost}
      porady={porady}
      ukazPorady={ukazPorady}
      puvodniPorady={puvodniPorady}
      schuzky={schuzky}
      ukazSchuzky={ukazSchuzky}
      puvodniSchuzky={puvodniSchuzky}
      vychoziUlozeno={Boolean(ja?.vychoziKalendareNastaveno)}
      vychoziKalendare={ja?.vychoziKalendare ?? []}
      vychoziPohled={ja?.vychoziKalendarPohled ?? null}
      vychoziKlouzavy={Boolean(ja?.vychoziKalendarKlouzavy)}
      vychoziSolo={ja?.vychoziKalendarSolo ?? null}
      muzeSchuzky={spravceKalendare}
      ja={{ id: session.user.id, label: session.user.name || session.user.email }}
      lidiTymu={lidiTymu.map((u) => ({ id: u.id, label: u.name || u.email }))}
    />
    </div>
  );
}
