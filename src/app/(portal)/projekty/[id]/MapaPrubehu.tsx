'use client';

import { useState } from 'react';
import { type BodMapy } from '@/lib/prubehProjektu';

/**
 * VODOROVNÁ MAPA PRŮBĚHU (zadání 29. 11. 2026: „potřeboval bych u každého
 * projektu udělat nějaký grafický přehled… tak nějak po bodech nějakou
 * horizontální mapu - progres").
 *
 * JEN UKAZUJE (volba 29. 11. 2026: „ne, jen ukázat"). Kliknutím se stav
 * nepřehazuje - na to je dál nabídka v hlavičce. Klepnutí na bod jen rozbalí
 * bublinu s tím, co se v něm děje a které stavy do něj spadají.
 *
 * Body si pojmenovala firma (karta firmy → Průběh projektu); kdo si je
 * nenastavil, jede na výchozí cestě audioknihy.
 */
export function MapaPrubehu({
  body,
  procent,
  vlastni,
}: {
  body: BodMapy[];
  procent: number;
  /** Má firma vlastní průběh, nebo jede na výchozím? Popisek pod mapou. */
  vlastni: boolean;
}) {
  const [otevreny, setOtevreny] = useState<string | null>(null);

  if (body.length === 0) return null;
  const nikdeNesvítí = !body.some((b) => b.stav === 'ted');

  return (
    <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-heading font-semibold text-base text-ink m-0">Kde projekt stojí</h2>
        <span className="text-xs font-body text-muted tabular-nums">{procent} %</span>
      </div>

      <div className="overflow-x-auto -mx-1 px-1">
        <div className="flex items-start min-w-max">
          {body.map((b, i) => (
            <div key={b.id} className="flex items-start">
              <button
                type="button"
                onClick={() => setOtevreny((o) => (o === b.id ? null : b.id))}
                className="flex flex-col items-center gap-2 w-[108px] text-center cursor-pointer bg-transparent border-0 p-0"
              >
                <span
                  className={`w-9 h-9 rounded-full grid place-items-center text-sm font-heading font-semibold transition-colors ${
                    b.stav === 'hotovo'
                      ? 'bg-brand-green text-onAccent'
                      : b.stav === 'ted'
                        ? 'bg-brand-purple text-white ring-4 ring-brand-purple/20'
                        : 'border border-line bg-field text-muted'
                  }`}
                >
                  {b.stav === 'hotovo' ? '✓' : i + 1}
                </span>
                <span
                  className={`text-xs font-heading font-semibold leading-tight ${
                    b.stav === 'ceka' ? 'text-muted' : 'text-ink'
                  }`}
                >
                  {b.nazev}
                </span>
              </button>
              {i < body.length - 1 && (
                <span
                  className={`w-10 h-0.5 mt-[18px] ${
                    body[i + 1].stav === 'ceka' ? 'bg-line' : 'bg-brand-green'
                  }`}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {otevreny && (
        <div className="rounded-lg border border-line bg-field px-3 py-2.5 flex flex-col gap-1">
          {(() => {
            const b = body.find((x) => x.id === otevreny);
            if (!b) return null;
            return (
              <>
                <span className="text-sm font-heading font-semibold text-ink">{b.nazev}</span>
                {b.popis && <span className="text-sm font-body text-muted">{b.popis}</span>}
                {b.stavy.length > 0 && (
                  <span className="text-xs font-body text-muted">
                    Stavy v tomhle bodě: {b.stavy.join(', ')}
                  </span>
                )}
              </>
            );
          })()}
        </div>
      )}

      <p className="text-xs font-body text-muted m-0">
        {nikdeNesvítí
          ? 'Současný stav do žádného bodu nespadá — doplň ho v kartě firmy, záložka Průběh projektu.'
          : 'Mapa se posouvá sama podle stavu projektu; kliknutím na bod se ukáže, co se v něm děje.'}
        {vlastni ? '' : ' Tahle firma jede na výchozím průběhu audioknihy.'}
      </p>
    </section>
  );
}
