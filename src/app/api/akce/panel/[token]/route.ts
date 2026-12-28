import { NextResponse } from 'next/server';
import { nahlasDosle } from '@/lib/akcePanelServer';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * ZMÁČKNUTÉ TLAČÍTKO Z IPADU (zadání 29. 11. 2026).
 *
 * Otevřená routa jako pozvánky - iPad u stolu se nepřihlašuje. Název položky
 * se ověřuje proti seznamu té akce, takže odkaz neumí poslat týmu libovolný
 * text.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: { token: string } }) {
  const telo = (await req.json().catch(() => ({}))) as {
    polozka?: unknown;
    poznamka?: unknown;
  };
  const polozka = String(telo.polozka ?? '').slice(0, 60);
  const poznamka = telo.poznamka == null ? null : String(telo.poznamka).slice(0, 200);
  if (!polozka.trim()) return odpovedChyby('chybaApi.chybiPolozka', 400);

  const vysledek = await nahlasDosle(params.token, polozka, poznamka);
  if (!vysledek.ok) {
    const stav = vysledek.duvod === 'chyba' ? 500 : 404;
    const klic =
      vysledek.duvod === 'neplatny-odkaz'
        ? 'chybaApi.odkazUzNeplati'
        : vysledek.duvod === 'neznama-polozka'
          ? 'chybaApi.polozkuNezname'
          : 'chybaApi.nepodariloSeTo';
    return odpovedChyby(klic, stav);
  }

  return NextResponse.json({ ok: true, polozka: vysledek.polozka, poslano: vysledek.poslano });
}
