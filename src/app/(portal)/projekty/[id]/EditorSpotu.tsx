'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { htmlNaZnacky, znackyNaHtml } from '@/lib/znackyText';

/**
 * EDITOR TEXTU SPOTU (zadání 30. 11. 2026: „to editační okno musí být
 * o velikosti toho náhledu PDF. Protáhni to dolů. A nechci tam vidět žádné
 * hvězdičky. Chci to rovnou editovat").
 *
 * Do teď se psalo do obyčejného pole a formátování se v něm válelo jako
 * „**slovo**" - vedle v náhledu už tučně, v psaní pořád hvězdičky. Teď je
 * tohle pole samo listem: tučné je tučné, barva je barva, velikost velikost,
 * a plocha má tvar A4 jako náhled vedle.
 *
 * ULOŽENÝ TEXT SE NEZMĚNIL. Ven i dovnitř jdou pořád značky - na nich stojí
 * natáčecí list, převod na dokument na Disku i nahrání z Wordu. Překlad obou
 * směrů dělá lib/znackyText.ts.
 */

export type RukojetEditoru = {
  prepni: (prikaz: 'bold' | 'italic' | 'underline') => void;
  nastavVelikost: (px: number) => void;
  nastavBarvu: (hex: string) => void;
};

export const EditorSpotu = forwardRef<RukojetEditoru, {
  hodnota: string;
  onZmena: (text: string) => void;
  zamceno?: boolean;
  napoveda: string;
  popisek: string;
}>(function EditorSpotu({ hodnota, onZmena, zamceno = false, napoveda, popisek }, rukojet) {
  const plocha = useRef<HTMLDivElement>(null);
  /**
   * Co jsme naposled sami vyrobili. Bez toho by se při každém písmenu znovu
   * přepsalo `innerHTML` z propu a kurzor by skočil na začátek - vlastnost
   * `contenteditable` je, že obsah drží DOM, ne React.
   */
  const posledni = useRef(hodnota);

  useEffect(() => {
    const el = plocha.current;
    if (!el) return;
    if (hodnota === posledni.current && el.innerHTML !== '') return;
    posledni.current = hodnota;
    el.innerHTML = znackyNaHtml(hodnota);
  }, [hodnota]);

  /** Přečte plochu a pošle značky nahoru. */
  function zapis() {
    const el = plocha.current;
    if (!el) return;
    const text = htmlNaZnacky(el);
    posledni.current = text;
    onZmena(text);
  }

  /**
   * Obalí výběr vlastním `<span>`. Totéž uvnitř vybraného kusu napřed smaže,
   * jinak by si vnitřní značka nechala svou barvu a nová by nebyla vidět.
   */
  function obalVyber(vlastnost: 'color' | 'font-size', hodnotaStylu: string) {
    const el = plocha.current;
    const vyber = window.getSelection();
    if (!el || !vyber || vyber.rangeCount === 0) return;
    const rozsah = vyber.getRangeAt(0);
    if (rozsah.collapsed || !el.contains(rozsah.commonAncestorContainer)) return;

    const obsah = rozsah.extractContents();
    obsah.querySelectorAll('*').forEach((vnitrni) => {
      (vnitrni as HTMLElement).style?.removeProperty(vlastnost);
    });

    const span = document.createElement('span');
    span.style.setProperty(vlastnost, hodnotaStylu);
    span.appendChild(obsah);
    rozsah.insertNode(span);

    const novy = document.createRange();
    novy.selectNodeContents(span);
    vyber.removeAllRanges();
    vyber.addRange(novy);
    zapis();
  }

  useImperativeHandle(rukojet, () => ({
    prepni(prikaz: 'bold' | 'italic' | 'underline') {
      if (zamceno) return;
      plocha.current?.focus();
      // Bez tohohle vyrábí prohlížeč `<span style="font-weight:bold">`
      // místo `<b>` - obojí umíme přečíst, ale tohle je čistší.
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand(prikaz);
      zapis();
    },
    nastavVelikost(px: number) {
      if (zamceno) return;
      obalVyber('font-size', `${px}px`);
    },
    nastavBarvu(hex: string) {
      if (zamceno) return;
      obalVyber('color', hex);
    },
  }));

  const prazdno = !hodnota.trim();

  return (
    <div className="relative w-full">
      {/*
        * Plocha má tvar A4 jako náhled vedle a je bílá: je to list, ne další
        * karta portálu. Kdo píše delší scénář, ten se v ní posouvá - papír
        * vedle zůstává celý, ten posuvník mít nesmí.
        */}
      <div
        ref={plocha}
        contentEditable={!zamceno}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={popisek}
        spellCheck
        onInput={zapis}
        onBlur={zapis}
        onPaste={(e) => {
          // Z Wordu i z mailu chodí vlastní HTML - vzalo by si s sebou
          // písma, pozadí i tabulky. Vkládá se proto jen holý text.
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          if (text) document.execCommand('insertText', false, text);
        }}
        className={`w-full aspect-[210/297] overflow-y-auto rounded-card border border-line bg-white px-5 py-5 text-[#1a1a1a] font-body text-sm leading-relaxed whitespace-pre-wrap break-words outline-none focus:border-brand-purple ${
          zamceno ? 'opacity-60' : ''
        }`}
      />
      {prazdno && (
        <span className="pointer-events-none absolute left-5 top-5 font-body text-sm text-[#9a9a9a]">
          {napoveda}
        </span>
      )}
    </div>
  );
});
