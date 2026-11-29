'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { type Pravidlo } from '@/lib/brunoPravidla';

/**
 * CO BRUNA NAUČIL TÝM (zadání 29. 11. 2026: „když mu třeba Peter něco
 * napíše, ať si to zafixuje a dělá to tak").
 *
 * Pravidla vznikají v chatu, ne tady - tahle stránka je kontrola: vidět, co
 * si zafixoval, kdo ho to naučil a jestli si to neodvodil špatně. Vypnuté
 * pravidlo zůstává k nahlédnutí; mazat se dá až potom, co je jasné, že
 * k ničemu nebylo.
 */
export function PravidlaPanel({
  pravidla,
  hlidky,
}: {
  pravidla: Pravidlo[];
  hlidky: { id: string; text: string; doKdy: string | null; kdoJmeno: string | null }[];
}) {
  const router = useRouter();
  const [pracuje, setPracuje] = useState(false);

  async function zmen(id: string, telo: Record<string, unknown>) {
    setPracuje(true);
    await fetch(`/api/admin/bruno/pravidlo/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(telo),
    }).catch(() => null);
    setPracuje(false);
    router.refresh();
  }

  async function smaz(id: string) {
    setPracuje(true);
    await fetch(`/api/admin/bruno/pravidlo/${id}`, { method: 'DELETE' }).catch(() => null);
    setPracuje(false);
    router.refresh();
  }

  async function odskrtniHlidku(id: string) {
    setPracuje(true);
    await fetch(`/api/admin/bruno/hlidka/${id}`, { method: 'DELETE' }).catch(() => null);
    setPracuje(false);
    router.refresh();
  }

  const datum = (iso: string) =>
    new Intl.DateTimeFormat('cs-CZ', {
      timeZone: 'Europe/Prague',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).format(new Date(iso));

  return (
    <>
      <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
        <div>
          <h2 className="font-heading font-semibold text-ink m-0">Co ho naučil tým</h2>
          <p className="text-sm font-body text-muted m-0 mt-1">
            Pravidla, která Brunovi někdo řekl v chatu. Platí mu nad vlastním odhadem.
            Učit ho smí jen lidé se zaškrtnutým <strong>Smí učit Bruna</strong> na kartě
            uživatele. <strong>Odvozené</strong> znamená, že si to Bruno odnesl z opravy sám —
            u těch se vyplatí dívat pozorněji.
          </p>
        </div>

        {pravidla.length === 0 ? (
          <p className="text-sm font-body text-muted m-0">Zatím ho nikdo nic nenaučil.</p>
        ) : (
          <ul className="flex flex-col gap-2 m-0 p-0 list-none">
            {pravidla.map((p) => (
              <li
                key={p.id}
                className={`flex items-start justify-between gap-3 border-b border-line pb-2 last:border-0 ${
                  p.platne ? '' : 'opacity-50'
                }`}
              >
                <span className="flex flex-col gap-0.5 min-w-0">
                  <span
                    className={`text-sm font-body text-ink ${p.platne ? '' : 'line-through'}`}
                  >
                    {p.text}
                  </span>
                  <span className="text-xs text-muted">
                    {p.kdoJmeno ? `naučil ${p.kdoJmeno}` : 'bez podpisu'} · {datum(p.kdy)}
                    {p.zdroj === 'ODVOZENE' ? ' · odvozené' : ''}
                    {p.caflouProjectId ? ` · jen u projektu ${p.caflouProjectId}` : ''}
                  </span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={pracuje}
                    onClick={() => void zmen(p.id, { platne: !p.platne })}
                    className="rounded-lg border border-line px-2.5 py-1 text-xs font-heading font-semibold text-muted hover:border-brand-purple hover:text-brand-purple transition-colors disabled:opacity-50"
                  >
                    {p.platne ? 'Vypnout' : 'Zapnout'}
                  </button>
                  <button
                    type="button"
                    disabled={pracuje}
                    onClick={() => void smaz(p.id)}
                    className="text-xs font-heading font-semibold text-danger disabled:opacity-50"
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
        <div>
          <h2 className="font-heading font-semibold text-ink m-0">Co hlídá navíc</h2>
          <p className="text-sm font-body text-muted m-0 mt-1">
            Hlídky, o které ho někdo požádal v chatu. Termíny projektů, faktury po
            splatnosti a chybějící údaje hlídá sám a nic se k tomu nezapisuje.
          </p>
        </div>

        {hlidky.length === 0 ? (
          <p className="text-sm font-body text-muted m-0">Žádná vlastní hlídka neběží.</p>
        ) : (
          <ul className="flex flex-col gap-2 m-0 p-0 list-none">
            {hlidky.map((h) => (
              <li
                key={h.id}
                className="flex items-start justify-between gap-3 border-b border-line pb-2 last:border-0"
              >
                <span className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-body text-ink">{h.text}</span>
                  <span className="text-xs text-muted">
                    {h.doKdy ? `termín ${datum(h.doKdy)}` : 'bez termínu'}
                    {h.kdoJmeno ? ` · zadal ${h.kdoJmeno}` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={pracuje}
                  onClick={() => void odskrtniHlidku(h.id)}
                  className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-heading font-semibold text-muted hover:border-brand-green hover:text-brand-greenDeep transition-colors disabled:opacity-50"
                >
                  Hotovo
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
