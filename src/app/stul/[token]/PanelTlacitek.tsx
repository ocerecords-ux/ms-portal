'use client';

import { useState } from 'react';
import { JINE, KLIC_JINE, klicTlacitka, type SekcePanelu } from '@/lib/akcePanel';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { prelozit, prelozitKolem, prelozitS, type Jazyk } from '@/lib/jazyk';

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
 *
 * JAZYK PROPEM (dávka 7av): stránka stojí mimo `JazykProvider`, takže tu
 * `usePreklad()` není k mání a `t` si tlačítka skládají sama - vzor
 * z `podnet/[token]/FormularPodnetu.tsx`.
 *
 * NÁZEV POLOŽKY SE NEPŘEKLÁDÁ, JEN POPISUJE. Na server jde český název
 * skupiny (je to kód, viz `lib/akcePanel.ts`); anglicky se jen vysází.
 */
export function PanelTlacitek({
  token,
  sekce,
  jazyk,
}: {
  token: string;
  sekce: SekcePanelu[];
  jazyk: Jazyk;
}) {
  const t = (klic: string, hodnoty?: Record<string, string | number>) =>
    hodnoty ? prelozitS(jazyk, klic, hodnoty) : prelozit(jazyk, klic);
  /** Skupina ze slovníku, vlastní položka z nákupu pod svým jménem. */
  const popisTlacitka = (nazev: string) => {
    const klic = klicTlacitka(nazev);
    return klic ? t(klic) : nazev;
  };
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
        setChyba(hlaskaChyby(data, t, t('stul.nepodariloSeTo')));
        return;
      }
      setHotovo(poznamka ? `${popisTlacitka(polozka)}: ${poznamka}` : popisTlacitka(polozka));
      setJineOtevrene(false);
      setJineText('');
      window.setTimeout(() => setHotovo(null), 3000);
    } catch {
      setChyba(t('stul.nepodariloSeTo'));
    } finally {
      setPosilam(null);
    }
  }

  if (hotovo) {
    return (
      <div className="fixed inset-0 bg-brand-green text-onAccent grid place-items-center p-8 text-center">
        <div>
          <p className="font-heading font-bold text-5xl sm:text-6xl m-0">{t('stul.diky')}</p>
          <p className="font-body text-xl sm:text-2xl mt-4 m-0">
            {prelozitKolem(jazyk, 'stul.daliJsmeVedet', 'co')[0]}
            <strong>{hotovo}</strong>
            {prelozitKolem(jazyk, 'stul.daliJsmeVedet', 'co')[1]}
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
            {t(s.klic)}
          </h2>
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            {s.tlacitka.map((tlacitko) => (
              <button
                key={tlacitko}
                type="button"
                disabled={posilam !== null}
                onClick={() => posli(tlacitko)}
                className="rounded-card border-2 border-brand-green/50 bg-brand-green/10 text-ink font-heading font-semibold text-xl sm:text-2xl px-3 py-8 cursor-pointer active:bg-brand-green active:text-onAccent disabled:opacity-50 transition-colors"
              >
                {popisTlacitka(tlacitko)}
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
        {t(KLIC_JINE)}
      </button>

      {jineOtevrene && (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <input
            value={jineText}
            onChange={(e) => setJineText(e.target.value)}
            placeholder={t('stul.poleCoDoslo')}
            autoFocus
            className="rounded-lg border border-line bg-field px-4 py-4 text-2xl font-body text-ink outline-none focus:border-brand-purple w-full"
          />
          <button
            type="button"
            disabled={posilam !== null || !jineText.trim()}
            onClick={() => posli(JINE, jineText.trim())}
            className="rounded-pill bg-brand-green text-onAccent font-heading font-semibold text-2xl px-6 py-5 border-0 cursor-pointer disabled:opacity-50"
          >
            {t('stul.odeslat')}
          </button>
        </div>
      )}
    </div>
  );
}
