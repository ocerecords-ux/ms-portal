import { isValidElement, type ReactNode } from 'react';
import { najdiIkonu } from '@/lib/ikonyTypu';
import { cestaDoPdf, kruznaceDoPdf, obdelnikDoPdf } from '@/lib/pdf/svgCesta';

/**
 * TVAR IKONY PRO PDF (4. 12. 2026).
 *
 * Ikony portálu jsou kresby v kódu (lib/ikonyTypu.tsx) - React prvky, ne
 * soubory. Tenhle soubor z nich vytáhne holé tvary a přeloží je do příkazů,
 * kterým rozumí PDF (lib/pdf/svgCesta.ts).
 *
 * NEVYKRESLUJE SE ŽÁDNÝ REACT. Prvek je obyčejný objekt s `props`, takže se
 * stačí projít stromem a přečíst `d`, `cx/cy/r` a `x/y/width/height`. Jde to
 * i na serveru, kde žádný prohlížeč není.
 *
 * Mřížka zůstává 24×24 s osou y dolů, přesně jak jsou ikony nakreslené.
 * Posunutí a velikost řeší až kreslítko.
 */

export const MRIZKA_IKONY = 24;

type Vlastnosti = Record<string, unknown>;

function cislo(hodnota: unknown, vychozi = 0): number {
  const n = typeof hodnota === 'string' ? Number(hodnota) : hodnota;
  return typeof n === 'number' && Number.isFinite(n) ? n : vychozi;
}

/** Projde strom prvků a z každého tvaru udělá příkazy PDF. */
function posbirej(uzel: ReactNode, ven: string[]): void {
  if (Array.isArray(uzel)) {
    for (const dite of uzel) posbirej(dite, ven);
    return;
  }
  if (!isValidElement(uzel)) return;

  // Vlastní tvar místo ReactElement: typy Reactu se mezi verzemi liší
  // a tady stačí vědět, že prvek má `type` a `props`.
  const prvek = uzel as unknown as { type: unknown; props?: Vlastnosti };
  const p = prvek.props ?? {};

  if (prvek.type === 'path' && typeof p.d === 'string') {
    const prikazy = cestaDoPdf(p.d);
    if (prikazy) ven.push(prikazy);
  } else if (prvek.type === 'circle') {
    ven.push(kruznaceDoPdf(cislo(p.cx), cislo(p.cy), cislo(p.r)));
  } else if (prvek.type === 'rect') {
    ven.push(
      obdelnikDoPdf(cislo(p.x), cislo(p.y), cislo(p.width), cislo(p.height), cislo(p.rx)),
    );
  }

  // Fragmenty (<>…</>) a případné obaly - projde se dovnitř.
  if (p.children !== undefined) posbirej(p.children as ReactNode, ven);
}

/**
 * Příkazy PDF pro ikonu daného klíče, každý tvar zvlášť. Prázdné pole
 * znamená „takovou ikonu neznáme" - volající pak nekreslí nic.
 */
export function tvaryIkony(klic: string | null | undefined): string[] {
  const ikona = najdiIkonu(klic);
  if (!ikona) return [];
  const ven: string[] = [];
  posbirej(ikona.kresba, ven);
  return ven;
}
