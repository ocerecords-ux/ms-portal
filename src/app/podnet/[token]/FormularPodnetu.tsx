'use client';

import { useState } from 'react';

import { prelozit, type Jazyk } from '@/lib/jazyk';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';

/**
 * Jedno pole, jedno tlačítko (18. 11. 2026). Adresu se portál ptá jen tehdy,
 * když ji nezná z Posluchačů - jinak by to byla otázka navíc pro nic.
 *
 * JAZYK PROPEM (dávka 7au): stránka stojí mimo `JazykProvider`, takže tu
 * `usePreklad()` není k mání a `t` si formulář skládá sám - vzor z
 * `udaje/[token]/FormularUdaju.tsx`.
 */
export function FormularPodnetu({
  token,
  znameAdresu,
  jazyk,
}: {
  token: string;
  znameAdresu: boolean;
  jazyk: Jazyk;
}) {
  const t = (klic: string) => prelozit(jazyk, klic);
  const [text, setText] = useState('');
  const [email, setEmail] = useState('');
  const [stav, setStav] = useState<'PISE' | 'POSILA' | 'HOTOVO'>('PISE');
  const [chyba, setChyba] = useState<string | null>(null);

  async function odesli() {
    if (text.trim().length < 3) return;
    setStav('POSILA');
    setChyba(null);
    try {
      const res = await fetch(`/api/podnet/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, ...(znameAdresu ? {} : { email }) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('podnet.chybaOdeslani')));
        setStav('PISE');
        return;
      }
      setStav('HOTOVO');
    } catch {
      setChyba(t('podnet.chybaOdeslani'));
      setStav('PISE');
    }
  }

  if (stav === 'HOTOVO') {
    return (
      <div className="rounded-lg bg-okTint p-4">
        <p className="font-heading font-semibold text-sm m-0">{t('podnet.hotovoNadpis')}</p>
        <p className="font-body text-sm text-muted mt-1 mb-0">{t('podnet.hotovoText')}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        maxLength={4000}
        placeholder={t('podnet.placeholderText')}
        className="w-full rounded-lg border border-line bg-field px-3 py-2 text-sm font-body text-ink outline-none focus:border-brand-purple resize-none"
      />
      {!znameAdresu && (
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('podnet.placeholderEmail')}
          className="w-full rounded-lg border border-line bg-field px-3 py-2 text-sm font-body text-ink outline-none focus:border-brand-purple"
        />
      )}
      {chyba && <p className="text-sm font-body text-danger m-0">{chyba}</p>}
      <button
        type="button"
        onClick={() => void odesli()}
        disabled={stav === 'POSILA' || text.trim().length < 3}
        className="self-start bg-brand-green text-onAccent font-heading font-bold text-sm rounded-lg px-5 py-2.5 disabled:opacity-50"
      >
        {stav === 'POSILA' ? t('podnet.odesilam') : t('podnet.odeslat')}
      </button>
    </div>
  );
}
