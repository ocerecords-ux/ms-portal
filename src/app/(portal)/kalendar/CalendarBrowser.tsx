'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { VyskytyHledani } from './VyskytyHledani';
import { PoradaForm } from './Porady';
import { Konflikty } from './Konflikty';
import { HistorieKalendare } from './HistorieKalendare';
import {
  BARVA_PORAD,
  type DruhPorady,
  BARVA_SCHUZEK,
  SOLO_PORADY,
  SOLO_SCHUZKY,
  platnyOdkaz,
  popisOpakovani,
  type PoradaVKalendari,
} from '@/lib/porady';
import { NAZVY_ZEMI, svatkyProDny, zemePodlePasma, type Svatek, type Zeme } from '@/lib/svatky';
import { OdberKalendare } from './OdberKalendare';
import { KALENDAR_MIMO, KALENDAR_PORADY, KALENDAR_SCHUZKY } from '@/lib/vychoziKalendare';
import { KresbaIkony, tridaBarvyIkony } from '@/lib/ikonyTypu';

/** Červený rámeček události, kde je režie na dálku (zadání 23. 9. 2026). */
const BARVA_REZIE = '#ef4444';

/** Mikrofon = natáčení, nůžky = střih. Ikony sedí v tlačítkách filtru druhu práce. */
function IkonaMikrofonu() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="6" y="1.5" width="4" height="8" rx="2" />
      <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0" />
      <path d="M8 12v2.5" />
    </svg>
  );
}

/** Klouzavý týden - dva překrývající se pásy, co se posouvají přes sebe. */
function IkonaKlouzani() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="1.5" y="3.5" width="8" height="5" rx="1.2" />
      <rect x="6.5" y="7.5" width="8" height="5" rx="1.2" />
    </svg>
  );
}

function IkonaNuzek() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="4" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <path d="M5.4 10.6 12.5 2" />
      <path d="M10.6 10.6 3.5 2" />
    </svg>
  );
}

/**
 * ČAS, KTERÝ SE ŘÍKÁ KLIENTOVI - z políčka „Od" v okně úpravy (11. 10. 2026).
 *
 * Počítá se rovnou z textu „11:30", ne z data: políčko drží STĚNOVÝ ČAS
 * studia, takže přičtení čtvrthodiny tu nemůže nic zkazit ani v Londýně.
 * Rozepsaný nebo prázdný čas vrátí `null` a řádek se zatím nevykreslí.
 */
function casKlientaZPole(od: string): string | null {
  const shoda = /^(\d{1,2}):(\d{2})$/.exec(od.trim());
  if (!shoda) return null;
  const minuty = Number(shoda[1]) * 60 + Number(shoda[2]) + REZERVA_KLIENTA_MIN;
  if (!Number.isFinite(minuty) || minuty >= 24 * 60) return null;
  const h = Math.floor(minuty / 60);
  const m = minuty % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
import { REZERVA_KLIENTA_MIN, casKlienta } from '@/lib/hosteNataceni';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BLOCK_KIND_LABELS,
  DRUHY_K_ZALOZENI,
  jeBezUdaju,
  CALENDAR_VIEWS,
  GRID_END_HOUR,
  GRID_SCROLL_TO_HOUR,
  GRID_START_HOUR,
  HOUR_PX,
  SLOT_STATE_LABELS,
  eventColors,
  formatDateTime,
  gridPosition,
  minutesInZone,
  minutesToTime,
  rozvrhniPrekryvy,
  utcParts,
  zonedToUtc,
  jePraceVeStudiu,
  bezPredponyZvukar,
  maHerce,
  ZADNE_STUDIO,
  SOLO_MIMO,
  SOLO_MOJE,
  SOLO_NATACENI,
  SOLO_STRIH,
  type CalendarView,
} from '@/lib/calendar';
import { VyberProjektu } from '@/app/(portal)/components/VyberProjektu';
import { CaraTed } from './CaraTed';
import { VyberPole } from '@/components/VyberPole';
import { DatumPole } from '@/components/DatumPole';
import {
  BARVA_NEPRITOMNOSTI,
  PASMO_NEPRITOMNOSTI,
  type NepritomnostVKalendari,
} from '@/lib/nepritomnost';
import {
  CipNepritomnosti,
  NepritomnostForm,
  PruhNepritomnosti,
  rozdelPoDnech,
  type Osoba,
} from './Nepritomnost';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { kodJazyka, type Jazyk } from '@/lib/jazyk';

/** Překladač z `usePreklad()` - do pomocných funkcí mimo komponentu. */
type Prekladac = (klic: string, hodnoty?: Record<string, string | number>) => string;

/**
 * Popisky druhů blokace a stavů termínů jsou v `lib/calendar` česky (berou si
 * je i e-maily a server). V rozhraní se překládají přes slovník; co v něm
 * ještě není, projde česky z původního seznamu.
 */
function podleKodu(t: Prekladac, predpona: string, kod: string, zaloha: string): string {
  const klic = `${predpona}${kod}`;
  const text = t(klic);
  return text === klic ? zaloha : text;
}

function nazevDruhu(t: Prekladac, kod: string): string {
  return podleKodu(t, 'kalendar.druh.', kod, BLOCK_KIND_LABELS[kod] ?? kod);
}

function nazevStavu(t: Prekladac, kod: string): string {
  return podleKodu(t, 'kalendar.stav.', kod, SLOT_STATE_LABELS[kod] ?? kod);
}

/** Názvy kalendářů, které nejsou studio - v lib jsou česky. */
function nazevMimo(t: Prekladac): string {
  return t('kalendar.kalendarMimo');
}
function nazevPorad(t: Prekladac): string {
  return t('kalendar.kalendarPorady');
}
function nazevSchuzek(t: Prekladac): string {
  return t('kalendar.kalendarSchuzky');
}

/**
 * Zkratka dne v týdnu (Po, Út… / Mon, Tue…). Natvrdo psaná pole názvů by se
 * musela překládat ručně - prohlížeč je zná sám.
 */
function zkratkaDne(jazyk: Jazyk, denVTydnu: number): string {
  // 2026-11-01 je neděle, takže index 0-6 sedí na getUTCDay().
  const d = new Date(Date.UTC(2026, 10, 1 + denVTydnu, 12));
  return new Intl.DateTimeFormat(kodJazyka(jazyk), { weekday: 'short', timeZone: 'UTC' }).format(d);
}

/**
 * Věta, ve které je pár slov tučně (pravidlo „věta je jeden klíč"): ve
 * slovníku je celá i se značkami, tady se jen rozseká a značky se vysází.
 */
function vetaSeZnackami(veta: string, znacky: Record<string, React.ReactNode>): React.ReactNode[] {
  return veta.split(/(\{[a-zA-Z]+\})/g).map((cast, i) => {
    const shoda = /^\{([a-zA-Z]+)\}$/.exec(cast);
    if (shoda && znacky[shoda[1]] !== undefined) return <span key={i}>{znacky[shoda[1]]}</span>;
    return <span key={i}>{cast}</span>;
  });
}

/** Položka rozbalovacího seznamu lidí a projektů. */
/**
 * STŘIH BEZ PROJEKTU (21. 9. 2026: „u střihu nevidíme název projektu").
 *
 * Střihy převzaté z Google kalendáře tam byly zapsané jen jako „Střih (TI)" -
 * projekt v nich nikdy nebyl, takže ho portál nemá odkud vzít a hádat ho
 * nebudeme. Bublina to aspoň řekne nahlas, ať to nevypadá jako chyba
 * zobrazení; dvojklik projekt doplní a seed ho už nepřepíše.
 */
function strihBezProjektu(e: CalendarEvent): boolean {
  return e.kind === 'BLOCK' && e.state === 'STRIH' && !e.udalost?.projectName;
}

export type Volba = {
  id: string;
  label: string;
  dokonceny?: boolean;
  nazev?: string;
  /** U zvukaře id studií, ve kterých točí (zadání 20. 9. 2026). */
  studia?: string[];
  /** „I zvukař" bez zaškrtnutých studií - nabízí se všude. */
  vsude?: boolean;
};

export type CalendarDay = {
  key: string;
  startIso: string;
  endIso: string;
  inMonth: boolean;
  byArrangement: boolean;
  openFrom: number | null;
  openTo: number | null;
};

export type CalendarEvent = {
  id: string;
  /** MIMO = kalendář Mimo studio na pár hodin (19. 9. 2026), PORADA = porada (21. 9. 2026). */
  kind: 'SLOT' | 'BLOCK' | 'MIMO' | 'PORADA';
  studioId: string;
  studioName: string;
  color: string;
  start: string;
  end: string;
  state: string;
  title: string;
  subtitle?: string;
  href?: string;
  /**
   * Rozepsané údaje ručně zapsané události - z nich se plní formulář při
   * úpravě (zadání 14. 9. 2026: „chybí mi možnost upravit událost").
   */
  udalost?: {
    caflouProjectId: string | null;
    projectName: string | null;
    actorUserId: string | null;
    actorName: string | null;
    zvukarUserId: string | null;
    zvukarName: string | null;
  };
  /** Záznam z kalendáře Mimo studio - z něj se plní jeho okno. */
  mimo?: NepritomnostVKalendari;
  /** Výskyt porady (21. 9. 2026) - z něj se plní její okno a detail. */
  porada?: PoradaVKalendari;
  /** Poznámka / vzkaz k události (19. 9. 2026). */
  poznamka?: string | null;
  /**
   * REŽIE ONLINE (zadání 23. 9. 2026: „na každou první frekvenci s každým
   * hercem se připojuju na online hovor jako režie"). Spočítané: první
   * natáčení daného herce na daném projektu. Ikona se kreslí podle tohohle.
   */
  rezie?: boolean;
  /**
   * Zvukař u té události stříhá externě (23. 9. 2026) - v bublině svítí
   * letadlo, ať je jasné, že ve studiu nesedí.
   */
  externi?: boolean;
  /** Ruční výjimka uložená u události: null = počítá se samo. */
  rezieRucne?: boolean | null;
  /**
   * REŽII SI DĚLÁ KLIENT (zadání 12. 10. 2026: „my bychom měli vidět
   * v kalendáři jako Režie: Veronika González"). Jméno toho, kdo na tuhle
   * frekvenci přijde režírovat od klienta; prázdné u všech ostatních.
   * U takové události nesvítí náš telefon na dálku - nejedeme tam.
   */
  rezieKlient?: string | null;
  /**
   * Firma projektu má režii klienta nastavenou na kartě - jméno toho člověka.
   * Podle tohohle se v úpravě události nabízí zaškrtávátko „Přijde režírovat";
   * `rezieKlient` výš říká, jestli na TUHLE frekvenci opravdu přijde.
   */
  rezieKlientFirmy?: string | null;
  /** Odkaz na videohovor studia (23. 9. 2026) - ikona režie je proklik. */
  hovorOdkaz?: string | null;
  /**
   * HOSTÉ NA NATÁČENÍ (9. 10. 2026: „potreboval bych to dostat do kalendare
   * k te udalosti. Ze se klient pripoji 11:45 a ty jejich maily z pozvanek").
   * Čas si detail spočítá přes casKlienta, ať je stejný jako v mailu.
   */
  hoste?: { jmeno: string | null; email: string; online: boolean }[];
};

/**
 * Termín z nabídky, který jde v kalendáři upravit - vybraný nebo potvrzený
 * (zadání 19. 9. 2026: „aby pak šly dvojklikem editovat… prostě všechno").
 */
function jeUpravitelnaFrekvence(e: CalendarEvent): boolean {
  return e.kind === 'SLOT' && (e.state === 'CONFIRMED' || e.state === 'SELECTED');
}

/** HH:MM v Praze - předvyplněný čas v okně Mimo studio. */
function casVPraze(iso: string): string {
  return new Intl.DateTimeFormat('cs-CZ', {
    timeZone: PASMO_NEPRITOMNOSTI,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

type Studio = { id: string; shortName: string; name: string; timezone: string; color: string };

/**
 * Kalendář studií. Kreslí celý den 0–24 (zprava uzivatele 9. 9. 2026) a umí
 * PROLNOUT víc studií najednou — každé má svou barvu a dá se vypnout.
 * Dvojklik do volného místa založí blokaci.
 */
export function CalendarBrowser({
  panely,
  studios,
  selectedStudioIds,
  timezone: pasmoStudiaVychozi,
  view,
  anchorIso,
  days,
  events,
  canManage,
  spravovanaStudia,
  projekty,
  herci,
  zvukari,
  nepritomnosti,
  ukazNepritomnost,
  porady,
  ukazPorady,
  puvodniPorady,
  schuzky,
  ukazSchuzky,
  puvodniSchuzky,
  vychoziUlozeno,
  vychoziKalendare,
  vychoziPohled,
  vychoziKlouzavy,
  vychoziSolo,
  muzeSchuzky,
  puvodniStudioIds,
  puvodniNepritomnost,
  solo,
  klouzavy,
  ja,
  lidiTymu,
}: {
  studios: Studio[];
  selectedStudioIds: string[];
  timezone: string;
  view: CalendarView;
  /**
   * KLOUZAVÝ TÝDEN (zadání 19. 11. 2026: „abych při scrolování dokázal
   * zastavit obrazovku, aby se mi prolínaly týdny. Čtvrtek 19. 11. a zároveň
   * bych viděl část dalšího týdne do středy 25. 11.").
   *
   * Vypnuto (výchozí): týden začíná v pondělí a roluje se po celých týdnech.
   * Zapnuto: týden začíná tím dnem, na kterém zrovna stojíš, a posouvá se
   * po jednom dni - takže přes přelom týdne je vidět plynule.
   */
  klouzavy: boolean;
  anchorIso: string;
  days: CalendarDay[];
  /**
   * Tři období vedle sebe (předchozí, zobrazené, následující) - kalendář se
   * roluje jako jeden dlouhý pás (zadání 20. 9. 2026).
   */
  panely: { klic: string; days: CalendarDay[] }[];
  events: CalendarEvent[];
  canManage: boolean;
  /**
   * Vedoucí pobočky (22. 9. 2026) upravuje jen svá studia - tady jejich id.
   * null = všechna (produkce, Žůžo-labůžo).
   */
  spravovanaStudia: string[] | null;
  /** Nabídka do ručně zapsané události (zadání 14. 9. 2026). */
  projekty: Volba[];
  herci: Volba[];
  zvukari: Volba[];
  /** Kalendář dovolených a nepřítomnosti (zadání 19. 9. 2026). */
  nepritomnosti: NepritomnostVKalendari[];
  ukazNepritomnost: boolean;
  /**
   * PORADY (zadání 21. 9. 2026) - jen ty, na které je přihlášený pozvaný.
   * `puvodniPorady` je zaškrtnutí v adrese (jako `puvodniNepritomnost`).
   */
  porady: PoradaVKalendari[];
  ukazPorady: boolean;
  puvodniPorady: boolean;
  /**
   * DALŠÍ SCHŮZKY (zadání 23. 9. 2026) - stejný kalendář jako Porady, jen
   * tyrkysový. Od 8. 10. 2026 v něm každý vidí JEN SVÉ schůzky, takže štítek
   * dostane každý. `muzeSchuzky` už říká jen to, jestli je smí ZAKLÁDAT
   * a MĚNIT - to zůstává produkci.
   */
  schuzky: PoradaVKalendari[];
  ukazSchuzky: boolean;
  puvodniSchuzky: boolean;
  /**
   * Má člověk uložené vlastní výchozí zapnutí kalendářů? (zadání Helči,
   * 15. 10. 2026.) Podle toho se u tlačítka nabídne i zrušení.
   */
  vychoziUlozeno: boolean;
  /** Co přesně má uložené - podle toho se pozná, jestli hvězdička sedí. */
  vychoziKalendare: string[];
  /**
   * A CELÝ POHLED K TOMU (zadání 30. 11. 2026: „ať tou hvězdičkou v kalendáři
   * bere ohled na všechna nastavení i na filtry atd"). Pohled, klouzavý týden
   * a filtr - datum se schválně neukládá, kalendář se otevírá na dnešku.
   */
  vychoziPohled: string | null;
  vychoziKlouzavy: boolean;
  vychoziSolo: string | null;
  muzeSchuzky: boolean;
  /**
   * SOLO REŽIM (zadání 20. 9. 2026: „ať to funguje jako prozatímní sólo
   * funkce. Když kliknu znova, tak se vrátí původní zaškrtnutí kalendářů,
   * tak jak to bylo před kliknutím").
   *
   * Původní zaškrtnutí zůstává v adrese (`studia`, `nepritomnost`), sólo je
   * jen `solo=<studio|mimo>` navíc. Odebráním `solo` se výběr vrátí přesně
   * do stavu před kliknutím - i po obnovení stránky nebo z odkazu.
   */
  puvodniStudioIds: string[];
  puvodniNepritomnost: boolean;
  solo: string;
  ja: Osoba;
  /** Lidé z týmu - výběr osoby v okně Mimo studio. */
  lidiTymu: Osoba[];
}) {
  const router = useRouter();
  const t = usePreklad();
  const jazyk = useJazyk();

  /**
   * V JAKÉM PÁSMU SE ČASY UKAZUJÍ (zadání 28. 9. 2026: „ještě udělej, ať se
   * můžu přepínat mezi časovými pásmy").
   *
   * Výchozí je pásmo studia - devátá u brněnské frekvence je devátá v Brně,
   * ať se na to člověk dívá odkudkoliv. Kdo sedí v Londýně, si ale může
   * přepnout na svoje a číst kalendář v čase, ve kterém zrovna žije.
   *
   * MĚNÍ SE JEN ZOBRAZENÍ, NIC SE JINAK NEPŘEPOČÍTÁVÁ. Když se událost
   * zakládá, bere si okno pásmo vybraného STUDIA (pasmoStudia v UdalostForm),
   * takže se do databáze uloží pořád ten správný okamžik. Klik do mřížky
   * spočítá okamžik z toho, co člověk vidí - klik na 9:00 v londýnském
   * pohledu je devátá londýnská, a formulář ji pak ukáže jako desátou
   * brněnskou. To je správně, ne chyba.
   *
   * Volba se pamatuje v prohlížeči; popisek vždycky říká, které pásmo to je,
   * takže se nedá splést ani po týdnu.
   */
  const [pasmoZobrazeni, setPasmoZobrazeni] = useState(pasmoStudiaVychozi);
  /**
   * Bez vlastní volby jede pásmo za STUDIEM, i když se výběr studií změní
   * (oprava 1. 10. 2026). Dřív se uložená hodnota brala jen při prvním
   * vykreslení: kdo si otevřel londýnský kalendář a pak se vrátil na všechna
   * studia, zůstal v londýnském pásmu, aniž by si ho kdy vybral - a mřížka
   * pak byla v pražských dnech, ale čtená v Londýně.
   */
  useEffect(() => {
    try {
      const ulozene = window.localStorage.getItem(KLIC_PASMA);
      if (ulozene && jePlatnePasmo(ulozene)) {
        setPasmoZobrazeni(ulozene);
        return;
      }
    } catch {
      /* Soukromé okno nebo zakázané úložiště - jede se v pásmu studia. */
    }
    setPasmoZobrazeni(pasmoStudiaVychozi);
  }, [pasmoStudiaVychozi]);
  const zmenPasmo = (nove: string) => {
    setPasmoZobrazeni(nove);
    try {
      if (nove === pasmoStudiaVychozi) window.localStorage.removeItem(KLIC_PASMA);
      else window.localStorage.setItem(KLIC_PASMA, nove);
    } catch {
      /* Nepodařilo se zapamatovat - na zobrazení to nic nemění. */
    }
  };
  /** Odsud dál je `timezone` to, v čem se KRESLÍ ČASY. */
  const timezone = pasmoZobrazeni;
  /**
   * PÁSMO SLOUPCŮ (oprava 1. 10. 2026: „všechny jsou o den posunuté, jen
   * Londýn je správně").
   *
   * Dny mřížky posílá server a jejich hranice jsou v pásmu prvního vybraného
   * studia. Přepínač pásma mění JEN ČASY, ne hranice dnů — proto se dny
   * (dnešek, přiřazení událostí do sloupců) počítají dál v tomhle pásmu.
   *
   * Do téhle opravy se v pásmu zobrazení počítaly i dny: popisek sloupce se
   * skládal z půlnoci dne v pásmu STUDIA, ale formátoval se v pásmu
   * ZOBRAZENÍ. Kdo si přepnul na Londýn — tedy na pásmo pozadu za pražským —
   * dostal z půlnoci 1. 10. jedenáctou večer 30. 9. a celý kalendář měl
   * popisky o den vedle. Popisky se proto skládají rovnou z klíče sloupce,
   * viz poledneDne.
   */
  const pasmoMrizky = pasmoStudiaVychozi;

  /**
   * TELEFON NA ŠÍŘKU = JEN MŘÍŽKA (zadání 21. 9. 2026: „když jsem na stránce
   * kalendář a otočím mobil na šířku, tak se mi zobrazí na fullscreen
   * a zobrazí se jen mřížka kalendáře"). Stránka si tu značku dá na <html>
   * a zbytek obstará CSS v globals.css (media query na šířku a nízkou
   * výšku) - lišta, ovládání a panely zmizí, mřížka dostane celou výšku.
   * Po odchodu z kalendáře se značka zase sundá.
   */
  useEffect(() => {
    document.documentElement.dataset.kalendar = '1';
    return () => {
      delete document.documentElement.dataset.kalendar;
    };
  }, []);

  /**
   * KALENDÁŘ SE AKTUALIZUJE SÁM (zadání 21. 9. 2026: „aby se aktualizoval
   * kalendář sám, když mám otevřený prohlížeč nebo aplikaci, co nejdříve").
   *
   * Každých pár vteřin se zeptá /api/kalendar/zmena na krátký otisk dat. Když
   * se od minula liší (někdo jiný zapsal, přesunul nebo smazal událost), stáhne
   * kalendář znovu - `router.refresh()` vymění jen data, rozepsaný formulář ani
   * posunutý pás se nezavřou. Ve skryté záložce se neptá vůbec; po návratu do
   * okna (nebo do aplikace v telefonu) se zeptá hned.
   */
  useEffect(() => {
    const INTERVAL_MS = 8000;
    let posledni: string | null = null;
    let bezi = false;
    const zkontroluj = async () => {
      if (bezi || document.visibilityState !== 'visible') return;
      bezi = true;
      try {
        const res = await fetch('/api/kalendar/zmena', { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        const otisk: string | null = data?.otisk ?? null;
        if (otisk) {
          if (posledni !== null && otisk !== posledni) router.refresh();
          posledni = otisk;
        }
      } catch {
        // Bez sítě se prostě zkusí příště.
      } finally {
        bezi = false;
      }
    };
    void zkontroluj();
    const casovac = window.setInterval(() => void zkontroluj(), INTERVAL_MS);
    const naNavrat = () => {
      if (document.visibilityState === 'visible') void zkontroluj();
    };
    document.addEventListener('visibilitychange', naNavrat);
    window.addEventListener('focus', naNavrat);
    return () => {
      window.clearInterval(casovac);
      document.removeEventListener('visibilitychange', naNavrat);
      window.removeEventListener('focus', naNavrat);
    };
  }, [router]);
  /** Otevřené okno Mimo studio: nová událost, nebo úprava. */
  const [oknoNepritomnosti, setOknoNepritomnosti] = useState<{
    upravovana: NepritomnostVKalendari | null;
    den: string;
    celyDen?: boolean;
    casOd?: string;
    casDo?: string;
  } | null>(null);
  /** Otevřené okno porady: nová, nebo úprava (21. 9. 2026). */
  const [oknoPorady, setOknoPorady] = useState<{
    upravovana: PoradaVKalendari | null;
    den: string;
    casOd?: string;
    casDo?: string;
    /** Do kterého kalendáře nová událost patří (23. 9. 2026). */
    druh?: DruhPorady;
  } | null>(null);
  const [hledani, setHledani] = useState('');

  /**
   * VÝCHOZÍ ZAPNUTÍ KALENDÁŘŮ (zadání Helči, 15. 10. 2026: „prosím o možnost
   * nastavit si výchozí zapnutí kalendářů. Abych měla, když zapnu kalendář,
   * defaultně zapnuté Brno I, Brno II, Praha").
   *
   * Ukládá se ZAŠKRTNUTÍ, ne sólo: sólo je ze své podstaty dočasné a člověk,
   * který si zrovna prohlíží jedno studio, si tím nechce přepsat nastavení.
   * Proto `puvodniStudioIds` a původní zaškrtnutí ostatních kalendářů.
   */
  const [vychoziUklada, setVychoziUklada] = useState(false);
  const [vychoziHotovo, setVychoziHotovo] = useState<'ulozeno' | 'zruseno' | 'chyba' | null>(null);
  const [vychoziJe, setVychoziJe] = useState(vychoziUlozeno);
  const [vychoziSada, setVychoziSada] = useState<string[]>(vychoziKalendare);
  /**
   * A CELÝ POHLED K TOMU (30. 11. 2026). Hvězdička si pamatuje, v jakém
   * pohledu a s jakým filtrem byl člověk, ne jen které kalendáře svítily.
   */
  const [vychoziStav, setVychoziStav] = useState({
    pohled: vychoziPohled,
    klouzavy: vychoziKlouzavy,
    solo: vychoziSolo,
  });

  /** Co by se uložilo: zaškrtnutí, ne sólo (to je ze své podstaty dočasné). */
  const vychoziTed = useMemo(
    () => [
      ...puvodniStudioIds,
      ...(puvodniNepritomnost ? [KALENDAR_MIMO] : []),
      ...(puvodniPorady ? [KALENDAR_PORADY] : []),
      ...(puvodniSchuzky ? [KALENDAR_SCHUZKY] : []),
    ],
    [puvodniStudioIds, puvodniNepritomnost, puvodniPorady, puvodniSchuzky],
  );

  /**
   * Sedí hvězdička s tím, co je teď rozsvícené? Plná hvězdička znamená
   * „přesně tohle mám uložené" - a jen tehdy ji druhý klik zruší. Když si
   * člověk výběr mezitím změnil, hvězdička zhasne a klikem se uloží nový
   * stav; jinak by se mu nastavení omylem smazalo místo přepsání.
   */
  const vychoziSedi = useMemo(() => {
    if (!vychoziJe) return false;
    if (vychoziSada.length !== vychoziTed.length) return false;
    const ulozene = new Set(vychoziSada);
    if (!vychoziTed.every((k) => ulozene.has(k))) return false;
    // Od 30. 11. 2026 musí sedět i pohled, klouzavý týden a filtr - jinak by
    // plná hvězdička slibovala něco, co se po otevření kalendáře nestane.
    if ((vychoziStav.pohled ?? '') !== view) return false;
    if (Boolean(vychoziStav.klouzavy) !== klouzavy) return false;
    return (vychoziStav.solo ?? '') === (solo ?? '');
  }, [vychoziJe, vychoziSada, vychoziTed, vychoziStav, view, klouzavy, solo]);

  // Potvrzení samo zmizí, ať v řadě štítků nezůstane viset text.
  useEffect(() => {
    if (!vychoziHotovo) return;
    const casovac = window.setTimeout(() => setVychoziHotovo(null), 4000);
    return () => window.clearTimeout(casovac);
  }, [vychoziHotovo]);

  async function ulozVychozi() {
    const kalendare = vychoziTed;
    // Datum se schválně neukládá - kalendář se otevírá na dnešku, ne na dni,
    // kdy si to člověk uložil.
    const stav = { pohled: view, klouzavy, solo: solo || null };
    setVychoziUklada(true);
    setVychoziHotovo(null);
    try {
      const res = await fetch('/api/kalendar/vychozi', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kalendare, ...stav }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setVychoziJe(true);
      setVychoziSada(kalendare);
      setVychoziStav(stav);
      setVychoziHotovo('ulozeno');
    } catch {
      setVychoziHotovo('chyba');
    } finally {
      setVychoziUklada(false);
    }
  }

  async function zrusVychozi() {
    setVychoziUklada(true);
    setVychoziHotovo(null);
    try {
      const res = await fetch('/api/kalendar/vychozi', { method: 'DELETE' });
      if (!res.ok) throw new Error(String(res.status));
      setVychoziJe(false);
      setVychoziSada([]);
      setVychoziStav({ pohled: null, klouzavy: false, solo: null });
      setVychoziHotovo('zruseno');
    } catch {
      setVychoziHotovo('chyba');
    } finally {
      setVychoziUklada(false);
    }
  }
  /**
   * CELÁ OBRAZOVKA (zadání 25. 9. 2026: „udělej v kalendáři v prohlížeči
   * nějakou ikonku pro full screen mód").
   *
   * Roztáhne se jen kalendář, ne celé okno prohlížeče: horní lišta portálu
   * ani panely po stranách u plánování nepomáhají a týden se pak vejde celý.
   * Escape (prohlížeč) i druhé klepnutí režim ukončí.
   */
  const sekceRef = useRef<HTMLElement | null>(null);
  const [naCeleObrazovce, setNaCeleObrazovce] = useState(false);
  useEffect(() => {
    // Z celé obrazovky se dá odejít i Escapem nebo lištou prohlížeče -
    // ikona to musí poznat, ne jen svoje vlastní klepnutí.
    const zmena = () => setNaCeleObrazovce(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', zmena);
    return () => document.removeEventListener('fullscreenchange', zmena);
  }, []);
  /** Seznam výskytů v celém kalendáři (20. 9. 2026) - dá se zavřít křížkem. */
  const [seznamVyskytu, setSeznamVyskytu] = useState(true);
  const [detail, setDetail] = useState<CalendarEvent | null>(null);
  /** Kde na obrazovce je bublina, ze ktere detail vystoupi (20. 9. 2026). */
  const [kotvaDetailu, setKotvaDetailu] = useState<Kotva | null>(null);
  const [novaBlokace, setNovaBlokace] = useState<{ studioId: string; start: string; end: string } | null>(null);
  /** Událost otevřená k úpravě (zadání 14. 9. 2026). */
  const [upravovana, setUpravovana] = useState<CalendarEvent | null>(null);

  /**
   * DVOJKLIK NA UDÁLOST OTEVŘE ÚPRAVU (zadání 19. 9. 2026: „ať tím dvojklikem
   * se mi otevře okno pro úpravy události stejně, jako když zakládám
   * událost").
   *
   * Je to totéž okno jako u nové události, jen předvyplněné - stejně jako
   * tlačítko Upravit v detailu. Upravit smí jen ten, kdo kalendář spravuje.
   * Od 19. 9. 2026 jde upravit i potvrzená frekvence z nabídky (studio, čas,
   * zvukař, poznámka, případně předělat na střih) - herec o změně dostane
   * oznámení.
   *
   * JEDEN KLIK POČKÁ ČTVRT VTEŘINY. Dvojklik začíná obyčejným klikem, a ten
   * otevírá detail - bez čekání by na okamžik vyskočil detail a hned ho
   * překrylo okno úprav. Čeká se jen u událostí, které jdou upravit; u
   * ostatních se detail otevře hned, protože tam dvojklik nic nedělá.
   */
  const casovacDetailu = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Poradu vidí jen účastníci - a každý účastník ji smí upravit (21. 9. 2026).
  const smiStudio = (studioId: string | null | undefined) =>
    canManage && (spravovanaStudia === null || (Boolean(studioId) && spravovanaStudia.includes(studioId as string)));
  const lzeUpravit = (e: CalendarEvent) =>
    e.kind === 'PORADA' || (smiStudio(e.studioId) && (e.kind === 'BLOCK' || jeUpravitelnaFrekvence(e)));
  /** Studia, do kterých přihlášený smí zapisovat - nabídka ve formuláři. */
  const mojeStudia = spravovanaStudia === null ? studios : studios.filter((s) => spravovanaStudia.includes(s.id));

  function klikNaUdalost(e: CalendarEvent, kotva?: Kotva) {
    const otevri = () => {
      setKotvaDetailu(kotva ?? null);
      setDetail(e);
    };
    // Mimo studio nemá detail s tlačítky - klik rovnou otevře úpravu, stejně
    // jako u celodenního štítku. Cizí záznam ukáže jen detail ke čtení.
    if (e.kind === 'MIMO' && e.mimo) {
      if (e.mimo.muzeUpravit) setOknoNepritomnosti({ upravovana: e.mimo, den: e.start });
      else otevri();
      return;
    }
    if (!lzeUpravit(e)) {
      otevri();
      return;
    }
    if (casovacDetailu.current) clearTimeout(casovacDetailu.current);
    casovacDetailu.current = setTimeout(() => {
      casovacDetailu.current = null;
      otevri();
    }, 230);
  }

  function dvojklikNaUdalost(e: CalendarEvent) {
    if (e.kind === 'MIMO') return; // uz ji otevrel prvni klik
    if (!lzeUpravit(e)) {
      // CIZÍ UDÁLOST NESMÍ ZABLOKOVAT ZÁPIS (22. 9. 2026: „Tomášovi nejde
      // přidávat události do kalendáře mimo studio"). Když je den plný
      // střihů, nebylo kam dvojkliknout - dvojklik na událost, kterou
      // člověk upravit nesmí, proto založí novou ve stejném čase.
      setDetail(null);
      const den = new Intl.DateTimeFormat('en-CA', { timeZone: pasmoMrizky }).format(new Date(e.start));
      novaVMrizce(den, minutesInZone(new Date(e.start), timezone));
      return;
    }
    if (casovacDetailu.current) {
      clearTimeout(casovacDetailu.current);
      casovacDetailu.current = null;
    }
    setDetail(null);
    if (e.kind === 'PORADA' && e.porada) {
      setOknoPorady({ upravovana: e.porada, den: e.porada.den });
      return;
    }
    setNovaBlokace(null);
    setUpravovana(e);
  }

  useEffect(
    () => () => {
      if (casovacDetailu.current) clearTimeout(casovacDetailu.current);
    },
    [],
  );

  /**
   * Mimo studio na pár hodin se kreslí v hodinové mřížce jako každá jiná
   * událost (upřesnění 19. 9. 2026: „chovat by se to mělo stejně jako ostatní
   * kalendáře"). Celodenní jsou v pruhu nad ní.
   */
  const udalostiMimo = useMemo<CalendarEvent[]>(
    () =>
      nepritomnosti
        .filter((n) => !n.celyDen)
        .map((n) => ({
          id: `mimo-${n.id}`,
          kind: 'MIMO' as const,
          studioId: '',
          studioName: nazevMimo(t),
          color: BARVA_NEPRITOMNOSTI,
          start: n.start,
          end: n.end,
          state: 'MIMO',
          title: n.poznamka ? `${n.jmeno}\n${n.poznamka}` : n.jmeno,
          subtitle: nazevMimo(t),
          mimo: n,
        })),
    [nepritomnosti, t],
  );

  /** Výskyty porad jako události mřížky (21. 9. 2026). */
  const udalostiPorad = useMemo<CalendarEvent[]>(
    () =>
      porady.map((p) => ({
        id: `porada-${p.id}`,
        kind: 'PORADA' as const,
        studioId: '',
        studioName: nazevPorad(t),
        color: BARVA_PORAD,
        start: p.start,
        end: p.end,
        state: 'PORADA',
        // Druhý řádek jsou účastníci - u porady to je to „kdo s kým".
        title: `${p.nazev}\n${p.ucastnici.map((u) => u.label).join(', ')}`,
        subtitle: nazevPorad(t),
        poznamka: p.poznamka,
        porada: p,
      })),
    [porady, t],
  );

  /** Výskyty Dalších schůzek - tentýž typ události, jiná barva a štítek. */
  const udalostiSchuzek = useMemo<CalendarEvent[]>(
    () =>
      schuzky.map((p) => ({
        id: `schuzka-${p.id}`,
        kind: 'PORADA' as const,
        studioId: '',
        studioName: nazevSchuzek(t),
        color: BARVA_SCHUZEK,
        start: p.start,
        end: p.end,
        state: 'PORADA',
        title: `${p.nazev}\n${p.ucastnici.map((u) => u.label).join(', ')}`,
        subtitle: nazevSchuzek(t),
        poznamka: p.poznamka,
        porada: p,
      })),
    [schuzky, t],
  );

  const viditelne = useMemo(() => {
    const dotaz = hledani.trim().toLowerCase();
    return [...events, ...udalostiMimo, ...udalostiPorad, ...udalostiSchuzek].filter((e) => {
      if (dotaz && !e.title.toLowerCase().includes(dotaz)) return false;
      return true;
    });
  }, [events, udalostiMimo, udalostiPorad, udalostiSchuzek, hledani]);

  /**
   * Otevřené okno zavře Escape a stránka pod ním se nesmí rolovat - jinak
   * se při kolečku myši posouvá kalendář za oknem místo obsahu okna.
   */
  const oknoOtevrene = Boolean(novaBlokace || upravovana || oknoNepritomnosti || oknoPorady);
  useEffect(() => {
    if (!oknoOtevrene) return;
    function naKlavesu(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setNovaBlokace(null);
      setUpravovana(null);
      setOknoNepritomnosti(null);
      setOknoPorady(null);
    }
    const puvodni = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', naKlavesu);
    return () => {
      document.body.style.overflow = puvodni;
      document.removeEventListener('keydown', naKlavesu);
    };
  }, [oknoOtevrene]);

  /**
   * Všechny dny pásu (tři období za sebou, bez opakování). Měsíční pásy se
   * na krajích překrývají, tak se stejný den nesmí objevit dvakrát.
   */
  const dnyPasu = useMemo(() => {
    const mapa = new Map<string, CalendarDay>();
    for (const p of panely) for (const d of p.days) if (!mapa.has(d.key)) mapa.set(d.key, d);
    return Array.from(mapa.values()).sort((a, b) => (a.key < b.key ? -1 : 1));
  }, [panely]);

  /** Události rozdělené po dnech — klíčem je den v pásmu studia. */
  const podleDnu = useMemo(() => {
    const mapa = new Map<string, CalendarEvent[]>();
    for (const den of dnyPasu) mapa.set(den.key, []);
    // Den události = její začátek v pásmu studia. en-CA píše datum jako
    // 2026-09-20, tedy přesně v podobě klíče dne.
    const naDen = new Intl.DateTimeFormat('en-CA', {
      // Sloupec je den v pásmu mřížky, ne v pásmu zobrazení (1. 10. 2026).
      timeZone: pasmoMrizky,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    for (const e of viditelne) mapa.get(naDen.format(new Date(e.start)))?.push(e);
    return mapa;
  }, [dnyPasu, viditelne, pasmoMrizky]);

  /**
   * STÁTNÍ SVÁTKY U DNŮ (28. 9. 2026). Země se bere z pásma zobrazených studií
   * - české kalendáře mají české svátky, londýnský britské. Když jsou vidět
   * obě země naráz, ukážou se oba svátky a v bublině se u nich píše země.
   */
  const zemeVKalendari = useMemo(() => {
    const vybrana = selectedStudioIds.length
      ? studios.filter((s) => selectedStudioIds.includes(s.id))
      : studios;
    return Array.from(new Set((vybrana.length ? vybrana : studios).map((s) => zemePodlePasma(s.timezone))));
  }, [studios, selectedStudioIds]);

  const svatkyPodleDnu = useMemo(
    () => svatkyProDny(dnyPasu.map((d) => d.key), zemeVKalendari),
    [dnyPasu, zemeVKalendari],
  );

  /** Dovolené rozdělené po dnech - vícedenní se ukáže v každém dni. */
  const nepritomnostPodleDnu = useMemo(() => rozdelPoDnech(dnyPasu, nepritomnosti), [dnyPasu, nepritomnosti]);
  /** Do pruhu nad mřížkou jen celodenní - ty na čas jsou v mřížce. */
  const celodenniPodleDnu = useMemo(
    () => rozdelPoDnech(dnyPasu, nepritomnosti, true),
    [dnyPasu, nepritomnosti],
  );

  /**
   * DVOJKLIK DO KALENDÁŘE (upřesnění 19. 9. 2026: „přidám dvojklikem. Akorát
   * rozdíl je v tom, že přidávat můžou všichni").
   *
   * Kdo spravuje studia, dostane okno události jako dřív - a v něm si místo
   * studia vybere kalendář Mimo studio. Ostatní (zvukař) do studií nepíšou,
   * takže jim dvojklik otevře rovnou Mimo studio.
   */
  function novaVMrizce(denKey: string, minuty: number) {
    const [y, m, d] = denKey.split('-').map(Number);
    // Zaokrouhli na celou hodinu - je to jen návrh, čas od-do se pak dopíše
    // ve formuláři (zadání 14. 9. 2026).
    const od = Math.floor(minuty / 60) * 60;
    const start = zonedToUtc(y, m, d, od, timezone).toISOString();
    const end = zonedToUtc(y, m, d, Math.min(24 * 60, od + 60), timezone).toISOString();
    // Svítí jen Porady (nebo Schůzky) - dvojklik zakládá rovnou tam.
    if (solo === SOLO_PORADY || solo === SOLO_SCHUZKY) {
      setOknoPorady({
        upravovana: null,
        den: denKey,
        casOd: casVPraze(start),
        casDo: casVPraze(end),
        druh: solo === SOLO_SCHUZKY ? 'SCHUZKA' : 'PORADA',
      });
      return;
    }
    if (canManage && mojeStudia.length > 0) {
      // Kdyz jsou studia zhasnuta (svitilo jen Mimo studio), nova udalost
      // spadne do prvniho studia - v okne se da prepnout. Vedouci pobocky
      // dostane jen sva studia (22. 9. 2026).
      const vybrane = selectedStudioIds.find((id) => mojeStudia.some((s) => s.id === id));
      setNovaBlokace({ studioId: vybrane ?? mojeStudia[0].id, start, end });
      return;
    }
    setOknoNepritomnosti({
      upravovana: null,
      den: denKey,
      celyDen: false,
      casOd: casVPraze(start),
      casDo: casVPraze(end),
    });
  }

  /** Dvojklik na den v měsíci - bez času, takže u Mimo studio celý den. */
  function novaVMesici(denKey: string) {
    if (canManage && mojeStudia.length > 0) {
      novaVMrizce(denKey, 9 * 60);
      return;
    }
    setOknoNepritomnosti({ upravovana: null, den: denKey, celyDen: true });
  }

  /**
   * Adresa kalendáře. `studia` a `nepritomnost` drží PŮVODNÍ zaškrtnutí i
   * během sóla - proto se dá sólo kdykoli sundat a výběr se vrátí.
   */
  function adresa(zmeny: Record<string, string>) {
    const params = new URLSearchParams({
      // Prázdný seznam v adrese znamená „všechna studia", takže vypnutá
      // studia se musí napsat značkou (20. 9. 2026).
      studia: puvodniStudioIds.length > 0 ? puvodniStudioIds.join(',') : ZADNE_STUDIO,
      pohled: view,
      datum: anchorIso,
      nepritomnost: puvodniNepritomnost ? '1' : '0',
      porady: puvodniPorady ? '1' : '0',
      schuzky: puvodniSchuzky ? '1' : '0',
      solo,
      klouzavy: klouzavy ? '1' : '0',
      ...zmeny,
    });
    if (!params.get('solo')) params.delete('solo');
    // Výchozí stav se do adresy nepíše - odkaz na kalendář má zůstat krátký.
    if (params.get('klouzavy') !== '1') params.delete('klouzavy');
    return `/kalendar?${params.toString()}`;
  }

  function prejdi(zmeny: Record<string, string>) {
    router.push(adresa(zmeny));
  }

  /**
   * NA DNEŠEK (zadání 25. 11. 2026: „dejme do kalendáře nějakou ikonu, kdy se
   * naroluju na aktuální datum po stisknutí").
   *
   * Dvě věci naráz: přepnout rozsah na dnešek (když je člověk jinde v čase)
   * a NAROLOVAT na něj. Samotné přepnutí nestačilo - kdo už dnešní týden
   * otevřený má, tomu se při stisku do teď nestalo nic a dnešek mu zůstal
   * mimo obrazovku.
   *
   * Cílem je čára „teď" (CaraTed): je jen v dnešním sloupci a sedí na
   * aktuální hodině, takže `scrollIntoView` srovná mřížku vodorovně i svisle
   * jedním krokem, včetně vnořených posuvníků. V měsíci žádná není, tam se
   * jde na dnešní buňku.
   *
   * Dva pokusy schválně: po `router.push` se mřížka překresluje a první
   * pokus může sáhnout ještě do té staré. Když ji najde hned, druhý pokus
   * ji jen srovná na tomtéž místě.
   */
  function naDnesek() {
    const dnes = new Intl.DateTimeFormat('en-CA', { timeZone: pasmoMrizky }).format(new Date());
    // Dřív se tu bralo `toISOString()`, což je UTC - po půlnoci v Praze to
    // skočilo na včerejšek.
    prejdi({ datum: dnes });
    const naroluj = () => {
      const cil =
        document.querySelector('[data-kal-ted]') ?? document.querySelector('[data-kal-dnes]');
      cil?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      return Boolean(cil);
    };
    window.setTimeout(naroluj, 120);
    window.setTimeout(naroluj, 600);
  }

  /** Datum o `smer` dopředu nebo dozadu podle zvoleného pohledu. */
  function datumPosunu(smer: -1 | 1): string {
    const d = new Date(`${anchorIso}T12:00:00.000Z`);
    if (view === 'den') d.setUTCDate(d.getUTCDate() + smer);
    // V klouzavém týdnu se posouvá po jednom dni - o to tu jde.
    // Klouzavý pás drží tři týdny, takže šipka listuje o tři týdny; jemný
    // posun po dnech obstará rolování uvnitř mřížky.
    else if (view === 'tyden') d.setUTCDate(d.getUTCDate() + (klouzavy ? 21 : 7) * smer);
    else d.setUTCMonth(d.getUTCMonth() + smer);
    return d.toISOString().slice(0, 10);
  }

  /**
   * Kulička u štítku: zapnutí a vypnutí kalendáře vedle ostatních. Sólo tím
   * končí - kdo sahá na zaškrtnutí, chce zpátky svůj výběr. Poslední zapnutý
   * kalendář se vypnout nedá, prázdná mřížka nikomu nepomůže.
   */
  function prepniStudio(id: string) {
    const dalsi = puvodniStudioIds.includes(id)
      ? puvodniStudioIds.filter((x) => x !== id)
      : [...puvodniStudioIds, id];
    if (dalsi.length === 0 && !puvodniNepritomnost && !puvodniPorady) return;
    prejdi({ studia: dalsi.length > 0 ? dalsi.join(',') : ZADNE_STUDIO, solo: '' });
  }

  /** Kulička u Mimo studio - stejné pravidlo jako u studií. */
  function prepniMimoStudio() {
    if (puvodniNepritomnost && puvodniStudioIds.length === 0 && !puvodniPorady) return;
    prejdi({ nepritomnost: puvodniNepritomnost ? '0' : '1', solo: '' });
  }

  /** Kulička u Porad (21. 9. 2026) - stejné pravidlo jako u ostatních. */
  function prepniPorady() {
    if (puvodniPorady && puvodniStudioIds.length === 0 && !puvodniNepritomnost && !puvodniSchuzky) return;
    prejdi({ porady: puvodniPorady ? '0' : '1', solo: '' });
  }

  function prepniSchuzky() {
    if (puvodniSchuzky && puvodniStudioIds.length === 0 && !puvodniNepritomnost && !puvodniPorady) return;
    prejdi({ schuzky: puvodniSchuzky ? '0' : '1', solo: '' });
  }

  /**
   * Klik na název štítku: prozatímní sólo. Druhý klik na stejný název sólo
   * sundá a vrátí zaškrtnutí, jaké bylo předtím; klik na jiný název sólo
   * přehodí na něj.
   */
  function jenTentoKalendar(id: string) {
    prejdi({ solo: solo === id ? '' : id });
  }

  /** Jméno sólujícího kalendáře do popisku nad mřížkou. */
  const nazevSola = solo
    ? solo === SOLO_MIMO
      ? nazevMimo(t)
      : solo === SOLO_SCHUZKY
        ? nazevSchuzek(t)
        : solo === SOLO_PORADY
        ? nazevPorad(t)
        : solo === SOLO_MOJE
          ? t('kalendar.jenMoje')
          : solo === SOLO_NATACENI
            ? t('kalendar.jenNataceni')
            : solo === SOLO_STRIH
              ? t('kalendar.jenStrih')
              : (studios.find((s) => s.id === solo)?.shortName ?? '')
    : '';

  // Odkud se prislo - po posunu zpet se tyden v mobilu ukaze od konce
  // (nedele), po posunu vpred od zacatku, at gesto navazuje (20. 9. 2026).
  const [smerPosunu, setSmerPosunu] = useState<-1 | 1>(1);

  /**
   * JEDEN DLOUHÝ PÁS (zadání 20. 9. 2026: „chci to posouvat, jako by to byl
   * jeden dlouhý pás").
   *
   * Předchozí pokusy posouvaly stránku: mřížka odjela, vyměnila se a přijela
   * zpátky. Ať to bylo časované jakkoli, byl to pořád přeskok. Tohle je něco
   * jiného - vedle sebe leží TŘI období (minulé, zobrazené, příští) a jedou
   * v obyčejném vodorovném rolování prohlížeče. Prst i dva prsty na touchpadu
   * tak táhnou pás přímo, bez animace a bez čekání na server: obsah sousedů
   * už je načtený (viz `panely` v page.tsx).
   *
   * Jakmile se pás zastaví u souseda, tiše se přepíše adresa a server pošle
   * nové trojče. Pás se pak bez animace vrátí doprostřed - a protože
   * prostřední období je teď to, na které se uživatel dorolovval, na obrazovce
   * se nic nezmění.
   */
  const pas = useRef<HTMLDivElement | null>(null);
  /** Šířka jednoho období = šířka okna pásu. */
  const sirkaPole = () => pas.current?.clientWidth ?? 0;
  /** Běží přepis adresy? Do té doby se další zastavení neřeší. */
  const prepisujeme = useRef(false);

  // Po výměně obsahu pás okamžitě (bez animace) na prostřední období.
  // useLayoutEffect: ještě než prohlížeč vykreslí, aby to nepoposkočilo.
  useLayoutEffect(() => {
    const el = pas.current;
    if (!el) return;
    const naStred = () => {
      const puvodni = el.style.scrollBehavior;
      el.style.scrollBehavior = 'auto';
      el.scrollLeft = sirkaPole();
      el.style.scrollBehavior = puvodni;
    };
    naStred();
    // Šířka se po prvním vykreslení může ještě ustálit (písma, rolovátko).
    const snimek = requestAnimationFrame(naStred);
    prepisujeme.current = false;
    return () => cancelAnimationFrame(snimek);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorIso, view, solo, klouzavy, puvodniNepritomnost, puvodniPorady, puvodniSchuzky, puvodniStudioIds.join(',')]);

  // Když se okno zvětší nebo zmenší, prostřední období musí zůstat prostřední.
  useEffect(() => {
    const el = pas.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sledovac = new ResizeObserver(() => {
      if (!prepisujeme.current) el.scrollLeft = sirkaPole();
    });
    sledovac.observe(el);
    return () => sledovac.disconnect();
  }, []);

  /** Pás se zastavil - jsme u souseda? Pak přepsat adresu. */
  function dojelo() {
    const el = pas.current;
    if (!el || prepisujeme.current) return;
    const sirka = sirkaPole();
    if (sirka <= 0) return;
    const pole = Math.round(el.scrollLeft / sirka);
    if (pole === 1) return;
    const smer: -1 | 1 = pole < 1 ? -1 : 1;
    prepisujeme.current = true;
    setSmerPosunu(smer);
    // Pojistka: kdyby odpověď nedorazila, ať pás nezůstane hluchý napořád.
    window.setTimeout(() => (prepisujeme.current = false), 2500);
    // `scroll: false` - stránka nesmí odskočit nahoru, jsme uprostřed čtení.
    router.replace(adresa({ datum: datumPosunu(smer) }), { scroll: false });
  }

  // Zastavení pásu. `scrollend` umí novější prohlížeče; jinde se čeká, až se
  // rolování na chvilku utiší.
  useEffect(() => {
    const el = pas.current;
    if (!el) return;
    let casovac: number | undefined;
    const maScrollEnd = 'onscrollend' in window;
    const prirolovani = () => {
      if (maScrollEnd) return;
      window.clearTimeout(casovac);
      casovac = window.setTimeout(dojelo, 120);
    };
    el.addEventListener('scroll', prirolovani, { passive: true });
    if (maScrollEnd) el.addEventListener('scrollend', dojelo);
    return () => {
      el.removeEventListener('scroll', prirolovani);
      if (maScrollEnd) el.removeEventListener('scrollend', dojelo);
      window.clearTimeout(casovac);
    };
    // Závislosti musí obsahovat všechno, z čeho se skládá adresa - jinak by
    // posluchač držel starý výběr studií a švihnutí by ho vrátilo zpátky.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorIso, view, solo, klouzavy, puvodniNepritomnost, puvodniPorady, puvodniSchuzky, puvodniStudioIds.join(',')]);

  /** Šipky: stejný pohyb, jen ho rozjede prohlížeč sám a plynule. */
  function posun(smer: -1 | 1) {
    const el = pas.current;
    if (!el || prepisujeme.current) return;
    setSmerPosunu(smer);
    el.scrollTo({ left: sirkaPole() * (1 + smer), behavior: 'smooth' });
  }

  // Sousední období se přednačítají, ať je po zastavení pásu výměna hned.
  useEffect(() => {
    router.prefetch(adresa({ datum: datumPosunu(-1) }));
    router.prefetch(adresa({ datum: datumPosunu(1) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorIso, view, solo, klouzavy, puvodniNepritomnost, puvodniPorady, puvodniSchuzky, puvodniStudioIds.join(',')]);

  const nadpis = useMemo(() => {
    // Datum se bere z klíče sloupce, ne z jeho půlnoci - viz poledneDne.
    const prvni = poledneDne(days[0].key);
    const posledni = poledneDne(days[days.length - 1].key);
    // Názvy dnů a měsíců zná prohlížeč - jen se mu řekne jazyk portálu.
    if (view === 'den') {
      return new Intl.DateTimeFormat(kodJazyka(jazyk), {
        timeZone: 'UTC',
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(prvni);
    }
    if (view === 'mesic') {
      const stred = new Date(`${anchorIso}T12:00:00.000Z`);
      return new Intl.DateTimeFormat(kodJazyka(jazyk), { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
        stred,
      );
    }
    const od = new Intl.DateTimeFormat(kodJazyka(jazyk), {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'numeric',
    }).format(prvni);
    const doo = new Intl.DateTimeFormat(kodJazyka(jazyk), {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).format(posledni);
    return `${od} – ${doo}`;
  }, [days, view, timezone, anchorIso, jazyk]);

  /** Prohlížeč umí celou obrazovku sám - jen mu řekneme, co roztáhnout. */
  function prepniCelouObrazovku() {
    const obal = sekceRef.current;
    if (!obal) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void obal.requestFullscreen?.().catch(() => {});
  }

  return (
    <section
      ref={sekceRef}
      data-kal-sekce
      className={`flex flex-col gap-3 sm:gap-5 ${
        // Prvek na celé obrazovce nemá vlastní podklad - bez tohohle by
        // prosvítala černá a kalendář by na ní plaval.
        naCeleObrazovce ? 'bg-paper p-4 sm:p-6 overflow-y-auto' : ''
      }`}
    >
      {/* Hlavicka: pohled a posun v case.

          NA TELEFONU DVA ŘÁDKY MÍSTO ŠESTI (zadání 21. 9. 2026: „zredukujme
          řádky u kalendáře v mobilu, aby se posunul víc nahoru k horní
          liště"): datum a ‹ Dnes › na jednom, Den/Týden/Měsíc pod tím,
          kalendáře v jednom posuvném pruhu a pod nimi hledání. */}
      <div data-kal-ovladani className="flex items-end justify-between gap-4 flex-wrap">
        <div className="hidden sm:block">
          {/* KONFLIKTY A HISTORIE U NADPISU (zadání 23. 9. 2026: „tu historii
              a konflikty dej někam k nápisu kalendář a dej tam jen ikony").
              Mezi štítky kalendářů překážely - nejsou to kalendáře, jsou to
              nástroje nad nimi. */}
          <div className="flex items-center gap-2">
            <h1 className="font-display text-3xl sm:text-4xl text-ink m-0">{t('kalendar.nadpis')}</h1>
            {/* Panel se ptá na stejný úsek jako kolečko v liště (14 dní),
                ne na to, co je zrovna vidět - viz Konflikty.tsx. */}
            <Konflikty naDen={(den) => prejdi({ datum: den, pohled: 'den' })} />
            <HistorieKalendare naDen={(den) => prejdi({ datum: den, pohled: 'den' })} />
          </div>
          <p className="text-sm font-body text-muted m-0 mt-1 capitalize">{nadpis}</p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full sm:w-auto">
          <p className="sm:hidden mr-auto text-sm font-heading text-muted m-0 capitalize">{nadpis}</p>
          {/* JEN MOJE (zadání 22. 9. 2026: „ikona, na kterou když kliknou, tak
              se jim zobrazí jen jejich události… jako sólo"; „ať je vždycky na
              očích, ale ať je nenápadné"). Malá ikonka vedle šipek - vidí ji
              i telefon, kde se štítky kalendářů posouvají mimo obrazovku.
              Druhý klik vrátí původní výběr kalendářů. */}
          <button
            type="button"
            onClick={() => jenTentoKalendar(SOLO_MOJE)}
            aria-pressed={solo === SOLO_MOJE}
            aria-label={t('kalendar.jenMoje')}
            title={solo === SOLO_MOJE ? t('kalendar.zpetNaVyber') : t('kalendar.jenMojeSolo')}
            className={`inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors ${
              solo === SOLO_MOJE
                ? 'border-brand-purple bg-brand-purple/10 text-brand-purple'
                : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
            }`}
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4" aria-hidden="true">
              <path d="M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0 1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />
            </svg>
          </button>
          {/* DRUH PRÁCE A KLOUZAVÝ TÝDEN (19. 11. 2026: „ponechme jen ikony
              filtru natáčení, střih a klouzavý týden a dejme je na tento řádek
              k ostatním funkcím"). Mezi štítky kalendářů to byly cizí prvky -
              nejsou to kalendáře, jsou to nástroje nad nimi, stejně jako sólo
              „jen moje" a celá obrazovka. */}
          <button
            type="button"
            onClick={() => jenTentoKalendar(SOLO_NATACENI)}
            aria-pressed={solo === SOLO_NATACENI}
            aria-label={t('kalendar.jenNataceni')}
            title={
              solo === SOLO_NATACENI
                ? t('kalendar.zpetNaVyber')
                : t('kalendar.docasneJen', { nazev: t('kalendar.jenNataceni') })
            }
            className={`inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors ${
              solo === SOLO_NATACENI
                ? 'border-brand-purple bg-brand-purple/10 text-brand-purple'
                : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
            }`}
          >
            <IkonaMikrofonu />
          </button>
          <button
            type="button"
            onClick={() => jenTentoKalendar(SOLO_STRIH)}
            aria-pressed={solo === SOLO_STRIH}
            aria-label={t('kalendar.jenStrih')}
            title={
              solo === SOLO_STRIH
                ? t('kalendar.zpetNaVyber')
                : t('kalendar.docasneJen', { nazev: t('kalendar.jenStrih') })
            }
            className={`inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors ${
              solo === SOLO_STRIH
                ? 'border-brand-purple bg-brand-purple/10 text-brand-purple'
                : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
            }`}
          >
            <IkonaNuzek />
          </button>
          {view === 'tyden' && (
            <button
              type="button"
              onClick={() => prejdi({ klouzavy: klouzavy ? '0' : '1' })}
              aria-pressed={klouzavy}
              aria-label={t('kalendar.klouzavy')}
              title={klouzavy ? t('kalendar.klouzavyVypnout') : t('kalendar.klouzavyZapnout')}
              className={`inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors ${
                klouzavy
                  ? 'border-brand-purple bg-brand-purple/10 text-brand-purple'
                  : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
              }`}
            >
              <IkonaKlouzani />
            </button>
          )}
          {/* CELÁ OBRAZOVKA (25. 9. 2026) - vedle sóla, ať je po ruce
              a nepřekáží. */}
          <button
            type="button"
            onClick={prepniCelouObrazovku}
            aria-pressed={naCeleObrazovce}
            aria-label={naCeleObrazovce ? t('kalendar.zpetZCeleObrazovky') : t('kalendar.celaObrazovka')}
            title={naCeleObrazovce ? t('kalendar.zpetZCeleObrazovkyEsc') : t('kalendar.celaObrazovka')}
            className={`inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg border transition-colors ${
              naCeleObrazovce
                ? 'border-brand-purple bg-brand-purple/10 text-brand-purple'
                : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-4 h-4"
              aria-hidden="true"
            >
              {naCeleObrazovce ? (
                <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              ) : (
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              )}
            </svg>
          </button>
          <button
            type="button"
            onClick={() => posun(-1)}
            aria-label={t('kalendar.predchozi')}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-line text-muted hover:text-brand-purple hover:border-brand-purple transition-colors"
          >
            ‹
          </button>
          {/* NA DNEŠEK (zadání 25. 11. 2026: „dejme do kalendáře nějakou ikonu,
              kdy se naroluju na aktuální datum po stisknutí").
              Tlačítko tu bylo, ale umělo jen přepnout rozsah - kdo už v dnešním
              týdnu byl a jen si odroloval, tomu se po stisku nestalo nic.
              Terčík napovídá, že to teď kromě přeskoku taky naroluje: na čáru
              „teď" (tedy i na správnou hodinu), a v měsíci na dnešní buňku. */}
          <button
            type="button"
            onClick={naDnesek}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 sm:px-4 py-1.5 sm:py-2 text-sm font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="w-4 h-4 shrink-0"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="5.5" />
              <circle cx="10" cy="10" r="1.6" fill="currentColor" stroke="none" />
              <path d="M10 1.5v2.2M10 16.3v2.2M1.5 10h2.2M16.3 10h2.2" strokeLinecap="round" />
            </svg>
            {t('kalendar.dnes')}
          </button>
          <button
            type="button"
            onClick={() => posun(1)}
            aria-label={t('kalendar.dalsi')}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-line text-muted hover:text-brand-purple hover:border-brand-purple transition-colors"
          >
            ›
          </button>
          {/* Na telefonu zalomí Den/Týden/Měsíc na další řádek. */}
          <span className="basis-full h-0 sm:hidden" aria-hidden="true" />
          <span className="inline-flex rounded-lg border border-line overflow-hidden sm:ml-2">
            {CALENDAR_VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => prejdi({ pohled: v.key })}
                className={`px-3 sm:px-4 py-1.5 sm:py-2 text-sm font-heading font-semibold transition-colors ${
                  v.key === view ? 'bg-brand-purple text-white' : 'bg-surface text-muted hover:text-ink'
                }`}
              >
                {podleKodu(t, 'kalendar.pohled.', v.key, v.label)}
              </button>
            ))}
          </span>
          {/* MS kalendar do Google/Apple (zadani 20. 9. 2026) - jen ikonka
              na konci, pouziva se jednou. */}
          <OdberKalendare studios={studios.map((s) => ({ id: s.id, name: s.name, color: s.color }))} />
          {/* PŘIDAT BEZ DVOJKLIKU (22. 9. 2026) - na telefonu dvojklik
              nefunguje a v plném dni nebylo kam kliknout. Kdo spravuje studio,
              dostane okno události (v něm jde přepnout i na Mimo studio),
              ostatní rovnou Mimo studio. */}
          <button
            type="button"
            onClick={() => {
              const dnes = new Intl.DateTimeFormat('en-CA', { timeZone: pasmoMrizky }).format(new Date());
              const den = days.some((d) => d.key === dnes) ? dnes : (days[0]?.key ?? dnes);
              novaVMrizce(den, 9 * 60);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-purple text-white px-3 py-1.5 sm:py-2 text-sm font-heading font-semibold hover:bg-brand-purpleDeep transition-colors shrink-0"
            aria-label={t('kalendar.pridatUdalost')}
            title={t('kalendar.pridatUdalost')}
          >
            <span aria-hidden="true">+</span>
            <span className="hidden sm:inline">{t('kalendar.pridat')}</span>
          </button>
          {/* Hledání na telefonu na řádku s Den/Týden/Měsíc (21. 9. 2026:
              „pole hledat by mohlo být na řádku, kde se přepínají den,
              týden, měsíc. Vejde se to tam"). Stejný stav jako políčko
              u kalendářů na počítači. */}
          <input
            value={hledani}
            onChange={(e) => {
              setHledani(e.target.value);
              setSeznamVyskytu(true);
            }}
            placeholder={t('kalendar.hledatKratce')}
            aria-label={t('kalendar.hledatPopis')}
            className="sm:hidden flex-1 min-w-0 rounded-pill border border-line bg-field px-3 py-1.5 text-sm font-body text-ink outline-none focus:border-brand-purple"
          />
        </div>
      </div>

      {/* V JAKÉM PÁSMU ČASY JSOU (28. 9. 2026: „u těch kalendářů bych přidal
          časové pásmo, v jakém já ty kalendáře vidím. Když třeba budu
          v Londýně"). */}
      <PrepinacPasma
        vybrane={pasmoZobrazeni}
        pasmoStudia={pasmoStudiaVychozi}
        studia={studios}
        onZmena={zmenPasmo}
      />

      {/* Studia - dají se prolnout, každé má svou barvu.

          Štítek má dvě poloviny (zadání 20. 9. 2026: „když kliknu na tu
          kuličku u kalendáře, tak se buď zapne nebo vypne, a když kliknu na
          název, tak se naopak zapne jen ten kalendář"):
            - KULIČKA přidá nebo odebere kalendář k těm ostatním,
            - NÁZEV zapne PROZATÍMNÍ SÓLO - svítí jen on, orámovaný, a druhý
              klik na stejný název vrátí zaškrtnutí, jaké bylo předtím. */}
      {/* Na telefonu jeden posuvný pruh (21. 9. 2026), od tabletu se lámou. */}
      <div data-kal-ovladani className="flex items-center gap-2 flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 py-1 sm:py-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {studios.map((s) => {
          const zapnute = solo ? solo === s.id || solo === SOLO_MOJE : selectedStudioIds.includes(s.id);
          const soluje = solo === s.id;
          return (
            <span
              key={s.id}
              className={`shrink-0 whitespace-nowrap inline-flex items-center rounded-pill border text-xs sm:text-sm font-heading font-semibold transition-colors ${
                zapnute ? 'border-transparent text-ink' : 'border-line text-muted'
              } ${soluje ? 'ring-2 ring-brand-purple ring-offset-2 ring-offset-paper' : ''}`}
              style={zapnute ? { backgroundColor: `${s.color}26` } : undefined}
            >
              <button
                type="button"
                onClick={() => prepniStudio(s.id)}
                title={
                  zapnute
                    ? t('kalendar.vypnoutKalendar', { nazev: s.name })
                    : t('kalendar.zapnoutKalendar', { nazev: s.name })
                }
                aria-label={
                  zapnute
                    ? t('kalendar.vypnoutKalendar', { nazev: s.name })
                    : t('kalendar.zapnoutKalendar', { nazev: s.name })
                }
                aria-pressed={zapnute}
                className="flex items-center rounded-l-pill pl-2.5 sm:pl-3 pr-1.5 py-1 sm:py-1.5"
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: zapnute ? s.color : '#C9C3DC' }}
                />
              </button>
              <button
                type="button"
                onClick={() => jenTentoKalendar(s.id)}
                title={soluje ? t('kalendar.zpetNaVyber') : t('kalendar.docasneJen', { nazev: s.name })}
                className={`rounded-r-pill pl-0.5 pr-3 sm:pr-3.5 py-1 sm:py-1.5 transition-colors ${
                  zapnute ? '' : 'hover:text-ink'
                }`}
              >
                {s.shortName}
              </button>
            </span>
          );
        })}
        {/* MIMO STUDIO (zadání 19. 9. 2026) - vlastní kalendář, zapíná se
            stejně jako studio. Tečkovaný okraj ho odliší: není to místnost,
            je to přehled lidí. Přidává se dvojklikem jako všude jinde. */}
        <span
          className={`shrink-0 whitespace-nowrap inline-flex items-center rounded-pill border border-dashed text-xs sm:text-sm font-heading font-semibold transition-colors ${
            ukazNepritomnost ? 'text-ink' : 'border-line text-muted'
          } ${solo === SOLO_MIMO ? 'ring-2 ring-brand-purple ring-offset-2 ring-offset-paper' : ''}`}
          style={
            ukazNepritomnost
              ? { backgroundColor: `${BARVA_NEPRITOMNOSTI}26`, borderColor: BARVA_NEPRITOMNOSTI }
              : undefined
          }
        >
          <button
            type="button"
            onClick={prepniMimoStudio}
            aria-pressed={ukazNepritomnost}
            title={
              ukazNepritomnost
                ? t('kalendar.vypnoutKalendar', { nazev: nazevMimo(t) })
                : t('kalendar.zapnoutKalendar', { nazev: nazevMimo(t) })
            }
            aria-label={
              ukazNepritomnost
                ? t('kalendar.vypnoutKalendar', { nazev: nazevMimo(t) })
                : t('kalendar.zapnoutKalendar', { nazev: nazevMimo(t) })
            }
            className="flex items-center rounded-l-pill pl-2.5 sm:pl-3 pr-1.5 py-1 sm:py-1.5"
          >
            <span
              className="w-3 h-3 rounded-full shrink-0"
              // Šedá je skoro stejná jako „vypnuto" u studií, takže vypnutý
              // stav je tu prázdné kolečko - jinak by nešlo poznat, jestli je
              // kalendář zapnutý.
              style={
                ukazNepritomnost
                  ? { backgroundColor: BARVA_NEPRITOMNOSTI }
                  : { border: '1.5px solid #C9C3DC', backgroundColor: 'transparent' }
              }
            />
          </button>
          <button
            type="button"
            onClick={() => jenTentoKalendar(SOLO_MIMO)}
            title={
              solo === SOLO_MIMO ? t('kalendar.zpetNaVyber') : t('kalendar.docasneJen', { nazev: nazevMimo(t) })
            }
            className={`rounded-r-pill pl-0.5 pr-3 sm:pr-3.5 py-1 sm:py-1.5 transition-colors ${
              ukazNepritomnost ? '' : 'hover:text-ink'
            }`}
          >
            {nazevMimo(t)}
          </button>
        </span>
        {/* PORADY (zadání 21. 9. 2026) - žlutý kalendář schůzek. Každý v něm
            vidí jen porady, na které je pozvaný. Zapíná se a sóluje stejně
            jako ostatní kalendáře. */}
        <span
          className={`shrink-0 whitespace-nowrap inline-flex items-center rounded-pill border text-xs sm:text-sm font-heading font-semibold transition-colors ${
            ukazPorady ? 'text-ink' : 'border-line text-muted'
          } ${solo === SOLO_PORADY ? 'ring-2 ring-brand-purple ring-offset-2 ring-offset-paper' : ''}`}
          style={ukazPorady ? { backgroundColor: `${BARVA_PORAD}26`, borderColor: BARVA_PORAD } : undefined}
        >
          <button
            type="button"
            onClick={prepniPorady}
            aria-pressed={ukazPorady}
            title={
              ukazPorady
                ? t('kalendar.vypnoutKalendar', { nazev: nazevPorad(t) })
                : t('kalendar.zapnoutKalendar', { nazev: nazevPorad(t) })
            }
            aria-label={
              ukazPorady
                ? t('kalendar.vypnoutKalendar', { nazev: nazevPorad(t) })
                : t('kalendar.zapnoutKalendar', { nazev: nazevPorad(t) })
            }
            className="flex items-center rounded-l-pill pl-2.5 sm:pl-3 pr-1.5 py-1 sm:py-1.5"
          >
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: ukazPorady ? BARVA_PORAD : '#C9C3DC' }}
            />
          </button>
          <button
            type="button"
            onClick={() => jenTentoKalendar(SOLO_PORADY)}
            title={solo === SOLO_PORADY ? t('kalendar.zpetNaVyber') : t('kalendar.docasneJen', { nazev: nazevPorad(t) })}
            className={`rounded-r-pill pl-0.5 pr-3 sm:pr-3.5 py-1 sm:py-1.5 transition-colors ${ukazPorady ? '' : 'hover:text-ink'}`}
          >
            {nazevPorad(t)}
          </button>
        </span>
        {/* DALŠÍ SCHŮZKY (zadání 23. 9. 2026) - tentýž kalendář jako Porady,
            jen tyrkysový. Štítek vidí každý, protože od 8. 10. 2026 jsou v něm
            jen vlastní schůzky. */}
        <span
          className={`shrink-0 whitespace-nowrap inline-flex items-center rounded-pill border text-xs sm:text-sm font-heading font-semibold transition-colors ${
            ukazSchuzky ? 'text-ink' : 'border-line text-muted'
          } ${solo === SOLO_SCHUZKY ? 'ring-2 ring-brand-purple ring-offset-2 ring-offset-paper' : ''}`}
          style={ukazSchuzky ? { backgroundColor: `${BARVA_SCHUZEK}26`, borderColor: BARVA_SCHUZEK } : undefined}
        >
          <button
            type="button"
            onClick={prepniSchuzky}
            aria-pressed={ukazSchuzky}
            title={
              ukazSchuzky
                ? t('kalendar.vypnoutKalendar', { nazev: nazevSchuzek(t) })
                : t('kalendar.zapnoutKalendar', { nazev: nazevSchuzek(t) })
            }
            aria-label={
              ukazSchuzky
                ? t('kalendar.vypnoutKalendar', { nazev: nazevSchuzek(t) })
                : t('kalendar.zapnoutKalendar', { nazev: nazevSchuzek(t) })
            }
            className="flex items-center rounded-l-pill pl-2.5 sm:pl-3 pr-1.5 py-1 sm:py-1.5"
          >
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: ukazSchuzky ? BARVA_SCHUZEK : '#C9C3DC' }}
            />
          </button>
          <button
            type="button"
            onClick={() => jenTentoKalendar(SOLO_SCHUZKY)}
            title={
              solo === SOLO_SCHUZKY ? t('kalendar.zpetNaVyber') : t('kalendar.docasneJen', { nazev: nazevSchuzek(t) })
            }
            className={`rounded-r-pill pl-0.5 pr-3 sm:pr-3.5 py-1 sm:py-1.5 transition-colors ${ukazSchuzky ? '' : 'hover:text-ink'}`}
          >
            {nazevSchuzek(t)}
          </button>
        </span>
        {/* Že je kalendář v sólu, musí být vidět i bez porovnávání štítků
            (zadání 20. 9. 2026: „ještě by se mohl v tomhle módu nějak
            orámovat, aby to bylo jasné, že je to v sólo režimu"). */}
        {solo && (
          <button
            type="button"
            onClick={() => prejdi({ solo: '' })}
            title={t('kalendar.vratitZaskrtnuti')}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-2 rounded-pill border border-brand-purple bg-brand-purple/10 pl-3 pr-3.5 py-1.5 text-xs sm:text-sm font-heading font-semibold text-brand-purple"
          >
            {t('kalendar.soloStitek', { nazev: nazevSola })}
            <span className="font-body font-normal text-muted">{t('kalendar.soloZpet')}</span>
          </button>
        )}
        {/* VÝCHOZÍ ZAPNUTÍ KALENDÁŘŮ (zadání Helči, 15. 10. 2026). Tlačítko
            je schválně až za štítky: čte se jako „a tohle si zapamatuj",
            tedy po tom, co si člověk kalendáře naklikal.

            OD 30. 11. 2026 SI PAMATUJE CELÝ POHLED (zadání: „ať tou
            hvězdičkou v kalendáři bere ohled na všechna nastavení i na
            filtry atd") - kalendáře, pohled den/týden/měsíc, klouzavý týden
            i filtr (sólo studia, jen moje, jen natáčení, jen střihy).
            Datum ne: kalendář se otevírá na dnešku.

            JEN HVĚZDIČKA, BEZ POPISKU (15. 10. 2026: „nech tam jen tu
            hvězdičku bez textu"). Prázdná = výchozí si člověk ještě
            neuložil, plná = uložené má; co která dělá, řekne bublina.
            Druhý klik na plnou hvězdičku nastavení zruší, takže v řadě
            štítků nepřibývá nic dalšího. */}
        <button
          type="button"
          onClick={vychoziSedi ? zrusVychozi : ulozVychozi}
          disabled={vychoziUklada}
          title={vychoziSedi ? t('kalendar.zrusitVychoziPopis') : t('kalendar.ulozitVychoziPopis')}
          aria-label={vychoziSedi ? t('kalendar.zrusitVychozi') : t('kalendar.ulozitVychozi')}
          aria-pressed={vychoziSedi}
          className={`shrink-0 inline-flex items-center justify-center rounded-pill border w-7 h-7 sm:w-8 sm:h-8 text-base leading-none transition-colors disabled:opacity-60 ${
            vychoziSedi
              ? 'border-brand-purple text-brand-purple'
              : 'border-line text-muted hover:text-ink hover:border-brand-purple'
          }`}
        >
          <span aria-hidden="true">{vychoziSedi ? '★' : '☆'}</span>
        </button>
        {/* Hláška jen na chvíli - je to potvrzení kliknutí, ne popisek. */}
        {vychoziHotovo && (
          <span
            className={`shrink-0 whitespace-nowrap text-xs sm:text-sm font-body ${
              vychoziHotovo === 'chyba' ? 'text-danger' : 'text-muted'
            }`}
          >
            {vychoziHotovo === 'ulozeno'
              ? t('kalendar.vychoziUlozeno')
              : vychoziHotovo === 'zruseno'
                ? t('kalendar.vychoziZruseno')
                : t('kalendar.vychoziChyba')}
          </span>
        )}
        {/* Hledani na stejnem radku jako kalendare (zadani 20. 9. 2026:
            „hledání může být na řádku s výběrem kalendářů a stavy dejme úplně
            pryč"). Napovedy k dvojkliku jsou v Napovede, nad kalendarem
            jen zabiraly misto. */}
        <input
          value={hledani}
          onChange={(e) => {
            setHledani(e.target.value);
            setSeznamVyskytu(true);
          }}
          placeholder={t('kalendar.hledatPlaceholder')}
          aria-label={t('kalendar.hledatPopis')}
          className="hidden sm:block ml-auto rounded-pill border border-line bg-field px-4 py-1.5 text-sm font-body text-ink outline-none focus:border-brand-purple w-72"
        />
      </div>


      {/* SEZNAM VÝSKYTŮ V CELÉM KALENDÁŘI (20. 9. 2026). Mřížka pod ním dál
          ukazuje jen vybraný týden - tohle je přehled napříč časem. */}
      {seznamVyskytu && (
        <VyskytyHledani
          dotaz={hledani}
          onZavri={() => setSeznamVyskytu(false)}
          onSkoc={(den, studioId) => {
            // Skok z hledání sólo ruší - jinak by výskyt v jiném studiu
            // nebyl vidět (20. 9. 2026).
            const studia = puvodniStudioIds.includes(studioId)
              ? puvodniStudioIds
              : [...puvodniStudioIds, studioId];
            prejdi({ datum: den, studia: studia.join(','), solo: '' });
            setSeznamVyskytu(false);
          }}
        />
      )}

      {/* PÁS TŘÍ OBDOBÍ (20. 9. 2026). Vodorovné rolování dělá prohlížeč sám,
          takže prst i touchpad táhnou kalendář přímo a plynule. `snap`
          dorovná pás na celé období, `overscroll-behavior-x: contain`
          zabrání tomu, aby tah za kraj listoval v historii prohlížeče. */}
      <div
        ref={pas}
        className="overflow-x-auto snap-x snap-mandatory [overscroll-behavior-x:contain] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="flex items-start">
          {panely.map((pole) => (
            // Klíč podle prvního dne období: po výměně se ten samý pruh
            // jen posune o jedno místo a React ho použije znovu - nic se
            // nepřekresluje a svislé rolování zůstává, kde bylo.
            <div key={pole.klic} className="w-full shrink-0 snap-start">
              {view === 'mesic' ? (
                <MesicniPohled
                  days={pole.days}
                  podleDnu={podleDnu}
                  svatkyPodleDnu={svatkyPodleDnu}
                  viceZemi={zemeVKalendari.length > 1}
                  timezone={timezone}
                  pasmoMrizky={pasmoMrizky}
                  onDetail={klikNaUdalost}
                  onUpravit={dvojklikNaUdalost}
                  nepritomnostPodleDnu={ukazNepritomnost ? nepritomnostPodleDnu : null}
                  onOtevriNepritomnost={(n) => setOknoNepritomnosti({ upravovana: n, den: n.start })}
                  onNovaVeDni={novaVMesici}
                />
              ) : (
                <MrizkaPohled
                  dniNaObrazovku={klouzavy && view === 'tyden' ? 7 : undefined}
                  days={pole.days}
                  podleDnu={podleDnu}
                  svatkyPodleDnu={svatkyPodleDnu}
                  viceZemi={zemeVKalendari.length > 1}
                  timezone={timezone}
                  pasmoMrizky={pasmoMrizky}
                  onDetail={klikNaUdalost}
                  onUpravit={dvojklikNaUdalost}
                  nepritomnostPodleDnu={ukazNepritomnost ? celodenniPodleDnu : null}
                  onOtevriNepritomnost={(n) => setOknoNepritomnosti({ upravovana: n, den: n.start })}
                  onNovaNepritomnost={(den) => setOknoNepritomnosti({ upravovana: null, den, celyDen: true })}
                  onNovaBlokace={novaVMrizce}
                  smerPosunu={smerPosunu}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* FORMULÁŘ JE UPROSTŘED OBRAZOVKY (zadání 14. 9. 2026: „to editační
          okno bych dal někam doprostřed kalendáře. Dole vůbec nevím, že se
          něco otevřelo, a hlavně tam musím scrollovat").

          Dřív se přidával pod mřížku, takže po dvojkliku do kalendáře se
          navenek nestalo nic - formulář ležel mimo obrazovku. Teď překryje
          stránku a je vidět hned.

          Zavírá se křížkem, tlačítkem Zrušit, klávesou Escape a kliknutím
          mimo kartu. Klik se hlídá na mousedown a jen když padne PŘÍMO na
          podklad - jinak by se okno zavřelo i při tažení myší z políčka ven,
          třeba při označování textu. */}
      {(novaBlokace || upravovana) && (
        <div
          className="fixed inset-0 z-[60] bg-black/55 flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return;
            setNovaBlokace(null);
            setUpravovana(null);
          }}
        >
          <div className="w-full max-w-[880px] my-auto">
        <UdalostForm
          // Pri uprave se nastavuje klic - jinak by React nechal ve formulari
          // stav po predchozi udalosti a clovek by upravoval cizi udaje.
          key={upravovana?.id ?? 'nova'}
          studios={mojeStudia}
          vychozi={
            novaBlokace ?? {
              studioId: upravovana!.studioId,
              start: upravovana!.start,
              end: upravovana!.end,
            }
          }
          upravovana={upravovana}
          timezone={timezone}
          projekty={projekty}
          herci={herci}
          zvukari={zvukari}
          // Nová událost jde přepnout i na poradu (21. 9. 2026).
          onPorada={
            upravovana
              ? undefined
              : (den, casOd, casDo) => {
                  setNovaBlokace(null);
                  setOknoPorady({ upravovana: null, den, casOd, casDo, druh: 'PORADA' });
                }
          }
          onSchuzka={
            upravovana || !muzeSchuzky
              ? undefined
              : (den, casOd, casDo) => {
                  setNovaBlokace(null);
                  setOknoPorady({ upravovana: null, den, casOd, casDo, druh: 'SCHUZKA' });
                }
          }
          // Jen u NOVE udalosti - existujici natáčení se na Mimo studio
          // neprevadi (je to jiny zaznam, ne jina barva).
          onMimoStudio={
            upravovana
              ? undefined
              : (den, casOd, casDo) => {
                  setNovaBlokace(null);
                  setOknoNepritomnosti({ upravovana: null, den, celyDen: false, casOd, casDo });
                }
          }
          onClose={() => {
            setNovaBlokace(null);
            setUpravovana(null);
          }}
          onHotovo={() => {
            setNovaBlokace(null);
            setUpravovana(null);
            router.refresh();
          }}
        />
          </div>
        </div>
      )}

      {oknoNepritomnosti && (
        <div
          className="fixed inset-0 z-[60] bg-black/55 flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return;
            setOknoNepritomnosti(null);
          }}
        >
          <div className="w-full max-w-[560px] my-auto">
            <NepritomnostForm
              key={oknoNepritomnosti.upravovana?.id ?? `nova-${oknoNepritomnosti.den}`}
              upravovana={oknoNepritomnosti.upravovana}
              vychoziDen={oknoNepritomnosti.den}
              vychoziCelyDen={oknoNepritomnosti.celyDen}
              vychoziCasOd={oknoNepritomnosti.casOd}
              vychoziCasDo={oknoNepritomnosti.casDo}
              ja={ja}
              lidiTymu={lidiTymu}
              onClose={() => setOknoNepritomnosti(null)}
              // Kdo nespravuje studia, dostane po dvojkliku rovnou Mimo
              // studio - poradu si odsud přepne (21. 9. 2026).
              onPorada={
                oknoNepritomnosti.upravovana
                  ? undefined
                  : (den, casOd, casDo) => {
                      setOknoNepritomnosti(null);
                      setOknoPorady({ upravovana: null, den, casOd, casDo });
                    }
              }
            />
          </div>
        </div>
      )}

      {oknoPorady && (
        <div
          className="fixed inset-0 z-[60] bg-black/55 flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return;
            setOknoPorady(null);
          }}
        >
          <div className="w-full max-w-[620px] my-auto">
            <PoradaForm
              key={oknoPorady.upravovana?.id ?? `nova-${oknoPorady.den}`}
              upravovana={oknoPorady.upravovana}
              vychoziDen={oknoPorady.den}
              vychoziCasOd={oknoPorady.casOd}
              vychoziCasDo={oknoPorady.casDo}
              druh={oknoPorady.upravovana?.druh ?? oknoPorady.druh ?? 'PORADA'}
              muzeSchuzky={muzeSchuzky}
              ja={ja}
              lidiTymu={lidiTymu}
              onClose={() => setOknoPorady(null)}
            />
          </div>
        </div>
      )}

      {detail && (
        <DetailUdalosti
          event={detail}
          kotva={kotvaDetailu}
          timezone={timezone}
          canManage={lzeUpravit(detail)}
          onUpravit={() => {
            if (detail.kind === 'PORADA' && detail.porada) {
              setOknoPorady({ upravovana: detail.porada, den: detail.porada.den });
              setDetail(null);
              return;
            }
            setUpravovana(detail);
            setNovaBlokace(null);
            setDetail(null);
          }}
          onClose={() => setDetail(null)}
          onSmazano={() => {
            setDetail(null);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}

/**
 * Jméno na porovnání: bez diakritiky, titulů a velkých písmen. „Mgr. Ondřej
 * Černý ml." a „ondrej cerny ml" jsou tak tentýž člověk (20. 9. 2026).
 */
function srovnejJmeno(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(mgr|bc|ing|mga|phdr|mudr|dis)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Poledne UTC daného dne. Z klíče sloupce („2026-10-01") se tím dá bezpečně
 * naformátovat datum v jakémkoliv pásmu: půlnoc by se do sousedního dne
 * překlopila, poledne nikdy (oprava 1. 10. 2026).
 */
function poledneDne(key: string): Date {
  return new Date(`${key}T12:00:00.000Z`);
}

/** Denní a týdenní mřížka: sloupce = dny, řádky = hodiny, celých 0–24. */
function MrizkaPohled({
  dniNaObrazovku,
  days,
  podleDnu,
  svatkyPodleDnu,
  viceZemi,
  timezone,
  pasmoMrizky,
  onDetail,
  onUpravit,
  nepritomnostPodleDnu,
  onOtevriNepritomnost,
  onNovaNepritomnost,
  onNovaBlokace,
  smerPosunu = 1,
}: {
  /**
   * KLOUZAVÝ PÁS (19. 11. 2026): kolik dní se má vejít na obrazovku. Když je
   * vyplněno, mřížka je o tolik širší, kolikrát se do ní dní vejde víc -
   * a roluje se v ní plynule, bez dorovnávání na celé týdny.
   */
  dniNaObrazovku?: number;
  /** Z které strany se na týden přišlo gestem/šipkou - kam vodorovně narolovat. */
  smerPosunu?: -1 | 1;
  days: CalendarDay[];
  podleDnu: Map<string, CalendarEvent[]>;
  /** Státní svátky podle dnů (28. 9. 2026) - značka u data. */
  svatkyPodleDnu: Map<string, { zeme: Zeme; svatek: Svatek }[]>;
  /** Jsou vidět studia z obou zemí? Pak se u svátku píše i země. */
  viceZemi: boolean;
  timezone: string;
  /** Pásmo, ve kterém jsou DNY sloupců - viz pasmoMrizky v CalendarBrowser. */
  pasmoMrizky: string;
  onDetail: (e: CalendarEvent, kotva?: Kotva) => void;
  /** Dvojklik na událost - otevře úpravu (19. 9. 2026). */
  onUpravit?: (e: CalendarEvent) => void;
  /** Dovolené po dnech; null = kalendář dovolených je vypnutý. */
  nepritomnostPodleDnu: Map<string, NepritomnostVKalendari[]> | null;
  onOtevriNepritomnost: (n: NepritomnostVKalendari) => void;
  onNovaNepritomnost: (denKey: string) => void;
  onNovaBlokace?: (denKey: string, minuty: number) => void;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const celkovaVyska = (GRID_END_HOUR - GRID_START_HOUR) * HOUR_PX;
  const hodiny = Array.from({ length: GRID_END_HOUR - GRID_START_HOUR }, (_, i) => GRID_START_HOUR + i);
  const dnesKey = new Intl.DateTimeFormat('en-CA', { timeZone: pasmoMrizky }).format(new Date());
  const rolovatko = useRef<HTMLDivElement | null>(null);
  const vodorovne = useRef<HTMLDivElement | null>(null);
  /**
   * KLOUZAVÝ PÁS NA MOBILU NA VÝŠKU (zadání 19. 11. 2026: „na mobilu v tom
   * klouzavém režimu, když mám mobil na výšku, nech jen tři dny ... tak jak
   * je to v neklouzavém"). Celý týden na úzkém displeji byl nečitelný -
   * sloupce jsou tu teď stejně široké jako v běžném týdnu.
   */
  const [uzkyDisplej, setUzkyDisplej] = useState(false);
  useEffect(() => {
    const dotaz = window.matchMedia?.('(max-width: 640px)');
    if (!dotaz) return;
    const srovnej = () => setUzkyDisplej(dotaz.matches);
    srovnej();
    dotaz.addEventListener('change', srovnej);
    return () => dotaz.removeEventListener('change', srovnej);
  }, []);
  const dniNaSirku = dniNaObrazovku
    ? uzkyDisplej
      ? Math.min(3, dniNaObrazovku)
      : dniNaObrazovku
    : undefined;
  // Novy tyden v mobilu: vpred od pondeli, zpet od nedele.
  // Pri otevreni (a v tydnu s dneskem) se v mobilu ukaze dnesek.
  const prvniDen = days[0]?.key;
  const uzOtevreno = useRef(false);
  useEffect(() => {
    const el = vodorovne.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    const dnes = new Intl.DateTimeFormat('en-CA', { timeZone: pasmoMrizky }).format(new Date());
    const iDnes = days.findIndex((d) => d.key === dnes);
    if (!uzOtevreno.current && iDnes >= 0) {
      const sloupec = (el.scrollWidth - 52) / days.length;
      el.scrollLeft = Math.max(0, iDnes * sloupec);
    } else if (dniNaSirku && days.length > dniNaSirku) {
      /**
       * Klouzavý pás začíná TÝDEN PŘED vybraným dnem, takže se po otevření
       * narolovaná na něj - jinak by se člověk díval do minulosti. Dál už si
       * pás nikdo nesrovnává: zůstane tam, kde ho pustíš.
       */
      el.scrollLeft = smerPosunu === -1 ? el.scrollWidth - el.clientWidth : el.clientWidth;
    } else {
      el.scrollLeft = smerPosunu === -1 ? el.scrollWidth : 0;
    }
    uzOtevreno.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prvniDen]);

  /**
   * Po otevreni se nascrolluje tam, kde zacina PRVNI UDALOST zobrazeneho
   * tydne/dne (zadani 20. 9. 2026: „když otevřu kalendář, tak by to mohlo být
   * narolované primárně tam, kde začíná první událost toho týdne"), s pul
   * hodinou rezervy nad ni. Prazdny tyden -> rano jako driv.
   * Jen pri otevreni a pri prechodu na jiny tyden - po uprave udalosti
   * kalendar neposkakuje.
   */
  const naRolovanyTyden = useRef<string | null>(null);
  const prvniMinuta = useMemo(() => {
    let min: number | null = null;
    for (const den of days) {
      for (const e of podleDnu.get(den.key) ?? []) {
        if (e.kind === 'MIMO') continue;
        const od = minutesInZone(new Date(e.start), timezone);
        if (min === null || od < min) min = od;
      }
    }
    return min;
  }, [days, podleDnu, timezone]);
  // Klic = tyden + zacatek prvni udalosti. Udalosti noveho tydne dorazi ze
  // serveru az PO prepnuti dnu - driv se tak rolovalo podle prazdneho tydne
  // (na 7:00) a prvni udalosti byly useknute (20. 9. 2026). Ted se znovu
  // doroluje, jakmile se prvni udalost tydne zmeni.
  const klicTydne = days.length ? `${days[0].key}:${days.length}:${prvniMinuta ?? '-'}` : '';
  useEffect(() => {
    const el = rolovatko.current;
    if (!el || naRolovanyTyden.current === klicTydne) return;
    naRolovanyTyden.current = klicTydne;
    const minuta = prvniMinuta !== null ? Math.max(0, prvniMinuta - 30) : GRID_SCROLL_TO_HOUR * 60;
    const cil = ((minuta - GRID_START_HOUR * 60) * HOUR_PX) / 60;
    el.scrollTop = cil;
    // Pojistka: kdyby prohlizec po vykresleni rolovani vratil (obnova pozice).
    const srovnej = () => {
      if (Math.abs(el.scrollTop - cil) > 2) el.scrollTop = cil;
    };
    const snimek = requestAnimationFrame(srovnej);
    const pozdeji = window.setTimeout(srovnej, 150);
    return () => {
      cancelAnimationFrame(snimek);
      window.clearTimeout(pozdeji);
    };
  }, [klicTydne, prvniMinuta]);

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm overflow-hidden">
      {/* Hlavicka dnu zustava nad rolovanim. V mobilu je tyden sirsi nez
          displej, takze ma vlastni vodorovne rolovani; pas obdobi je o uroven
          vys a prebira tah, az kdyz je tyden dorolovany ke kraji. */}
      <div ref={vodorovne} data-vodorovne className="overflow-x-auto">
        <div
          className="min-w-[720px]"
          style={
            dniNaSirku && days.length > dniNaSirku
              ? { minWidth: `${(days.length / dniNaSirku) * 100}%` }
              : undefined
          }
        >
          <div className="grid border-b border-line" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)` }}>
            <div />
            {days.map((den) => {
              // Datum ze samotného klíče sloupce (1. 10. 2026) - z půlnoci
              // formátované v cizím pásmu vycházel předchozí den.
              const d = poledneDne(den.key);
              const cislo = new Intl.DateTimeFormat(kodJazyka(jazyk), {
                timeZone: 'UTC',
                day: 'numeric',
                month: 'numeric',
              }).format(d);
              const dow = new Date(`${den.key}T12:00:00.000Z`).getUTCDay();
              return (
                <div
                  key={den.key}
                  className={`px-2 py-2 text-center border-l border-line ${
                    den.key === dnesKey ? 'bg-brand-green/15 border-b-2 border-b-brand-green' : ''
                  }`}
                >
                  {/* DNESEK ZELENE A VETSI (zadani 20. 9. 2026: „zvyraznil bych
                      dnesni den, treba zelene, aby to bylo vyrazne, mozna
                      o neco vetsi velikost fontu"). */}
                  <span
                    className={`block text-[11px] font-heading uppercase tracking-wide ${
                      den.key === dnesKey ? 'text-brand-greenDeep dark:text-brand-green font-semibold' : 'text-muted'
                    }`}
                  >
                    {den.key === dnesKey
                      ? t('kalendar.dnesADen', { den: zkratkaDne(jazyk, dow) })
                      : zkratkaDne(jazyk, dow)}
                    {den.byArrangement && <span title={t('kalendar.jenPoDomluve')}> ·</span>}
                  </span>
                  <span className="flex items-center justify-center gap-0.5">
                    {den.key === dnesKey ? (
                      <span className="inline-block mt-0.5 rounded-pill bg-brand-green text-onAccent px-2.5 text-base font-heading font-bold tabular-nums">
                        {cislo}
                      </span>
                    ) : (
                      <span className="text-sm font-heading font-semibold text-ink tabular-nums">{cislo}</span>
                    )}
                    {/* Státní svátek (28. 9. 2026) - vlaječka, popis po kliknutí. */}
                    <ZnackaSvatku svatky={svatkyPodleDnu.get(den.key) ?? []} ukazZemi={viceZemi} />
                  </span>
                </div>
              );
            })}
          </div>

          {/* Celodenní pruh s dovolenými (19. 9. 2026) - nad hodinami, aby
              dovolená nepřikryla natáčení v mřížce. */}
          {nepritomnostPodleDnu && (
            <PruhNepritomnosti
              dny={days}
              podleDnu={nepritomnostPodleDnu}
              onOtevri={onOtevriNepritomnost}
              onNova={onNovaNepritomnost}
            />
          )}

          <div ref={rolovatko} data-kal-mrizka className="max-h-[62vh] overflow-y-auto">
            <div className="grid" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)` }}>
              <div className="relative" style={{ height: `${celkovaVyska}px` }}>
                {hodiny.map((h) => (
                  <div
                    key={h}
                    className="absolute right-2 -translate-y-1/2 text-[10px] font-body text-muted tabular-nums"
                    style={{ top: `${(h - GRID_START_HOUR) * HOUR_PX}px` }}
                  >
                    {h}:00
                  </div>
                ))}
              </div>

              {days.map((den) => (
                <div
                  key={den.key}
                  // Značka pro tlačítko „Dnes" (25. 11. 2026) - viz naDnesek().
                  data-kal-dnes={den.key === dnesKey ? '' : undefined}
                  className={`relative isolate border-l border-line ${den.key === dnesKey ? 'bg-brand-green/[0.06]' : ''}`}
                  style={{ height: `${celkovaVyska}px` }}
                  onDoubleClick={(e) => {
                    if (!onNovaBlokace) return;
                    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                    const y = e.clientY - rect.top;
                    const minuty = Math.max(0, Math.min(24 * 60 - 60, (y / HOUR_PX) * 60 + GRID_START_HOUR * 60));
                    onNovaBlokace(den.key, minuty);
                  }}
                >
                  {hodiny.map((h) => (
                    <div
                      key={h}
                      className="absolute left-0 right-0 border-t border-line/50"
                      style={{ top: `${(h - GRID_START_HOUR) * HOUR_PX}px` }}
                    />
                  ))}
                  {/* Cara „ted" v dnesnim sloupci (20. 9. 2026); od 29. 9. 2026
                      jako zvukova vlna - viz CaraTed.tsx. */}
                  {den.key === dnesKey && <CaraTed timezone={timezone} />}
                  {/* Mimo pracovni dobu studia */}
                  {den.openFrom !== null && den.openTo !== null && (
                    <>
                      <div
                        className="absolute left-0 right-0 bg-field/60 pointer-events-none"
                        style={{ top: 0, height: `${(den.openFrom * HOUR_PX) / 60}px` }}
                      />
                      <div
                        className="absolute left-0 right-0 bg-field/60 pointer-events-none"
                        style={{ top: `${(den.openTo * HOUR_PX) / 60}px`, bottom: 0 }}
                      />
                    </>
                  )}

                  {(() => {
                    const vDni = podleDnu.get(den.key) ?? [];
                    const casy = vDni.map((e) => ({
                      id: e.id,
                      od: minutesInZone(new Date(e.start), timezone),
                      do: minutesInZone(new Date(e.end), timezone) || 24 * 60,
                    }));
                    // Kdo s kym se prekryva a jak se o sirku podeli - viz
                    // rozvrhniPrekryvy (zadani 14. 9. 2026).
                    const rozvrh = rozvrhniPrekryvy(casy);
                    return vDni.map((e) => {
                    const od = minutesInZone(new Date(e.start), timezone);
                    const doo = minutesInZone(new Date(e.end), timezone) || 24 * 60;
                    const pozice = gridPosition(od, doo);
                    const misto = rozvrh.get(e.id) ?? { posun: 0, podil: 1, vrstva: 1 };
                    // U blokace je ve `state` jeji DRUH - natáčení a střih z něj poznaji
                    // svou barvu (14. 9. 2026: „je to strasne, kdyz jsou ty pole
                    // v kalendari po ulozeni bile"). Driv se sem posilalo natvrdo
                    // 'BLOCK', takze kazdy zapsany den zesedivel.
                    const barvy = eventColors(e.color, e.state);
                    /** Papír má míň než ~60 % sloupce - leží vedle jiného. */
                    const uzky = misto.podil < 0.6;
                    return (
                      <button
                        key={e.id}
                        type="button"
                        onClick={(ev) => onDetail(e, kotvaZ(ev.currentTarget))}
                        // Dvojklik na udalost ji upravi; do dne pod ni nesmi
                        // propadnout, jinak by se zakladala nova.
                        onDoubleClick={(ev) => {
                          ev.stopPropagation();
                          onUpravit?.(e);
                        }}
                        style={{
                          top: `${pozice.top}px`,
                          height: `${pozice.height}px`,
                          // Papiry na stole (21. 9. 2026) - viz
                          // rozvrhniPrekryvy. 1px mezera mezi sousedy.
                          left: `calc(${misto.posun * 100}% + 1px)`,
                          width: `calc(${misto.podil * 100}% - 2px)`,
                          // Papír zůstává ve své vrstvě i pod myší (21. 9. 2026:
                          // „chci dát pryč z kalendáře tu funkci, že když na
                          // událost najedu myší, tak vystoupí a překryje všechny
                          // ostatní. Detail zobrazíme jen klikem").
                          zIndex: misto.vrstva,
                          // Barva udalosti je pruhledna - pod ni se musi dat
                          // plny podklad, jinak by se prekryte udalosti slily.
                          backgroundColor: 'rgb(var(--c-surface))',
                          backgroundImage: `linear-gradient(${barvy.background}, ${barvy.background})`,
                          // Tenky lem v barve podkladu oddeli bublinu od te pod
                          // ni, jemny stin z ni udela papir lezici na stole
                          // (21. 9. 2026: „jako papiry na stole").
                          boxShadow: e.rezie
                            ? `0 0 0 2px ${BARVA_REZIE}, 0 2px 6px rgb(0 0 0 / 0.28)`
                            : '0 0 0 1px rgb(var(--c-surface)), 0 2px 6px rgb(0 0 0 / 0.28)',
                          borderColor: e.rezie ? BARVA_REZIE : barvy.border,
                          // Silny pruh vlevo nese barvu studia i tam, kde je
                          // podklad skoro pruhledny (14. 9. 2026).
                          borderLeftWidth: '3px',
                          color: barvy.text,
                        }}
                        // flex + justify-start: prohlizec sam sazi obsah
                        // tlacitka na SVISLY STRED, takze u ctyrhodinoveho
                        // bloku visel nazev uprostred prazdna (14. 9. 2026:
                        // „ten nazev udalosti by chtelo dat do leveho
                        // horniho rohu"). Sirku si radky drzi cele (vychozi
                        // items-stretch), jinak by se dlouhy nazev neorezal
                        // teckami, ale jen usekl.
                        className="absolute rounded border px-1.5 py-0.5 text-left overflow-hidden flex flex-col justify-start"
                      >
                        {/* Popisek je dvouřádkový (zadání 14. 9. 2026):
                            projekt - herec, pod tím ZVUKAŘ: jméno. Druhý řádek
                            se ukáže, jen když je na něj v bloku místo. */}
                        {/* Úzký papír (dva a víc vedle sebe) dá názvu dva
                            řádky místo useknutého „Stř…" - zvukař přijde na
                            řadu, až když je papír dost vysoký (21. 9. 2026). */}
                        {e.title.split('\n').map((radek, i) =>
                          i === 0 ? (
                            <span
                              key={i}
                              className={`block text-[10px] font-heading font-semibold leading-tight ${
                                uzky ? 'line-clamp-2 break-words' : 'truncate'
                              }`}
                            >
                              <IkonaDruhu druh={druhPrace(e)} velikost={14} />
                              {e.rezie && <IkonaRezie velikost={14} odkaz={e.hovorOdkaz ?? null} />}
                              {e.rezieKlient && <IkonaRezieKlienta velikost={14} jmeno={e.rezieKlient} />}
                              {/* Videohovor porady rovnou z události (28. 9. 2026). */}
                              {odkazHovoruPorady(e) && (
                                <IkonaHovoru velikost={14} odkaz={odkazHovoruPorady(e) as string} />
                              )}
                              {e.externi && <IkonaExterni velikost={13} />}
                              {radek}
                              {strihBezProjektu(e) && (
                                <span className="font-normal italic opacity-70"> {t('kalendar.bezProjektu')}</span>
                              )}
                            </span>
                          ) : (
                            pozice.height > (uzky ? 44 : 30) && (
                              <span key={i} className="block text-[9px] font-heading opacity-90 leading-tight truncate">
                                {/* Na papírku jen jméno zvukaře, slovo „ZVUKAŘ:"
                                    se u každé události jen opakuje (24. 9. 2026).
                                    V bublině s detailem zůstává. */}
                                {bezPredponyZvukar(radek)}
                              </span>
                            )
                          ),
                        )}
                        {pozice.height > (uzky ? 58 : 44) && (
                          <span className="block text-[9px] font-body opacity-70 tabular-nums truncate">
                            {minutesToTime(od)}–{minutesToTime(doo)} · {e.studioName}
                          </span>
                        )}
                      </button>
                    );
                    });
                  })()}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Měsíc: šest týdnů po sedmi dnech, v buňce jen štítky událostí. */
function MesicniPohled({
  days,
  podleDnu,
  svatkyPodleDnu,
  viceZemi,
  timezone,
  pasmoMrizky,
  onDetail,
  onUpravit,
  nepritomnostPodleDnu,
  onOtevriNepritomnost,
  onNovaVeDni,
}: {
  days: CalendarDay[];
  podleDnu: Map<string, CalendarEvent[]>;
  /** Státní svátky podle dnů (28. 9. 2026) - značka u čísla dne. */
  svatkyPodleDnu: Map<string, { zeme: Zeme; svatek: Svatek }[]>;
  /** Jsou vidět studia z obou zemí? Pak se u svátku píše i země. */
  viceZemi: boolean;
  timezone: string;
  /** Pásmo, ve kterém jsou DNY buněk - viz pasmoMrizky v CalendarBrowser. */
  pasmoMrizky: string;
  onDetail: (e: CalendarEvent, kotva?: Kotva) => void;
  /** Dvojklik na událost - otevře úpravu (19. 9. 2026). */
  onUpravit?: (e: CalendarEvent) => void;
  nepritomnostPodleDnu: Map<string, NepritomnostVKalendari[]> | null;
  onOtevriNepritomnost: (n: NepritomnostVKalendari) => void;
  /** Dvojklik do dne (19. 9. 2026) - přidává se i v měsíci. */
  onNovaVeDni: (denKey: string) => void;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const dnesKey = new Intl.DateTimeFormat('en-CA', { timeZone: pasmoMrizky }).format(new Date());
  // Týden začíná pondělkem (1) a končí nedělí (0) - stejně jako mřížka.
  const dnyVTydnu = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="bg-surface rounded-card border border-line shadow-sm overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line">
        {dnyVTydnu.map((d) => (
          <div key={d} className="px-2 py-2 text-center text-[11px] font-heading text-muted uppercase tracking-wide">
            {zkratkaDne(jazyk, d)}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((den) => {
          // Mimo studio je v mesici celé ve štítcích nahoře (i to na čas),
          // tak se tu nesmí ukázat podruhé.
          const udalosti = (podleDnu.get(den.key) ?? []).filter((e) => e.kind !== 'MIMO');
          const cislo = new Intl.DateTimeFormat(kodJazyka(jazyk), { timeZone: 'UTC', day: 'numeric' }).format(
            poledneDne(den.key),
          );
          return (
            <div
              key={den.key}
              // Značka pro tlačítko „Dnes" (25. 11. 2026) - viz naDnesek().
              data-kal-dnes={den.key === dnesKey ? '' : undefined}
              onDoubleClick={() => onNovaVeDni(den.key)}
              className={`min-h-[92px] border-t border-l border-line p-1.5 flex flex-col gap-1 ${
                den.inMonth ? '' : 'bg-paper'
              } ${den.key === dnesKey ? 'bg-brand-green/10 ring-2 ring-inset ring-brand-green' : ''}`}
            >
              <span className="flex items-center gap-0.5 self-start">
                {den.key === dnesKey ? (
                  <span className="rounded-pill bg-brand-green text-onAccent px-2 text-sm font-heading font-bold tabular-nums">
                    {t('kalendar.cisloDneADnes', { cislo })}
                  </span>
                ) : (
                  <span className={`text-xs font-heading tabular-nums ${den.inMonth ? 'text-ink' : 'text-muted'}`}>
                    {cislo}
                  </span>
                )}
                {/* Státní svátek (28. 9. 2026) - vlaječka, popis po kliknutí. */}
                <ZnackaSvatku svatky={svatkyPodleDnu.get(den.key) ?? []} ukazZemi={viceZemi} />
              </span>
              {/* Dovolené nahoře - stejně jako celodenní pruh v týdnu. */}
              {(nepritomnostPodleDnu?.get(den.key) ?? []).map((n) => (
                <CipNepritomnosti key={n.id} n={n} onOtevri={onOtevriNepritomnost} />
              ))}
              {udalosti.slice(0, 3).map((e) => {
                const barvy = eventColors(e.color, e.state);
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={(ev) => onDetail(e, kotvaZ(ev.currentTarget))}
                    onDoubleClick={(ev) => {
                      // Do dne pod udalosti nesmi propadnout - zalozila by se nova.
                      ev.stopPropagation();
                      onUpravit?.(e);
                    }}
                    style={{
                      backgroundColor: barvy.background,
                      borderColor: e.rezie ? BARVA_REZIE : barvy.border,
                      borderLeftWidth: '3px',
                      color: barvy.text,
                    }}
                    className="rounded px-1.5 py-0.5 text-[10px] font-heading text-left truncate border"
                    title={e.title}
                  >
                    {/* V měsíci je na řádek místo jen na to podstatné - název
                        a zvukař (20. 9. 2026: „nejsou tam vidět zvukaři"). */}
                    <IkonaDruhu druh={druhPrace(e)} velikost={14} />
                    {e.rezie && <IkonaRezie velikost={14} odkaz={e.hovorOdkaz ?? null} />}
                    {e.rezieKlient && <IkonaRezieKlienta velikost={14} jmeno={e.rezieKlient} />}
                    {/* Videohovor porady rovnou z události (28. 9. 2026). */}
                    {odkazHovoruPorady(e) && (
                      <IkonaHovoru velikost={14} odkaz={odkazHovoruPorady(e) as string} />
                    )}
                    {e.externi && <IkonaExterni velikost={13} />}
                    {e.title.split('\n')[0]}
                    {strihBezProjektu(e) && <span className="italic opacity-70"> {t('kalendar.bezProjektu')}</span>}
                    {(() => {
                      // „ZVUKAŘ:" není popisek, ale značka řádku v nadpisu
                      // události (viz page.tsx a bezPredponyZvukar) - zůstává
                      // česky v obou jazycích, jinak by se řádek nenašel.
                      const zv = e.title.split('\n').find((r) => r.startsWith('ZVUKAŘ:'));
                      return zv ? <span className="opacity-80"> · {bezPredponyZvukar(zv)}</span> : null;
                    })()}
                  </button>
                );
              })}
              {udalosti.length > 3 && (
                <span className="text-[10px] font-body text-muted">
                  {t('kalendar.dalsiUdalosti', { pocet: udalosti.length - 3 })}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Ručně zapsaná událost v kalendáři (zadání 14. 9. 2026: „když otevřu
 * kalendář z hlavního panelu, tak chci přidat ručně událost, která bude
 * obsahovat název projektu, herce (když to bude natáčení) nebo střih
 * a jméno zvukaře").
 *
 * NENÍ TO NABÍDKA TERMÍNŮ. Plánování s hercem - tedy nabídka, ze které si
 * herec vybírá - se pořád zakládá tlačítkem v detailu projektu a chodí o ní
 * e-mail. Tohle je jen zápis do kalendáře: co se kdy ve studiu doopravdy
 * děje. Do obsazenosti se počítá stejně jako blokace, takže se přes to
 * nedá naplánovat nic jiného.
 *
 * Ostatní druhy (svátek, údržba, dovolená) zůstávají obyčejná blokace
 * s popisem - projekt ani lidi u nich nedávají smysl.
 */
function UdalostForm({
  studios,
  vychozi,
  upravovana,
  timezone,
  projekty,
  herci,
  zvukari,
  onMimoStudio,
  onPorada,
  onSchuzka,
  onClose,
  onHotovo,
}: {
  studios: Studio[];
  /** Přepnutí nové události na poradu (21. 9. 2026). */
  onPorada?: (den: string, casOd: string, casDo: string) => void;
  /** Schůzky jsou samostatný kalendář, ne odnož porad (23. 9. 2026). */
  onSchuzka?: (den: string, casOd: string, casDo: string) => void;
  vychozi: { studioId: string; start: string; end: string };
  /**
   * Vybrání kalendáře Mimo studio (19. 9. 2026) - okno se vymění za jeho
   * vlastní, s datem a časem, které už byly vyplněné.
   */
  onMimoStudio?: (den: string, casOd: string, casDo: string) => void;
  /** Když je vyplněná, formulář existující událost UPRAVUJE (14. 9. 2026). */
  upravovana?: CalendarEvent | null;
  timezone: string;
  projekty: Volba[];
  herci: Volba[];
  zvukari: Volba[];
  onClose: () => void;
  onHotovo: () => void;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  /** Upravuje se frekvence z nabídky, ne ručně zapsaná událost (19. 9. 2026). */
  const jeFrekvence = upravovana?.kind === 'SLOT';
  const [studioId, setStudioId] = useState(upravovana?.studioId ?? vychozi.studioId);
  const [nazev, setNazev] = useState(
    upravovana && !jeFrekvence && !jePraceVeStudiu(upravovana.state) ? upravovana.title : '',
  );
  // Kalendář se otevírá kvůli natáčení, ne kvůli údržbě - proto je předvybrané.
  const [druh, setDruh] = useState(jeFrekvence ? 'NATACENI' : (upravovana?.state ?? 'NATACENI'));
  const [poznamka, setPoznamka] = useState(upravovana?.poznamka ?? '');
  const [projektId, setProjektId] = useState(upravovana?.udalost?.caflouProjectId ?? '');
  /**
   * DOHLEDÁNÍ PODLE JMÉNA (20. 9. 2026: „když dám editovat, tak pole zvukař
   * je prázdné").
   *
   * Události převzaté z Google kalendáře mají jen JMÉNO zvukaře nebo herce,
   * ne odkaz na účet - v úpravě pak políčko zůstávalo prázdné a uložení ho
   * smazalo. Jméno se proto v seznamu dohledá (bez diakritiky, titulů
   * a bez ohledu na velikost písmen).
   */
  const podleJmena = (seznam: Volba[], jmeno: string | null | undefined) => {
    const hledane = srovnejJmeno(jmeno ?? '');
    if (!hledane) return '';
    const shoda =
      seznam.find((v) => srovnejJmeno(v.label) === hledane) ??
      seznam.find((v) => srovnejJmeno(v.label).includes(hledane) || hledane.includes(srovnejJmeno(v.label)));
    return shoda?.id ?? '';
  };

  const [herecId, setHerecId] = useState(
    upravovana?.udalost?.actorUserId ?? podleJmena(herci, upravovana?.udalost?.actorName),
  );
  /**
   * HEREC U CASTINGU JE JEN TEXT (zadání 20. 9. 2026: „u castingu musí být
   * pole Herec čistě jen na psaný text. Nebudeme vybírat z databáze, protože
   * ho tam ještě logicky nemáme"). Na casting chodí lidi, kteří v portálu
   * účet nemají - vybírat je ze seznamu by nešlo.
   */
  const [herecText, setHerecText] = useState(upravovana?.udalost?.actorName ?? '');
  const [zvukarId, setZvukarId] = useState(
    upravovana?.udalost?.zvukarUserId ?? podleJmena(zvukari, upravovana?.udalost?.zvukarName),
  );
  /**
   * REŽIE ONLINE (zadání 23. 9. 2026). Předvyplní se tím, co kalendář sám
   * spočítal (první frekvence herce na projektu); odškrtnutím nebo
   * zaškrtnutím se u téhle jedné události uloží výjimka.
   */
  const [rezie, setRezie] = useState(upravovana?.rezie ?? false);
  /**
   * REŽII SI DĚLÁ KLIENT (12. 10. 2026). Předvyplní se tím, co kalendář
   * spočítal (první frekvence herce), odškrtnutím nebo zaškrtnutím se u téhle
   * jedné události uloží výjimka - stejně jako u naší režie na dálku. Totéž
   * si zaškrtává i klient sám v natáčecím plánu.
   */
  const [rezieKlienta, setRezieKlienta] = useState(Boolean(upravovana?.rezieKlient));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * ULOŽIT I TAK (zadání 23. 9. 2026: „měla by mít práva měnit cokoli
   * v kalendáři"). Když se událost s něčím kryje, portál to nejdřív řekne -
   * a nabídne uložení i tak. Castingy a domluvy vedle natáčení jsou běžné.
   */
  const [kolize, setKolize] = useState(false);

  /**
   * MÓD PLÁNOVÁNÍ (zadání 8. 10. 2026: „potřebuji nahoře v okně nějakou
   * ikonku, kde to přepne do módu plánování a tam se dá vybrat víc událostí
   * najednou na jeden týden, abychom nemuseli vyklikávat třeba pořád zvukaře
   * nebo studio“).
   *
   * VŠECHNO OSTATNÍ SE VYPLŇUJE JEDNOU. Druh, studio, projekt, herec,
   * zvukař i poznámka platí pro všechny zaškrtnuté dny; čas je u všech
   * stejný a doladí se pak tažením přímo v kalendáři. Jedno kliknutí na den
   * = jedna událost navíc, zapíšou se všechny jedním tlačítkem.
   *
   * JEN U NOVÉ UDÁLOSTI. Při úpravě existující se ikona nevykresluje -
   * „uložit změny na pět dnů najednou“ nedává smysl.
   */
  const [planovani, setPlanovani] = useState(false);
  const [dalsiDny, setDalsiDny] = useState<string[]>([]);
  /** Dny, na které se zápis nepovedl - jen ty se opakují při „Uložit i tak“. */
  const [nepovedlo, setNepovedlo] = useState<string[]>([]);

  const jePrace = jePraceVeStudiu(druh);
  const jeNataceni = druh === 'NATACENI';
  // Herce ma natáčení i casting; casting nemusi mit projekt (20. 9. 2026).
  const sHercem = maHerce(druh);
  // U castingu se projekt neřeší vůbec (20. 9. 2026: „to pole Projekt dej
  // úplně pryč ve chvíli, kdy zvolím typ práce Casting") - stačí herec.
  const sProjektem = druh !== 'CASTING';
  const herecPsany = druh === 'CASTING';

  /**
   * DATUM A ČAS OD–DO (zadání 14. 9. 2026: „potřebuji tam zadat i čas - od,
   * do"). Dvojklik do mřížky je jen návrh - do kolika se točí, ví člověk,
   * ne mřížka. Původně se zadávala jen délka v hodinách, takže konec šel
   * nastavit jen na celé hodiny od místa kliknutí.
   *
   * ČAS SE ČTE JAKO STĚNOVÝ ČAS VYBRANÉHO STUDIA, ne jako čas prohlížeče.
   * Když se v Praze zapisuje natáčení v Londýně, „10:00" znamená deset hodin
   * londýnských - jinak by se událost v kalendáři objevila o hodinu vedle.
   */
  const pasmoStudia = studios.find((s) => s.id === studioId)?.timezone ?? timezone;
  const navrh = new Date(upravovana?.start ?? vychozi.start);
  const navrhKonec = upravovana ? new Date(upravovana.end) : null;
  const navrhCasti = utcParts(navrh, pasmoStudia);
  const navrhOd = navrhCasti.hour * 60 + navrhCasti.minute;

  /**
   * `<input type="time">` bere jen dvouciferné hodiny - "5:00" zahodí a pole
   * zůstane prázdné. minutesToTime hodinu nedoplňuje (v mřížce se píše 5:00,
   * ne 05:00), takže se tu doplní zvlášť.
   */
  function proPole(minuty: number): string {
    const h = Math.floor(minuty / 60);
    const m = minuty % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  const [datum, setDatum] = useState(
    `${navrhCasti.year}-${String(navrhCasti.month).padStart(2, '0')}-${String(navrhCasti.day).padStart(2, '0')}`,
  );
  const [od, setOd] = useState(proPole(navrhOd));
  const [doKdy, setDoKdy] = useState(
    proPole(
      navrhKonec
        ? (utcParts(navrhKonec, pasmoStudia).hour * 60 + utcParts(navrhKonec, pasmoStudia).minute) || 24 * 60
        : Math.min(24 * 60 - 30, navrhOd + 4 * 60),
    ),
  );

  function naMinuty(hodnota: string): number | null {
    const shoda = /^(\d{1,2}):(\d{2})$/.exec(hodnota.trim());
    if (!shoda) return null;
    const h = Number(shoda[1]);
    const m = Number(shoda[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }

  const denCasti = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datum);
  const minutyOd = naMinuty(od);
  const minutyDo = naMinuty(doKdy);
  const casSedi = Boolean(denCasti) && minutyOd !== null && minutyDo !== null && minutyDo > minutyOd;

  const start =
    denCasti && minutyOd !== null
      ? zonedToUtc(Number(denCasti[1]), Number(denCasti[2]), Number(denCasti[3]), minutyOd, pasmoStudia)
      : navrh;
  const konec =
    denCasti && minutyDo !== null
      ? zonedToUtc(Number(denCasti[1]), Number(denCasti[2]), Number(denCasti[3]), minutyDo, pasmoStudia)
      : new Date(start.getTime() + 4 * 60 * 60 * 1000);

  /**
   * TÝDNY SE ROLUJÍ STEJNĚ JAKO KALENDÁŘ (zadání 8. 10. 2026: „v tom
   * plánování více událostí by mělo jít vybírat rolovat i týdny, tak jako
   * v normálním kalendáři - stejná funkce, animace posouvání pásu").
   *
   * Tentýž nápad jako velký pás výš: vedle sebe leží tři týdny a roluje je
   * přímo prohlížeč, takže prst i touchpad táhnou pruh sami a plynule.
   * Rozdíl je, že se tu není na co ptát serveru - jakmile pás dojede
   * k sousedovi, posune se jen číslo týdne a pás se bez animace vrátí
   * doprostřed; na obrazovce se nic nehne.
   */
  const [tydenPosun, setTydenPosun] = useState(0);
  const pasDnu = useRef<HTMLDivElement | null>(null);
  const prepisujemeTyden = useRef(false);

  /** Pondělí týdne, ve kterém leží vybrané datum. */
  const pondeliZakladu: number | null = (() => {
    if (!denCasti) return null;
    const vybrany = Date.UTC(Number(denCasti[1]), Number(denCasti[2]) - 1, Number(denCasti[3]));
    // getUTCDay(): neděle = 0. U nás týden začíná pondělím.
    const odPondeli = (new Date(vybrany).getUTCDay() + 6) % 7;
    return vybrany - odPondeli * 86_400_000;
  })();

  /** Po–Ne týdne vzdáleného `posun` týdnů od toho s vybraným datem. */
  function tydenDnu(posun: number): string[] {
    if (pondeliZakladu === null) return [];
    const pondeli = pondeliZakladu + posun * 7 * 86_400_000;
    return Array.from({ length: 7 }, (_, i) => new Date(pondeli + i * 86_400_000).toISOString().slice(0, 10));
  }

  /** Tři týdny na pásu: předchozí, zobrazený, následující. */
  const pasTydnu = [tydenPosun - 1, tydenPosun, tydenPosun + 1].map((posun) => ({
    posun,
    dny: tydenDnu(posun),
  }));

  /**
   * Dny, na které se událost zapíše. Mimo mód plánování je to jeden den.
   *
   * Zaškrtnuté dny se už NEOŘEZÁVAJÍ na zobrazený týden (8. 10. 2026) -
   * když jdou týdny rolovat, je přechod přes neděli záměr, ne omyl. Aby
   * nebylo vybrané nic neviditelného, vypisují se pod pásem.
   */
  const dnyKZapisu = planovani ? Array.from(new Set([datum, ...dalsiDny])).sort() : [datum];

  /** „Út 13. 10." - do tlačítek a do hlášky, který den se nepovedl. */
  function popisDne(den: string): string {
    const [y, m, d] = den.split('-').map(Number);
    return new Intl.DateTimeFormat(kodJazyka(jazyk), {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'numeric',
    }).format(new Date(Date.UTC(y, m - 1, d, 12)));
  }

  /** „5. 10. – 11. 10." nad pásem, ať je poznat, kde se člověk nachází. */
  function popisTydne(dny: string[]): string {
    if (dny.length === 0) return '';
    const kratce = (den: string) => {
      const [y, m, d] = den.split('-').map(Number);
      return new Intl.DateTimeFormat(kodJazyka(jazyk), {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'numeric',
      }).format(new Date(Date.UTC(y, m - 1, d, 12)));
    };
    return `${kratce(dny[0])} – ${kratce(dny[6])}`;
  }

  function prepniDen(den: string) {
    // Hlavní datum se neodklikává - od něj se počítá čas i základní týden.
    if (den === datum) return;
    setDalsiDny((d) => (d.includes(den) ? d.filter((x) => x !== den) : [...d, den]));
    setNepovedlo([]);
    setKolize(false);
  }

  // --- rolování pásu týdnů --------------------------------------------
  const sirkaTydne = () => pasDnu.current?.clientWidth ?? 0;

  /** Po výměně obsahu pás okamžitě (bez animace) na prostřední týden. */
  useLayoutEffect(() => {
    const el = pasDnu.current;
    if (!el) return;
    const puvodni = el.style.scrollBehavior;
    el.style.scrollBehavior = 'auto';
    el.scrollLeft = sirkaTydne();
    el.style.scrollBehavior = puvodni;
    prepisujemeTyden.current = false;
  }, [tydenPosun, planovani]);

  /** Pás se zastavil - jsme u souseda? Pak přepnout týden. */
  useEffect(() => {
    const el = pasDnu.current;
    if (!el) return;
    let casovac: number | undefined;
    const maScrollEnd = 'onscrollend' in window;
    const dojelo = () => {
      if (!pasDnu.current || prepisujemeTyden.current) return;
      const sirka = sirkaTydne();
      if (sirka <= 0) return;
      const pole = Math.round(pasDnu.current.scrollLeft / sirka);
      if (pole === 1) return;
      prepisujemeTyden.current = true;
      setTydenPosun((p) => p + (pole < 1 ? -1 : 1));
    };
    const prirolovani = () => {
      if (maScrollEnd) return;
      window.clearTimeout(casovac);
      casovac = window.setTimeout(dojelo, 120);
    };
    el.addEventListener('scroll', prirolovani, { passive: true });
    if (maScrollEnd) el.addEventListener('scrollend', dojelo);
    return () => {
      window.clearTimeout(casovac);
      el.removeEventListener('scroll', prirolovani);
      if (maScrollEnd) el.removeEventListener('scrollend', dojelo);
    };
  }, [planovani]);

  /**
   * Šipky dělají totéž co tah prstem - ať to na počítači jde myší.
   *
   * POJISTKA, KDYŽ PLYNULÉ ROLOVÁNÍ NEPROBĚHNE. `behavior: 'smooth'` umí
   * prohlížeč potichu zahodit - na skryté kartě, při zapnutém „omezit pohyb“
   * v systému nebo když už jiná animace běží. Pás pak zůstane stát a týden
   * by se nepřepnul vůbec, což je horší než přepnutí bez animace. Po půl
   * vteřině se proto zkontroluje, jestli se pás hnul, a když ne, přepne se
   * týden natvrdo.
   */
  function posunTyden(smer: -1 | 1) {
    const el = pasDnu.current;
    if (!el) return;
    const cil = sirkaTydne() * (1 + smer);
    el.scrollTo({ left: cil, behavior: 'smooth' });
    window.setTimeout(() => {
      const porad = pasDnu.current;
      if (!porad || prepisujemeTyden.current) return;
      if (Math.abs(porad.scrollLeft - cil) > 4) {
        prepisujemeTyden.current = true;
        setTydenPosun((p) => p + smer);
      }
    }, 500);
  }

  /**
   * TOUCHPAD (zadání 8. 10. 2026: „mělo by jít rolovat i posunem na
   * touchpadu").
   *
   * Vodorovné rolování si prohlížeč řeší sám, jenže tenhle pás je jen úzký
   * řádek: dva prsty se nad ním skoro vždycky vyhodnotí jako SVISLÝ posun,
   * ten mu nepatří a místo týdnů se pohne stránka. Bere se proto ta osa,
   * která právě převažuje - a jede to stejnou animací jako šipky.
   *
   * JEDNO ŠŤOUCHNUTÍ = JEDEN TÝDEN. Touchpad posílá po gestu ještě desítky
   * doběhových událostí, takže by jinak proletěl půl roku; proto ta
   * prodleva a práh.
   */
  useEffect(() => {
    const el = pasDnu.current;
    if (!el || !planovani) return;
    let naposled = 0;
    const kolecko = (e: WheelEvent) => {
      const posun = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(posun) < 2) return;
      // Pás si gesto bere celé, ať pod ním neujíždí formulář.
      e.preventDefault();
      const ted = performance.now();
      if (ted - naposled < 420 || Math.abs(posun) < 6) return;
      naposled = ted;
      posunTyden(posun > 0 ? 1 : -1);
    };
    // `passive: false` - jinak by preventDefault neplatil.
    el.addEventListener('wheel', kolecko, { passive: false });
    return () => el.removeEventListener('wheel', kolecko);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planovani]);


  /**
   * ZVUKAŘI JEN Z TOHOHLE STUDIA (zadání 20. 9. 2026: „hlavně by nemělo jít
   * přiřadit zvukaře a mělo by to jen nabízet zvukaře v Brně na brněnské
   * frekvence a pražské na Prahu").
   *
   * Nabídka tedy neřadí, ale FILTRUJE - na brněnskou frekvenci se pražský
   * zvukař vybrat nedá. Dvě pojistky, ať se formulář nezasekne:
   *   1. když v tom studiu zatím nikdo zaškrtnutý není, nabízejí se všichni
   *      (jinak by po nasazení nešla zapsat jediná frekvence),
   *   2. kdo je u události napsaný už teď, v nabídce zůstane - úprava starého
   *      záznamu nemá ticho smazat jméno, které v něm je.
   */
  /** Jméno studia, ke kterému se událost píše - do popisku u pole Zvukař. */
  const nazevStudiaVOkne = studios.find((s) => s.id === studioId)?.shortName ?? t('kalendar.tohotoStudia');

  const zvukariProStudio = useMemo(() => {
    const vlastni = zvukari.filter((z) => z.studia && z.studia.includes(studioId));
    if (vlastni.length === 0) return zvukari;
    const vStudiu = [...vlastni, ...zvukari.filter((z) => z.vsude && !vlastni.includes(z))];
    const uzNapsany = zvukari.find((z) => z.id === zvukarId && !vStudiu.some((v) => v.id === z.id));
    return uzNapsany ? [...vStudiu, uzNapsany] : vStudiu;
  }, [zvukari, studioId, zvukarId]);

  // Přepnutí studia: kdo v novém studiu netočí, se odznačí. Jinak by v poli
  // zůstal někdo, koho tam vybrat nešlo.
  const posledniStudio = useRef(studioId);
  useEffect(() => {
    if (posledniStudio.current === studioId) return;
    posledniStudio.current = studioId;
    if (zvukarId && !zvukari.some((z) => z.id === zvukarId && (z.vsude || (z.studia && z.studia.includes(studioId))))) {
      const vStudiu = zvukari.filter((z) => z.studia && z.studia.includes(studioId));
      if (vStudiu.length > 0) setZvukarId('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studioId]);

  const projekt = projekty.find((p) => p.id === projektId);
  const herec = herci.find((h) => h.id === herecId);
  /** Jméno herce do uložení: u castingu napsané, jinak vybrané ze seznamu. */
  const herecJmeno = herecPsany ? herecText.trim() : (herec?.label ?? '');
  const zvukar = zvukari.find((z) => z.id === zvukarId);

  // U frekvence je herec dany nabidkou a zvukar se teprve doplnuje -
  // povinny je jen u strihu, na ktery se frekvence predelava.
  const chybi =
    !casSedi ||
    (jeFrekvence
      ? jeNataceni
        ? false
        : jePrace
          ? !zvukar
          : !nazev.trim()
      : jePrace
        ? // Projekt, herec ani zvukař nejsou povinné (21. 9. 2026: „zruš
          // povinné pole zvukař a název projektu a herec, když zakládám
          // novou událost") - často se ví jen, že studio je obsazené, a
          // zbytek se doplní později dvojklikem.
          false
        : // Úklid nemá co vyplňovat (29. 9. 2026) - stačí studio a čas.
          jeBezUdaju(druh)
          ? false
          : !nazev.trim());

  /** Zrušení frekvence z kalendáře (19. 9. 2026). */
  async function zrusFrekvenci() {
    if (!upravovana || !window.confirm(t('kalendar.opravduZrusitFrekvenci'))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/kalendar/terminy?id=${encodeURIComponent(upravovana.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || t('kalendar.zruseniSelhalo'));
        return;
      }
      onHotovo();
    } catch {
      setError(t('kalendar.zruseniSelhalo'));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Smazání ručně zapsané události přímo z úpravy (20. 9. 2026: „upravit,
   * smazat se bude řešit v tom editu, když poklepeš dvakrát").
   */
  async function smazUdalost() {
    if (!upravovana || !window.confirm(t('kalendar.opravduSmazatUdalost'))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/kalendar/blokace?id=${encodeURIComponent(upravovana.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error || t('kalendar.smazaniSelhalo'));
        return;
      }
      onHotovo();
    } catch {
      setError(t('kalendar.smazaniSelhalo'));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Tělo jednoho zápisu. V módu plánování se liší jen DEN - druh, studio,
   * projekt, herec, zvukař i poznámka jsou u všech stejné, o to tu jde.
   */
  function telo(den: string, presto: boolean) {
    const [y, m, d] = den.split('-').map(Number);
    const zacatek = minutyOd !== null ? zonedToUtc(y, m, d, minutyOd, pasmoStudia) : start;
    const skonci = minutyDo !== null ? zonedToUtc(y, m, d, minutyDo, pasmoStudia) : konec;
    return {
      studioId,
      start: zacatek.toISOString(),
      end: skonci.toISOString(),
      kind: druh,
      note: poznamka.trim() || undefined,
      ...(presto ? { presto: true } : {}),
      ...(jePrace
        ? {
            /**
             * PROJEKT SE DÁ Z UDÁLOSTI ODEBRAT (oprava 19. 11. 2026: „když mám
             * událost s názvem projektu a máme tam střih, tak chci odstranit
             * jen projekt a nechat tam střih bez projektu").
             *
             * Rozhoduje VYBRANÉ ID, ne dohledaný projekt. Do té doby se při
             * prázdném poli sáhlo zpátky po původním projektu - a protože
             * dokončené projekty se v nabídce vůbec neukazují (`bezDokoncenych`),
             * nešel odebrat ani omylem. Záloha z uložené události proto platí
             * jen pro NÁZEV, a jen když id pořád nějaké je.
             */
            caflouProjectId: sProjektem ? projektId : '',
            // Bez firmy (zadání 14. 9. 2026: „firma je tady zbytečná“).
            projectName:
              sProjektem && projektId
                ? (projekt?.nazev ?? projekt?.label ?? upravovana?.udalost?.projectName ?? '')
                : '',
            // U castingu je herec jen jméno - zadny ucet k nemu neni.
            actorUserId: sHercem && !herecPsany ? (herec?.id ?? '') : '',
            actorName: sHercem ? herecJmeno : '',
            zvukarUserId: zvukar?.id ?? '',
            zvukarName: zvukar?.label ?? '',
            // Režie online (23. 9. 2026) - ukládá se jen u natáčení.
            ...(jeNataceni || druh === 'CASTING' ? { rezieOnline: rezie } : {}),
            // Režie klienta (12. 10. 2026) - jen u firmy, která ji má nastavenou.
            ...(jeNataceni && upravovana?.rezieKlientFirmy ? { rezieKlienta } : {}),
          }
        : // U úklidu se název nepíše, doplní se z popisku druhu -
          // v kalendáři pak stojí „Úklid studia“, ne prázdno.
          { title: jeBezUdaju(druh) ? nazevDruhu(t, druh) : nazev }),
    };
  }

  async function uloz(presto = false) {
    setBusy(true);
    setError(null);
    if (!presto) {
      setKolize(false);
      setNepovedlo([]);
    }
    try {
      // ÚPRAVA EXISTUJÍCÍ - jeden zápis, mód plánování se jí netýká.
      if (upravovana) {
        const res = await fetch(
          jeFrekvence
            ? `/api/kalendar/terminy?id=${encodeURIComponent(upravovana.id)}`
            : `/api/kalendar/blokace?id=${encodeURIComponent(upravovana.id)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(telo(datum, presto)),
          },
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.error || t('kalendar.ulozeniSelhalo'));
          setKolize(Boolean(data?.kolize));
          return;
        }
        onHotovo();
        return;
      }

      /**
       * NOVÁ UDÁLOST, TŘEBA I NĚKOLIK (8. 10. 2026). Zapisuje se den po dni
       * a čeká se na každý - server hlídá kolize proti tomu, co už v kalendáři
       * je, a při souběžných zápisech by si dva nové dny nemusely všimnout
       * jeden druhého.
       *
       * CO NEPROŠLO, ZŮSTANE V `nepovedlo` a „Uložit i tak“ zkusí už jen
       * ty dny. Dvakrát zapsaný úterý by byl horší než chybějící středa.
       */
      const dny = presto && nepovedlo.length > 0 ? nepovedlo : dnyKZapisu;
      const selhaly: string[] = [];
      let duvod: string | null = null;
      let naslaKolize = false;
      for (const den of dny) {
        const res = await fetch('/api/kalendar/blokace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(telo(den, presto)),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          selhaly.push(den);
          duvod = data?.error || duvod;
          if (data?.kolize) naslaKolize = true;
        }
      }

      if (selhaly.length > 0) {
        setNepovedlo(selhaly);
        setKolize(naslaKolize);
        setError(
          dny.length > 1
            ? t('kalendar.planovaniCastSelhala', {
                dny: selhaly.map(popisDne).join(', '),
                duvod: duvod || t('kalendar.ulozeniSelhalo'),
              })
            : duvod || t('kalendar.ulozeniSelhalo'),
        );
        return;
      }
      onHotovo();
    } catch {
      setError(t('kalendar.ulozeniSelhalo'));
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    'rounded-lg border border-line bg-field px-3 py-2 text-ink font-heading text-sm outline-none focus:border-brand-purple w-full';

  return (
    <div className="bg-surface rounded-card border-2 border-brand-purple shadow-sm p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">
            {jeFrekvence
              ? t('kalendar.upravaFrekvence')
              : upravovana
                ? t('kalendar.upravaUdalosti')
                : t('kalendar.novaUdalost')}
          </h2>
          <p className="text-sm font-body text-muted m-0 mt-1 capitalize">
            {new Intl.DateTimeFormat(kodJazyka(jazyk), {
              timeZone: pasmoStudia,
              weekday: 'long',
              day: 'numeric',
              month: 'numeric',
            }).format(start)}{' '}
            <span className="tabular-nums">
              {minutesToTime(minutesInZone(start, pasmoStudia))}–{minutesToTime(minutesInZone(konec, pasmoStudia))}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* MÓD PLÁNOVÁNÍ (zadání 8. 10. 2026). Jen u nové události - při
              úpravě existující by „uložit na pět dnů“ nedávalo smysl. */}
          {!upravovana && !jeFrekvence && (
            <button
              type="button"
              onClick={() => {
                setPlanovani((p) => !p);
                setDalsiDny([]);
                setTydenPosun(0);
                setNepovedlo([]);
                setKolize(false);
              }}
              aria-pressed={planovani}
              title={planovani ? t('kalendar.planovaniVypnout') : t('kalendar.planovaniZapnout')}
              aria-label={planovani ? t('kalendar.planovaniVypnout') : t('kalendar.planovaniZapnout')}
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-pill border transition-colors ${
                planovani
                  ? 'border-brand-purple bg-brand-purple text-white'
                  : 'border-line text-muted hover:border-brand-purple hover:text-ink'
              }`}
            >
              <IkonaTydne />
            </button>
          )}
          <button type="button" onClick={onClose} aria-label={t('obecne.zavrit')} className="text-muted hover:text-ink text-lg leading-none">
            ×
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('kalendar.poleDruh')}</span>
          {/* JEN ČTYŘI VOLBY (28. 9. 2026). Druh upravované události se přidá
              navíc, aby se stará blokace („Údržba", „Jiné") při úpravě tiše
              nepřeklopila na Natáčení. Mimo studio není blok ve studiu, takže
              vymění celé okno za formulář nepřítomnosti - stejně jako když se
              vybere v nabídce Kalendář. */}
          <VyberPole
            value={druh}
            onChange={(e) => {
              if (e.target.value === '__mimo__') {
                onMimoStudio?.(datum, od, doKdy);
                return;
              }
              setDruh(e.target.value);
            }}
            className={inputClass}
          >
            {[...DRUHY_K_ZALOZENI, ...(DRUHY_K_ZALOZENI.includes(druh as never) ? [] : [druh])].map(
              (key) => (
                <option key={key} value={key}>
                  {nazevDruhu(t, key)}
                </option>
              ),
            )}
            {onMimoStudio && <option value="__mimo__">{nazevMimo(t)}</option>}
          </VyberPole>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('kalendar.poleKalendar')}</span>
          <VyberPole
            value={studioId}
            onChange={(e) => {
              if (e.target.value === '__mimo__') {
                onMimoStudio?.(datum, od, doKdy);
                return;
              }
              if (e.target.value === '__porada__') {
                onPorada?.(datum, od, doKdy);
                return;
              }
              if (e.target.value === '__schuzka__') {
                onSchuzka?.(datum, od, doKdy);
                return;
              }
              setStudioId(e.target.value);
            }}
            className={inputClass}
          >
            {studios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.shortName}
              </option>
            ))}
            {onMimoStudio && <option value="__mimo__">{nazevMimo(t)}</option>}
            {onPorada && <option value="__porada__">{nazevPorad(t)}</option>}
            {onSchuzka && <option value="__schuzka__">{nazevSchuzek(t)}</option>}
          </VyberPole>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">{t('kalendar.poleDatum')}</span>
          <DatumPole
            value={datum}
            onChange={(e) => setDatum(e.target.value)}
            className={`${inputClass} tabular-nums`}
          />
        </label>
      </div>

      {/* Čas od-do místo délky (zadání 14. 9. 2026). Krok po půlhodinách -
          frekvence se plánují na půlhodiny, ne na minuty. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">
            {t('kalendar.poleOd')} <span className="text-danger">*</span>
          </span>
          <input
            type="time"
            step={1800}
            value={od}
            onChange={(e) => setOd(e.target.value)}
            className={`${inputClass} tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-body text-ink">
            {t('kalendar.poleDo')} <span className="text-danger">*</span>
          </span>
          <input
            type="time"
            step={1800}
            value={doKdy}
            onChange={(e) => setDoKdy(e.target.value)}
            className={`${inputClass} tabular-nums`}
          />
        </label>
        <div className="flex flex-col gap-1.5 justify-end pb-2.5">
          {casSedi ? (
            <span className="text-xs font-body text-muted tabular-nums">
              {(() => {
                const hodin = (((minutyDo ?? 0) - (minutyOd ?? 0)) / 60).toLocaleString(kodJazyka(jazyk), {
                  maximumFractionDigits: 1,
                });
                return pasmoStudia !== timezone
                  ? t('kalendar.delkaHodinMistni', { hodin })
                  : t('kalendar.delkaHodin', { hodin });
              })()}
            </span>
          ) : (
            <span className="text-xs font-body text-danger">{t('kalendar.konecPoZacatku')}</span>
          )}
        </div>
      </div>

      {/* DNY TÝDNE V MÓDU PLÁNOVÁNÍ (8. 10. 2026). Tři týdny vedle sebe na
          pásu, který roluje prohlížeč - stejně jako samotný kalendář. */}
      {planovani && (
        <div className="flex flex-col gap-2 rounded-card border border-brand-purple/50 bg-tint p-3">
          <div className="flex items-center gap-2">
            <span className="font-heading text-xs font-semibold uppercase tracking-wide text-brand-purpleDark dark:text-brand-purpleLight">
              {t('kalendar.planovaniDny')}
            </span>
            <span className="font-body text-xs tabular-nums text-muted">{popisTydne(pasTydnu[1].dny)}</span>
            <span className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => posunTyden(-1)}
                aria-label={t('kalendar.planovaniPredchoziTyden')}
                title={t('kalendar.planovaniPredchoziTyden')}
                className="grid h-7 w-7 place-items-center rounded-pill border border-line bg-surface font-heading text-sm text-muted transition-colors hover:border-brand-purple hover:text-ink"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => posunTyden(1)}
                aria-label={t('kalendar.planovaniDalsiTyden')}
                title={t('kalendar.planovaniDalsiTyden')}
                className="grid h-7 w-7 place-items-center rounded-pill border border-line bg-surface font-heading text-sm text-muted transition-colors hover:border-brand-purple hover:text-ink"
              >
                ›
              </button>
            </span>
          </div>

          <div
            ref={pasDnu}
            className="overflow-x-auto snap-x snap-mandatory [overscroll-behavior-x:contain] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div className="flex items-start">
              {pasTydnu.map((tyden) => (
                <div key={tyden.dny[0] ?? tyden.posun} className="w-full shrink-0 snap-start">
                  <div className="flex flex-wrap gap-1.5">
                    {tyden.dny.map((den) => {
                      const hlavni = den === datum;
                      const vybrany = hlavni || dalsiDny.includes(den);
                      return (
                        <button
                          key={den}
                          type="button"
                          onClick={() => prepniDen(den)}
                          aria-pressed={vybrany}
                          className={`rounded-pill border px-3 py-1.5 font-heading text-xs tabular-nums capitalize transition-colors ${
                            vybrany
                              ? 'border-brand-green bg-brand-green text-onAccent'
                              : 'border-line bg-surface text-muted hover:border-brand-purple hover:text-ink'
                          } ${hlavni ? 'cursor-default' : ''}`}
                        >
                          {popisDne(den)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Co je vybrané jinde než v právě viděném týdnu, by jinak zmizelo
              z očí - proto se to vypisuje (8. 10. 2026). */}
          {dnyKZapisu.length > 1 && (
            <span className="font-body text-xs text-ink">
              {t('kalendar.planovaniVybrano', { dny: dnyKZapisu.map(popisDne).join(', ') })}
            </span>
          )}

          <span className="font-body text-xs text-muted">{t('kalendar.planovaniPopis')}</span>
        </div>
      )}

      {jePrace ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {sProjektem && (
            <label className="flex flex-col gap-1.5 sm:col-span-1">
              <span className="text-sm font-body text-ink">
                {t('kalendar.poleProjekt')}
              </span>
              {/* Stejné hledání psaním jako u výkazů - projektů jsou stovky.
                  Dokončené se ale nenabízejí (29. 9. 2026: „už by neměl jít
                  přidat projekt, který už je v dokončených, je to zbytečné") -
                  natáčet se dokončená kniha nebude. Na výkazu to platí
                  obráceně, proto je to přepínač, ne pravidlo v komponentě. */}
              <VyberProjektu
                projekty={projekty}
                hodnota={projektId}
                onZmena={setProjektId}
                bezDokoncenych
              />
            </label>
          )}

          {/* Herec jen u natáčení. U střihu žádný není a prázdné pole by tam
              jen strašilo (zadání 14. 9. 2026). */}
          {sHercem && jeFrekvence && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-body text-ink">{t('kalendar.poleHerec')}</span>
              {/* Herec patri k nabidce - jiny herec = jina nabidka. */}
              <span className="rounded-lg border border-line bg-field px-3 py-2 text-muted font-heading text-sm">
                {upravovana?.udalost?.actorName ?? '—'}
              </span>
            </div>
          )}
          {sHercem && !jeFrekvence && herecPsany && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-body text-ink">
                {t('kalendar.poleHerec')}
              </span>
              <input
                value={herecText}
                onChange={(e) => setHerecText(e.target.value)}
                placeholder={t('kalendar.napisteJmenoHerce')}
                className={inputClass}
              />
            </label>
          )}
          {sHercem && !jeFrekvence && !herecPsany && (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-body text-ink">
                {t('kalendar.poleHerec')}
              </span>
              <VyberProjektu
                projekty={herci}
                hodnota={herecId}
                onZmena={setHerecId}
                placeholder={t('kalendar.zacnetePsatHerce')}
                prazdnyText={t('kalendar.herceNenasli')}
                popisZruseni={t('kalendar.zrusitVyberHerce')}
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">
              {/* Povinný jen u frekvence předělávané na střih - ta bez
                  zvukaře nedává smysl. Ručně zapsaná událost ho mít nemusí
                  (21. 9. 2026). */}
              {t('kalendar.poleZvukar')} {jeFrekvence && !jeNataceni && <span className="text-danger">*</span>}
              {/* Ať je jasné, proč v nabídce nejsou všichni (20. 9. 2026). */}
              <span className="text-muted font-normal"> {t('kalendar.jenZeStudia', { nazev: nazevStudiaVOkne })}</span>
            </span>
            <VyberProjektu
              projekty={zvukariProStudio}
              hodnota={zvukarId}
              onZmena={setZvukarId}
              placeholder={t('kalendar.zacnetePsatZvukare')}
              prazdnyText={t('kalendar.zvukareNemame')}
              popisZruseni={t('kalendar.zrusitVyberZvukare')}
            />
          </label>
        </div>
      ) : jeBezUdaju(druh) ? (
        /* ÚKLID STUDIA (29. 9. 2026: „bude stačit jen ve kterém studiu a čas
           od kdy do kdy"). Žádné pole navíc - kdo uklízí a co se uklízí se
           z kalendáře nikdo neptá a prázdný „Popis" by se jen přeskakoval.
           Název události doplní kalendář z popisku druhu. */
        <p className="text-xs font-body text-muted m-0">{t('kalendar.uklidBezUdaju')}</p>
      ) : (
        <label className="flex flex-col gap-1.5">
          {/* U externího pronájmu se ptáme rovnou na jméno (28. 9. 2026) -
              „Popis" by svedl k tomu, že tam zůstane prázdno nebo „pronájem". */}
          <span className="text-sm font-body text-ink">
            {druh === 'BOOKING' ? t('kalendar.poleKdoPronajima') : t('kalendar.polePopis')}
          </span>
          <input
            autoFocus
            value={nazev}
            onChange={(e) => setNazev(e.target.value)}
            placeholder={druh === 'BOOKING' ? t('kalendar.pronajemPlaceholder') : t('kalendar.popisPlaceholder')}
            className={inputClass}
          />
        </label>
      )}

      {/* REŽIE ONLINE (23. 9. 2026) - u natáčení. Zaškrtnutí drží kalendář
          sám u první frekvence herce na projektu, tady se dá přebít. */}
      {(jeNataceni || druh === 'CASTING') && (
        <label className="flex items-start gap-2.5 rounded-lg border border-line bg-field px-3 py-2.5">
          <input
            type="checkbox"
            checked={rezie}
            onChange={(e) => setRezie(e.target.checked)}
            className="mt-0.5"
          />
          <span className="text-sm font-body text-ink">
            {t('kalendar.rezieNaDalku')}
            <span className="block text-xs text-muted">{t('kalendar.rezieNaDalkuPopis')}</span>
          </span>
        </label>
      )}

      {/* REŽII SI DĚLÁ KLIENT (12. 10. 2026) - nabízí se jen u projektu firmy,
          která to má na kartě nastavenou. První frekvenci má zaškrtnutou sama,
          další si zaškrtává člověk od klienta v natáčecím plánu; tady se to dá
          udělat i za něj, když to domluví telefonem. */}
      {jeNataceni && upravovana?.rezieKlientFirmy && (
        <label className="flex items-start gap-2.5 rounded-lg border border-line bg-field px-3 py-2.5">
          <input
            type="checkbox"
            checked={rezieKlienta}
            onChange={(e) => setRezieKlienta(e.target.checked)}
            className="mt-0.5"
          />
          <span className="text-sm font-body text-ink">
            {t('kalendar.rezieKlientaPrijde', { jmeno: upravovana.rezieKlientFirmy })}
            <span className="block text-xs text-muted">{t('kalendar.rezieKlientaPopis')}</span>
          </span>
        </label>
      )}

      {/* ČAS KLIENTA A CESTA K HOSTŮM (zadání 11. 10. 2026: „tady by mělo být
          taky nějak vidět, že se připojuje klient a v kolik. a taky by tam
          mohl být u toho proklik na natáčecí plán, kde se dají udělat
          úpravy").

          V kalendáři je čas STUDIA - herec i zvukař přicházejí na 11:30.
          Klientovi se ale říká o čtvrthodinu později a přesně tohle číslo mu
          odejde v pozvánce; kdo událost posouvá, musí ho vidět tady, ne si ho
          dopočítávat. Hosty samotné (kdo přijde, v jakém jazyce mu psát,
          odeslané pozvánky) spravuje natáčecí plán projektu - odtud tam vede
          odkaz, ať se kvůli jednomu mailu nehledá projekt ručně.

          JEN KDYŽ JE KOHO POZVAT (12. 10. 2026: „tohle bych zobrazil jen ve
          chvíli, kdy tam budou pozvánky. Jinak tam klient není"). Většina
          natáčení je bez klienta a čtvrthodinová rezerva u nich nic neřeší -
          byl to řádek, který se musel u každé události přečíst a odmyslet.
          Hosty má na starosti natáčecí plán projektu; jakmile je tam první,
          rámeček se v kalendáři objeví sám. */}
      {jeNataceni && (upravovana?.hoste?.length ?? 0) > 0 && casKlientaZPole(od) && (
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-field px-3 py-2.5">
          <span className="text-sm font-body text-ink">
            {t('kalendar.klientSePripoji', { cas: casKlientaZPole(od) as string })}
          </span>
          <span className="text-xs font-body text-muted">
            {t('kalendar.klientRezerva', { minut: String(REZERVA_KLIENTA_MIN) })}
          </span>
          {projektId && (
            <Link
              href={`/projekty/${encodeURIComponent(projektId)}?zalozka=frekvence`}
              className="text-xs font-heading font-semibold text-brand-purple no-underline hover:underline mt-0.5"
            >
              {t('kalendar.odkazNataceciPlan')}
            </Link>
          )}
        </div>
      )}

      {/* Poznamka / vzkaz (19. 9. 2026) - u frekvence i u rucni udalosti. */}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-body text-ink">{t('kalendar.polePoznamka')}</span>
        <textarea
          value={poznamka}
          onChange={(e) => setPoznamka(e.target.value)}
          rows={2}
          placeholder={t('kalendar.poznamkaPlaceholder')}
          className={inputClass}
        />
        {/* Úkol z poznámky (23. 9. 2026) - značka je stejná jako v chatu.
            Celá věta je jeden klíč; tučné kousky jsou v ní jako značky. */}
        <span className="text-xs font-body text-muted">
          {vetaSeZnackami(t('kalendar.ukolZPoznamky'), {
            // „@úkol" je značka, kterou hledá chat - v obou jazycích stejná.
            znacka: <strong className="font-heading">{t('kalendar.znackaUkol')}</strong>,
            kdo: <strong className="font-heading">{t('kalendar.ukolProZvukare')}</strong>,
          })}{' '}
          {jeNataceni || jePrace ? t('kalendar.ukolBezZvukare') : ''}
        </span>
      </label>

      {jeFrekvence && !jeNataceni && (
        <p className="text-xs font-body text-ink bg-warnTint border border-line rounded-lg px-3 py-2 m-0">
          {/* Každá varianta je celá věta - v angličtině by se z kousků
              neposkládala. */}
          {jePrace
            ? druh === 'CASTING'
              ? t('kalendar.frekvenceNaCasting')
              : t('kalendar.frekvenceNaStrih')
            : t('kalendar.frekvenceNaUdalost')}
        </p>
      )}

      {error && (
        <div className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 flex flex-col gap-2">
          <p className="m-0">{error}</p>
          {/* Kdo do kalendáře studia píše, může zapsat i to, co se kryje. */}
          {kolize && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void uloz(true)}
              className="self-start rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-heading font-semibold text-ink hover:border-brand-purple disabled:opacity-60"
            >
              {t('kalendar.ulozitITak')}
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          onClick={() => void uloz()}
          disabled={busy || chybi}
          className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2.5 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
        >
          {busy
            ? t('obecne.ukladam')
            : upravovana
              ? t('kalendar.ulozitZmeny')
              : dnyKZapisu.length > 1
                ? t('kalendar.pridatPocet', { pocet: String(dnyKZapisu.length) })
                : t('kalendar.pridatDoKalendare')}
        </button>
        <button type="button" onClick={onClose} className="text-muted text-sm font-heading">
          {t('obecne.zrusit')}
        </button>
        {upravovana && upravovana.kind === 'BLOCK' && (
          <button
            type="button"
            onClick={smazUdalost}
            disabled={busy}
            className="ml-auto text-sm font-heading font-semibold text-danger disabled:opacity-60"
          >
            {t('kalendar.smazatUdalost')}
          </button>
        )}
        {jeFrekvence && (
          <button
            type="button"
            onClick={zrusFrekvenci}
            disabled={busy}
            className="text-sm font-heading font-semibold text-danger disabled:opacity-60"
          >
            {t('kalendar.zrusitFrekvenci')}
          </button>
        )}
        {jePrace && !jeFrekvence && (
          <span className="text-xs font-body text-muted">{t('kalendar.zapisDoKalendare')}</span>
        )}
      </div>
    </div>
  );
}

/**
 * IKONA DRUHU PRÁCE (zadání 20. 9. 2026: „ohledně natáčení a střihu bychom
 * měli nějak pracovat i s ikonami"). Natáčení = mikrofon, střih = nůžky,
 * údržba = klíč, svátek/dovolená = slunce. Frekvence z nabídky je natáčení.
 * Kreslí se barvou textu, takže sedí ve světlém i tmavém režimu.
 */
export function druhPrace(
  e: Pick<CalendarEvent, 'kind' | 'state'>,
): 'NATACENI' | 'STRIH' | 'CASTING' | 'UKLID' | 'AKCE' | 'UDRZBA' | 'VOLNO' | null {
  if (e.kind === 'SLOT') return 'NATACENI';
  if (e.kind !== 'BLOCK') return null;
  if (e.state === 'NATACENI') return 'NATACENI';
  if (e.state === 'STRIH') return 'STRIH';
  if (e.state === 'CASTING') return 'CASTING';
  if (e.state === 'UKLID') return 'UKLID';
  if (e.state === 'AKCE') return 'AKCE';
  if (e.state === 'MAINTENANCE') return 'UDRZBA';
  if (e.state === 'HOLIDAY' || e.state === 'VACATION') return 'VOLNO';
  return null;
}

/** Klíč ikony ze sady typů projektu (lib/ikonyTypu.tsx) pro druh práce. */
const IKONA_DRUHU: Record<NonNullable<ReturnType<typeof druhPrace>>, string> = {
  NATACENI: 'mikrofon-studio',
  STRIH: 'strih',
  CASTING: 'casting',
  UKLID: 'uklid',
  AKCE: 'hvezda',
  UDRZBA: 'klic',
  VOLNO: 'slunce',
};

/**
 * Ikona druhu práce ve stylu typů projektů (zadání 20. 9. 2026) - kolečko
 * s tlumeným podkladem a barevnou kresbou, jen menší.
 */
/**
 * TÝDEN - ikona módu plánování (8. 10. 2026). Kalendářové okno se třemi
 * vyplněnými sloupci: „víc dnů najednou“ se dá přečíst i bez popisku.
 */
function IkonaTydne() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
      <rect x="6.5" y="13" width="3" height="5" rx="1" fill="currentColor" stroke="none" />
      <rect x="10.5" y="13" width="3" height="5" rx="1" fill="currentColor" stroke="none" />
      <rect x="14.5" y="13" width="3" height="5" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IkonaDruhu({ druh, velikost = 16 }: { druh: ReturnType<typeof druhPrace>; velikost?: number }) {
  if (!druh) return null;
  const klic = IKONA_DRUHU[druh];
  return (
    <span
      aria-hidden
      className={`shrink-0 inline-grid place-items-center rounded-pill align-middle mr-1 ${tridaBarvyIkony(klic)}`}
      style={{ width: velikost, height: velikost }}
    >
      <KresbaIkony klic={klic} velikost={Math.round(velikost * 0.62)} />
    </span>
  );
}

/**
 * IKONA EXTERNÍHO STŘIHU (zadání 23. 9. 2026: „u Matěje by defaultně mohla
 * svítit ikona s letadlem, ať je to jasné. Ale Matěj se píše pod Prahu").
 *
 * Letadlo u události znamená, že zvukař u ní stříhá externě - v kalendáři je
 * pod studiem, ale místo v něm nedrží. Proto se taky nepočítá do konfliktů
 * obsazenosti studia (viz lib/konfliktyServer.ts). Zapíná se na kartě
 * uživatele, ne tady.
 */
function IkonaExterni({ velikost = 13 }: { velikost?: number }) {
  const t = usePreklad();
  const popis = t('kalendar.strihaExterne');
  return (
    <span
      title={popis}
      aria-label={popis}
      className={`shrink-0 inline-grid place-items-center rounded-pill align-middle mr-1 ${tridaBarvyIkony('letadlo')}`}
      style={{ width: velikost, height: velikost }}
    >
      <KresbaIkony klic="letadlo" velikost={Math.round(velikost * 0.62)} />
    </span>
  );
}

/**
 * IKONA „REŽII SI DĚLÁ KLIENT" (zadání 12. 10. 2026: „my bychom měli vidět
 * v kalendáři jako Režie: Veronika González").
 *
 * Klapka, ne telefon: telefon v kalendáři znamená NÁS na dálku a tohle je
 * pravý opak - na téhle frekvenci režíruje někdo od klienta a my u toho
 * nejsme. Jméno je v bublinkové nápovědě i v detailu události.
 */
function IkonaRezieKlienta({ velikost = 14, jmeno }: { velikost?: number; jmeno: string }) {
  const t = usePreklad();
  const popis = t('kalendar.rezieKlientaJmeno', { jmeno });
  return (
    <span
      title={popis}
      aria-label={popis}
      className={`shrink-0 inline-grid place-items-center rounded-pill align-middle mr-1 ${tridaBarvyIkony(
        'klapka',
      )}`}
      style={{ width: velikost, height: velikost }}
    >
      <KresbaIkony klic="klapka" velikost={Math.round(velikost * 0.62)} />
    </span>
  );
}

/**
 * IKONA REŽIE ONLINE (zadání 23. 9. 2026). Telefon s vlnami - režie
 * připojená na dálku - svítí u první frekvence každého herce na projektu.
 * V úpravě události se dá odškrtnout.
 */
function IkonaRezie({ velikost = 14, odkaz = null }: { velikost?: number; odkaz?: string | null }) {
  const t = usePreklad();
  const trida = `shrink-0 inline-grid place-items-center rounded-pill align-middle mr-1 ${tridaBarvyIkony(
    'rezie-na-dalku',
  )}`;
  const kresba = <KresbaIkony klic="rezie-na-dalku" velikost={Math.round(velikost * 0.62)} />;
  // POPIS_REZIE z lib je česky (bere si ho i server) - v rozhraní ze slovníku.
  const popis = odkaz ? t('kalendar.rezieIkonaHovor') : t('kalendar.rezieIkona');

  // S odkazem na videohovor studia je ikona proklik (23. 9. 2026: „i by mohl
  // být proklik rovnou z toho kalendáře. Ale nemusí tam svítit celý dlouhý
  // odkaz, jen ikona"). Klik nesmí propadnout do bubliny pod ní.
  if (odkaz) {
    /**
     * Bublina události je <button>, takže odkaz uvnitř ní být nemůže (v HTML
     * se tlačítka a odkazy do sebe nevnořují) - hovor se proto otevírá
     * z kliknutí na ikonu a klik se zastaví, ať pod ním neskočí detail.
     */
    return (
      <span
        role="link"
        tabIndex={0}
        title={popis}
        aria-label={popis}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          window.open(odkaz, '_blank', 'noopener');
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.stopPropagation();
          e.preventDefault();
          window.open(odkaz, '_blank', 'noopener');
        }}
        className={`${trida} cursor-pointer`}
        style={{ width: velikost, height: velikost }}
      >
        {kresba}
      </span>
    );
  }

  return (
    <span title={popis} aria-label={popis} className={trida} style={{ width: velikost, height: velikost }}>
      {kresba}
    </span>
  );
}

/**
 * PROKLIK NA VIDEOHOVOR PORADY (zadání 28. 9. 2026: „a u porad v kalendáři dej
 * u události rovnou nějaký proklik na videohovor").
 *
 * Odkaz se u porady vedl už dřív (Porada.odkazVideo), ale klikalo se na něj až
 * v detailu - tady je rovnou na řádku události. Mechanika je stejná jako
 * u režie na dálku: bublina události je <button>, odkaz se do ní vnořit nedá,
 * takže je z toho `role="link"` a klik se zastaví, ať pod ním neskočí detail.
 */
/** Klíč, pod kterým si prohlížeč pamatuje zvolené pásmo zobrazení. */
const KLIC_PASMA = 'msportal_pasmo_kalendare';

/** Je to vůbec pásmo, které prohlížeč zná? Uložená hodnota může být stará. */
function jePlatnePasmo(pasmo: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: pasmo });
    return true;
  } catch {
    return false;
  }
}

/** „GMT+2" pro dané pásmo - letní čas si Intl pohlídá samo. */
function posunPasma(jazyk: Jazyk, pasmo: string): string {
  try {
    const casti = new Intl.DateTimeFormat(kodJazyka(jazyk), {
      timeZone: pasmo,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    return casti.find((c) => c.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/** Z „Europe/London" udělá „London" - celou cestu nikdo číst nechce. */
function jmenoPasma(pasmo: string): string {
  return (pasmo.split('/').pop() ?? pasmo).replace(/_/g, ' ');
}

/**
 * PŘEPÍNAČ ČASOVÉHO PÁSMA (zadání 28. 9. 2026: „ještě udělej, ať se můžu
 * přepínat mezi časovými pásmy"; navazuje na 28. 9.: „u těch kalendářů bych
 * přidal časové pásmo, v jakém já ty kalendáře vidím").
 *
 * V nabídce je pásmo studia (výchozí), pásmo prohlížeče, když se od něj liší,
 * a pásma ostatních studií - typicky Praha a Londýn. Nic víc: seznam všech
 * pásem světa by tady byl na obtíž.
 *
 * POPISEK VŽDYCKY ŘÍKÁ, CO JE VIDĚT. I když je vybrané pásmo studia, stojí
 * tu věta, které to je - jinak by se po přepnutí nedalo poznat, v čem ty časy
 * vlastně jsou, a to je horší než o řádek víc.
 */
function PrepinacPasma({
  vybrane,
  pasmoStudia,
  studia,
  onZmena,
}: {
  vybrane: string;
  /** Pásmo, ve kterém kalendář jede, když se nepřepíná - pásmo studia. */
  pasmoStudia: string;
  studia: Studio[];
  onZmena: (pasmo: string) => void;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  /** Pásmo prohlížeče se pozná až v něm - na serveru by vyšlo pásmo Vercelu. */
  const [mistni, setMistni] = useState<string | null>(null);
  useEffect(() => {
    try {
      setMistni(Intl.DateTimeFormat().resolvedOptions().timeZone || null);
    } catch {
      setMistni(null);
    }
  }, []);

  const nabidka = Array.from(
    new Set([pasmoStudia, ...studia.map((s) => s.timezone), ...(mistni ? [mistni] : [])]),
  ).filter(jePlatnePasmo);

  const popisPasma = (p: string) => `${jmenoPasma(p)} ${posunPasma(jazyk, p)}`.trim();
  const jineNezStudio = vybrane !== pasmoStudia;

  /**
   * KTERÁ STUDIA V TOM PÁSMU JEDOU (oprava 28. 9. 2026: „tohle nedává smysl -
   * pásmo studia. Londýn je taky studio").
   *
   * Do teď stálo u pražského pásma „pásmo studia", jenže studio je i Londýn -
   * z popisku tedy nešlo poznat, čí pásmo to vlastně je. Teď se u každé
   * možnosti vypíšou studia, která v ní jedou: „Prague GMT+2 — Brno I,
   * Brno II, Praha" a „London GMT+1 — London". Kdo si přepíná, ví proč.
   */
  const studiaVPasmu = (p: string) =>
    studia
      .filter((s) => s.timezone === p)
      .map((s) => s.shortName || s.name)
      .join(', ');

  return (
    <div className="flex items-center gap-2 flex-wrap -mt-1">
      <label className="flex items-center gap-1.5">
        <span className="text-[11px] font-body text-muted">{t('kalendar.pasmoPopisek')}</span>
        <VyberPole
          value={vybrane}
          onChange={(e) => onZmena(e.target.value)}
          className="rounded-pill border border-line bg-field px-2.5 py-1 text-[11px] font-body text-ink outline-none focus:border-brand-purple"
        >
          {nabidka.map((p) => (
            <option key={p} value={p}>
              {popisPasma(p)}
              {studiaVPasmu(p) ? ` — ${studiaVPasmu(p)}` : ''}
              {p === mistni && !studiaVPasmu(p) ? ` — ${t('kalendar.pasmoVaseZkratka')}` : ''}
            </option>
          ))}
        </VyberPole>
      </label>
      {jineNezStudio && (
        /* Když časy NEJSOU v pásmu studia, musí to být vidět na první pohled -
           jinak si někdo přečte devátou jako brněnskou a přijede o hodinu jinam. */
        <span className="text-[11px] font-heading font-semibold rounded-pill bg-brand-purple/10 text-brand-purple px-2 py-0.5">
          {t('kalendar.pasmoJineVarovani', {
            studio: studiaVPasmu(pasmoStudia)
              ? `${popisPasma(pasmoStudia)} (${studiaVPasmu(pasmoStudia)})`
              : popisPasma(pasmoStudia),
          })}
        </span>
      )}
    </div>
  );
}

/** Odkaz na videohovor porady, když je to opravdu webová adresa. */
function odkazHovoruPorady(e: CalendarEvent): string | null {
  return e.kind === 'PORADA' ? platnyOdkaz(e.porada?.odkazVideo) : null;
}

function IkonaHovoru({ velikost = 14, odkaz }: { velikost?: number; odkaz: string }) {
  const t = usePreklad();
  const popis = t('kalendar.hovorIkona');
  const otevri = () => window.open(odkaz, '_blank', 'noopener');

  return (
    <span
      role="link"
      tabIndex={0}
      title={popis}
      aria-label={popis}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        otevri();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.stopPropagation();
        e.preventDefault();
        otevri();
      }}
      className={`shrink-0 inline-grid place-items-center rounded-pill align-middle mr-1 cursor-pointer ${tridaBarvyIkony(
        'obrazovka',
      )}`}
      style={{ width: velikost, height: velikost }}
    >
      <KresbaIkony klic="obrazovka" velikost={Math.round(velikost * 0.62)} />
    </span>
  );
}

/**
 * ZNAČKA STÁTNÍHO SVÁTKU U DATA (zadání 28. 9. 2026: „u svátků v kalendáři dej
 * u toho termínu nějakou nenápadnou ikonu, když bude v ten den svátek. Po
 * kliknutí na ikonu se zobrazí i krátký popis toho svátku").
 *
 * Nenápadná schválně - je to informace pro plánování, ne událost. Vlaječka
 * v barvě štítků, popis až po kliknutí.
 *
 * Když kalendář ukazuje studia z obou zemí naráz, sejde se u dne víc svátků;
 * tehdy se u každého píše i země, jinak by nebylo poznat, koho se týká.
 */
function ZnackaSvatku({
  svatky,
  ukazZemi,
}: {
  svatky: { zeme: Zeme; svatek: Svatek }[];
  ukazZemi: boolean;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const [otevreno, setOtevreno] = useState(false);
  const obal = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!otevreno) return;
    const mimo = (e: MouseEvent) => {
      if (!obal.current?.contains(e.target as Node)) setOtevreno(false);
    };
    const klavesa = (e: KeyboardEvent) => e.key === 'Escape' && setOtevreno(false);
    document.addEventListener('mousedown', mimo);
    document.addEventListener('keydown', klavesa);
    return () => {
      document.removeEventListener('mousedown', mimo);
      document.removeEventListener('keydown', klavesa);
    };
  }, [otevreno]);

  if (svatky.length === 0) return null;
  const nazvy = svatky.map((s) => s.svatek.nazev[jazyk]).join(' · ');

  return (
    <span ref={obal} className="relative inline-block align-middle">
      <span
        role="button"
        tabIndex={0}
        title={nazvy}
        aria-label={t('kalendar.svatekIkona', { nazev: nazvy })}
        onClick={(e) => {
          e.stopPropagation();
          setOtevreno((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.stopPropagation();
          e.preventDefault();
          setOtevreno((o) => !o);
        }}
        className={`inline-grid place-items-center rounded-pill align-middle ml-1 cursor-pointer opacity-70 hover:opacity-100 transition-opacity ${tridaBarvyIkony(
          'vlajka',
        )}`}
        style={{ width: 14, height: 14 }}
      >
        <KresbaIkony klic="vlajka" velikost={9} />
      </span>
      {otevreno && (
        <span
          role="dialog"
          onClick={(e) => e.stopPropagation()}
          className="absolute z-50 left-1/2 -translate-x-1/2 top-full mt-1.5 w-60 rounded-card border border-line bg-surface shadow-lg p-3 text-left normal-case tracking-normal"
        >
          <span className="block text-[10px] font-heading uppercase tracking-wide text-muted mb-1.5">
            {t('kalendar.svatekNadpis')}
          </span>
          {svatky.map(({ zeme, svatek }) => (
            <span key={`${zeme}:${svatek.klic}`} className="block mb-2 last:mb-0">
              <span className="block text-xs font-heading font-semibold text-ink leading-snug">
                {svatek.nazev[jazyk]}
                {ukazZemi && (
                  <span className="font-normal text-muted"> · {NAZVY_ZEMI[zeme][jazyk]}</span>
                )}
              </span>
              <span className="block text-[11px] font-body text-muted leading-snug mt-0.5">
                {svatek.popis[jazyk]}
              </span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** Poloha bubliny na obrazovce - z ní detail „vystoupí". */
type Kotva = { left: number; top: number; width: number; height: number };

function kotvaZ(el: Element): Kotva {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function DetailUdalosti({
  event,
  kotva,
  timezone,
  canManage,
  onUpravit,
  onClose,
  onSmazano,
}: {
  event: CalendarEvent;
  /** Bublina, ze které se kliklo - bez ní se detail ukáže uprostřed. */
  kotva: Kotva | null;
  timezone: string;
  canManage: boolean;
  /** Otevře formulář s vyplněnou událostí (zadání 14. 9. 2026). */
  onUpravit: () => void;
  onClose: () => void;
  onSmazano: () => void;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const stav =
    event.kind === 'PORADA'
      ? event.porada && event.porada.opakovani !== 'NE'
        ? t('kalendar.poradaSOpakovanim', {
            opakovani: podleKodu(
              t,
              'kalendar.opakovani.',
              event.porada.opakovani,
              popisOpakovani(event.porada.opakovani),
            ).toLocaleLowerCase(kodJazyka(jazyk)),
          })
        : t('kalendar.porada')
      : event.kind === 'BLOCK'
        ? podleKodu(t, 'kalendar.druh.', event.state, BLOCK_KIND_LABELS[event.state] ?? t('kalendar.blokace'))
        : podleKodu(t, 'kalendar.stav.', event.state, SLOT_STATE_LABELS[event.state] ?? event.state);
  /**
   * Týž popisek česky - řádek nadpisu, který ho jen opakuje, se v detailu
   * nevypisuje podruhé (níž). Nadpisy událostí chodí ze serveru česky, takže
   * porovnávat se s nimi dá jen česky.
   */
  const stavCesky =
    event.kind === 'PORADA'
      ? event.porada && event.porada.opakovani !== 'NE'
        ? `Porada · ${popisOpakovani(event.porada.opakovani).toLowerCase()}`
        : 'Porada'
      : event.kind === 'BLOCK'
        ? BLOCK_KIND_LABELS[event.state] ?? 'Blokace'
        : SLOT_STATE_LABELS[event.state] ?? event.state;
  const odkazVideo = event.kind === 'PORADA' ? platnyOdkaz(event.porada?.odkazVideo) : null;

  // Zavrit klavesou Esc, rolovanim nebo zmenou okna (bublina uz by jinde).
  useEffect(() => {
    const klavesa = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    const pryc = () => onClose();
    window.addEventListener('keydown', klavesa);
    window.addEventListener('resize', pryc);
    window.addEventListener('scroll', pryc, true);
    return () => {
      window.removeEventListener('keydown', klavesa);
      window.removeEventListener('resize', pryc);
      window.removeEventListener('scroll', pryc, true);
    };
  }, [onClose]);

  const u = event.udalost;
  const radky = event.title.split('\n');
  // Technicka stopa z prevodu Google kalendare se neukazuje (20. 9. 2026).
  const poznamka = (event.poznamka ?? '')
    .split(' · ')
    .filter((cast) => !cast.startsWith('Z Google kalendáře:'))
    .join(' · ')
    .trim();
  const barvy = eventColors(event.color, event.state);
  const cas = (iso: string) =>
    new Intl.DateTimeFormat(kodJazyka(jazyk), {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  const den = new Intl.DateTimeFormat(kodJazyka(jazyk), {
    timeZone: timezone,
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
  }).format(new Date(event.start));

  /**
   * BUBLINA „VYSTOUPÍ" (zadání 20. 9. 2026, upřesnění: „náhled je moc velký
   * a složitý. Potřebuju, ať jen vystoupí ta bublina a vše ostatní kolem jde
   * vidět. Jen se to zvětší natolik, aby šlo přečíst všechna data").
   *
   * Žádné ztmavení ani okno uprostřed: stejná bublina (barva, pruh vlevo)
   * se zvětší přímo na svém místě, nic se neořezává a text se zalamuje.
   * Kalendář kolem zůstává vidět; klik jinam, Esc nebo rolování ji zavře.
   */
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const sirka = Math.min(vw - 16, Math.max(260, Math.min(340, (kotva?.width ?? 0) * 1.5)));
  const stred = kotva ? kotva.left + kotva.width / 2 : vw / 2;
  const left = Math.max(8, Math.min(vw - sirka - 8, stred - sirka / 2));
  // Bublina ve spodni casti obrazovky roste nahoru, jinak dolu.
  const dole = kotva ? kotva.top > vh * 0.6 : false;
  const poloha: React.CSSProperties = kotva
    ? dole
      ? { left, bottom: Math.max(8, vh - (kotva.top + Math.min(kotva.height, 120))), maxHeight: vh - 16 }
      : { left, top: Math.max(8, kotva.top - 4), maxHeight: vh - Math.max(8, kotva.top - 4) - 8 }
    : { left, top: vh * 0.2, maxHeight: vh * 0.7 };

  return (
    <>
      {/* Pruhledna vrstva jen chyta klik mimo bublinu - nic neztmavuje. */}
      <div className="fixed inset-0 z-[69]" onMouseDown={onClose} aria-hidden />
      <div
        role="dialog"
        aria-label={radky[0]}
        className="fixed z-[70] ms-vystoupeni rounded-lg bg-surface shadow-2xl overflow-y-auto cursor-pointer"
        title={t('kalendar.kliknutimZavrit')}
        // Zadny krizek (20. 9. 2026): dalsi klik na bublinu ji zavre. Odkazy funguji dal.
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a,button')) return;
          onClose();
        }}
        style={{ ...poloha, width: sirka, transformOrigin: dole ? 'center bottom' : 'center top' }}
      >
        <div
          className="rounded-lg border px-3 py-2.5 flex flex-col gap-1"
          style={{ backgroundColor: barvy.background, borderColor: barvy.border, borderLeftWidth: '4px', color: barvy.text }}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-heading font-semibold uppercase tracking-wide opacity-80">
              <IkonaDruhu druh={druhPrace(event)} velikost={22} />
              {event.rezie && <IkonaRezie velikost={22} odkaz={event.hovorOdkaz ?? null} />}
              {event.rezieKlient && <IkonaRezieKlienta velikost={22} jmeno={event.rezieKlient} />}
              {stav}
            </span>
          </div>
          {/* Stejne radky jako v bubline, jen vetsi a cele. */}
          {/* Radek, ktery jen opakuje druh prace z hlavicky (napr. „Střih"),
              se v detailu nevypisuje podruhe (20. 9. 2026). */}
          {radky
            .filter((radek) => {
              // Nadpis chodí ze serveru česky, hlavička je přeložená - porovnat
              // se proto musí s oběma podobami, jinak by se v angličtině řádek
              // objevil dvakrát.
              const r = radek.trim().toLocaleLowerCase('cs');
              return (
                r !== String(stav).trim().toLocaleLowerCase('cs') &&
                r !== String(stavCesky).trim().toLocaleLowerCase('cs')
              );
            })
            .map((radek, i) => (
            <p
              key={i}
              className={
                i === 0
                  ? 'm-0 text-base font-heading font-semibold leading-snug break-words'
                  : 'm-0 text-sm font-heading leading-snug break-words'
              }
            >
              {radek}
            </p>
          ))}
          <p className="m-0 text-sm font-body opacity-80 tabular-nums">
            {den} · {cas(event.start)}–{cas(event.end)} · {event.studioName}
          </p>
          {u?.actorName && !event.title.includes(u.actorName) && (
            <p className="m-0 text-sm font-heading">{t('kalendar.herecJmeno', { jmeno: u.actorName })}</p>
          )}
          {/* REŽII SI DĚLÁ KLIENT (12. 10. 2026) - jmenovitě, ať je z detailu
              jasné, kdo na tu frekvenci od klienta přijde. */}
          {event.rezieKlient && (
            <p className="m-0 text-sm font-heading">
              {t('kalendar.rezieKlientaJmeno', { jmeno: event.rezieKlient })}
            </p>
          )}
          {/* HOSTÉ NA NATÁČENÍ (9. 10. 2026). Čas klienta je o rezervu později
              než začátek dohodnutý s hercem - totéž číslo, které odejde v pozvánce. */}
          {(event.hoste?.length ?? 0) > 0 && (
            <div className="mt-1.5 pt-1.5 border-t border-black/10 dark:border-white/15">
              <p className="m-0 text-sm font-heading tabular-nums">
                {t('kalendar.klientSePripoji', { cas: cas(casKlienta(event.start).toISOString()) })}
              </p>
              <p className="m-0 text-xs font-body opacity-80 break-words">
                {(event.hoste ?? []).map((h) => (h.jmeno?.trim() ? `${h.jmeno.trim()} · ${h.email}` : h.email)).join(', ')}
              </p>
            </div>
          )}
          {/* Střih převzatý z Googlu projekt nemá - ať je jasné proč a co s tím
              (21. 9. 2026). */}
          {strihBezProjektu(event) && (
            <p className="m-0 text-xs font-body italic opacity-80">
              {canManage ? t('kalendar.projektNeniSDvojklikem') : t('kalendar.projektNeni')}
            </p>
          )}
          {/* Druh prace je jen nahore (20. 9. 2026) - subtitle ho opakoval.
              Mimo studio si svuj popisek necha, tam nejde o druh prace. */}
          {event.subtitle && event.kind === 'MIMO' && <p className="m-0 text-xs font-body opacity-75">{event.subtitle}</p>}
          {poznamka && (
            <p className="m-0 mt-1 text-xs font-body opacity-90 whitespace-pre-line break-words border-t border-black/10 dark:border-white/15 pt-1.5">
              {poznamka}
            </p>
          )}
          {/* PORADA (21. 9. 2026): připojení na videohovor jedním klepnutím
              a úprava pro každého účastníka. */}
          {event.kind === 'PORADA' && (
            <div className="flex items-center gap-3 flex-wrap mt-1.5 pt-1.5 border-t border-black/10 dark:border-white/15 text-xs font-heading font-semibold">
              {odkazVideo && (
                <a
                  href={odkazVideo}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-pill bg-brand-purple text-white px-3 py-1.5 no-underline hover:bg-brand-purpleDeep"
                >
                  {t('kalendar.pripojitSeKHovoru')}
                </a>
              )}
              <button type="button" onClick={onUpravit} className="underline underline-offset-2" style={{ color: 'inherit' }}>
                {t('obecne.upravit')}
              </button>
            </div>
          )}
          {/* Upravit a smazat jen v uprave - dvojklik (20. 9. 2026). */}
          {(u?.caflouProjectId || (canManage && event.href)) && (
            <div className="flex items-center gap-3 flex-wrap mt-1.5 pt-1.5 border-t border-black/10 dark:border-white/15 text-xs font-heading font-semibold">
              {u?.caflouProjectId && (
                <Link href={`/projekty/${u.caflouProjectId}`} className="underline underline-offset-2" style={{ color: 'inherit' }}>
                  {t('kalendar.odkazProjekt')}
                </Link>
              )}
              {canManage && event.href && (
                <Link href={event.href} className="underline underline-offset-2" style={{ color: 'inherit' }}>
                  {t('kalendar.odkazNabidkaTerminu')}
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
