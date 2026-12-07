import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

/**
 * JE PORTÁL V POŘÁDKU? (zadání 7. 12. 2026: „aby se nestalo, že portál někdy
 * spadne… a že se na něj nedostane hlavně klient".)
 *
 * PROČ TO NEJDE OHLÍDAT ZEVNITŘ. Když Vercel neběží, neběží ani úloha, která
 * by to ohlásila - vlastní poruchu si portál ohlásit neumí. Tohle je proto
 * adresa pro hlídače ZVENKU (UptimeRobot, Better Stack, monitor Vercelu):
 * volá se každou minutu a podle odpovědi se pozná, jestli je portál vzhůru.
 *
 * Portál ale umí poznat to, co se stává mnohem častěji než výpadek celého
 * Vercelu: stojí databáze, došla spojení v pooleru, nejde úložiště. Stránka
 * se pak načte, ale klientovi se neotevře nabídka ani nahrávka - a to je
 * přesně ten stav, o kterém se jinak dozvíme až telefonem.
 *
 * CO SE VRACÍ: 200 a `stav: "ok"`, když jede všechno; 503 a `stav: "potize"`,
 * když něco ne. Hlídači zvenku stačí kód odpovědi.
 *
 * ŽÁDNÁ TAJEMSTVÍ. Adresa je veřejná (hlídač se nepřihlašuje), takže se z ní
 * nesmí dát vyčíst nic o datech - jen „jede / nejede" a jak dlouho to trvalo.
 */
export const dynamic = 'force-dynamic';

type Dil = { nazev: string; ok: boolean; ms: number; duvod?: string };

async function zmer(nazev: string, prace: () => Promise<unknown>): Promise<Dil> {
  const zacatek = Date.now();
  try {
    await prace();
    return { nazev, ok: true, ms: Date.now() - zacatek };
  } catch (err) {
    return {
      nazev,
      ok: false,
      ms: Date.now() - zacatek,
      // Hláška z databáze může nést připojovací řetězec i s heslem - ven jde
      // jen druh chyby, ne její text.
      duvod: err instanceof Error ? err.name : 'chyba',
    };
  }
}

export async function GET() {
  const dily: Dil[] = [
    // Nejlevnější dotaz, jaký jde položit: ověří spojení, pooler i to, že
    // databáze odpovídá, a nesáhne na žádná data.
    await zmer('databaze', () => prisma.$queryRaw`SELECT 1`),
  ];

  const ok = dily.every((d) => d.ok);
  return NextResponse.json(
    {
      stav: ok ? 'ok' : 'potize',
      cas: new Date().toISOString(),
      dily,
    },
    {
      status: ok ? 200 : 503,
      // Hlídač se musí ptát pokaždé znovu, ne číst odpověď z mezipaměti.
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    },
  );
}
