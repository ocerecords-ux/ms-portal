import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { smiDoBanky } from '@/lib/bankaPristup';
import { prozkoumejSchranku, zkontrolujBankovniPostu } from '@/lib/bankaMailServer';

/**
 * CO JE VE SCHRÁNCE S UPOZORNĚNÍMI (19. 12. 2026).
 *
 * Napřed se portál do schránky jen podívá (kolik je v ní zpráv, kam v nich
 * došel, od koho přišly ty poslední) a pak pustí jedno kolo čtení, přesně
 * jako každé dvě minuty cron. Z obojího je vidět, jestli banka e-maily vůbec
 * posílá, nebo jestli portál něco nepřečetl.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (!(await smiDoBanky())) return odpovedChyby('chybaApi.bezOpravneni', 403);

  try {
    const pruzkum = await prozkoumejSchranku();
    const kolo = pruzkum.chyba ? null : await zkontrolujBankovniPostu();
    return NextResponse.json({ pruzkum, kolo });
  } catch (err) {
    console.error('Průzkum schránky selhal:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}
