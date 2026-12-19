import { NextRequest, NextResponse } from 'next/server';
import { smiDoBanky } from '@/lib/bankaPristup';
import { jeUlohaZVercelu } from '@/lib/cronGuard';
import { doparujUlozenePohyby } from '@/lib/bankaServer';
import { hlidejTichoVeSchrance } from '@/lib/bankaMailServer';

/**
 * DOPÁROVÁNÍ ULOŽENÝCH PLATEB (19. 12. 2026: „pořád nám nefunguje to párování
 * dokladů").
 *
 * Pohyb se do teď páral jen ve chvíli, kdy dorazil z banky. Platba, která
 * přišla dřív, než byla faktura vystavená, zůstala ležet jako nespárovaná
 * a portál se k ní už nikdy nevrátil. Tahle úloha projde uložené nespárované
 * příchozí platby znovu proti dnešním neuhrazeným fakturám - viz
 * `doparujUlozenePohyby` v lib/bankaServer.ts.
 *
 * Pouští to Vercel Cron každých deset minut; ručně ten, kdo na banku vidí.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function smiSem(req: NextRequest): Promise<boolean> {
  const tajemstvi = process.env.CRON_SECRET;
  if (tajemstvi) {
    if (req.headers.get('authorization') === `Bearer ${tajemstvi}`) return true;
  } else if (jeUlohaZVercelu(req)) {
    // Jak se uloha z Vercelu pozna, vi jen lib/cronGuard.ts (29. 9. 2026).
    return true;
  }
  return smiDoBanky();
}

export async function GET(req: NextRequest) {
  if (!(await smiSem(req))) return NextResponse.json({ error: 'Nemáte oprávnění.' }, { status: 403 });

  try {
    const vysledek = await doparujUlozenePohyby();
    /**
     * Při té příležitosti se kouká i na to, jestli do schránky vůbec něco
     * chodí (19. 12. 2026) - samo upozornění si hlídá, aby cinklo nejvýš
     * jednou denně, takže mu desetiminutový takt nevadí.
     */
    const ticho = await hlidejTichoVeSchrance().catch((err) => {
      console.error('Hlídač ticha ve schránce selhal:', err);
      return { upozorneno: false, dnu: null };
    });
    return NextResponse.json({ ok: true, ...vysledek, ticho });
  } catch (err) {
    console.error('Cron banka-doparovat selhal:', err);
    return NextResponse.json({ error: 'Dopárování se nepodařilo.' }, { status: 500 });
  }
}
