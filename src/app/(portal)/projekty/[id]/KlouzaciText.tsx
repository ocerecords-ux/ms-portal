'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { MistoVTextu, RadekTextu } from '@/lib/sledovaniTextu';

/**
 * KLOUZAJÍCÍ TEXT (zadání 2. 12. 2026: „hlavně ať ten text klouže, ne po
 * skocích").
 *
 * Proto se tu nic neposouvá po řádcích. Místo v textu chodí dovnitř jako
 * PLYNULÉ ČÍSLO (řádek + zlomek v něm) a plocha se veze za ním:
 *
 *  - cíl v pixelech se přepočítá, kdykoliv se místo změní,
 *  - vlastní posun si každý snímek obrazovky dojíždí k cíli (exponenciální
 *    doběh), takže i skokový údaj z přehrávače vypadá jako klouzání,
 *  - posouvá se `transform`, ne `scrollTop` - to jede na GPU a nebliká.
 *
 * REACT DO TOHO BĚHEM JÍZDY NESAHÁ. Posun se zapisuje rovnou do stylu uzlu;
 * kdyby šel přes `useState`, překresloval by se celý seznam šedesátkrát za
 * vteřinu a text by se trhal přesně tak, jak nemá.
 *
 * ŘÁDKY MAJÍ PEVNOU VÝŠKU. Díky tomu se pozice spočítá rovnou, bez měření
 * uzlů - a protože se vykresluje jen okno kolem aktuálního místa, zvládne
 * to i knihu o patnácti tisících řádcích. Délka kousků v lib/sledovaniTextu
 * je proto volená tak, aby se řádek do sloupce vešel a nezalamoval se.
 */

export function KlouzaciText({
  radky,
  misto,
  vyskaRadku,
  velikostPx,
  tmave = false,
  jingly = [],
  onKlik,
  popisek,
}: {
  radky: RadekTextu[];
  misto: MistoVTextu;
  vyskaRadku: number;
  velikostPx: number;
  /** Režim natáčení: tmavé pozadí a velké písmo. */
  tmave?: boolean;
  jingly?: number[];
  /** Klepnutí do textu - „tady zrovna jsme". */
  onKlik?: (index: number) => void;
  popisek: string;
}) {
  const okno = useRef<HTMLDivElement | null>(null);
  const pas = useRef<HTMLDivElement | null>(null);
  /** Kam se má dojet (px) a kde zrovna jsme - mimo React, viz komentář výš. */
  const cil = useRef(0);
  const ted = useRef(0);
  const prvni = useRef(true);

  const vyskaMezery = Math.round(vyskaRadku * 0.55);

  /** Kde řádek začíná (px). Spočítá se jednou na text, pak už jen čte. */
  const zacatky = useMemo(() => {
    const pole = new Float64Array(radky.length + 1);
    for (let i = 0; i < radky.length; i += 1) {
      pole[i + 1] = pole[i] + (radky[i].mezera ? vyskaMezery : vyskaRadku);
    }
    return pole;
  }, [radky, vyskaRadku, vyskaMezery]);

  const celkovaVyska = zacatky[radky.length] ?? 0;

  // Okno kolem aktuálního místa - vykreslit celou knihu by byl nesmysl.
  const od = Math.max(0, misto.index - 40);
  const doKonce = Math.min(radky.length, misto.index + 120);
  const vysek = radky.slice(od, doKonce);

  /** Přepočet cíle. Aktuální řádek sedí ve 42 % výšky okna. */
  useEffect(() => {
    const el = okno.current;
    if (!el) return;
    const i = Math.min(radky.length - 1, Math.max(0, misto.index));
    const radek = radky[i];
    if (!radek) return;
    const vyskaR = radek.mezera ? vyskaMezery : vyskaRadku;
    const pozice = zacatky[i] + vyskaR * misto.zlomek;
    const novy = Math.max(0, Math.min(celkovaVyska, pozice - el.clientHeight * 0.42));
    cil.current = novy;
    if (prvni.current) {
      ted.current = novy;
      prvni.current = false;
      if (pas.current) pas.current.style.transform = `translate3d(0,${-novy}px,0)`;
    }
  }, [misto.index, misto.zlomek, radky, zacatky, celkovaVyska, vyskaRadku, vyskaMezery]);

  /** Doběh k cíli. Běží pořád - stojí to nic a nemusí se hlídat start a stop. */
  useEffect(() => {
    let bezi = true;
    let posledni = performance.now();

    function snimek(cas: number) {
      if (!bezi) return;
      const dt = Math.min(0.1, (cas - posledni) / 1000);
      posledni = cas;

      const rozdil = cil.current - ted.current;
      if (Math.abs(rozdil) > 1200) {
        // Přetočení na jiné místo knihy. Dojíždět tam vteřinu by bylo horší
        // než se tam rovnou přenést - klouzání je pro čtení, ne pro skoky.
        ted.current = cil.current;
      } else if (Math.abs(rozdil) > 0.05) {
        // Časová konstanta, ne pevný krok: při poklesu snímků se doběh
        // nezpomalí, jen bude méně hladký.
        ted.current += rozdil * (1 - Math.exp(-dt / 0.22));
      }

      if (pas.current) {
        pas.current.style.transform = `translate3d(0,${-ted.current}px,0)`;
      }
      requestAnimationFrame(snimek);
    }

    const id = requestAnimationFrame(snimek);
    return () => {
      bezi = false;
      cancelAnimationFrame(id);
    };
  }, []);

  const jinglySada = useMemo(() => new Set(jingly), [jingly]);

  return (
    <div
      ref={okno}
      role="region"
      aria-label={popisek}
      className={`relative w-full h-full overflow-hidden ${
        tmave ? 'bg-[#0C0A16]' : 'bg-white'
      }`}
    >
      {/* Horní a dolní stín: text se nevynořuje z hrany, ale vyjíždí ze mlhy.
          Jinak je na kraji vidět, jak se řádek „rodí", a to ruší při čtení. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[70px] z-10"
        style={{
          background: `linear-gradient(${tmave ? '#0C0A16' : '#fff'}, ${
            tmave ? 'rgba(12,10,22,0)' : 'rgba(255,255,255,0)'
          })`,
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[70px] z-10"
        style={{
          background: `linear-gradient(${tmave ? 'rgba(12,10,22,0)' : 'rgba(255,255,255,0)'}, ${
            tmave ? '#0C0A16' : '#fff'
          })`,
        }}
      />

      <div ref={pas} className="will-change-transform" style={{ height: celkovaVyska }}>
        <div style={{ height: zacatky[od] }} />
        {vysek.map((radek, poradi) => {
          const i = od + poradi;
          const jeTed = i === misto.index;
          const jeHotovo = i < misto.index;
          const vyska = radek.mezera ? vyskaMezery : vyskaRadku;

          if (radek.mezera) return <div key={i} style={{ height: vyska }} />;

          return (
            <div
              key={i}
              onClick={onKlik ? () => onKlik(i) : undefined}
              className={[
                'flex items-center px-5 rounded-card transition-colors duration-200',
                onKlik ? 'cursor-pointer' : '',
                jeTed
                  ? tmave
                    ? 'bg-brand-green/15 text-white font-semibold'
                    : 'bg-brand-purple/10 font-semibold'
                  : '',
              ].join(' ')}
              style={{
                height: vyska,
                fontSize: velikostPx,
                lineHeight: `${vyska}px`,
                // Pruh u aktivniho radku a znacka jinglu se kresli stinem,
                // ne rameckem - ramecek by radek o par pixelu posunul a cely
                // pas by pri kazdem prekresleni poskocil.
                boxShadow: jeTed
                  ? `inset 4px 0 0 ${tmave ? '#1FDF67' : '#7B55FF'}`
                  : jinglySada.has(i)
                    ? 'inset 4px 0 0 #E08A00'
                    : undefined,
                color: jeTed
                  ? undefined
                  : tmave
                    ? `rgba(207,200,232,${jeHotovo ? 0.2 : 0.45})`
                    : `rgba(23,19,38,${jeHotovo ? 0.3 : 0.62})`,
              }}
            >
              <span className="truncate">{radek.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
