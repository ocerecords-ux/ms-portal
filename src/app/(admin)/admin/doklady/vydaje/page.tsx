import Link from 'next/link';
import { prisma } from '@/lib/db';
import { formatMoney } from '@/lib/doklady';
import { ensureExpenseCategories, expenseTotalMinor, stavUhrady, uhrazenoMinor, zbyvaMinor } from '@/lib/expenses';
import { ibanZTuzemskehoUctu, jeIbanPlatny, spdRetezec } from '@/lib/pdf/qrPlatba';
import { NewExpenseForm } from './NewExpenseForm';
import { StahnoutPrilohy } from '../StahnoutPrilohy';
import { CategoryManager } from './CategoryManager';
import { VydajeTabulka, type VydajRadek } from './VydajeTabulka';
import { listProjectOptions } from '@/lib/projectOptions';
import { nactiStavPosty } from '@/lib/postaServer';
import { PostaTlacitko } from './PostaTlacitko';
import { nactiJazyk } from '@/lib/jazykServer';
import { formatDatum, prelozit, prelozitS } from '@/lib/jazyk';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { dostupneFirmy, filtrFirmy, vybranaFirma } from '@/lib/naseFirmyServer';

// Prijate doklady (zadani 6. 9. 2026). Zalozky Uhrazeno / Neuhrazeno stejne
// jako Aktivni / Dokoncene u projektu, nahore soucty.
export const dynamic = 'force-dynamic';

// Zalozka "Vse" tu byla navic (zadani 8. 9. 2026) - uhrazene a neuhrazene
// pokryvaji vsechno.
// Zalozka "Nezarazene" pribyla 12. 9. 2026 s doklady ze schranky: co prijde
// mailem, ceka tady na prekontrolovani a teprve zarazenim se dostane mezi
// ostatni vydaje (a do souctu).
/**
 * ZÁLOŽKA TÝM (zadání 16. 12. 2026: „potřeboval bych mít asi udělané záložky,
 * abych viděl měsíčně, co je tým v nákladech").
 *
 * Jsou v ní faktury, které někdo z týmu nahrál u sebe ve Výkazech - tedy ty,
 * u kterých se řeší i předpokládaný termín platby (`Expense.nahralId`,
 * viz lib/terminPlatby.ts). Poznávají se podle toho, kdo je nahrál, ne podle
 * kategorie: kategorii lze přepsat, nahrál ji ten, kdo ji nahrál.
 *
 * Uhrazené i neuhrazené dohromady - otázka zní „kolik nás tým stál v listopadu",
 * a na tu zaplacená faktura patří stejně jako ta, co teprve čeká.
 */
const TABS = [
  { key: 'nezarazene', klic: 'vydaj.zalozkaNezarazene', where: { stav: 'NEZARAZENY' as const } },
  { key: 'neuhrazene', klic: 'vydaj.zalozkaNeuhrazene', where: { stav: 'ZARAZENY' as const, paid: false } },
  { key: 'uhrazene', klic: 'vydaj.zalozkaUhrazene', where: { stav: 'ZARAZENY' as const, paid: true } },
  {
    key: 'tym',
    klic: 'vydaj.zalozkaTym',
    where: { stav: 'ZARAZENY' as const, nahralId: { not: null } },
  },
] as const;

/** Klíč měsíce „2026-11" z data - podle našeho pásma, ne podle UTC. */
function klicMesice(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Kolik měsíců dozadu se v záložce Tým nabízí. */
const MESICU_ZPET = 18;

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: { tab?: string; kategorie?: string; projekt?: string; mesic?: string };
}) {
  await ensureExpenseCategories();

  const jazyk = nactiJazyk();

  // Vychozi zustavaji Neuhrazene - je to to, co ucetni resi nejcasteji.
  const activeTab = TABS.find((t) => t.key === searchParams?.tab) ?? TABS[1];
  const categoryFilter = searchParams?.kategorie || '';

  /**
   * VYBRANÝ MĚSÍC - jen v záložce Tým (16. 12. 2026). Prázdné znamená
   * „všechny měsíce", aby bylo nejdřív vidět celé srovnání a teprve
   * kliknutím se zúžilo na jeden měsíc.
   */
  const jeTym = activeTab.key === 'tym';
  const vybranyMesic = jeTym && /^\d{4}-\d{2}$/.test(searchParams?.mesic || '') ? searchParams!.mesic! : '';
  const mesicOd = vybranyMesic
    ? new Date(Number(vybranyMesic.slice(0, 4)), Number(vybranyMesic.slice(5, 7)) - 1, 1)
    : null;
  const mesicDo = mesicOd ? new Date(mesicOd.getFullYear(), mesicOd.getMonth() + 1, 1) : null;
  const kdeMesic = mesicOd && mesicDo ? { issueDate: { gte: mesicOd, lt: mesicDo } } : {};

  /**
   * JEN VÝDAJE VYBRANÉ NAŠÍ FIRMY (12. 10. 2026) - přepínač v liště Dokladů.
   * NEZAŘAZENÉ (čerstvě došlá pošta, u které firma ještě není vyplněná) se
   * ukazují vždycky: ty teprve čekají, až se u nich doplní, čí jsou.
   */
  const session = await getServerSession(authOptions);
  const naseFirmy = await dostupneFirmy(session?.user?.id);
  const firma = vybranaFirma(naseFirmy);
  const jenFirma: { OR?: { issuerCompanyId: string | null }[] } = firma
    ? { OR: [{ issuerCompanyId: firma }, { issuerCompanyId: null }] }
    : {};
  const jenFirmaPocet = filtrFirmy(firma);

  const [expenses, categories, issuers, pocty, posta] = await Promise.all([
    prisma.expense.findMany({
      where: {
        ...jenFirma,
        ...activeTab.where,
        ...kdeMesic,
        ...(categoryFilter ? { categoryId: categoryFilter } : {}),
      },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      take: 300,
      include: {
        category: true,
        supplier: { select: { name: true, bankAccount: true } },
        // Castecne uhrady (25. 9. 2026) - z nich se pocita, kolik zbyva.
        uhrady: { select: { castkaMinor: true } },
      },
    }),
    prisma.expenseCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { expenses: true } } },
    }),
    prisma.issuerCompany.findMany({
      where: { active: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, isDefault: true, defaultCurrency: true },
    }),
    Promise.all([
      prisma.expense.count({ where: { stav: 'NEZARAZENY' } }),
      prisma.expense.count({ where: { ...jenFirmaPocet, stav: 'ZARAZENY', paid: false } }),
      prisma.expense.count({ where: { ...jenFirmaPocet, stav: 'ZARAZENY', paid: true } }),
      prisma.expense.count({ where: { ...jenFirmaPocet, stav: 'ZARAZENY', nahralId: { not: null } } }),
    ]),
    nactiStavPosty(),
  ]);

  const projects = await listProjectOptions();

  /**
   * JMÉNA LIDÍ Z TÝMU (zadání 17. 11. 2026: „to by mohl ale systém taky poznat,
   * kdo je kdo podle jména. Všichni lidi v týmu jsou v seznamu uživatelů.
   * A když je to někdo z týmu, tak to jsou mzdy").
   *
   * Posílají se jen jména, nic jiného - formulář z nich dělá jedinou věc:
   * pozná, že faktura je od někoho od nás, a předvybere kategorii Mzdy.
   */
  const tymJmena = await prisma.user
    .findMany({
      where: { active: true, role: { in: ['ADMIN', 'PRODUKCE', 'ZVUKAR'] } },
      select: { name: true },
    })
    .then((lide) => lide.map((u) => u.name).filter((n): n is string => Boolean(n)))
    .catch(() => []);

  const countFor = (key: (typeof TABS)[number]['key']) =>
    key === 'nezarazene' ? pocty[0] : key === 'neuhrazene' ? pocty[1] : key === 'uhrazene' ? pocty[2] : pocty[3];

  /**
   * MĚSÍCE V ZÁLOŽCE TÝM (16. 12. 2026). Jeden dotaz přes posledních
   * MESICU_ZPET měsíců a součet po měsících a měnách se spočítá tady -
   * je to pár set řádků a `groupBy` by stejně nedokázalo sečíst částku
   * s DPH, protože ta se dopočítává ze sazby u každého dokladu zvlášť.
   */
  const mesiceTymu: { klic: string; popis: string; pocet: number; souhrn: string }[] = [];
  if (jeTym) {
    const odKdy = new Date();
    odKdy.setMonth(odKdy.getMonth() - MESICU_ZPET, 1);
    odKdy.setHours(0, 0, 0, 0);
    const doklady = await prisma.expense.findMany({
      where: {
        ...jenFirmaPocet,
        stav: 'ZARAZENY',
        nahralId: { not: null },
        issueDate: { gte: odKdy },
        ...(categoryFilter ? { categoryId: categoryFilter } : {}),
      },
      select: { issueDate: true, amountExVatMinor: true, vatRate: true, currency: true },
    });

    const poMesicich = new Map<string, { pocet: number; podleMeny: Map<string, number> }>();
    for (const d of doklady) {
      const klic = klicMesice(new Date(d.issueDate));
      const zaznam = poMesicich.get(klic) ?? { pocet: 0, podleMeny: new Map<string, number>() };
      zaznam.pocet += 1;
      zaznam.podleMeny.set(
        d.currency,
        (zaznam.podleMeny.get(d.currency) ?? 0) + expenseTotalMinor(d.amountExVatMinor, d.vatRate),
      );
      poMesicich.set(klic, zaznam);
    }

    const nazevMesice = new Intl.DateTimeFormat(jazyk === 'en' ? 'en-GB' : 'cs-CZ', {
      month: 'long',
      year: 'numeric',
    });
    const klice = Array.from(poMesicich.keys()).sort().reverse();
    for (const klic of klice) {
      const zaznam = poMesicich.get(klic)!;
      const castky: string[] = [];
      for (const [mena, minor] of zaznam.podleMeny) {
        castky.push(formatMoney(minor, mena as never, jazyk));
      }
      mesiceTymu.push({
        klic,
        popis: nazevMesice.format(new Date(Number(klic.slice(0, 4)), Number(klic.slice(5, 7)) - 1, 1)),
        pocet: zaznam.pocet,
        souhrn: castky.join(' + '),
      });
    }
  }

  // Soucty za to, co je zrovna videt - po menach, at se nescitaji jablka s hruskami.
  // Od 25. 9. 2026 i "zbyva doplatit": u dokladu placenych na vicekrat neni
  // soucet celkovych castek to, co je jeste potreba poslat.
  const totals = new Map<string, { exVat: number; incVat: number; zbyva: number }>();
  for (const e of expenses) {
    const current = totals.get(e.currency) ?? { exVat: 0, incVat: 0, zbyva: 0 };
    const celkem = expenseTotalMinor(e.amountExVatMinor, e.vatRate);
    current.exVat += e.amountExVatMinor;
    current.incVat += celkem;
    current.zbyva += zbyvaMinor(celkem, uhrazenoMinor(e.uhrady, celkem, e.paid));
    totals.set(e.currency, current);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Radky pro tabulku. Texty se formatuji uz tady na serveru, do prohlizece
  // jde jen hotovy retezec a k nemu cislo, podle ktereho se ma radit -
  // podle naformatovaneho textu by razeni nefungovalo ("9. 10." je jako text
  // vetsi nez "10. 9." a stovka s mezerami se nesecte).
  const radkyTabulky: VydajRadek[] = expenses.map((e) => {
    const poSplatnosti = Boolean(!e.paid && e.dueDate && new Date(e.dueDate) < today);
    const podnadpis = [
      e.supplier?.name || e.supplierName,
      e.number ? prelozitS(jazyk, 'vydaj.podnadpisCislo', { cislo: e.number }) : null,
      e.projectName,
      // U dokladu ze schranky je odesilatel to hlavni voditko, nez se doklad
      // precte - ucetni podle nej pozna, o co jde, i z nazvu "faktura.pdf".
      e.stav === 'NEZARAZENY' && e.mailOd
        ? prelozitS(jazyk, 'vydaj.podnadpisZMailu', { odesilatel: e.mailOd })
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
    /**
     * QR PLATBA UŽ V PŘEHLEDU (zadání 15. 9. 2026). Řetězec skládá server,
     * v prohlížeči se z něj po kliknutí jen vykreslí čtverečky. Bez účtu
     * (nebo u zaplaceného dokladu) se ikonka vůbec neukáže.
     */
    const ucet = e.supplierAccount?.trim() || e.supplier?.bankAccount?.trim() || null;
    const iban = ucet ? (jeIbanPlatny(ucet) ? ucet.replace(/\s/g, '').toUpperCase() : ibanZTuzemskehoUctu(ucet)) : null;
    const celkemMinor = expenseTotalMinor(e.amountExVatMinor, e.vatRate);
    // U dokladu placeneho na vicekrat se plati zbytek, ne cela castka znovu.
    const uhrazeno = uhrazenoMinor(e.uhrady, celkemMinor, e.paid);
    const zbyva = zbyvaMinor(celkemMinor, uhrazeno);
    const castecne = stavUhrady(celkemMinor, uhrazeno) === 'CAST';
    const kUhrade = zbyva;
    const qrText =
      iban && !e.paid
        ? spdRetezec({
            iban,
            castkaMinor: kUhrade,
            mena: e.currency,
            variabilniSymbol: e.number,
            zprava: [e.supplier?.name || e.supplierName, e.projectName].filter(Boolean).join(' - ') || e.description,
            splatnost: e.dueDate,
          })
        : null;

    return {
      id: e.id,
      nazev: e.description || prelozit(jazyk, 'vydaj.bezNazvu'),
      qrText,
      ucet,
      prijemce: e.supplier?.name || e.supplierName || '—',
      cisloDokladu: e.number,
      podnadpis: podnadpis || null,
      maPrilohu: Boolean(e.attachmentUrl),
      datum: formatDatum(jazyk, e.issueDate),
      datumMs: e.issueDate ? new Date(e.issueDate).getTime() : null,
      kategorie: e.category?.name || '—',
      splatnost: formatDatum(jazyk, e.dueDate),
      splatnostMs: e.dueDate ? new Date(e.dueDate).getTime() : null,
      poSplatnosti,
      bezDph: formatMoney(e.amountExVatMinor, e.currency, jazyk),
      bezDphMinor: e.amountExVatMinor,
      celkem: formatMoney(celkemMinor, e.currency, jazyk),
      celkemMinor,
      dph:
        e.vatRate === 0
          ? prelozit(jazyk, 'vydaj.dphZadna')
          : prelozitS(jazyk, 'vydaj.dphSazba', { sazba: e.vatRate }),
      uhrazeno: e.paid,
      castecne,
      zbyva: formatMoney(zbyva, e.currency, jazyk),
      zbyvaMinor: zbyva,
      nezarazeny: e.stav === 'NEZARAZENY',
    };
  });

  return (
    <div className="flex flex-col gap-3 sm:gap-6">
      <div className="flex items-end justify-between gap-3 sm:gap-4 flex-wrap">
        <div className="flex items-center gap-1 flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 w-[calc(100%+2rem)] sm:w-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map((tab) => {
            const active = tab.key === activeTab.key;
            const href = `/admin/doklady/vydaje?tab=${tab.key}${categoryFilter ? `&kategorie=${categoryFilter}` : ''}`;
            return (
              <Link
                key={tab.key}
                href={href}
                className={`shrink-0 whitespace-nowrap px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-heading font-semibold rounded-pill no-underline transition-colors ${
                  active ? 'bg-brand-purple text-white' : 'text-muted hover:text-ink'
                }`}
              >
                {prelozit(jazyk, tab.klic)}{' '}
                {/* NEZAŘAZENÉ MAJÍ ODZNAK, NE ZÁVORKU (17. 12. 2026: „a pak
                    i na záložce nezařazené"). Je to jediná záložka, kde číslo
                    znamená práci, co čeká - u ostatních je to jen kolik jich
                    je. Nula se nekreslí vůbec: prázdná schránka nemá svítit. */}
                {tab.key === 'nezarazene' ? (
                  countFor(tab.key) > 0 && (
                    <span
                      className={`ml-1 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-pill text-[11px] font-heading font-semibold tabular-nums ${
                        active ? 'bg-white/25 text-white' : 'bg-warnTint text-status-progress'
                      }`}
                    >
                      {countFor(tab.key)}
                    </span>
                  )
                ) : (
                  <span className="tabular-nums opacity-80">({countFor(tab.key)})</span>
                )}
              </Link>
            );
          })}
        </div>
        {/* Na telefonu se doklady nezakládají (21. 9. 2026: „takto zredukujme i stránku Doklady v mobilu") - stejně jako Nový projekt. */}
        <div className="hidden sm:flex items-center gap-2 flex-wrap">
          {/* Přílohy dokladů za měsíc v jednom ZIPu (zadání 16. 9. 2026) -
              jednou měsíčně to jde účetní. */}
          <StahnoutPrilohy druh="vydaje" />
          <PostaTlacitko stav={posta} />
          <NewExpenseForm
            categories={categories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))}
            issuers={issuers.map((i) => ({
              id: i.id,
              name: i.name,
              isDefault: i.isDefault,
              currency: i.defaultCurrency,
            }))}
            projects={projects.map((p) => ({ id: p.id, label: p.label, finished: p.finished }))}
            vychoziProjekt={searchParams?.projekt || null}
            tymJmena={tymJmena}
          />
        </div>
      </div>

      {/* MĚSÍCE V ZÁLOŽCE TÝM (16. 12. 2026). Částka je rovnou na dlaždici,
          takže srovnání měsíců je vidět bez klikání; kliknutím se seznam
          pod tím zúží na ten jeden měsíc. */}
      {jeTym && mesiceTymu.length > 0 && (
        <div className="flex items-center gap-2 flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
          <Link
            href={`/admin/doklady/vydaje?tab=tym${categoryFilter ? `&kategorie=${categoryFilter}` : ''}`}
            className={`whitespace-nowrap px-3 py-1.5 text-xs font-heading font-semibold rounded-pill no-underline transition-colors ${
              !vybranyMesic ? 'bg-bar text-white' : 'bg-surface border border-line text-muted hover:text-ink'
            }`}
          >
            {prelozit(jazyk, 'vydaj.tymVsechnyMesice')}
          </Link>
          {mesiceTymu.map((m) => {
            const aktivni = m.klic === vybranyMesic;
            return (
              <Link
                key={m.klic}
                href={`/admin/doklady/vydaje?tab=tym&mesic=${m.klic}${categoryFilter ? `&kategorie=${categoryFilter}` : ''}`}
                className={`whitespace-nowrap rounded-pill no-underline px-3 py-1.5 border transition-colors ${
                  aktivni ? 'bg-bar text-white border-bar' : 'bg-surface border-line text-ink hover:border-brand-purple'
                }`}
              >
                <span className="text-xs font-heading font-semibold capitalize">{m.popis}</span>
                <span className={`ml-2 text-xs font-body tabular-nums ${aktivni ? 'opacity-80' : 'text-muted'}`}>
                  {m.souhrn}
                </span>
                <span className={`ml-1.5 text-[11px] tabular-nums ${aktivni ? 'opacity-70' : 'text-muted'}`}>
                  ({m.pocet})
                </span>
              </Link>
            );
          })}
        </div>
      )}

      {/* Soucty za aktualni vyber */}
      {totals.size > 0 && (
        <div className="bg-surface rounded-card border border-line shadow-sm px-5 py-4 flex items-center gap-8 flex-wrap">
          <span className="text-xs font-heading text-muted uppercase tracking-wide">
            {prelozitS(jazyk, 'vydaj.souctyNadpis', {
              zalozka: prelozit(jazyk, activeTab.klic),
              pocet: expenses.length,
            })}
          </span>
          {Array.from(totals.entries()).map(([currency, sum]) => (
            <span key={currency} className="flex items-baseline gap-3">
              <span className="font-display text-xl text-ink tabular-nums">
                {formatMoney(sum.incVat, currency as never, jazyk)}
              </span>
              <span className="text-xs font-body text-muted tabular-nums">
                {prelozitS(jazyk, 'vydaj.souctyBezDph', {
                  castka: formatMoney(sum.exVat, currency as never, jazyk),
                })}
              </span>
              {/* Kolik z toho je jeste potreba poslat (25. 9. 2026) - u dokladu
                  placenych na vicekrat to neni cela castka. */}
              {sum.zbyva > 0 && sum.zbyva !== sum.incVat && (
                <span className="text-xs font-heading font-semibold text-danger tabular-nums">
                  {prelozitS(jazyk, 'vydaj.zbyvaCastka', {
                    castka: formatMoney(sum.zbyva, currency as never, jazyk),
                  })}
                </span>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Filtr podle kategorie. Sprava kategorii sedi hned vedle (zadani
          8. 9. 2026) - drive byla schovana az uplne dole pod tabulkou. */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 [&>*]:whitespace-nowrap">
        <Link
          href={`/admin/doklady/vydaje?tab=${activeTab.key}${vybranyMesic ? `&mesic=${vybranyMesic}` : ''}`}
          className={`px-3 py-1.5 text-xs font-heading font-semibold rounded-pill no-underline transition-colors ${
            !categoryFilter ? 'bg-bar text-white' : 'bg-surface border border-line text-muted hover:text-ink'
          }`}
        >
          {prelozit(jazyk, 'vydaj.vsechnyKategorie')}
        </Link>
        {categories
          .filter((c) => c.active || c._count.expenses > 0)
          .map((c) => (
            <Link
              key={c.id}
              href={`/admin/doklady/vydaje?tab=${activeTab.key}${vybranyMesic ? `&mesic=${vybranyMesic}` : ''}&kategorie=${c.id}`}
              className={`px-3 py-1.5 text-xs font-heading font-semibold rounded-pill no-underline transition-colors ${
                categoryFilter === c.id ? 'bg-bar text-white' : 'bg-surface border border-line text-muted hover:text-ink'
              }`}
              >
                {c.name} <span className="tabular-nums opacity-70">({c._count.expenses})</span>
              </Link>
            ))}
        </div>

        <div className="hidden sm:block">
        <CategoryManager
          categories={categories.map((c) => ({
            id: c.id,
            name: c.name,
            active: c.active,
            usedBy: c._count.expenses,
          }))}
        />
        </div>
      </div>

      <VydajeTabulka radky={radkyTabulky} />

    </div>
  );
}
