'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  cileNakupu,
  KLIC_DORAZI,
  maUbytovani,
  mnozstviPolozky,
  navrhNakupu,
  novyKlicOtazky,
  novyKlicPolozky,
  odhadPolozky,
  otazkaUbytovani,
  otazkyPoDorazeni,
  pocetProCil,
  popisCile,
  popisOdpovedi,
  PRO_VSECHNY,
  souhrnAkce,
  TYPY_OTAZEK,
  VYCHOZI_OTAZKY,
  type Kandidat,
  type Otazka,
  type PolozkaNakupu,
  type PozvankaPrehled,
} from '@/lib/akce';
import { JINE, KLIC_JINE, klicTlacitka, lahvePolozky, sekcePanelu, type HlaskaPrehled } from '@/lib/akcePanel';
import { FormularPozvanky } from '@/app/pozvanka/[token]/FormularPozvanky';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { formatDatumCas, formatDatumDlouhy, prelozitKolem, prelozitNaKusy } from '@/lib/jazyk';

/**
 * FIREMNÍ AKCE - obrazovka pořadatele (zadání 25. 11. 2026).
 *
 * Tři kroky pod sebou, jak to člověk dělá: napsat pozvánku, vybrat koho, pak
 * rozeslat a koukat, kdo odpověděl. Vedle toho stojí NÁHLED (zadání
 * 25. 11. 2026: „chci vidět rovnou grafický náhled toho mailu… chci i mít
 * rovnou u toho anketu") - mail tak, jak odejde, a pod ním tytéž otázky,
 * které pozvaný dostane v odkazu. Obojí se překresluje při psaní, takže se
 * nemusí nic odesílat naslepo.
 *
 * POPISKY JDOU PŘES SLOVNÍK (dávka 7av). Administrace má `JazykProvider`
 * (dávka 4), takže se text bere `usePreklad()`. Co píše pořadatel - název
 * akce, text pozvánky, otázky ankety, názvy položek v nákupu - jsou data
 * a zůstávají, jak je napsal (pravidlo 4).
 */

type Detail = {
  id: string;
  nazev: string;
  kdy: string;
  misto: string;
  /** Vlastní odkaz na mapu. Prázdno = hledání místa na Mapách Google. */
  mapa: string;
  /** Text POZVÁNKY. Potvrzení a připomínka mají každé svůj, viz níž. */
  text: string;
  textPotvrzeni: string;
  textPripomenuti: string;
  odpovedDo: string;
  /** Hotel pro ubytované (30. 11. 2026) - název a odkaz na cestu. */
  hotelNazev: string;
  hotelMapa: string;
};

/** Otázky se drží zvlášť - jsou to řádky, ne políčko formuláře. */

const PRAZDNA: Detail = {
  id: '',
  nazev: '',
  kdy: '',
  misto: '',
  mapa: '',
  hotelNazev: '',
  hotelMapa: '',
  text: '',
  textPotvrzeni: '',
  textPripomenuti: '',
  odpovedDo: '',
};

/** Tři maily, které z pozvánky odcházejí - náhled se mezi nimi přepíná. */
const DRUHY_NAHLEDU = [
  {
    klic: 'pozvanka' as const,
    klicNazev: 'akce.nahledPozvanka',
    klicPopis: 'akce.nahledPozvankaPopis',
    pole: 'text' as const,
    klicNadpis: 'akce.nadpisTextPozvanky',
    klicVzor: 'akce.vzorPozvanky',
  },
  {
    klic: 'potvrzeni' as const,
    klicNazev: 'akce.nahledPotvrzeni',
    klicPopis: 'akce.nahledPotvrzeniPopis',
    pole: 'textPotvrzeni' as const,
    klicNadpis: 'akce.nadpisTextPotvrzeni',
    klicVzor: 'akce.vzorPotvrzeni',
  },
  {
    klic: 'pripomenuti' as const,
    klicNazev: 'akce.nahledPripomenuti',
    klicPopis: 'akce.nahledPripomenutiPopis',
    pole: 'textPripomenuti' as const,
    klicNadpis: 'akce.nadpisTextPripomenuti',
    klicVzor: 'akce.vzorPripomenuti',
  },
];

const SKUPINY: { klic: Kandidat['skupina']; klicNazvu: string }[] = [
  { klic: 'TYM', klicNazvu: 'akce.skupinaTym' },
  { klic: 'HERCI', klicNazvu: 'akce.skupinaHerci' },
  { klic: 'KLIENTI', klicNazvu: 'akce.skupinaKlienti' },
];

export function AkceSprava({
  akce,
  vybrana,
  otazkyAkce,
  pozvanky,
  kandidati,
  nakupAkce,
  panelOdkaz,
  panelQr,
  panelExtraAkce,
  panelPrijemciAkce,
  hlasky,
}: {
  akce: { id: string; nazev: string }[];
  vybrana: Detail | null;
  otazkyAkce: Otazka[];
  pozvanky: PozvankaPrehled[];
  kandidati: Kandidat[];
  nakupAkce: PolozkaNakupu[];
  /** Adresa pro iPad u stolu (29. 11. 2026) a její QR kód (hotové SVG). */
  panelOdkaz: string | null;
  panelQr: string | null;
  panelExtraAkce: string;
  /** Id lidí, kterým chodí hlášky z panelu. Prázdno = všem, kdo spravují akce. */
  panelPrijemciAkce: string[];
  hlasky: HlaskaPrehled[];
}) {
  const router = useRouter();
  const t = usePreklad();
  const jazyk = useJazyk();
  /** „Uložit" / „Založit akci" do věty o ukládání - česky v uvozovkách. */
  const vUvozovkach = (text: string) => (jazyk === 'cs' ? `\u201e${text}\u201c` : `\u2018${text}\u2019`);
  /** Skupina tlačítek ze slovníku, vlastní položka z nákupu pod svým jménem. */
  const popisTlacitka = (nazev: string) => {
    const klic = klicTlacitka(nazev);
    return klic ? t(klic) : nazev;
  };
  const [detail, setDetail] = useState<Detail>(vybrana ?? PRAZDNA);
  const [otazky, setOtazky] = useState<Otazka[]>(
    vybrana ? otazkyAkce : VYCHOZI_OTAZKY,
  );
  const [vybrani, setVybrani] = useState<string[]>([]);
  /**
   * SEZNAM JMEN JE SBALENÝ (zadání 25. 11. 2026: „ten seznam jmen musíme
   * udělat jinak, zabírá to celý formulář"). Tým, herci a klienti dohromady
   * jsou stovky jmen; rozbalí se, až když se vybírá, a hledá se v nich.
   */
  const [vyberOtevreny, setVyberOtevreny] = useState(false);
  const [hledaniLidi, setHledaniLidi] = useState('');
  const [skupinaFiltr, setSkupinaFiltr] = useState<Kandidat['skupina'] | 'VSE'>('VSE');
  const [rucniJmeno, setRucniJmeno] = useState('');
  const [rucniMail, setRucniMail] = useState('');
  /**
   * NÁKUPNÍ SEZNAM (26. 11. 2026). Ukládá se sám - je to tabulka, ne
   * formulář; kdo do ní píše, nebude lovit tlačítko Uložit o tři sekce výš.
   */
  const [nakup, setNakup] = useState<PolozkaNakupu[]>(nakupAkce);
  const [novaPolozka, setNovaPolozka] = useState({
    nazev: '',
    naOsobu: '',
    jednotka: 'ks',
    proKoho: PRO_VSECHNY,
  });
  /**
   * PANEL U STOLU (29. 11. 2026). Tlačítka se skládají ze seznamu nákupu ve
   * skupinách; tohle je to, co se k nim dopisuje ručně - jedno na řádek.
   */
  const [panelExtra, setPanelExtra] = useState(panelExtraAkce);
  const [panelPrijemci, setPanelPrijemci] = useState<string[]>(panelPrijemciAkce);
  /**
   * ODKAZY NA ONLINE CHECK-IN (zadání 30. 11. 2026: „ten je unikátní").
   * Každý host dostane od hotelu vlastní, takže se drží u pozvánky; tady je
   * rozepsaná kopie, ze které se ukládá po odkliknutí políčka.
   */
  const [checkiny, setCheckiny] = useState<Record<string, string>>(() =>
    Object.fromEntries(pozvanky.map((p) => [p.id, p.checkinOdkaz ?? ''])),
  );
  /** Náhled tlačítek na iPadu - počítá se ze stejných dat jako samotný panel. */
  const nahledTlacitek = useMemo(
    () => sekcePanelu(nakup, panelExtra.split('\n').map((r) => r.trim()).filter(Boolean)),
    [nakup, panelExtra],
  );

  /**
   * ZÁLOŽKY (zadání 26. 11. 2026: „vůbec to není přehledné, musíme
   * jednotlivé sekce oddělit"). Čtyři kroky, jak se s akcí doopravdy
   * pracuje - a nejčastěji se člověk vrací ke „Kdo dorazí", takže u akce,
   * která je už rozeslaná, se otevře rovnou ta.
   */
  const [zalozka, setZalozka] = useState<'pozvanka' | 'odpovedi' | 'nakup'>(
    vybrana && pozvanky.some((p) => p.odeslanoAt) ? 'odpovedi' : 'pozvanka',
  );
  /** Bez založené akce je jediná možná záložka pozvánka - není co rozesílat. */
  const vidimZalozku = detail.id ? zalozka : 'pozvanka';

  /** Tři hromádky jmen do přehledu „kdo dorazí". */
  const dorazi = useMemo(() => pozvanky.filter((p) => p.dorazi === true), [pozvanky]);
  const nedorazi = useMemo(() => pozvanky.filter((p) => p.dorazi === false), [pozvanky]);
  const ceka = useMemo(
    () => pozvanky.filter((p) => p.dorazi !== true && p.dorazi !== false),
    [pozvanky],
  );
  /** Kolik lidí v seznamu ještě nedostalo pozvánku - číslo u tlačítka „Pozvat". */
  const nepozvani = useMemo(() => pozvanky.filter((p) => !p.odeslanoAt).length, [pozvanky]);

  /** Otázky bez té základní („Dorazíte?") - ta má v tabulce vlastní sloupec. */
  const otazkyBezDorazeni = useMemo(() => otazkyPoDorazeni(otazky), [otazky]);
  /** Do tabulky jen ti, kdo odpověděli (volba 26. 11. 2026). */
  const odpovedeli = useMemo(() => pozvanky.filter((p) => p.odpovedelAt), [pozvanky]);
  /** Kdo u nás spí - podle odpovědi v anketě, ne podle zvláštního seznamu. */
  const otazkaHotelu = useMemo(() => otazkaUbytovani(otazky), [otazky]);
  const ubytovani = useMemo(
    () => pozvanky.filter((p) => maUbytovani(p, otazkaHotelu)),
    [pozvanky, otazkaHotelu],
  );

  /** Nabídka „pro koho" v nákupu - všichni, kdo dorazí, plus každá odpověď. */
  const cile = useMemo(() => cileNakupu(otazky), [otazky]);
  /**
   * Pro koho se položka počítá. Jediný cíl, který není složený z textu
   * otázky, je „všichni, kdo dorazí" - a jako jediný má klíč do slovníku
   * (dávka 7av). Zbytek jsou otázky a možnosti od pořadatele, tedy data.
   */
  /** Záložní „ano/ne" do souhrnu odpovědí, když si je pořadatel nepřepsal. */
  const zalozniSlova = { ano: t('akce.malaAno'), ne: t('akce.malaNe') };
  const popisProKoho = (cil: string) => {
    const nalez = cile.find((c) => c.klic === cil);
    if (nalez?.klicPopisu) return t(nalez.klicPopisu);
    return nalez?.popis ?? popisCile(otazky, cil);
  };
  /** Co portál navrhne k rozepsané položce - ukazuje se rovnou pod formulářem. */
  const odhadNove = useMemo(() => odhadPolozky(novaPolozka.nazev), [novaPolozka.nazev]);
  const [pracuje, setPracuje] = useState(false);
  const [nahledHtml, setNahledHtml] = useState<string | null>(null);
  const [druhNahledu, setDruhNahledu] = useState<'pozvanka' | 'potvrzeni' | 'pripomenuti'>('pozvanka');
  const [kreslim, setKreslim] = useState(false);
  /** Náhled přes celou obrazovku - stejné okno jako u náhledu zpráv. */
  const [velkyNahled, setVelkyNahled] = useState(false);
  /**
   * OKNA MÍSTO DLOUHÉ STRÁNKY (zadání 27. 11. 2026: „to odesílání pozvánky
   * příjemcům bych dal do vyskakovacího okna po stisknutí tlačítka… na úvodní
   * straně jen přehledy").
   */
  const [rozesilaniOtevrene, setRozesilaniOtevrene] = useState(false);
  const [anketaOtevrena, setAnketaOtevrena] = useState(false);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  const pole =
    'rounded-lg border border-line bg-field px-3 py-2.5 text-sm font-body text-ink outline-none focus:border-brand-purple w-full';

  /** Mail, který je zrovna v náhledu - a jehož text se zrovna píše. */
  const vybranyDruh = DRUHY_NAHLEDU.find((d) => d.klic === druhNahledu) ?? DRUHY_NAHLEDU[0];

  /**
   * NÁHLED MAILU. Skládá ho server toutéž funkcí, která mail doopravdy
   * posílá - jinak by náhled dřív nebo později ukazoval něco jiného, než co
   * odejde. Vteřina po posledním úhozu, ať se nevolá na každé písmeno.
   */
  const otiskDetailu = JSON.stringify({
    nazev: detail.nazev,
    kdy: detail.kdy,
    misto: detail.misto,
    mapa: detail.mapa,
    text: detail.text,
    textPotvrzeni: detail.textPotvrzeni,
    textPripomenuti: detail.textPripomenuti,
    odpovedDo: detail.odpovedDo,
    hotelNazev: detail.hotelNazev,
    hotelMapa: detail.hotelMapa,
    typ: druhNahledu,
    // Potvrzení i připomínka vypisují odpovědi - náhled je ukáže podle toho,
    // jak je anketa rozepsaná teď.
    otazky,
  });
  useEffect(() => {
    let platne = true;
    setKreslim(true);
    const casovac = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch('/api/admin/akce/nahled', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: otiskDetailu,
          });
          const data = (await res.json().catch(() => ({}))) as { html?: string };
          if (platne && data?.html) setNahledHtml(data.html);
        } catch (err) {
          console.error('Nahled pozvanky se nepodaril:', err);
        } finally {
          if (platne) setKreslim(false);
        }
      })();
    }, 700);
    return () => {
      platne = false;
      window.clearTimeout(casovac);
    };
  }, [otiskDetailu]);

  /** Datum „odpovězte do" tak, jak ho uvidí pozvaný. */
  const doKdyText = (() => {
    if (!detail.odpovedDo) return null;
    const d = new Date(`${detail.odpovedDo}T00:00:00`);
    return Number.isNaN(d.getTime()) ? null : formatDatumDlouhy(jazyk, d);
  })();
  const popisek = 'text-[11px] font-heading uppercase tracking-wide text-muted';

  const pozvaneMaily = useMemo(
    () => new Set(pozvanky.map((p) => p.email.toLowerCase())),
    [pozvanky],
  );
  const souhrn = useMemo(() => souhrnAkce(pozvanky, otazky), [pozvanky, otazky]);
  const kVyberu = kandidati.filter((k) => !pozvaneMaily.has(k.email));

  async function posli(url: string, telo: unknown, hotovo: string) {
    setPracuje(true);
    setChyba(null);
    setHlaska(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(telo),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; id?: string };
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('akce.nepodariloSeTo')));
        return null;
      }
      setHlaska(hotovo);
      router.refresh();
      return data;
    } catch (err) {
      console.error('Akce:', err);
      setChyba(t('akce.nepodariloSeTo'));
      return null;
    } finally {
      setPracuje(false);
    }
  }

  async function ulozDetail() {
    if (!detail.nazev.trim()) {
      setChyba(t('akce.napisteNazev'));
      return;
    }
    const telo = {
      nazev: detail.nazev,
      kdy: detail.kdy || null,
      misto: detail.misto || null,
      mapa: detail.mapa || null,
      hotelNazev: detail.hotelNazev || null,
      hotelMapa: detail.hotelMapa || null,
      text: detail.text || null,
      textPotvrzeni: detail.textPotvrzeni || null,
      textPripomenuti: detail.textPripomenuti || null,
      odpovedDo: detail.odpovedDo || null,
      otazky,
    };
    if (!detail.id) {
      const data = await posli('/api/admin/akce', telo, t('akce.zalozena'));
      if (data?.id) router.push(`/admin/akce?id=${encodeURIComponent(data.id)}`);
      return;
    }
    setPracuje(true);
    setChyba(null);
    setHlaska(null);
    try {
      const res = await fetch(`/api/admin/akce/${encodeURIComponent(detail.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(telo),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setChyba(hlaskaChyby(data, t, t('akce.ulozeniNepodarilo')));
        return;
      }
      setHlaska(t('akce.ulozeno'));
      router.refresh();
    } finally {
      setPracuje(false);
    }
  }

  /** Uložení nákupního seznamu. Pošle se jen on, zbytek akce se nedotkne. */
  /** Tlačítka navíc se ukládají při odkliknutí z pole - jako nákupní tabulka. */
  async function ulozPanelExtra() {
    if (!detail.id) return;
    if (panelExtra === panelExtraAkce) return;
    await fetch(`/api/admin/akce/${detail.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ panelExtra }),
    }).catch(() => null);
    router.refresh();
  }

  /** Nákupní seznam do schránky - do mailu, do zprávy, na papír. */
  function seznamDoSchranky(): string {
    return nakup
      .map((polozka) => {
        const pocet = pocetProCil(pozvanky, polozka.proKoho);
        const kolik = mnozstviPolozky(polozka.naOsobu, pocet.jiste);
        const lahve = lahvePolozky(polozka.nazev, polozka.jednotka, kolik);
        const mnozstvi = lahve
          ? `${lahve.pocet}× ${lahve.objem} l (${kolik} ${polozka.jednotka})`
          : `${kolik} ${polozka.jednotka}`;
        return `${polozka.koupeno ? '[x]' : '[ ]'} ${polozka.nazev} — ${mnozstvi}`;
      })
      .join('\n');
  }

  /** Odkaz na check-in se ukládá po odkliknutí políčka - jako nákupní tabulka. */
  async function ulozCheckin(pozvankaId: string) {
    if (!detail.id) return;
    const puvodni = pozvanky.find((p) => p.id === pozvankaId)?.checkinOdkaz ?? '';
    const nove = checkiny[pozvankaId] ?? '';
    if (nove.trim() === puvodni.trim()) return;
    await fetch(`/api/admin/akce/${detail.id}/checkin`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pozvankaId, odkaz: nove.trim() || null }),
    }).catch(() => null);
    router.refresh();
  }

  /** Zaškrtnutí příjemce se ukládá hned - je to přepínač, ne formulář. */
  async function prepniPrijemce(id: string) {
    const nove = panelPrijemci.includes(id)
      ? panelPrijemci.filter((x) => x !== id)
      : [...panelPrijemci, id];
    setPanelPrijemci(nove);
    if (!detail.id) return;
    await fetch(`/api/admin/akce/${detail.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ panelPrijemci: nove }),
    }).catch(() => null);
  }

  async function ulozNakup(seznam: PolozkaNakupu[]) {
    setNakup(seznam);
    if (!detail.id) return;
    try {
      const res = await fetch(`/api/admin/akce/${encodeURIComponent(detail.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nakup: seznam }),
      });
      if (!res.ok) setChyba(t('akce.nakupNeulozen'));
    } catch (err) {
      console.error('Nakup akce:', err);
      setChyba(t('akce.nakupNeulozen'));
    }
  }

  /**
   * DÁVKU NAVRHNE PORTÁL (zadání 26. 11. 2026: „to nechci nastavovat").
   * Stačí napsat název; kdo chce, číslo přepíše a od té chvíle platí jeho.
   */
  function pridejPolozku() {
    const nazev = novaPolozka.nazev.trim();
    if (!nazev) {
      setChyba(t('akce.napisteNazevPolozky'));
      return;
    }
    const rucni = Number(novaPolozka.naOsobu.replace(',', '.'));
    const odhad = odhadPolozky(nazev);
    const maRucni = Number.isFinite(rucni) && rucni > 0;
    void ulozNakup([
      ...nakup,
      {
        id: novyKlicPolozky(),
        nazev,
        naOsobu: maRucni ? rucni : odhad.naOsobu,
        jednotka: novaPolozka.jednotka.trim() || odhad.jednotka,
        proKoho: novaPolozka.proKoho,
        odhad: !maRucni,
      },
    ]);
    setNovaPolozka({ nazev: '', naOsobu: '', jednotka: '', proKoho: novaPolozka.proKoho });
  }

  /** Přejmenovaná položka s odhadem si vezme dávku podle nového názvu. */
  function prejmenujPolozku(id: string, nazev: string) {
    setNakup((p) =>
      p.map((x) => {
        if (x.id !== id) return x;
        if (!x.odhad) return { ...x, nazev };
        const odhad = odhadPolozky(nazev);
        return { ...x, nazev, naOsobu: odhad.naOsobu, jednotka: odhad.jednotka };
      }),
    );
  }

  function upravPolozku(id: string, zmena: Partial<PolozkaNakupu>) {
    setNakup((p) => p.map((x) => (x.id === id ? { ...x, ...zmena } : x)));
  }

  /** Odpověď jednoho člověka na jednu otázku - do buňky tabulky. */
  function bunkaOdpovedi(o: Otazka, p: PozvankaPrehled): string {
    const hodnota = p.odpovedi[o.id];
    if (hodnota === undefined) return '—';
    if (o.typ === 'ANO_NE') return hodnota ? (o.ano ?? t('akce.malaAno')) : (o.ne ?? t('akce.malaNe'));
    if (Array.isArray(hodnota)) return hodnota.join(', ');
    return String(hodnota);
  }

  /**
   * Tabulka do schránky (TSV). Lepí se do Excelu i do mailu podniku - víc než
   * jméno a odpovědi nikdo nepotřebuje.
   */
  async function zkopirujTabulku() {
    const hlavicka = [
      t('akce.sloupecJmeno'),
      t('akce.sloupecDorazi'),
      ...otazkyBezDorazeni.map((o) => o.text),
    ];
    const radky = odpovedeli.map((p) => [
      p.jmeno,
      p.dorazi === true ? t('akce.malaAno') : t('akce.malaNe'),
      ...otazkyBezDorazeni.map((o) => bunkaOdpovedi(o, p)),
    ]);
    const text = [hlavicka, ...radky].map((r) => r.join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setHlaska(t('akce.tabulkaZkopirovana'));
    } catch {
      window.prompt(t('akce.zkopirujteTabulku'), text);
    }
  }

  async function pridejVybrane() {
    if (!detail.id || vybrani.length === 0) return;
    const lide = kandidati
      .filter((k) => vybrani.includes(k.id))
      .map((k) => ({ userId: k.id, jmeno: k.jmeno, email: k.email }));
    const data = await posli(
      `/api/admin/akce/${encodeURIComponent(detail.id)}/pozvanky`,
      { lide },
      t('akce.pridanoDoSeznamu'),
    );
    if (data) setVybrani([]);
  }

  async function pridejRucne() {
    if (!detail.id || !rucniMail.includes('@')) {
      setChyba(t('akce.zadejtePlatnouAdresu'));
      return;
    }
    const data = await posli(
      `/api/admin/akce/${encodeURIComponent(detail.id)}/pozvanky`,
      { lide: [{ jmeno: rucniJmeno || rucniMail, email: rucniMail }] },
      t('akce.pridanoDoSeznamu'),
    );
    if (data) {
      setRucniJmeno('');
      setRucniMail('');
    }
  }

  /**
   * ROZESLÁNÍ. Bez `ids` jde pozvánka všem, komu ještě neodešla; s jedním id
   * jen tomu jednomu (zadání 25. 11. 2026: „mělo by jít rozesílat pozvánky po
   * jednom, ne jen hromadně") - u každého člověka v seznamu je na to
   * tlačítko.
   */
  async function rozesli(ids?: string[], komu?: string) {
    if (!detail.id) return;
    const kolik = ids?.length ?? pozvanky.filter((p) => !p.odeslanoAt).length;
    if (kolik === 0) {
      setHlaska(t('akce.vsemUzOdeslo'));
      return;
    }
    // Čeština počítá jinak než angličtina (1 / 2-4 / 5+) - proto tři klíče,
    // v angličtině je ve všech táž věta (pravidlo 7).
    const otazka = komu
      ? t('akce.poslatPozvanku', { komu })
      : kolik === 1
        ? t('akce.odeslatJednu')
        : kolik < 5
          ? t('akce.odeslatNekolik', { kolik })
          : t('akce.odeslatMnoho', { kolik });
    if (!window.confirm(otazka)) return;
    await posli(
      `/api/admin/akce/${encodeURIComponent(detail.id)}/odeslat`,
      ids ? { pozvanky: ids } : {},
      komu ? t('akce.pozvankaOdeslana') : t('akce.rozeslano'),
    );
  }

  async function odeber(id: string) {
    if (!detail.id) return;
    await posli(
      `/api/admin/akce/${encodeURIComponent(detail.id)}/pozvanky`,
      { odebrat: id },
      t('akce.odebranoZeSeznamu'),
    );
  }

  /**
   * ÚPRAVY ANKETY (zadání 25. 11. 2026: „chci ty anketní otázky modifikovat
   * a přidávat nové"). Mění se jen tady v prohlížeči; uloží se s pozvánkou,
   * takže se nikam neklikne dvakrát.
   *
   * Klíč otázky se po založení UŽ NEMĚNÍ - odpovědi se podle něj ukládají
   * a přejmenováním klíče by se ztratily.
   */
  function upravOtazku(id: string, zmena: Partial<Otazka>) {
    setOtazky((o) => o.map((x) => (x.id === id ? { ...x, ...zmena } : x)));
  }

  /**
   * MOŽNOSTI JSOU ŘÁDKY, NE JEDNO POLE (oprava 25. 11. 2026: „u ankety nemůžu
   * přidat možnosti pro odpověď… je tam jen jedno pole").
   *
   * Do té doby to byla textová plocha, kde měla být každá možnost na vlastním
   * řádku - jenže prázdné řádky se zahazovaly hned při psaní, takže Enter
   * nový řádek nezaložil a dál než k jedné možnosti se nikdo nedostal.
   */
  function pridejMoznost(id: string) {
    setOtazky((o) =>
      o.map((x) => (x.id === id ? { ...x, moznosti: [...(x.moznosti ?? []), ''] } : x)),
    );
  }

  function upravMoznost(id: string, poradi: number, hodnota: string) {
    setOtazky((o) =>
      o.map((x) =>
        x.id === id
          ? { ...x, moznosti: (x.moznosti ?? []).map((m, i) => (i === poradi ? hodnota : m)) }
          : x,
      ),
    );
  }

  function smazMoznost(id: string, poradi: number) {
    setOtazky((o) =>
      o.map((x) =>
        x.id === id ? { ...x, moznosti: (x.moznosti ?? []).filter((_, i) => i !== poradi) } : x,
      ),
    );
  }

  function pridejOtazku(typ: Otazka['typ']) {
    setOtazky((o) => [
      ...o,
      {
        id: novyKlicOtazky(),
        text: '',
        typ,
        ...(typ === 'VYBER' ? { moznosti: [], vicMoznosti: true } : {}),
        napoveda: null,
      },
    ]);
  }

  function posunOtazku(id: string, smer: -1 | 1) {
    if (id === KLIC_DORAZI) return;
    setOtazky((o) => {
      const i = o.findIndex((x) => x.id === id);
      const j = i + smer;
      if (i < 0 || j < 0 || j >= o.length) return o;
      // Přes základní otázku se nepřesouvá - ta je vždycky první.
      if (o[j]?.id === KLIC_DORAZI) return o;
      const nove = [...o];
      [nove[i], nove[j]] = [nove[j], nove[i]];
      return nove;
    });
  }

  const stav = (p: PozvankaPrehled) => {
    if (!p.odeslanoAt) return t('akce.stavNepozvano');
    if (!p.odpovedelAt) return t('akce.stavCeka');
    return p.dorazi ? t('akce.stavDorazi') : t('akce.stavNedorazi');
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        {/* NADPIS JE NÁZEV AKCE (zadání 29. 11. 2026: „tady bych už měl být
            na stránce té akce, takže by měl být název velkým"). Sekce se
            jmenuje drobným písmem nad ním - z přehledu se stránka stala
            stránkou jednoho večírku. */}
        <div>
          <span className="text-[11px] font-heading uppercase tracking-wide text-muted">
            {t('akce.sekce')}
          </span>
          <h1 className="font-heading font-semibold text-2xl sm:text-3xl text-ink m-0 mt-0.5 uppercase">
            {detail.id ? detail.nazev : t('akce.novaAkce')}
          </h1>
          <p className="text-sm font-body text-muted m-0 mt-1">{t('akce.podnadpis')}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Celkem pozvaných - menší číslo u tlačítek, velké karty níž patří
              třem hromádkám, které mají pod sebou sloupce jmen. */}
          {detail.id && (
            <span className="rounded-pill border border-line bg-field px-3.5 py-2 text-xs font-heading font-semibold text-muted">
              {prelozitNaKusy(jazyk, 'akce.pozvanoOdeslano', ['pozvano', 'odeslano']).map((kus, i) =>
                kus.znacka ? (
                  <strong key={i} className="text-ink tabular-nums">
                    {kus.znacka === 'pozvano' ? souhrn.pozvano : souhrn.odeslano}
                  </strong>
                ) : (
                  <span key={i}>{kus.text}</span>
                ),
              )}
            </span>
          )}
          {/* PŘEPÍNAČ JEN KDYŽ JE CO PŘEPÍNAT (29. 11. 2026: „je to podstránka,
              defakto. Když kliknu na tu dočasnou ikonu, tak je to jen
              zkratka"). U jediné akce by pilulka jen opakovala nadpis. */}
          {akce.length > 1 &&
            akce
              .filter((a) => a.id !== detail.id)
              .map((a) => (
                <a
                  key={a.id}
                  href={`/admin/akce?id=${encodeURIComponent(a.id)}`}
                  className="rounded-pill border border-line px-3.5 py-2 text-xs font-heading font-semibold text-muted no-underline hover:text-brand-purple hover:border-brand-purple transition-colors"
                >
                  {a.nazev}
                </a>
              ))}
          {/* POZVÁNÍ A ROZESLÁNÍ JE VŽDYCKY NAHOŘE (zadání 27. 11. 2026:
              „akce, kdy dávám lidi do pozvánek a posílám, musí být až ve
              vyskakovacím okně, ne v záložce. A chci to tlačítko mít vždy
              někde nahoře"). Stojí v hlavičce, takže je po ruce z každé
              záložky. */}
          {detail.id && (
            <button
              type="button"
              onClick={() => setRozesilaniOtevrene(true)}
              className="inline-flex items-center gap-2 rounded-pill bg-brand-green text-onAccent font-heading font-semibold text-sm px-4 py-2.5 border-0 cursor-pointer shadow-sm hover:brightness-95 transition"
            >
              <span
                aria-hidden
                className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-onAccent/20 text-base leading-none"
              >
                +
              </span>
              {t('akce.pozvat')}
              {nepozvani > 0 && <span className="tabular-nums opacity-80">{nepozvani}</span>}
            </button>
          )}
          {/* NOVÁ AKCE UŽ TU NEVELÍ (29. 11. 2026: „novou akci udělám přes
              odkaz Akce na horní liště až pak"). Tahle stránka je jeden
              večírek; zakládání je drobný odkaz, ne druhé barevné tlačítko
              vedle nadpisu. */}
          <button
            type="button"
            onClick={() => {
              setDetail(PRAZDNA);
              setHlaska(null);
              setChyba(null);
            }}
            className="rounded-pill border border-line bg-transparent text-muted font-heading font-semibold text-xs px-3.5 py-2 cursor-pointer hover:text-brand-purple hover:border-brand-purple transition-colors"
          >
            {t('akce.novaAkce')}
          </button>
        </div>
      </div>

      {/* VELKÁ ČÍSLA NA PRVNÍ POHLED (zadání 29. 11. 2026: „pojďme ještě
          udělat ty čísla větší, ať svítí na první obrazovce"). Trojice sedí
          jedna ku jedné nad sloupci jmen níž - stejné pořadí i barvy
          („no ale pod číslem pozváno je sloupec nedorazí"). Kolik je pozvaných
          celkem, stojí jako menší číslo nahoře u tlačítek. */}
      {detail.id && (
        <div className="grid gap-3 grid-cols-3">
          {[
            {
              popis: t('akce.kartaDorazi'),
              hodnota: souhrn.dorazi,
              pod: t('akce.kartaZPozvanych', { pocet: souhrn.pozvano }),
              barva: 'border-brand-green/40 bg-brand-green/10',
              cislo: 'text-brand-greenDeep',
            },
            {
              popis: t('akce.kartaNedorazi'),
              hodnota: souhrn.nedorazi,
              pod: t('akce.kartaOdpovedelo', { pocet: souhrn.odpovedelo }),
              barva: 'border-line bg-dangerTint',
              cislo: 'text-danger',
            },
            {
              popis: t('akce.kartaCeka'),
              hodnota: ceka.length,
              pod: t('akce.kartaNeodpovedelo'),
              barva: 'border-line bg-field',
              cislo: 'text-ink',
            },
          ].map((k) => (
            <div
              key={k.popis}
              className={`rounded-card border px-3 py-3 sm:px-4 sm:py-4 flex flex-col items-center text-center gap-1 ${k.barva}`}
            >
              <span className="text-[11px] sm:text-xs font-heading font-semibold uppercase tracking-wide text-muted">
                {k.popis}
              </span>
              <strong
                className={`font-heading font-semibold tabular-nums leading-none text-4xl sm:text-5xl ${k.cislo}`}
              >
                {k.hodnota}
              </strong>
              <span className="text-[11px] font-body text-muted">{k.pod}</span>
            </div>
          ))}
        </div>
      )}

      {detail.id && (
        <div className="flex items-center gap-1.5 flex-wrap border-b border-line pb-3">
          {[
            { klic: 'pozvanka' as const, nazev: t('akce.zalozkaPozvanka') },
            { klic: 'odpovedi' as const, nazev: t('akce.zalozkaOdpovedi', { pocet: dorazi.length }) },
            { klic: 'nakup' as const, nazev: t('akce.zalozkaNakup') },
          ].map((z) => (
            <button
              key={z.klic}
              type="button"
              onClick={() => setZalozka(z.klic)}
              className={`rounded-pill border px-3.5 py-2 text-xs font-heading font-semibold transition-colors ${
                vidimZalozku === z.klic
                  ? 'border-brand-green bg-brand-green text-onAccent'
                  : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
              }`}
            >
              {z.nazev}
            </button>
          ))}
        </div>
      )}

      {chyba && (
        <p className="text-sm font-body text-danger bg-dangerTint rounded-lg px-3 py-2 m-0">{chyba}</p>
      )}
      {hlaska && <p className="text-sm font-body text-brand-greenDeep m-0">{hlaska}</p>}

      {/* VŠECHNO NA JEDNÉ STRÁNCE (25. 11. 2026): vlevo se píše a vybírá,
          vpravo je vidět, co z toho vznikne. Na úzké obrazovce jde náhled
          pod ovládání, ať se nic nemačká. */}
      <div
        className={`grid gap-5 items-start ${vidimZalozku === 'pozvanka' ? 'lg:grid-cols-2' : ''}`}
      >
        <div className="flex flex-col gap-5 min-w-0">

      {vidimZalozku === 'pozvanka' && (
        <>
      {/* 1. POZVÁNKA */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
        <h2 className="font-heading font-semibold text-base text-ink m-0">
          {t('akce.nadpisPozvanka')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className={popisek}>{t('akce.poleNazev')}</span>
            <input
              value={detail.nazev}
              onChange={(e) => setDetail({ ...detail, nazev: e.target.value })}
              placeholder={t('akce.vzorNazev')}
              className={pole}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={popisek}>{t('akce.poleKdy')}</span>
            <input
              type="datetime-local"
              value={detail.kdy}
              onChange={(e) => setDetail({ ...detail, kdy: e.target.value })}
              className={pole}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={popisek}>{t('akce.poleKde')}</span>
            <input
              value={detail.misto}
              onChange={(e) => setDetail({ ...detail, misto: e.target.value })}
              placeholder={t('akce.vzorKde')}
              className={pole}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={popisek}>{t('akce.poleMapa')}</span>
            <input
              value={detail.mapa}
              onChange={(e) => setDetail({ ...detail, mapa: e.target.value })}
              placeholder={t('akce.vzorMapa')}
              className={pole}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={popisek}>{t('akce.poleOdpovedetDo')}</span>
            <input
              type="date"
              value={detail.odpovedDo}
              onChange={(e) => setDetail({ ...detail, odpovedDo: e.target.value })}
              className={pole}
            />
          </label>
        </div>
        {/* TEXT KAŽDÉHO MAILU ZVLÁŠŤ (zadání 25. 11. 2026: „nemůžu měnit
            všechny verze notifikací - myslím textově"). Píše se do toho
            mailu, který je zrovna v náhledu vpravo - přepínač nad náhledem
            přepíná obojí naráz, aby bylo vidět, co se zrovna mění. */}
        <label className="flex flex-col gap-1.5">
          <span className="flex items-center justify-between gap-2 flex-wrap">
            <span className={popisek}>{t(vybranyDruh.klicNadpis)}</span>
            <span className="flex items-center gap-1.5">
              {DRUHY_NAHLEDU.map((d) => (
                <button
                  key={d.klic}
                  type="button"
                  onClick={() => setDruhNahledu(d.klic)}
                  className={`rounded-pill border px-2.5 py-1 text-xs font-heading font-semibold transition-colors ${
                    druhNahledu === d.klic
                      ? 'border-brand-green bg-brand-green text-onAccent'
                      : 'border-line text-muted hover:border-brand-purple'
                  }`}
                >
                  {t(d.klicNazev)}
                </button>
              ))}
            </span>
          </span>
          <textarea
            value={detail[vybranyDruh.pole]}
            onChange={(e) => setDetail({ ...detail, [vybranyDruh.pole]: e.target.value })}
            rows={6}
            placeholder={t(vybranyDruh.klicVzor)}
            className={pole}
          />
        </label>
        <div>
          <button
            type="button"
            onClick={() => void ulozDetail()}
            disabled={pracuje}
            className="rounded-lg bg-brand-purple text-white font-heading font-semibold text-sm px-4 py-2 border-0 cursor-pointer disabled:opacity-60"
          >
            {detail.id ? t('akce.ulozit') : t('akce.zalozitAkci')}
          </button>
        </div>
      </section>

      {/* ANKETA SE OTEVÍRÁ V OKNĚ (zadání 27. 11. 2026: „to nastavení… dal
          do karty. Na úvodní straně jen přehledy"). Na stránce zůstává jen
          karta s tím, na co se ptáme; editor otázek je za tlačítkem. */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-heading font-semibold text-base text-ink m-0">
              {t('akce.nadpisAnketa')}
            </h2>
            <p className="text-sm font-body text-muted m-0 mt-1">
              {t('akce.anketaPopis', {
                tlacitko: vUvozovkach(detail.id ? t('akce.ulozit') : t('akce.zalozitAkci')),
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAnketaOtevrena(true)}
            className="rounded-lg border border-line px-3.5 py-2 text-xs font-heading font-semibold text-brand-purple hover:border-brand-purple transition-colors"
          >
            {t('akce.upravitOtazky', { pocet: otazky.length })}
          </button>
        </div>
        <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
          {otazky.map((o) => (
            <li
              key={o.id}
              className="rounded-lg border border-line bg-field px-3 py-2 flex items-center gap-2 flex-wrap"
            >
              <span className="text-sm font-heading text-ink">{o.text || t('akce.bezOtazky')}</span>
              <span className="text-[11px] font-body text-muted">
                {o.typ === 'ANO_NE'
                  ? `${o.ano ?? t('akce.malaAno')} / ${o.ne ?? t('akce.malaNe')}`
                  : o.typ === 'VYBER'
                    ? (o.moznosti ?? []).join(' · ')
                    : t('akce.vlastniSlova')}
              </span>
              {o.id === KLIC_DORAZI && (
                <span className="ml-auto rounded-pill border border-line px-2 py-0.5 text-[10px] font-heading font-semibold text-muted">
                  {t('akce.zakladni')}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
        </>
      )}

      {detail.id && (
        <>
          {vidimZalozku === 'odpovedi' && (
          <>
          {/* 3. KDO DORAZÍ (zadání 26. 11. 2026: „chci přehledně vidět na
              jednom místě, kdo dorazí"). Nejdřív jména ve třech sloupcích -
              dorazí, nedorazí, čeká se - a teprve pod nimi podrobnosti. Počty
              se tu neopakují (29. 11. 2026): ty svítí velkým písmem nahoře.
              Rozesílání se přestěhovalo do záložky Lidé; tahle záložka se
              jen kouká. */}
          <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
            <h2 className="font-heading font-semibold text-base text-ink m-0">
              {t('akce.nadpisKdoDorazi')}
            </h2>

            {/* Tři sloupce jmen - tohle je to „jedno místo". */}
            <div className="grid gap-3 sm:grid-cols-3 items-start">
              {[
                { nazev: t('akce.kartaDorazi'), lide: dorazi, barva: 'border-brand-green/40 bg-brand-green/10 text-brand-greenDeep' },
                { nazev: t('akce.kartaNedorazi'), lide: nedorazi, barva: 'border-line bg-dangerTint text-danger' },
                { nazev: t('akce.kartaCeka'), lide: ceka, barva: 'border-line bg-field text-muted' },
              ].map((sl) => (
                <div key={sl.nazev} className={`rounded-lg border px-3 py-2.5 flex flex-col gap-1.5 ${sl.barva}`}>
                  <span className="text-[11px] font-heading uppercase tracking-wide">{sl.nazev}</span>
                  {sl.lide.length === 0 ? (
                    <span className="text-xs font-body opacity-70">—</span>
                  ) : (
                    // BEZ POSUVNÍKU (zadání 30. 11. 2026: „a tady v těch
                    // oknech dejme pryč ty posuvníky, ať je vždy vidět celý
                    // seznam ve sloupcích"). Sloupce byly stejně vysoké
                    // a dlouhý se uvnitř scrolloval - kdo hledal jméno,
                    // musel scrollovat v každém zvlášť. Teď se natáhnou
                    // podle obsahu a stránka se roluje jako celek.
                    <ul className="list-none p-0 m-0 flex flex-col gap-0.5">
                      {sl.lide.map((p) => (
                        <li key={p.id} className="text-xs font-body text-ink">
                          {p.jmeno}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            {/* HOTEL (zadání 30. 11. 2026: „mám tady ještě odkazy na online
                check-in pro hosty, kteří mají hotel. Ten je unikátní.
                + bych chtěl zaslat každému člověku odkaz na mapu, jak se
                dostanou na hotel").

                KDO MÁ HOTEL, SE NEVYPISUJE ZVLÁŠŤ - jsou to ti, co v anketě
                řekli, že potřebují přespat. Odkaz na check-in je u každého
                jiný (dostane ho od hotelu), mapa je jedna pro všechny.
                Obojí odejde v PŘIPOMÍNCE DEN PŘEDEM, a jen ubytovaným. */}
            {otazkaHotelu && ubytovani.length > 0 && (
              <div className="rounded-card border border-line bg-field p-3 sm:p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h3 className="font-heading font-semibold text-sm text-ink m-0">
                    {t('akce.hotel', { pocet: ubytovani.length })}
                  </h3>
                  <span className="text-xs font-body text-muted">{t('akce.hotelPopis')}</span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className={popisek}>{t('akce.poleHotelNazev')}</span>
                    <input
                      value={detail.hotelNazev}
                      onChange={(e) => setDetail({ ...detail, hotelNazev: e.target.value })}
                      onBlur={() => void ulozDetail()}
                      placeholder="Hotel Zlatá husa"
                      className={pole}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className={popisek}>{t('akce.poleHotelMapa')}</span>
                    <input
                      value={detail.hotelMapa}
                      onChange={(e) => setDetail({ ...detail, hotelMapa: e.target.value })}
                      onBlur={() => void ulozDetail()}
                      placeholder="https://maps.app.goo.gl/…"
                      className={pole}
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className={popisek}>{t('akce.poleCheckin')}</span>
                  <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
                    {ubytovani.map((p) => (
                      <li key={p.id} className="flex items-center gap-2 flex-wrap">
                        <span className="w-[180px] shrink-0 text-sm font-body text-ink truncate">
                          {p.jmeno}
                        </span>
                        <input
                          value={checkiny[p.id] ?? ''}
                          onChange={(e) =>
                            setCheckiny((c) => ({ ...c, [p.id]: e.target.value }))
                          }
                          onBlur={() => void ulozCheckin(p.id)}
                          placeholder="https://checkin.hotel.cz/…"
                          className={`${pole} flex-1 min-w-[220px]`}
                        />
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs font-body text-muted m-0">{t('akce.checkinPopis')}</p>
                </div>
              </div>
            )}

            {/* KAŽDÁ OTÁZKA SVOJE KARTA (zadání 27. 11. 2026: „seznam pití bych
                dal do karty"). Počítá se jen z těch, kdo dorazí - skleničku
                pro nepřítomného nikdo nechystá. */}
            <div className="grid gap-3 sm:grid-cols-2">
            {souhrn.otazky.map((o) => {
              const maCo =
                o.ano > 0 || o.ne > 0 || o.moznosti.length > 0 || o.texty.length > 0;
              if (!maCo) return null;
              return (
                <div
                  key={o.otazka.id}
                  className="rounded-card border border-line bg-field p-3 flex flex-col gap-2"
                >
                  <span className="text-[11px] font-heading uppercase tracking-wide text-muted">
                    {o.otazka.text}
                  </span>
                  {o.otazka.typ === 'ANO_NE' && (
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-pill border border-brand-green/40 bg-brand-green/10 text-brand-greenDeep px-3 py-1.5 text-xs font-heading font-semibold">
                        {t('akce.anoPocet', { pocet: o.ano })}
                      </span>
                      <span className="rounded-pill border border-line bg-field text-muted px-3 py-1.5 text-xs font-heading font-semibold">
                        {t('akce.nePocet', { pocet: o.ne })}
                      </span>
                    </div>
                  )}
                  {o.otazka.typ === 'VYBER' && (
                    <div className="flex flex-wrap gap-2">
                      {o.moznosti.map((m) => (
                        <span
                          key={m.nazev}
                          className="rounded-pill border border-brand-green/40 bg-brand-green/10 text-brand-greenDeep px-3 py-1.5 text-xs font-heading font-semibold"
                        >
                          {m.nazev}: {m.pocet}
                        </span>
                      ))}
                    </div>
                  )}
                  {o.otazka.typ === 'TEXT' && (
                    <ul className="list-none p-0 m-0 flex flex-col gap-1 max-h-[200px] overflow-y-auto">
                      {o.texty.map((t) => (
                        <li key={t.jmeno + t.text} className="text-xs font-body text-ink">
                          <span className="font-heading font-semibold">{t.jmeno}:</span> {t.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
            </div>

            {/* TABULKA ODPOVĚDÍ (zadání 26. 11. 2026: „chci už průběžný přehled
                v tabulce, kolik kdo čeho bude pít, kdo potřebuje hotel").
                Jen ti, kdo odpověděli - na koho se čeká, je vidět v seznamu
                níž. Vodorovné rolování, protože otázek může přibývat. */}
            {odpovedeli.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-heading uppercase tracking-wide text-muted">
                    {t('akce.kdoCoVyplnil', { pocet: odpovedeli.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => void zkopirujTabulku()}
                    className="text-xs font-heading font-semibold text-brand-purple hover:underline"
                  >
                    {t('akce.kopirovatTabulku')}
                  </button>
                </div>
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full border-collapse text-xs font-body">
                    <thead>
                      <tr className="bg-field">
                        <th className="text-left font-heading font-semibold text-muted px-3 py-2">
                          {t('akce.sloupecJmeno')}
                        </th>
                        <th className="text-left font-heading font-semibold text-muted px-3 py-2">
                          {t('akce.sloupecDorazi')}
                        </th>
                        {otazkyBezDorazeni.map((o) => (
                          <th
                            key={o.id}
                            className="text-left font-heading font-semibold text-muted px-3 py-2 whitespace-nowrap"
                          >
                            {o.text}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {odpovedeli.map((p) => (
                        <tr key={p.id} className="border-t border-line">
                          <td className="px-3 py-2 font-heading font-semibold text-ink whitespace-nowrap">
                            {p.jmeno}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`rounded-pill px-2 py-0.5 text-[11px] font-heading font-semibold ${
                                p.dorazi === true
                                  ? 'bg-brand-green/15 text-brand-greenDeep'
                                  : 'bg-dangerTint text-danger'
                              }`}
                            >
                              {p.dorazi === true ? t('akce.malaAno') : t('akce.malaNe')}
                            </span>
                          </td>
                          {otazkyBezDorazeni.map((o) => (
                            <td key={o.id} className="px-3 py-2 text-ink align-top">
                              {bunkaOdpovedi(o, p)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </section>
          </>
          )}

          {vidimZalozku === 'nakup' && (
          <>
          {/* NÁKUPNÍ SEZNAM S ODŠKRTÁVÁNÍM (zadání 29. 11. 2026: „udělej mi
              přehledný nákupní seznam s checklistem, ať si můžu odškrtávat,
              co máme. Ale u alkoholu musíme zohlednit i množství").
              Tabulka níž je plánování - kolik čeho na osobu; tohle je to, co
              si člověk vezme do obchodu. Odškrtnutí se drží u akce, ne
              v prohlížeči: nakupuje víc lidí a každý má vidět, co už je. */}
          {nakup.length > 0 && (
          <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-heading font-semibold text-base text-ink m-0">
                {t('akce.nadpisNakupniSeznam')}
              </h2>
              <span className="flex items-center gap-3 flex-wrap">
                <span className="text-xs font-body text-muted tabular-nums">
                  {t('akce.hotovoZ', {
                    hotovo: nakup.filter((p) => p.koupeno).length,
                    celkem: nakup.length,
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(seznamDoSchranky());
                    setHlaska(t('akce.seznamVeSchrance'));
                  }}
                  className="rounded-lg border border-line px-3 py-1.5 text-xs font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
                >
                  {t('akce.zkopirovatSeznam')}
                </button>
                {nakup.some((p) => p.koupeno) && (
                  <button
                    type="button"
                    onClick={() => void ulozNakup(nakup.map((p) => ({ ...p, koupeno: false })))}
                    className="rounded-lg border border-line px-3 py-1.5 text-xs font-heading font-semibold text-muted hover:border-brand-purple transition-colors"
                  >
                    {t('akce.zrusitOdskrtani')}
                  </button>
                )}
              </span>
            </div>

            <ul className="list-none p-0 m-0 grid gap-1.5 sm:grid-cols-2">
              {nakup.map((polozka) => {
                const pocet = pocetProCil(pozvanky, polozka.proKoho);
                const kolik = mnozstviPolozky(polozka.naOsobu, pocet.jiste);
                const strop = mnozstviPolozky(polozka.naOsobu, pocet.strop);
                const lahve = lahvePolozky(polozka.nazev, polozka.jednotka, kolik);
                return (
                  <li key={polozka.id}>
                    <label
                      className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                        polozka.koupeno
                          ? 'border-brand-green/40 bg-brand-green/10'
                          : 'border-line bg-field hover:border-brand-purple'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(polozka.koupeno)}
                        onChange={() =>
                          void ulozNakup(
                            nakup.map((x) =>
                              x.id === polozka.id ? { ...x, koupeno: !x.koupeno } : x,
                            ),
                          )
                        }
                        className="mt-0.5 w-5 h-5 accent-brand-green cursor-pointer shrink-0"
                      />
                      <span className="flex flex-col gap-0.5 min-w-0">
                        <span
                          className={`font-heading font-semibold text-sm ${
                            polozka.koupeno ? 'text-muted line-through' : 'text-ink'
                          }`}
                        >
                          {polozka.nazev}
                        </span>
                        <span className="text-xs font-body text-muted tabular-nums">
                          <strong className="font-heading text-ink">
                            {lahve ? `${lahve.pocet}× ${lahve.objem} l` : `${kolik} ${polozka.jednotka}`}
                          </strong>
                          {lahve
                            ? ` ${t('akce.celkemVJednotkach', {
                                kolik,
                                jednotka: polozka.jednotka,
                              })}`
                            : ''}
                          {strop > kolik
                            ? ` ${t('akce.stropVJednotkach', {
                                kolik: strop,
                                jednotka: polozka.jednotka,
                              })}`
                            : ''}
                        </span>
                        <span className="text-[11px] font-body text-muted">
                          {t('akce.proKohoLidi', {
                            popis: popisProKoho(polozka.proKoho),
                            pocet:
                              pocet.strop > pocet.jiste
                                ? `${pocet.jiste}/${pocet.strop}`
                                : pocet.jiste,
                          })}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <p className="text-xs font-body text-muted m-0">
              {prelozitKolem(jazyk, 'akce.nakupPopis', 'celek')[0]}
              <strong className="font-heading text-ink">{t('akce.nakupPopisCelek')}</strong>
              {prelozitKolem(jazyk, 'akce.nakupPopis', 'celek')[1]}
            </p>
          </section>
          )}

          {/* 4. CO NAKOUPIT (zadání 26. 11. 2026: „odhad, kolik toho nakoupit…
              plánovač jídla - napíšu položku, třeba šunka, a vedle mi to
              udělá odhad, kolik toho koupit celkem").
              Jídlo i pití v jedné tabulce - je to totéž počítání, liší se jen
              to, pro koho se počítá. */}
          <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-heading font-semibold text-base text-ink m-0">
                {t('akce.nadpisCoNakoupit')}
              </h2>
              <span className="flex items-center gap-3 flex-wrap">
                <span className="text-xs font-body text-muted">{t('akce.jisteStrop')}</span>
                <button
                  type="button"
                  onClick={() => void ulozNakup(navrhNakupu(otazky, nakup))}
                  className="rounded-lg border border-line px-3 py-1.5 text-xs font-heading font-semibold text-brand-purple hover:border-brand-purple transition-colors"
                >
                  {t('akce.navrhnoutNakup')}
                </button>
              </span>
            </div>

            {nakup.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full border-collapse text-xs font-body">
                  <thead>
                    <tr className="bg-field">
                      <th className="text-left font-heading font-semibold text-muted px-3 py-2">
                        {t('akce.slPolozka')}
                      </th>
                      <th className="text-left font-heading font-semibold text-muted px-3 py-2">
                        {t('akce.slNaOsobu')}
                      </th>
                      <th className="text-left font-heading font-semibold text-muted px-3 py-2">
                        {t('akce.slProKoho')}
                      </th>
                      <th className="text-right font-heading font-semibold text-muted px-3 py-2">
                        {t('akce.slLidi')}
                      </th>
                      <th className="text-right font-heading font-semibold text-muted px-3 py-2">
                        {t('akce.slKoupitJiste')}
                      </th>
                      <th className="text-right font-heading font-semibold text-muted px-3 py-2">
                        {t('akce.slStrop')}
                      </th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {nakup.map((polozka) => {
                      const pocet = pocetProCil(pozvanky, polozka.proKoho);
                      return (
                        <tr key={polozka.id} className="border-t border-line">
                          <td className="px-3 py-2">
                            <input
                              value={polozka.nazev}
                              onChange={(e) => prejmenujPolozku(polozka.id, e.target.value)}
                              onBlur={() => void ulozNakup(nakup)}
                              className="w-[150px] rounded-lg border border-line bg-field px-2 py-1.5 text-xs font-body text-ink outline-none focus:border-brand-purple"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <span className="flex items-center gap-1.5">
                              <input
                                value={String(polozka.naOsobu)}
                                onChange={(e) =>
                                  upravPolozku(polozka.id, {
                                    naOsobu: Number(e.target.value.replace(',', '.')) || 0,
                                    // Přepsané číslo je vlastní - odhad do něj
                                    // od téhle chvíle nemluví.
                                    odhad: false,
                                  })
                                }
                                onBlur={() => void ulozNakup(nakup)}
                                inputMode="decimal"
                                className="w-[70px] rounded-lg border border-line bg-field px-2 py-1.5 text-xs font-body text-ink tabular-nums outline-none focus:border-brand-purple"
                              />
                              <input
                                value={polozka.jednotka}
                                onChange={(e) => upravPolozku(polozka.id, { jednotka: e.target.value, odhad: false })}
                                onBlur={() => void ulozNakup(nakup)}
                                className="w-[60px] rounded-lg border border-line bg-field px-2 py-1.5 text-xs font-body text-ink outline-none focus:border-brand-purple"
                              />
                              {polozka.odhad && (
                                <span
                                  title={t('akce.odhadBublina', {
                                    proc: t(odhadPolozky(polozka.nazev).klic),
                                  })}
                                  className="rounded-pill border border-line bg-field px-2 py-0.5 text-[10px] font-heading font-semibold text-muted whitespace-nowrap"
                                >
                                  {t('akce.odhadZnacka')}
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={polozka.proKoho}
                              onChange={(e) =>
                                void ulozNakup(
                                  nakup.map((x) =>
                                    x.id === polozka.id ? { ...x, proKoho: e.target.value } : x,
                                  ),
                                )
                              }
                              className="max-w-[220px] rounded-lg border border-line bg-field px-2 py-1.5 text-xs font-body text-ink outline-none focus:border-brand-purple"
                            >
                              {cile.map((c) => (
                                <option key={c.klic} value={c.klic}>
                                  {c.klicPopisu ? t(c.klicPopisu) : c.popis}
                                </option>
                              ))}
                              {!cile.some((c) => c.klic === polozka.proKoho) && (
                                <option value={polozka.proKoho}>
                                  {popisProKoho(polozka.proKoho)}
                                </option>
                              )}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-muted whitespace-nowrap">
                            {pocet.jiste}
                            {pocet.strop > pocet.jiste && <span className="text-muted"> / {pocet.strop}</span>}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-heading font-semibold text-ink whitespace-nowrap">
                            {mnozstviPolozky(polozka.naOsobu, pocet.jiste)} {polozka.jednotka}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-muted whitespace-nowrap">
                            {mnozstviPolozky(polozka.naOsobu, pocet.strop)} {polozka.jednotka}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => void ulozNakup(nakup.filter((x) => x.id !== polozka.id))}
                              className="text-xs font-heading font-semibold text-danger"
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Přidání položky - jídlo i pití stejnou cestou. */}
            <div className="flex items-end gap-2 flex-wrap border-t border-line pt-3">
              <label className="flex flex-col gap-1.5 w-[170px]">
                <span className={popisek}>{t('akce.slPolozka')}</span>
                <input
                  value={novaPolozka.nazev}
                  onChange={(e) => setNovaPolozka({ ...novaPolozka, nazev: e.target.value })}
                  placeholder={t('akce.vzorPolozka')}
                  className={pole}
                />
              </label>
              <label className="flex flex-col gap-1.5 w-[110px]">
                <span className={popisek}>{t('akce.slNaOsobu')}</span>
                <input
                  value={novaPolozka.naOsobu}
                  onChange={(e) => setNovaPolozka({ ...novaPolozka, naOsobu: e.target.value })}
                  placeholder={String(odhadNove.naOsobu)}
                  inputMode="decimal"
                  className={pole}
                />
              </label>
              <label className="flex flex-col gap-1.5 w-[90px]">
                <span className={popisek}>{t('akce.poleJednotka')}</span>
                <input
                  value={novaPolozka.jednotka}
                  onChange={(e) => setNovaPolozka({ ...novaPolozka, jednotka: e.target.value })}
                  placeholder={odhadNove.jednotka}
                  className={pole}
                />
              </label>
              <label className="flex flex-col gap-1.5 w-[240px]">
                <span className={popisek}>{t('akce.slProKoho')}</span>
                <select
                  value={novaPolozka.proKoho}
                  onChange={(e) => setNovaPolozka({ ...novaPolozka, proKoho: e.target.value })}
                  className={pole}
                >
                  {cile.map((c) => (
                    <option key={c.klic} value={c.klic}>
                      {c.klicPopisu ? t(c.klicPopisu) : c.popis}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={pridejPolozku}
                className="rounded-lg border border-line px-4 py-2 text-sm font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
              >
                {t('akce.pridatPolozku')}
              </button>
            </div>
            <p className="text-xs font-body text-muted m-0">
              {novaPolozka.nazev.trim() ? (
                <>
                  {
                    prelozitKolem(jazyk, 'akce.odhadPro', 'mnozstvi', {
                      nazev: novaPolozka.nazev.trim(),
                      proc: t(odhadNove.klic),
                    })[0]
                  }
                  <strong className="font-heading text-ink">
                    {odhadNove.naOsobu} {odhadNove.jednotka}
                  </strong>
                  {
                    prelozitKolem(jazyk, 'akce.odhadPro', 'mnozstvi', {
                      nazev: novaPolozka.nazev.trim(),
                      proc: t(odhadNove.klic),
                    })[1]
                  }
                </>
              ) : (
                <>
                  {prelozitKolem(jazyk, 'akce.davkuNavrhne', 'tlacitko')[0]}
                  <strong className="font-heading text-ink">{t('akce.navrhnoutNakup')}</strong>
                  {prelozitKolem(jazyk, 'akce.davkuNavrhne', 'tlacitko')[1]}
                </>
              )}{' '}
              {t('akce.pitiJidloPopis')}
            </p>
          </section>

          {/* PANEL U STOLU (zadání 29. 11. 2026: „jednoduchá tlačítka na iPad,
              který bude stát u jídla a pití a když něco dojde, tak to může
              libovolný člověk zmáčknout a dojde to vybraným osobám z týmu").
              Tlačítka se skládají ze seznamu nákupu ve skupinách, ať jich na
              iPadu není milion; sem se jen dopisují ta navíc. */}
          <section className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-3">
            <h2 className="font-heading font-semibold text-base text-ink m-0">
              {t('akce.nadpisPanel')}
            </h2>
            <p className="text-sm font-body text-muted m-0">{t('akce.panelPopis')}</p>

            {panelOdkaz ? (
              <div className="grid gap-4 sm:grid-cols-[auto,1fr] items-start">
                {panelQr && (
                  <div
                    aria-label={t('akce.panelQrPopisek')}
                    className="w-[160px] rounded-lg bg-white p-2 [&>svg]:w-full [&>svg]:h-auto [&>svg]:block"
                    dangerouslySetInnerHTML={{ __html: panelQr }}
                  />
                )}
                <div className="flex flex-col gap-2 min-w-0">
                  <code className="text-sm font-body text-ink bg-field border border-line rounded-lg px-3 py-2 break-all">
                    {panelOdkaz}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(panelOdkaz);
                      setHlaska(t('akce.odkazVeSchrance'));
                    }}
                    className="self-start rounded-lg border border-line px-3 py-2 text-xs font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
                  >
                    {t('akce.zkopirovatOdkaz')}
                  </button>
                  <p className="text-xs font-body text-muted m-0">{t('akce.panelNaPlochu')}</p>
                </div>
              </div>
            ) : (
              <p className="text-sm font-body text-muted m-0">{t('akce.akciUloz')}</p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className={popisek}>{t('akce.poleTlacitkaNavic')}</span>
                <textarea
                  value={panelExtra}
                  onChange={(e) => setPanelExtra(e.target.value)}
                  onBlur={() => void ulozPanelExtra()}
                  rows={5}
                  placeholder={t('akce.vzorTlacitkaNavic')}
                  className={`${pole} resize-y`}
                />
              </label>
              <div className="flex flex-col gap-1.5">
                <span className={popisek}>{t('akce.jakToBudeVypadat')}</span>
                <div className="flex flex-col gap-2">
                  {nahledTlacitek.map((sek) => (
                    <div key={sek.nazev} className="flex flex-col gap-1">
                      <span className="text-[10px] font-heading uppercase tracking-wide text-muted">
                        {t(sek.klic)}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {sek.tlacitka.map((tlacitko) => (
                          <span
                            key={tlacitko}
                            className="rounded-lg border border-brand-green/40 bg-brand-green/10 px-3 py-2 text-xs font-heading font-semibold text-brand-greenDeep"
                          >
                            {popisTlacitka(tlacitko)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                  <span className="self-start rounded-lg border border-line bg-field px-3 py-2 text-xs font-heading font-semibold text-muted">
                    {t(KLIC_JINE)}
                  </span>
                </div>
                <p className="text-xs font-body text-muted m-0">
                  {prelozitNaKusy(jazyk, 'akce.panelSkupinyPopis', ['piti', 'jidlo']).map((kus, i) =>
                    kus.znacka ? (
                      <strong key={i} className="font-heading text-ink">
                        {kus.znacka === 'piti' ? t('akce.panelPiti') : t('akce.panelJidlo')}
                      </strong>
                    ) : (
                      <span key={i}>{kus.text}</span>
                    ),
                  )}
                </p>
              </div>
            </div>

            {/* KOMU TO CHODÍ (zadání 29. 11. 2026: „dodělej zaškrtávátka").
                Nabízí se tým - hercům a klientům se o prázdné míse
                neoznamuje. Dokud není nikdo zaškrtnutý, jdou hlášky všem,
                kdo mají na kartě *Spravuje akce*. */}
            <div className="flex flex-col gap-1.5">
              <span className={popisek}>{t('akce.komuChodiHlasky')}</span>
              <div className="flex flex-wrap gap-1.5">
                {kandidati
                  .filter((k) => k.skupina === 'TYM')
                  .map((k) => {
                    const zaskrtnuty = panelPrijemci.includes(k.id);
                    return (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => void prepniPrijemce(k.id)}
                        className={`rounded-pill border px-3 py-1.5 text-xs font-heading font-semibold transition-colors ${
                          zaskrtnuty
                            ? 'border-brand-green bg-brand-green text-onAccent'
                            : 'border-line text-muted hover:text-brand-purple hover:border-brand-purple'
                        }`}
                      >
                        {zaskrtnuty ? '✓ ' : ''}
                        {k.jmeno}
                      </button>
                    );
                  })}
              </div>
              <p className="text-xs font-body text-muted m-0">
                {panelPrijemci.length === 0
                  ? t('akce.nikdoZaskrtnuty')
                  : panelPrijemci.length === 1
                    ? t('akce.hlaskyChodiJednomu')
                    : t('akce.hlaskyChodiVice', { pocet: panelPrijemci.length })}
              </p>
            </div>

            {hlasky.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className={popisek}>{t('akce.coUStoluDoslo')}</span>
                <ul className="list-none p-0 m-0 flex flex-col gap-1 max-h-[220px] overflow-y-auto">
                  {hlasky.map((h) => (
                    <li
                      key={h.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-line bg-field px-3 py-2"
                    >
                      <span className="text-sm font-body text-ink">
                        {popisTlacitka(h.polozka)}
                        {h.poznamka ? `: ${h.poznamka}` : ''}
                      </span>
                      <span className="text-xs font-body text-muted tabular-nums">
                        {formatDatumCas(jazyk, new Date(h.kdy))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          </>
          )}
        </>
      )}
        </div>

        {/* NÁHLED - mail a anketa pohromadě. Patří k psaní pozvánky, takže
            u ostatních záložek ustoupí a tabulky dostanou celou šířku. */}
        {vidimZalozku === 'pozvanka' && (
        <div className="flex flex-col gap-4 min-w-0 lg:sticky lg:top-24">
          <section className="rounded-card border border-line bg-surface p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-heading font-semibold text-base text-ink m-0">
                {t('akce.jakPrijdeMail')}
              </h2>
              <span className="flex items-center gap-3">
                {kreslim && (
                  <span className="text-xs font-body text-muted">{t('akce.prekresluju')}</span>
                )}
                {nahledHtml && (
                  <button
                    type="button"
                    onClick={() => setVelkyNahled(true)}
                    className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-heading font-semibold text-brand-purple hover:border-brand-purple transition-colors"
                  >
                    {t('akce.zvetsit')}
                  </button>
                )}
              </span>
            </div>
            {/* TŘI MAILY POD SEBOU (zadání 25. 11. 2026: „ukaž, jak to bude
                vypadat"). Přepínač, ne tři rámy vedle sebe - mail je vysoký
                a tři zmenšené by si nikdo nepřečetl. */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {DRUHY_NAHLEDU.map((d) => (
                <button
                  key={d.klic}
                  type="button"
                  onClick={() => setDruhNahledu(d.klic)}
                  title={t(d.klicPopis)}
                  className={`rounded-pill border px-3 py-1.5 text-xs font-heading font-semibold transition-colors ${
                    druhNahledu === d.klic
                      ? 'border-brand-green bg-brand-green text-onAccent'
                      : 'border-line text-ink hover:border-brand-purple'
                  }`}
                >
                  {t(d.klicNazev)}
                </button>
              ))}
            </div>
            <p className="text-xs font-body text-muted m-0">
              {t(DRUHY_NAHLEDU.find((d) => d.klic === druhNahledu)?.klicPopis ?? '')}
            </p>
            {nahledHtml ? (
              /* Rám je „papírový" jako u Rodného listu: člověk se má dívat na
                 dokument, ne na políčko prohlížeče. Výška podle obrazovky, ať
                 je vidět celý mail, ne jen jeho hlavička. */
              <iframe
                title={t('akce.nahledTitulek')}
                srcDoc={nahledHtml}
                sandbox=""
                className="w-full h-[70vh] min-h-[520px] rounded-lg border border-line bg-white shadow-md"
              />
            ) : (
              <p className="text-sm font-body text-muted m-0">{t('akce.napisNazevText')}</p>
            )}
            <p className="text-xs font-body text-muted m-0">{t('akce.skladaTatazFunkce')}</p>
          </section>

          <section className="rounded-card border border-line bg-surface p-4 flex flex-col gap-3">
            <h2 className="font-heading font-semibold text-base text-ink m-0">
              {t('akce.anketaVOdkazu')}
            </h2>
            <p className="text-xs font-body text-muted m-0">{t('akce.anketaVOdkazuPopis')}</p>
            <FormularPozvanky
              nahled
              token=""
              jmeno={pozvanky[0]?.jmeno ?? t('akce.jmenoPozvaneho')}
              doKdy={doKdyText}
              uzOdpovedel={false}
              otazky={otazky}
              puvodni={{ dorazi: null, odpovedi: {} }}
              jazyk={jazyk}
            />
          </section>
        </div>
        )}
      </div>

      {rozesilaniOtevrene && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setRozesilaniOtevrene(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-card border border-line bg-surface shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[11px] font-heading font-semibold uppercase tracking-wide text-muted">
                  {t('akce.kohoPozvatRozeslani')}
                </p>
                <p className="m-0 truncate text-sm font-heading text-ink">
                  {detail.nazev || t('akce.akceZaloha')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRozesilaniOtevrene(false)}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
              >
                {t('akce.zavrit')}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
          {/* 2. KOHO POZVAT - sbalené, ať formulář nezabírá celou stránku. */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-heading font-semibold text-base text-ink m-0">
                {vybrani.length > 0
                  ? t('akce.kohoPozvatVybrano', { pocet: vybrani.length })
                  : t('akce.kohoPozvat')}
              </h2>
              <button
                type="button"
                onClick={() => setVyberOtevreny((v) => !v)}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-heading font-semibold text-brand-purple hover:border-brand-purple transition-colors"
              >
                {vyberOtevreny
                  ? t('akce.sbalit')
                  : t('akce.vybratZeSeznamu', { pocet: kVyberu.length })}
              </button>
            </div>

            {vyberOtevreny && (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    value={hledaniLidi}
                    onChange={(e) => setHledaniLidi(e.target.value)}
                    placeholder={t('akce.hledatLidi')}
                    className={`${pole} flex-1 min-w-[200px]`}
                  />
                  <span className="inline-flex rounded-lg border border-line overflow-hidden">
                    {[{ klic: 'VSE' as const, klicNazvu: 'akce.filtrVsichni' }, ...SKUPINY].map(
                      (f) => (
                      <button
                        key={f.klic}
                        type="button"
                        onClick={() => setSkupinaFiltr(f.klic)}
                        className={`px-3 py-1.5 text-xs font-heading font-semibold transition-colors ${
                          skupinaFiltr === f.klic
                            ? 'bg-brand-purple text-white'
                            : 'bg-surface text-muted hover:text-ink'
                        }`}
                      >
                        {t(f.klicNazvu)}
                      </button>
                      ),
                    )}
                  </span>
                </div>

                {/* Výpis má vlastní rolování - stovka jmen už formulář
                    neroztáhne přes celou obrazovku. */}
                <div className="max-h-[260px] overflow-y-auto flex flex-col gap-3 pr-1">
                  {SKUPINY.map((sk) => {
                    const lide = kVyberu
                      .filter((k) => skupinaFiltr === 'VSE' || k.skupina === skupinaFiltr)
                      .filter((k) => k.skupina === sk.klic)
                      .filter((k) => {
                        const dotaz = hledaniLidi.trim().toLowerCase();
                        if (!dotaz) return true;
                        return [k.jmeno, k.email, k.firma ?? '']
                          .join(' ')
                          .toLowerCase()
                          .includes(dotaz);
                      });
                    if (lide.length === 0) return null;
                    const vsichniVybrani = lide.every((k) => vybrani.includes(k.id));
                    return (
                      <div key={sk.klic} className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-3">
                          <span className="text-[11px] font-heading uppercase tracking-wide text-muted">
                            {t(sk.klicNazvu)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setVybrani((v) =>
                                vsichniVybrani
                                  ? v.filter((id) => !lide.some((k) => k.id === id))
                                  : Array.from(new Set([...v, ...lide.map((k) => k.id)])),
                              )
                            }
                            className="text-xs font-heading font-semibold text-brand-purple"
                          >
                            {vsichniVybrani
                              ? t('akce.zrusitVyber')
                              : t('akce.vybratVsechny', { pocet: lide.length })}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {lide.map((k) => (
                            <button
                              key={k.id}
                              type="button"
                              onClick={() =>
                                setVybrani((v) =>
                                  v.includes(k.id) ? v.filter((x) => x !== k.id) : [...v, k.id],
                                )
                              }
                              title={[k.email, k.firma].filter(Boolean).join(' · ')}
                              className={`rounded-pill border px-3 py-1.5 text-xs font-heading font-semibold transition-colors ${
                                vybrani.includes(k.id)
                                  ? 'border-brand-green bg-brand-green text-onAccent'
                                  : 'border-line bg-surface text-muted hover:border-brand-purple hover:text-brand-purple'
                              }`}
                            >
                              {k.jmeno}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="flex items-end gap-2 flex-wrap border-t border-line pt-3">
              <label className="flex flex-col gap-1.5 w-[200px]">
                <span className={popisek}>{t('akce.poleHostJmeno')}</span>
                <input
                  value={rucniJmeno}
                  onChange={(e) => setRucniJmeno(e.target.value)}
                  className={pole}
                />
              </label>
              <label className="flex flex-col gap-1.5 w-[240px]">
                <span className={popisek}>{t('akce.poleEmail')}</span>
                <input
                  value={rucniMail}
                  onChange={(e) => setRucniMail(e.target.value)}
                  className={pole}
                />
              </label>
              <button
                type="button"
                onClick={() => void pridejRucne()}
                disabled={pracuje}
                className="rounded-lg border border-line px-4 py-2 text-sm font-heading font-semibold text-ink hover:border-brand-purple transition-colors disabled:opacity-60"
              >
                {t('akce.pridat')}
              </button>
              <button
                type="button"
                onClick={() => void pridejVybrane()}
                disabled={pracuje || vybrani.length === 0}
                className="rounded-lg bg-brand-purple text-white font-heading font-semibold text-sm px-4 py-2 border-0 cursor-pointer disabled:opacity-50 ml-auto"
              >
                {t('akce.pridatVybrane', { pocet: vybrani.length })}
              </button>
            </div>
          </div>

          {/* 3a. ROZESLÁNÍ - komu co odešlo a odkud se posílá znovu. */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h2 className="font-heading font-semibold text-base text-ink m-0">
                {t('akce.pozvani', { pocet: souhrn.pozvano })}
              </h2>
              <button
                type="button"
                onClick={() => void rozesli()}
                disabled={pracuje}
                className="rounded-lg bg-brand-green text-onAccent font-heading font-semibold text-sm px-4 py-2 border-0 cursor-pointer disabled:opacity-60"
              >
                {t('akce.rozeslat', { pocet: pozvanky.filter((p) => !p.odeslanoAt).length })}
              </button>
            </div>
            {pozvanky.length === 0 ? (
              <p className="text-sm font-body text-muted m-0">{t('akce.zatimNikdo')}</p>
            ) : (
              <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
                {pozvanky.map((p) => (
                  <li
                    key={p.id}
                    className="rounded-lg border border-line bg-field px-3 py-2 flex items-center gap-3 flex-wrap"
                  >
                    <span className="font-heading font-semibold text-sm text-ink">{p.jmeno}</span>
                    <span className="text-xs font-body text-muted">{p.email}</span>
                    <span
                      className={`rounded-pill px-2 py-0.5 text-[11px] font-heading font-semibold ${
                        p.dorazi === true
                          ? 'bg-brand-green/15 text-brand-greenDeep'
                          : p.dorazi === false
                            ? 'bg-dangerTint text-danger'
                            : 'bg-surface text-muted border border-line'
                      }`}
                    >
                      {stav(p)}
                    </span>
                    {p.odpovedelAt && popisOdpovedi(otazky, p.odpovedi, zalozniSlova) && (
                      <span className="text-xs font-body text-muted basis-full">
                        {popisOdpovedi(otazky, p.odpovedi, zalozniSlova)}
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-3">
                      {/* POSLAT JEDNOMU (25. 11. 2026). U nepozvaného je to
                          hlavní tlačítko - hromadné Rozeslat zůstává nahoře
                          pro ty, komu ještě nic nešlo. */}
                      <button
                        type="button"
                        onClick={() => void rozesli([p.id], `${p.jmeno} (${p.email})`)}
                        disabled={pracuje}
                        className={
                          p.odeslanoAt
                            ? 'text-xs font-heading font-semibold text-muted hover:text-brand-purple'
                            : 'rounded-lg bg-brand-green px-2.5 py-1 text-xs font-heading font-semibold text-onAccent hover:bg-brand-greenDeep transition-colors disabled:opacity-60'
                        }
                      >
                        {p.odeslanoAt ? t('akce.poslatZnovu') : t('akce.poslat')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void odeber(p.id)}
                        disabled={pracuje}
                        className="text-xs font-heading font-semibold text-danger"
                      >
                        {t('akce.odebrat')}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

            </div>
          </div>
        </div>
      )}

      {anketaOtevrena && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setAnketaOtevrena(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-card border border-line bg-surface shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[11px] font-heading font-semibold uppercase tracking-wide text-muted">
                  {t('akce.otazkyVAnkete')}
                </p>
                <p className="m-0 truncate text-sm font-heading text-ink">
                  {detail.nazev || t('akce.akceZaloha')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAnketaOtevrena(false)}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-heading font-semibold text-ink hover:border-brand-purple transition-colors"
              >
                {t('akce.zavrit')}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
      {/* 1b. ANKETA (zadání 25. 11. 2026: „chci ty anketní otázky modifikovat
          a přidávat nové"). „Dorazíte?" tu schválně není - tu drží portál sám,
          stojí na ní celý přehled. Uloží se tlačítkem u pozvánky výš. */}
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading font-semibold text-base text-ink m-0">
            {t('akce.nadpisAnketa')}
          </h2>
          <p className="text-sm font-body text-muted m-0 mt-1">
            {t('akce.anketaOknoPopis', {
              tlacitko: vUvozovkach(detail.id ? t('akce.ulozit') : t('akce.zalozitAkci')),
            })}
          </p>
        </div>


        <ul className="list-none p-0 m-0 flex flex-col gap-2">
          {otazky.map((o, i) => {
            const jeZaklad = o.id === KLIC_DORAZI;
            return (
            <li key={o.id} className="rounded-lg border border-line bg-field p-3 flex flex-col gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  value={o.text}
                  onChange={(e) => upravOtazku(o.id, { text: e.target.value })}
                  placeholder={t('akce.vzorNaCoSePtame')}
                  className={`${pole} flex-1 min-w-[200px]`}
                />
                {jeZaklad ? (
                  <span
                    title={t('akce.zakladniOtazkaBublina')}
                    className="rounded-pill border border-brand-green/50 bg-brand-green/10 text-brand-greenDeep px-3 py-1.5 text-xs font-heading font-semibold"
                  >
                    {t('akce.zakladniOtazka')}
                  </span>
                ) : (
                  <select
                    value={o.typ}
                    onChange={(e) => {
                      const typ = e.target.value as Otazka['typ'];
                      upravOtazku(o.id, {
                        typ,
                        ...(typ === 'VYBER'
                          ? { moznosti: o.moznosti ?? [], vicMoznosti: o.vicMoznosti !== false }
                          : {}),
                      });
                    }}
                    className={`${pole} w-[180px]`}
                  >
                    {TYPY_OTAZEK.map((druh) => (
                      <option key={druh.typ} value={druh.typ}>
                        {t(druh.klicNazev)}
                      </option>
                    ))}
                  </select>
                )}
                {!jeZaklad && (
                  <>
                    <button
                      type="button"
                      onClick={() => posunOtazku(o.id, -1)}
                      disabled={i <= 1}
                      aria-label={t('akce.posunoutNahoru')}
                      className="rounded-lg border border-line px-2 py-1.5 text-sm text-muted hover:text-brand-purple hover:border-brand-purple disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => posunOtazku(o.id, 1)}
                      disabled={i === otazky.length - 1}
                      aria-label={t('akce.posunoutDolu')}
                      className="rounded-lg border border-line px-2 py-1.5 text-sm text-muted hover:text-brand-purple hover:border-brand-purple disabled:opacity-40"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => setOtazky((x) => x.filter((y) => y.id !== o.id))}
                      aria-label={t('akce.smazatOtazku')}
                      title={t('akce.smazatOtazku')}
                      className="rounded-lg border border-line px-2 py-1.5 text-sm text-danger hover:border-danger"
                    >
                      ×
                    </button>
                  </>
                )}
              </div>

              {/* Popisky tlačítek u ano/ne - „Dorazím / Nedorazím", „Přespím
                  / Odjedu"… Prázdné znamená prosté Ano a Ne. */}
              {o.typ === 'ANO_NE' && (
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    value={o.ano ?? ''}
                    onChange={(e) => upravOtazku(o.id, { ano: e.target.value })}
                    placeholder={t('akce.vzorPopisekAno')}
                    className={`${pole} w-[180px]`}
                  />
                  <input
                    value={o.ne ?? ''}
                    onChange={(e) => upravOtazku(o.id, { ne: e.target.value })}
                    placeholder={t('akce.vzorPopisekNe')}
                    className={`${pole} w-[180px]`}
                  />
                </div>
              )}

              <input
                value={o.napoveda ?? ''}
                onChange={(e) => upravOtazku(o.id, { napoveda: e.target.value })}
                placeholder={t('akce.vzorNapoveda')}
                className={pole}
              />

              {o.typ === 'VYBER' && (
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-heading uppercase tracking-wide text-muted">
                    {t('akce.moznostiNaVyber')}
                  </span>
                  {(o.moznosti ?? []).length === 0 && (
                    <span className="text-xs font-body text-muted">
                      {t('akce.zadnaMoznost')}
                    </span>
                  )}
                  <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
                    {(o.moznosti ?? []).map((m, poradi) => (
                      <li key={poradi} className="flex items-center gap-2">
                        <input
                          value={m}
                          onChange={(e) => upravMoznost(o.id, poradi, e.target.value)}
                          placeholder={t('akce.vzorMoznost', { cislo: poradi + 1 })}
                          className={`${pole} flex-1`}
                        />
                        <button
                          type="button"
                          onClick={() => smazMoznost(o.id, poradi)}
                          aria-label={t('akce.smazatMoznost')}
                          title={t('akce.smazatMoznost')}
                          className="rounded-lg border border-line px-2 py-1.5 text-sm text-danger hover:border-danger"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => pridejMoznost(o.id)}
                      className="rounded-pill border border-line px-3 py-1.5 text-xs font-heading font-semibold text-muted hover:text-brand-purple hover:border-brand-purple transition-colors"
                    >
                      {t('akce.pridatMoznost')}
                    </button>
                    <label className="flex items-center gap-2 text-xs font-body text-muted">
                      <input
                        type="checkbox"
                        checked={o.vicMoznosti !== false}
                        onChange={(e) => upravOtazku(o.id, { vicMoznosti: e.target.checked })}
                        className="w-4 h-4 accent-brand-green"
                      />
                      {t('akce.smiVicMoznosti')}
                    </label>
                  </div>
                </div>
              )}
            </li>
            );
          })}
        </ul>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-body text-muted">{t('akce.pridatOtazku')}</span>
          {TYPY_OTAZEK.map((druh) => (
            <button
              key={druh.typ}
              type="button"
              onClick={() => pridejOtazku(druh.typ)}
              title={t(druh.klicPopis)}
              className="rounded-pill border border-line px-3 py-1.5 text-xs font-heading font-semibold text-muted hover:text-brand-purple hover:border-brand-purple transition-colors"
            >
              + {t(druh.klicNazev)}
            </button>
          ))}
        </div>
      </div>

            </div>
          </div>
        </div>
      )}

      {/* NÁHLED PŘES CELOU OBRAZOVKU (25. 11. 2026: „ten náhled je malý.
          Musí to být jako u notifikací a RL"). Stejné okno jako u náhledu
          odeslaných zpráv - klepnutí vedle ho zavře. */}
      {velkyNahled && nahledHtml && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setVelkyNahled(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-card border border-line bg-surface shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[11px] font-heading font-semibold uppercase tracking-wide text-muted">
                  {t('akce.nahledTitulek')}
                </p>
                <p className="m-0 truncate text-sm font-heading text-ink">
                  {detail.nazev || t('akce.nazevAkceZaloha')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVelkyNahled(false)}
                className="shrink-0 rounded-lg border border-line px-2.5 py-1.5 text-xs font-heading font-semibold text-ink hover:bg-field transition-colors"
              >
                {t('akce.zavrit')}
              </button>
            </div>
            <iframe
              title={t('akce.nahledCelaObrazovka')}
              srcDoc={nahledHtml}
              sandbox=""
              className="flex-1 w-full border-0 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
