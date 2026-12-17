import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { loadInternalProjects } from '@/lib/projektySeznamServer';
import { jeVPriprave } from '@/lib/stavyProjektu';
import { DEFAULT_HOURLY_RATE } from '@/lib/timesheets';
import { stavUhrady, uhrazenoMinor } from '@/lib/expenses';
import { TimesheetEditor } from './TimesheetEditor';
import { BonusyPanel, type Bonus } from './BonusyPanel';
import { NavrhyZKalendare } from './NavrhyZKalendare';
import { FakturyZvukare, type MojeFaktura } from './FakturyZvukare';
import { nactiNavrhy, pripravNavrhy } from '@/lib/vykazNavrhyServer';
import type { BonusRadek } from './TimesheetEditor';
import { nactiJazyk } from '@/lib/jazykServer';
import { terminPlatby as spoctiTermin } from '@/lib/terminPlatby';
import { ZADOSTI_OD, ZADOSTI_ZA_ROK, zadostiBezi, zbyvaZadosti } from '@/lib/proplaceni';
import { kodJazyka, prelozit } from '@/lib/jazyk';

// Výkazy zvukařů (zadani 6. 9. 2026). Vidi je zvukar (VYHRADNE svoje) a
// Zuzo-labuzo (vsechny, jen ke cteni - vykazy si nedela) - produkce ani
// klienti se sem nedostanou.
export const dynamic = 'force-dynamic';

export default async function TimesheetsPage({
  searchParams,
}: {
  searchParams?: { zalozka?: string };
}) {
  const jazyk = nactiJazyk();
  const session = await getServerSession(authOptions);
  const role = session?.user?.role;
  if (!session?.user?.id || (role !== 'ZVUKAR' && role !== 'ADMIN')) redirect('/projekty');

  const isAdmin = role === 'ADMIN';

  const [me, entries] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { hourlyRate: true, takyZvukar: true },
    }),
    prisma.timesheetEntry.findMany({
      // Zvukar nikdy nedostane data kolegu - filtruje se uz v dotazu, ne az
      // v prohlizeci.
      where: isAdmin ? {} : { userId: session.user.id },
      orderBy: [{ date: 'desc' }, { startMinutes: 'desc' }],
      take: 2000,
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
  ]);

  /**
   * KDO SI VÝKAZ PÍŠE. Zvukař vždycky (zadání 6. 9. 2026: „Nikdo ze Žůžo
   * Labůžo si výkazy nedělá") - Žůžo-labůžo má tuhle stránku jako přehled
   * a od 14. 9. 2026 smí cizí výkaz opravit, ne ale založit.
   *
   * VÝJIMKA: KDO OBČAS SÁM TOČÍ NEBO STŘÍHÁ (zadání 17. 11. 2026: „Peter
   * Dratva si sice nepíše výkazy, ale občas stříhá nebo natáčí a měl by mít
   * možnost si to nějak zaznamenat jako výkaz, abychom viděli jasně, jak ten
   * projekt teče"). Rozhoduje zaškrtávátko `takyZvukar` na kartě účtu -
   * tytéž lidi, kteří se od 22. 9. 2026 nabízejí mezi zvukaři v kalendáři.
   * Bez něj se nic nemění: Žůžo-labůžo si výkazy dál nepíše.
   */
  const canWrite = role === 'ZVUKAR' || Boolean((me as { takyZvukar?: boolean } | null)?.takyZvukar);

  /**
   * Nabidka projektu pro vyber - stejny seznam, jaky pouziva prehled Projekty.
   * Zuzo-labuzo si vykaz nepise, takze pro nej seznam vubec nenacitame.
   *
   * DOKONCENE PROJEKTY V NABIDCE ZUSTAVAJI (zadani 11. 9. 2026: "porad
   * zvukari nevidi ukoncene"). Do 6. 9. 2026 se do nabidky davaly jen
   * rozpracovane - jenze prace na projektu castokrat dobehne az potom, co
   * ho produkce uzavre, a zvukar pak nemel kam vykaz napsat. Jsou proto
   * oznacene a v seznamu az za rozdelanymi, at se na ne neklikne omylem.
   */
  // Seznam se nacita i pro Zuzo-labuzo - potrebuje ho pri UPRAVE ciziho
  // vykazu (14. 9. 2026), kde se projekt da prehodit.
  const projectOptions = canWrite || isAdmin
    ? await (async () => {
        const { projects } = await loadInternalProjects();
        return projects
          // Projekt v pripravě zvukar nevidi ani tady (zadani 15. 9. 2026);
          // Zuzo-labuzo upravuje cizi vykazy, tomu se nabizeji vsechny.
          .filter((p) => isAdmin || !jeVPriprave(p.statusName))
          .map((p) => ({
            id: String(p.id),
            label: p.companyName ? `${p.name} — ${p.companyName}` : p.name,
            dokonceny: p.finished,
          }))
          .sort((a, b) => a.label.localeCompare(b.label, kodJazyka(jazyk)));
      })()
    : [];

  /**
   * BONUSY ZVUKAŘŮ (zadání 15. 9. 2026: „na tyto bonusy bych udělal zvlášť
   * záložku ve výkazech: Bonusy ke schválení").
   *
   * Žůžo-labůžo vidí všechny, zvukař jen svoje - filtruje se v dotazu, ne až
   * v prohlížeči, stejně jako u výkazů samotných.
   */
  const bonusyRaw = await prisma.bonusZvukare
    .findMany({
      where: isAdmin ? {} : { userId: session.user.id },
      orderBy: [{ stav: 'asc' }, { navrzenoAt: 'desc' }],
      take: 300,
      include: { user: { select: { name: true, email: true } } },
    })
    .catch(() => []);

  const bonusy: Bonus[] = bonusyRaw.map((b) => ({
    id: b.id,
    projectId: b.caflouProjectId,
    projectName: b.projectName,
    userLabel: b.user.name || b.user.email,
    castka: b.castka,
    podilProcent: b.podilProcent,
    minutZvukare: b.minutZvukare,
    minutCelkem: b.minutCelkem,
    stav: b.stav,
    navrzenoAt: b.navrzenoAt.toISOString(),
    rozhodnutoAt: b.rozhodnutoAt ? b.rozhodnutoAt.toISOString() : null,
    rozhodlJmeno: b.rozhodlJmeno,
    vlastni: b.userId === session.user.id,
    rucne: b.rucne,
    poznamka: b.poznamka,
    podilPoZmeneProcent: b.podilPoZmeneProcent ?? null,
    narokPadlAt: b.narokPadlAt ? b.narokPadlAt.toISOString() : null,
  }));

  /**
   * Nabídka pro ruční přidání bonusu (zadání 15. 9. 2026). Zvukaři z portálu;
   * projekty tytéž, jaké se nabízejí u výkazu, takže se hledá lupou a ne
   * v seznamu se stovkami řádků.
   */
  const zvukari = isAdmin
    ? (
        await prisma.user.findMany({
          where: { role: 'ZVUKAR', active: true },
          select: { id: true, name: true, email: true },
          orderBy: { name: 'asc' },
        })
      ).map((u) => ({ id: u.id, label: u.name || u.email }))
    : [];
  const keSchvaleni = bonusy.filter((b) => b.stav === 'NAVRZENO').length;

  /**
   * Schvalene bonusy do prehledu vykazu (zadani 15. 9. 2026). Radi se podle
   * dne, kdy se schvalily - to je den, kdy zvukari „prisly".
   */
  const bonusyDoPrehledu: BonusRadek[] = bonusyRaw
    .filter((b) => b.stav === 'SCHVALENO')
    .map((b) => ({
      id: b.id,
      den: (b.rozhodnutoAt ?? b.navrzenoAt).toISOString().slice(0, 10),
      projectId: b.caflouProjectId,
      projectName: b.projectName,
      userId: b.userId,
      userLabel: b.user.name || b.user.email,
      castka: b.castka,
      poznamka: b.poznamka,
    }));
  const naBonusech = searchParams?.zalozka === 'bonusy';
  /**
   * MOJE FAKTURY MAJÍ VLASTNÍ ZÁLOŽKU (zadání 16. 12. 2026: „moje faktury
   * dejte pod takovouto záložku"). Do té doby seděla karta nad výkazem
   * a tlačila tabulku pod okraj obrazovky - přitom se k ní chodí jednou
   * za měsíc, kdežto do výkazu každý den.
   *
   * Vidí ji jen ten, kdo si výkazy píše: Žůžo-labůžo si faktury tudy
   * nenahrává (pro něj jsou Doklady).
   */
  const naFakturach = searchParams?.zalozka === 'faktury' && canWrite;

  /**
   * NABÍDKA VÝKAZU Z KALENDÁŘE (zadání 20. 9. 2026). Návrhy dělá úloha
   * každých 5 minut, ale když si zvukař Výkazy otevře dřív, doplní se rovnou
   * tady - ať nečeká na další běh. Týká se jen jeho vlastních frekvencí.
   */
  const navrhy = canWrite
    ? await (async () => {
        await pripravNavrhy(session.user.id).catch(() => null);
        return nactiNavrhy(session.user.id);
      })()
    : [];

  // Stejna sazba jako mesicni zalozky uvnitr vykazu - at je na prvni pohled
  // videt, ze je to zalozka, ne tlacitko (zadani 15. 9. 2026).
  const zalozkaClass = (aktivni: boolean) =>
    `px-4 py-2.5 text-sm font-heading font-semibold rounded-t-lg -mb-px border border-b-0 no-underline transition-colors ${
      aktivni ? 'bg-surface border-line text-brand-purple' : 'border-transparent text-muted hover:text-ink'
    }`;

  /**
   * MOJE FAKTURY (zadání 20. 11. 2026). Doklady, které si zvukař nahrál
   * tady ve výkazech - jen svoje, filtruje se v dotazu. Stav se nedrží
   * zvlášť, odvozuje se z dokladu: nezařazený čeká na účetní, zařazený
   * čeká na úhradu, zaplacený je hotový.
   */
  const mojeFaktury: MojeFaktura[] = (
    await prisma.expense
      .findMany({
        where: { nahralId: session.user.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          attachmentName: true,
          createdAt: true,
          amountExVatMinor: true,
          vatRate: true,
          currency: true,
          stav: true,
          paid: true,
          paidAt: true,
          dueDate: true,
          /**
           * PŘEDPOKLÁDANÝ TERMÍN PLATBY (zadání 16. 12. 2026). Prázdný
           * znamená „platí splatnost z faktury" - spočítá ho
           * `terminPlatby()` z lib/terminPlatby.ts, stejně jako Doklady.
           */
          terminPlatby: true,
          /**
           * ČÁSTEČNÁ ÚHRADA (zadání 23. 11. 2026: „dej zvukařům i stav faktury
           * jejich jako uhrazeno částečně - kolik a kdy, ať mají přehled").
           * Doklad placený na vícekrát má jednotlivé splátky; zaškrtávátko
           * `paid` samo o sobě o částce nic neříká.
           */
          uhrady: { select: { castkaMinor: true, datum: true }, orderBy: { datum: 'asc' } },
          /**
           * ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU (zadání 16. 12. 2026). Stačí ta
           * poslední - starší jsou historie, kterou na téhle obrazovce
           * nikdo nehledá.
           */
          zadostiOProplaceni: {
            orderBy: { podanoAt: 'desc' },
            take: 1,
            select: { stav: true, castkaMinor: true, odpoved: true, slibenoNa: true },
          },
        },
      })
      .catch(() => [])
  ).map((f) => {
    // Zvukare zajima castka, kterou dostane - tedy vcetne DPH.
    const castkaMinor = Math.round(f.amountExVatMinor * (1 + (f.vatRate ?? 0) / 100));
    const uhrady = (f.uhrady ?? []) as { castkaMinor: number; datum: Date }[];
    const uhrazeno = uhrazenoMinor(uhrady, castkaMinor, f.paid);
    const platba = stavUhrady(castkaMinor, uhrazeno);
    const termin = spoctiTermin(f);
    const posledniZadost = (f.zadostiOProplaceni ?? [])[0] ?? null;

    return {
      id: f.id,
      nazev: f.attachmentName,
      nahranoAt: f.createdAt.toISOString(),
      castkaMinor,
      mena: String(f.currency),
      stav:
        platba === 'CELE'
          ? ('uhrazena' as const)
          : platba === 'CAST'
            ? ('castecne' as const)
            : f.stav === 'NEZARAZENY'
              ? ('ceka' as const)
              : ('zpracovana' as const),
      uhrazenoAt: f.paidAt ? f.paidAt.toISOString() : null,
      splatnost: f.dueDate ? f.dueDate.toISOString() : null,
      terminPlatby: termin.datum ? termin.datum.toISOString() : null,
      terminRucni: termin.zdroj === 'RUCNI',
      uhrazenoMinor: uhrazeno,
      uhrady: uhrady.map((u) => ({ castkaMinor: u.castkaMinor, datum: u.datum.toISOString() })),
      zbyvaMinor: Math.max(0, castkaMinor - uhrazeno),
      zadost: posledniZadost
        ? {
            stav: posledniZadost.stav as 'CEKA' | 'SCHVALENO' | 'ZAMITNUTO',
            castkaMinor: posledniZadost.castkaMinor,
            odpoved: posledniZadost.odpoved,
            slibenoNa: posledniZadost.slibenoNa ? posledniZadost.slibenoNa.toISOString() : null,
          }
        : null,
    };
  });

  /** Kolik žádostí o dřívější úhradu člověku letos zbývá (16. 12. 2026). */
  const prehledZadosti = canWrite
    ? await zbyvaZadosti(session.user.id)
    : { pouzito: 0, zbyva: 0, rok: new Date().getFullYear() };

  return (
    <div className="flex flex-col gap-6">
      {/* Zalozky nad celou strankou. Drzi se v adrese, ne ve stavu - odznak
          v liste na ni tak muze rovnou odkazat. */}
      <div className="flex items-center gap-1 flex-wrap border-b border-line">
        <Link href="/vykazy" className={zalozkaClass(!naBonusech && !naFakturach)}>
          {prelozit(jazyk, 'vykaz.nadpis')}
        </Link>
        {canWrite && (
          <Link href="/vykazy?zalozka=faktury" className={zalozkaClass(naFakturach)}>
            {prelozit(jazyk, 'vykazFaktura.nadpis')}
          </Link>
        )}
        <Link href="/vykazy?zalozka=bonusy" className={zalozkaClass(naBonusech)}>
          {prelozit(jazyk, isAdmin ? 'vykaz.zalozkaBonusyKeSchvaleni' : 'vykaz.zalozkaMojeBonusy')}
          {keSchvaleni > 0 && (
            <span className="ml-2 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-pill bg-danger text-white text-[11px] tabular-nums">
              {keSchvaleni}
            </span>
          )}
        </Link>
      </div>

      {!naBonusech && !naFakturach && canWrite && navrhy.length > 0 && (
        <NavrhyZKalendare
          navrhy={navrhy}
          projekty={projectOptions.map((p) => ({ id: p.id, label: p.label, dokonceny: p.dokonceny }))}
          hourlyRate={me?.hourlyRate ?? DEFAULT_HOURLY_RATE}
        />
      )}

      {naFakturach ? (
        <FakturyZvukare
          faktury={mojeFaktury}
          zbyvaZadosti={prehledZadosti.zbyva}
          zadostiZaRok={ZADOSTI_ZA_ROK}
          rokZadosti={prehledZadosti.rok}
          spusteniOd={zadostiBezi() ? null : ZADOSTI_OD.toISOString()}
        />
      ) : naBonusech ? (
        <BonusyPanel
          bonusy={bonusy}
          muzeSchvalovat={isAdmin}
          projekty={projectOptions.map((p) => ({ id: p.id, label: p.label }))}
          zvukari={zvukari}
        />
      ) : (
    <TimesheetEditor
      isAdmin={isAdmin}
      canWrite={canWrite}
      bonusy={bonusyDoPrehledu}
      hourlyRate={me?.hourlyRate ?? DEFAULT_HOURLY_RATE}
      projectOptions={projectOptions}
      entries={entries.map((e) => ({
        id: e.id,
        date: e.date.toISOString().slice(0, 10),
        startMinutes: e.startMinutes,
        endMinutes: e.endMinutes,
        workType: e.workType,
        projectId: e.caflouProjectId,
        projectName: e.projectName,
        note: e.note,
        hourlyRateSnapshot: e.hourlyRateSnapshot,
        userId: e.userId,
        userLabel: e.user.name || e.user.email,
        mine: e.userId === session.user.id,
      }))}
    />
      )}
    </div>
  );
}
