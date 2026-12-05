'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  InternalProjectsTable,
  compareProjects,
  type InternalProject,
  type ProjectSort,
  type ProjectSortKey,
} from './shared';
import { projectTypeLabel } from '@/lib/projectTypes';
import { PROJECTS_TABLE_KEY, visibleColumns, type ColumnSetting } from '@/lib/columnLabels';
import { useZarizeni } from '@/lib/useZarizeni';
import { prelozitKolem } from '@/lib/jazyk';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { useJazyk, usePreklad } from '../components/JazykProvider';
import { PoradiStavu } from './PoradiStavu';

// Zadani 5. 9. 2026: "Na stránce bude max. padesát aktivních projektů. Nahoře
// budou dvě záložky, kde se bude přepínat mezi projekty Aktivní a Dokončené.
// Pak bych tam dal určitě hledání v projektech."
const PAGE_SIZE = 50;

type Tab = 'active' | 'finished';

/**
 * Porovnávací tvar - bez diakritiky, malými písmeny. „cerny" tak najde
 * „Černý" a „strihame" najde „stříháme"; kdo hledá, nemá řešit háčky.
 */
function zjednodus(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Hledá se ve VŠECH sloupcích, které v tabulce něco znamenají, plus v čísle
 * projektu - to je na dokladech a lidé podle něj projekt dohledávají.
 * Slova se hledají nezávisle na pořadí: „audioteka cerny" najde projekt
 * Audioteky s Černým, ať je to napsané jakkoliv.
 */
function matches(p: InternalProject, needle: string): boolean {
  if (!needle) return true;
  const haystack = zjednodus(
    [
      p.name,
      // Série se hledá jako text (14. 10. 2026) - „Musovských" najde všechny
      // díly najednou, bez vlastního filtru.
      p.serie ?? '',
      p.companyName,
      p.statusName,
      p.narrator ?? '',
      p.meta?.herciJmenaText ?? '',
      p.meta?.managerName ?? '',
      projectTypeLabel(p.meta?.projectType) ?? '',
      String(p.id),
    ].join(' '),
  );
  return zjednodus(needle)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/**
 * Úzká tabulka (bez minimální šířky, s telefonními vahami sloupců) se hodí
 * jen na pár sloupců. Kdo si jich do mobilu dá víc, dostane tabulku, která
 * se posouvá do strany - radši než sloupce po dvou písmenech.
 */
const UZKA_TABULKA_NEJVYS = 4;

export function InternalProjectsBrowser({
  active,
  finished,
  poradiStavu,
  finishedNote,
  columns,
  columnsMobil,
  spolecneSloupce,
  canEditLabels,
  canEditStatus,
  novyProjekt,
  manazeri,
}: {
  active: InternalProject[];
  finished: InternalProject[];
  /**
   * V jakém pořadí se řadí stavy, když se klikne na sloupec Stav (zadání
   * 24. 9. 2026). Společné pro celý tým - viz lib/poradiStavuServer.ts.
   */
  poradiStavu?: string[];
  /** Vysvetleni pro zalozku Dokoncene, kdyz se dokoncene projekty netahaji. */
  finishedNote?: string;
  /**
   * Sloupce na počítači - společné názvy, pořadí a výběr podle přihlášeného
   * (zadání 19. 9. 2026: „a taky to, jaké se mi zobrazují sloupce").
   */
  columns: ColumnSetting[];
  /** Sloupce v mobilu - každý si je skládá zvlášť. */
  columnsMobil?: ColumnSetting[];
  /** Společná podoba tabulky - z ní se ukládají přejmenování. */
  spolecneSloupce?: ColumnSetting[];
  /**
   * Přejmenovat sloupce smí jen Žůžo-labůžo - názvy platí pro všechny.
   * Pořadí a výběr sloupců si od 19. 9. 2026 upravuje každý sám.
   */
  canEditLabels?: boolean;
  /** Prehazovat stav projektu smi Produkce a Zuzo-labuzo (zadani 10. 9. 2026). */
  canEditStatus?: boolean;
  /**
   * Zakladani projektu. Sedi vedle hledani, ne nad tabulkou - samostatny
   * radek jen kvuli jednomu tlacitku je plytvani mistem (zadani 10. 9. 2026).
   */
  novyProjekt?: React.ReactNode;
  /** Manazeri do rozbalovaciho seznamu primo v prehledu (zadani 10. 9. 2026). */
  manazeri?: { id: string; label: string }[];
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('active');
  const [query, setQuery] = useState('');

  /**
   * Hledá se VŽDYCKY jen v otevřené záložce (zadání 11. 9. 2026: „tady to
   * hledat v dokončených dej pryč, tady stačí záložky").
   *
   * Přepínač „Hledat i v dokončených" tu chvíli byl, ale patřil jinam - do
   * výběru projektu ve výkazu, kde se člověk mezi záložkami přepnout nemůže.
   * Tady jsou záložky na dosah, takže dvě místa, kde se říká totéž, jen
   * pletla.
   */
  const [page, setPage] = useState(0);
  // Uprava sloupcu primo v tabulce - tri tecky ve fialove liste, prejmenovani,
  // pretahovani a krizek, uplne stejne jako u horni listy portalu
  // (zadani 8. 9. 2026, rozsireno 9. 9. 2026).
  const [editing, setEditing] = useState(false);
  const zarizeni = useZarizeni();
  /** Sloupce zařízení, na kterém se právě kouká - ty se ukazují i upravují. */
  const mojeSloupce = zarizeni === 'MOBIL' ? (columnsMobil ?? columns) : columns;
  const [draft, setDraft] = useState<ColumnSetting[]>(mojeSloupce);
  const [saving, setSaving] = useState(false);
  const [labelError, setLabelError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) setDraft(mojeSloupce);
  }, [mojeSloupce, editing]);

  // Tlacitka rezimu uprav. Vykresluji se v liste NAD tabulkou (viz vyse) -
  // v hlavicce tabulky utikala mimo obraz, jakmile se sloupce roztahly.
  const editAkce = (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <button
        type="button"
        onClick={saveLabels}
        disabled={saving}
        className="bg-brand-purple text-white font-heading font-semibold text-xs rounded-lg px-4 py-1.5 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
      >
        {saving ? t('obecne.ukladam') : t('prehledProjektu.hotovo')}
      </button>
      <button
        type="button"
        onClick={() => {
          setDraft(mojeSloupce);
          setEditing(false);
          setLabelError(null);
        }}
        className="text-xs font-heading text-brand-purpleDark hover:underline"
      >
        {t('obecne.zrusit')}
      </button>
      <button
        type="button"
        onClick={resetLabels}
        disabled={saving}
        className="text-xs font-heading text-brand-purpleDark hover:underline disabled:opacity-60"
      >
        {t('prehledProjektu.obnovitVychozi')}
      </button>
    </span>
  );

  /**
   * NA TELEFONU JINÉ SLOUPCE NEŽ NA POČÍTAČI (zadání 14. 9. 2026: „v mobilu
   * bych omezil položky v přehledu projektu"; od 19. 9. 2026 si je každý
   * skládá sám: „jaké se mi zobrazují sloupce" jinak v mobilu a jinak na
   * počítači). Výchozí mobil = název, datum dokončení a stav.
   *
   * Tři tečky upravují sloupce zařízení, na kterém se právě kouká. Druhé
   * zařízení zůstává, jak je.
   */
  const zobrazene = visibleColumns(editing ? draft : mojeSloupce);
  const uzkaObrazovka = zarizeni === 'MOBIL' && zobrazene.length <= UZKA_TABULKA_NEJVYS;
  const skryte = (editing ? draft : mojeSloupce).filter((c) => c.hidden);

  function prejmenuj(key: string, label: string) {
    setDraft((cols) => cols.map((c) => (c.key === key ? { ...c, label } : c)));
  }

  /** Pretazeni: indexy prichazi z VIDITELNYCH sloupcu, prerovnava se cely seznam. */
  function presun(from: number, to: number) {
    setDraft((cols) => {
      const vid = cols.filter((c) => !c.hidden);
      const klicZ = vid[from]?.key;
      const klicNa = vid[to]?.key;
      if (!klicZ || !klicNa || klicZ === klicNa) return cols;
      const taheny = cols.find((c) => c.key === klicZ)!;
      const bez = cols.filter((c) => c.key !== klicZ);
      const cil = bez.findIndex((c) => c.key === klicNa);
      const kam = from < to ? cil + 1 : cil;
      const kopie = [...bez];
      kopie.splice(kam, 0, taheny);
      return kopie;
    });
  }

  function skryj(key: string) {
    setLabelError(null);
    setDraft((cols) => {
      // Prazdna tabulka nedava smysl - posledni sloupec nejde odebrat.
      if (cols.filter((c) => !c.hidden).length <= 1) {
        setLabelError(t('prehledProjektu.aspoJeden'));
        return cols;
      }
      return cols.map((c) => (c.key === key ? { ...c, hidden: true } : c));
    });
  }

  function vrat(key: string) {
    setLabelError(null);
    setDraft((cols) => cols.map((c) => (c.key === key ? { ...c, hidden: false } : c)));
  }

  async function saveLabels() {
    setSaving(true);
    setLabelError(null);
    try {
      // 1) Prejmenovani (jen Zuzo-labuzo) - nazvy jsou spolecne pro vsechny,
      //    ukladaji se ke spolecne podobe tabulky a jeji poradi se nemeni.
      const spolecne = spolecneSloupce ?? columns;
      const noveNazvy = new Map(draft.map((c) => [c.key, c.label]));
      const prejmenovano = spolecne.some((c) => (noveNazvy.get(c.key) ?? c.label) !== c.label);
      if (canEditLabels && prejmenovano) {
        const res = await fetch('/api/admin/column-labels', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tableKey: PROJECTS_TABLE_KEY,
            columns: spolecne.map((c) => ({ ...c, label: noveNazvy.get(c.key) ?? c.label })),
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setLabelError(hlaskaChyby(data, t, t('prehledProjektu.chybaNazvy')));
          return;
        }
      }

      // 2) Poradi a vyber sloupcu - vlastni, pro tohle zarizeni.
      const res = await fetch('/api/sloupce', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableKey: PROJECTS_TABLE_KEY,
          zarizeni,
          columns: draft.map((c) => ({ key: c.key, hidden: c.hidden })),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLabelError(hlaskaChyby(data, t, t('listou.chybaUlozeni')));
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setLabelError(t('listou.chybaUlozeni'));
    } finally {
      setSaving(false);
    }
  }

  async function resetLabels() {
    setSaving(true);
    setLabelError(null);
    try {
      // Vlastni sloupce tohoto zarizeni pryc - spolecne nazvy zustavaji.
      const res = await fetch(`/api/sloupce?tableKey=${PROJECTS_TABLE_KEY}&zarizeni=${zarizeni}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLabelError(hlaskaChyby(data, t, t('listou.chybaObnoveni')));
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setLabelError(t('listou.chybaObnoveni'));
    } finally {
      setSaving(false);
    }
  }
  /**
   * Řazení klikem na nadpis sloupce (zadání 5. 9. 2026).
   *
   * VÝCHOZÍ POŘADÍ SE LIŠÍ PODLE ZÁLOŽKY (zadání 11. 9. 2026: „řazení projektů
   * podle data dokončení od nejbližšího termínu, to zatím nejde"):
   *
   *  - Aktivní: nejbližší termín NAHOŘE. Je to seznam práce, která teprve
   *    čeká — co hoří, má být vidět první. Do teď se řadilo sestupně, takže
   *    nahoře stály nejvzdálenější termíny a ten nejbližší byl až na konci.
   *  - Dokončené: naposledy dokončené nahoře. Tam je to archiv a zajímá nás,
   *    co se stalo nedávno.
   *
   * Projekty bez data končí v obou případech dole (viz compareProjects).
   *
   * Když si člověk řazení přehodí sám, přepínání záložek už mu do něj nesahá —
   * jinak by mu jeho volba mizela pod rukama.
   */
  const VYCHOZI_RAZENI: Record<Tab, ProjectSort> = {
    active: { key: 'endDate', dir: 'asc' },
    finished: { key: 'endDate', dir: 'desc' },
  };
  const [sort, setSort] = useState<ProjectSort>(VYCHOZI_RAZENI.active);
  const razenoRucne = useRef(false);
  // Pořadí stavů drží stránka, ale po uložení se má tabulka přeřadit hned -
  // proto vlastní stav, ne jen prop (24. 9. 2026).
  const [stavyPoradi, setStavyPoradi] = useState<string[]>(poradiStavu ?? []);
  useEffect(() => {
    setStavyPoradi(poradiStavu ?? []);
  }, [poradiStavu]);
  const mapaStavu = useMemo(
    () => new Map(stavyPoradi.map((nazev, i) => [nazev, i])),
    [stavyPoradi],
  );

  function handleSort(key: ProjectSortKey) {
    razenoRucne.current = true;
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : {
            key,
            // U dat se zacina od nejblizsiho, u cisel a priority od nejvyssiho.
            dir: key === 'pageCount' || key === 'priority' ? 'desc' : 'asc',
          },
    );
    setPage(0);
  }

  const hledanyText = query.trim();
  const source = tab === 'active' ? active : finished;
  const filtered = useMemo(() => {
    const rows = source.filter((p) => matches(p, hledanyText));
    return rows.sort((a, b) => compareProjects(a, b, sort, mapaStavu));
  }, [source, hledanyText, sort, mapaStavu]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  function switchTab(next: Tab) {
    setTab(next);
    // Vlastni volbu cloveka prepinani zalozek neprepisuje - viz poznamka
    // u VYCHOZI_RAZENI.
    if (!razenoRucne.current) setSort(VYCHOZI_RAZENI[next]);
    setPage(0);
  }

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'active', label: t('prehledProjektu.zalozkaAktivni'), count: active.length },
    { key: 'finished', label: t('prehledProjektu.zalozkaDokoncene'), count: finished.length },
  ];

  // Věta o počtu zůstává jeden klíč; dělí se až tady, ať číslo může být
  // v tabular-nums (pravidlo 7 v docs/preklad-portalu.md).
  const [predPoctem, zaPoctem] = prelozitKolem(jazyk, 'prehledProjektu.zobrazeno', 'celkem', {
    od: currentPage * PAGE_SIZE + 1,
    do: currentPage * PAGE_SIZE + visible.length,
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-4 flex-wrap border-b border-line">
        <div className="flex items-center gap-1">
          {tabs.map((t) => {
            const isActive = t.key === tab;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => switchTab(t.key)}
                className={`px-4 py-2.5 text-sm font-heading font-semibold rounded-t-lg -mb-px border border-b-0 transition-colors ${
                  isActive
                    ? 'bg-surface border-line text-brand-purple'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {t.label} <span className="tabular-nums">({t.count})</span>
              </button>
            );
          })}
        </div>

        <div className="hidden sm:flex items-start gap-3 mb-2 flex-wrap">{novyProjekt}</div>
      </div>

      {/* HLEDÁNÍ MÁ VLASTNÍ ŘÁDEK, a to vlevo (zadání 11. 9. 2026: „chtělo by
          to tam dát možnost nějakého hledání lupou fulltextem, jinak se z toho
          lidi zblázní rolovat tolik položek").
          Políčko tu bylo i dřív, jenže vpravo nahoře - přesně tam, kam sedí
          otevřený panel chatu, takže ho přes něj nebylo vidět. */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[240px] max-w-[520px]">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder={t('prehledProjektu.hledatPole')}
            aria-label={t('prehledProjektu.hledatPopis')}
            className="w-full rounded-lg border border-line bg-surface pl-10 pr-3 py-2.5 text-sm font-heading text-ink outline-none focus:border-brand-purple"
          />
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
        </div>

        {/* OD PRVNÍ FREKVENCE (připomínka Helči 15. 10. 2026: „hodilo by se
            mi, kdybych si mohla ty projekty seřadit právě od první
            frekvence").

            Je to TLAČÍTKO, ne hlavička sloupce: pro sloupec s termínem už
            v tabulce není místo (15. 10. 2026: „tam už ale není prostor pro
            další sloupec"), takže není na co v hlavičce klikat. Sedí vedle
            hledání a Pořadí stavů, tedy tam, kde se s přehledem stejně
            pracuje. Druhé klepnutí řazení vrátí na název. */}
        <button
          type="button"
          onClick={() =>
            handleSort(sort.key === 'prvniFrekvence' ? 'name' : 'prvniFrekvence')
          }
          title={t('prehledProjektu.odPrvniFrekvencePopis')}
          aria-pressed={sort.key === 'prvniFrekvence'}
          className={`shrink-0 inline-flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-heading font-semibold transition-colors ${
            sort.key === 'prvniFrekvence'
              ? 'border-brand-purple bg-brand-purple/15 text-brand-purpleLight'
              : 'border-line bg-surface text-ink hover:border-brand-purple'
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="w-3.5 h-3.5"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M3 10h18M8 3v4M16 3v4" />
          </svg>
          {t('prehledProjektu.odPrvniFrekvence')}
        </button>

        {/* Pořadí stavů v tabulce (24. 9. 2026) - vedle hledání, ať je po ruce
            tam, kde se s přehledem pracuje. */}
        {stavyPoradi.length > 0 && (
          <PoradiStavu
            poradi={stavyPoradi}
            onZmena={(nove) => {
              setStavyPoradi(nove);
              razenoRucne.current = true;
              setSort({ key: 'statusName', dir: 'asc' });
              setPage(0);
            }}
            muzeMenit={Boolean(canEditStatus)}
          />
        )}
      </div>

      {editing && (
        <div className="flex flex-col gap-2">
          {/* Hotovo / Zrušit patří SEM, ne do hlavičky tabulky. V režimu úprav
              se sloupce roztáhnou, tabulka přeteče do stran a tlačítka
              v posledním sloupci skončila mimo obraz - z úprav pak nebylo jak
              vyjet ani je uložit (zpráva uživatele 9. 9. 2026: "když to dám
              editovat, tak se to pak nedá uložit ani z toho vyjet"). Lišta nad
              tabulkou je vidět vždycky, ať je tabulka jakkoliv široká. */}
          <div className="flex items-center gap-3 flex-wrap rounded-card border border-brand-purple bg-tint px-3 py-2">
            <p className="text-xs font-body text-brand-purpleDark m-0 flex-1 min-w-[220px]">
              <strong>
                {t('prehledProjektu.sloupceProZarizeni', {
                  zarizeni: t(`listou.zarizeni.${zarizeni}`),
                })}
              </strong>{' '}
              {t('prehledProjektu.sloupceNapoveda')}
              {canEditLabels ? ` ${t('prehledProjektu.prejmenovaniProVsechny')}` : ''}
            </p>
            {editAkce}
          </div>
          {skryte.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-body text-muted">
                {t('prehledProjektu.odebraneSloupce')}
              </span>
              {skryte.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => vrat(c.key)}
                  title={t('prehledProjektu.vratitSloupec', { nazev: c.label })}
                  className="inline-flex items-center gap-1 rounded-pill border border-brand-purple bg-surface px-3 py-1 text-xs font-heading font-semibold text-brand-purple hover:bg-tint transition-colors"
                >
                  + {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {labelError && (
        <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 m-0">{labelError}</p>
      )}

      <InternalProjectsTable
        sort={sort}
        onSort={handleSort}
        jazyk={jazyk}
        projects={visible}
        columns={zobrazene}
        uzke={uzkaObrazovka && !editing}
        editing={editing}
        canEditColumns
        canRenameColumns={canEditLabels}
        canEditStatus={canEditStatus}
        manazeri={manazeri}
        onStartEditing={() => {
          setDraft(mojeSloupce);
          setEditing(true);
          setLabelError(null);
        }}
        onLabelChange={prejmenuj}
        onMoveColumn={presun}
        onHideColumn={skryj}
        emptyText={
          hledanyText
            ? tab === 'active'
              ? t('prehledProjektu.nenalezenoAktivni')
              : t('prehledProjektu.nenalezeno')
            : tab === 'active'
              ? t('prehledProjektu.zadneRozpracovane')
              : (finishedNote ?? t('prehledProjektu.zadneDokoncene'))
        }
      />

      {filtered.length > 0 && (
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <span className="text-xs font-body text-muted">
            {predPoctem}
            <span className="tabular-nums">{filtered.length}</span>
            {zaPoctem}
          </span>
          {pageCount > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={currentPage === 0}
                className="bg-surface border border-line text-ink font-heading font-semibold text-xs rounded-lg px-4 py-2 hover:bg-field transition-colors disabled:opacity-40"
              >
                {t('prehledProjektu.predchozi')}
              </button>
              <span className="text-xs font-heading text-muted tabular-nums">
                {currentPage + 1} / {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                disabled={currentPage >= pageCount - 1}
                className="bg-surface border border-line text-ink font-heading font-semibold text-xs rounded-lg px-4 py-2 hover:bg-field transition-colors disabled:opacity-40"
              >
                {t('prehledProjektu.dalsi')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
