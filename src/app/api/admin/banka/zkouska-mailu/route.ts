import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';
import { smiDoBanky } from '@/lib/bankaPristup';
import { rozeberMailOPohybu } from '@/lib/bankaMail';
import { zkusPrirazeniNanecisto } from '@/lib/bankaServer';
import { formatMoney } from '@/lib/doklady';
import type { Currency } from '@prisma/client';

/**
 * CO PORTÁL PŘEČTE Z OPRAVDOVÉHO E-MAILU OD BANKY (19. 12. 2026).
 *
 * Zkouška s napodobeným e-mailem dokáže jen to, že portál rozumí tomu, co
 * jsme si sami vymysleli. Sem se vloží text skutečného upozornění z banky
 * a portál ukáže, co z něj vyčetl a ke které faktuře by platbu přiřadil.
 *
 * NIC SE NEUKLÁDÁ: žádný pohyb, žádná faktura se neoznačí. Je to čtení
 * nanečisto, dá se pouštět kolikrát se chce.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (!(await smiDoBanky())) return odpovedChyby('chybaApi.bezOpravneni', 403);

  try {
    const telo = (await req.json().catch(() => ({}))) as { predmet?: string; text?: string };
    const text = String(telo.text ?? '').trim();
    if (!text) return odpovedChyby('chybaApi.neplatnaData', 400);

    const pohyb = rozeberMailOPohybu(String(telo.predmet ?? ''), text);
    if (!pohyb) {
      return NextResponse.json({ precteno: null, prirazeni: null });
    }

    const mena = (pohyb.mena || 'CZK') as Currency;
    const precteno = {
      castka: formatMoney(pohyb.castkaMinor, mena),
      prichozi: pohyb.castkaMinor > 0,
      mena: pohyb.mena,
      variabilniSymbol: pohyb.variabilniSymbol,
      specifickySymbol: pohyb.specifickySymbol,
      protistrana: pohyb.protistrana,
      protiucet: pohyb.protiucet,
      ucet: pohyb.ucet,
      zprava: pohyb.zprava,
    };

    // U odchozí platby se párovat nemá co - faktury jsou příchozí peníze.
    const prirazeni =
      pohyb.castkaMinor > 0
        ? await zkusPrirazeniNanecisto({
            amountMinor: pohyb.castkaMinor,
            currency: mena,
            variableSymbol: pohyb.variabilniSymbol,
            reference: [pohyb.zprava, pohyb.variabilniSymbol ? `VS: ${pohyb.variabilniSymbol}` : null]
              .filter(Boolean)
              .join(' · '),
          })
        : null;

    return NextResponse.json({ precteno, prirazeni });
  } catch (err) {
    console.error('Zkouška čtení e-mailu selhala:', err);
    return odpovedChyby('chybaApi.ulohaNepodarila', 500);
  }
}
