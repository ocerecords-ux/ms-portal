'use client';

import { useCallback, useEffect, useState } from 'react';
import { useJazyk } from './JazykProvider';

/**
 * KARTY PŘIPOMÍNEK U PRAVÉ HRANY (zadání 4. 12. 2026: „když mi posílá
 * upozornění o režii nebo schůzce, tak už to začínám ignorovat. Chtěl bych to
 * udělat tak, že mi to vyskočí u toho chatu místo toho kolečka nějaký obdélník
 * u kolečka napravo, kde uvidím, o co jde a můžu to odkliknout a zmizí to").
 *
 * PROČ OBDÉLNÍK A NE KOLEČKO: Bruno posílal připomínku patnáct minut před
 * natáčením jako soukromou zprávu. V liště z ní bylo další kolečko s číslem
 * mezi ostatními rozhovory - aby se zjistilo, že jde o frekvenci za chvíli,
 * musel se rozhovor otevřít. Po stopadesáté to člověk dělat přestane. Karta
 * řekne rovnou, o co jde a kdy, klepnutím vede do kalendáře a křížkem zmizí.
 *
 * NIC SE NEMAŽE - odkliknutí se zapíše, aby se karta nevrátila při příštím
 * načtení stránky. A karty samy vyprší, když je po události; viz API.
 */

type Pripominka = { id: string; nadpis: string; text: string; odkaz: string | null };

/** Jak často se ptáme na nové karty. Připomínka chodí 15 min předem. */
const INTERVAL_MS = 60_000;

export function PripominkyVedleDoku() {
  const jazyk = useJazyk();
  const [pripominky, setPripominky] = useState<Pripominka[]>([]);

  const nacti = useCallback(async () => {
    try {
      const res = await fetch('/api/pripominky-na-liste', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { pripominky?: Pripominka[] };
      setPripominky(data.pripominky ?? []);
    } catch {
      // Výpadek sítě kartu nesmí shodit - zkusí se za minutu znovu.
    }
  }, []);

  useEffect(() => {
    void nacti();
    const id = window.setInterval(() => void nacti(), INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [nacti]);

  async function odklikni(id: string) {
    // Zmizí hned, ať to nedrhne; server se doví vzápětí.
    setPripominky((s) => s.filter((p) => p.id !== id));
    await fetch('/api/pripominky-na-liste', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }).catch(() => undefined);
  }

  if (pripominky.length === 0) return null;

  return (
    /*
     * Jen sloupec karet - KDE visí, říká obal SloupecVedleDoku v layoutu.
     *
     * OPRAVA 4. 12. 2026: vlastní `fixed … top-6` posadil karty do horní
     * lišty, která je nad nimi, takže je nebylo vidět. Teď jsou karty
     * a kolečka nepřečtených v jednom sloupci pod lištou a nemůžou se
     * překrýt ani s ní, ani mezi sebou.
     */
    <div className="flex flex-col items-end gap-2">
      {pripominky.map((p) => (
        <div
          key={p.id}
          className="flex items-start gap-2 max-w-[280px] rounded-card border border-brand-purple/40 bg-surface shadow-lg px-3 py-2"
        >
          <a
            href={p.odkaz ?? '#'}
            className="no-underline min-w-0"
            onClick={(e) => {
              if (!p.odkaz) e.preventDefault();
            }}
          >
            <span className="block text-[11px] font-heading font-semibold uppercase tracking-wide text-brand-purple">
              {p.nadpis}
            </span>
            <span className="block text-sm font-body text-ink">{p.text}</span>
          </a>
          <button
            type="button"
            onClick={() => void odklikni(p.id)}
            title={jazyk === 'en' ? 'Dismiss' : 'Odkliknout'}
            aria-label={jazyk === 'en' ? 'Dismiss' : 'Odkliknout'}
            className="shrink-0 w-6 h-6 rounded-full text-muted hover:text-ink hover:bg-field transition-colors leading-none"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
