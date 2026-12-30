import { deflateSync } from 'zlib';
import { FONT_BOLD, FONT_REGULAR, LOGO, type EmbeddedImage } from '@/lib/rodnyListAssets';
import { dekodujPng } from '@/lib/pdf/png';
import {
  A4,
  BILA,
  capHeight,
  embedFont,
  embedImage,
  f,
  hex,
  Kresba,
  PdfWriter,
  pdfText,
  textWidth,
  type RGB,
} from '@/lib/pdf/kreslitko';
import { computeTotals } from '@/lib/doklady';
import { tvaryIkony } from '@/lib/pdf/ikonaProPdf';
import { countryName, kodZeme } from '@/lib/countries';
import { nazevDanovehoCisla } from '@/lib/danoveCislo';
import { qrModuly, spdRetezec } from '@/lib/pdf/qrPlatba';

/**
 * Faktury a nabídky do PDF (zadání 10. 9. 2026: „pojďme předělat faktury
 * a nabídky, udělal bych to stejným modelem, rovnou vedle náhled PDF").
 *
 * GRAFIKA: stejná řeč jako Rodný list a naše e-maily - fialová hlavička,
 * zelený akcent, světle fialové plochy - ale klidnější. Faktura nejde jen
 * klientovi, čte ji i účetní a skenuje se; proto žádný gradient přes třetinu
 * stránky a položky v obyčejné, dobře čitelné tabulce.
 *
 * VÍCE STRÁNEK: doklad o dvaceti položkách se na jednu stránku nevejde, takže
 * se sází tokem - když řádky dojdou k patě stránky, založí se další a hlavička
 * tabulky se zopakuje. Souhrn, platební údaje a QR jsou vždy na poslední.
 *
 * POZOR NA TEXTY K DPH: věty o přenesené daňové povinnosti a o plnění mimo
 * předmět daně jsou standardní formulace, ale režim u konkrétního dokladu
 * VYBÍRÁ ČLOVĚK (pole rezimDph) - portál ho nehádá z adresy odběratele.
 */

// --- Barvy (shodné s emailShell v src/lib/email.ts) ------------------------

const PURPLE = hex('#6B2AF0');
const GREEN = hex('#1FDF67');
const INK = hex('#201A33');
const MUTED = hex('#6E6580');
const BORDER = hex('#E4DFFB');
const TINT = hex('#F7F5FF');
const MINT_BG = hex('#E9FFF2');
const GREEN_DARK = hex('#149E4B');

// --- Rozložení -------------------------------------------------------------

const LEFT = 48;
const RIGHT = A4.w - 48;
const SIRKA = RIGHT - LEFT;
const STRED = LEFT + SIRKA / 2 + 6;

const HLAVICKA_H = 104;
const HLAVICKA_DALSI_H = 56;
/**
 * Pod tuhle hranici se už nesází - zbytek jde na další stránku. Nechává nad
 * patičkou (776) pohodlnou mezeru; víc opatrnosti tu znamenalo, že se běžná
 * faktura o čtyřech položkách zlomila na dvě stránky kvůli pár bodům.
 */
const PATA_Y = 758;
const PATICKA_Y = 792;

const RADEK_MIN_H = 26;

// Sloupce tabulky položek (souřadnice pravého okraje u čísel).
const SL_POPIS = LEFT + 12;
const SL_MNOZSTVI = 322;
const SL_CENA = 408;
const SL_DPH = 444;
const SL_CELKEM = RIGHT - 12;
const POPIS_SIRKA = SL_MNOZSTVI - SL_POPIS - 34;

// --- Data ------------------------------------------------------------------

export type StranaDokladu = {
  name: string;
  ic?: string | null;
  dic?: string | null;
  /**
   * Mistni danove cislo zahranicni strany (zadani 30. 12. 2026). Nazev se
   * netiskne natvrdo - bere se podle `country` z lib/danoveCislo.ts, takze
   * Britovi se vytiskne UTR a Polakovi NIP.
   */
  danoveCislo?: string | null;
  street?: string | null;
  city?: string | null;
  zip?: string | null;
  country?: string | null;
  email?: string | null;
  phone?: string | null;
};

export type PolozkaDokladu = {
  description: string;
  quantity: number;
  unit?: string | null;
  unitPriceMinor: number;
  vatRate: number;
};

export type PlatebniUdaje = {
  ucet?: string | null;
  iban?: string | null;
  swift?: string | null;
  banka?: string | null;
};

/**
 * Režim DPH. Vybírá ho člověk u konkrétního dokladu - portál ho neodvozuje
 * ze země odběratele, protože to je věc účetní, ne adresy.
 */
export type RezimDph = 'STANDARD' | 'PRENESENA' | 'MIMO_PREDMET';

export type DokladData = {
  druh: 'FAKTURA' | 'NABIDKA';
  cislo: string;
  variabilniSymbol?: string | null;
  dodavatel: StranaDokladu;
  dodavatelPlatceDph: boolean;
  odberatel: StranaDokladu;
  polozky: PolozkaDokladu[];
  mena: string;
  datumVystaveni: Date;
  datumPlneni?: Date | null;
  datumSplatnosti?: Date | null;
  /** U nabídky: do kdy platí. */
  platnostDo?: Date | null;
  predmet?: string | null;
  poznamka?: string | null;
  projekt?: string | null;
  /**
   * LICENCE Z PROJEKTU (zadání 4. 12. 2026: „chtěl bych na nabídku někde
   * zaškrtnout licenci a objevila by se s ikonami přímo na nabídce. Podle
   * toho, co zaškrtnu u projektu"). Prázdné = na dokladu o licencích nic.
   */
  licence?: { nazev: string; ikona?: string | null }[] | null;
  /**
   * OBSAZENÍ (zadání 5. 12. 2026). Role a pod ní jména; u role, kde se
   * vybírá, jsou jména dvě tři. Do PDF jdou jen jména - ukázky se poslechnou
   * na stránce nabídky, na papíře by z nich zbyl nesmysl.
   */
  obsazeni?: {
    role: string;
    jmena: string[];
    /**
     * Jméno, které doporučujeme (6. 12. 2026: „hvězdičku jako moje
     * doporučení"). Na stránce je u něj zelená hvězdička; v PDF se místo ní
     * připíše „(náš tip)" - vložený font hvězdičku nemá.
     */
    doporuceny?: string | null;
  }[] | null;
  platba?: PlatebniUdaje | null;
  rezimDph: RezimDph;
  jazyk: 'cs' | 'en';
  /** Sleva na celém dokladu (zadání 14. 9. 2026) - viz computeTotals. */
  sleva?: { slevaProcent?: number | null; slevaMinor?: number | null; slevaPopis?: string | null } | null;
  /** Podpis vystavitele (PNG data URL) - kreslí se jen na fakturu (21. 9. 2026). */
  podpis?: string | null;
};

// --- Slovník ---------------------------------------------------------------

type Slova = Record<string, string>;

const SLOVNIK: Record<'cs' | 'en', Slova> = {
  cs: {
    faktura: 'FAKTURA — DAŇOVÝ DOKLAD',
    fakturaNeplatce: 'FAKTURA',
    nabidka: 'NABÍDKA',
    dodavatel: 'DODAVATEL',
    odberatel: 'ODBĚRATEL',
    ic: 'IČ',
    dic: 'DIČ',
    vystaveno: 'DATUM VYSTAVENÍ',
    duzp: 'DATUM PLNĚNÍ',
    splatnost: 'SPLATNOST',
    platnostDo: 'PLATNOST DO',
    vs: 'VARIABILNÍ SYMBOL',
    predmet: 'PŘEDMĚT',
    projekt: 'PROJEKT',
    licence: 'LICENCE',
    obsazeni: 'CASTING',
    hlas: 'CASTING',
    hlasy: 'CASTING',
    naVyber: 'na výběr',
    nasTip: '(náš tip)',
    popis: 'POPIS',
    mnozstvi: 'MNOŽSTVÍ',
    cena: 'J. CENA',
    dph: 'DPH',
    celkem: 'CELKEM',
    rekapitulace: 'REKAPITULACE DPH',
    sazba: 'SAZBA',
    zaklad: 'ZÁKLAD',
    mezisoucet: 'MEZISOUČET',
    sleva: 'SLEVA',
    kUhrade: 'CELKEM K ÚHRADĚ',
    celkemNabidka: 'CELKEM',
    platba: 'PLATEBNÍ ÚDAJE',
    ucet: 'Bankovní účet',
    iban: 'IBAN',
    swift: 'SWIFT/BIC',
    qr: 'QR PLATBA',
    qrPopis: 'Načtěte v mobilní bance',
    poznamka: 'POZNÁMKA',
    vystavil: 'VYSTAVIL',
    strana: 'Strana',
    zPokracovani: 'pokračování',
    neplatce: 'Nejsme plátci DPH.',
    prenesena: 'Daň odvede zákazník — přenesená daňová povinnost.',
    mimoPredmet: 'Plnění není předmětem DPH v České republice — místo plnění je ve státě příjemce.',
  },
  en: {
    faktura: 'INVOICE — TAX DOCUMENT',
    fakturaNeplatce: 'INVOICE',
    nabidka: 'QUOTATION',
    dodavatel: 'SUPPLIER',
    odberatel: 'CUSTOMER',
    ic: 'Company ID',
    dic: 'VAT ID',
    vystaveno: 'ISSUE DATE',
    duzp: 'DATE OF SUPPLY',
    splatnost: 'DUE DATE',
    platnostDo: 'VALID UNTIL',
    vs: 'VARIABLE SYMBOL',
    predmet: 'SUBJECT',
    projekt: 'PROJECT',
    licence: 'LICENCE',
    obsazeni: 'CASTING',
    hlas: 'CASTING',
    hlasy: 'CASTING',
    naVyber: 'to choose from',
    nasTip: '(our pick)',
    popis: 'DESCRIPTION',
    mnozstvi: 'QUANTITY',
    cena: 'UNIT PRICE',
    dph: 'VAT',
    celkem: 'TOTAL',
    rekapitulace: 'VAT SUMMARY',
    sazba: 'RATE',
    zaklad: 'BASE',
    mezisoucet: 'SUBTOTAL',
    sleva: 'DISCOUNT',
    kUhrade: 'TOTAL DUE',
    celkemNabidka: 'TOTAL',
    platba: 'PAYMENT DETAILS',
    ucet: 'Bank account',
    iban: 'IBAN',
    swift: 'SWIFT/BIC',
    qr: 'QR PAYMENT',
    qrPopis: 'Scan in your banking app',
    poznamka: 'NOTE',
    vystavil: 'ISSUED BY',
    strana: 'Page',
    zPokracovani: 'continued',
    neplatce: 'Not a VAT payer.',
    prenesena: 'Reverse charge — VAT to be accounted for by the recipient.',
    mimoPredmet: 'Not subject to Czech VAT — the place of supply is in the recipient country.',
  },
};

// --- Formátování -----------------------------------------------------------

/**
 * Částka i datum se formátují přes Intl, ale všechny druhy mezer se pak
 * srovnají na obyčejnou - úzká nezlomitelná mezera v ořezaném písmu není
 * a vypadla by z dokumentu jako otazník.
 */
function mezery(text: string): string {
  return text.replace(/[    ]/g, ' ');
}

function castka(minor: number, mena: string, jazyk: 'cs' | 'en'): string {
  const hodnota = minor / 100;
  try {
    return mezery(
      new Intl.NumberFormat(jazyk === 'cs' ? 'cs-CZ' : 'en-GB', {
        style: 'currency',
        currency: mena,
        minimumFractionDigits: 2,
      }).format(hodnota),
    );
  } catch {
    return `${hodnota.toFixed(2)} ${mena}`;
  }
}

function cislo(hodnota: number, jazyk: 'cs' | 'en'): string {
  return mezery(
    new Intl.NumberFormat(jazyk === 'cs' ? 'cs-CZ' : 'en-GB', { maximumFractionDigits: 3 }).format(hodnota),
  );
}

function datum(hodnota: Date | null | undefined, jazyk: 'cs' | 'en'): string {
  if (!hodnota) return '—';
  return mezery(
    new Intl.DateTimeFormat(jazyk === 'cs' ? 'cs-CZ' : 'en-GB', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      timeZone: 'Europe/Prague',
    }).format(hodnota),
  );
}

/** Adresa strany dokladu na řádky. */
function adresa(strana: StranaDokladu): string[] {
  const radky: string[] = [];
  if (strana.street) radky.push(strana.street);
  const mesto = [strana.zip, strana.city].filter(Boolean).join(' ');
  if (mesto) radky.push(mesto);
  // Zeme se pise jen u ciziny - u tuzemskeho dokladu by byla navic. V databazi
  // je ISO kod, na doklad ale patri jmeno zeme, ne „SK".
  if (strana.country && kodZeme(strana.country).toUpperCase() !== 'CZ') {
    radky.push(countryName(kodZeme(strana.country)));
  }
  return radky;
}

/** Zalomí text do dané šířky. Nikdy nevrací prázdno. */
function zalom(text: string, sirka: number, velikost: number, tucne = false): string[] {
  const font = tucne ? FONT_BOLD : FONT_REGULAR;
  const slova = text.split(/\s+/).filter(Boolean);
  if (slova.length === 0) return [''];
  const radky: string[] = [];
  let radek = '';
  for (const slovo of slova) {
    const zkouska = radek ? `${radek} ${slovo}` : slovo;
    if (textWidth(font, zkouska, velikost) <= sirka || !radek) {
      radek = zkouska;
    } else {
      radky.push(radek);
      radek = slovo;
    }
  }
  if (radek) radky.push(radek);
  return radky;
}

// --- Kreslení --------------------------------------------------------------

/** Text zarovnaný doprava k dané souřadnici. */
function vpravo(
  c: Kresba,
  tucne: boolean,
  text: string,
  velikost: number,
  xKonec: number,
  zakladna: number,
  barva: RGB,
) {
  const font = tucne ? FONT_BOLD : FONT_REGULAR;
  c.text(font, tucne ? 'FB' : 'FR', text, velikost, xKonec - textWidth(font, text, velikost), zakladna, barva);
}

function popisek(c: Kresba, text: string, x: number, zakladna: number, barva = MUTED) {
  c.text(FONT_BOLD, 'FB', text, 7.5, x, zakladna, barva, 0.8);
}

/** Fialová hlavička. Na dalších stránkách je nižší a nese jen číslo dokladu. */
function hlavicka(c: Kresba, data: DokladData, s: Slova, prvni: boolean): number {
  const vyska = prvni ? HLAVICKA_H : HLAVICKA_DALSI_H;
  c.fillRect(0, 0, A4.w, vyska, PURPLE);

  const logoV = prvni ? 28 : 20;
  c.image('ImLogo', LEFT, prvni ? 34 : 18, (logoV * LOGO.width) / LOGO.height, logoV);

  const nazev =
    data.druh === 'NABIDKA' ? s.nabidka : data.dodavatelPlatceDph ? s.faktura : s.fakturaNeplatce;

  if (prvni) {
    c.fillRound(LEFT, 74, 40, 3, 1.5, 1.5, GREEN);
    vpravo(c, true, nazev, 10, RIGHT, 50, hex('#C9FFDF'));
    vpravo(c, true, data.cislo, 22, RIGHT, 82, BILA);
  } else {
    vpravo(c, true, `${nazev} ${data.cislo} — ${s.zPokracovani}`, 9, RIGHT, 36, hex('#C9FFDF'));
  }

  return vyska;
}

/** Dodavatel vlevo, odběratel vpravo. Vrací spodní hranu bloku. */
function strany(c: Kresba, data: DokladData, s: Slova): number {
  const vrch = HLAVICKA_H + 24;
  let nejnizsi = vrch;

  for (const [x, popis, strana] of [
    [LEFT, s.dodavatel, data.dodavatel] as const,
    [STRED, s.odberatel, data.odberatel] as const,
  ]) {
    popisek(c, popis, x, vrch);
    let y = vrch + 20;
    for (const radek of zalom(strana.name, SIRKA / 2 - 20, 12, true)) {
      c.text(FONT_BOLD, 'FB', radek, 12, x, y, INK);
      y += 15;
    }
    y += 1;
    for (const radek of adresa(strana)) {
      c.text(FONT_REGULAR, 'FR', radek, 9.5, x, y, MUTED);
      y += 12.5;
    }
    const identifikace = [
      strana.ic ? `${s.ic}: ${strana.ic}` : null,
      strana.dic ? `${s.dic}: ${strana.dic}` : null,
      strana.danoveCislo
        ? `${nazevDanovehoCisla(strana.country, data.jazyk)}: ${strana.danoveCislo}`
        : null,
    ].filter(Boolean) as string[];
    if (identifikace.length > 0) {
      y += 3;
      c.text(FONT_REGULAR, 'FR', identifikace.join('   •   '), 9.5, x, y, INK);
      y += 13;
    }
    nejnizsi = Math.max(nejnizsi, y);
  }

  return nejnizsi;
}

/** Pruh s daty a variabilním symbolem. */
function pruhUdaju(c: Kresba, data: DokladData, s: Slova, vrch: number): number {
  const bunky: { popis: string; hodnota: string }[] = [
    { popis: s.vystaveno, hodnota: datum(data.datumVystaveni, data.jazyk) },
  ];
  if (data.druh === 'FAKTURA') {
    if (data.datumPlneni) bunky.push({ popis: s.duzp, hodnota: datum(data.datumPlneni, data.jazyk) });
    bunky.push({ popis: s.splatnost, hodnota: datum(data.datumSplatnosti, data.jazyk) });
    if (data.variabilniSymbol) bunky.push({ popis: s.vs, hodnota: data.variabilniSymbol });
  } else if (data.platnostDo) {
    bunky.push({ popis: s.platnostDo, hodnota: datum(data.platnostDo, data.jazyk) });
  }

  const vyska = 48;
  c.fillRound(LEFT, vrch, SIRKA, vyska, 10, 10, TINT);
  const sirkaBunky = SIRKA / bunky.length;
  bunky.forEach((bunka, i) => {
    const x = LEFT + i * sirkaBunky + 14;
    popisek(c, bunka.popis, x, vrch + 18);
    c.text(FONT_BOLD, 'FB', bunka.hodnota, 11, x, vrch + 36, INK);
    if (i > 0) c.line(LEFT + i * sirkaBunky, vrch + 10, LEFT + i * sirkaBunky, vrch + vyska - 10, BORDER, 1);
  });

  return vrch + vyska;
}

/** Výška řádku s licencemi - podle něj se posune zbytek dokladu. */
const LICENCE_IKONA = 14;
const LICENCE_VYSKA = 22;
const LICENCE_MEZERA = 10;

/**
 * LICENCE S IKONAMI (zadání 4. 12. 2026). Pilulka = ikona a za ní název,
 * vedle sebe v řádku; když se nevejdou, pokračují na dalším.
 *
 * Kreslí se NAD tabulku položek, pod předmět a projekt: licence patří
 * k tomu, co se nabízí, ne k cenám, a nahoře je přečte i ten, kdo doklad
 * jen prolétne. Doklad bez licencí se nemění ani o bod.
 */
function licence(c: Kresba, data: DokladData, s: Slova, vrch: number): number {
  const seznam = (data.licence ?? []).filter((l) => l.nazev?.trim());
  if (seznam.length === 0) return vrch;

  let y = vrch + 20;
  popisek(c, s.licence, LEFT, y);
  y += 6;

  let x = LEFT;
  for (const polozka of seznam) {
    const tvary = tvaryIkony(polozka.ikona);
    const nazev = polozka.nazev.trim();
    const sirkaTextu = textWidth(FONT_REGULAR, nazev, 10);
    const sirka = 12 + (tvary.length > 0 ? LICENCE_IKONA + 6 : 0) + sirkaTextu + 12;

    // Co se do řádku nevejde, jde na další - bez tohohle by delší seznam
    // utekl za okraj stránky.
    if (x > LEFT && x + sirka > RIGHT) {
      x = LEFT;
      y += LICENCE_VYSKA + 6;
    }

    c.fillRound(x, y, sirka, LICENCE_VYSKA, LICENCE_VYSKA / 2, LICENCE_VYSKA / 2, TINT);
    c.strokeRound(x, y, sirka, LICENCE_VYSKA, LICENCE_VYSKA / 2, LICENCE_VYSKA / 2, BORDER, 0.6);

    let kurzor = x + 12;
    if (tvary.length > 0) {
      c.ikona(tvary, kurzor, y + (LICENCE_VYSKA - LICENCE_IKONA) / 2, LICENCE_IKONA, PURPLE, 1.6);
      kurzor += LICENCE_IKONA + 6;
    }
    c.text(
      FONT_REGULAR,
      'FR',
      nazev,
      10,
      kurzor,
      y + LICENCE_VYSKA / 2 + capHeight(FONT_REGULAR, 10) / 2,
      INK,
    );

    x += sirka + LICENCE_MEZERA;
  }

  return y + LICENCE_VYSKA;
}

/** Řádek obsazení a mezera pod ním. */
const OBSAZENI_RADEK = 15;

/**
 * OBSAZENÍ (zadání 5. 12. 2026: „někdy je třeba v rádiovém spotu i rozepsat
 * obsazení. Třeba MUŽ 1 - Petr Štěpán, MUŽ 2 - Ondřej Novák …").
 *
 * Role tučně, za ní jména. Kde jsou jména dvě a víc, je to výběr - připíše
 * se to za ně, aby z papíru nevypadalo, že ve spotu mluví obě.
 *
 * Kreslí se pod licencemi a nad tabulkou položek, ze stejného důvodu:
 * obsazení patří k tomu, co se nabízí, ne k cenám. Doklad bez obsazení se
 * nemění ani o bod.
 */
function obsazeni(c: Kresba, data: DokladData, s: Slova, vrch: number): number {
  const seznam = (data.obsazeni ?? [])
    .map((r) => ({
      role: r.role?.trim() ?? '',
      jmena: (r.jmena ?? []).map((j) => j.trim()).filter(Boolean),
      doporuceny: r.doporuceny?.trim() || null,
    }))
    .filter((r) => r.jmena.length > 0);
  if (seznam.length === 0) return vrch;

  /*
   * ROLE JE NEPOVINNÁ (5. 12. 2026: „někdy je to jen jeden hlas, v 90 %
   * případů"). Bez rolí se vypíšou holá jména a nadpis mluví o hlasech -
   * „OBSAZENÍ" nad jedním jménem by znělo jako nedodělek.
   */
  let y = vrch + 20;
  // Jeden nadpis na obojí: CASTING (zadání 5. 12. 2026 „nazvěme to casting").
  popisek(c, s.obsazeni, LEFT, y);
  y += 4;

  for (const r of seznam) {
    y += OBSAZENI_RADEK;
    const role = r.role ? `${r.role} — ` : '';
    if (role) c.text(FONT_BOLD, 'FB', role, 10, LEFT, y, INK);
    const zaRoli = LEFT + (role ? textWidth(FONT_BOLD, role, 10) : 0);
    /*
     * NAŠE DOPORUČENÍ I NA PAPÍŘE (6. 12. 2026). Na stránce je u jména
     * zelená hvězdička; vložený font ji nemá, tak se připíše slovem - papír
     * se často posílá dál a tip by se po cestě ztratil.
     */
    const vypis = r.jmena.map((j) => (r.doporuceny && j === r.doporuceny ? `${j} ${s.nasTip}` : j));
    const jmena = vypis.length > 1 ? `${vypis.join(', ')} (${s.naVyber})` : vypis[0];
    // Dlouhý výčet jmen se zalomí pod roli, ne za okraj stránky.
    const radky = zalom(jmena, RIGHT - zaRoli, 10);
    c.text(FONT_REGULAR, 'FR', radky[0] ?? '', 10, zaRoli, y, INK);
    for (const dalsi of radky.slice(1)) {
      y += 13;
      c.text(FONT_REGULAR, 'FR', dalsi, 10, zaRoli, y, INK);
    }
  }

  return y + 6;
}

/** Hlavička tabulky položek. Opakuje se na každé stránce. */
function hlavickaTabulky(c: Kresba, s: Slova, vrch: number, sDph: boolean): number {
  const vyska = 24;
  c.fillRound(LEFT, vrch, SIRKA, vyska, 8, 0, TINT);
  const zakladna = vrch + 15.5;
  popisek(c, s.popis, SL_POPIS, zakladna);
  vpravo(c, true, s.mnozstvi, 7.5, SL_MNOZSTVI, zakladna, MUTED);
  vpravo(c, true, s.cena, 7.5, SL_CENA, zakladna, MUTED);
  if (sDph) vpravo(c, true, s.dph, 7.5, SL_DPH, zakladna, MUTED);
  vpravo(c, true, s.celkem, 7.5, SL_CELKEM, zakladna, MUTED);
  c.line(LEFT, vrch + vyska, RIGHT, vrch + vyska, BORDER, 1);
  return vrch + vyska;
}

/** Souhrn, platební údaje s QR a poznámky. Vrací spodní hranu. */
function zaver(
  c: Kresba,
  data: DokladData,
  s: Slova,
  vrch: number,
  soucty: ReturnType<typeof computeTotals>,
  sDph: boolean,
  podpis: EmbeddedImage | null = null,
): number {
  let y = vrch + 12;

  // Rekapitulace DPH vlevo, souhrn vpravo.
  const souhrnX = STRED;
  let ySouhrn = y;

  if (sDph && soucty.byRate.length > 0) {
    popisek(c, s.rekapitulace, LEFT, y + 8);
    let yr = y + 24;
    c.line(LEFT, yr, souhrnX - 20, yr, BORDER, 1);
    yr += 14;
    popisek(c, s.sazba, LEFT, yr, MUTED);
    vpravo(c, true, s.zaklad, 7.5, souhrnX - 100, yr, MUTED);
    vpravo(c, true, s.dph, 7.5, souhrnX - 20, yr, MUTED);
    yr += 6;
    for (const sazba of soucty.byRate) {
      yr += 16;
      c.text(FONT_REGULAR, 'FR', `${sazba.rate} %`, 9.5, LEFT, yr, INK);
      vpravo(c, false, castka(sazba.base, data.mena, data.jazyk), 9.5, souhrnX - 100, yr, INK);
      vpravo(c, false, castka(sazba.vat, data.mena, data.jazyk), 9.5, souhrnX - 20, yr, INK);
    }
    y = Math.max(y, yr + 10);
  }

  /**
   * Sleva (zadání 14. 9. 2026). Tiskne se VŽDY, i na dokladu bez DPH - klient
   * musí vidět, z čeho se slevovalo a kolik. Mezisoučet nad ní je základ před
   * slevou; řádek „Základ" pod ní už je po slevě.
   */
  if (soucty.sleva > 0) {
    popisek(c, s.mezisoucet, souhrnX, ySouhrn + 8);
    vpravo(c, false, castka(soucty.exVatPredSlevou, data.mena, data.jazyk), 10.5, RIGHT, ySouhrn + 8, INK);
    // Oddelovac musi byt znak, ktery je v podmnozine vlozeneho fontu - „·"
    // v ni neni a kreslitko ho tisklo jako FALLBACK_CHAR „?" (14. 9. 2026).
    const popisSlevy = [
      [s.sleva, data.sleva?.slevaProcent ? `${data.sleva.slevaProcent} %` : ''].filter(Boolean).join(' '),
      soucty.slevaPopis ? `(${soucty.slevaPopis})` : '',
    ]
      .filter(Boolean)
      .join(' ');
    popisek(c, popisSlevy, souhrnX, ySouhrn + 26);
    vpravo(c, false, `-${castka(soucty.sleva, data.mena, data.jazyk)}`, 10.5, RIGHT, ySouhrn + 26, INK);
    ySouhrn += 38;
  }

  // Souhrn.
  if (sDph) {
    popisek(c, s.zaklad, souhrnX, ySouhrn + 8);
    vpravo(c, false, castka(soucty.exVat, data.mena, data.jazyk), 10.5, RIGHT, ySouhrn + 8, INK);
    popisek(c, s.dph, souhrnX, ySouhrn + 26);
    vpravo(c, false, castka(soucty.vat, data.mena, data.jazyk), 10.5, RIGHT, ySouhrn + 26, INK);
    ySouhrn += 38;
  }

  const vyskaCelkem = 46;
  c.fillRound(souhrnX, ySouhrn, RIGHT - souhrnX, vyskaCelkem, 10, 10, PURPLE);
  c.text(
    FONT_BOLD,
    'FB',
    data.druh === 'FAKTURA' ? s.kUhrade : s.celkemNabidka,
    7.5,
    souhrnX + 14,
    ySouhrn + 18,
    hex('#C9FFDF'),
    0.8,
  );
  vpravo(c, true, castka(soucty.incVat, data.mena, data.jazyk), 16, RIGHT - 14, ySouhrn + 36, BILA);
  y = Math.max(y, ySouhrn + vyskaCelkem);

  // Věta k režimu DPH.
  if (data.rezimDph !== 'STANDARD' || !data.dodavatelPlatceDph) {
    y += 20;
    const veta =
      data.rezimDph === 'PRENESENA'
        ? s.prenesena
        : data.rezimDph === 'MIMO_PREDMET'
          ? s.mimoPredmet
          : s.neplatce;
    const radky = zalom(veta, SIRKA - 28, 9.5);
    c.fillRound(LEFT, y, SIRKA, 16 + radky.length * 13, 10, 10, MINT_BG);
    let yv = y + 18;
    for (const radek of radky) {
      c.text(FONT_BOLD, 'FB', radek, 9.5, LEFT + 14, yv, GREEN_DARK);
      yv += 13;
    }
    y = yv;
  }

  // Platební údaje a QR - jen u faktury.
  if (data.druh === 'FAKTURA' && data.platba) {
    y += 26;
    popisek(c, s.platba, LEFT, y);
    let yp = y + 18;
    const radky: [string, string][] = [];
    if (data.platba.ucet) radky.push([s.ucet, data.platba.ucet]);
    if (data.platba.iban) radky.push([s.iban, data.platba.iban]);
    if (data.platba.swift) radky.push([s.swift, data.platba.swift]);
    for (const [popis, hodnota] of radky) {
      c.text(FONT_REGULAR, 'FR', popis, 9.5, LEFT, yp, MUTED);
      c.text(FONT_BOLD, 'FB', hodnota, 10.5, LEFT + 62, yp, INK);
      yp += 16;
    }

    const kod = data.platba.iban
      ? spdRetezec({
          iban: data.platba.iban,
          castkaMinor: soucty.incVat,
          mena: data.mena,
          variabilniSymbol: data.variabilniSymbol,
          zprava: `${data.cislo} ${data.dodavatel.name}`,
          splatnost: data.datumSplatnosti ?? null,
          swift: data.platba.swift,
        })
      : null;

    if (kod) {
      const strana = 84;
      const x = RIGHT - strana;
      const { velikost, body } = qrModuly(kod);
      const modul = strana / velikost;
      // Bílý podklad je součást kódu - čtečky počítají s tmavým na světlém.
      c.fillRect(x - 6, y - 4, strana + 12, strana + 12, BILA);
      for (let r = 0; r < velikost; r += 1) {
        for (let sl = 0; sl < velikost; sl += 1) {
          if (body[r * velikost + sl]) {
            // Čtverečky se kreslí o chlup větší, aby mezi nimi nezůstaly
            // vlásečnicové mezery, kterými některé čtečky pohrdají.
            c.fillRect(x + sl * modul, y - 4 + r * modul, modul + 0.2, modul + 0.2, hex('#14121A'));
          }
        }
      }
      popisek(c, s.qr, x, y + strana + 6);
      c.text(FONT_REGULAR, 'FR', s.qrPopis, 8, x, y + strana + 17, MUTED);
      yp = Math.max(yp, y + strana + 20);
    }
    y = yp;
  }

  if (data.poznamka) {
    y += 16;
    popisek(c, s.poznamka, LEFT, y);
    y += 16;
    for (const radek of zalom(data.poznamka, SIRKA, 9.5)) {
      c.text(FONT_REGULAR, 'FR', radek, 9.5, LEFT, y, INK);
      y += 13;
    }
  }

  // Podpis vystavitele vpravo pod vším ostatním (jen faktura).
  if (podpis) {
    const { sirka, vyska } = rozmerPodpisu(podpis);
    const x = RIGHT - PODPIS_SIRKA;
    y += PODPIS_MEZERA;
    popisek(c, s.vystavil, x, y);
    c.image('ImPodpis', x + (PODPIS_SIRKA - sirka) / 2, y + 6, sirka, vyska);
    y += 6 + vyska + 4;
    c.line(x, y, RIGHT, y, BORDER, 1);
    y += 12;
    c.text(FONT_REGULAR, 'FR', data.dodavatel.name, 8.5, x, y, MUTED);
  }

  return y;
}

const PODPIS_SIRKA = 150;
const PODPIS_MAX_V = 62;
const PODPIS_MEZERA = 26;

/** Podpis se vejde do rámečku 150 × 62 b a zachová poměr stran. */
function rozmerPodpisu(p: EmbeddedImage): { sirka: number; vyska: number } {
  const k = Math.min((PODPIS_SIRKA - 10) / p.width, PODPIS_MAX_V / p.height);
  return { sirka: p.width * k, vyska: p.height * k };
}

/**
 * Kolik místa zabere závěr (rekapitulace, souhrn, věta k DPH, platební údaje
 * s QR a poznámka). Drží se stejných čísel jako zaver() - kdo mění jedno,
 * ať zkontroluje druhé.
 */
function vyskaZaveru(
  data: DokladData,
  s: Slova,
  soucty: ReturnType<typeof computeTotals>,
  sDph: boolean,
  podpis: EmbeddedImage | null = null,
): number {
  let vyska = 12;

  const rekapitulace = sDph && soucty.byRate.length > 0 ? 44 + soucty.byRate.length * 16 + 10 : 0;
  // Sleva pridava dva radky (mezisoucet + sleva), viz zaver().
  const souhrn = (soucty.sleva > 0 ? 38 : 0) + (sDph ? 38 : 0) + 46;
  vyska += Math.max(rekapitulace, souhrn);

  if (data.rezimDph !== 'STANDARD' || !data.dodavatelPlatceDph) {
    const veta =
      data.rezimDph === 'PRENESENA' ? s.prenesena : data.rezimDph === 'MIMO_PREDMET' ? s.mimoPredmet : s.neplatce;
    vyska += 20 + 16 + zalom(veta, SIRKA - 28, 9.5).length * 13;
  }

  if (data.druh === 'FAKTURA' && data.platba) {
    const radky = [data.platba.ucet, data.platba.iban, data.platba.swift].filter(Boolean).length;
    const udaje = 18 + radky * 16;
    const qr = data.platba.iban ? 84 + 20 : 0;
    vyska += 26 + Math.max(udaje, qr);
  }

  if (data.poznamka) vyska += 16 + 16 + zalom(data.poznamka, SIRKA, 9.5).length * 13;

  if (podpis) vyska += PODPIS_MEZERA + 6 + rozmerPodpisu(podpis).vyska + 4 + 12;

  return vyska;
}

// --- Sazba celého dokumentu ------------------------------------------------

/**
 * Vyrobí hotové PDF faktury nebo nabídky.
 *
 * Nikdy nevyhazuje kvůli obsahu dat - dlouhý text se zalomí, chybějící údaj se
 * vynechá. Doklad se generuje i do náhledu, který se překresluje při psaní,
 * takže nesmí spadnout na rozepsané hodnotě.
 */
export function renderDokladPdf(data: DokladData): Buffer {
  const pdf = new PdfWriter();
  const regularId = embedFont(pdf, FONT_REGULAR, 'LiberationSans');
  const boldId = embedFont(pdf, FONT_BOLD, 'LiberationSans-Bold');
  const logoId = embedImage(pdf, LOGO);
  const podpis = data.druh === 'FAKTURA' && data.podpis ? dekodujPng(data.podpis) : null;
  const podpisId = podpis ? embedImage(pdf, podpis) : null;

  const s = SLOVNIK[data.jazyk];
  const prenesena = data.rezimDph !== 'STANDARD';
  // V přeneseném režimu se sazby u položek ignorují - doklad je bez daně a
  // důvod se píše větou pod souhrnem. Jinak by se muselo u každé položky ručně
  // přepisovat DPH na nulu.
  const polozky = prenesena ? data.polozky.map((p) => ({ ...p, vatRate: 0 })) : data.polozky;
  const sDph = data.dodavatelPlatceDph && !prenesena;
  const soucty = computeTotals(
    polozky.map((p) => ({ quantity: p.quantity, unitPriceMinor: p.unitPriceMinor, vatRate: p.vatRate })),
    data.sleva ?? null,
  );

  const stranky: Kresba[] = [];
  let c = new Kresba(A4.h);
  stranky.push(c);

  hlavicka(c, data, s, true);
  let y = strany(c, data, s);
  y = pruhUdaju(c, data, s, y + 16);

  // Predmet a projekt jsou vedle sebe, ne pod sebou - kazdy radek navic tlaci
  // zaver dokladu na druhou stranku.
  if (data.predmet || data.projekt) {
    y += 20;
    const sloupce = [
      data.predmet ? { x: LEFT, sirka: STRED - LEFT - 20, popis: s.predmet, hodnota: data.predmet } : null,
      data.projekt ? { x: STRED, sirka: RIGHT - STRED, popis: s.projekt, hodnota: data.projekt } : null,
    ].filter(Boolean) as { x: number; sirka: number; popis: string; hodnota: string }[];
    let nejnizsi = y;
    for (const sloupec of sloupce) {
      popisek(c, sloupec.popis, sloupec.x, y);
      let ys = y;
      for (const radek of zalom(sloupec.hodnota, sloupec.sirka, 11)) {
        ys += 15;
        c.text(FONT_BOLD, 'FB', radek, 11, sloupec.x, ys, INK);
      }
      nejnizsi = Math.max(nejnizsi, ys);
    }
    y = nejnizsi;
  }

  y = licence(c, data, s, y);
  y = obsazeni(c, data, s, y);

  y = hlavickaTabulky(c, s, y + 20, sDph);

  /** Založí další stránku a zopakuje hlavičku tabulky. */
  function dalsiStranka(): number {
    c = new Kresba(A4.h);
    stranky.push(c);
    hlavicka(c, data, s, false);
    return hlavickaTabulky(c, s, HLAVICKA_DALSI_H + 26, sDph);
  }

  for (const polozka of polozky) {
    const radkyPopisu = zalom(polozka.description || '—', POPIS_SIRKA, 10);
    const vyska = Math.max(RADEK_MIN_H, 12 + radkyPopisu.length * 13);
    if (y + vyska > PATA_Y) y = dalsiStranka();

    const zakladna = y + 17;
    let yp = zakladna;
    for (const radek of radkyPopisu) {
      c.text(FONT_REGULAR, 'FR', radek, 10, SL_POPIS, yp, INK);
      yp += 13;
    }

    const mnozstvi = `${cislo(polozka.quantity, data.jazyk)}${polozka.unit ? ` ${polozka.unit}` : ''}`;
    vpravo(c, false, mnozstvi, 10, SL_MNOZSTVI, zakladna, MUTED);
    vpravo(c, false, castka(polozka.unitPriceMinor, data.mena, data.jazyk), 10, SL_CENA, zakladna, MUTED);
    if (sDph) vpravo(c, false, `${polozka.vatRate} %`, 10, SL_DPH, zakladna, MUTED);
    vpravo(
      c,
      true,
      castka(Math.round(polozka.quantity * polozka.unitPriceMinor), data.mena, data.jazyk),
      10.5,
      SL_CELKEM,
      zakladna,
      INK,
    );

    y += vyska;
    c.line(LEFT, y, RIGHT, y, BORDER, 1);
  }

  // Souhrn se nesmí utrhnout od tabulky - když se nevejde, jde celý na další
  // stránku. Výška se počítá, ne odhaduje: paušální rezerva lámala stránku
  // i tam, kde se závěr pohodlně vešel.
  if (y + vyskaZaveru(data, s, soucty, sDph, podpis) > PATA_Y) {
    c = new Kresba(A4.h);
    stranky.push(c);
    hlavicka(c, data, s, false);
    y = HLAVICKA_DALSI_H + 20;
  }
  zaver(c, data, s, y, soucty, sDph, podpis);

  // Patička se dokresluje až teď - dřív se neví, kolik stránek doklad má.
  stranky.forEach((stranka, i) => {
    stranka.line(LEFT, PATICKA_Y - 16, RIGHT, PATICKA_Y - 16, BORDER, 1);
    const podpis = [data.dodavatel.name, data.dodavatel.email, data.dodavatel.phone].filter(Boolean).join('   •   ');
    stranka.text(FONT_REGULAR, 'FR', podpis, 8.5, LEFT, PATICKA_Y, MUTED);
    vpravo(stranka, false, `${s.strana} ${i + 1}/${stranky.length}`, 8.5, RIGHT, PATICKA_Y, MUTED);
  });

  // Složení dokumentu.
  const pagesId = pdf.reserve();
  const zdroje =
    `/Resources << /Font << /FR ${regularId} 0 R /FB ${boldId} 0 R >> ` +
    `/XObject << /ImLogo ${logoId} 0 R${podpisId ? ` /ImPodpis ${podpisId} 0 R` : ''} >> >>`;
  const ids = stranky.map((stranka) => {
    const contentId = pdf.addStream('/Filter /FlateDecode', deflateSync(stranka.toBuffer(), { level: 9 }));
    return pdf.add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${f(A4.w)} ${f(A4.h)}] ${zdroje} ` +
        `/Contents ${contentId} 0 R >>`,
    );
  });
  pdf.fill(pagesId, `<< /Type /Pages /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}] /Count ${ids.length} >>`);

  const nazev = `${data.druh === 'FAKTURA' ? 'Faktura' : 'Nabídka'} ${data.cislo}`;
  const infoId = pdf.add(
    `<< /Title ${pdfText(nazev.replace(/[\r\n]+/g, ' '))} /Producer ${pdfText('MEDIA SPACE s.r.o.')} >>`,
  );
  const rootId = pdf.add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  return pdf.build(rootId, infoId);
}

/** Název souboru: "Faktura_2026001.pdf". */
export function dokladFileName(druh: 'FAKTURA' | 'NABIDKA', cislo: string): string {
  const zaklad = cislo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${druh === 'FAKTURA' ? 'Faktura' : 'Nabidka'}_${zaklad || 'doklad'}.pdf`;
}

// --- Objednávka z webu -----------------------------------------------------

/**
 * OBJEDNÁVKA KLIENTA DO PDF (zadání 1. 10. 2026: „tady budou ikony dokladů
 * Nabídka, faktura a objednávka (objednávka z webu v pdf)").
 *
 * Objednávka doteď žila jen jako řádky v databázi - klient si ji po odeslání
 * nemohl nikde přečíst, natož uložit. Tohle je její papírová podoba: co si
 * objednal, kdy a s jakým termínem.
 *
 * NENÍ TO DOKLAD V ÚČETNÍM SMYSLU, proto tu nejsou částky, DPH ani dodavatel
 * s odběratelem ve dvou sloupcích. Je to potvrzení toho, co od nás klient
 * chce - a tomu odpovídá i sazba: hlavička, firma, datum a pak dvojice
 * popisek/hodnota pod sebou.
 */
export type ObjednavkaData = {
  /** Číslo do hlavičky, např. „OBJ-7K2M". */
  cislo: string;
  /** Firma, která objednávala. */
  firma: string;
  /** Kdo objednávku odeslal. */
  objednal?: string | null;
  datum: Date;
  nazev: string;
  radky: { popis: string; hodnota: string }[];
  /** Delší texty pod seznamem - poznámka klienta, úvod a závěr knihy. */
  bloky?: { popis: string; text: string }[];
  jazyk: 'cs' | 'en';
};

export function renderObjednavkaPdf(data: ObjednavkaData): Buffer {
  const pdf = new PdfWriter();
  const regularId = embedFont(pdf, FONT_REGULAR, 'LiberationSans');
  const boldId = embedFont(pdf, FONT_BOLD, 'LiberationSans-Bold');
  const logoId = embedImage(pdf, LOGO);
  const en = data.jazyk === 'en';

  const stranky: Kresba[] = [];
  let c = new Kresba(A4.h);
  stranky.push(c);

  /** Táž fialová hlavička jako u faktury, jen s jiným nadpisem. */
  const hlava = (k: Kresba, prvni: boolean) => {
    const vyska = prvni ? HLAVICKA_H : HLAVICKA_DALSI_H;
    k.fillRect(0, 0, A4.w, vyska, PURPLE);
    const logoV = prvni ? 28 : 20;
    k.image('ImLogo', LEFT, prvni ? 34 : 18, (logoV * LOGO.width) / LOGO.height, logoV);
    const nazev = en ? 'ORDER' : 'OBJEDNÁVKA';
    if (prvni) {
      k.fillRound(LEFT, 74, 40, 3, 1.5, 1.5, GREEN);
      vpravo(k, true, nazev, 10, RIGHT, 50, hex('#C9FFDF'));
      vpravo(k, true, data.cislo, 22, RIGHT, 82, BILA);
    } else {
      vpravo(k, true, `${nazev} ${data.cislo}`, 9, RIGHT, 36, hex('#C9FFDF'));
    }
    return vyska;
  };

  hlava(c, true);
  let y = HLAVICKA_H + 24;

  // Kdo a kdy objednával.
  popisek(c, en ? 'CUSTOMER' : 'OBJEDNAL', LEFT, y);
  popisek(c, en ? 'ORDERED ON' : 'DATUM OBJEDNÁVKY', STRED, y);
  let yl = y + 20;
  for (const radek of zalom(data.firma, SIRKA / 2 - 20, 12, true)) {
    c.text(FONT_BOLD, 'FB', radek, 12, LEFT, yl, INK);
    yl += 15;
  }
  if (data.objednal) {
    c.text(FONT_REGULAR, 'FR', data.objednal, 9.5, LEFT, yl, MUTED);
    yl += 13;
  }
  c.text(FONT_BOLD, 'FB', datum(data.datum, data.jazyk), 12, STRED, y + 20, INK);
  y = Math.max(yl, y + 35);

  // Název zakázky velkým písmem - je to to hlavní, co na objednávce je.
  y += 18;
  popisek(c, en ? 'PROJECT' : 'ZAKÁZKA', LEFT, y);
  y += 22;
  for (const radek of zalom(data.nazev, SIRKA, 16, true)) {
    c.text(FONT_BOLD, 'FB', radek, 16, LEFT, y, INK);
    y += 20;
  }

  /** Nová stránka, když se další blok nevejde. */
  const zalomStranku = () => {
    c = new Kresba(A4.h);
    stranky.push(c);
    hlava(c, false);
    return HLAVICKA_DALSI_H + 26;
  };

  // Dvojice popisek / hodnota pod sebou, hodnota vpravo.
  y += 14;
  const sirkaHodnoty = SIRKA - 170;
  for (const radek of data.radky) {
    const radkyHodnoty = zalom(radek.hodnota || '—', sirkaHodnoty, 10.5);
    const vyska = Math.max(RADEK_MIN_H, 10 + radkyHodnoty.length * 14);
    if (y + vyska > PATA_Y) y = zalomStranku();
    c.fillRect(LEFT, y, SIRKA, vyska, TINT);
    c.text(FONT_BOLD, 'FB', radek.popis, 9, LEFT + 12, y + 17, MUTED);
    let yh = y + 17;
    for (const r of radkyHodnoty) {
      c.text(FONT_REGULAR, 'FR', r, 10.5, LEFT + 170, yh, INK);
      yh += 14;
    }
    y += vyska + 4;
  }

  // Delší texty (poznámka, úvod a závěr knihy) - bez podbarvení, aby se četly.
  for (const blok of data.bloky ?? []) {
    const radky = zalom(blok.text, SIRKA, 10.5);
    if (y + 28 + radky.length * 14 > PATA_Y) y = zalomStranku();
    y += 18;
    popisek(c, blok.popis, LEFT, y);
    y += 18;
    for (const r of radky) {
      if (y > PATA_Y) y = zalomStranku();
      c.text(FONT_REGULAR, 'FR', r, 10.5, LEFT, y, INK);
      y += 14;
    }
  }

  stranky.forEach((stranka, i) => {
    stranka.line(LEFT, PATICKA_Y - 16, RIGHT, PATICKA_Y - 16, BORDER, 1);
    stranka.text(FONT_REGULAR, 'FR', 'MEDIA SPACE s.r.o.', 8.5, LEFT, PATICKA_Y, MUTED);
    vpravo(stranka, false, `${en ? 'Page' : 'Strana'} ${i + 1}/${stranky.length}`, 8.5, RIGHT, PATICKA_Y, MUTED);
  });

  const pagesId = pdf.reserve();
  const zdroje =
    `/Resources << /Font << /FR ${regularId} 0 R /FB ${boldId} 0 R >> ` +
    `/XObject << /ImLogo ${logoId} 0 R >> >>`;
  const ids = stranky.map((stranka) => {
    const contentId = pdf.addStream('/Filter /FlateDecode', deflateSync(stranka.toBuffer(), { level: 9 }));
    return pdf.add(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${f(A4.w)} ${f(A4.h)}] ${zdroje} ` +
        `/Contents ${contentId} 0 R >>`,
    );
  });
  pdf.fill(pagesId, `<< /Type /Pages /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}] /Count ${ids.length} >>`);

  const infoId = pdf.add(
    `<< /Title ${pdfText(`Objednávka ${data.cislo}`.replace(/[\r\n]+/g, ' '))} /Producer ${pdfText('MEDIA SPACE s.r.o.')} >>`,
  );
  const rootId = pdf.add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  return pdf.build(rootId, infoId);
}
