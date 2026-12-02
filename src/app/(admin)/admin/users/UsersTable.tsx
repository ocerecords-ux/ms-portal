'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { barvaLokace, popisekLokace } from '@/lib/lokaceHercu';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { kodJazyka, type Jazyk } from '@/lib/jazyk';

/**
 * Tabulka uživatelů v administraci (zadání 9. 9. 2026: „aby byl nejdřív
 * sloupec Jméno. A pak udělej, aby se uživatelé dali řadit stisknutím na
 * název sloupce").
 *
 * Čtyři záložky (Mediaspace / Klienti / Herci / filtr podle firmy) měly dřív
 * čtyři skoro stejné tabulky opsané pod sebou - lišily se jedním prostředním
 * sloupcem. Teď je to jedna tabulka a záložka si jen řekne, které sloupce chce.
 *
 * Řadí se v prohlížeči, ne dotazem na server: uživatelů jsou desítky, takže je
 * to okamžité a nestojí to další načtení stránky.
 */

export type UsersColumn =
  | 'jmeno'
  | 'kod'
  | 'email'
  | 'telefon'
  | 'role'
  | 'narozeni'
  | 'lokace'
  | 'firma'
  | 'aktivni'
  | 'chybi';

export type UserRow = {
  id: string;
  code: string | null;
  name: string;
  email: string;
  phone: string | null;
  roleLabel: string;
  active: boolean;
  photoUrl: string | null;
  /** Superadmin - rozdává přístupy do sekcí (28. 9. 2026). */
  superadmin?: boolean;
  /** Už naformatované datum + hodnota na řazení. */
  birthDate: string | null;
  birthDateMs: number | null;
  /** Lokace textem - kvuli razeni. */
  studioLocations: string | null;
  /** Lokace jednotlive - kvuli barevnym odznakum (zadani 10. 9. 2026). */
  lokace: string[];
  companyName: string | null;
  companyId: string | null;
  /**
   * Co hercovi chybí k vyplacení (2. 12. 2026) - už popsané, ať se pravidlo
   * nepočítá podruhé v prohlížeči. Viz lib/chybejiciUdaje.ts.
   */
  chybi?: string[];
};

/** Klic nadpisu sloupce ve slovniku - vlastni text uz dosadi t(). */
const NADPISY: Record<UsersColumn, string> = {
  jmeno: 'uzivatel.sl.jmeno',
  kod: 'uzivatel.sl.kod',
  email: 'uzivatel.sl.email',
  telefon: 'uzivatel.sl.telefon',
  role: 'uzivatel.sl.role',
  narozeni: 'uzivatel.sl.narozeni',
  lokace: 'uzivatel.sl.lokace',
  firma: 'uzivatel.sl.firma',
  aktivni: 'uzivatel.sl.aktivni',
  // Vlastní text, ne klíč: slovník drží překladová dávka a nové klíče by
  // se jí pletly pod ruku. Sloupec je zatím jen v české administraci.
  chybi: '',
};

/** Hodnota, podle které se sloupec řadí. null = prázdno, patří vždy dozadu. */
function hodnota(row: UserRow, sloupec: UsersColumn): string | number | null {
  switch (sloupec) {
    case 'jmeno':
      return row.name || row.email;
    case 'kod':
      return row.code;
    case 'email':
      return row.email;
    case 'telefon':
      return row.phone;
    case 'chybi':
      // Záporně, ať jsou při prvním kliknutí nahoře ti, komu chybí nejvíc.
      return row.chybi && row.chybi.length > 0 ? -row.chybi.length : null;
    case 'role':
      return row.roleLabel;
    case 'narozeni':
      return row.birthDateMs;
    case 'lokace':
      return row.studioLocations;
    case 'firma':
      return row.companyName;
    case 'aktivni':
      // Aktivní napřed při vzestupném řazení.
      return row.active ? 0 : 1;
  }
}

// Jazyk chodi parametrem - funkce stoji mimo komponentu, hook by tu nefungoval.
// Podle nej se radi i text: v anglictine uz jsou popisky rolí anglicky, takze
// ceske razeni by u nich davalo jine poradi.
function porovnej(jazyk: Jazyk, a: UserRow, b: UserRow, sloupec: UsersColumn, dir: 'asc' | 'desc'): number {
  const x = hodnota(a, sloupec);
  const y = hodnota(b, sloupec);

  // Prázdné hodnoty jdou vždycky nakonec, ať se řadí kterýmkoliv směrem -
  // jinak by půlka tabulky byla po kliknutí jen samé pomlčky.
  const prazdneX = x === null || x === '';
  const prazdneY = y === null || y === '';
  if (prazdneX && prazdneY) return 0;
  if (prazdneX) return 1;
  if (prazdneY) return -1;

  const smer = dir === 'asc' ? 1 : -1;
  if (typeof x === 'number' && typeof y === 'number') return (x - y) * smer;
  return String(x).localeCompare(String(y), kodJazyka(jazyk), { numeric: true }) * smer;
}

function Sipka({ dir }: { dir: 'asc' | 'desc' | null }) {
  if (!dir) {
    return (
      <span className="inline-block opacity-40 ml-1" aria-hidden="true">
        ↕
      </span>
    );
  }
  return (
    <span className="inline-block ml-1" aria-hidden="true">
      {dir === 'asc' ? '↑' : '↓'}
    </span>
  );
}

export function UsersTable({
  rows,
  columns,
  emptyText,
}: {
  rows: UserRow[];
  columns: UsersColumn[];
  emptyText: string;
}) {
  const jazyk = useJazyk();
  const t = usePreklad();
  const [sort, setSort] = useState<{ key: UsersColumn; dir: 'asc' | 'desc' }>({ key: 'jmeno', dir: 'asc' });

  const serazene = useMemo(
    () => [...rows].sort((a, b) => porovnej(jazyk, a, b, sort.key, sort.dir)),
    [jazyk, rows, sort],
  );

  function prepni(sloupec: UsersColumn) {
    setSort((s) => (s.key === sloupec ? { key: sloupec, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: sloupec, dir: 'asc' }));
  }

  const bunka = 'px-4 py-3.5 text-sm font-heading whitespace-nowrap';

  return (
    <div className="bg-surface rounded-card border border-line overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse">
          <thead>
            <tr className="bg-bar text-white font-heading text-xs">
              {columns.map((sloupec) => {
                const aktivni = sort.key === sloupec;
                return (
                  <th key={sloupec} className="text-left px-4 py-3.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => prepni(sloupec)}
                      aria-sort={aktivni ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      title={t('uzivatel.seraditPodle', { sloupec: t(NADPISY[sloupec]) })}
                      className={`font-heading text-xs hover:text-brand-purpleLight transition-colors ${
                        aktivni ? 'text-brand-purpleLight' : 'text-white'
                      }`}
                    >
                      {sloupec === 'chybi' ? 'Chybí' : t(NADPISY[sloupec])}
                      <Sipka dir={aktivni ? sort.dir : null} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {serazene.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-muted text-sm font-body">
                  {emptyText}
                </td>
              </tr>
            )}
            {serazene.map((u) => (
              <tr key={u.id} className="border-t border-line hover:bg-surfaceSoft">
                {columns.map((sloupec) => {
                  switch (sloupec) {
                    case 'jmeno':
                      return (
                        <td key={sloupec} className="px-4 py-3.5 font-heading font-semibold text-sm whitespace-nowrap">
                          <Link href={`/admin/users/${u.id}`} className="text-ink hover:text-brand-purple no-underline">
                            {u.photoUrl && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={u.photoUrl}
                                alt=""
                                className="w-6 h-6 rounded-full object-cover inline-block mr-2 align-middle"
                              />
                            )}
                            {u.name || u.email}
                          </Link>
                          {/* KDO JE SUPERADMIN (zadání 28. 9. 2026: „někde by
                              v těch uživatelích mělo být jasně označené, kdo
                              je super admin"). Jsou dva a rozdávají přístupy
                              do sekcí - patří to k jménu, ne do sloupce. */}
                          {u.superadmin && (
                            <span
                              title={t('uzivatel.superadminPopis')}
                              className="ml-2 align-middle inline-block rounded-pill border border-brand-purple/60 bg-brand-purple/10 px-2 py-0.5 text-[10px] font-heading font-semibold uppercase tracking-wide text-brand-purple"
                            >
                              {t('uzivatel.superadmin')}
                            </span>
                          )}
                        </td>
                      );
                    case 'kod':
                      return (
                        <td key={sloupec} className={`${bunka} text-muted tabular-nums`}>
                          {u.code || '—'}
                        </td>
                      );
                    case 'email':
                      return (
                        <td key={sloupec} className={bunka}>
                          {u.email}
                        </td>
                      );
                    case 'telefon':
                      return (
                        <td key={sloupec} className={`${bunka} tabular-nums`}>
                          {u.phone || '—'}
                        </td>
                      );
                    case 'role':
                      return (
                        <td key={sloupec} className={bunka}>
                          {u.roleLabel}
                        </td>
                      );
                    case 'narozeni':
                      return (
                        <td key={sloupec} className={`${bunka} text-muted tabular-nums`}>
                          {u.birthDate || '—'}
                        </td>
                      );
                    case 'lokace':
                      // Barevny odznak misto textu (zadani 10. 9. 2026) -
                      // "MS Studio - " ma kazda lokace stejne, takze v seznamu
                      // jen zabira misto a nic nerozlisuje.
                      return (
                        <td key={sloupec} className="px-4 py-3.5 text-sm font-heading text-muted">
                          {u.lokace.length > 0 ? (
                            <span className="inline-flex flex-wrap gap-1">
                              {u.lokace.map((l) => (
                                <span
                                  key={l}
                                  title={l}
                                  className={`inline-flex items-center rounded-pill px-2.5 py-0.5 text-xs font-heading font-semibold whitespace-nowrap ${barvaLokace(l)}`}
                                >
                                  {popisekLokace(l, jazyk)}
                                </span>
                              ))}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      );
                    case 'firma':
                      return (
                        <td key={sloupec} className="px-4 py-3.5 text-sm font-heading text-muted">
                          {u.companyName && u.companyId ? (
                            <Link href={`/admin/companies/${u.companyId}`} className="hover:text-brand-purple">
                              {u.companyName}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                      );
                    case 'chybi':
                      return (
                        <td key={sloupec} className="px-4 py-3.5">
                          {u.chybi && u.chybi.length > 0 ? (
                            <span className="inline-flex flex-wrap items-center gap-1">
                              {u.chybi.map((co) => (
                                <span
                                  key={co}
                                  className="rounded-pill border border-danger/50 bg-dangerTint px-2 py-0.5 text-[11px] font-heading text-danger whitespace-nowrap"
                                >
                                  {co}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="text-sm font-heading text-status-done">✓</span>
                          )}
                        </td>
                      );
                    case 'aktivni':
                      return (
                        <td key={sloupec} className={bunka}>
                          {u.active ? t('obecne.ano') : <span className="text-danger">{t('obecne.ne')}</span>}
                        </td>
                      );
                  }
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
