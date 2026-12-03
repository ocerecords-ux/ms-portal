'use client';

import { useEffect, useRef } from 'react';
import type { MistoVTextu, RadekTextu } from '@/lib/sledovaniTextu';

/**
 * VODÍTKO PŘÍMO V PDF (oprava 2. 12. 2026: „a hlavně to není to originální
 * pdf").
 *
 * První verze si text z PDF vytěžila a vysázela nanovo. Vypadalo to hezky,
 * ale nebyl to ten dokument - jiné zalomení, jiné písmo, pryč obrázky
 * i odsazení, a korektorovy poznámky v něm nebyly vidět vůbec. Zvukař čte
 * z papíru, který drží v ruce, takže vodítko musí jezdit po TOM SAMÉM papíru.
 *
 * Tahle komponenta proto NIC NEVYKRESLUJE. Vezme stránky, které do stránky
 * nakreslil pdf.js, a dělá nad nimi dvě věci:
 *
 *  1. pruh přes řádek, na kterém se právě je - poskládá se ze souřadnic
 *     kousků textové vrstvy, takže sedí přesně na vysázený řádek,
 *  2. plynulé rolování - `scrollTop` se každý snímek dojíždí k cíli, aby
 *     text klouzal a neskákal („hlavně ať ten text klouže").
 *
 * Proč DOM a ne React: pruh se hýbe šedesátkrát za vteřinu a stránky kreslí
 * pdf.js mimo React. Kdyby se o to React přetahoval, blikalo by to.
 */

/** Nejdýl takhle dlouho se dojíždí k cíli; pak se to vzdá a stojí. */
const DOJEZD_MS = 1500;

export function VoditkoVPdf({
  obalRef,
  rolovaniRef,
  radky,
  misto,
  aktivni,
}: {
  /** Obal, do kterého pdf.js kreslí rámečky stránek (`[data-strana]`). */
  obalRef: { current: HTMLElement | null };
  /** Co se roluje - sloupec kolem PDF. */
  rolovaniRef: { current: HTMLElement | null };
  radky: RadekTextu[];
  misto: MistoVTextu;
  aktivni: boolean;
}) {
  const pruh = useRef<HTMLDivElement | null>(null);
  const cil = useRef<number | null>(null);
  const prvni = useRef(true);
  /** Dokdy se nejdýl dojíždí - viz DOJEZD_MS. */
  const doKdy = useRef(0);

  /* ------------------------------------------------- pruh přes řádek */
  useEffect(() => {
    const obal = obalRef.current;
    if (!obal || !aktivni) {
      pruh.current?.remove();
      pruh.current = null;
      prvni.current = true;
      return;
    }

    /*
     * Na prázdném řádku se vodítko neschovává, ale popojede na nejbližší
     * další s textem. Mezer je v sazbě spousta a pruh, který mezi odstavci
     * mizí, vypadá jako že to přestalo fungovat.
     */
    let i = Math.min(radky.length - 1, Math.max(0, misto.index));
    while (i < radky.length && radky[i].mezera) i += 1;
    const radek = radky[i];
    if (!radek) return;

    const ramecek = obal.querySelector<HTMLElement>(`[data-strana="${radek.strana}"]`);
    if (!ramecek) return;

    const vrstva = ramecek.querySelector<HTMLElement>('[data-text]');
    const slova = vrstva ? Array.from(vrstva.children) as HTMLElement[] : [];
    const useku = slova.slice(radek.odPolozky, radek.doPolozky);

    if (!pruh.current) {
      const el = document.createElement('div');
      el.dataset.voditko = '1';
      el.style.cssText =
        'position:absolute;pointer-events:none;border-radius:4px;' +
        'background:rgba(123,85,255,.18);box-shadow:inset 3px 0 0 #7B55FF;' +
        'transition:top .18s ease-out,left .18s ease-out,width .18s ease-out,height .18s ease-out;';
      pruh.current = el;
    }

    // Stránka ještě není vykreslená (kreslí se, až je na dohled) - pruh se
    // položí přes celý rámeček, ať je aspoň vidět, kde v knize jsme.
    if (useku.length === 0) {
      ramecek.appendChild(pruh.current);
      pruh.current.style.left = '0px';
      pruh.current.style.width = '100%';
      pruh.current.style.top = '0px';
      pruh.current.style.height = '2px';
      return;
    }

    let vlevo = Infinity;
    let vpravo = -Infinity;
    let nahore = Infinity;
    let dole = -Infinity;
    for (const slovo of useku) {
      const sirka = slovo.offsetWidth * (zmenaSirky(slovo) || 1);
      vlevo = Math.min(vlevo, slovo.offsetLeft);
      vpravo = Math.max(vpravo, slovo.offsetLeft + sirka);
      nahore = Math.min(nahore, slovo.offsetTop);
      dole = Math.max(dole, slovo.offsetTop + slovo.offsetHeight);
    }
    if (!Number.isFinite(vlevo) || vpravo <= vlevo) return;

    ramecek.appendChild(pruh.current);
    // Pár pixelů kolem: pruh má řádek obejmout, ne ho těsně oříznout.
    pruh.current.style.left = `${vlevo - 4}px`;
    pruh.current.style.width = `${vpravo - vlevo + 8}px`;
    pruh.current.style.top = `${nahore - 2}px`;
    pruh.current.style.height = `${dole - nahore + 4}px`;

    // Kam se má dojet: řádek do 33 % výšky sloupce (hodnota z BookReaderu -
    // nad řádkem zůstane kus kontextu a pod ním se vidí, co přijde).
    const rolovani = rolovaniRef.current;
    if (rolovani) {
      const vzdalenost = ramecek.offsetTop + nahore;
      cil.current = Math.max(
        0,
        Math.min(
          rolovani.scrollHeight - rolovani.clientHeight,
          vzdalenost - rolovani.clientHeight * 0.33,
        ),
      );
      doKdy.current = performance.now() + DOJEZD_MS;
    }
  }, [obalRef, rolovaniRef, radky, misto.index, misto.zlomek, aktivni]);

  /*
   * RUČNÍ POSUN MÁ PŘEDNOST (zkušenost z BookReaderu). Když si člověk
   * odroluje jinam - podívat se dopředu, najít poznámku - nesmí ho to
   * vodítko táhnout zpátky. Dojíždění se proto při kolečku zruší a obnoví
   * se až s dalším přečteným řádkem.
   */
  useEffect(() => {
    const rolovani = rolovaniRef.current;
    if (!rolovani || !aktivni) return;
    const zrus = () => {
      cil.current = null;
    };
    rolovani.addEventListener('wheel', zrus, { passive: true });
    rolovani.addEventListener('touchmove', zrus, { passive: true });
    return () => {
      rolovani.removeEventListener('wheel', zrus);
      rolovani.removeEventListener('touchmove', zrus);
    };
  }, [rolovaniRef, aktivni]);

  /* ------------------------------------------------- plynulé rolování */
  useEffect(() => {
    if (!aktivni) return;
    let bezi = true;
    let posledni = performance.now();

    function snimek(cas: number) {
      if (!bezi) return;
      const dt = Math.min(0.1, (cas - posledni) / 1000);
      posledni = cas;
      const rolovani = rolovaniRef.current;

      if (rolovani && cil.current !== null) {
        const rozdil = cil.current - rolovani.scrollTop;
        if (Math.abs(rozdil) < 0.5 || cas > doKdy.current) {
          /*
           * DOJÍŽDĚNÍ SE MUSÍ VŽDYCKY ZASTAVIT. Na monitoru bez Retiny se
           * poloha zaokrouhlí na celé body, posun se zasekne pár bodů před
           * cílem a časovač pak běží donekonečna - a každé ruční posunutí
           * člověka vrací zpátky k vodítku (zkušenost z BookReaderu).
           */
          cil.current = null;
        } else if (Math.abs(rozdil) > 2500 || prvni.current) {
          // Přetočení na jiné místo knihy, nebo první zaměření. Dojíždět
          // přes padesát stran by bylo horší než se tam přenést rovnou.
          rolovani.scrollTop = cil.current;
          cil.current = null;
          prvni.current = false;
        } else {
          const pred = rolovani.scrollTop;
          rolovani.scrollTop += rozdil * (1 - Math.exp(-dt / 0.3));
          // Krok, který se nikam nepohnul, znamená konec - viz výš.
          if (Math.abs(rolovani.scrollTop - pred) < 0.5) cil.current = null;
        }
      }
      requestAnimationFrame(snimek);
    }

    const id = requestAnimationFrame(snimek);
    return () => {
      bezi = false;
      cancelAnimationFrame(id);
    };
  }, [rolovaniRef, aktivni]);

  useEffect(
    () => () => {
      pruh.current?.remove();
      pruh.current = null;
    },
    [],
  );

  return null;
}

/**
 * Kousky textové vrstvy jsou roztažené `scaleX`, aby seděly na šířku
 * vysázeného slova (viz vykresliPdf v Preposlech.tsx). `offsetWidth` o tom
 * neví, takže by pruh u delších slov končil moc brzy.
 */
function zmenaSirky(el: HTMLElement): number {
  const zapis = el.style.transform;
  const nalez = /scaleX\(([\d.]+)\)/.exec(zapis);
  return nalez ? Number(nalez[1]) : 1;
}
