import { NextRequest, NextResponse } from 'next/server';

import { odpovedChyby } from '@/lib/chybyApi';
import { smiSpustitUlohu } from '@/lib/cronGuard';
import { obejdiHlidky } from '@/lib/brunoHlidkaServer';

/**
 * BRUNOVA OBCHŮZKA (zadání 29. 11. 2026: „potřebovali bychom z Bruna udělat
 * takového asistenta, který by hlídal spoustu věcí").
 *
 * Běží po čtvrthodinách, protože hlásit se má HNED (volba 29. 11. 2026:
 * „všechno hned"), ne v ranním souhrnu. Každý nález se ohlásí jednou - viz
 * lib/brunoHlidkaServer.ts.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function spust(req: NextRequest) {
  if (!(await smiSpustitUlohu(req))) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }
  try {
    const vysledek = await obejdiHlidky();
    return NextResponse.json({ ok: true, ...vysledek });
  } catch (err) {
    console.error('Brunova obchůzka selhala:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}

export async function GET(req: NextRequest) {
  return spust(req);
}

export async function POST(req: NextRequest) {
  return spust(req);
}
