import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth';
import { odpovedChyby } from '@/lib/chybyApi';
import { prisma } from '@/lib/db';
import { expenseTotalMinor, uhrazenoMinor, zbyvaMinor } from '@/lib/expenses';
import { notifyMany } from '@/lib/notifications';
import { castkaVPoradku, zadostiBezi, zbyvaZadosti } from '@/lib/proplaceni';

/**
 * ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU (zadání 16. 12. 2026: „ještě bych nastavil, že si
 * můžou třikrát za rok požádat zvukaři o okamžité proplacení faktury nebo
 * její část").
 *
 * Zakládá ji člověk U SVÉ FAKTURY ve Výkazech. Routa si hlídá tři věci, aby
 * se to nedalo obejít odesláním formuláře dvakrát:
 *   1. faktura musí být jeho (`nahralId`) a nesmí být celá zaplacená,
 *   2. částka nesmí být vyšší než zbytek dokladu (ani nula),
 *   3. letos musí zbývat aspoň jedna žádost (viz lib/proplaceni.ts).
 *
 * Portál nic neplatí - jen o žádosti dá vědět těm, kdo na peníze vidí.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return odpovedChyby('chybaApi.bezOpravneni', 403);

  // Spouští se až 1. 1. 2027 (viz lib/proplaceni.ts).
  if (!zadostiBezi()) return odpovedChyby('proplaceni.chybaJesteNebezi', 400);

  const telo = (await req.json().catch(() => null)) as {
    expenseId?: unknown;
    castkaMinor?: unknown;
  } | null;

  const expenseId = typeof telo?.expenseId === 'string' ? telo.expenseId : '';
  const zadano = Number(telo?.castkaMinor);
  if (!expenseId) return odpovedChyby('chybaApi.neplatnaData', 400);

  const doklad = await prisma.expense
    .findFirst({
      where: { id: expenseId, nahralId: session.user.id },
      select: {
        id: true,
        stav: true,
        amountExVatMinor: true,
        vatRate: true,
        currency: true,
        paid: true,
        description: true,
        attachmentName: true,
        uhrady: { select: { castkaMinor: true } },
        zadostiOProplaceni: { where: { stav: 'CEKA' }, select: { id: true } },
      },
    })
    .catch(() => null);

  if (!doklad) return odpovedChyby('chybaApi.dokladNenalezen', 404);

  /**
   * AŽ U ZAŘAZENÉ FAKTURY (zadání 16. 12. 2026: „faktura musí být nejdříve
   * zařazena"). Dokud ji účetní neprojde, nemá doklad vyplněnou částku -
   * žádat se nedá o nic.
   */
  if (doklad.stav !== 'ZARAZENY') return odpovedChyby('proplaceni.chybaNezarazena', 400);

  const celkem = expenseTotalMinor(doklad.amountExVatMinor, doklad.vatRate);
  const zbyvaNaFakture = zbyvaMinor(celkem, uhrazenoMinor(doklad.uhrady, celkem, doklad.paid));
  if (zbyvaNaFakture <= 0) return odpovedChyby('proplaceni.chybaZaplacena', 400);

  // Druhá žádost u téže faktury nemá co řešit - první pořád čeká.
  if (doklad.zadostiOProplaceni.length > 0) return odpovedChyby('proplaceni.chybaUzCeka', 400);

  const prehled = await zbyvaZadosti(session.user.id);
  if (prehled.zbyva <= 0) return odpovedChyby('proplaceni.chybaVycerpano', 400);

  if (!castkaVPoradku(zadano, zbyvaNaFakture)) return odpovedChyby('proplaceni.chybaCastka', 400);

  const jmeno = session.user.name || session.user.email || null;

  const zadost = await prisma.zadostOProplaceni
    .create({
      data: {
        expenseId: doklad.id,
        userId: session.user.id,
        jmeno,
        castkaMinor: zadano,
      },
      select: { id: true },
    })
    .catch(() => null);

  if (!zadost) return odpovedChyby('proplaceni.chybaUlozeni', 500);

  /**
   * KDO SE TO DOZVÍ: kdo vidí na peníze (příznak *Vidí sekci Banka*). Tatáž
   * dvojice, která řeší úhrady a neodeslané faktury - nezakládá se kvůli
   * tomu další příznak. Když ho nemá nikdo, jde to všem Žůžo-labůžo, stejně
   * jako se chová sama sekce Banka.
   */
  const oznacenych = await prisma.user.count({ where: { active: true, vidiBanku: true } }).catch(() => 0);
  const komu = await prisma.user
    .findMany({
      where: oznacenych > 0 ? { active: true, vidiBanku: true } : { active: true, role: 'ADMIN' },
      select: { id: true },
    })
    .catch(() => []);

  const castkaText = `${(zadano / 100).toLocaleString('cs-CZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${doklad.currency}`;

  await notifyMany(
    komu.map((u) => u.id),
    {
      kind: 'ZADOST_O_PROPLACENI',
      title: `${jmeno ?? 'Někdo z týmu'} žádá o dřívější úhradu`,
      body: `${doklad.description || doklad.attachmentName || 'faktura'} — ${castkaText}`,
      url: `/admin/doklady/vydaje/${doklad.id}`,
    },
  ).catch(() => null);

  return NextResponse.json({ ok: true, zbyva: Math.max(0, prehled.zbyva - 1) });
}
