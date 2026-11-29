'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { STAVY_PROJEKTU } from '@/lib/stavyProjektu';
import { VYCHOZI_MILNIKY, type Milnik } from '@/lib/prubehProjektu';

/**
 * PRŮBĚH PROJEKTU U FIRMY (zadání 29. 11. 2026: „u každého klienta si
 * nastavit různý typ průběhu projektu").
 *
 * Bod drží seznam stavů, které do něj spadají - podle toho se mapa v detailu
 * projektu posouvá sama. Jeden bod může sebrat víc stavů najednou, takže
 * „Natáčení" pokryje Natáčíme i Natáčíme/stříháme a klient nemusí řešit,
 * v čem je rozdíl.
 *
 * Ukládá se celý seznam najednou - je to jedna cesta, ne sada nezávislých
 * řádků; po částech by šlo snadno vyrobit průběh, kde jeden stav chybí.
 */
type Bod = Omit<Milnik, 'id'>;

export function PrubehPanel({
  companyId,
  pocatecni,
  maVlastni,
}: {
  companyId: string;
  pocatecni: Bod[];
  maVlastni: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState<Bod[]>(pocatecni);
  const [pracuje, setPracuje] = useState(false);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  const pole =
    'rounded-lg border border-line bg-field px-3 py-2 text-sm font-body text-ink outline-none focus:border-brand-purple w-full';
  const popisek = 'text-[11px] font-heading uppercase tracking-wide text-muted';

  /** Stav smí sedět jen v jednom bodě - jinak by mapa nevěděla, kde stojí. */
  const obsazene = new Map<string, number>();
  body.forEach((b, i) => b.stavy.forEach((s) => obsazene.set(s, i)));

  function uprav(i: number, zmena: Partial<Bod>) {
    setBody((b) => b.map((x, j) => (j === i ? { ...x, ...zmena } : x)));
  }

  function prepniStav(i: number, kod: string) {
    setBody((b) =>
      b.map((x, j) => {
        if (j === i) {
          return x.stavy.includes(kod)
            ? { ...x, stavy: x.stavy.filter((s) => s !== kod) }
            : { ...x, stavy: [...x.stavy, kod] };
        }
        // Stav se přesouvá, ne kopíruje.
        return { ...x, stavy: x.stavy.filter((s) => s !== kod) };
      }),
    );
  }

  function posun(i: number, smer: -1 | 1) {
    const j = i + smer;
    if (j < 0 || j >= body.length) return;
    setBody((b) => {
      const nove = [...b];
      [nove[i], nove[j]] = [nove[j], nove[i]];
      return nove.map((x, k) => ({ ...x, poradi: k }));
    });
  }

  async function uloz() {
    setPracuje(true);
    setChyba(null);
    setHlaska(null);
    const res = await fetch(`/api/admin/companies/${companyId}/prubeh`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ milniky: body }),
    }).catch(() => null);
    setPracuje(false);
    if (!res || !res.ok) {
      setChyba('Uložit se to nepovedlo.');
      return;
    }
    setHlaska('Průběh je uložený. Mapa v projektech téhle firmy se podle něj překreslí.');
    router.refresh();
  }

  const bezBodu = STAVY_PROJEKTU.filter((s) => !obsazene.has(s.kod));

  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
        <div>
          <h2 className="font-heading font-semibold text-ink m-0">Průběh projektu</h2>
          <p className="text-sm font-body text-muted m-0 mt-1">
            Body, které se u projektů téhle firmy kreslí jako vodorovná mapa. Každý bod si
            vezme jeden nebo víc stavů — mapa se pak posouvá sama, jak se stav přehazuje.
            {maVlastni
              ? ''
              : ' Tahle firma zatím jede na výchozím průběhu audioknihy; co tu uložíš, platí jen pro ni.'}
          </p>
        </div>

        {/* Náhled - ať je hned vidět, co z toho vznikne. */}
        <div className="rounded-lg border border-line bg-field p-4 overflow-x-auto">
          <div className="flex items-center gap-0 min-w-max">
            {body.map((b, i) => (
              <div key={i} className="flex items-center">
                <div className="flex flex-col items-center gap-1.5 w-[110px] text-center">
                  <span
                    className={`w-7 h-7 rounded-full grid place-items-center text-xs font-heading font-semibold ${
                      i === 0
                        ? 'bg-brand-green text-onAccent'
                        : 'border border-line bg-surface text-muted'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="text-xs font-heading font-semibold text-ink leading-tight">
                    {b.nazev || '—'}
                  </span>
                </div>
                {i < body.length - 1 && <span className="w-8 h-px bg-line" />}
              </div>
            ))}
          </div>
        </div>

        <ul className="list-none p-0 m-0 flex flex-col gap-3">
          {body.map((b, i) => (
            <li key={i} className="rounded-lg border border-line bg-field p-3 flex flex-col gap-2.5">
              <div className="flex items-start gap-2 flex-wrap">
                <span className="w-7 h-7 shrink-0 rounded-full border border-line bg-surface grid place-items-center text-xs font-heading font-semibold text-muted">
                  {i + 1}
                </span>
                <label className="flex flex-col gap-1 flex-1 min-w-[160px]">
                  <span className={popisek}>Název bodu</span>
                  <input
                    value={b.nazev}
                    onChange={(e) => uprav(i, { nazev: e.target.value })}
                    placeholder="Natáčení"
                    className={pole}
                  />
                </label>
                <label className="flex flex-col gap-1 flex-[2] min-w-[200px]">
                  <span className={popisek}>Popis (bublina u bodu)</span>
                  <input
                    value={b.popis ?? ''}
                    onChange={(e) => uprav(i, { popis: e.target.value || null })}
                    placeholder="Točí se ve studiu."
                    className={pole}
                  />
                </label>
                <span className="flex items-center gap-1 pt-6">
                  <button
                    type="button"
                    onClick={() => posun(i, -1)}
                    className="rounded-lg border border-line px-2 py-1.5 text-xs text-muted hover:border-brand-purple"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => posun(i, 1)}
                    className="rounded-lg border border-line px-2 py-1.5 text-xs text-muted hover:border-brand-purple"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => setBody((x) => x.filter((_, j) => j !== i))}
                    className="px-2 py-1.5 text-xs font-heading font-semibold text-danger"
                  >
                    ×
                  </button>
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className={popisek}>Které stavy do bodu spadají</span>
                <div className="flex flex-wrap gap-1.5">
                  {STAVY_PROJEKTU.map((s) => {
                    const muj = b.stavy.includes(s.kod);
                    const jinde = obsazene.has(s.kod) && obsazene.get(s.kod) !== i;
                    return (
                      <button
                        key={s.kod}
                        type="button"
                        onClick={() => prepniStav(i, s.kod)}
                        title={jinde ? `Teď je v bodě ${(obsazene.get(s.kod) ?? 0) + 1}` : s.popis}
                        className={`rounded-pill border px-2.5 py-1 text-[11px] font-heading font-semibold transition-colors ${
                          muj
                            ? 'border-brand-green bg-brand-green text-onAccent'
                            : jinde
                              ? 'border-line text-muted opacity-40'
                              : 'border-line text-muted hover:border-brand-purple hover:text-brand-purple'
                        }`}
                      >
                        {s.nazev}
                      </button>
                    );
                  })}
                </div>
              </div>
            </li>
          ))}
        </ul>

        {bezBodu.length > 0 && (
          <p className="text-xs font-body text-muted m-0">
            Mimo mapu zůstává: <strong className="font-heading text-ink">{bezBodu.map((s) => s.nazev).join(', ')}</strong>.
            Projekt v takovém stavu mapu ukáže, ale nic na ní nesvítí — buď to tak chceš, nebo stav přiřaď některému bodu.
          </p>
        )}

        {chyba && <p className="text-sm font-body text-danger m-0">{chyba}</p>}
        {hlaska && <p className="text-sm font-body text-brand-greenDeep m-0">{hlaska}</p>}

        <div className="flex items-center gap-2 flex-wrap border-t border-line pt-3">
          <button
            type="button"
            onClick={() =>
              setBody((b) => [...b, { nazev: '', popis: null, poradi: b.length, stavy: [] }])
            }
            className="rounded-lg border border-line px-3 py-2 text-sm font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
          >
            Přidat bod
          </button>
          <button
            type="button"
            onClick={() => setBody(VYCHOZI_MILNIKY.map((m) => ({ ...m })))}
            className="rounded-lg border border-line px-3 py-2 text-sm font-heading font-semibold text-muted hover:border-brand-purple transition-colors"
          >
            Načíst výchozí (audiokniha)
          </button>
          <button
            type="button"
            disabled={pracuje || body.some((b) => !b.nazev.trim())}
            onClick={() => void uloz()}
            className="rounded-pill bg-brand-green text-onAccent font-heading font-semibold text-sm px-4 py-2.5 border-0 cursor-pointer disabled:opacity-50"
          >
            Uložit průběh
          </button>
        </div>
      </div>
    </div>
  );
}
