'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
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

/**
 * ZASTAVENÍ UPOMÍNEK U JEDNÉ FAKTURY (zadání 14. 12. 2026: „ještě potřebuji
 * zastavit upomínky mít možnost u faktur").
 *
 * Do teď se daly vypnout jen všechny naráz, přepínačem v nastavení - jenže
 * důvod bývá u jedné faktury: klient se domluvil na splátkách, čeká se na
 * dobropis, faktura visí schválně. Kvůli jedné se vypínaly všem a pak se
 * zapomnělo zapnout je zpátky.
 *
 * Zastaví to jen ranní automat. Ruční tlačítko vedle posílá dál - kdo na něj
 * klikne, dělá to záměrně. Zpátky se to pustí týmž tlačítkem.
 */
const ZASTAVIT = {
  cs: {
    zastavit: 'Zastavit upomínky',
    spustit: 'Spustit upomínky',
    pracuji: 'Měním…',
    zastaveno: 'Upomínky zastavené',
    zastavenoKdo: 'Upomínky zastavil {kdo}',
    titulZastavit: 'Ranní úloha už tuhle fakturu upomínat nebude. Poslat upomínku ručně jde dál.',
    titulSpustit: 'Upomínky u téhle faktury zase půjdou samy, podle nastavení.',
    selhalo: 'Nepodařilo se to přepnout.',
  },
  en: {
    zastavit: 'Stop reminders',
    spustit: 'Resume reminders',
    pracuji: 'Changing…',
    zastaveno: 'Reminders stopped',
    zastavenoKdo: 'Reminders stopped by {kdo}',
    titulZastavit: 'The morning job will stop reminding about this invoice. Sending one by hand still works.',
    titulSpustit: 'Reminders for this invoice will go out again, as set up.',
    selhalo: 'It could not be switched.',
  },
};

export function ZastavitUpominky({
  invoiceId,
  zastaveno,
  /** Kompaktní podoba do tabulky; jinak plnohodnotné tlačítko do detailu. */
  drobne = false,
}: {
  invoiceId: string;
  zastaveno: boolean;
  drobne?: boolean;
}) {
  const jazyk = useJazyk();
  const router = useRouter();
  const texty = ZASTAVIT[jazyk];
  const [pracuji, setPracuji] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);

  async function prepni() {
    setPracuji(true);
    setChyba(null);
    try {
      const res = await fetch('/api/admin/upominky/zastavit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId, zastavit: !zastaveno }),
      });
      if (!res.ok) {
        setChyba(texty.selhalo);
        return;
      }
      // Stav drží server (sloupec Upomínka i pruh v detailu) - překreslí se sám.
      router.refresh();
    } catch {
      setChyba(texty.selhalo);
    } finally {
      setPracuji(false);
    }
  }

  return (
    <span className="flex flex-col gap-0.5 items-start">
      <button
        type="button"
        onClick={(e) => {
          // Stejně jako u odeslání: řádek tabulky sám vede na fakturu.
          e.preventDefault();
          e.stopPropagation();
          void prepni();
        }}
        disabled={pracuji}
        title={zastaveno ? texty.titulSpustit : texty.titulZastavit}
        className={
          drobne
            ? 'self-start border border-line text-muted hover:text-ink hover:border-brand-purple font-heading text-[11px] rounded-pill px-2 py-0.5 transition-colors disabled:opacity-40'
            : 'self-start border border-line text-ink font-heading font-semibold text-sm rounded-lg px-3 py-1.5 hover:bg-field transition-colors disabled:opacity-40'
        }
      >
        {pracuji ? texty.pracuji : zastaveno ? texty.spustit : texty.zastavit}
      </button>
      {chyba && <span className="text-[11px] font-body text-danger">{chyba}</span>}
    </span>
  );
}

/** Štítek „Upomínky zastavené" - do sloupce i do pruhu v detailu. */
export function StitekZastaveno({ kdo }: { kdo?: string | null }) {
  const jazyk = useJazyk();
  const texty = ZASTAVIT[jazyk];
  return (
    <span
      title={kdo ? texty.zastavenoKdo.replace('{kdo}', kdo) : undefined}
      className="inline-flex items-center self-start text-[11px] font-heading font-semibold px-2 py-0.5 rounded-pill whitespace-nowrap bg-field text-muted border border-line"
    >
      {texty.zastaveno}
    </span>
  );
}
