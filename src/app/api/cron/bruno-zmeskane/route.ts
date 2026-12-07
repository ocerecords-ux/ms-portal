import { NextRequest, NextResponse } from 'next/server';

import { odpovedChyby } from '@/lib/chybyApi';
import { smiSpustitUlohu } from '@/lib/cronGuard';
import { doberZmeskaneZpravy } from '@/lib/brunoZmeskaneServer';

/**
 * ZMEŠKANÉ ZPRÁVY (oprava 7. 12. 2026: „Bruno nám nějak spí").
 *
 * Bruna budil jen prohlížeč odesílatele a co ten dotaz nestihl, to Bruno
 * nikdy neviděl. Tahle úloha po pěti minutách dobere zprávy bez razítka -
 * viz lib/brunoZmeskaneServer.ts.
 *
 * Po pěti minutách, ne po čtvrthodině jako obchůzka: tohle není hlídání,
 * ale odpověď v rozhovoru. Čtvrt hodiny po zápisu strany už se nikdo nedívá.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function spust(req: NextRequest) {
  if (!(await smiSpustitUlohu(req))) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }
  try {
    const vysledek = await doberZmeskaneZpravy();
    return NextResponse.json({ ok: true, ...vysledek });
  } catch (err) {
    console.error('Dobírání zmeškaných zpráv selhalo:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}

export async function GET(req: NextRequest) {
  return spust(req);
}

export async function POST(req: NextRequest) {
  return spust(req);
}
