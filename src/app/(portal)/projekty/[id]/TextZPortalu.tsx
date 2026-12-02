'use client';

import { useEffect, useMemo, useRef } from 'react';
import { znackyNaHtml } from '@/lib/znackyText';
import type { MistoVTextu, RadekTextu } from '@/lib/sledovaniTextu';

/**
 * TEXT Z PORTÁLU V PŘEPOSLECHU (zadání 2. 12. 2026: „musí to brát text
 * z portálu, jak jsme se bavili").
 *
 * U reklam a spotů žádné PDF od korektora není - text se od 30. 9. píše rovnou
 * v portálu u výstupů. Pro ně tedy není co „původního" zobrazovat: TOHLE JE
 * TEN ORIGINÁL. Vysází se stejně jako natáčecí list, který z něj vzniká na
 * Disku (černé na bílé, A4), aby se zvukař díval pořád na totéž.
 *
 * Proti sazbě listu má jeden rozdíl navíc, a kvůli němu to tu vůbec je:
 * KAŽDÝ ŘÁDEK JE SAMOSTATNÝ UZEL. Jen tak může vodítko svítit na řádek
 * a plynule se za ním vézt.
 *
 * Klouzání je tu stejné jako v PDF (VoditkoVPdf): cíl se přepočítá při každé
 * změně místa a vlastní posun si k němu každý snímek dojíždí. React do toho
 * během jízdy nesahá - jinak by se šedesátkrát za vteřinu překresloval celý
 * seznam a text by se trhal.
 */

export function TextZPortalu({
  radky,
  misto,
  aktivni,
  onKlik,
  popisek,
}: {
  radky: RadekTextu[];
  misto: MistoVTextu;
  /** Vodítko jede. Když ne, je to obyčejný text k přečtení. */
  aktivni: boolean;
  onKlik?: (index: number) => void;
  popisek: string;
}) {
  const okno = useRef<HTMLDivElement | null>(null);
  const pas = useRef<HTMLDivElement | null>(null);
  const cil = useRef(0);
  const prvni = useRef(true);

  /** Značky (**tučně**, [v=20], [b=cervena]) se vykreslují, ne ukazují. */
  const html = useMemo(
    () => radky.map((radek) => (radek.mezera ? '' : znackyNaHtml(radek.text))),
    [radky],
  );

  useEffect(() => {
    const el = okno.current;
    const uzel = pas.current?.children[misto.index] as HTMLElement | undefined;
    if (!el || !uzel || !aktivni) return;
    const pozice = uzel.offsetTop + uzel.offsetHeight * misto.zlomek;
    cil.current = Math.max(0, pozice - el.clientHeight * 0.4);
    if (prvni.current) {
      prvni.current = false;
      if (pas.current) pas.current.style.transform = `translate3d(0,${-cil.current}px,0)`;
    }
  }, [misto.index, misto.zlomek, radky, aktivni]);

  useEffect(() => {
    if (!aktivni) {
      prvni.current = true;
      if (pas.current) pas.current.style.transform = 'translate3d(0,0,0)';
      return;
    }
    let bezi = true;
    let posledni = performance.now();
    let ted = cil.current;

    function snimek(cas: number) {
      if (!bezi) return;
      const dt = Math.min(0.1, (cas - posledni) / 1000);
      posledni = cas;
      const rozdil = cil.current - ted;
      // Přes dva tisíce pixelů je přetočení jinam, ne čtení - tam se to
      // přenese rovnou, dojíždět půl minuty by bylo horší.
      if (Math.abs(rozdil) > 2000) ted = cil.current;
      else if (Math.abs(rozdil) > 0.05) ted += rozdil * (1 - Math.exp(-dt / 0.28));
      if (pas.current) pas.current.style.transform = `translate3d(0,${-ted}px,0)`;
      requestAnimationFrame(snimek);
    }

    const id = requestAnimationFrame(snimek);
    return () => {
      bezi = false;
      cancelAnimationFrame(id);
    };
  }, [aktivni]);

  return (
    <div
      ref={okno}
      role="region"
      aria-label={popisek}
      className="relative w-full h-full overflow-hidden bg-white"
    >
      {/* Text vyjíždí ze mlhy, ne z hrany - na kraji je jinak vidět, jak se
          řádek „rodí", a to při čtení ruší. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[60px] z-10"
        style={{ background: 'linear-gradient(#fff, rgba(255,255,255,0))' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[60px] z-10"
        style={{ background: 'linear-gradient(rgba(255,255,255,0), #fff)' }}
      />

      <div ref={pas} className="will-change-transform px-10 py-8">
        {radky.map((radek, i) => {
          if (radek.mezera) return <div key={i} className="h-4" />;
          const jeTed = aktivni && i === misto.index;
          const jeHotovo = aktivni && i < misto.index;
          return (
            <p
              key={i}
              onClick={onKlik ? () => onKlik(i) : undefined}
              dangerouslySetInnerHTML={{ __html: html[i] }}
              className={`m-0 px-3 py-0.5 rounded-card font-body text-[15px] leading-[1.9] transition-colors duration-200 ${
                onKlik ? 'cursor-pointer' : ''
              } ${jeTed ? 'bg-brand-purple/10 font-semibold' : ''}`}
              style={{
                color: jeTed ? '#171326' : `rgba(23,19,38,${jeHotovo ? 0.32 : 0.78})`,
                boxShadow: jeTed ? 'inset 4px 0 0 #7B55FF' : undefined,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
