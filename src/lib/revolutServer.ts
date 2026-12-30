import { createPrivateKey, sign as podepisData, type KeyObject } from 'crypto';
import { prisma } from '@/lib/db';
import { ulozAZparuj, type PohybKUlozeni, type VysledekSynchronizace } from '@/lib/bankaServer';
import { pohybyZOdpovedi, uctyZOdpovedi, type PohybZRevolutu, type UcetRevolutu } from '@/lib/revolut';
import { vyctiVariabilniSymbol } from '@/lib/parovaniPlateb';
import type { Currency } from '@prisma/client';

/**
 * NAPOJENÍ NA REVOLUT BUSINESS (zadání 30. 12. 2026).
 *
 * Londýnská Ltd má účet v Revolutu, ne v Air Bank, a její faktury se tím
 * pádem nepárovaly vůbec - do schránky banka@mediaspace.cz chodí jen
 * upozornění z Air Bank. Revolut Business má ale veřejné API, takže se pohyby
 * berou rovnou z něj.
 *
 * PŘÍSTUP JE JEN NA ČTENÍ. Klíč se zakládá v jejich API Console s použitím
 * „Analyse transactions" a právem Read; portál do Revolutu nic nezapisuje a
 * ani nemůže.
 *
 * CO MUSÍ BÝT VE VERCELU (Settings → Environment Variables):
 *   REVOLUT_API_KEY        - klíč z API Console. Bez něj se nic neděje.
 *   REVOLUT_PODPISOVY_KLIC - nepovinné. Privátní klíč Ed25519 v PEM, když se
 *                            klíč zakládal s „signing keys". Bez podepisování
 *                            se nechává prázdné.
 *   REVOLUT_PROSTREDI      - nepovinné, „sandbox" přepne na jejich zkušební
 *                            prostředí. Prázdné = ostrý provoz.
 *
 * TENHLE SOUBOR MLUVÍ SE SÍTÍ. Překlad JSONu na pohyby sedí vedle v
 * lib/revolut.ts, aby se dal zkoušet bez internetu.
 */

const ZDROJ = { institutionId: 'REVOLUT', institutionName: 'Revolut Business' };

/** Kolik dnů dozadu se pohyby berou, když se ještě nikdy nestahovalo. */
const DNU_POPRVE = 90;
/**
 * O kolik dnů se přesahuje poslední stažení. Pohyb může do Revolutu dosednout
 * se zpožděním a dvojí zápis `ulozAZparuj` stejně pozná podle id.
 */
const DNU_PRESAH = 3;

/**
 * PODPISOVÝ KLÍČ Z ČEHOKOLIV, CO SE DO PROMĚNNÉ DOSTANE (30. 12. 2026).
 *
 * Privátní klíč se do Vercelu vkládá ručně z TextEditu a cestou se mu stane
 * ledacos: přijde o zalomení řádků, místo nich má mezery, hlavičky `-----BEGIN
 * PRIVATE KEY-----` se někdy ztratí úplně nebo se jim pomlčky změní na jiné
 * znaky. Node pak hlásí jen „DECODER routines::unsupported" a nikdo neví proč.
 *
 * Proto se na zápis nespoléháme vůbec: vytáhne se z něj jen to, co vypadá
 * jako base64, složí se z toho DER a klíč se udělá z něj. Správně zapsaný PEM
 * projde beze změny, takže tahle cesta nikdy nic nepokazí - jen zachrání ten
 * polámaný.
 */
export function klicProPodpis(zapis: string): KeyObject | null {
  const text = (zapis ?? '').replace(/\\n/g, '\n').trim();
  if (!text) return null;

  // Nejdřív tak, jak to přišlo - správný PEM projde rovnou.
  if (text.includes('\n')) {
    try {
      return createPrivateKey(text);
    } catch {
      // Spadlo to? Zkusí se níž ta tvrdší cesta.
    }
  }

  /**
   * Zápis se rozseká na kusy podle všeho, co do base64 nepatří - tím zmizí
   * pomlčky, mezery i zalomení, ať mají jakoukoli podobu. Klíč je pak buď
   * nejdelší kus (hlavičky jsou krátká slova), nebo, když byl rozdělený do
   * řádků, jejich slepenec. Zkusí se obojí.
   */
  const kusy = text.split(/[^A-Za-z0-9+/=]+/).filter((k) => k.length > 0);
  if (kusy.length === 0) return null;

  const nejdelsi = kusy.reduce((a, b) => (b.length > a.length ? b : a), '');
  const slepenec = kusy.filter((k) => k.length > 16).join('');

  for (const base64 of [nejdelsi, slepenec]) {
    if (!base64) continue;
    try {
      return createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' });
    } catch {
      // Zkusí se další podoba.
    }
  }
  return null;
}

function zaklad(): string {
  return (process.env.REVOLUT_PROSTREDI ?? '').trim().toLowerCase() === 'sandbox'
    ? 'https://sandbox-b2b.revolut.com'
    : 'https://b2b.revolut.com';
}

export function revolutNastaven(): boolean {
  return Boolean((process.env.REVOLUT_API_KEY ?? '').trim());
}

/**
 * PODPIS POŽADAVKU. Revolut umí klíč, u kterého chce navíc podpis každého
 * volání: podepisuje se slepenec času, metody, cesty, dotazu a těla, klíčem
 * Ed25519, a výsledek jde v hlavičce jako base64. Když podpisový klíč není
 * nastavený, hlavičky se neposílají - klíč bez podepisování by je odmítl.
 */
function hlavicky(metoda: string, cesta: string, dotaz: string, telo: string): Record<string, string> {
  const klic = (process.env.REVOLUT_API_KEY ?? '').trim();
  const zakladni: Record<string, string> = {
    Authorization: `Bearer ${klic}`,
    Accept: 'application/json',
  };

  const podpisovy = klicProPodpis(process.env.REVOLUT_PODPISOVY_KLIC ?? '');
  if (!podpisovy) {
    if ((process.env.REVOLUT_PODPISOVY_KLIC ?? '').trim()) {
      throw new Error(
        'Podpisový klíč (REVOLUT_PODPISOVY_KLIC) se nepodařilo přečíst - zkontrolujte, že je v proměnné celý privátní klíč.',
      );
    }
    return zakladni;
  }

  const cas = String(Date.now());
  const zprava = `${cas}${metoda.toUpperCase()}${cesta}${dotaz}${telo}`;
  try {
    // Ed25519 se v Node podepisuje bez hashovacího algoritmu (prvni argument
    // null) - createSign by tu neprosel, proto `sign` primo.
    const podpis = podepisData(null, Buffer.from(zprava), podpisovy).toString('base64');
    /**
     * DVĚ JMÉNA TÉHOŽ. Dokumentace mluví o hlavičkách `Revolut-Api-Timestamp`
     * a `Revolut-Api-Signature`, obrazovka v Revolut Business ale u klíče
     * píše `Api-Signature`. Posílá se obojí se stejnou hodnotou - hlavička
     * navíc nikomu nevadí a ušetří to kolo hádání, které z nich platí.
     */
    return {
      ...zakladni,
      'Revolut-Api-Timestamp': cas,
      'Revolut-Api-Signature': podpis,
      'Api-Timestamp': cas,
      'Api-Signature': podpis,
    };
  } catch (err) {
    /**
     * NEPODEPSANÉ VOLÁNÍ NEPOSÍLÁME (30. 12. 2026). Dřív se při chybě poslalo
     * volání bez podpisu a Revolut vrátil „A valid signature is required" -
     * což vypadalo jako problém u nich, přestože chyba byla v klíči (useknutý
     * PEM, vložená veřejná půlka místo privátní). Radši spadnout nahlas.
     */
    const duvod = err instanceof Error ? err.message : 'neznámá chyba';
    throw new Error(`Podpisovým klíčem (REVOLUT_PODPISOVY_KLIC) se nepovedlo podepsat volání: ${duvod}`);
  }
}

/** Jedno volání API. Vrací syrový JSON, překlad dělá lib/revolut.ts. */
async function zavolej(cesta: string, parametry?: Record<string, string>): Promise<unknown> {
  if (!revolutNastaven()) throw new Error('Revolut není nastavený - chybí REVOLUT_API_KEY.');

  const dotaz = parametry ? new URLSearchParams(parametry).toString() : '';
  const url = `${zaklad()}${cesta}${dotaz ? `?${dotaz}` : ''}`;

  const odpoved = await fetch(url, {
    method: 'GET',
    headers: hlavicky('GET', cesta, dotaz, ''),
    cache: 'no-store',
  });

  if (!odpoved.ok) {
    const telo = await odpoved.text().catch(() => '');
    // Klíč se do hlášky nikdy nedostane - v těle chyby od Revolutu není.
    throw new Error(`Revolut odpověděl ${odpoved.status}: ${telo.slice(0, 300)}`);
  }
  return odpoved.json();
}

/** Účty, které pod klíčem vidíme. */
export async function nactiUcty(): Promise<UcetRevolutu[]> {
  return uctyZOdpovedi(await zavolej('/api/1.0/accounts'));
}

function denISO(datum: Date): string {
  return datum.toISOString().slice(0, 10);
}

/** Pohyby jednoho účtu od daného dne. */
export async function nactiPohyby(
  accountId: string,
  od: Date,
): Promise<{ pohyby: PohybZRevolutu[]; preskocene: string[] }> {
  const odpoved = await zavolej('/api/1.0/transactions', {
    account: accountId,
    from: denISO(od),
    count: '1000',
  });
  return pohybyZOdpovedi(odpoved, accountId);
}

/**
 * KOMU ÚČET PATŘÍ. Revolut o naší firmě nic neví, takže se hledá podle měny:
 * když je mezi našimi fakturačními firmami jediná, která v té měně vystavuje,
 * je to ona.
 */
async function firmaProMenu(mena: string | null): Promise<string | null> {
  if (!mena) return null;
  const firmy = await prisma.issuerCompany.findMany({
    where: { defaultCurrency: mena as Currency },
    select: { id: true },
  });
  return firmy.length === 1 ? firmy[0].id : null;
}

/**
 * FIRMA PRO VŠECHNY ÚČTY POD JEDNÍM KLÍČEM (30. 12. 2026).
 *
 * Podle měny se trefí jen libra - eurový a dolarový účet londýnské Ltd zůstaly
 * „bez naší firmy" a jejich platby by se pak hledaly mezi fakturami všech
 * našich firem. Přitom jeden klíč patří jednomu účtu v Revolutu, tedy jedné
 * naší firmě: když tedy podle měny vyjde právě jedna, dostanou ji i zbylé účty.
 *
 * Kdyby se někdy trefily dvě různé firmy, nehádá se a nechá se to prázdné -
 * párování proti všem fakturám je horší jen tím, že hledá v širším poli.
 */
async function firmyProUcty(ucty: UcetRevolutu[]): Promise<Map<string, string | null>> {
  const podleMeny = new Map<string, string | null>();
  for (const ucet of ucty) {
    podleMeny.set(ucet.id, await firmaProMenu(ucet.mena));
  }

  const nalezene = Array.from(new Set(Array.from(podleMeny.values()).filter(Boolean))) as string[];
  if (nalezene.length !== 1) return podleMeny;

  const jedina = nalezene[0];
  for (const ucet of ucty) {
    if (!podleMeny.get(ucet.id)) podleMeny.set(ucet.id, jedina);
  }
  return podleMeny;
}

/** Složka, do které pohyby účtu patří. Zakládá se při prvním stažení. */
async function napojeniProUcetRevolutu(
  ucet: UcetRevolutu,
  firmaId: string | null,
): Promise<{
  id: string;
  issuerCompanyId: string | null;
  lastSyncAt: Date | null;
}> {
  const klic = `revolut:${ucet.id}`;
  const uz = await prisma.bankConnection.findUnique({
    where: { requisitionId: klic },
    select: { id: true, issuerCompanyId: true, lastSyncAt: true },
  });
  if (uz) {
    /**
     * Firma se doplní i zpětně (30. 12. 2026) - účty založené dřív, než se na
     * ně vztáhlo pravidlo „jeden klíč, jedna naše firma", by jinak zůstaly
     * prázdné napořád.
     */
    if (!uz.issuerCompanyId && firmaId) {
      await prisma.bankConnection.update({ where: { id: uz.id }, data: { issuerCompanyId: firmaId } });
      return { ...uz, issuerCompanyId: firmaId };
    }
    return uz;
  }

  const nazev = [ucet.nazev, ucet.mena].filter(Boolean).join(' ');
  return prisma.bankConnection.create({
    data: {
      institutionId: ZDROJ.institutionId,
      institutionName: ZDROJ.institutionName,
      requisitionId: klic,
      accountId: ucet.id,
      label: nazev ? `Revolut ${nazev}` : 'Revolut',
      stav: 'AKTIVNI',
      issuerCompanyId: firmaId,
    },
    select: { id: true, issuerCompanyId: true, lastSyncAt: true },
  });
}

/**
 * Pohyb do podoby, ve které ho portál ukládá. Variabilní symbol u britské
 * platby nikdo nevyplňuje - plátce píše číslo faktury do reference, takže se
 * zkusí vyčíst odtamtud. Nepovede-li se, zbyde párování podle částky.
 */
function naZaznam(pohyb: PohybZRevolutu): PohybKUlozeni {
  return {
    externalId: `revolut:${pohyb.externalId}`,
    bookedAt: pohyb.bookedAt,
    amountMinor: pohyb.amountMinor,
    currency: pohyb.mena as Currency,
    variableSymbol: vyctiVariabilniSymbol(pohyb.reference),
    counterpartyName: pohyb.counterpartyName,
    counterpartyAccount: null,
    reference: pohyb.reference,
  };
}

export type VysledekRevolutu = VysledekSynchronizace & { ucty: number; preskocene: string[] };

/**
 * Stáhnout pohyby ze všech účtů a zkusit je spárovat. Chyba jednoho účtu
 * nezastaví ostatní - stejně jako u ostatních napojení.
 */
export async function sesynchronizujRevolut(): Promise<VysledekRevolutu> {
  const celkem: VysledekRevolutu = {
    stazeno: 0,
    nove: 0,
    sparovano: 0,
    navrhy: 0,
    chyby: [],
    ucty: 0,
    preskocene: [],
  };
  if (!revolutNastaven()) {
    celkem.chyby.push('Revolut není nastavený - chybí klíč.');
    return celkem;
  }

  let ucty: UcetRevolutu[] = [];
  try {
    ucty = await nactiUcty();
  } catch (err) {
    celkem.chyby.push(err instanceof Error ? err.message : 'Účty z Revolutu se nenačetly.');
    return celkem;
  }
  celkem.ucty = ucty.length;

  const firmy = await firmyProUcty(ucty);

  for (const ucet of ucty) {
    try {
      const napojeni = await napojeniProUcetRevolutu(ucet, firmy.get(ucet.id) ?? null);
      const od = new Date(
        (napojeni.lastSyncAt ? napojeni.lastSyncAt.getTime() : Date.now() - DNU_POPRVE * 86400000) -
          DNU_PRESAH * 86400000,
      );

      const { pohyby, preskocene } = await nactiPohyby(ucet.id, od);
      celkem.preskocene.push(...preskocene);
      celkem.stazeno += pohyby.length;

      if (pohyby.length > 0) {
        const ulozeno = await ulozAZparuj(napojeni.id, napojeni.issuerCompanyId, pohyby.map(naZaznam));
        celkem.nove += ulozeno.nove;
        celkem.sparovano += ulozeno.sparovano;
        celkem.navrhy += ulozeno.navrhy;
        celkem.chyby.push(...ulozeno.chyby);
      }

      await prisma.bankConnection.update({
        where: { id: napojeni.id },
        data: { lastSyncAt: new Date(), lastSyncError: null },
      });
    } catch (err) {
      const zprava = err instanceof Error ? err.message : 'Neznámá chyba.';
      celkem.chyby.push(`${ucet.nazev ?? ucet.id}: ${zprava}`);
      await prisma.bankConnection
        .update({ where: { requisitionId: `revolut:${ucet.id}` }, data: { lastSyncError: zprava } })
        .catch(() => null);
    }
  }

  return celkem;
}

/**
 * ZKOUŠKA NAPOJENÍ (pro obrazovku Banka). Nic neukládá - jen řekne, jestli
 * klíč funguje, jaké účty pod ním vidíme a co portál z posledních pohybů
 * přečetl. Díky tomu se dá ověřit čtení dřív, než přijde opravdová platba,
 * a při změně názvů polí u Revolutu je hned vidět, co se nepřečetlo.
 */
export async function zkouskaRevolutu(): Promise<{
  ok: boolean;
  chyba: string | null;
  /**
   * OTISK KLÍČE (30. 12. 2026). Revolut na první pokus odpověděl „Invalid API
   * key" a nešlo poznat proč: jiný klíč pro zkušební prostředí, useknutý
   * zápis, nebo klíč, který chce podepisovat. Ukazuje se proto jen ZAČÁTEK
   * (z něj je vidět prostředí) a DÉLKA - zbytek klíče se nikam nevypisuje.
   */
  klic: {
    zacatek: string;
    delka: number;
    podepisuje: boolean;
    podpisChyba: string | null;
    podpisRadku: number;
    podpisZnaku: number;
    podpisMaHlavicku: boolean;
  } | null;
  ucty: { nazev: string; mena: string | null; firma: string | null }[];
  ukazka: {
    kdy: string;
    castka: number;
    mena: string;
    protistrana: string | null;
    reference: string | null;
    variabilniSymbol: string | null;
  }[];
  preskocene: string[];
}> {
  if (!revolutNastaven()) {
    return {
      ok: false,
      chyba: 'Chybí klíč k Revolutu (REVOLUT_API_KEY).',
      klic: null,
      ucty: [],
      ukazka: [],
      preskocene: [],
    };
  }

  const klicCely = (process.env.REVOLUT_API_KEY ?? '').trim();
  const zapisKlice = (process.env.REVOLUT_PODPISOVY_KLIC ?? '').trim();
  /**
   * Podpis se ve zkoušce opravdu vyrobí, ne jen zjistí, že je klíč vyplněný -
   * právě tím se pozná useknutý zápis nebo omylem vložená veřejná půlka.
   */
  let podpisChyba: string | null = null;
  if (zapisKlice) {
    try {
      const klicObjekt = klicProPodpis(zapisKlice);
      if (!klicObjekt) {
        podpisChyba = 'klíč se nepodařilo přečíst ani jako PEM, ani jako holé base64';
      } else {
        podepisData(null, Buffer.from('zkouska'), klicObjekt);
      }
    } catch (err) {
      podpisChyba = err instanceof Error ? err.message : 'podpis se nepovedl';
    }
  }
  const klic = {
    zacatek: klicCely.slice(0, 12),
    delka: klicCely.length,
    podepisuje: Boolean(zapisKlice),
    podpisChyba,
    podpisRadku: zapisKlice ? zapisKlice.split('\n').length : 0,
    podpisZnaku: zapisKlice.length,
    podpisMaHlavicku: /BEGIN/i.test(zapisKlice),
  };

  try {
    const ucty = await nactiUcty();
    const naseFirmy = await prisma.issuerCompany.findMany({ select: { id: true, name: true } });
    const jmenoFirmy = (id: string | null) => naseFirmy.find((f) => f.id === id)?.name ?? null;

    const ukazka: Awaited<ReturnType<typeof zkouskaRevolutu>>['ukazka'] = [];
    const preskocene: string[] = [];
    const prvni = ucty[0];
    if (prvni) {
      const od = new Date(Date.now() - 30 * 86400000);
      const { pohyby, preskocene: p } = await nactiPohyby(prvni.id, od);
      preskocene.push(...p);
      for (const pohyb of pohyby.slice(0, 5)) {
        ukazka.push({
          kdy: pohyb.bookedAt.toISOString(),
          castka: pohyb.amountMinor,
          mena: pohyb.mena,
          protistrana: pohyb.counterpartyName,
          reference: pohyb.reference,
          variabilniSymbol: vyctiVariabilniSymbol(pohyb.reference),
        });
      }
    }

    const firmyUctu = await firmyProUcty(ucty);
    const seznamUctu = ucty.map((u) => ({
      nazev: u.nazev ?? u.id,
      mena: u.mena,
      firma: jmenoFirmy(firmyUctu.get(u.id) ?? null),
    }));

    return { ok: true, chyba: null, klic, ucty: seznamUctu, ukazka, preskocene };
  } catch (err) {
    return {
      ok: false,
      chyba: err instanceof Error ? err.message : 'Spojení s Revolutem se nepovedlo.',
      klic,
      ucty: [],
      ukazka: [],
      preskocene: [],
    };
  }
}
