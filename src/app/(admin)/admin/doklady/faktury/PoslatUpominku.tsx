'use client';

import { useState } from 'react';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';

/**
 * RUČNÍ UPOMÍNKA PŘÍMO U FAKTURY (zadání 10. 12. 2026: „potřebuji mít možnost
 * posílat upomínky i ručně nějakým tlačítkem" → „Chci to u faktury
 * v Dokladech").
 *
 * PROČ TO VZNIKLO, KDYŽ TLAČÍTKO UŽ BYLO. Bylo - jenže na obrazovce
 * Doklady → Upomínky, kam se chodí NASTAVOVAT, jak mají upomínky chodit samy.
 * Kdo se dívá na fakturu, která visí, je o dvě obrazovky jinde a hledat ji
 * tam znovu v jiném seznamu nikdo nebude. Tohle je totéž tlačítko tam, kde
 * se na fakturu člověk dívá: v seznamu faktur ve sloupci Upomínka a v detailu
 * faktury.
 *
 * POSÍLÁ SE OKAMŽITĚ, ale ptá se. Mail odejde klientovi a vzít se zpátky
 * nedá; potvrzení je tu proto, aby se to nestalo omylem při proklikávání
 * seznamu. Hláška po odeslání říká, komu to šlo.
 *
 * PRÁCI ODVEDE STEJNÁ ADRESA jako na obrazovce Upomínky
 * (/api/admin/upominky/poslat): pořadí se bere z toho, co už odešlo, takže
 * se tatáž upomínka nepošle dvakrát, a kdo ji poslal, se zapíše k faktuře.
 * Routa si fakturu hledá mezi fakturami po splatnosti - proto se tlačítko
 * ukazuje jen u nich.
 */

/**
 * Potvrzovací věta je zatím tady, ne ve slovníku: `lib/jazyk.ts` má
 * rozpracovanou překladovou dávku a nesmí se do něj teď psát. Přesune se
 * tam, až dávka doběhne.
 */
const POTVRZENI = {
  cs: 'Poslat klientovi upomínku k této faktuře? Mail odejde hned a nejde vzít zpět.',
  en: 'Send the client a reminder for this invoice? The email goes out at once and cannot be taken back.',
};

export function PoslatUpominku({
  invoiceId,
  komu,
  /** Kompaktní podoba do tabulky; jinak plnohodnotné tlačítko do detailu. */
  drobne = false,
}: {
  invoiceId: string;
  /** Komu to půjde. Prázdno = není kam, tlačítko je pak neaktivní. */
  komu?: string | null;
  drobne?: boolean;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const [posilam, setPosilam] = useState(false);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  async function posli() {
    // Mail klientovi se nedá vzít zpět - ať to nejde jedním omylem.
    if (!window.confirm(POTVRZENI[jazyk])) return;

    setPosilam(true);
    setChyba(null);
    setHlaska(null);
    try {
      const res = await fetch('/api/admin/upominky/poslat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('upominky.poslaniSelhalo')));
        return;
      }
      setHlaska(t('upominky.odeslanoNa', { komu: String(data.komu ?? '') }));
    } catch {
      setChyba(t('upominky.poslaniSelhalo'));
    } finally {
      setPosilam(false);
    }
  }

  return (
    <span className="flex flex-col gap-0.5 items-start">
      <button
        type="button"
        onClick={(e) => {
          // V tabulce tlačítko sedí v řádku, který sám vede na fakturu - bez
          // tohohle by kliknutí poslalo upomínku A odnavigovalo pryč.
          e.preventDefault();
          e.stopPropagation();
          void posli();
        }}
        disabled={posilam || !komu}
        title={komu ? t('upominky.poslatNa', { komu }) : t('upominky.nemaKontakt')}
        className={
          drobne
            ? 'self-start border border-line text-muted hover:text-ink hover:border-brand-purple font-heading text-[11px] rounded-pill px-2 py-0.5 transition-colors disabled:opacity-40 disabled:hover:text-muted disabled:hover:border-line'
            : 'self-start border border-line text-ink font-heading font-semibold text-sm rounded-lg px-3 py-1.5 hover:bg-field transition-colors disabled:opacity-40'
        }
      >
        {posilam ? t('upominky.posilam') : t('upominky.poslatUpominku')}
      </button>
      {hlaska && <span className="text-[11px] font-body text-status-done">{hlaska}</span>}
      {chyba && <span className="text-[11px] font-body text-danger">{chyba}</span>}
    </span>
  );
}
