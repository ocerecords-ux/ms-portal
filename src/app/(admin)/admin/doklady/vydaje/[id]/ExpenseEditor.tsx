'use client';

import { TlacitkoSmazat } from '@/components/TlacitkoSmazat';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Currency, PaymentMethod } from '@prisma/client';
import { formatMoney, minorToInput, parseMoneyToMinor } from '@/lib/doklady';
import { nazevZpusobuUhrady, zpusobyUhrady } from '@/lib/uctenka';
import { CURRENCIES, nazevMeny } from '@/lib/doklady';
import { PrilohyVydaje, type DalsiPriloha } from './PrilohyVydaje';
import { UhradyVydaje, type UhradaRadek } from './UhradyVydaje';
import { EXPENSE_VAT_RATES, expenseTotalMinor, stavUhrady, uhrazenoMinor, zbyvaMinor } from '@/lib/expenses';
import { formatRate, toCzkMinor } from '@/lib/cnb';
import { ProjectSelect, type ProjectChoice } from '../../ProjectSelect';
import { VyberPole } from '@/components/VyberPole';
import { DatumPole } from '@/components/DatumPole';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { formatDatum, formatDatumCas, kodJazyka, prelozitKolem, type Jazyk } from '@/lib/jazyk';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { terminPlatby as spoctiTermin } from '@/lib/terminPlatby';

type Expense = {
  id: string;
  number: string;
  supplierCompanyId: string;
  supplierName: string;
  supplierLabel: string;
  categoryId: string;
  issuerName: string | null;
  currency: Currency;
  exchangeRate: number;
  exchangeRateDate: string | null;
  description: string;
  amountExVatMinor: number;
  vatRate: number;
  issueDate: string;
  dueDate: string;
  paid: boolean;
  paidAt: string | null;
  paymentMethod: PaymentMethod;
  attachmentUrl: string | null;
  attachmentName: string | null;
  note: string;
  caflouProjectId: string;
  projectName: string | null;
  // Doklad ze schranky (zadani 12. 9. 2026) - nez ho ucetni zaradi, visi
  // v zalozce Nezarazene a nepocita se do souctu.
  stav: 'NEZARAZENY' | 'ZARAZENY';
  mailOd: string | null;
  mailPredmet: string | null;
  mailPrijatoAt: string | null;
  navrhJson: string | null;
  /**
   * FAKTURA OD TÝMU (zadání 16. 12. 2026). Jméno toho, kdo ji nahrál ve
   * Výkazech; `null` u dokladu ze schránky nebo ručně zadané účtenky -
   * tam se předpokládaný termín platby neřeší.
   */
  nahralJmeno: string | null;
  odTymu: boolean;
  /** Ručně nastavený termín (YYYY-MM-DD), prázdné = platí splatnost. */
  terminPlatby: string;
  terminPlatbyKdo: string | null;
  terminPlatbyAt: string | null;
};

/** Co model z prilohy vycetl - zajima nas jistota a pripadna chyba. */
type Navrh = { jistota?: number | null; chyba?: string | null };

/** Co vrátí čtení přílohy - tvar drží route .../precti (10. 12. 2026). */
type Vyctene = {
  number: string | null;
  supplierName: string | null;
  description: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  vatRate: number;
  amountExVatMinor: number;
  paymentMethod: string | null;
};

function prectiNavrh(json: string | null): Navrh | null {
  if (!json) return null;
  try {
    const data = JSON.parse(json) as Navrh;
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/**
 * Pás nad dokladem, který přišel e-mailem.
 *
 * Účetní musí na první pohled vidět dvě věci: odkud doklad je (aby poznala
 * fakturu herce od faktury za nájem ještě před otevřením přílohy) a nakolik
 * se dá věřit vyplněným číslům. Vyčtené údaje jsou návrh, ne pravda —
 * u naskenované faktury se model může seknout v číslici a v účetnictví by to
 * nadělalo víc škody než ruční přepsání.
 */
function PasZeSchranky({ expense }: { expense: Expense }) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const navrh = prectiNavrh(expense.navrhJson);
  const jistota = typeof navrh?.jistota === 'number' ? Math.round(navrh.jistota * 100) : null;

  const stavCteni = navrh?.chyba
    ? t('vydaj.schrankaCteniChyba', { chyba: navrh.chyba })
    : navrh
      ? jistota !== null
        ? t('vydaj.schrankaCteniJistota', { jistota })
        : t('vydaj.schrankaCteniHotovo')
      : t('vydaj.schrankaCteniCeka');

  return (
    <div className="bg-tint border border-brand-purple/40 rounded-card px-5 py-4 flex flex-col gap-1">
      <span className="text-xs font-heading font-semibold uppercase tracking-wide text-brand-purpleDark">
        {t('vydaj.schrankaPas')}
      </span>
      {expense.mailOd && (
        <span className="text-sm font-body text-ink">
          {/* Odesilatel je tucne, veta zustava jeden klic - viz prelozitKolem. */}
          {(() => {
            const [pred, za] = prelozitKolem(jazyk, 'vydaj.schrankaOd', 'odesilatel');
            return (
              <>
                {pred}
                <span className="font-heading">{expense.mailOd}</span>
                {za}
              </>
            );
          })()}
        </span>
      )}
      {expense.mailPredmet && (
        <span className="text-sm font-body text-muted">
          {t('vydaj.schrankaPredmet', { predmet: expense.mailPredmet })}
        </span>
      )}
      {expense.mailPrijatoAt && (
        <span className="text-xs font-body text-muted">
          {t('vydaj.schrankaPrislo', { kdy: formatDateTime(jazyk, expense.mailPrijatoAt) })}
        </span>
      )}
      <span className={`text-xs font-body mt-1 ${navrh?.chyba ? 'text-danger' : 'text-muted'}`}>{stavCteni}</span>
    </div>
  );
}

// Pomocna funkce mimo komponentu - jazyk si bere parametrem, hook by tu nefungoval.
function formatDateTime(jazyk: Jazyk, iso: string | null): string {
  if (!iso) return '';
  return formatDatumCas(jazyk, new Date(iso), '');
}

/** Detail přijatého dokladu - úprava, přepnutí úhrady a příloha. */
export function ExpenseEditor({
  expense,
  categories,
  companies,
  projects,
  dalsiPrilohy,
  uhrady,
  smiTermin,
  zadost,
}: {
  expense: Expense;
  categories: { id: string; name: string }[];
  companies: { id: string; name: string }[];
  projects: ProjectChoice[];
  dalsiPrilohy: DalsiPriloha[];
  /** Jednotlivé úhrady, když se doklad platí na vícekrát (25. 9. 2026). */
  uhrady: UhradaRadek[];
  /**
   * Smí se tu posunout předpokládaný termín platby? Jen Žůžo-labůžo
   * (superadmin) - rozhodnutí 16. 12. 2026. Ostatní ho jen vidí.
   */
  smiTermin: boolean;
  /**
   * ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU (zadání 16. 12. 2026: „ještě bych nastavil, že
   * si můžou třikrát za rok požádat zvukaři o okamžité proplacení faktury
   * nebo její část"). Poslední žádost u tohohle dokladu, nebo nic.
   */
  zadost: {
    id: string;
    stav: 'CEKA' | 'SCHVALENO' | 'ZAMITNUTO';
    jmeno: string | null;
    castkaMinor: number;
    duvod: string | null;
    podanoAt: string;
    odpoved: string | null;
    slibenoNa: string | null;
    rozhodlJmeno: string | null;
  } | null;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const router = useRouter();
  const [form, setForm] = useState({
    number: expense.number,
    supplierCompanyId: expense.supplierCompanyId,
    supplierName: expense.supplierName,
    categoryId: expense.categoryId,
    caflouProjectId: expense.caflouProjectId,
    description: expense.description,
    amount: minorToInput(expense.amountExVatMinor),
    vatRate: expense.vatRate,
    dueDate: expense.dueDate,
    note: expense.note,
    // Zpetne upravy (21. 9. 2026) - i datum, mena a zpusob uhrady.
    issueDate: expense.issueDate,
    currency: expense.currency,
    paymentMethod: expense.paymentMethod,
    // Předpokládaný termín platby u faktury od týmu (16. 12. 2026).
    terminPlatby: expense.terminPlatby,
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cte, setCte] = useState(false);
  const nezarazeny = expense.stav === 'NEZARAZENY';

  /**
   * Předpokládaný termín platby (16. 12. 2026). Počítá se ze SPLATNOSTI
   * V FORMULÁŘI, ne z uloženého dokladu: kdo opraví splatnost a hned se
   * podívá na nápovědu, má vidět, co se po uložení slíbí.
   */
  const terminKZobrazeni = spoctiTermin({
    dueDate: form.dueDate || null,
    terminPlatby: form.terminPlatby || null,
  });
  const terminZeSplatnosti = form.dueDate ? new Date(`${form.dueDate}T00:00:00.000Z`) : null;

  /**
   * ROZHODNUTÍ O ŽÁDOSTI O DŘÍVĚJŠÍ ÚHRADU (16. 12. 2026). Schválení je
   * slib na konkrétní den - přepíše se tím i termín úhrady, takže se den
   * objeví ve Výkazech u toho, kdo žádal. Výchozí je dnešek.
   */
  const [slibDatum, setSlibDatum] = useState(() => new Date().toISOString().slice(0, 10));
  const [odpovedText, setOdpovedText] = useState('');
  const [rozhoduji, setRozhoduji] = useState(false);

  async function rozhodni(schvalit: boolean) {
    if (!zadost || rozhoduji) return;
    setRozhoduji(true);
    const res = await fetch(`/api/admin/proplaceni/${zadost.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schvalit, datum: slibDatum, odpoved: odpovedText }),
    }).catch(() => null);
    setRozhoduji(false);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null);
      setError(hlaskaChyby(data, t, t('proplaceni.chybaUlozeni')));
      return;
    }
    router.refresh();
  }

  /**
   * Přečte přílohu znovu a vyplní tím políčka. Co má rozepsané účetní, se tím
   * zahodí, takže se to děje jen na její kliknutí.
   *
   * POLÍČKA SE PŘEPISUJÍ Z ODPOVĚDI (oprava 10. 12. 2026: „proč to nenačetlo?
   * Je to úplně jednoduchý doklad"). Do té doby tu stál jen `router.refresh()`
   * - ten překreslí pás nad dokladem, jenže `form` je stav, který vznikl při
   * otevření stránky a novými daty se sám nepřepíše. Nahoře proto svítilo
   * „vyčteno s jistotou 97 %" a dole zůstala prázdná částka a chybějící číslo
   * faktury; kdo pak dal Uložit, poslal na server zpátky to prázdno a vyčtené
   * údaje byly pryč. Teď čtení vrací i hodnoty a formulář si je vezme.
   */
  async function nactiZPrilohy() {
    setCte(true);
    setError(null);
    const res = await fetch(`/api/admin/expenses/${expense.id}/precti`, { method: 'POST' }).catch(
      () => null,
    );
    setCte(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { hlaska?: string } | null;
      setError(t('vydaj.nacistZPrilohyChyba', { chyba: data?.hlaska ?? '' }));
      return;
    }
    const data = (await res.json().catch(() => null)) as { vyctene?: Vyctene | null } | null;
    const v = data?.vyctene;
    if (v) {
      setForm((f) => ({
        ...f,
        number: v.number ?? '',
        supplierName: v.supplierName ?? '',
        description: v.description ?? '',
        amount: minorToInput(v.amountExVatMinor),
        vatRate: v.vatRate,
        issueDate: v.issueDate,
        dueDate: v.dueDate ?? '',
        currency: v.currency as Currency,
        paymentMethod: (v.paymentMethod ?? f.paymentMethod) as PaymentMethod,
      }));
      setSaved(false);
    }
    router.refresh();
  }

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  }

  const amountMinor = parseMoneyToMinor(form.amount);
  const total = expenseTotalMinor(amountMinor, form.vatRate);

  /**
   * Stav úhrady se počítá z ULOŽENÝCH čísel, ne z rozepsaného formuláře -
   * jinak by „zbývá" skákalo při každém ťuknutí do částky.
   */
  const celkemUlozene = expenseTotalMinor(expense.amountExVatMinor, expense.vatRate);
  const jizUhrazeno = uhrazenoMinor(uhrady, celkemUlozene, expense.paid);
  const zbyva = zbyvaMinor(celkemUlozene, jizUhrazeno);
  const stavPlatby = stavUhrady(celkemUlozene, jizUhrazeno);
  // Jakmile je zapsaná první úhrada, platí součet úhrad - přepínač
  // uhrazeno/neuhrazeno by proti němu jen lhal.
  const podleUhrad = uhrady.length > 0;

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch(`/api/admin/expenses/${expense.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          number: form.number,
          supplierCompanyId: form.supplierCompanyId || null,
          supplierName: form.supplierName,
          categoryId: form.categoryId || null,
          caflouProjectId: form.caflouProjectId || null,
          description: form.description,
          amountExVatMinor: amountMinor,
          vatRate: form.vatRate,
          dueDate: form.dueDate || null,
          note: form.note,
          issueDate: form.issueDate,
          paymentMethod: form.paymentMethod,
          ...(form.currency !== expense.currency ? { currency: form.currency } : {}),
          // Termín jde na server jen od toho, kdo ho smí měnit, a jen
          // u faktury od týmu - jinde ho routa stejně odmítne.
          ...(smiTermin && expense.odTymu ? { terminPlatby: form.terminPlatby || null } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('vydaj.ulozeniSelhalo')));
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError(t('vydaj.ulozeniSelhalo'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * Zařazení dokladu ze schránky mezi výdaje (zadání 12. 9. 2026).
   *
   * Uloží se to, co je zrovna ve formuláři, a teprve pak se doklad přepne -
   * jinak by se mezi výdaji objevil s nepřekontrolovanými čísly. Kategorii
   * chceme mít vyplněnou: zařadit doklad bez ní znamená mít ho pak
   * v přehledech všude a nikde.
   */
  async function zarad() {
    if (!form.categoryId) {
      setError(t('vydaj.zarazeniChybiKategorie'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/expenses/${expense.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          number: form.number,
          supplierCompanyId: form.supplierCompanyId || null,
          supplierName: form.supplierName,
          categoryId: form.categoryId,
          caflouProjectId: form.caflouProjectId || null,
          description: form.description,
          amountExVatMinor: amountMinor,
          vatRate: form.vatRate,
          dueDate: form.dueDate || null,
          note: form.note,
          issueDate: form.issueDate,
          paymentMethod: form.paymentMethod,
          ...(form.currency !== expense.currency ? { currency: form.currency } : {}),
          stav: 'ZARAZENY',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('vydaj.zarazeniSelhalo')));
        return;
      }
      router.push('/admin/doklady/vydaje?tab=nezarazene');
      router.refresh();
    } catch {
      setError(t('vydaj.zarazeniSelhalo'));
    } finally {
      setSaving(false);
    }
  }

  async function togglePaid() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/expenses/${expense.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paid: !expense.paid }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(hlaskaChyby(data, t, t('vydaj.ulozeniSelhalo')));
        return;
      }
      router.refresh();
    } catch {
      setError(t('vydaj.ulozeniSelhalo'));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/expenses/${expense.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(hlaskaChyby(data, t, t('mazani.nezdarilo')));
        return;
      }
      router.push('/admin/doklady/vydaje');
      router.refresh();
    } catch {
      setError(t('mazani.nezdarilo'));
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    'rounded-lg border border-line bg-field px-3 py-2 text-ink font-heading text-sm outline-none focus:border-brand-purple w-full';

  return (
    <div className="flex flex-col gap-5">
      {nezarazeny && <PasZeSchranky expense={expense} />}
      <div className="bg-surface rounded-card border border-line shadow-sm p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-display text-2xl text-ink">{expense.supplierLabel}</span>
          <span
            className={`inline-flex items-center text-xs font-heading font-semibold px-2.5 py-1 rounded-pill ${
              expense.paid
                ? 'bg-okTint text-status-done'
                : stavPlatby === 'CAST'
                  ? 'bg-warnTint text-status-progress'
                  : 'bg-tint text-brand-purpleDark'
            }`}
          >
            {nezarazeny
              ? t('vydaj.stavNezarazeno')
              : expense.paid
                ? t('vydaj.stavUhrazeno')
                : stavPlatby === 'CAST'
                  ? t('vydaj.stavZbyva', { castka: formatMoney(zbyva, expense.currency, jazyk) })
                  : t('vydaj.stavNeuhrazeno')}
          </span>
          {/* Cim se platilo (zadani 10. 9. 2026) - u uctenky z benzinky je to
              to hlavni, proc uz je oznacena jako uhrazena. */}
          <span className="text-xs font-body text-muted">{nazevZpusobuUhrady(expense.paymentMethod, jazyk)}</span>
          {expense.paidAt && (
            <span className="text-xs font-body text-muted">{formatDateTime(jazyk, expense.paidAt)}</span>
          )}
          {expense.issuerName && (
            <span className="text-xs font-body text-muted">
              {t('vydaj.zaFirmu', { firma: expense.issuerName })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {nezarazeny && (
            <button
              type="button"
              onClick={zarad}
              disabled={saving}
              className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
            >
              {t('vydaj.zaraditMeziVydaje')}
            </button>
          )}
          {/* Doklad placený na vícekrát se přepíná zápisem úhrad dole, ne tímhle
              tlačítkem (25. 9. 2026). */}
          {!podleUhrad && (
            <button
              type="button"
              onClick={togglePaid}
              disabled={saving}
              className={`font-heading font-semibold text-sm rounded-lg px-4 py-2 transition-colors disabled:opacity-60 ${
                expense.paid
                  ? 'border border-line text-ink hover:bg-field'
                  : 'bg-brand-green text-onAccent hover:brightness-95'
              }`}
            >
              {expense.paid ? t('vydaj.zrusitUhradu') : t('vydaj.oznacitUhrazeny')}
            </button>
          )}
          {/* ČTENÍ Z PŘÍLOHY NA TLAČÍTKO (20. 11. 2026: „potřebuju ještě, ať
              si to načte z faktury ty údaje"). Dřív se četlo jen jednou
              v dávce u schránky; když to neprošlo, nebylo jak to zopakovat. */}
          {expense.attachmentUrl && (
            <button
              type="button"
              onClick={nactiZPrilohy}
              disabled={saving || cte}
              className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-field transition-colors disabled:opacity-60"
            >
              {cte ? t('vydaj.nacitamZPrilohy') : t('vydaj.nacistZPrilohy')}
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
          >
            {saving ? t('obecne.ukladam') : t('obecne.ulozit')}
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-4 py-3 m-0">{error}</p>}
      {saved && (
        <p className="text-sm text-ink bg-tint border border-line rounded-lg px-4 py-3 m-0">
          {t('vydaj.ulozeno')}
        </p>
      )}

      <div className="bg-surface rounded-card border border-line shadow-sm p-6 flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleDodavatelZFirem')}</span>
            <VyberPole
              value={form.supplierCompanyId}
              onChange={(e) => set('supplierCompanyId', e.target.value)}
              className={inputClass}
            >
              <option value="">{t('vydaj.neniVeFirmach')}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </VyberPole>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleJmenoDodavatele')}</span>
            <input
              value={form.supplierName}
              onChange={(e) => set('supplierName', e.target.value)}
              placeholder={t('vydaj.poleJmenoDodavatelePlaceholder')}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleCisloDokladu')}</span>
            <input value={form.number} onChange={(e) => set('number', e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleKategorie')}</span>
            <VyberPole value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} className={inputClass}>
              <option value="">{t('vydaj.bezKategorie')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </VyberPole>
          </label>
        </div>

        {/* Projekt (zadani 8. 9. 2026) - doklad je pak videt v detailu projektu. */}
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('vydaj.poleProjekt')}</span>
          <ProjectSelect
            value={form.caflouProjectId}
            onChange={(id) => set('caflouProjectId', id)}
            projects={projects}
            currentName={expense.projectName}
            className={inputClass}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('vydaj.poleNazev')}</span>
          <input value={form.description} onChange={(e) => set('description', e.target.value)} className={inputClass} />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleCastkaBezDph')}</span>
            <input
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              className={`${inputClass} text-right tabular-nums`}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleDph')}</span>
            <VyberPole value={form.vatRate} onChange={(e) => set('vatRate', Number(e.target.value))} className={inputClass}>
              {EXPENSE_VAT_RATES.map((r) => (
                <option key={r} value={r}>
                  {r === 0 ? t('vydaj.dphZadna') : `${r} %`}
                </option>
              ))}
            </VyberPole>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleSplatnost')}</span>
            <DatumPole value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} className={inputClass} />
          </label>
        </div>

        {/* ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU (zadání 16. 12. 2026). Stojí nad termínem
            úhrady schválně: schválení ten termín rovnou přepíše, takže je
            to tatáž věc, jen z druhé strany. Čekající žádost má rámeček
            v barvě upozornění, ať se nepřehlédne. */}
        {zadost && (
          <div
            className={`rounded-lg border px-4 py-3 flex flex-col gap-2 ${
              zadost.stav === 'CEKA' ? 'border-status-progress bg-warnTint' : 'border-line bg-field'
            }`}
          >
            <div>
              <span className="text-sm font-heading font-semibold text-ink">
                {t('proplaceni.adminNadpis')}
              </span>
              <p className="text-xs font-body text-muted m-0 mt-0.5">
                {t('proplaceni.adminKdoKolik', {
                  kdo: zadost.jmeno ?? '—',
                  castka: formatMoney(zadost.castkaMinor, expense.currency, jazyk),
                  kdy: formatDatum(jazyk, new Date(zadost.podanoAt)),
                })}
                {zadost.duvod ? ` — ${zadost.duvod}` : ''}
              </p>
            </div>

            {zadost.stav === 'CEKA' ? (
              smiTermin ? (
                <div className="flex items-end gap-3 flex-wrap">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-body text-muted">{t('proplaceni.adminSlibNa')}</span>
                    <DatumPole
                      value={slibDatum}
                      onChange={(e) => setSlibDatum(e.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 grow min-w-[14rem]">
                    <span className="text-xs font-body text-muted">{t('proplaceni.adminOdpoved')}</span>
                    <input
                      value={odpovedText}
                      onChange={(e) => setOdpovedText(e.target.value)}
                      className={inputClass}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void rozhodni(true)}
                    disabled={rozhoduji}
                    className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-brand-green text-onAccent border-0 cursor-pointer disabled:opacity-50"
                  >
                    {t('proplaceni.adminSchvalit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void rozhodni(false)}
                    disabled={rozhoduji}
                    className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-surface border border-line text-ink cursor-pointer disabled:opacity-50"
                  >
                    {t('proplaceni.adminZamitnout')}
                  </button>
                </div>
              ) : (
                <span className="text-sm font-body text-ink">{t('vydaj.terminJenSuperadmin')}</span>
              )
            ) : (
              <span className="text-sm font-body text-ink">
                {zadost.stav === 'SCHVALENO'
                  ? t('proplaceni.adminSchvalenoKdy', {
                      datum: zadost.slibenoNa
                        ? formatDatum(jazyk, new Date(`${zadost.slibenoNa}T00:00:00.000Z`))
                        : '—',
                      kdo: zadost.rozhodlJmeno ?? '—',
                    })
                  : t('proplaceni.adminZamitnutoKdo', { kdo: zadost.rozhodlJmeno ?? '—' })}
                {zadost.odpoved ? <span className="text-xs text-muted"> · {zadost.odpoved}</span> : null}
              </span>
            )}
          </div>
        )}

        {/* PŘEDPOKLÁDANÝ TERMÍN PLATBY (zadání 16. 12. 2026). Jen u faktury,
            kterou nahrál někdo z týmu ve Výkazech - tam ten termín taky vidí.
            Prázdné políčko znamená „platí splatnost z faktury", proto se
            výchozí datum jen napovídá a neukládá. */}
        {expense.odTymu && (
          <div className="rounded-lg border border-line bg-field px-4 py-3 flex flex-col gap-2">
            <div>
              <span className="text-sm font-heading font-semibold text-ink">
                {t('vydaj.terminNadpis')}
              </span>
              <p className="text-xs font-body text-muted m-0 mt-0.5">
                {t('vydaj.terminUvod')}
                {expense.nahralJmeno
                  ? ` ${t('vydaj.terminNahralKdo', { kdo: expense.nahralJmeno })}`
                  : ''}
              </p>
            </div>

            {smiTermin ? (
              <div className="flex items-end gap-3 flex-wrap">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-body text-muted">
                    {terminZeSplatnosti
                      ? t('vydaj.terminPodleSplatnosti', {
                          datum: formatDatum(jazyk, terminZeSplatnosti),
                        })
                      : t('vydaj.terminBezSplatnosti')}
                  </span>
                  <DatumPole
                    value={form.terminPlatby}
                    onChange={(e) => set('terminPlatby', e.target.value)}
                    className={inputClass}
                  />
                </label>
                {form.terminPlatby && (
                  <button
                    type="button"
                    onClick={() => set('terminPlatby', '')}
                    className="text-sm font-heading font-semibold text-muted hover:text-ink bg-transparent border-0 cursor-pointer pb-2"
                  >
                    {t('vydaj.terminZpet')}
                  </button>
                )}
              </div>
            ) : (
              <span className="text-sm font-body text-ink">
                {terminKZobrazeni.datum
                  ? formatDatum(jazyk, terminKZobrazeni.datum)
                  : t('vydaj.terminNenastaven')}
                <span className="text-xs text-muted"> · {t('vydaj.terminJenSuperadmin')}</span>
              </span>
            )}

            {expense.terminPlatbyKdo && expense.terminPlatbyAt && (
              <span className="text-xs font-body text-muted">
                {t('vydaj.terminKdoKdy', {
                  kdo: expense.terminPlatbyKdo,
                  kdy: formatDatumCas(jazyk, new Date(expense.terminPlatbyAt)),
                })}
              </span>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleDatumDokladu')}</span>
            <DatumPole value={form.issueDate} onChange={(e) => set('issueDate', e.target.value)} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleMena')}</span>
            <VyberPole value={form.currency} onChange={(e) => set('currency', e.target.value as Currency)} className={inputClass}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {nazevMeny(c, jazyk)}
                </option>
              ))}
            </VyberPole>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('vydaj.poleHrazeno')}</span>
            <VyberPole
              value={form.paymentMethod}
              onChange={(e) => set('paymentMethod', e.target.value as PaymentMethod)}
              className={inputClass}
            >
              {zpusobyUhrady(jazyk).map((z) => (
                <option key={z.hodnota} value={z.hodnota}>
                  {z.nazev}
                </option>
              ))}
            </VyberPole>
          </label>
        </div>

        <div className="border-t border-line pt-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="text-sm font-heading text-muted">
            {expense.currency !== 'CZK' && expense.exchangeRateDate && (
              <span className="block text-xs font-body">
                {t('vydaj.kurzCnb', {
                  mena: expense.currency,
                  kurz: formatRate(expense.exchangeRate, kodJazyka(jazyk)),
                  datum: formatDatum(jazyk, new Date(expense.exchangeRateDate)),
                })}
              </span>
            )}
          </div>
          <div className="text-right">
            <p className="text-xs font-heading text-muted uppercase tracking-wide m-0">{t('vydaj.celkem')}</p>
            <p className="font-display text-2xl text-ink m-0 tabular-nums">{formatMoney(total, form.currency, jazyk)}</p>
            {expense.currency !== 'CZK' && (
              <p className="text-xs font-body text-muted m-0 tabular-nums">
                {formatMoney(toCzkMinor(total, expense.exchangeRate), 'CZK', jazyk)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Úhrady na vícekrát (25. 9. 2026). U nezařazeného dokladu ze schránky
          nemá smysl platit dřív, než ho účetní překontroluje a zařadí. */}
      {!nezarazeny && (
        <UhradyVydaje
          expenseId={expense.id}
          mena={expense.currency}
          celkemMinor={celkemUlozene}
          uhrady={uhrady}
          paid={expense.paid}
          vychoziZpusob={expense.paymentMethod}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-2">
          <span className="text-xs font-heading text-muted uppercase tracking-wide">{t('vydaj.polePoznamka')}</span>
          <textarea
            value={form.note}
            onChange={(e) => set('note', e.target.value)}
            rows={3}
            className="rounded-lg border border-line bg-field px-3 py-2 text-ink font-body text-sm outline-none focus:border-brand-purple w-full"
          />
        </div>

        <PrilohyVydaje
          expenseId={expense.id}
          hlavni={expense.attachmentUrl ? { nazev: expense.attachmentName } : null}
          dalsi={dalsiPrilohy}
        />
      </div>

      <div>
        <TlacitkoSmazat
          onSmazat={remove}
          disabled={saving}
          popisek={t('vydaj.smazatDoklad')}
          otazka={t('vydaj.smazatDokladOtazka')}
        />
      </div>
    </div>
  );
}
