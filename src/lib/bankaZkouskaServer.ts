import { prisma } from '@/lib/db';
import { rozeberMailOPohybu } from '@/lib/bankaMail';
import { doparujUlozenePohyby, ulozAZparuj, type PohybKUlozeni } from '@/lib/bankaServer';
import { formatMoney } from '@/lib/doklady';

/**
 * ZKOUŠKA PÁROVÁNÍ NANEČISTO (19. 12. 2026: „a nemůžeme to nějak vytestovat?
 * Třeba napodobit nějaký mail z banky a vytvořit fiktivní fakturu").
 *
 * Portál si celou cestu projde sám: založí zkušební fakturu, napíše e-mail
 * přesně v takovém tvaru, v jakém chodí upozornění z banky, přečte ho TÝMŽ
 * kódem, kterým čte opravdovou poštu, pustí ho TÝMŽ párováním a nakonec se
 * podívá, jestli je faktura opravdu uhrazená.
 *
 * DVĚ ZKOUŠKY, protože to jsou dva různé případy:
 *   A) faktura už visí a přijde platba — tohle fungovalo vždycky;
 *   B) platba přijde DŘÍV, než je faktura vystavená — tohle byla ta chyba,
 *      kvůli které faktury zůstávaly neuhrazené. Zkouška ověří, že platba
 *      nejdřív zůstane ležet a že ji dopárování najde, jakmile faktura vznikne.
 *
 * PO SOBĚ SE UKLIDÍ ÚPLNĚ VŠECHNO. Zkušební faktura, zkušební klient
 * i zkušební účet se na konci smažou (a pro jistotu i na začátku, kdyby po
 * dřívější zkoušce něco zbylo). Zvoneček při zkoušce nezvoní a dopárování
 * sáhne JEN na pohyby, které si zkouška sama vyrobila — na opravdové platby
 * a faktury se nesahá.
 *
 * ČÍSLA ŘAD SE NEBEROU. Zkušební faktura má číslo „ZKOUŠKA-…", ne další
 * v řadě: číslování faktur se zkouškou hnout nesmí.
 */

export type KrokZkousky = { nazev: string; ok: boolean; detail: string };
export type VysledekZkousky = { kroky: KrokZkousky[]; proslo: boolean; chyba: string | null };

/** Podle čeho se zkušební věci poznají (a podle čeho se zase smažou). */
const KLIC_NAPOJENI = 'ucet:zkouska-parovani';
const JMENO_KLIENTA = 'ZKOUŠKA – párování plateb';
const PREDPONA_FAKTURY = 'ZKOUŠKA-';
const UCET = '9999999999/0100';

async function uklid(): Promise<void> {
  // Pohyby zmizí s napojením (kaskáda), položky s fakturou.
  await prisma.bankConnection.deleteMany({ where: { requisitionId: KLIC_NAPOJENI } });
  await prisma.invoice.deleteMany({ where: { number: { startsWith: PREDPONA_FAKTURY } } });
  await prisma.company.deleteMany({ where: { name: JMENO_KLIENTA } });
}

/** E-mail, jaký chodí z banky. Schválně plnou větou, ne jen poli. */
function napodobMail(castkaText: string, vs: string): { predmet: string; telo: string } {
  return {
    predmet: 'Pohyb na účtu',
    telo: [
      'Dobrý den,',
      '',
      `na účtu ${UCET} jsme vám připsali ${castkaText} Kč.`,
      'Odesílatel: ZKOUŠKA PÁROVÁNÍ s.r.o.',
      'Protiúčet: 123456789/0300',
      `Variabilní symbol: ${vs}`,
      'Zpráva pro příjemce: Zkouska parovani plateb',
      '',
      'Air Bank',
    ].join('\n'),
  };
}

/** Zkušební faktura: jedna položka, nulové DPH, ať je částka přesně daná. */
async function zalozFakturu(
  issuerCompanyId: string,
  companyId: string,
  cislo: string,
  vs: string,
  castkaMinor: number,
): Promise<{ id: string }> {
  const dnes = new Date();
  return prisma.invoice.create({
    data: {
      number: cislo,
      variableSymbol: vs,
      issuerCompanyId,
      companyId,
      currency: 'CZK',
      issueDate: dnes,
      dueDate: new Date(dnes.getTime() + 14 * 24 * 60 * 60 * 1000),
      subject: 'Zkouška párování plateb',
      status: 'SENT',
      // Upomínky se zkušební faktuře posílat nemají, i kdyby tu vteřinu
      // náhodou proběhl ranní automat.
      upominkyZastaveny: true,
      items: {
        create: [
          { description: 'Zkouška párování', quantity: 1, unitPriceMinor: castkaMinor, vatRate: 0, sortOrder: 0 },
        ],
      },
    },
    select: { id: true },
  });
}

function zaznamZMailu(externalId: string, pohyb: {
  castkaMinor: number;
  variabilniSymbol: string | null;
  protistrana: string | null;
  protiucet: string | null;
}): PohybKUlozeni {
  return {
    externalId,
    bookedAt: new Date(),
    amountMinor: pohyb.castkaMinor,
    currency: 'CZK',
    variableSymbol: pohyb.variabilniSymbol,
    counterpartyName: pohyb.protistrana,
    counterpartyAccount: pohyb.protiucet,
    reference: `Zkouska parovani plateb · VS: ${pohyb.variabilniSymbol ?? ''}`,
  };
}

export async function zkouskaParovani(): Promise<VysledekZkousky> {
  const kroky: KrokZkousky[] = [];
  const pridej = (nazev: string, ok: boolean, detail: string) => {
    kroky.push({ nazev, ok, detail });
    return ok;
  };

  try {
    await uklid();

    const nase = await prisma.issuerCompany.findFirst({ select: { id: true, name: true } });
    if (!nase) {
      return { kroky, proslo: false, chyba: 'Není nastavená žádná naše fakturační firma.' };
    }

    const klient = await prisma.company.create({ data: { name: JMENO_KLIENTA, type: 'KLIENT' } });
    const napojeni = await prisma.bankConnection.create({
      data: {
        institutionId: 'ZKOUSKA',
        institutionName: 'Zkouška párování',
        requisitionId: KLIC_NAPOJENI,
        label: `Zkušební účet ${UCET}`,
        // Schválně jiný stav než AKTIVNI: pravidelné stahování si tohohle
        // napojení nesmí všimnout.
        stav: 'ZKOUSKA',
        issuerCompanyId: nase.id,
      },
      select: { id: true },
    });

    const razitko = String(Date.now()).slice(-8);

    // ---------------------------------------------------------------- A
    const vsA = `91${razitko}`;
    const castkaA = 123_456; // 1 234,56 Kč
    const fakturaA = await zalozFakturu(nase.id, klient.id, `${PREDPONA_FAKTURY}A-${razitko}`, vsA, castkaA);
    pridej(
      'Založena zkušební faktura',
      true,
      `${PREDPONA_FAKTURY}A-${razitko}, variabilní symbol ${vsA}, ${formatMoney(castkaA, 'CZK')} (vystavená za ${nase.name}).`,
    );

    const mailA = napodobMail('1 234,56', vsA);
    const ctenyA = rozeberMailOPohybu(mailA.predmet, mailA.telo);
    const precteno =
      ctenyA !== null && ctenyA.castkaMinor === castkaA && ctenyA.variabilniSymbol === vsA;
    pridej(
      'Napodobený e-mail z banky přečten',
      precteno,
      ctenyA
        ? `Částka ${formatMoney(ctenyA.castkaMinor, 'CZK')}, variabilní symbol ${ctenyA.variabilniSymbol ?? '—'}, odesílatel ${ctenyA.protistrana ?? '—'}.`
        : 'Z e-mailu se nepodařilo vyčíst částku - portál by takovou zprávu zahodil.',
    );

    if (ctenyA) {
      await ulozAZparuj(napojeni.id, nase.id, [zaznamZMailu(`zkouska:a:${razitko}`, ctenyA)], { tiche: true });
    }
    const poA = await prisma.invoice.findUnique({ where: { id: fakturaA.id }, select: { status: true } });
    pridej(
      'Faktura se označila jako uhrazená',
      poA?.status === 'PAID',
      poA?.status === 'PAID'
        ? 'Sedí variabilní symbol i částka, takže se faktura označila sama.'
        : `Faktura zůstala ve stavu ${poA?.status ?? '—'}.`,
    );

    // ---------------------------------------------------------------- B
    const vsB = `92${razitko}`;
    const castkaB = 234_567; // 2 345,67 Kč
    const mailB = napodobMail('2 345,67', vsB);
    const ctenyB = rozeberMailOPohybu(mailB.predmet, mailB.telo);
    if (ctenyB) {
      await ulozAZparuj(napojeni.id, nase.id, [zaznamZMailu(`zkouska:b:${razitko}`, ctenyB)], { tiche: true });
    }
    const pohybB = await prisma.bankTransaction.findFirst({
      where: { connectionId: napojeni.id, externalId: `zkouska:b:${razitko}` },
      select: { id: true, stav: true },
    });
    pridej(
      'Platba, ke které zatím není faktura, zůstala ležet',
      pohybB?.stav === 'NOVA',
      pohybB
        ? `Pohyb ${formatMoney(castkaB, 'CZK')} má stav ${pohybB.stav} - zatím nemá k čemu patřit.`
        : 'Pohyb se vůbec neuložil.',
    );

    const fakturaB = await zalozFakturu(nase.id, klient.id, `${PREDPONA_FAKTURY}B-${razitko}`, vsB, castkaB);
    pridej(
      'Teprve teď se vystavila faktura',
      true,
      `${PREDPONA_FAKTURY}B-${razitko}, variabilní symbol ${vsB}, ${formatMoney(castkaB, 'CZK')} - tedy přesně ten případ, kdy klient zaplatil dřív.`,
    );

    const doparovano = await doparujUlozenePohyby({ tiche: true, jen: pohybB ? [pohybB.id] : [] });
    const poB = await prisma.invoice.findUnique({ where: { id: fakturaB.id }, select: { status: true } });
    pridej(
      'Dopárování platbu našlo',
      poB?.status === 'PAID',
      poB?.status === 'PAID'
        ? `Dopárování prošlo ${doparovano.prohlednuto} uloženou platbu a fakturu označilo jako uhrazenou. Na produkci tohle jede samo každých deset minut.`
        : `Faktura zůstala ve stavu ${poB?.status ?? '—'} - tohle je přesně ta chyba, kvůli které faktury zůstávaly neuhrazené.`,
    );

    const proslo = kroky.every((k) => k.ok);
    return { kroky, proslo, chyba: null };
  } catch (err) {
    console.error('Zkouška párování selhala:', err);
    return { kroky, proslo: false, chyba: err instanceof Error ? err.message : 'Zkouška se nepodařila.' };
  } finally {
    // Uklízí se vždycky, i když zkouška spadne v půlce.
    try {
      await uklid();
    } catch (err) {
      console.error('Úklid po zkoušce párování selhal:', err);
    }
  }
}
