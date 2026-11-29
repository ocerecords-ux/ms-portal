'use client';

import { useState } from 'react';
import { JINE, type SekcePanelu } from '@/lib/akcePanel';

/**
 * TLAČÍTKA U STOLU (zadání 29. 11. 2026: „jednoduchá tlačítka na iPad, který
 * bude stát u jídla a pití a když něco dojde, tak to může libovolný člověk
 * zmáčknout").
 *
 * Mačká to host s plnou rukou, často napůl potmě. Proto jsou tlačítka velká
 * přes půl obrazovky, bez potvrzovacích dialogů a bez jakéhokoliv zadávání -
 * jedno klepnutí a hotovo. Potvrzení se ukáže přes celou plochu na tři
 * vteřiny, aby bylo vidět i z metru.
 *
 * PITÍ A JÍDLO ZVLÁŠŤ (zadání 29. 11. 2026: „rozděl to na tom panelu na
 * pití a jídlo"). Dvacet tlačítek v jedné hromadě se očima neprohledá;
 * ve dvou sloupcích ano.
 */
export function PanelTlacitek({
  token,
  sekce,
}: {
  token: string;
  sekce: SekcePanelu[];
}) {
  const [posilam, setPosilam] = useState<string | null>(null);
  const [hotovo, setHotovo] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [jineOtevrene, setJineOtevrene] = useState(false);
  const [jineText, setJineText] = useState('');

  async function posli(polozka: string, poznamka?: string) {
    setPosilam(polozka);
    setChyba(null);
    try {
      const res = await fetch(`/api/akce/panel/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ polozka, poznamka: poznamka ?? null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setChyba(data?.error || 'Nepodařilo se to, zkuste to prosím znovu.');
        return;
      }
      setHotovo(poznamka ? `${polozka}: ${poznamka}` : polozka);
      setJineOtevrene(false);
      setJineText('');
      window.setTimeout(() => setHotovo(null), 3000);
    } catch {
      setChyba('Nepodařilo se to, zkuste to prosím znovu.');
    } finally {
      setPosilam(null);
    }
  }

  if (hotovo) {
    return (
      <div className="fixed inset-0 bg-brand-green text-onAccent grid place-items-center p-8 text-center">
        <div>
          <p className="font-heading font-bold text-5xl sm:text-6xl m-0">Díky!</p>
          <p className="font-body text-xl sm:text-2xl mt-4 m-0">
            Dali jsme vědět, že došlo: <strong>{hotovo}</strong>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {chyba && (
        <p className="text-base font-body text-danger bg-dangerTint rounded-lg px-4 py-3 m-0 text-center">
          {chyba}
        </p>
      )}

      {sekce.map((s) => (
        <section key={s.nazev} className="flex flex-col gap-3">
          <h2 className="font-heading font-semibold text-lg uppercase tracking-wide text-muted m-0">
            {s.nazev}
          </h2>
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            {s.tlacitka.map((t) => (
              <button
                key={t}
                type="button"
                disabled={posilam !== null}
                onClick={() => posli(t)}
                className="rounded-card border-2 border-brand-green/50 bg-brand-green/10 text-ink font-heading font-semibold text-xl sm:text-2xl px-3 py-8 cursor-pointer active:bg-brand-green active:text-onAccent disabled:opacity-50 transition-colors"
              >
                {t}
              </button>
            ))}
          </div>
        </section>
      ))}

      <button
        type="button"
        disabled={posilam !== null}
        onClick={() => setJineOtevrene((o) => !o)}
        className="rounded-card border-2 border-line bg-field text-muted font-heading font-semibold text-xl sm:text-2xl px-4 py-6 cursor-pointer disabled:opacity-50"
      >
        {JINE}
      </button>

      {jineOtevrene && (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <input
            value={jineText}
            onChange={(e) => setJineText(e.target.value)}
            placeholder="Co došlo?"
            autoFocus
            className="rounded-lg border border-line bg-field px-4 py-4 text-2xl font-body text-ink outline-none focus:border-brand-purple w-full"
          />
          <button
            type="button"
            disabled={posilam !== null || !jineText.trim()}
            onClick={() => posli(JINE, jineText.trim())}
            className="rounded-pill bg-brand-green text-onAccent font-heading font-semibold text-2xl px-6 py-5 border-0 cursor-pointer disabled:opacity-50"
          >
            Odeslat
          </button>
        </div>
      )}
    </div>
  );
}
