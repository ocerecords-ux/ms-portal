'use client';

import { useState } from 'react';
import type { Jazyk } from '@/lib/jazyk';

/**
 * ODKAZ JEN NA HLASY K PŘEPOSLÁNÍ (zadání 6. 12. 2026: „ještě by tam měla
 * být možnost to poslat na klienta. Tzn. když toto pošlu na klienta
 * (agentura), tak on to může zkopírovat a poslat přímo na klienta. Jde mi
 * o ty hlasy jen").
 *
 * Nabídku dostává agentura a ta ji svému klientovi poslat nemůže - jsou
 * v ní ceny, kterými se živí. Tohle je druhý odkaz na tutéž věc bez nich:
 * jen hlasy k poslechu.
 *
 * SEDÍ POD CASTINGEM, ne nahoře u nadpisu. Je to krok, který přijde na řadu,
 * až si agentura hlasy poslechne - ne to první, co má na stránce vidět.
 */
export function OdkazNaHlasy({ token, jazyk }: { token: string; jazyk: Jazyk }) {
  const en = jazyk === 'en';
  const [zkopirovano, setZkopirovano] = useState(false);

  /*
   * Adresa se skládá v prohlížeči, ne na serveru. Portál běží na víc
   * adresách (msportal.cz i náhledy na Vercelu) a odkaz má vést tam, odkud
   * se člověk dívá - jinak by si zkopíroval adresu, kterou sám nemá otevřenou.
   */
  const odkaz = typeof window === 'undefined' ? '' : `${window.location.origin}/hlasy/${token}`;

  async function zkopiruj() {
    try {
      await navigator.clipboard.writeText(odkaz);
      setZkopirovano(true);
      window.setTimeout(() => setZkopirovano(false), 2500);
    } catch {
      /* Když schránka nejde (starší prohlížeč, http), zůstane odkaz
         v políčku vedle - dá se označit a zkopírovat ručně. */
    }
  }

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-2">
      <span className="text-xs font-heading text-muted uppercase tracking-wide">
        {/* Texty lokálně - lib/jazyk.ts si drží paralelní překladovou dávku. */}
        {en ? 'Forward the voices' : 'Poslat hlasy dál'}
      </span>
      <p className="m-0 text-sm font-body text-muted">
        {en
          ? 'Passing this on to your own client? This link shows the voices only — no prices and nothing from the quotation.'
          : 'Posíláte to dál svému klientovi? Tenhle odkaz ukáže jen hlasy — bez cen a bez čehokoliv z nabídky.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={odkaz}
          readOnly
          onFocus={(e) => e.currentTarget.select()}
          className="flex-1 min-w-[220px] rounded-lg border border-line bg-field px-3 py-2 text-sm font-body text-muted outline-none"
        />
        <button
          type="button"
          onClick={() => void zkopiruj()}
          className="shrink-0 rounded-pill font-heading font-semibold text-sm px-4 py-2 cursor-pointer border border-line text-ink hover:border-brand-purple transition-colors"
        >
          {zkopirovano ? (en ? 'Copied' : 'Zkopírováno') : en ? 'Copy the link' : 'Zkopírovat odkaz'}
        </button>
      </div>
    </div>
  );
}
