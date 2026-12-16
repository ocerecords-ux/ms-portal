'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { kodJazyka } from '@/lib/jazyk';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';

/**
 * Příručka pro Bruna — „jak to u nás chodí" (zadání 16. 9. 2026).
 *
 * Obyčejný text, ne formulář s políčky. Schválně: workflow se mění a nikdo
 * dopředu neví, jaká pole by na ni byla potřeba. Bruno text čte celý, takže
 * co do něj napíšete, to platí — a když se něco změní, přepíše se to tady
 * a Bruno se podle toho chová od další zprávy.
 */
export function PrirukaForm({
  pocatecni,
  vychozi,
  ulozilKdo,
  ulozenoKdy,
}: {
  pocatecni: string;
  /** Text zatím nikdo neuložil — tohle je výchozí znění z kódu. */
  vychozi: boolean;
  ulozilKdo: string | null;
  ulozenoKdy: string | null;
}) {
  const router = useRouter();
  const jazyk = useJazyk();
  const t = usePreklad();
  const [text, setText] = useState(pocatecni);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uloz() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch('/api/admin/bruno/prirucka', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('brunoAdmin.nejdeUlozit')));
        return;
      }
      setSaved(true);
      router.refresh();
    } catch {
      setError(t('brunoAdmin.nejdeUlozit'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
      <div>
        <h2 className="font-heading font-semibold text-ink m-0">
          {t('brunoAdmin.prirukaNadpis')}
        </h2>
        <p className="text-sm font-body text-muted m-0 mt-1">{t('brunoAdmin.prirukaUvod')}</p>
      </div>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={26}
        spellCheck
        className="rounded-lg border border-line bg-field px-3 py-2.5 text-ink font-body text-sm leading-relaxed outline-none focus:border-brand-purple w-full resize-y"
      />

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => void uloz()}
          disabled={saving || !text.trim()}
          className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
        >
          {saving ? t('brunoAdmin.ukladam') : t('brunoAdmin.ulozit')}
        </button>
        {saved && (
          <span className="text-sm font-body text-brand-greenDeep">{t('brunoAdmin.ulozeno')}</span>
        )}
        {error && <span className="text-sm font-body text-danger">{error}</span>}
        <span className="text-xs font-body text-muted">
          {vychozi
            ? t('brunoAdmin.vychozi')
            : ulozenoKdy
              ? t(ulozilKdo ? 'brunoAdmin.naposledyKdo' : 'brunoAdmin.naposledy', {
                  kdo: ulozilKdo ?? '',
                  kdy: new Date(ulozenoKdy).toLocaleString(kodJazyka(jazyk)),
                })
              : ''}
        </span>
      </div>
    </div>
  );
}
