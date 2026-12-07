import { NextRequest, NextResponse } from 'next/server';

import { odpovedChyby } from '@/lib/chybyApi';
import { smiSpustitUlohu } from '@/lib/cronGuard';
import { zalohujData } from '@/lib/zalohaDatServer';

/**
 * NOČNÍ ZÁLOHA DAT MIMO PORTÁL (zadání 7. 12. 2026: „chtělo by to vymyslet
 * nějakou zálohu nebo pojistku, aby se nestalo, že portál někdy spadne
 * a všechno se ztratí").
 *
 * Co a kam se ukládá, popisuje lib/zalohaDatServer.ts. Běží v noci, kdy
 * v portálu nikdo není - export čte celou databázi a přes den by si bral
 * spojení, která potřebuje chat.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function spust(req: NextRequest) {
  if (!(await smiSpustitUlohu(req))) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }
  try {
    const vysledek = await zalohujData();
    return NextResponse.json(vysledek);
  } catch (err) {
    console.error('Noční záloha dat selhala:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}

export async function GET(req: NextRequest) {
  return spust(req);
}

export async function POST(req: NextRequest) {
  return spust(req);
}
