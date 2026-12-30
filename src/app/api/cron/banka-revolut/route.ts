import { NextRequest, NextResponse } from 'next/server';
import { smiDoBanky } from '@/lib/bankaPristup';
import { jeUlohaZVercelu } from '@/lib/cronGuard';
import { revolutNastaven, sesynchronizujRevolut } from '@/lib/revolutServer';

/**
 * STAŽENÍ POHYBŮ Z REVOLUTU (30. 12. 2026: „musíme nastavit synchronizaci
 * plateb a faktur zvlášť na Ltd").
 *
 * Londýnská Ltd má účet v Revolutu, do schránky banka@mediaspace.cz chodí jen
 * upozornění z Air Bank - tyhle platby by se tedy nespárovaly nikdy. Revolut
 * má veřejné API, takže se pohyby stahují rovnou z něj; viz
 * lib/revolutServer.ts.
 *
 * Pouští to Vercel Cron každou čtvrthodinu. Dokud není klíč nastavený,
 * neděje se nic a úloha hned končí - prázdný běh nestojí za hlášku.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function smiSem(req: NextRequest): Promise<boolean> {
  const tajemstvi = process.env.CRON_SECRET;
  if (tajemstvi) {
    if (req.headers.get('authorization') === `Bearer ${tajemstvi}`) return true;
  } else if (jeUlohaZVercelu(req)) {
    return true;
  }
  return smiDoBanky();
}

export async function GET(req: NextRequest) {
  if (!(await smiSem(req))) return NextResponse.json({ error: 'Nemáte oprávnění.' }, { status: 403 });
  if (!revolutNastaven()) return NextResponse.json({ ok: true, preskoceno: 'Revolut není nastavený.' });

  try {
    const vysledek = await sesynchronizujRevolut();
    return NextResponse.json({ ok: true, ...vysledek });
  } catch (err) {
    console.error('Cron banka-revolut selhal:', err);
    return NextResponse.json({ error: 'Stažení pohybů z Revolutu se nepodařilo.' }, { status: 500 });
  }
}
