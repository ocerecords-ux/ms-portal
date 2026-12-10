import { NextRequest, NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { prectiPrilohuDokladu } from '@/lib/postaServer';

/**
 * NAČTENÍ ÚDAJŮ Z PŘÍLOHY DOKLADU (zadání 20. 11. 2026: „potřebuju ještě, ať
 * si to načte z faktury ty údaje. Všechno to tam je. Číslo faktury,
 * splatnost…").
 *
 * Čtení běželo jen jednou, v dávce u schránky - když neprošlo, zůstala na
 * dokladu hláška a faktura prázdná. Tohle je stejná práce na tlačítko: účetní
 * si ji vyvolá u konkrétního dokladu, kdykoliv chce.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

  /**
   * CHYBA SE MUSÍ DOSTAT NA OBRAZOVKU. Když tohle spadlo, vracela se prázdná
   * pětistovka a účetní viděla jen „nepodařilo se" - z toho se nedá poznat,
   * jestli je problém v úložišti, v klíči k API, nebo v samotné faktuře.
   */
  try {
    const vysledek = await prectiPrilohuDokladu(params.id);
    if (!vysledek.ok) {
      return NextResponse.json({ error: 'cteni', hlaska: vysledek.chyba }, { status: 409 });
    }
    /**
     * VYČTENÉ ÚDAJE SE VRACEJÍ ZPÁTKY (oprava 10. 12. 2026: „proč to
     * nenačetlo? Je to úplně jednoduchý doklad").
     *
     * Čtení údaje do databáze zapsalo správně, jenže formulář na obrazovce si
     * je nepřevzal: `router.refresh()` překreslí pás nad dokladem, ale
     * políčka drží hodnoty z chvíle, kdy se stránka otevřela. Nahoře tak
     * svítilo „vyčteno s jistotou 97 %" a dole byla prázdná částka - a kdo
     * pak dal Uložit, přepsal vyčtená čísla zpátky na prázdno. Proto jdou
     * ven i tudy a obrazovka si jimi políčka rovnou přepíše.
     */
    return NextResponse.json({ ok: true, vyctene: vysledek.vyctene ?? null });
  } catch (err) {
    const hlaska = err instanceof Error ? err.message : 'neznámá chyba';
    console.error('Čtení přílohy dokladu spadlo:', hlaska);
    return NextResponse.json({ error: 'cteni', hlaska }, { status: 409 });
  }
}
