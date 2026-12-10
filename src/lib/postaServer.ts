import type { Currency, PaymentMethod } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getRateForCurrency } from '@/lib/cnb';
import { CURRENCIES, parseMoneyToMinor } from '@/lib/doklady';
import { klicZAdresyUloziste, podepsanyOdkazNaPrilohu, uploadExpenseBuffer } from '@/lib/storage';
import { prectiDoklad } from '@/lib/uctenkaServer';
import type { PrectenaUctenka } from '@/lib/uctenka';
import {
  CTENI_NA_JEDNO_KOLO,
  MAX_PRILOHA_BYTES,
  MIN_PRILOHA_BYTES,
  POVOLENE_TYPY_PRILOH,
  ZPRAV_NA_JEDNO_KOLO,
  type StavPosty,
  type VysledekKontroly,
} from '@/lib/posta';

/**
 * Doklady z e-mailové schránky (zadání 12. 9. 2026).
 *
 * JAK TO CHODÍ
 * Na uctarna@mediaspace.cz chodí faktury herců, za nájem i od dodavatelů.
 * Portál se do schránky přihlásí přes IMAP, vytáhne přílohy, které vypadají
 * jako doklad, a z každé udělá výdaj ve stavu NEZAŘAZENÝ. Účetní ho pak
 * v záložce Nezařazené překontroluje, doplní kategorii a zařadí.
 *
 * ZE SCHRÁNKY SE NIC NEMAŽE ANI NEOZNAČUJE. Portál si jen pamatuje nejvyšší
 * přečtené UID (PostaStav) — schránka zůstává přesně taková, jakou ji účetní
 * zná, a když se něco pokazí, nic není ztracené.
 *
 * ČTENÍ ÚDAJŮ JE AŽ DRUHÝ KROK. Nejdřív se doklady rychle založí, teprve pak
 * se po dávkách posílají modelu ke čtení. Kdyby se čtení dělalo rovnou při
 * stahování, jedna nepřečtená faktura by zdržela celou schránku — a hlavně
 * by se do minuty nestihlo víc než pár zpráv.
 *
 * NASTAVENÍ (proměnné prostředí na Vercelu)
 * IMAP_HOST      — server schránky, např. imap.forpsi.com
 * IMAP_PORT      — obvykle 993 (výchozí)
 * IMAP_USER      — přihlašovací jméno, obvykle celá adresa
 * IMAP_PASSWORD  — heslo ke schránce
 * IMAP_FOLDER    — složka, výchozí INBOX (hodí se mít zvlášť, třeba "Doklady")
 * IMAP_DNU_ZPETNE — kolik dnů historie se vezme při úplně prvním kole
 *                   (výchozí 14). 0 znamená „ber to až od teď" - schránka se
 *                   jen označí za přečtenou a portál si všímá až nových zpráv.
 *                   Když naopak mají doputovat i starší doklady, dá se číslo
 *                   jednorázově zvednout.
 * Bez nich se kontrola pošty tiše vypne a portál se chová jako dřív.
 */

function prvniKoloDnu(): number {
  const zadano = Number(process.env.IMAP_DNU_ZPETNE);
  return Number.isFinite(zadano) && zadano >= 0 ? Math.min(zadano, 3650) : 14;
}

/**
 * Z knihoven si bereme jen to, co opravdu voláme.
 *
 * Vlastní popis typů (ne ten z balíčku) proto, že obě knihovny se načítají až
 * za běhu a jejich typy se mezi verzemi mění - portál by pak přestal jít
 * sestavit kvůli něčemu, co s doklady vůbec nesouvisí.
 */
type ImapZprava = { uid: number; source?: Buffer };
type ImapKlient = {
  connect(): Promise<void>;
  getMailboxLock(slozka: string): Promise<{ release(): void }>;
  search(dotaz: unknown, volby?: unknown): Promise<number[] | false>;
  fetch(rozsah: unknown, dotaz: unknown, volby?: unknown): AsyncIterable<ImapZprava>;
  logout(): Promise<void>;
};
type RozebranaZprava = {
  from?: { text?: string };
  subject?: string;
  date?: Date;
  messageId?: string;
  attachments?: {
    filename?: string;
    contentType?: string;
    content?: Buffer;
    related?: boolean;
  }[];
};

export function jePostaNastavena(): boolean {
  return Boolean(process.env.IMAP_HOST && process.env.IMAP_USER && process.env.IMAP_PASSWORD);
}

/** Stav pro hlavičku Výdajů: kdy se naposled koukalo a kolik toho čeká. */
export async function nactiStavPosty(): Promise<StavPosty> {
  const [stav, nezarazeno, bezNavrhu] = await Promise.all([
    prisma.postaStav.findUnique({ where: { id: 'posta' } }),
    prisma.expense.count({ where: { stav: 'NEZARAZENY' } }),
    prisma.expense.count({ where: { stav: 'NEZARAZENY', navrhJson: null } }),
  ]);
  return {
    nastaveno: jePostaNastavena(),
    posledniKontrolaAt: stav?.posledniKontrolaAt?.toISOString() ?? null,
    posledniChyba: stav?.posledniChyba ?? null,
    nezarazeno,
    bezNavrhu,
  };
}

type NalezenaPriloha = {
  klic: string;
  nazev: string;
  typ: string;
  data: Buffer;
  od: string | null;
  predmet: string | null;
  kdy: Date;
};

/**
 * Srozumitelná hláška z chyby IMAPu.
 *
 * Knihovna hlásí skoro všechno jako „Command failed" a to, co se opravdu
 * stalo, schovává do responseText (třeba „[AUTHENTICATIONFAILED] …"). Bez toho
 * se v hlavičce Výdajů objevila věta, se kterou nešlo nic dělat (12. 9. 2026).
 */
function popisChyby(err: unknown): string {
  const e = err as { message?: string; responseText?: string; serverResponseCode?: string; code?: string };
  const text = [e?.responseText, e?.serverResponseCode, e?.code].filter(Boolean).join(' ');

  if (/AUTHENTICATIONFAILED|Invalid credentials|LOGIN failed/i.test(text)) {
    return 'Schránka odmítla přihlášení — zkontrolujte IMAP_USER a IMAP_PASSWORD.';
  }
  if (/NONEXISTENT|Mailbox doesn't exist|no such mailbox/i.test(text)) {
    return `Složka ${process.env.IMAP_FOLDER || 'INBOX'} ve schránce není — zkontrolujte IMAP_FOLDER.`;
  }

  const zaklad = e?.message || 'Do schránky se nepodařilo přihlásit.';
  return (text ? `${zaklad} — ${text}` : zaklad).slice(0, 300);
}

/** Jméno odesílatele bez adresy: z „Jan Novák <jan@…>" udělá „Jan Novák". */
function jmenoOdesilatele(od: string | null): string | null {
  if (!od) return null;
  const bezAdresy = od.replace(/<[^>]*>/g, '').replace(/"/g, '').trim();
  return (bezAdresy || od).slice(0, 200);
}

/**
 * Přílohy, které mají šanci být dokladem.
 *
 * Vyhazuje se podpisové logo (malý obrázek vložený do těla) a všechno, co
 * není PDF ani fotka — docx ani zip účetní stejně do dokladů nedá.
 */
function vyberPrilohy(zprava: RozebranaZprava): { nazev: string; typ: string; data: Buffer }[] {
  const vysledek: { nazev: string; typ: string; data: Buffer }[] = [];
  for (const priloha of zprava.attachments ?? []) {
    const data = priloha.content;
    if (!data || !Buffer.isBuffer(data)) continue;
    const typ = (priloha.contentType || '').toLowerCase().split(';')[0].trim();
    if (!POVOLENE_TYPY_PRILOH.includes(typ)) continue;
    if (priloha.related) continue; // obrázek vložený do těla = podpis
    if (typ !== 'application/pdf' && data.byteLength < MIN_PRILOHA_BYTES) continue;
    if (data.byteLength > MAX_PRILOHA_BYTES) continue;
    vysledek.push({ nazev: priloha.filename || 'doklad', typ, data });
    if (vysledek.length >= 5) break;
  }
  return vysledek;
}

/** Přihlásí se do schránky a vrátí přílohy z dosud nepřečtených zpráv. */
async function stahniPrilohy(
  posledniUid: number,
): Promise<{ prilohy: NalezenaPriloha[]; nejvyssiUid: number; zbyva: boolean }> {
  const { ImapFlow } = (await import('imapflow')) as unknown as {
    ImapFlow: new (volby: Record<string, unknown>) => ImapKlient;
  };
  const { simpleParser } = (await import('mailparser')) as unknown as {
    simpleParser: (zdroj: Buffer) => Promise<RozebranaZprava>;
  };

  const klient = new ImapFlow({
    host: String(process.env.IMAP_HOST),
    port: Number(process.env.IMAP_PORT || 993),
    secure: process.env.IMAP_PORT === '143' ? false : true,
    auth: { user: String(process.env.IMAP_USER), pass: String(process.env.IMAP_PASSWORD) },
    // Bez tohohle sype knihovna do logu celou komunikaci včetně hlaviček zpráv.
    logger: false,
  });

  const prilohy: NalezenaPriloha[] = [];
  let nejvyssiUid = posledniUid;
  let zbyva = false;

  await klient.connect();
  try {
    const zamek = await klient.getMailboxLock(process.env.IMAP_FOLDER || 'INBOX');
    try {
      // Poprvé se nebere celá historie schránky - jen posledních pár dnů.
      // Jinak by se při zapnutí funkce do Výdajů vysypaly roky dokladů.
      //
      // IMAP_DNU_ZPETNE=0 znamená „až od teď" (zadání 12. 9. 2026: „nenatahoval
      // bych teď doklady ze schránky, bude jich moc - spíš bych to nastavil od
      // teď"). Schránka se jen označí za přečtenou po poslední zprávu, která v
      // ní teď leží, a portál si dál všímá jen toho, co přijde nově. Přes datum
      // by to nešlo - IMAP umí hledat jen po celých dnech, takže „od teď" by
      // stejně natáhlo celý dnešek.
      if (!posledniUid && prvniKoloDnu() === 0) {
        const vse = await klient.search({ all: true }, { uid: true });
        const nejvyssi = Array.isArray(vse) && vse.length > 0 ? Math.max(...vse) : 0;
        return { prilohy: [], nejvyssiUid: nejvyssi, zbyva: false };
      }

      const nalezene = posledniUid
        ? await klient.search({ uid: `${posledniUid + 1}:*` }, { uid: true })
        : await klient.search(
            { since: new Date(Date.now() - prvniKoloDnu() * 24 * 60 * 60 * 1000) },
            { uid: true },
          );

      const uidy = (Array.isArray(nalezene) ? nalezene : [])
        .filter((uid) => uid > posledniUid)
        .sort((a, b) => a - b);
      const vybrane = uidy.slice(0, ZPRAV_NA_JEDNO_KOLO);
      zbyva = uidy.length > vybrane.length;

      if (vybrane.length > 0) {
        for await (const zprava of klient.fetch(
          vybrane.join(','),
          { uid: true, source: true },
          { uid: true },
        )) {
          const zdroj = zprava.source;
          if (!zdroj) continue;
          const rozebrana = await simpleParser(zdroj);
          const od = rozebrana.from?.text ?? null;
          const predmet = rozebrana.subject ?? null;
          const kdy = rozebrana.date ?? new Date();
          const zaklad = rozebrana.messageId || `uid-${zprava.uid}`;

          vyberPrilohy(rozebrana).forEach((priloha, poradi) => {
            prilohy.push({
              klic: `${zaklad}#${poradi}`.slice(0, 300),
              nazev: priloha.nazev,
              typ: priloha.typ,
              data: priloha.data,
              od,
              predmet,
              kdy,
            });
          });

          nejvyssiUid = Math.max(nejvyssiUid, zprava.uid);
        }
      }
    } finally {
      zamek.release();
    }
  } finally {
    await klient.logout().catch(() => undefined);
  }

  return { prilohy, nejvyssiUid, zbyva };
}

/** Z každé přílohy udělá nezařazený výdaj. Co už v portálu je, přeskočí. */
async function zalozDoklady(prilohy: NalezenaPriloha[]): Promise<number> {
  let zalozeno = 0;

  for (const priloha of prilohy) {
    const uz = await prisma.expense.findFirst({ where: { mailKlic: priloha.klic }, select: { id: true } });
    if (uz) continue;

    const ulozena = await uploadExpenseBuffer(priloha.data, priloha.nazev, priloha.typ);
    const prilohaOk = ulozena && 'url' in ulozena ? ulozena : null;

    try {
      await prisma.expense.create({
        data: {
          stav: 'NEZARAZENY',
          zdroj: 'MAIL',
          mailKlic: priloha.klic,
          mailOd: priloha.od?.slice(0, 300) ?? null,
          mailPredmet: priloha.predmet?.slice(0, 300) ?? null,
          mailPrijatoAt: priloha.kdy,
          // Než se doklad přečte, ať je v seznamu poznat aspoň podle čeho přišel.
          description: (priloha.predmet || priloha.nazev).slice(0, 300),
          supplierName: jmenoOdesilatele(priloha.od),
          issueDate: priloha.kdy,
          paid: false,
          attachmentUrl: prilohaOk?.url ?? null,
          attachmentName: prilohaOk?.name ?? null,
          note: prilohaOk
            ? null
            : 'Přílohu se nepodařilo uložit (nejspíš je moc velká). Doklad najdete v e-mailu.',
        },
      });
      zalozeno += 1;
    } catch (err) {
      // Dvakrát tentýž klíč = zprávu jsme už zpracovali; cokoliv jiného patří do logu.
      const zprava = err instanceof Error ? err.message : '';
      if (!zprava.includes('Unique constraint')) {
        console.error('Doklad z pošty se nepodařilo založit:', zprava);
      }
    }
  }

  return zalozeno;
}

/**
 * Vytáhne uloženou přílohu zpátky - z databáze (data URL) i z úložiště.
 *
 * ÚLOŽIŠTĚ SE MUSÍ ODEMKNOUT (oprava 20. 11. 2026: „potřebuju ještě, ať si to
 * načte z faktury ty údaje. Všechno to tam je."). Adresa v `attachmentUrl` je
 * ROZHRANÍ R2, ne veřejný odkaz - holý fetch na ni vrací chybu, takže čtení
 * vždycky skončilo hláškou „Přílohu se nepodařilo načíst" a faktura zůstala
 * prázdná. Stejně jako obrazovka s náhledem si tu teď portál vyrobí krátkodobý
 * podepsaný odkaz; holá adresa zůstává jako záloha pro veřejná úložiště.
 */
async function nactiPrilohu(url: string): Promise<{ data: Buffer; typ: string } | null> {
  try {
    if (url.startsWith('data:')) {
      const carka = url.indexOf(',');
      if (carka < 0) return null;
      const typ = url.slice(5, carka).split(';')[0] || 'application/pdf';
      return { data: Buffer.from(url.slice(carka + 1), 'base64'), typ };
    }

    const klic = klicZAdresyUloziste(url);
    const podepsany = klic ? await podepsanyOdkazNaPrilohu(klic, 'doklad', false) : null;

    for (const adresa of [podepsany, url].filter(Boolean) as string[]) {
      const odpoved = await fetch(adresa).catch(() => null);
      if (!odpoved?.ok) continue;
      const typ = (odpoved.headers.get('content-type') || 'application/pdf').split(';')[0];
      return { data: Buffer.from(await odpoved.arrayBuffer()), typ };
    }
    return null;
  } catch {
    return null;
  }
}

/** Částka bez DPH: buď je na dokladu přímo, nebo se dopočítá z celkové. */
function zakladDane(uctenka: PrectenaUctenka, sazba: number): number | null {
  const bezDph = uctenka.castkaBezDph ? parseMoneyToMinor(uctenka.castkaBezDph) : 0;
  if (bezDph > 0) return bezDph;
  const sDph = uctenka.castkaSDph ? parseMoneyToMinor(uctenka.castkaSDph) : 0;
  if (sDph > 0) return Math.round(sDph / (1 + sazba / 100));
  return null;
}

/**
 * Přečte přílohu JEDNOHO dokladu a doplní, co z ní model vyčetl.
 *
 * Vyčleněné z dávky schválně (20. 11. 2026: „potřebuju ještě, ať si to načte
 * z faktury ty údaje"). Stejný kus práce se teď dá spustit i ručně
 * tlačítkem u dokladu, když čtení poprvé neprošlo nebo když přílohu někdo
 * vyměnil - účetní nemusí čekat na další kolo schránky.
 *
 * Přepisují se jen údaje, které model na dokladu opravdu našel; co u dokladu
 * zůstalo z mailu nebo co už účetní opravila, se nepřemazává prázdnem.
 */
/**
 * Co po přečtení u dokladu stojí. Formulář si tím přepíše pole na obrazovce -
 * bez toho se vyčtené údaje uložily jen do databáze a obrazovka dál ukazovala
 * prázdno (oprava 10. 12. 2026, viz route .../precti).
 */
export type VyctenePole = {
  number: string | null;
  supplierName: string | null;
  description: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  vatRate: number;
  amountExVatMinor: number;
  paymentMethod: string | null;
};

export async function prectiPrilohuDokladu(
  expenseId: string,
): Promise<{ ok: boolean; chyba?: string; vyctene?: VyctenePole }> {
  const doklad = await prisma.expense.findUnique({ where: { id: expenseId } }).catch(() => null);
  if (!doklad) return { ok: false, chyba: 'Doklad nenalezen.' };
  if (!doklad.attachmentUrl) return { ok: false, chyba: 'Doklad nemá přílohu.' };

  const soubor = await nactiPrilohu(doklad.attachmentUrl);
  if (!soubor) {
    const chyba = 'Přílohu se nepodařilo načíst.';
    await prisma.expense.update({
      where: { id: doklad.id },
      data: { navrhJson: JSON.stringify({ chyba }) },
    });
    return { ok: false, chyba };
  }

  const kontext = [
    doklad.mailOd ? `Od: ${doklad.mailOd}` : null,
    doklad.mailPredmet ? `Předmět: ${doklad.mailPredmet}` : null,
    doklad.attachmentName ? `Soubor: ${doklad.attachmentName}` : null,
  ]
    .filter(Boolean)
    .join('\n');
  const vysledek = await prectiDoklad(soubor.data, soubor.typ, kontext || null);

  if (vysledek.stav !== 'ok') {
    const chyba =
      vysledek.stav === 'vypnuto' ? 'Čtení dokladů není nastavené.' : vysledek.zprava;
    await prisma.expense.update({
      where: { id: doklad.id },
      data: { navrhJson: JSON.stringify({ chyba }) },
    });
    return { ok: false, chyba };
  }

  const u = vysledek.uctenka;
  const sazba = u.sazbaDph ?? doklad.vatRate;
  const zaklad = zakladDane(u, sazba);
  const mena = (u.mena && (CURRENCIES as readonly string[]).includes(u.mena) ? u.mena : doklad.currency) as Currency;
  const datum = u.datum ? new Date(`${u.datum}T00:00:00.000Z`) : doklad.issueDate;
  /**
   * SPLATNOST SE TAKY ZAPISUJE (20. 11. 2026: „Číslo faktury, splatnost…").
   * Model ji umí přečíst už dlouho a formulář Nový výdaj ji z ní plní, do
   * dokladů ze schránky se ale nikdy nedostala - proto u faktur z mailu
   * zůstávalo pole Splatnost prázdné, i když na faktuře datum bylo.
   */
  const splatnost = u.splatnost ? new Date(`${u.splatnost}T00:00:00.000Z`) : null;
  /**
   * KURZ JEN KDYŽ MÁ DATUM (oprava 20. 11. 2026: „a tady pořád nenačetl údaje
   * z faktury").
   *
   * U korunové faktury vrací kurzovník kurz 1 bez data. Z prázdného data
   * vznikne Invalid Date, Prisma zápis odmítne a CELÉ čtení spadlo - model
   * přitom fakturu přečetl správně, jen se to nemělo kam uložit. Když datum
   * nedává smysl, kurz se prostě nezapíše.
   */
  const kurz = await getRateForCurrency(mena, datum).catch(() => null);
  const kurzDatum = kurz?.date ? new Date(`${kurz.date}T00:00:00.000Z`) : null;
  const kurzPlatny = Boolean(kurz && kurzDatum && !Number.isNaN(kurzDatum.getTime()));

  const po = await prisma.expense.update({
    where: { id: doklad.id },
    data: {
      navrhJson: JSON.stringify(u),
      number: u.cislo ?? doklad.number,
      supplierName: u.dodavatel ?? doklad.supplierName,
      /**
       * U FAKTURY OD ZVUKAŘE SE NÁZEV NEPŘEPISUJE (20. 11. 2026: „název
       * dokladu by měl být podle jména zvukaře"). Model by tam dal předmět
       * fakturace („Postprodukce audioknih"), jenže v seznamu dokladů je
       * potřeba vidět, čí faktura to je.
       */
      description:
        doklad.zdroj === 'VYKAZ' && doklad.nahralJmeno
          ? doklad.nahralJmeno
          : (u.popis ?? doklad.description),
      issueDate: datum,
      currency: mena,
      vatRate: sazba,
      ...(splatnost ? { dueDate: splatnost } : {}),
      ...(zaklad !== null ? { amountExVatMinor: zaklad } : {}),
      ...(u.zpusobUhrady ? { paymentMethod: u.zpusobUhrady as PaymentMethod } : {}),
      ...(kurzPlatny && kurz && kurzDatum
        ? { exchangeRate: kurz.rate, exchangeRateDate: kurzDatum }
        : {}),
    },
  });

  return {
    ok: true,
    vyctene: {
      number: po.number,
      supplierName: po.supplierName,
      description: po.description,
      issueDate: po.issueDate.toISOString().slice(0, 10),
      dueDate: po.dueDate ? po.dueDate.toISOString().slice(0, 10) : null,
      currency: po.currency,
      vatRate: po.vatRate,
      amountExVatMinor: po.amountExVatMinor,
      paymentMethod: po.paymentMethod,
    },
  };
}

/**
 * Pošle pár nepřečtených dokladů modelu a doplní, co z nich přečetl.
 *
 * Přepisují se jen pole, která u dokladu nic neříkají - popis z předmětu
 * zprávy a jméno odesílatele. Co už účetní stihla opravit, zůstává.
 */
async function doplnNavrhy(limit: number): Promise<number> {
  const cekaji = await prisma.expense.findMany({
    where: { stav: 'NEZARAZENY', navrhJson: null, attachmentUrl: { not: null } },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true },
  });

  let precteno = 0;
  for (const doklad of cekaji) {
    const vysledek = await prectiPrilohuDokladu(doklad.id);
    if (vysledek.ok) precteno += 1;
  }
  return precteno;
}

/**
 * Jedno kolo: podívat se do schránky a přečíst pár dokladů.
 *
 * Nikdy nevyhazuje — účetní má vidět, co se nepovedlo, ne bílou stránku.
 * Chyba se uloží i do PostaStav, aby bylo poznat, že schránka nechodí,
 * i když se zrovna nikdo nedívá.
 */
export async function zkontrolujPostu(): Promise<VysledekKontroly> {
  if (!jePostaNastavena()) {
    return { zalozeno: 0, precteno: 0, zbyva: false, chyba: 'Schránka s doklady zatím není nastavená.' };
  }

  const stav = await prisma.postaStav.upsert({
    where: { id: 'posta' },
    create: { id: 'posta' },
    update: {},
  });

  let zalozeno = 0;
  let zbyva = false;
  let chyba: string | null = null;

  try {
    const { prilohy, nejvyssiUid, zbyva: jesteNeco } = await stahniPrilohy(stav.posledniUid);
    zalozeno = await zalozDoklady(prilohy);
    zbyva = jesteNeco;

    await prisma.postaStav.update({
      where: { id: 'posta' },
      data: {
        posledniUid: nejvyssiUid,
        posledniKontrolaAt: new Date(),
        posledniChyba: null,
        nactenoCelkem: { increment: zalozeno },
      },
    });
  } catch (err) {
    // Do hlášky nikdy nepatří heslo ani obsah zprávy - jen co se stalo.
    chyba = popisChyby(err);
    console.error('Kontrola pošty selhala:', chyba);
    await prisma.postaStav.update({
      where: { id: 'posta' },
      data: { posledniKontrolaAt: new Date(), posledniChyba: chyba },
    });
  }

  // Číst se dá i tehdy, když se do schránky zrovna nešlo přihlásit - doklady
  // z minula na přečtení čekají dál.
  const precteno = await doplnNavrhy(CTENI_NA_JEDNO_KOLO);

  return { zalozeno, precteno, zbyva, chyba };
}
