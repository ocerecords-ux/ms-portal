import { prisma } from '@/lib/db';
import { computeTotals, formatMoney } from '@/lib/doklady';
import { notifyMany } from '@/lib/notifications';
import { nactiSouhlas, nactiTransakce, nactiUcet, textPlatby, type GcTransakce } from '@/lib/gocardless';
import { najdiFakturuKPlatbe, vyctiVariabilniSymbol, type FakturaKParovani } from '@/lib/parovaniPlateb';
import type { Currency } from '@prisma/client';

/**
 * STAHOVÁNÍ POHYBŮ A PÁROVÁNÍ (zadání 17. 9. 2026: „potřebuju, ať se ta banka
 * páruje sama").
 *
 * Portál si z banky stáhne zaúčtované pohyby, uloží je (i ty, které k ničemu
 * nepatří - jinak by nebylo kde ověřit, proč faktura zůstala neuhrazená)
 * a zkusí je přiřadit k neuhrazeným fakturám. Pravidlo je v lib/parovaniPlateb:
 * sedí VS i částka → faktura se označí sama, sedí jen jedno → jen návrh.
 *
 * Pouští se to z cronu (/api/cron/banka) i tlačítkem v sekci Doklady.
 */

/** O kolik dnů zpátky se kouká, když se stahuje poprvé. */
const PRVNI_STAZENI_DNU = 90;
/** Překryv proti tomu, aby pohyb zaúčtovaný zpětně propadl. */
const PREKRYV_DNU = 7;

export type VysledekSynchronizace = {
  stazeno: number;
  nove: number;
  sparovano: number;
  navrhy: number;
  chyby: string[];
};

function minorZCastky(amount: string): number {
  const cislo = Number.parseFloat(String(amount).replace(',', '.'));
  if (!Number.isFinite(cislo)) return 0;
  return Math.round(cislo * 100);
}

function datumPohybu(t: GcTransakce): Date {
  const iso = t.bookingDate || t.valueDate;
  const datum = iso ? new Date(`${iso}T12:00:00.000Z`) : new Date();
  return Number.isNaN(datum.getTime()) ? new Date() : datum;
}

/** Id pohybu od banky. Když ho banka nedá, poskládá se z toho, co dala. */
function idPohybu(t: GcTransakce): string {
  if (t.transactionId) return t.transactionId;
  if (t.internalTransactionId) return t.internalTransactionId;
  const zaklad = [t.bookingDate, t.transactionAmount?.amount, t.debtorName, textPlatby(t)].join('|');
  return `bez-id:${zaklad.slice(0, 180)}`;
}

/** Neuhrazené faktury, mezi kterými se hledá. Součty se dopočítají z položek. */
async function neuhrazeneFaktury(issuerCompanyId: string | null): Promise<FakturaKParovani[]> {
  const faktury = await prisma.invoice.findMany({
    where: {
      status: 'SENT',
      ...(issuerCompanyId ? { issuerCompanyId } : {}),
    },
    select: {
      id: true,
      number: true,
      variableSymbol: true,
      currency: true,
      slevaProcent: true,
      slevaMinor: true,
      items: { select: { quantity: true, unitPriceMinor: true, vatRate: true } },
    },
  });

  return faktury.map((f) => ({
    id: f.id,
    number: f.number,
    variableSymbol: f.variableSymbol,
    currency: f.currency,
    totalIncVatMinor: computeTotals(f.items, { slevaProcent: f.slevaProcent, slevaMinor: f.slevaMinor }).incVat,
  }));
}

/**
 * Komu cinkne zvoneček. Jen těm, kdo na banku vidí (zadání 17. 9. 2026:
 * „nastavení a párování banky bych měl vidět jen já a Bára Šiblová") - kdo
 * se do sekce nedostane, nemá důvod vědět, kdo co zaplatil.
 */
async function adminiIds(): Promise<string[]> {
  const lide = await prisma.user.findMany({ where: { active: true, vidiBanku: true }, select: { id: true } });
  return lide.map((u) => u.id);
}

/**
 * Jedno napojení: stáhnout pohyby, uložit nové a zkusit je spárovat.
 */
async function sesynchronizujNapojeni(napojeni: {
  id: string;
  accountId: string | null;
  issuerCompanyId: string | null;
  lastSyncAt: Date | null;
  requisitionId: string;
  label: string | null;
}): Promise<VysledekSynchronizace> {
  const vysledek: VysledekSynchronizace = { stazeno: 0, nove: 0, sparovano: 0, navrhy: 0, chyby: [] };

  let accountId = napojeni.accountId;
  if (!accountId) {
    // Souhlas mohl být odkliknutý až po založení - zkusíme účet dotáhnout.
    const souhlas = await nactiSouhlas(napojeni.requisitionId);
    accountId = souhlas.accounts[0] ?? null;
    if (!accountId) {
      throw new Error('Souhlas v bance ještě není potvrzený.');
    }
    const ucet = await nactiUcet(accountId);
    await prisma.bankConnection.update({
      where: { id: napojeni.id },
      data: { accountId, iban: ucet.iban ?? null, stav: 'AKTIVNI' },
    });
  }

  const odeDne = new Date();
  odeDne.setDate(
    odeDne.getDate() -
      (napojeni.lastSyncAt
        ? Math.max(PREKRYV_DNU, Math.ceil((Date.now() - napojeni.lastSyncAt.getTime()) / 86400000) + PREKRYV_DNU)
        : PRVNI_STAZENI_DNU),
  );

  const pohyby = await nactiTransakce(accountId, odeDne);
  vysledek.stazeno = pohyby.length;
  if (pohyby.length === 0) return vysledek;

  // Překlad z tvaru GoCardless do našeho; párování je dál společné s importem
  // výpisu, ať se ta dvě místa nemůžou rozejít (29. 9. 2026).
  const zaznamy: PohybKUlozeni[] = pohyby.map((pohyb) => {
    const text = textPlatby(pohyb);
    return {
      externalId: idPohybu(pohyb),
      bookedAt: datumPohybu(pohyb),
      amountMinor: minorZCastky(pohyb.transactionAmount?.amount ?? '0'),
      currency: (pohyb.transactionAmount?.currency ?? 'CZK') as Currency,
      variableSymbol: vyctiVariabilniSymbol(text),
      counterpartyName: pohyb.debtorName ?? pohyb.creditorName ?? null,
      counterpartyAccount: pohyb.debtorAccount?.iban ?? pohyb.debtorAccount?.bban ?? null,
      reference: text || null,
    };
  });

  const ulozeno = await ulozAZparuj(napojeni.id, napojeni.issuerCompanyId, zaznamy);
  return { ...ulozeno, stazeno: pohyby.length };
}

/**
 * JEDEN POHYB TAK, JAK HO PORTÁL UKLÁDÁ - bez ohledu na to, odkud přišel.
 *
 * Tři cesty do banky (stažení přes API, upozornění e-mailem a nahraný výpis
 * ABO) se scházejí tady, aby párování, zvoneček i označování faktur existovaly
 * jen jednou.
 */
export type PohybKUlozeni = {
  externalId: string;
  bookedAt: Date;
  amountMinor: number;
  currency: Currency;
  variableSymbol: string | null;
  counterpartyName: string | null;
  counterpartyAccount: string | null;
  reference: string | null;
};

/**
 * NAJDE (nebo založí) NAPOJENÍ PRO ÚČET.
 *
 * Napojení je jen složka, do které pohyby patří - u e-mailu ani u výpisu se
 * k němu neváže žádný souhlas ani klíče. Klíč je schválně podle účtu a ne
 * podle zdroje: pohyby z upozornění e-mailem i ze staženého výpisu pak sedí
 * v jedné složce a kontrola na dvojí zápis má co porovnávat.
 *
 * KE KTERÉ NAŠÍ FIRMĚ ÚČET PATŘÍ se hledá podle čísla účtu na fakturační
 * firmě. Když se to netrefí, zůstane prázdné a páruje se proti všem
 * neuhrazeným fakturám - to je horší jen tím, že se hledá v širším poli.
 */
export async function napojeniProUcet(
  ucet: string,
  nazev: string | null,
  zdroj: { institutionId: string; institutionName: string },
): Promise<{ id: string; issuerCompanyId: string | null }> {
  const klic = `ucet:${ucet}`;
  const uz = await prisma.bankConnection.findUnique({
    where: { requisitionId: klic },
    select: { id: true, issuerCompanyId: true },
  });
  if (uz) return uz;

  const cistyUcet = ucet.replace(/\D/g, '').replace(/^0+/, '');
  const firmy = await prisma.issuerCompany.findMany({
    select: { id: true, bankAccounts: { select: { accountNumber: true, iban: true } } },
  });
  const firma = cistyUcet
    ? firmy.find((f) =>
        (f.bankAccounts ?? []).some((u) => {
          const cislo = (u.accountNumber ?? '').replace(/\D/g, '').replace(/^0+/, '');
          const iban = (u.iban ?? '').replace(/\s/g, '');
          return (cislo && cislo === cistyUcet) || (iban && iban.includes(cistyUcet));
        }),
      )
    : undefined;

  return prisma.bankConnection.create({
    data: {
      institutionId: zdroj.institutionId,
      institutionName: zdroj.institutionName,
      requisitionId: klic,
      label: nazev ? `${nazev} (${ucet})` : `Účet ${ucet}`,
      stav: 'AKTIVNI',
      issuerCompanyId: firma?.id ?? null,
    },
    select: { id: true, issuerCompanyId: true },
  });
}

/**
 * TENTÝŽ POHYB ZE DVOU ZDROJŮ. Upozornění e-mailem dorazí hned, výpis ABO
 * s týmž pohybem může přijít o den později - a protože e-mail ani výpis
 * nenesou společné číslo transakce, `externalId` se v takovém případě liší.
 *
 * Proto se kromě něj hlídá i trojice den + částka + variabilní symbol. Dva
 * pohyby, které se shodují ve všech třech, jsou tatáž platba: stejný
 * variabilní symbol znamená stejnou fakturu a nikdo neplatí jednu fakturu
 * dvakrát týmž dnem a touž částkou.
 */
async function uzZnamy(connectionId: string, zaznam: PohybKUlozeni): Promise<boolean> {
  const podleId = await prisma.bankTransaction.findUnique({
    where: { connectionId_externalId: { connectionId, externalId: zaznam.externalId } },
    select: { id: true },
  });
  if (podleId) return true;

  // Bez variabilního symbolu se na shodu spolehnout nedá - dvě stejně vysoké
  // platby v jednom dni jsou běžné a spojit je by znamenalo o jednu přijít.
  if (!zaznam.variableSymbol) return false;

  const den = new Date(zaznam.bookedAt);
  const od = new Date(Date.UTC(den.getUTCFullYear(), den.getUTCMonth(), den.getUTCDate()));
  const do_ = new Date(od.getTime() + 24 * 60 * 60 * 1000);

  const podleUdaju = await prisma.bankTransaction.findFirst({
    where: {
      connectionId,
      variableSymbol: zaznam.variableSymbol,
      amountMinor: zaznam.amountMinor,
      bookedAt: { gte: od, lt: do_ },
    },
    select: { id: true },
  });
  return Boolean(podleUdaju);
}

/** Uloží, co portál ještě nezná, a zkusí to přiřadit k neuhrazeným fakturám. */
export async function ulozAZparuj(
  connectionId: string,
  issuerCompanyId: string | null,
  zaznamy: PohybKUlozeni[],
  /** `tiche: true` = bez zvonečku. Používá to jen zkouška párování. */
  moznosti?: { tiche?: boolean },
): Promise<VysledekSynchronizace> {
  const vysledek: VysledekSynchronizace = { stazeno: zaznamy.length, nove: 0, sparovano: 0, navrhy: 0, chyby: [] };
  if (zaznamy.length === 0) return vysledek;

  const faktury = await neuhrazeneFaktury(issuerCompanyId);
  const uhrazene: { invoiceId: string; amountMinor: number; currency: Currency; bookedAt: Date }[] = [];

  for (const zaznam of zaznamy) {
    if (await uzZnamy(connectionId, zaznam)) continue;

    const data = { ...zaznam, connectionId };
    const nalez = najdiFakturuKPlatbe(
      {
        amountMinor: zaznam.amountMinor,
        currency: zaznam.currency,
        variableSymbol: zaznam.variableSymbol,
        reference: zaznam.reference ?? '',
      },
      faktury,
    );

    if (nalez.druh === 'presna') {
      await prisma.bankTransaction.create({
        data: { ...data, stav: 'AUTO', invoiceId: nalez.invoiceId, navrhDuvod: nalez.duvod },
      });
      await prisma.invoice.update({
        where: { id: nalez.invoiceId },
        data: { status: 'PAID', paidAt: zaznam.bookedAt, paidAmountMinor: zaznam.amountMinor },
      });
      // Uhrazená faktura už není ve hře pro další pohyb ze stejné dávky.
      const index = faktury.findIndex((f) => f.id === nalez.invoiceId);
      if (index >= 0) faktury.splice(index, 1);
      uhrazene.push({
        invoiceId: nalez.invoiceId,
        amountMinor: zaznam.amountMinor,
        currency: zaznam.currency,
        bookedAt: zaznam.bookedAt,
      });
      vysledek.sparovano++;
    } else if (nalez.druh === 'navrh') {
      await prisma.bankTransaction.create({
        data: { ...data, stav: 'NAVRH', navrhInvoiceId: nalez.invoiceId, navrhDuvod: nalez.duvod },
      });
      vysledek.navrhy++;
    } else {
      await prisma.bankTransaction.create({ data: { ...data, stav: 'NOVA', navrhDuvod: nalez.duvod } });
    }
    vysledek.nove++;
  }

  if (!moznosti?.tiche && (uhrazene.length > 0 || vysledek.navrhy > 0)) {
    await oznam(uhrazene, vysledek.navrhy);
  }

  return vysledek;
}

/** Zvoneček: co se zaplatilo a kolik věcí čeká na odklik. */
async function oznam(
  uhrazene: { invoiceId: string; amountMinor: number; currency: Currency; bookedAt: Date }[],
  navrhy: number,
) {
  const prijemci = await adminiIds();
  if (prijemci.length === 0) return;

  for (const platba of uhrazene) {
    const faktura = await prisma.invoice.findUnique({
      where: { id: platba.invoiceId },
      select: { number: true, company: { select: { name: true } } },
    });
    await notifyMany(prijemci, {
      kind: 'faktura-uhrazena',
      title: `Uhrazeno: faktura ${faktura?.number ?? ''}`,
      body: `${faktura?.company?.name ?? 'Odběratel'} poslal ${formatMoney(platba.amountMinor, platba.currency)}.`,
      url: '/admin/doklady/faktury',
    });
  }

  if (navrhy > 0) {
    await notifyMany(prijemci, {
      kind: 'banka-navrh',
      title: navrhy === 1 ? 'Platba čeká na spárování' : `${navrhy} platby čekají na spárování`,
      body: 'Částka nebo variabilní symbol nesedí přesně - podívejte se na to.',
      url: '/admin/doklady/banka',
    });
  }
}

/**
 * DOPÁROVÁNÍ ULOŽENÝCH POHYBŮ (19. 12. 2026: „pořád nám nefunguje to párování
 * dokladů" — faktury zůstávaly neuhrazené, i když peníze dávno přišly).
 *
 * CO BYLO ŠPATNĚ: pohyb se páral JEDINKRÁT, ve chvíli, kdy dorazil. Když
 * v tu chvíli faktura ještě nebyla vystavená (klient platí podle zálohové,
 * nebo se fakturuje až druhý den), nesedělo nic a pohyb zůstal ležet ve stavu
 * NOVÁ — a už se na něj nikdo nikdy nepodíval. Faktura vystavená o hodinu
 * později proto zůstala neuhrazená napořád, protože platba k ní patřící byla
 * z pohledu portálu „vyřízená".
 *
 * Tohle projde uložené nespárované příchozí platby znovu proti dnešním
 * neuhrazeným fakturám. Pravidlo zůstává stejné — samo se označí jen to, kde
 * sedí variabilní symbol i částka. Návrh se z nespárované platby stát může,
 * obráceně ne: co už jednou někdo viděl jako návrh, portál sám nepřeklopí.
 *
 * Běží z cronu /api/cron/banka-doparovat a ze stejných tlačítek jako
 * stahování.
 */

/** Jak staré platby se ještě zkoušejí dopárovat. */
const DOPAROVANI_DNU = 365;
/** Kolik pohybů na jedno kolo. Víc jich najednou nevznikne. */
const DOPAROVANI_NA_KOLO = 300;

export type VysledekDoparovani = { prohlednuto: number; sparovano: number; navrhy: number };

export async function doparujUlozenePohyby(
  /**
   * `tiche: true` = bez zvonečku, `jen` = jen tyhle pohyby. Obojí používá
   * jen zkouška párování, ať si nesáhne na opravdové platby.
   */
  moznosti?: { tiche?: boolean; jen?: string[] },
): Promise<VysledekDoparovani> {
  const vysledek: VysledekDoparovani = { prohlednuto: 0, sparovano: 0, navrhy: 0 };
  const hranice = new Date(Date.now() - DOPAROVANI_DNU * 24 * 60 * 60 * 1000);

  const pohyby = await prisma.bankTransaction.findMany({
    where: {
      stav: { in: ['NOVA', 'NAVRH'] },
      invoiceId: null,
      amountMinor: { gt: 0 },
      bookedAt: { gte: hranice },
      ...(moznosti?.jen ? { id: { in: moznosti.jen } } : {}),
    },
    select: {
      id: true,
      stav: true,
      amountMinor: true,
      currency: true,
      variableSymbol: true,
      reference: true,
      bookedAt: true,
      connection: { select: { issuerCompanyId: true } },
    },
    orderBy: { bookedAt: 'asc' },
    take: DOPAROVANI_NA_KOLO,
  });
  if (pohyby.length === 0) return vysledek;

  /**
   * Faktury se načtou jednou na každou naši firmu a pak se v seznamu jen
   * škrtá. Dotaz na každý pohyb zvlášť by při třech stech pohybech znamenal
   * tři sta dotazů a součty se počítají z položek.
   */
  const fakturyFirmy = new Map<string, FakturaKParovani[]>();
  const uhrazene: { invoiceId: string; amountMinor: number; currency: Currency; bookedAt: Date }[] = [];

  for (const pohyb of pohyby) {
    vysledek.prohlednuto++;
    const firma = pohyb.connection?.issuerCompanyId ?? null;
    const klic = firma ?? '';
    let faktury = fakturyFirmy.get(klic);
    if (!faktury) {
      faktury = await neuhrazeneFaktury(firma);
      fakturyFirmy.set(klic, faktury);
    }

    const nalez = najdiFakturuKPlatbe(
      {
        amountMinor: pohyb.amountMinor,
        currency: pohyb.currency,
        variableSymbol: pohyb.variableSymbol,
        reference: pohyb.reference ?? '',
      },
      faktury,
    );

    if (nalez.druh === 'presna') {
      await prisma.bankTransaction.update({
        where: { id: pohyb.id },
        data: { stav: 'AUTO', invoiceId: nalez.invoiceId, navrhInvoiceId: null, navrhDuvod: nalez.duvod },
      });
      await prisma.invoice.update({
        where: { id: nalez.invoiceId },
        data: { status: 'PAID', paidAt: pohyb.bookedAt, paidAmountMinor: pohyb.amountMinor },
      });
      const index = faktury.findIndex((f) => f.id === nalez.invoiceId);
      if (index >= 0) faktury.splice(index, 1);
      uhrazene.push({
        invoiceId: nalez.invoiceId,
        amountMinor: pohyb.amountMinor,
        currency: pohyb.currency,
        bookedAt: pohyb.bookedAt,
      });
      vysledek.sparovano++;
      continue;
    }

    if (nalez.druh === 'navrh' && pohyb.stav === 'NOVA') {
      await prisma.bankTransaction.update({
        where: { id: pohyb.id },
        data: { stav: 'NAVRH', navrhInvoiceId: nalez.invoiceId, navrhDuvod: nalez.duvod },
      });
      vysledek.navrhy++;
      continue;
    }

    /**
     * Pořád to nikam nepatří. Důvod se přepíše, ať na kartě pohybu stojí
     * dnešní pravda („variabilní symbol nesedí žádné neuhrazené faktuře"),
     * a ne ta z doby, kdy platba přišla.
     */
    if (pohyb.stav === 'NOVA' && nalez.druh === 'nic') {
      await prisma.bankTransaction.update({ where: { id: pohyb.id }, data: { navrhDuvod: nalez.duvod } });
    }
  }

  if (!moznosti?.tiche && (uhrazene.length > 0 || vysledek.navrhy > 0)) {
    await oznam(uhrazene, vysledek.navrhy);
  }
  return vysledek;
}

/**
 * CO BY PORTÁL S TOUHLE PLATBOU UDĚLAL - a nic neuloží (19. 12. 2026).
 *
 * Pro zkoušku čtení opravdového e-mailu z banky: člověk vloží text, portál
 * ukáže, co z něj přečetl, a tohle k tomu dopoví, ke které faktuře by platbu
 * přiřadil. Páruje se proti VŠEM neuhrazeným fakturám, bez ohledu na firmu -
 * ve zkoušce není napojení, ze kterého by se firma poznala.
 */
export async function zkusPrirazeniNanecisto(platba: {
  amountMinor: number;
  currency: string;
  variableSymbol?: string | null;
  reference?: string | null;
}): Promise<{ druh: 'presna' | 'navrh' | 'nic'; duvod: string; faktura: string | null }> {
  const faktury = await neuhrazeneFaktury(null);
  const nalez = najdiFakturuKPlatbe(platba, faktury);
  const id = nalez.druh === 'nic' ? null : nalez.invoiceId;
  const faktura = id ? (faktury.find((f) => f.id === id)?.number ?? null) : null;
  return { druh: nalez.druh, duvod: nalez.duvod, faktura };
}

/** Všechna napojení naráz. Chyba jednoho účtu nezastaví ostatní. */
export async function sesynchronizujBanku(): Promise<VysledekSynchronizace> {
  const celkem: VysledekSynchronizace = { stazeno: 0, nove: 0, sparovano: 0, navrhy: 0, chyby: [] };

  /**
   * ÚČTY, KTERÉ ŽIJÍ Z MAILŮ A VÝPISŮ, SE PŘES GOCARDLESS NESTAHUJÍ
   * (19. 12. 2026). Dřív se o ně stahovací úloha pokoušela taky a u každého
   * zapsala „Přihlášení do GoCardless selhalo (401)" - na obrazovce pak svítila
   * červená hláška u účtu, se kterým je všechno v pořádku: pohyby mu nosí
   * upozornění e-mailem, ne API.
   */
  const napojeni = await prisma.bankConnection.findMany({
    where: {
      stav: { in: ['AKTIVNI', 'CEKA'] },
      NOT: { institutionId: { in: ['MAIL_UPOZORNENI', 'ABO_VYPIS', 'ZKOUSKA'] } },
    },
    select: {
      id: true,
      accountId: true,
      issuerCompanyId: true,
      lastSyncAt: true,
      requisitionId: true,
      label: true,
      consentExpiresAt: true,
    },
  });

  for (const n of napojeni) {
    try {
      const d = await sesynchronizujNapojeni(n);
      celkem.stazeno += d.stazeno;
      celkem.nove += d.nove;
      celkem.sparovano += d.sparovano;
      celkem.navrhy += d.navrhy;
      await prisma.bankConnection.update({
        where: { id: n.id },
        data: { lastSyncAt: new Date(), lastSyncError: null, stav: 'AKTIVNI' },
      });
    } catch (err) {
      const zprava = err instanceof Error ? err.message : 'Neznámá chyba.';
      celkem.chyby.push(`${n.label ?? 'účet'}: ${zprava}`);
      // Vypršelý souhlas není chyba k opravování - je to úkol pro člověka.
      const vyprselo = /401|403|expired|EXPIRED/i.test(zprava);
      await prisma.bankConnection.update({
        where: { id: n.id },
        data: { lastSyncError: zprava, ...(vyprselo ? { stav: 'VYPRSELO' } : {}) },
      });
    }
  }

  return celkem;
}

/**
 * Ruční spárování nebo odložení jednoho pohybu (tlačítka v přehledu).
 *
 * Co se nepovede, vrací KLÍČ do slovníku, ne hotovou větu (dávka 7w): tyhle
 * hlášky jdou rovnou na obrazovku a ta si je přeloží sama. Český text zůstává
 * zdrojem pravdy ve slovníku (pravidlo 1).
 */
export async function rozhodniOPohybu(
  id: string,
  akce: 'sparovat' | 'ignorovat' | 'odparovat',
  invoiceId?: string | null,
): Promise<{ ok: true } | { klic: string }> {
  const pohyb = await prisma.bankTransaction.findUnique({ where: { id } });
  if (!pohyb) return { klic: 'chybaApi.pohybNenalezen' };

  if (akce === 'ignorovat') {
    await prisma.bankTransaction.update({
      where: { id },
      data: { stav: 'IGNOROVANA', invoiceId: null, navrhInvoiceId: null },
    });
    return { ok: true };
  }

  if (akce === 'odparovat') {
    if (pohyb.invoiceId) {
      // Faktura se vrací mezi neuhrazené - odznačení dělá totéž co tlačítko
      // „zrušit úhradu" v detailu faktury.
      await prisma.invoice.update({
        where: { id: pohyb.invoiceId },
        data: { status: 'SENT', paidAt: null, paidAmountMinor: null },
      });
    }
    await prisma.bankTransaction.update({ where: { id }, data: { stav: 'NOVA', invoiceId: null } });
    return { ok: true };
  }

  const cil = invoiceId || pohyb.navrhInvoiceId;
  if (!cil) return { klic: 'chybaApi.vyberteFakturuKPlatbe' };

  const faktura = await prisma.invoice.findUnique({ where: { id: cil }, select: { id: true, status: true } });
  if (!faktura) return { klic: 'chybaApi.fakturaNenalezena' };
  if (faktura.status === 'CANCELLED') return { klic: 'chybaApi.stornovanouFakturuNejdeParovat' };

  await prisma.invoice.update({
    where: { id: cil },
    data: { status: 'PAID', paidAt: pohyb.bookedAt, paidAmountMinor: pohyb.amountMinor },
  });
  await prisma.bankTransaction.update({
    where: { id },
    data: { stav: 'RUCNE', invoiceId: cil, navrhInvoiceId: null },
  });
  return { ok: true };
}
