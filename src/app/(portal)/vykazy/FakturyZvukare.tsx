'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { useJazyk, usePreklad } from '../components/JazykProvider';
import { RaditelnaTabulka, type SloupecTabulky } from '../components/RaditelnaTabulka';
import { formatDatum } from '@/lib/jazyk';

/**
 * MOJE FAKTURY VE VÝKAZECH (zadání 20. 11. 2026: „potřebuju, aby mohli
 * fakturu vkládat zvukaři tam, kde mají výkazy… a třeba tam i viděli stav,
 * v jakém to je").
 *
 * PŘEHLED JAKO V NÁKLADECH (zadání 16. 12. 2026: „musí tam být zelené
 * tlačítko nahrát doklad a pak musí být ty faktury v přehledu jako u nás
 * v nákladech, datum nahrání, stav a pod, plánovaný termín úhrady
 * a tlačítko požádat o okamžitou úhradu").
 *
 * Je to proto TÁŽ řaditelná tabulka, jakou má sekce Doklady - ne vlastní
 * seznam, který by se choval jinak. Sloupce jsou ale jen ty, které zvukaře
 * zajímají: co poslal, kdy, za kolik, kde to stojí a kdy mu to přijde.
 */
export type MojeFaktura = {
  id: string;
  nazev: string | null;
  nahranoAt: string;
  castkaMinor: number;
  mena: string;
  stav: 'ceka' | 'zpracovana' | 'castecne' | 'uhrazena';
  uhrazenoAt: string | null;
  splatnost: string | null;
  /**
   * PLÁNOVANÝ TERMÍN ÚHRADY (zadání 16. 12. 2026). Výchozí je splatnost
   * z faktury, Žůžo-labůžo ji může přebít ručním datem.
   *
   * NA OBRAZOVCE SE TO NEROZLIŠUJE (16. 12. 2026: „a dej tam jen jednoduše
   * Termín úhrady… nebo spíš plánovaný termín úhrady"). Tomu, kdo na to
   * kouká, je jedno, odkud datum je - zajímá ho den, kdy mu peníze přijdou.
   * `terminRucni` tu zůstává jen jako údaj, kdyby se to mělo zase odlišit.
   */
  terminPlatby: string | null;
  terminRucni: boolean;
  /**
   * ČÁSTEČNÁ ÚHRADA (zadání 23. 11. 2026: „dej zvukařům i stav faktury
   * jejich jako uhrazeno částečně - kolik a kdy, ať mají přehled").
   */
  uhrazenoMinor: number;
  uhrady: { castkaMinor: number; datum: string }[];
  /** Kolik na faktuře ještě zbývá zaplatit - o víc se žádat nedá. */
  zbyvaMinor: number;
  /**
   * ŽÁDOST O OKAMŽITOU ÚHRADU (zadání 16. 12. 2026). Poslední žádost
   * u téhle faktury, nebo nic.
   */
  zadost: {
    stav: 'CEKA' | 'SCHVALENO' | 'ZAMITNUTO';
    castkaMinor: number;
    odpoved: string | null;
    slibenoNa: string | null;
  } | null;
};

const BAREVNOST: Record<MojeFaktura['stav'], string> = {
  ceka: 'bg-warnTint text-status-progress',
  zpracovana: 'bg-tint text-brand-purpleDark',
  castecne: 'bg-warnTint text-status-progress',
  uhrazena: 'bg-okTint text-status-done',
};

/** Pořadí stavů při řazení: co ještě neskončilo, patří nahoru. */
const PORADI_STAVU: Record<MojeFaktura['stav'], number> = {
  ceka: 0,
  zpracovana: 1,
  castecne: 2,
  uhrazena: 3,
};

export function FakturyZvukare({
  faktury,
  zbyvaZadosti,
  zadostiZaRok,
  rokZadosti,
  spusteniOd,
}: {
  faktury: MojeFaktura[];
  /**
   * Kolik žádostí o okamžitou úhradu letos zbývá (16. 12. 2026). Počítá se
   * na serveru, tady se jen ukazuje a schovává tlačítko - routa si to
   * stejně ověří znovu.
   */
  zbyvaZadosti: number;
  zadostiZaRok: number;
  /** Kalendářní rok, za který se pokusy počítají. */
  rokZadosti: number;
  /**
   * ŽÁDOSTI SE SPOUŠTĚJÍ AŽ 1. 1. 2027 (zadání 17. 12. 2026). Datum sem
   * chodí ze serveru, dokud ta chvíle nenastala; `null` znamená, že už to
   * běží. Do té doby je tlačítko vidět, ale šedé - ať lidé dopředu vědí,
   * že to přijde.
   */
  spusteniOd: string | null;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const router = useRouter();
  const vstup = useRef<HTMLInputElement | null>(null);
  const [posilam, setPosilam] = useState(false);
  /** Je otevřené okno na nahrání? (16. 12. 2026: „stisknu tlačítko a vyjede vyskakovací okno".) */
  const [okno, setOkno] = useState(false);
  /** Táhne zrovna někdo soubor nad plochou? Jen kvůli zvýraznění. */
  const [pretahuje, setPretahuje] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);

  /** U které faktury je zrovna rozepsaná žádost. */
  const [zadam, setZadam] = useState<string | null>(null);
  /** A jestli se v okně zrovna píše vlastní částka. */
  const [vlastni, setVlastni] = useState(false);
  const [castkaZadosti, setCastkaZadosti] = useState('');
  const [odesilam, setOdesilam] = useState(false);
  const [chybaZadosti, setChybaZadosti] = useState<string | null>(null);

  /**
   * Nahraje JEDEN soubor - ať přišel z přetažení, nebo z výběru. Jedna
   * cesta pro obojí, aby se chování nerozešlo.
   */
  async function nahraj(soubor: File) {
    if (posilam) return;
    setPosilam(true);
    setChyba(null);
    const telo = new FormData();
    telo.append('soubor', soubor);
    const res = await fetch('/api/vykazy/faktura', { method: 'POST', body: telo }).catch(() => null);
    setPosilam(false);
    if (vstup.current) vstup.current.value = '';
    if (!res?.ok) {
      setChyba(t('vykazFaktura.chyba'));
      return;
    }
    setOkno(false);
    setPretahuje(false);
    router.refresh();
  }

  function otevriZadost(f: MojeFaktura) {
    setZadam(f.id);
    setVlastni(false);
    setCastkaZadosti((f.zbyvaMinor / 100).toFixed(2));
    setChybaZadosti(null);
  }

  function zavriZadost() {
    setZadam(null);
    setVlastni(false);
    setChybaZadosti(null);
  }

  /** `pevna` je částka z tlačítka (celá, polovina); bez ní se bere políčko. */
  async function posliZadost(f: MojeFaktura, pevna?: number) {
    if (odesilam) return;
    const castkaMinor = pevna ?? Math.round(Number(castkaZadosti.replace(',', '.')) * 100);
    if (!Number.isFinite(castkaMinor) || castkaMinor <= 0 || castkaMinor > f.zbyvaMinor) {
      setChybaZadosti(t('proplaceni.chybaCastka'));
      return;
    }
    setOdesilam(true);
    setChybaZadosti(null);
    const res = await fetch('/api/vykazy/proplaceni', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expenseId: f.id, castkaMinor }),
    }).catch(() => null);
    setOdesilam(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { klic?: string; error?: string } | null;
      setChybaZadosti(data?.klic ? t(data.klic) : (data?.error ?? t('proplaceni.chybaUlozeni')));
      return;
    }
    zavriZadost();
    router.refresh();
  }

  /** Faktura, ke které je zrovna otevřené okno s volbou částky. */
  const zadostFaktura = zadam ? (faktury.find((f) => f.id === zadam) ?? null) : null;

  const penize = (minor: number, mena: string) =>
    `${(minor / 100).toLocaleString(jazyk === 'en' ? 'en-GB' : 'cs-CZ', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${mena}`;

  const sloupce: SloupecTabulky<MojeFaktura>[] = [
    {
      key: 'nazev',
      label: t('vykazFaktura.sloupecFaktura'),
      hodnota: (f) => f.nazev ?? '',
      trida: 'font-semibold',
      bunka: (f) => f.nazev || t('vykazFaktura.bezNazvu'),
    },
    {
      key: 'nahrano',
      label: t('vykazFaktura.sloupecNahrano'),
      hodnota: (f) => new Date(f.nahranoAt).getTime(),
      trida: 'text-muted tabular-nums whitespace-nowrap',
      bunka: (f) => formatDatum(jazyk, new Date(f.nahranoAt)),
    },
    {
      key: 'castka',
      label: t('vykazFaktura.sloupecCastka'),
      hodnota: (f) => f.castkaMinor,
      vpravo: true,
      trida: 'text-ink tabular-nums whitespace-nowrap',
      bunka: (f) => (
        <>
          {f.castkaMinor > 0 ? penize(f.castkaMinor, f.mena) : '—'}
          {/* U faktury placené na vícekrát je zbytek to podstatné číslo. */}
          {f.stav === 'castecne' && (
            <span className="block text-[11px] font-heading font-semibold text-status-progress">
              {t('vykazFaktura.zbyvaCastka', { castka: penize(f.zbyvaMinor, f.mena) })}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'stav',
      label: t('vykazFaktura.sloupecStav'),
      hodnota: (f) => PORADI_STAVU[f.stav],
      trida: 'whitespace-nowrap',
      bunka: (f) => (
        <>
          <span
            className={`inline-flex items-center text-xs font-heading font-semibold px-2.5 py-1 rounded-pill ${BAREVNOST[f.stav]}`}
          >
            {t(`vykazFaktura.stav.${f.stav}`)}
          </span>
          {/* Kdy peníze dorazily - u zaplacené i u splátek. */}
          {f.stav === 'uhrazena' && f.uhrazenoAt && (
            <span className="block text-[11px] font-body text-muted mt-1">
              {formatDatum(jazyk, new Date(f.uhrazenoAt))}
            </span>
          )}
          {f.stav === 'castecne' && f.uhrazenoMinor > 0 && (
            <span className="block text-[11px] font-body text-muted mt-1 tabular-nums">
              {t('vykazFaktura.uhrazenoZ', {
                uhrazeno: penize(f.uhrazenoMinor, f.mena),
                celkem: penize(f.castkaMinor, f.mena),
              })}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'termin',
      label: t('vykazFaktura.sloupecTermin'),
      hodnota: (f) => (f.terminPlatby ? new Date(f.terminPlatby).getTime() : null),
      trida: 'tabular-nums whitespace-nowrap',
      // U zaplacené faktury už plán nikoho nezajímá - peníze dorazily.
      bunka: (f) =>
        f.stav !== 'uhrazena' && f.terminPlatby ? (
          <span className="text-ink">{formatDatum(jazyk, new Date(f.terminPlatby))}</span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'uhrada',
      /**
       * SLOUPEC BEZ NÁZVU (zadání 16. 12. 2026: „měl by zmizet i ten název
       * pole, prostě se tam objeví jen to tlačítko"). Je v něm akce, ne
       * údaj - nadpis by jen přidal slovo, které nikdo nečte.
       */
      label: '',
      trida: 'whitespace-nowrap',
      bunka: (f) => {
        if (f.stav === 'uhrazena') return null;

        /**
         * SCHVÁLENO JE JEN ZELENÝ ODZNAK (16. 12. 2026: „u té informace, že
         * je dřívější úhrada schválena, dej jen zeleným Schváleno"). Kolik
         * a na kdy stojí ve sloupci vedle, psát to podruhé je šum.
         */
        if (f.zadost?.stav === 'SCHVALENO') {
          return (
            <span className="inline-flex items-center text-xs font-heading font-semibold px-2.5 py-1 rounded-pill bg-okTint text-status-done">
              {t('proplaceni.stavSchvaleno')}
            </span>
          );
        }

        if (f.zadost?.stav === 'CEKA') {
          return (
            <span className="text-xs font-body text-muted">
              {t('proplaceni.stavCeka', { castka: penize(f.zadost.castkaMinor, f.mena) })}
            </span>
          );
        }

        if (f.zadost?.stav === 'ZAMITNUTO') {
          return (
            <span className="text-xs font-body text-muted">
              {t('proplaceni.stavZamitnuto')}
              {f.zadost.odpoved ? ` — ${f.zadost.odpoved}` : ''}
            </span>
          );
        }

        /**
         * AŽ U ZAŘAZENÉ FAKTURY (zadání 16. 12. 2026: „faktura musí být
         * nejdříve zařazena"). Dokud ji účetní neprojde, nemá doklad
         * vyplněnou částku - zbývalo by 0 Kč a žádat se nedalo o nic.
         */
        if (f.stav === 'ceka') return null;

        // Kdo má tři žádosti za rok vyčerpané, tlačítko prostě nemá.
        if (zbyvaZadosti <= 0) return null;

        // Do 1. 1. 2027 je tlačítko šedé a nejde zmáčknout (17. 12. 2026).
        if (spusteniOd) {
          return (
            <span
              className="inline-block font-heading font-semibold text-xs rounded-lg px-3 py-1.5 bg-field border border-line text-muted whitespace-nowrap cursor-not-allowed"
              title={t('proplaceni.odKdy', {
                datum: formatDatum(jazyk, new Date(spusteniOd)),
              })}
            >
              {t('proplaceni.pozadat')}
            </span>
          );
        }

        return (
          <button
            type="button"
            onClick={() => otevriZadost(f)}
            className={`font-heading font-semibold text-xs rounded-lg px-3 py-1.5 bg-surface border text-ink cursor-pointer whitespace-nowrap ${
              zadam === f.id ? 'border-brand-purple' : 'border-line hover:border-brand-purple'
            }`}
          >
            {t('proplaceni.pozadat')}
          </button>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-3 lg:pr-24 xl:pr-28">
      {/* Tlačítko stranou nad tabulkou - tam, kde ho má i zbytek portálu.
          Na zelené je tmavé písmo (text-onAccent), bílé na zelenou nikdy.
          Vpravo se ubírá místo, protože u pravé hrany okna visí bubliny
          MS chatu a jinak by ležely na posledním sloupci tabulky
          (16. 12. 2026: „když se to překrývá bublinami"). */}
      <div className="flex items-center justify-end gap-3 flex-wrap">
        {chyba && !okno && <span className="text-xs font-body text-danger">{chyba}</span>}
        <button
          type="button"
          onClick={() => {
            setChyba(null);
            setOkno(true);
          }}
          className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-brand-green text-onAccent border-0 cursor-pointer"
        >
          {t('vykazFaktura.nahratDoklad')}
        </button>
      </div>

      <RaditelnaTabulka
        radky={faktury}
        sloupce={sloupce}
        klicRadku={(f) => f.id}
        vychoziSloupec="nahrano"
        vychoziSmer="desc"
        prazdno={t('vykazFaktura.zadne')}
        minSirka={820}
        jazyk={jazyk}
      />

      {/* OKNO S VOLBOU ČÁSTKY (zadání 16. 12. 2026: „po tom stisknutí by se
          neměla nijak změnit velikost řádku"). Volby proto nejsou v buňce -
          řádek by při otevření povyrostl a tabulka by poskočila. Je to
          totéž okno jako u nahrávání dokladu, jen s třemi možnostmi. */}
      {zadostFaktura && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-6 bg-black/25 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t('proplaceni.pozadat')}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !odesilam) zavriZadost();
          }}
        >
          <div className="w-full max-w-[420px] rounded-card border border-line bg-surface shadow-lg p-5 flex flex-col gap-3">
            <span className="font-heading font-semibold text-sm text-ink">
              {t('proplaceni.pozadat')}
            </span>
            {/* KOLIK POKUSŮ ZBÝVÁ (zadání 17. 12. 2026: „když kliknu na to
                požádat o proplacení, aby se tam ukázalo, kolik mám ještě
                možností"). Je to tady, a ne na stránce: rozhoduje se to
                právě teď, při téhle žádosti. */}
            <span className="text-xs font-body text-muted">
              {t('proplaceni.zbyva', { rok: rokZadosti, zbyva: zbyvaZadosti, zarok: zadostiZaRok })}
            </span>

            {vlastni ? (
              <span className="flex items-center gap-2 flex-wrap">
                <input
                  value={castkaZadosti}
                  onChange={(e) => setCastkaZadosti(e.target.value)}
                  inputMode="decimal"
                  autoFocus
                  className="w-32 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => void posliZadost(zadostFaktura)}
                  disabled={odesilam}
                  className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-brand-green text-onAccent border-0 cursor-pointer disabled:opacity-50"
                >
                  {odesilam ? t('proplaceni.odesilam') : t('proplaceni.odeslat')}
                </button>
              </span>
            ) : (
              <span className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => void posliZadost(zadostFaktura, zadostFaktura.zbyvaMinor)}
                  disabled={odesilam}
                  className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-brand-green text-onAccent border-0 cursor-pointer disabled:opacity-50"
                >
                  {t('proplaceni.volbaCela', {
                    castka: penize(zadostFaktura.zbyvaMinor, zadostFaktura.mena),
                  })}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void posliZadost(
                      zadostFaktura,
                      Math.round(zadostFaktura.zbyvaMinor / 200) * 100,
                    )
                  }
                  disabled={odesilam}
                  className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-surface border border-line text-ink hover:border-brand-purple cursor-pointer disabled:opacity-50"
                >
                  {t('proplaceni.volbaPolovina', {
                    castka: penize(Math.round(zadostFaktura.zbyvaMinor / 200) * 100, zadostFaktura.mena),
                  })}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVlastni(true);
                    setCastkaZadosti((zadostFaktura.zbyvaMinor / 100).toFixed(2));
                  }}
                  disabled={odesilam}
                  className="font-heading font-semibold text-sm rounded-lg px-4 py-2 bg-surface border border-line text-ink hover:border-brand-purple cursor-pointer disabled:opacity-50"
                >
                  {t('proplaceni.volbaVlastni')}
                </button>
              </span>
            )}

            {chybaZadosti && <span className="text-xs font-body text-danger">{chybaZadosti}</span>}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={zavriZadost}
                disabled={odesilam}
                className="font-heading font-semibold text-sm text-muted hover:text-ink bg-transparent border-0 cursor-pointer disabled:opacity-50"
              >
                {t('proplaceni.zrusit')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OKNO NA NAHRÁNÍ (zadání 16. 12. 2026: „prostě stisknu tlačítko
          a vyjede vyskakovací okno"). Plocha na přetažení je uvnitř něj,
          takže na stránce nic nepřekáží a přetahování nikam nezmizelo.
          Soubor se nahraje hned, jak se pustí nebo vybere, a okno se
          zavře samo. */}
      {okno && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-6 bg-black/25 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t('vykazFaktura.nahratDoklad')}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !posilam) setOkno(false);
          }}
        >
          <div className="w-full max-w-[720px] rounded-card border border-line bg-surface shadow-lg p-6 flex flex-col gap-4">
            {/* VĚTŠÍ OKNO, TLAČÍTKO AŽ POD PLOCHOU (zadání 16. 12. 2026:
                „musí se otevřít větší vyskakovací pole a tam místo na
                přetažení a pod tím tlačítko přidat soubor"). Tlačítko uvnitř
                čárkované plochy bylo matoucí - vypadalo to, že plocha je jen
                jeho rámeček. Teď je plocha jen na přetažení a výběr souboru
                je samostatný krok pod ní. */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!pretahuje) setPretahuje(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                setPretahuje(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setPretahuje(false);
                const soubor = e.dataTransfer.files?.[0];
                if (soubor) void nahraj(soubor);
              }}
              className={`rounded-card border-2 border-dashed px-6 py-20 flex items-center justify-center text-center transition-colors ${
                pretahuje ? 'border-brand-purple bg-tint' : 'border-line bg-field'
              }`}
            >
              <input
                ref={vstup}
                type="file"
                accept="application/pdf,image/*"
                onChange={(e) => {
                  const soubor = e.target.files?.[0];
                  if (soubor) void nahraj(soubor);
                }}
                className="hidden"
              />
              <span className="font-heading font-semibold text-base text-ink">
                {posilam
                  ? t('vykazFaktura.nahravam')
                  : pretahuje
                    ? t('vykazFaktura.pustTady')
                    : t('vykazFaktura.pretahni')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => vstup.current?.click()}
              disabled={posilam}
              className="self-center font-heading font-semibold text-sm rounded-lg px-5 py-2.5 bg-brand-green text-onAccent border-0 cursor-pointer disabled:opacity-50"
            >
              {t('vykazFaktura.pridatSoubor')}
            </button>

            {chyba && <span className="text-xs font-body text-danger">{chyba}</span>}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOkno(false)}
                disabled={posilam}
                className="font-heading font-semibold text-sm text-muted hover:text-ink bg-transparent border-0 cursor-pointer disabled:opacity-50"
              >
                {t('proplaceni.zrusit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
