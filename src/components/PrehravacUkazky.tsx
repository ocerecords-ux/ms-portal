'use client';

import { useEffect, useRef, useState } from 'react';
import { delkaSlovy, jeVideo, odkazNaUkazku, type UkazkaData } from '@/lib/prezentaceNabidky';
import { prelozit, type Jazyk } from '@/lib/jazyk';

/**
 * PŘEHRÁVAČ UKÁZKY (zadání 11. 10. 2026: „tady bych dal MP3 ukázky do nějakého
 * přehrávače"). Od 22. 10. 2026 bydlí ve `components`, protože ho vedle
 * nabídkové prezentace chce i výběr herce („přehrávač by měl pak u toho hlasu
 * vypadat jako v prezentaci"). Stránka v `prezentace/[token]` ho odsud jen
 * přeposílá dál, ať se nikde nerozejdou dvě podoby téhož.
 *
 * VLASTNÍ, NE SYSTÉMOVÝ. Černý pruh `<audio controls>` vypadá v obrandované
 * nabídce jako cizí těleso; tohle je v barvách portálu a na mobilu se do něj
 * dá trefit palcem.
 *
 * ZVUKOVÁ KŘIVKA SE KRESLÍ, KDYŽ TO JDE. Wavesurfer se natahuje až
 * v prohlížeči a soubor si stáhne `fetch`em - proto bajty jdou přes portál,
 * ne z podepsané adresy úložiště, kam by skript kvůli chybějícím hlavičkám
 * CORS nedosáhl. Když se kreslení nepovede, zůstane obyčejný pruh postupu
 * a hraje se dál; rozbitá křivka nesmí sebrat poslech.
 *
 * HRAJE VŽDY JEN JEDNA UKÁZKA. Dvě dema přes sebe nejde posoudit, takže
 * spuštění jedné zastaví ostatní - zařizuje to `onHraje` v rodiči.
 */
/**
 * Pošle spočítanou křivku portálu, ať ji příští návštěvník dostane hotovou
 * (8. 12. 2026). Nikdy nevyhazuje: křivka je k dobru, ne podmínka, a kdo si
 * zrovna poslouchá ukázku, se o neodeslaný obrázek starat nemá.
 */
async function posliKrivku(ws: unknown, id: string): Promise<void> {
  try {
    // Pár set sloupců stačí na obrázek široký přes celou obrazovku a je to
    // zlomek toho, co by zabrala plná přesnost.
    const exportPeaks = (ws as { exportPeaks?: (o?: unknown) => number[][] }).exportPeaks;
    if (typeof exportPeaks !== 'function') return;
    const vzorky = exportPeaks.call(ws, { maxLength: 800 })?.[0];
    if (!Array.isArray(vzorky) || vzorky.length < 8) return;
    await fetch(`/api/ukazky/${encodeURIComponent(id)}/krivka`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ peaks: vzorky.slice(0, 4000) }),
    });
  } catch {
    /* Nevadí - spočítá se zase příště. */
  }
}

export function Prehravac({
  ukazka,
  jazyk,
  hraje,
  onHraje,
  kompaktni = false,
  krivkaHned = true,
}: {
  ukazka: UkazkaData;
  /** Veřejná stránka stojí mimo JazykProvider - jazyk chodí propem. */
  jazyk: Jazyk;
  hraje: boolean;
  onHraje: () => void;
  /**
   * JEDEN ŘÁDEK MÍSTO TŘÍ (5. 12. 2026: „když si představím, že je tam na
   * výběr sto herců, tak se to tam nevejde na jednu stránku. Musíme to
   * zredukovat. To play může být klidně před waveformou").
   *
   * Přehrát, křivka a čas vedle sebe. Křivka se navíc připraví až na dotek -
   * sto hlasů by jinak znamenalo sto stažených souborů hned při otevření.
   */
  kompaktni?: boolean;
  /**
   * Nakreslit křivku rovnou, nebo až na dotek.
   *
   * ROVNOU JE VÝCHOZÍ (oprava 5. 12. 2026: „navíc zmizela ta waveforma, není
   * na první dobrou jasné, že ty nahrávky jdou pustit. Vraťme to"). Křivka
   * není ozdoba - je to to, podle čeho klient pozná, že se dá poslouchat.
   *
   * Na `false` se přepne až u dlouhého seznamu, kde by desítky křivek naráz
   * znamenaly desítky stahovaných souborů; tam se kreslí po najetí.
   */
  krivkaHned?: boolean;
}) {
  const zvuk = useRef<HTMLAudioElement | null>(null);
  const kresba = useRef<HTMLDivElement | null>(null);
  const [bezi, setBezi] = useState(false);
  const [kde, setKde] = useState(0);
  const [delka, setDelka] = useState(ukazka.delka || 0);
  const [bezKrivky, setBezKrivky] = useState(false);
  const [maKrivku, setMaKrivku] = useState(false);
  /** V kompaktním režimu se křivka chystá až na dotek - viz prop `kompaktni`. */
  const [chystat, setChystat] = useState(!kompaktni || krivkaHned);

  /** Když se rozjede jiná ukázka, tahle se zastaví. */
  useEffect(() => {
    if (!hraje && bezi) zvuk.current?.pause();
  }, [bezi, hraje]);

  useEffect(() => {
    if (!chystat) return;
    let zahozeno = false;
    let instance: { destroy: () => void } | null = null;

    async function priprav() {
      if (!kresba.current || !zvuk.current) return;
      try {
        const WaveSurfer = (await import('wavesurfer.js')).default;
        if (zahozeno || !kresba.current || !zvuk.current) return;
        /**
         * HOTOVÁ KŘIVKA SE NEPOČÍTÁ ZNOVU (oprava 8. 12. 2026: „strašně
         * pomalu se načítají ty hlasy").
         *
         * Spočítat křivku znamená stáhnout a rozkódovat CELOU ukázku. Dokud
         * se výsledek nikam neukládal, dělal to každý prohlížeč při každém
         * otevření stránky - u tří hlasů tři stažená mp3 ještě než si klient
         * cokoliv pustil.
         *
         * Když křivku už někdo spočítal, přijde se stránkou a wavesurfer
         * dostane rovnou ji (`peaks` + `duration`). Nahrávka se pak stahuje,
         * teprve až ji někdo pustí.
         *
         * ADRESA JEN KDYŽ KŘIVKA CHYBÍ (6. 12. 2026: „ty waveformy už musí
         * být načtené, když se dostanu na stránku"). Bez `url` si wavesurfer
         * bere bajty z `<audio>`, a to v kompaktním řádku nic nestahuje,
         * dokud se nezmáčkne přehrát - křivka by vznikla až po kliknutí.
         */
        const hotovaKrivka =
          Array.isArray(ukazka.peaks) && ukazka.peaks.length > 0 && ukazka.delka > 0
            ? ukazka.peaks
            : null;

        const ws = WaveSurfer.create({
          container: kresba.current,
          media: zvuk.current,
          ...(hotovaKrivka
            ? { peaks: [hotovaKrivka], duration: ukazka.delka }
            : { url: odkazNaUkazku(ukazka.id) }),
          height: kompaktni ? 28 : 48,
          waveColor: 'rgba(123, 85, 255, 0.35)',
          progressColor: '#1FDF67',
          cursorColor: 'transparent',
          barWidth: 2,
          barGap: 2,
          barRadius: 2,
          normalize: true,
        });
        instance = ws;
        ws.on('ready', () => {
          setMaKrivku(true);
          // Spočítanou křivku si portál nechá, ať ji nikdo nepočítá znovu.
          if (!hotovaKrivka) void posliKrivku(ws, ukazka.id);
        });
        ws.on('error', () => setBezKrivky(true));
      } catch (err) {
        console.error('Křivku se nepodařilo vykreslit:', err);
        setBezKrivky(true);
      }
    }

    void priprav();

    return () => {
      zahozeno = true;
      try {
        instance?.destroy();
      } catch {
        /* Zahozená instance už nikoho nezajímá. */
      }
    };
  }, [chystat, kompaktni, ukazka.id]);

  function prepni() {
    // Klepnutí na přehrát je dotek jako každý jiný - křivka se začne chystat.
    setChystat(true);
    const a = zvuk.current;
    if (!a) return;
    if (a.paused) {
      onHraje();
      void a.play().catch(() => null);
    } else {
      a.pause();
    }
  }

  if (jeVideo(ukazka.typSouboru)) {
    return (
      <div className="flex flex-col gap-2">
        <div>
          <p className="font-heading font-semibold text-ink text-base m-0">{ukazka.nazev}</p>
          {ukazka.popis && <p className="font-body text-sm text-muted m-0 mt-0.5">{ukazka.popis}</p>}
        </div>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          src={odkazNaUkazku(ukazka.id)}
          controls
          preload="metadata"
          onPlay={onHraje}
          className="w-full rounded-card bg-black"
        />
      </div>
    );
  }

  const podil = delka > 0 ? Math.min(100, (kde / delka) * 100) : 0;

  const tlacitko = (
    <button
      type="button"
      onClick={prepni}
      aria-label={
        bezi ? prelozit(jazyk, 'prezentaceKlient.zastavit') : prelozit(jazyk, 'prezentaceKlient.prehrat')
      }
      className={`shrink-0 rounded-full bg-brand-green text-black border-0 cursor-pointer flex items-center justify-center transition-transform hover:scale-105 ${
        kompaktni ? 'w-8 h-8' : 'w-11 h-11'
      }`}
    >
      {bezi ? (
        <svg viewBox="0 0 24 24" fill="currentColor" className={kompaktni ? 'w-3.5 h-3.5' : 'w-5 h-5'}>
          <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={kompaktni ? 'w-3.5 h-3.5 ml-0.5' : 'w-5 h-5 ml-0.5'}
        >
          <path d="M7 5v14l11-7z" />
        </svg>
      )}
    </button>
  );

  /*
   * KOMPAKTNÍ ŘÁDEK: přehrát, křivka, čas - vedle sebe (zadání 5. 12. 2026).
   * Název ani popis se nevypisují; v castingu je nad řádkem jméno herce
   * a víc se tam nevejde, když má být hlasů na obrazovce hodně.
   */
  if (kompaktni) {
    return (
      <div
        className="flex items-center gap-2 min-w-0"
        /* Dotek stačí najetím - než člověk klepne na přehrát, křivka už je. */
        onMouseEnter={() => setChystat(true)}
        onTouchStart={() => setChystat(true)}
      >
        {tlacitko}
        <div className="relative flex-1 min-w-0">
          <div ref={kresba} className={bezKrivky ? 'hidden' : 'cursor-pointer'} />
          {(bezKrivky || !maKrivku) && (
            <div className="h-7 flex items-center">
              <div className="h-1 w-full rounded-pill bg-brand-purple/20 overflow-hidden">
                <div className="h-full bg-brand-green transition-[width]" style={{ width: `${podil}%` }} />
              </div>
            </div>
          )}
        </div>
        <span className="shrink-0 font-body text-xs text-muted tabular-nums">
          {delkaSlovy(kde > 0 ? kde : delka)}
        </span>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <audio
          ref={zvuk}
          src={odkazNaUkazku(ukazka.id)}
          /* Metadata až ve chvíli, kdy se chystá i křivka - u dlouhého
             seznamu (krivkaHned=false) ať se při otevření nestahuje nic. */
          preload={chystat ? 'metadata' : 'none'}
          onPlay={() => setBezi(true)}
          onPause={() => setBezi(false)}
          onEnded={() => setBezi(false)}
          onTimeUpdate={(e) => setKde(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDelka(d);
          }}
          className="hidden"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        {tlacitko}
        {/* Název se dá vynechat (5. 12. 2026: „nemusí tam už být nápis ukázka 1,
            když se přepínají ta čísla u ukázky"). Prázdný `nazev` znamená, že
            o ukázce říká dost už okolí - jméno herce nad přehrávačem a číslo
            na puntíku. Pak tu zůstane jen pružná mezera, ať čas drží vpravo. */}
        <div className="min-w-0 flex-1">
          {ukazka.nazev && (
            <p className="font-heading font-semibold text-ink text-base m-0">{ukazka.nazev}</p>
          )}
          {ukazka.popis && <p className="font-body text-sm text-muted m-0 mt-0.5">{ukazka.popis}</p>}
        </div>
        <span className="shrink-0 font-body text-xs text-muted tabular-nums mt-1">
          {delkaSlovy(kde > 0 ? kde : delka)}
        </span>
      </div>

      {/* Křivka; než se vykreslí (nebo když se nepovede), je tu pruh postupu. */}
      <div className="relative">
        <div ref={kresba} className={bezKrivky ? 'hidden' : 'cursor-pointer'} />
        {/* Než wavesurfer soubor stáhne a rozkóduje, drží místo tenký pruh -
            bez něj stránka při dokreslení poskočí a vypadá to rozbitě. */}
        {!bezKrivky && !maKrivku && (
          <div className="h-12 flex items-center">
            <div className="h-1.5 w-full rounded-pill bg-brand-purple/15 overflow-hidden">
              <div className="h-full bg-brand-green/60 transition-[width]" style={{ width: `${podil}%` }} />
            </div>
          </div>
        )}
        {bezKrivky && (
          <div className="h-1.5 rounded-pill bg-brand-purple/20 overflow-hidden">
            <div className="h-full bg-brand-green transition-[width]" style={{ width: `${podil}%` }} />
          </div>
        )}
      </div>

      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio
        ref={zvuk}
        src={odkazNaUkazku(ukazka.id)}
        preload="metadata"
        onPlay={() => setBezi(true)}
        onPause={() => setBezi(false)}
        onEnded={() => setBezi(false)}
        onTimeUpdate={(e) => setKde(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDelka(d);
        }}
        className="hidden"
      />
    </div>
  );
}

/**
 * UKÁZKY JEDNOHO HLASU (zadání 22. 10. 2026: „překlik mezi ukázkami daného
 * herce 1, 2, 3, 4…").
 *
 * Herec má v knihovně obvykle víc dem - reklamu, audioknihu, dabing. Vedle
 * sebe by se dlouhý sloupec přehrávačů nedal přehlédnout, takže je tu jeden
 * přehrávač a nad ním číselný přeplet. Čísla, ne názvy: jméno souboru bývá
 * „Novák_demo_final2" a to klientovi nic neřekne - název ukázky se stejně
 * ukáže v přehrávači pod tlačítkem.
 *
 * KAŽDÁ UKÁZKA MÁ VLASTNÍ PŘEHRÁVAČ, proto `key`. Wavesurfer si křivku
 * nakreslí jednou při připojení; kdyby se jen vyměnila adresa v `<audio>`,
 * zůstala by u druhého dema viset křivka toho prvního.
 */
export function UkazkyHerce({
  ukazky,
  jazyk,
  hraje,
  onHraje,
  kompaktni = false,
  krivkaHned = true,
}: {
  ukazky: UkazkaData[];
  jazyk: Jazyk;
  hraje?: boolean;
  onHraje?: () => void;
  /** Vše na jednom řádku - viz `kompaktni` u Prehravace. */
  kompaktni?: boolean;
  /**
   * Nakreslit křivku rovnou, nebo až na dotek.
   *
   * ROVNOU JE VÝCHOZÍ (oprava 5. 12. 2026: „navíc zmizela ta waveforma, není
   * na první dobrou jasné, že ty nahrávky jdou pustit. Vraťme to"). Křivka
   * není ozdoba - je to to, podle čeho klient pozná, že se dá poslouchat.
   *
   * Na `false` se přepne až u dlouhého seznamu, kde by desítky křivek naráz
   * znamenaly desítky stahovaných souborů; tam se kreslí po najetí.
   */
  krivkaHned?: boolean;
}) {
  const [kde, setKde] = useState(0);
  /**
   * KŘIVKA SE KRESLÍ JEN JEDNOU (oprava 5. 12. 2026: „křivky se tady
   * vykreslují pomalu").
   *
   * Do teď byl v DOM vždycky jen aktivní přehrávač a přepnutí ho zahodilo
   * i s wavesurferem. Návrat na ukázku 1 tedy znamenal stáhnout a znovu
   * rozkódovat celý soubor - u každého cvaknutí znovu.
   *
   * Teď zůstávají navštívené přehrávače v DOM a jen se schovají. Druhé
   * a každé další přepnutí je okamžité, protože křivka už je hotová.
   * Nenavštívené se nevytvářejí vůbec: osm dem naráz by znamenalo osm
   * souběžných stahování, což by první otevření zpomalilo víc, než kolik
   * se ušetří.
   */
  const [navstivene, setNavstivene] = useState<Set<number>>(() => new Set([0]));
  const aktivni = Math.min(kde, ukazky.length - 1);
  if (ukazky.length === 0) return null;

  return (
    /*
     * V kompaktním režimu se čísla ukázek a přehrávač smí zalomit
     * (5. 12. 2026). Osm ukázek zabere na číslech přes 200 px a v užším
     * sloupci by na křivku nezbylo nic - radši ať přehrávač spadne pod ně
     * a má celou šířku.
     */
    <div className={kompaktni ? 'flex flex-wrap items-center gap-2 min-w-0' : 'flex flex-col gap-2'}>
      {ukazky.length > 1 && (
        <div className={`flex items-center gap-1 flex-wrap ${kompaktni ? 'shrink-0' : '-mb-0.5'}`}>
          {ukazky.map((u, i) => (
            <button
              key={u.id}
              type="button"
              onClick={() => {
                setKde(i);
                setNavstivene((s) => (s.has(i) ? s : new Set(s).add(i)));
              }}
              /* Sousední ukázka se přichystá dřív, než na ni někdo klepne -
                 najetí myší stačí na to, aby se stihla stáhnout křivka. */
              onMouseEnter={() => setNavstivene((s) => (s.has(i) ? s : new Set(s).add(i)))}
              onFocus={() => setNavstivene((s) => (s.has(i) ? s : new Set(s).add(i)))}
              title={u.nazev}
              aria-pressed={i === aktivni}
              /*
               * ZÁLOŽKY, NE PUNTÍKY (5. 12. 2026: „ta kolečka s číslem ukázky
               * jsou moc výrazná oproti tomu play, pojďme to udělat jemnější
               * nebo jako záložky").
               *
               * Zelené kolečko mělo stejnou barvu i váhu jako tlačítko
               * přehrát, takže si oko nevybralo, co je tu hlavní. Teď je to
               * řádek čísel s podtržením u toho, co hraje - přepínač má být
               * po ruce, ne na očích.
               */
              className={`shrink-0 min-w-[26px] px-1.5 pb-1 text-xs font-heading border-b-2 transition-colors ${
                i === aktivni
                  ? 'text-ink font-semibold border-brand-green'
                  : 'text-muted font-medium border-transparent hover:text-ink hover:border-line'
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
      {ukazky.map((u, i) =>
        navstivene.has(i) ? (
          // `hidden` místo odmontování - o to tu jde, viz výš.
          <div
            key={u.id}
            className={
              i === aktivni ? (kompaktni ? 'flex-1 basis-[12rem] min-w-0' : undefined) : 'hidden'
            }
          >
            <Prehravac
              ukazka={u}
              jazyk={jazyk}
              hraje={i === aktivni ? (hraje ?? true) : false}
              onHraje={onHraje ?? (() => undefined)}
              kompaktni={kompaktni}
              krivkaHned={krivkaHned}
            />
          </div>
        ) : null,
      )}
    </div>
  );
}
