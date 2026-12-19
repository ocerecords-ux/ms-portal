import { prisma } from '@/lib/db';
import { oznacMail, rozeberMailOPohybu, type ZpravaOPohybu } from '@/lib/bankaMail';
import { napojeniProUcet, ulozAZparuj, type PohybKUlozeni } from '@/lib/bankaServer';
import { notifyMany } from '@/lib/notifications';
import { dosadZnacky } from '@/lib/oznameni';
import { jeZapnuto, zneni } from '@/lib/oznameniServer';
import type { Currency } from '@prisma/client';

/**
 * PÁROVÁNÍ PLATEB Z UPOZORNĚNÍ BANKY (29. 9. 2026).
 *
 * Banka pošle na banka@mediaspace.cz e-mail při každé změně zůstatku. Portál
 * se do schránky přihlásí každé dvě minuty, přečte, co je nového, a pohyby
 * pustí úplně toutéž cestou jako stažený výpis - `ulozAZparuj`. Faktura je
 * tedy označená jako uhrazená do pár minut od připsání peněz a nikdo nic
 * nestahuje ani nikam neklikne.
 *
 * ZE SCHRÁNKY SE NIC NEMAŽE ANI NEOZNAČUJE, stejně jako u dokladů: pamatuje se
 * jen nejvyšší přečtené UID. Když se něco pokazí, e-maily v ní pořád jsou.
 *
 * NASTAVENÍ (proměnné prostředí na Vercelu)
 * BANKA_IMAP_HOST     — server schránky
 * BANKA_IMAP_PORT     — obvykle 993 (výchozí)
 * BANKA_IMAP_USER     — přihlašovací jméno, obvykle celá adresa
 * BANKA_IMAP_PASSWORD — heslo ke schránce
 * BANKA_IMAP_FOLDER   — složka, výchozí INBOX
 * BANKA_IMAP_ODESILATEL — část adresy odesílatele, která se musí shodovat
 *                   (výchozí „airbank.cz"). Pojistka, aby portál nezpracoval
 *                   e-mail, který někdo do schránky pošle sám.
 * Bez nich se kontrola tiše vypne a portál se chová jako dřív.
 */

/** Řádek v PostaStav, kde si portál pamatuje, kam ve schránce došel. */
const STAV_ID = 'banka-posta';

/** Kolik zpráv se přečte na jedno kolo. Víc se do minuty stejně nestihne. */
const ZPRAV_NA_KOLO = 40;

/** Co se u schránky s bankou počítá za neznámý účet. */
const NEURCENY = 'neurceny';

const ZDROJ = { institutionId: 'MAIL_UPOZORNENI', institutionName: 'Upozornění z banky' };

export type StavBankovniPosty = {
  nastaveno: boolean;
  posledniKontrolaAt: string | null;
  posledniChyba: string | null;
  nactenoCelkem: number;
};

export type VysledekKolaPosty = {
  precteno: number;
  nove: number;
  sparovano: number;
  navrhy: number;
  /** Zprávy, ve kterých nebyla rozpoznatelná částka - viz `posledniChyba`. */
  nerozpoznano: number;
  /**
   * ZPRÁVY OD NĚKOHO JINÉHO NEŽ Z BANKY (29. 9. 2026: „přeposlal jsem teď na
   * ten mail notifikaci ze svého mailu, ať se to spáruje").
   *
   * Portál bere jen to, co opravdu přišlo z `airbank.cz` - je to pojistka,
   * aby mu nešlo platbu podstrčit. Jenže přeposlaná zpráva má odesílatele
   * toho, kdo ji přeposlal, takže tiše vypadla a úloha vrátila samé nuly:
   * k nerozeznání od „nic nepřišlo". Proto se počítá i tohle.
   */
  preskoceno: number;
  zbyva: boolean;
  /**
   * Proč se kolo nepovedlo. Chyba schránky se nevyhazuje ven (jedna
   * nedostupná schránka nemá shodit úlohu), ale MUSÍ být vidět: do 29. 9. 2026
   * vracela úloha při odmítnutém přihlášení `ok` a samé nuly, takže se tvářila,
   * že jen nic nepřišlo.
   */
  chyba: string | null;
};

export function jeBankovniPostaNastavena(): boolean {
  return Boolean(
    process.env.BANKA_IMAP_HOST && process.env.BANKA_IMAP_USER && process.env.BANKA_IMAP_PASSWORD,
  );
}

export async function nactiStavBankovniPosty(): Promise<StavBankovniPosty> {
  const stav = await prisma.postaStav.findUnique({ where: { id: STAV_ID } });
  return {
    nastaveno: jeBankovniPostaNastavena(),
    posledniKontrolaAt: stav?.posledniKontrolaAt?.toISOString() ?? null,
    posledniChyba: stav?.posledniChyba ?? null,
    nactenoCelkem: stav?.nactenoCelkem ?? 0,
  };
}

/**
 * Z knihoven si bereme jen to, co voláme - stejně jako u pošty s doklady.
 * Obě se načítají až za běhu a jejich typy se mezi verzemi mění; portál by pak
 * přestal jít sestavit kvůli něčemu, co s bankou vůbec nesouvisí.
 */
type ImapZprava = {
  uid: number;
  source?: Buffer;
  /** Hlavička bez těla - stačí na průzkum schránky. */
  envelope?: { from?: { address?: string; name?: string }[]; subject?: string; date?: Date };
};
type ImapKlient = {
  connect(): Promise<void>;
  getMailboxLock(slozka: string): Promise<{ release(): void }>;
  search(dotaz: unknown, volby?: unknown): Promise<number[] | false>;
  fetch(rozsah: unknown, dotaz: unknown, volby?: unknown): AsyncIterable<ImapZprava>;
  /** Seznam složek schránky - pro hledání, kam e-maily z banky padají. */
  list(): Promise<{ path: string; name?: string; specialUse?: string }[]>;
  status(slozka: string, volby: unknown): Promise<{ messages?: number }>;
  logout(): Promise<void>;
};
type RozebranaZprava = {
  from?: { text?: string };
  subject?: string;
  date?: Date;
  messageId?: string;
  text?: string;
  html?: string | false;
};

/** Srozumitelná hláška z chyby IMAPu. */
function popisChyby(err: unknown): string {
  const e = err as { message?: string; responseText?: string; serverResponseCode?: string; code?: string };
  const text = [e?.responseText, e?.serverResponseCode, e?.code].filter(Boolean).join(' ');
  if (/AUTHENTICATIONFAILED|Invalid credentials|LOGIN failed/i.test(text)) {
    return 'Schránka odmítla přihlášení — zkontrolujte BANKA_IMAP_USER a BANKA_IMAP_PASSWORD.';
  }
  if (/NONEXISTENT|Mailbox doesn't exist|no such mailbox/i.test(text)) {
    return `Složka ${process.env.BANKA_IMAP_FOLDER || 'INBOX'} ve schránce není.`;
  }
  const zaklad = e?.message || 'Do schránky se nepodařilo přihlásit.';
  return (text ? `${zaklad} — ${text}` : zaklad).slice(0, 300);
}

/**
 * HTML na text. Upozornění chodí často jen v HTML a `mailparser` sice umí
 * `textAsHtml`, ale opačný směr ne. Stačí vyhodit značky a zalomit na místech,
 * kde e-mail dělá řádky - parser stejně hledá štítky, ne odstavce.
 */
function zHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|tr|td|th|li|h[1-6]|table)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;?/gi, ' ')
    .replace(/&amp;?/gi, '&')
    .replace(/&lt;?/gi, '<')
    .replace(/&gt;?/gi, '>')
    .replace(/&#(\d+);?/g, (_, kod) => String.fromCharCode(Number(kod)))
    .replace(/\n{3,}/g, '\n\n');
}

type PrectenaZprava = {
  uid: number;
  messageId: string;
  od: string;
  predmet: string;
  telo: string;
  kdy: Date;
};

/** Přihlásí se do schránky a vrátí dosud nepřečtené zprávy od banky. */
async function stahniZpravy(
  posledniUid: number,
): Promise<{ zpravy: PrectenaZprava[]; nejvyssiUid: number; zbyva: boolean }> {
  const { ImapFlow } = (await import('imapflow')) as unknown as {
    ImapFlow: new (volby: Record<string, unknown>) => ImapKlient;
  };
  const { simpleParser } = (await import('mailparser')) as unknown as {
    simpleParser: (zdroj: Buffer) => Promise<RozebranaZprava>;
  };

  const klient = new ImapFlow({
    host: String(process.env.BANKA_IMAP_HOST),
    port: Number(process.env.BANKA_IMAP_PORT || 993),
    secure: process.env.BANKA_IMAP_PORT === '143' ? false : true,
    auth: {
      user: String(process.env.BANKA_IMAP_USER),
      pass: String(process.env.BANKA_IMAP_PASSWORD),
    },
    // Bez tohohle sype knihovna do logu celou komunikaci včetně hlaviček.
    logger: false,
  });

  const zpravy: PrectenaZprava[] = [];
  let nejvyssiUid = posledniUid;
  let zbyva = false;

  await klient.connect();
  try {
    const zamek = await klient.getMailboxLock(process.env.BANKA_IMAP_FOLDER || 'INBOX');
    try {
      /**
       * PRVNÍ KOLO SE JEN ZOROLUJE NA KONEC. Schránka je na upozornění
       * vyhrazená, ale kdyby se zapnula později, nemá smysl dohánět platby
       * měsíc zpátky - od toho je nahrání výpisu. Portál si všímá až toho, co
       * přijde nově.
       */
      if (!posledniUid) {
        const vse = await klient.search({ all: true }, { uid: true });
        const nejvyssi = Array.isArray(vse) && vse.length > 0 ? Math.max(...vse) : 0;
        return { zpravy: [], nejvyssiUid: nejvyssi, zbyva: false };
      }

      const nalezene = await klient.search({ uid: `${posledniUid + 1}:*` }, { uid: true });
      const uidy = (Array.isArray(nalezene) ? nalezene : [])
        .filter((uid) => uid > posledniUid)
        .sort((a, b) => a - b);
      const vybrane = uidy.slice(0, ZPRAV_NA_KOLO);
      zbyva = uidy.length > vybrane.length;

      if (vybrane.length > 0) {
        for await (const zprava of klient.fetch(
          vybrane.join(','),
          { uid: true, source: true },
          { uid: true },
        )) {
          nejvyssiUid = Math.max(nejvyssiUid, zprava.uid);
          if (!zprava.source) continue;

          const rozebrana = await simpleParser(zprava.source);
          const telo =
            rozebrana.text?.trim() ||
            (typeof rozebrana.html === 'string' ? zHtml(rozebrana.html) : '') ||
            '';

          zpravy.push({
            uid: zprava.uid,
            messageId: rozebrana.messageId || `uid-${zprava.uid}`,
            od: rozebrana.from?.text ?? '',
            predmet: rozebrana.subject ?? '',
            telo,
            kdy: rozebrana.date ?? new Date(),
          });
        }
      }
    } finally {
      zamek.release();
    }
  } finally {
    await klient.logout().catch(() => undefined);
  }

  return { zpravy, nejvyssiUid, zbyva };
}

/**
 * CO VŮBEC VE SCHRÁNCE LEŽÍ (19. 12. 2026).
 *
 * Když se párování zasekne, první otázka je, jestli banka ty e-maily posílá.
 * Dokud se na to nedalo kouknout, vypadalo všechno v pořádku: úloha běžela
 * každé dvě minuty, nehlásila chybu — a přitom nenosila nic, protože ve
 * schránce nic nového nebylo.
 *
 * Tenhle průzkum se do schránky jen podívá: kolik je v ní zpráv, kam v nich
 * portál došel a od koho a kdy přišla ta poslední. NIC NEČTE NAPLNO a NEHNE
 * ukazatelem — pustit se dá kdykoliv a nic to nerozbije.
 */
export type PruzkumSchranky = {
  nastaveno: boolean;
  slozka: string;
  /** Část adresy odesílatele, která se musí shodovat (BANKA_IMAP_ODESILATEL). */
  odesilatel: string;
  ucet: string | null;
  celkem: number;
  nejvyssiUid: number;
  /** Kam došel portál - zprávy nad tímhle UID teprve čekají. */
  posledniUid: number;
  ceka: number;
  /** Několik posledních zpráv ve schránce, od nejnovější. */
  posledni: { od: string; predmet: string; kdy: string | null; odBanky: boolean }[];
  /**
   * VŠECHNY SLOŽKY SCHRÁNKY (19. 12. 2026). Portál čte jen jednu (INBOX),
   * takže když e-maily z banky chodí, ale v ní nejsou, leží nejspíš v jiné -
   * ve spamu, nebo je tam odklidilo pravidlo. Bez tohohle výpisu se to hádá.
   */
  slozky: { cesta: string; zprav: number | null; posledni: string | null; odBanky: boolean }[];
  chyba: string | null;
};

export async function prozkoumejSchranku(): Promise<PruzkumSchranky> {
  const slozka = process.env.BANKA_IMAP_FOLDER || 'INBOX';
  const odesilatel = (process.env.BANKA_IMAP_ODESILATEL || 'airbank.cz').toLowerCase();
  const zaklad: PruzkumSchranky = {
    nastaveno: jeBankovniPostaNastavena(),
    slozka,
    odesilatel,
    ucet: process.env.BANKA_IMAP_USER ?? null,
    celkem: 0,
    nejvyssiUid: 0,
    posledniUid: 0,
    ceka: 0,
    posledni: [],
    slozky: [],
    chyba: null,
  };
  if (!zaklad.nastaveno) return { ...zaklad, chyba: 'Schránka s upozorněními není nastavená.' };

  const stav = await prisma.postaStav.findUnique({ where: { id: STAV_ID } });
  zaklad.posledniUid = stav?.posledniUid ?? 0;

  const { ImapFlow } = (await import('imapflow')) as unknown as {
    ImapFlow: new (volby: Record<string, unknown>) => ImapKlient;
  };
  const klient = new ImapFlow({
    host: String(process.env.BANKA_IMAP_HOST),
    port: Number(process.env.BANKA_IMAP_PORT || 993),
    secure: process.env.BANKA_IMAP_PORT === '143' ? false : true,
    auth: {
      user: String(process.env.BANKA_IMAP_USER),
      pass: String(process.env.BANKA_IMAP_PASSWORD),
    },
    logger: false,
  });

  try {
    await klient.connect();
    try {
      const zamek = await klient.getMailboxLock(slozka);
      try {
        const vse = await klient.search({ all: true }, { uid: true });
        const uidy = (Array.isArray(vse) ? vse : []).sort((a, b) => a - b);
        zaklad.celkem = uidy.length;
        zaklad.nejvyssiUid = uidy.length > 0 ? uidy[uidy.length - 1] : 0;
        zaklad.ceka = uidy.filter((uid) => uid > zaklad.posledniUid).length;

        // Jen hlavičky posledních pár zpráv - tělo se sem tahat nemusí.
        const vybrane = uidy.slice(-5);
        if (vybrane.length > 0) {
          for await (const zprava of klient.fetch(
            vybrane.join(','),
            { uid: true, envelope: true },
            { uid: true },
          )) {
            const od = zprava.envelope?.from?.[0];
            const adresa = [od?.name, od?.address].filter(Boolean).join(' ').trim();
            zaklad.posledni.push({
              od: adresa || '—',
              predmet: (zprava.envelope?.subject ?? '').slice(0, 120) || '—',
              kdy: zprava.envelope?.date ? new Date(zprava.envelope.date).toISOString() : null,
              odBanky: (od?.address ?? '').toLowerCase().includes(odesilatel),
            });
          }
          zaklad.posledni.reverse();
        }
      } finally {
        zamek.release();
      }

      /**
       * A TEĎ ZBYTEK SCHRÁNKY. U každé složky kolik v ní je zpráv a kdy do ní
       * naposledy něco přišlo; u té poslední zprávy i to, jestli je od banky.
       * Hledá se tím odpověď na otázku „maily chodí, ale kde jsou".
       */
      const slozky = await klient.list().catch(() => []);
      let prohlednuto = 0;
      for (const s of slozky) {
        if (prohlednuto >= 12) break;
        prohlednuto += 1;
        const radek: { cesta: string; zprav: number | null; posledni: string | null; odBanky: boolean } = {
          cesta: s.path,
          zprav: null,
          posledni: null,
          odBanky: false,
        };
        try {
          const stavSlozky = await klient.status(s.path, { messages: true });
          radek.zprav = stavSlozky.messages ?? 0;
          if (radek.zprav > 0) {
            const zamekSlozky = await klient.getMailboxLock(s.path);
            try {
              const uidy = await klient.search({ all: true }, { uid: true });
              const seznam = (Array.isArray(uidy) ? uidy : []).sort((a, b) => a - b);
              const posledniUidSlozky = seznam[seznam.length - 1];
              if (posledniUidSlozky) {
                for await (const zprava of klient.fetch(
                  String(posledniUidSlozky),
                  { uid: true, envelope: true },
                  { uid: true },
                )) {
                  radek.posledni = zprava.envelope?.date
                    ? new Date(zprava.envelope.date).toISOString()
                    : null;
                  radek.odBanky = (zprava.envelope?.from?.[0]?.address ?? '')
                    .toLowerCase()
                    .includes(odesilatel);
                }
              }
            } finally {
              zamekSlozky.release();
            }
          }
        } catch {
          // Nepřístupná složka (třeba sdílená) nesmí shodit celý průzkum.
        }
        zaklad.slozky.push(radek);
      }
    } finally {
      await klient.logout().catch(() => undefined);
    }
  } catch (err) {
    return { ...zaklad, chyba: popisChyby(err) };
  }

  return zaklad;
}

/** Z rozebraného e-mailu udělá záznam, kterému rozumí párování. */
function naZaznam(zprava: PrectenaZprava, pohyb: ZpravaOPohybu): PohybKUlozeni {
  const kousky = [
    pohyb.zprava,
    pohyb.variabilniSymbol ? `VS: ${pohyb.variabilniSymbol}` : null,
    pohyb.specifickySymbol ? `SS: ${pohyb.specifickySymbol}` : null,
  ].filter(Boolean);

  return {
    externalId: oznacMail(zprava.messageId),
    // Datum z hlavičky e-mailu: banka ho posílá v okamžiku zaúčtování, takže
    // sedí na den připsání. Přesnější údaj v textu obvykle není.
    bookedAt: zprava.kdy,
    amountMinor: pohyb.castkaMinor,
    currency: pohyb.mena as Currency,
    variableSymbol: pohyb.variabilniSymbol,
    counterpartyName: pohyb.protistrana,
    counterpartyAccount: pohyb.protiucet,
    reference: kousky.join(' · ') || pohyb.zprava || null,
  };
}

/**
 * Jedno kolo: přečíst schránku, pohyby uložit a spárovat.
 *
 * Nerozpoznané zprávy se nezahazují potichu - spočítají se a předmět té
 * poslední se uloží do `posledniChyba`, ať je na kartě účtu vidět, že něco
 * přišlo a portál si s tím neporadil. Podle toho se pak dá čtení doladit.
 */
export async function zkontrolujBankovniPostu(): Promise<VysledekKolaPosty> {
  const prazdne: VysledekKolaPosty = {
    precteno: 0,
    nove: 0,
    sparovano: 0,
    navrhy: 0,
    nerozpoznano: 0,
    preskoceno: 0,
    zbyva: false,
    chyba: null,
  };
  if (!jeBankovniPostaNastavena()) return prazdne;

  const stav = await prisma.postaStav.upsert({
    where: { id: STAV_ID },
    update: {},
    create: { id: STAV_ID },
  });

  let precteno: Awaited<ReturnType<typeof stahniZpravy>>;
  try {
    precteno = await stahniZpravy(stav.posledniUid);
  } catch (err) {
    const chyba = popisChyby(err);
    await prisma.postaStav.update({
      where: { id: STAV_ID },
      data: { posledniKontrolaAt: new Date(), posledniChyba: chyba },
    });
    console.error('Schránka s upozorněními z banky:', chyba);
    return { ...prazdne, chyba };
  }

  const odesilatel = (process.env.BANKA_IMAP_ODESILATEL || 'airbank.cz').toLowerCase();
  const odBanky = precteno.zpravy.filter((z) => z.od.toLowerCase().includes(odesilatel));
  const cizi = precteno.zpravy.filter((z) => !z.od.toLowerCase().includes(odesilatel));
  const posledniCizi = cizi.length > 0 ? cizi[cizi.length - 1].od.slice(0, 120) : null;

  const podleUctu = new Map<string, { zprava: PrectenaZprava; pohyb: ZpravaOPohybu }[]>();
  let nerozpoznano = 0;
  let posledniNerozpoznany: string | null = null;

  for (const zprava of odBanky) {
    const pohyb = rozeberMailOPohybu(zprava.predmet, zprava.telo);
    if (!pohyb) {
      nerozpoznano += 1;
      posledniNerozpoznany = zprava.predmet.slice(0, 200);
      continue;
    }
    const ucet = pohyb.ucet ?? NEURCENY;
    const seznam = podleUctu.get(ucet) ?? [];
    seznam.push({ zprava, pohyb });
    podleUctu.set(ucet, seznam);
  }

  const vysledek: VysledekKolaPosty = {
    precteno: odBanky.length,
    nove: 0,
    sparovano: 0,
    navrhy: 0,
    nerozpoznano,
    preskoceno: cizi.length,
    zbyva: precteno.zbyva,
    chyba: null,
  };

  for (const [ucet, polozky] of podleUctu) {
    const napojeni = await napojeniProUcet(ucet, ucet === NEURCENY ? 'Upozornění z banky' : null, ZDROJ);
    const ulozeno = await ulozAZparuj(
      napojeni.id,
      napojeni.issuerCompanyId,
      polozky.map((p) => naZaznam(p.zprava, p.pohyb)),
    );
    vysledek.nove += ulozeno.nove;
    vysledek.sparovano += ulozeno.sparovano;
    vysledek.navrhy += ulozeno.navrhy;

    await prisma.bankConnection.update({
      where: { id: napojeni.id },
      data: { lastSyncAt: new Date(), lastSyncError: null },
    });
  }

  /**
   * KDY NAPOSLEDY NĚCO PŘIŠLO. Počítají se VŠECHNY zprávy, i ty od jiného
   * odesílatele: hlídač ticha má poznat mrtvou schránku, ne nastavení filtru.
   */
  const nejnovejsi = precteno.zpravy.reduce<Date | null>(
    (zatim, z) => (!zatim || z.kdy > zatim ? z.kdy : zatim),
    null,
  );

  await prisma.postaStav.update({
    where: { id: STAV_ID },
    data: {
      posledniUid: Math.max(stav.posledniUid, precteno.nejvyssiUid),
      posledniKontrolaAt: new Date(),
      nactenoCelkem: { increment: vysledek.nove },
      ...(nejnovejsi ? { posledniZpravaAt: nejnovejsi, tichoUpozornenoAt: null } : {}),
      /**
       * Na kartě účtu je vidět jen jedna věta, takže napřed to, co brání
       * spárování: nerozeznaná zpráva. Až po ní přeskočený odesílatel - ten
       * je spíš vysvětlení („proč se nic nestalo"), ne chyba.
       */
      posledniChyba: posledniNerozpoznany
        ? `Zprávě „${posledniNerozpoznany}" portál nerozuměl — nenašel v ní částku.`
        : posledniCizi
          ? `Přeskočeno ${cizi.length} ${cizi.length === 1 ? 'zpráva' : cizi.length <= 4 ? 'zprávy' : 'zpráv'} — nepřišly z banky (naposledy od „${posledniCizi}"). Přeposlaná zpráva má odesílatele toho, kdo ji přeposlal; použijte přesměrování (Redirect), které původního odesílatele zachová.`
          : null,
    },
  });

  return vysledek;
}

/**
 * HLÍDAČ TICHA VE SCHRÁNCE (19. 12. 2026).
 *
 * Od 29. 9. do 19. 12. 2026 nepřišlo do schránky s upozorněními ani jedno
 * oznámení o pohybu a portál o tom mlčel: úloha běžela každé dvě minuty, žádná
 * chyba se nekonala a faktury prostě zůstávaly neuhrazené. Ticho totiž vypadá
 * úplně stejně jako „všechno je zaplaceno".
 *
 * Proto tohle: když od poslední zprávy uplyne víc než týden, cinkne zvoneček
 * těm, kdo na banku vidí. Pak nejvýš jednou za den, dokud něco nepřijde -
 * první příchozí zpráva upozornění zase odemkne (viz `tichoUpozornenoAt`).
 *
 * Text zprávy se dá přepsat a celé se to dá vypnout v Administrace → Zprávy
 * portálu (klíč BANKA_TICHO).
 *
 * KDYŽ PORTÁL NEVÍ, KDY NAPOSLEDY NĚCO PŘIŠLO (sloupec je čerstvý a schránka
 * zatím mlčí), vezme se datum posledního pohybu z upozornění e-mailem. To je
 * poslední důkaz, že schránka někdy žila.
 */
const DNU_TICHA = 7;
const HODIN_MEZI_UPOZORNENIMI = 24;

export async function hlidejTichoVeSchrance(): Promise<{ upozorneno: boolean; dnu: number | null }> {
  if (!jeBankovniPostaNastavena()) return { upozorneno: false, dnu: null };
  if (!(await jeZapnuto('BANKA_TICHO'))) return { upozorneno: false, dnu: null };

  const stav = await prisma.postaStav.findUnique({ where: { id: STAV_ID } });
  if (!stav) return { upozorneno: false, dnu: null };

  let od = stav.posledniZpravaAt;
  if (!od) {
    const pohyb = await prisma.bankTransaction.findFirst({
      where: { connection: { institutionId: ZDROJ.institutionId } },
      orderBy: { bookedAt: 'desc' },
      select: { bookedAt: true },
    });
    od = pohyb?.bookedAt ?? null;
  }
  if (!od) return { upozorneno: false, dnu: null };

  const den = 24 * 60 * 60 * 1000;
  const dnu = Math.floor((Date.now() - od.getTime()) / den);
  if (dnu < DNU_TICHA) return { upozorneno: false, dnu };

  const naposledy = stav.tichoUpozornenoAt;
  if (naposledy && Date.now() - naposledy.getTime() < HODIN_MEZI_UPOZORNENIMI * 60 * 60 * 1000) {
    return { upozorneno: false, dnu };
  }

  const lide = await prisma.user.findMany({
    where: { active: true, vidiBanku: true },
    select: { id: true },
  });
  if (lide.length === 0) return { upozorneno: false, dnu };

  const text = await zneni('BANKA_TICHO');
  const hodnoty = { datum: od.toLocaleDateString('cs-CZ'), dnu: String(dnu) };
  await notifyMany(
    lide.map((u) => u.id),
    {
      kind: 'banka-ticho',
      title: dosadZnacky(text.nadpis, hodnoty),
      body: dosadZnacky(text.text, hodnoty),
      url: '/admin/doklady/banka',
    },
  );
  await prisma.postaStav.update({
    where: { id: STAV_ID },
    data: { tichoUpozornenoAt: new Date() },
  });
  return { upozorneno: true, dnu };
}
