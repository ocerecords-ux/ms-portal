'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { usePreklad } from '../components/JazykProvider';
import { MESTA_PRO_HERCE, nazevMesta, studiaZMest } from '@/lib/lokaceHercu';
import { useJazyk } from '../components/JazykProvider';

/**
 * MOJE ÚDAJE U HERCE (zadání 17. 12. 2026: „nastav, aby herci viděli své
 * kompletní údaje. Studia ve kterých jsou schopni točit i adresu, IČ a DIČ
 * a číslo účtu. Abychom mohli kdyžtak měnit, když se jim to změní").
 *
 * Herec je vyplnil jednou v průvodci po prvním přihlášení a pak už se k nim
 * nedostal - stěhování nebo nové číslo účtu se muselo hlásit mailem. Tady
 * jsou všechny pohromadě a mění se sám.
 *
 * ŠETŘÍ SE TOTÉŽ API, JAKO POUŽÍVÁ PRŮVODCE (`/api/doplnit-udaje`). Mění
 * výhradně vlastní účet - id se bere ze session, nikdy z těla požadavku -
 * takže si tudy nikdo nepřepíše číslo účtu kolegovi.
 *
 * RODNÉ ČÍSLO TU NENÍ. Do smlouvy ho portál zná z průvodce; ukazovat ho
 * na obrazovce, kterou si člověk otevře v kavárně, není potřeba.
 */
export function UdajeHerceKarta({
  initial,
}: {
  initial: {
    studioLocations: string[];
    addressStreet: string;
    addressCity: string;
    addressZip: string;
    addressCountry: string;
    ic: string;
    dic: string;
    vatPayer: boolean;
    bankAccount: string;
  };
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const router = useRouter();

  const [mesta, setMesta] = useState<string[]>(() =>
    MESTA_PRO_HERCE.filter((m) => m.studia.some((s) => initial.studioLocations.includes(s))).map(
      (m) => m.mesto,
    ),
  );
  const [u, setU] = useState({
    addressStreet: initial.addressStreet,
    addressCity: initial.addressCity,
    addressZip: initial.addressZip,
    addressCountry: initial.addressCountry,
    ic: initial.ic,
    dic: initial.dic,
    vatPayer: initial.vatPayer,
    bankAccount: initial.bankAccount,
  });
  const [bezi, setBezi] = useState(false);
  const [hotovo, setHotovo] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);

  const pole = 'rounded-lg border border-line bg-field px-3 py-2 text-ink font-body text-sm outline-none focus:border-brand-purple w-full';

  function prepni(m: string) {
    setMesta((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]));
    setHotovo(false);
  }

  function zmen(klic: keyof typeof u, hodnota: string | boolean) {
    setU((s) => ({ ...s, [klic]: hodnota }));
    setHotovo(false);
  }

  async function uloz() {
    if (bezi) return;
    setBezi(true);
    setChyba(null);
    const res = await fetch('/api/doplnit-udaje', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...u, studioLocations: studiaZMest(mesta), hotovo: true }),
    }).catch(() => null);
    setBezi(false);
    if (!res?.ok) {
      setChyba(t('mojeUdaje.neulozeno'));
      return;
    }
    setHotovo(true);
    router.refresh();
  }

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
      <div>
        <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">
          {t('mojeUdaje.nadpis')}
        </h2>
        <p className="text-xs font-body text-muted m-0 mt-1">{t('mojeUdaje.popis')}</p>
      </div>

      {/* Kde umí natáčet - města, ne jednotlivé místnosti; stejně jako
          v průvodci po prvním přihlášení. */}
      <div className="flex flex-col gap-2">
        <span className="text-sm font-body text-ink">{t('mojeUdaje.studia')}</span>
        <div className="flex items-center gap-2 flex-wrap">
          {MESTA_PRO_HERCE.map((m) => {
            const vybrano = mesta.includes(m.mesto);
            return (
              <button
                key={m.mesto}
                type="button"
                onClick={() => prepni(m.mesto)}
                className={`font-heading font-semibold text-sm rounded-pill px-4 py-2 border cursor-pointer transition-colors ${
                  vybrano
                    ? 'bg-brand-green text-onAccent border-brand-green'
                    : 'bg-surface text-ink border-line hover:border-brand-purple'
                }`}
              >
                {nazevMesta(m.mesto, jazyk)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.ulice')}</span>
          <input value={u.addressStreet} onChange={(e) => zmen('addressStreet', e.target.value)} className={pole} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.mesto')}</span>
          <input value={u.addressCity} onChange={(e) => zmen('addressCity', e.target.value)} className={pole} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.psc')}</span>
          <input value={u.addressZip} onChange={(e) => zmen('addressZip', e.target.value)} className={pole} />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.zeme')}</span>
          <input value={u.addressCountry} onChange={(e) => zmen('addressCountry', e.target.value)} className={pole} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.ic')}</span>
          <input value={u.ic} onChange={(e) => zmen('ic', e.target.value)} className={pole} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.dic')}</span>
          <input value={u.dic} onChange={(e) => zmen('dic', e.target.value)} className={pole} />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm font-body text-ink">{t('mojeUdaje.ucet')}</span>
          <input value={u.bankAccount} onChange={(e) => zmen('bankAccount', e.target.value)} className={pole} />
        </label>

        <label className="flex items-center gap-2.5 text-sm font-body text-ink sm:col-span-2">
          <input
            type="checkbox"
            checked={u.vatPayer}
            onChange={(e) => zmen('vatPayer', e.target.checked)}
          />
          <span>{t('mojeUdaje.platceDph')}</span>
        </label>
      </div>

      {chyba && <span className="text-sm font-body text-danger">{chyba}</span>}

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => void uloz()}
          disabled={bezi}
          className="font-heading font-semibold text-sm rounded-lg px-5 py-2.5 bg-brand-green text-onAccent border-0 cursor-pointer disabled:opacity-50"
        >
          {bezi ? t('mojeUdaje.ukladam') : t('mojeUdaje.ulozit')}
        </button>
        {hotovo && <span className="text-sm font-body text-status-done">{t('mojeUdaje.ulozeno')}</span>}
      </div>
    </div>
  );
}
