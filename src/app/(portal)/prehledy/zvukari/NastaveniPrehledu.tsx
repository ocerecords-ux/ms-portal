'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { VyberPole } from '@/components/VyberPole';
import { zmenNahled } from './NahledMailu';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';

type Nastaveni = {
  den: number;
  castky: boolean;
  druhy: boolean;
  projekty: boolean;
  bonusy: boolean;
  poznamka: string;
  zapnuto: boolean;
};

/**
 * Kdy a co zvukařům chodí (zadání 21. 9. 2026). Den je 1-28, aby existoval
 * v každém měsíci. Pod nastavením jde přehled za vybraný měsíc rozeslat hned -
 * dostanou ho jen ti, komu ještě neodešel.
 */
export function NastaveniPrehledu({
  nastaveni,
  zmena,
  mesic,
  nazevMesice,
  cekaNaOdeslani,
  pocetVsech,
}: {
  nastaveni: Nastaveni;
  zmena: string | null;
  mesic: string;
  nazevMesice: string;
  cekaNaOdeslani: number;
  /** Kolik zvukařů má za měsíc co poslat - včetně těch, komu už odešlo. */
  pocetVsech: number;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const router = useRouter();
  const [n, setN] = useState(nastaveni);
  const [uklada, setUklada] = useState(false);
  const [zprava, setZprava] = useState<{ ok: boolean; text: string } | null>(null);
  const [rozesila, setRozesila] = useState(false);

  const zmeneno = JSON.stringify(n) !== JSON.stringify(nastaveni);

  // Náhled vpravo sleduje formulář hned, i před uložením.
  const prvniBeh = useRef(true);
  useEffect(() => {
    if (prvniBeh.current) {
      prvniBeh.current = false;
      return;
    }
    zmenNahled({
      nastaveni: {
        den: n.den,
        castky: n.castky,
        druhy: n.druhy,
        projekty: n.projekty,
        bonusy: n.bonusy,
        poznamka: n.poznamka,
      },
      neulozene: zmeneno,
    });
  }, [n, zmeneno]);
  const set = <K extends keyof Nastaveni>(k: K, v: Nastaveni[K]) => {
    setN((x) => ({ ...x, [k]: v }));
    setZprava(null);
  };

  async function uloz() {
    setUklada(true);
    setZprava(null);
    try {
      const res = await fetch('/api/admin/prehled-zvukaru', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...n, poznamka: n.poznamka.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(hlaskaChyby(data, t, t('zvukari.nastaveniNeulozeno')));
      setZprava({ ok: true, text: t('zvukari.ulozeno') });
      router.refresh();
    } catch (e) {
      setZprava({ ok: false, text: e instanceof Error ? e.message : t('zvukari.nastaveniNeulozeno') });
    } finally {
      setUklada(false);
    }
  }

  /**
   * `znovu` pošle přehled i tomu, komu už jednou „odešel" (12. 10. 2026:
   * pošta maily spolkla, záznam zůstal a další pokus by se bez toho nekonal).
   */
  async function rozesli(znovu = false) {
    const pocet = znovu ? pocetVsech : cekaNaOdeslani;
    if (
      !window.confirm(
        t(znovu ? 'zvukari.potvrzeniZnovu' : 'zvukari.potvrzeniRozeslani', {
          mesic: nazevMesice.toLowerCase(),
          pocet,
        }),
      )
    )
      return;
    setRozesila(true);
    setZprava(null);
    try {
      const res = await fetch(
        `/api/cron/mesicni-prehled?mesic=${mesic}${znovu ? '&znovu=1' : ''}`,
        { method: 'POST' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('zvukari.rozeslaniNepodarilo'));
      setZprava({
        ok: !data.chyby,
        text: data.vypnuto
          ? t('zvukari.rozesilaniVypnutoNic')
          : t('zvukari.odeslanoPocet', {
              pocet: data.odeslano,
              chyby: data.chyby ? t('zvukari.nepodariloSePocet', { pocet: data.chyby }) : '',
            }),
      });
      router.refresh();
    } catch (e) {
      setZprava({ ok: false, text: e instanceof Error ? e.message : t('zvukari.rozeslaniNepodarilo') });
    } finally {
      setRozesila(false);
    }
  }

  const pole =
    'rounded-lg border border-line bg-field px-3 py-2 text-ink font-heading text-sm outline-none focus:border-brand-purple';

  return (
    <section className="bg-surface border border-line rounded-card shadow-sm p-5 flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">
          {t('zvukari.nastaveniNadpis')}
        </h2>
        {zmena && <span className="text-xs text-muted font-body">{zmena}</span>}
      </div>

      {/* ZVUKAŘŮM UŽ VÝPIS NECHODÍ (zadání 4. 12. 2026) - z měsíční úlohy
          zbyl jen podklad pro mzdovou účetní. Volby níž proto tvarují už
          jen náhled a tenhle přehled, ne mail, který by někomu chodil;
          bez téhle věty by to vypadalo, že se zvukařům pořád něco posílá.
          Text je tady, ne ve slovníku: lib/jazyk.ts si drží paralelní
          překladová dávka. Až doběhne, přestěhuje se. */}
      <label className="flex items-center gap-2 text-sm font-heading text-ink">
        <input type="checkbox" checked={n.zapnuto} onChange={(e) => set('zapnuto', e.target.checked)} />
        {jazyk === 'en'
          ? 'Send the monthly payroll summary'
          : 'Posílat měsíční podklad pro mzdy'}
      </label>
      <p className="text-xs font-body text-muted m-0 -mt-2">
        {jazyk === 'en'
          ? 'Sound engineers no longer get a statement by e-mail — they keep their timesheets in the portal. Only the payroll accountant gets a mail, to the address on the user card.'
          : 'Zvukařům výpis mailem nechodí — výkazy si píšou v portálu a čísla tam mají pořád. Mail dostává jen mzdová účetní, na adresu z karty uživatele.'}
      </p>

      <div className="flex items-center gap-2 flex-wrap text-sm font-body text-ink">
        <span>{t('zvukari.chodi')}</span>
        <VyberPole aria-label={t('zvukari.denRozeslani')} value={n.den} onChange={(e) => set('den', Number(e.target.value))} className={`${pole} w-[90px]`}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {d}.
            </option>
          ))}
        </VyberPole>
        <span>{t('zvukari.denVMesici')}</span>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-heading font-semibold uppercase tracking-wide text-muted">
          {t('zvukari.coVMailuJe')}
        </span>
        <p className="text-sm text-muted m-0">{t('zvukari.hodinyVzdy')}</p>
        <Volba checked={n.castky} onChange={(v) => set('castky', v)} popis={t('zvukari.volbaCastky')} />
        <Volba checked={n.druhy} onChange={(v) => set('druhy', v)} popis={t('zvukari.volbaDruhy')} />
        <Volba checked={n.projekty} onChange={(v) => set('projekty', v)} popis={t('zvukari.volbaProjekty')} />
        <Volba
          checked={n.bonusy}
          onChange={(v) => set('bonusy', v)}
          popis={t('zvukari.volbaBonusy')}
          disabled={!n.castky}
          pozn={!n.castky ? t('zvukari.bezCastekBonusy') : undefined}
        />
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-heading font-semibold uppercase tracking-wide text-muted">
          {t('zvukari.vlastniVzkaz')}
        </span>
        <textarea
          value={n.poznamka}
          onChange={(e) => set('poznamka', e.target.value)}
          rows={3}
          placeholder={t('zvukari.vzkazPlaceholder')}
          className={`${pole} font-body`}
        />
      </label>

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={uloz}
          disabled={uklada || !zmeneno}
          className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2.5 hover:bg-brand-purpleDeep transition-colors disabled:opacity-50"
        >
          {t(uklada ? 'zvukari.ukladam' : 'zvukari.ulozitNastaveni')}
        </button>
        {cekaNaOdeslani > 0 && (
          <button
            type="button"
            onClick={() => rozesli(false)}
            disabled={rozesila || zmeneno}
            title={zmeneno ? t('zvukari.nejdrivUlozte') : undefined}
            className="ml-auto text-sm font-heading font-semibold rounded-lg px-4 py-2 border border-line text-ink hover:border-brand-purple disabled:opacity-50"
          >
            {rozesila
              ? t('zvukari.rozesilam')
              : t('zvukari.rozeslatTed', {
                  mesic: nazevMesice.toLowerCase(),
                  pocet: cekaNaOdeslani,
                })}
          </button>
        )}
        {/* Poslat znovu - i tomu, komu už přehled jednou „odešel". */}
        {pocetVsech > 0 && (
          <button
            type="button"
            onClick={() => rozesli(true)}
            disabled={rozesila || zmeneno}
            title={zmeneno ? t('zvukari.nejdrivUlozte') : undefined}
            className={`${cekaNaOdeslani > 0 ? '' : 'ml-auto '}text-sm font-heading rounded-lg px-4 py-2 border border-line text-muted hover:border-brand-purple hover:text-ink disabled:opacity-50`}
          >
            {t('zvukari.poslatZnovu', { pocet: pocetVsech })}
          </button>
        )}
        {zprava && <span className={`text-sm font-heading ${zprava.ok ? 'text-status-done' : 'text-danger'}`}>{zprava.text}</span>}
      </div>
    </section>
  );
}

function Volba({
  checked,
  onChange,
  popis,
  disabled,
  pozn,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  popis: string;
  disabled?: boolean;
  pozn?: string;
}) {
  return (
    <label className={`flex items-center gap-2 text-sm font-body text-ink ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {popis}
      {pozn && <span className="text-xs text-muted">({pozn})</span>}
    </label>
  );
}
