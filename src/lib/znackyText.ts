import { BARVY_TEXTU } from '@/lib/nataceniText';

/**
 * ZNAČKY ↔ HTML (zadání 30. 11. 2026: „nechci tam vidět žádné hvězdičky.
 * Chci to rovnou editovat").
 *
 * Text spotu se dál UKLÁDÁ JAKO PROSTÝ TEXT se značkami - na tom stojí
 * natáčecí list, převod na dokument na Disku i nahrání z Wordu, a pole, do
 * kterého jde vložit cokoliv odkudkoliv, je u scénáře k nezaplacení.
 * Změnilo se jen to, co člověk vidí: místo hvězdiček rovnou výsledek.
 *
 * Tenhle soubor je ta spojka a je SCHVÁLNĚ BEZ SERVEROVÝCH ZÁVISLOSTÍ -
 * běží v prohlížeči, v editoru.
 *
 * PRAVIDLA JSOU TATÁŽ jako v lib/nataceniText.ts (ten vykresluje list na
 * Disk). Kdyby se rozešla, viděl by člověk v editoru něco jiného, než co mu
 * vyleze v dokumentu - proto se při změně sahá na obě místa.
 */

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function barvaZeZnacky(hodnota: string): string | null {
  const nazev = hodnota.trim().toLowerCase();
  const zPalety = BARVY_TEXTU.find((b) => b.klic === nazev);
  if (zPalety) return zPalety.hex;
  return /^#[0-9a-f]{6}$/i.test(nazev) ? nazev : null;
}

/** Značky → HTML do editoru. Řádky zůstávají řádky, stejně jako v listu. */
export function znackyNaHtml(text: string): string {
  const radky = escapeHtml(text).split('\n');
  return radky
    .map((radek) =>
      radek
        .replace(/\[v=(\d{1,2})\]([\s\S]*?)\[\/v\]/g, (_c, velikost: string, obsah: string) => {
          const px = Math.min(Math.max(Number(velikost), 8), 48);
          return `<span style="font-size:${px}px">${obsah}</span>`;
        })
        .replace(/\[b=([#\w]+)\]([\s\S]*?)\[\/b\]/g, (cela: string, hodnota: string, obsah: string) => {
          const barva = barvaZeZnacky(hodnota);
          return barva ? `<span style="color:${barva}">${obsah}</span>` : cela;
        })
        .replace(/\*\*\*([^*\n]+)\*\*\*/g, '<b><i>$1</i></b>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
        .replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<i>$2</i>')
        .replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<u>$2</u>'),
    )
    .join('<br>');
}

/** „rgb(200, 30, 30)" i „#C81E1E" na jeden tvar - prohlížeče to vracejí různě. */
function naHex(barva: string): string | null {
  const text = barva.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (/^#[0-9a-f]{3}$/.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(text);
  if (!rgb) return null;
  const slozka = (x: string) => Number(x).toString(16).padStart(2, '0');
  return `#${slozka(rgb[1])}${slozka(rgb[2])}${slozka(rgb[3])}`;
}

/** Název barvy z palety, když hex sedí - ať ve značce nestojí zbytečný kód. */
function nazevBarvy(hex: string): string {
  const sedi = BARVY_TEXTU.find((b) => b.hex.toLowerCase() === hex.toLowerCase());
  return sedi ? sedi.klic : hex;
}

type Uprava = {
  velikost: number | null;
  barva: string | null;
  tucne: boolean;
  kurziva: boolean;
  podtrzeno: boolean;
};

const CISTA: Uprava = { velikost: null, barva: null, tucne: false, kurziva: false, podtrzeno: false };

function stejna(a: Uprava, b: Uprava): boolean {
  return (
    a.velikost === b.velikost &&
    a.barva === b.barva &&
    a.tucne === b.tucne &&
    a.kurziva === b.kurziva &&
    a.podtrzeno === b.podtrzeno
  );
}

/**
 * HTML z editoru → značky.
 *
 * ČTE SE STROM, NE ŘETĚZEC: prohlížeč kolem výběru nasází vlastní `<span>`,
 * obalí to `<div>` nebo `<font>` a pořadí si upraví po svém. Regulární výraz
 * by se na tom zlomil, procházení uzlů ne.
 *
 * A PÍŠE SE NAPLOCHO: pro každý kousek textu se spočítá, jak nakonec vypadá
 * (po předcích), a značky se napíšou kolem něj. Vnořené značky by se ve
 * vykreslování listu rozbily - „[b=a] … [b=b] … [/b] … [/b]" si lenivý výraz
 * přečte jinak, než jak to bylo myšleno.
 */
export function htmlNaZnacky(korenovy: HTMLElement): string {
  const kousky: { text: string; uprava: Uprava }[] = [];

  const projdi = (uzel: Node, uprava: Uprava) => {
    if (uzel.nodeType === Node.TEXT_NODE) {
      const text = uzel.textContent ?? '';
      if (text) kousky.push({ text, uprava });
      return;
    }
    if (uzel.nodeType !== Node.ELEMENT_NODE) return;

    const el = uzel as HTMLElement;
    const znacka = el.tagName.toLowerCase();

    if (znacka === 'br') {
      kousky.push({ text: '\n', uprava: CISTA });
      return;
    }

    // Blokové uzly dělají nový řádek - prohlížeč je vyrábí při Enteru.
    const blokovy = znacka === 'div' || znacka === 'p';
    const posledni = kousky[kousky.length - 1];
    if (blokovy && posledni && !posledni.text.endsWith('\n')) {
      kousky.push({ text: '\n', uprava: CISTA });
    }

    const styl = el.style;
    const velikost = Number.parseInt(styl.fontSize || '', 10);
    const hex = styl.color ? naHex(styl.color) : null;

    const dal: Uprava = {
      velikost: Number.isFinite(velikost) && velikost > 0
        ? Math.min(Math.max(velikost, 8), 48)
        : uprava.velikost,
      barva: hex ?? uprava.barva,
      tucne:
        uprava.tucne ||
        znacka === 'b' ||
        znacka === 'strong' ||
        styl.fontWeight === 'bold' ||
        Number(styl.fontWeight) >= 600,
      kurziva: uprava.kurziva || znacka === 'i' || znacka === 'em' || styl.fontStyle === 'italic',
      podtrzeno:
        uprava.podtrzeno ||
        znacka === 'u' ||
        (styl.textDecorationLine || styl.textDecoration || '').includes('underline'),
    };

    el.childNodes.forEach((d) => projdi(d, dal));

    if (blokovy) {
      const konec = kousky[kousky.length - 1];
      if (konec && !konec.text.endsWith('\n')) kousky.push({ text: '\n', uprava: CISTA });
    }
  };

  korenovy.childNodes.forEach((d) => projdi(d, CISTA));

  // Sousední kousky se stejnou úpravou se slijí, ať se značka neotvírá
  // a nezavírá kolem každého písmene zvlášť.
  const skupiny: { text: string; uprava: Uprava }[] = [];
  for (const kousek of kousky) {
    const posledni = skupiny[skupiny.length - 1];
    if (posledni && stejna(posledni.uprava, kousek.uprava)) posledni.text += kousek.text;
    else skupiny.push({ ...kousek });
  }

  const hotovo = skupiny
    .map(({ text, uprava }) => {
      // Značka kolem holé mezery nebo konce řádku nemá smysl a v listu by
      // po sobě nechala „**" na suchu.
      if (!text.trim()) return text;

      const pred: string[] = [];
      const za: string[] = [];
      if (uprava.velikost) {
        pred.push(`[v=${uprava.velikost}]`);
        za.unshift('[/v]');
      }
      if (uprava.barva) {
        pred.push(`[b=${nazevBarvy(uprava.barva)}]`);
        za.unshift('[/b]');
      }
      if (uprava.tucne && uprava.kurziva) {
        pred.push('***');
        za.unshift('***');
      } else if (uprava.tucne) {
        pred.push('**');
        za.unshift('**');
      } else if (uprava.kurziva) {
        pred.push('*');
        za.unshift('*');
      }
      if (uprava.podtrzeno) {
        pred.push('_');
        za.unshift('_');
      }

      // Mezery na krajích ven ze značky - „**text **" se v listu nevykreslí.
      const zacatek = /^\s*/.exec(text)?.[0] ?? '';
      const konec = /\s*$/.exec(text)?.[0] ?? '';
      const jadro = text.slice(zacatek.length, text.length - konec.length);
      return `${zacatek}${pred.join('')}${jadro}${za.join('')}${konec}`;
    })
    .join('');

  return hotovo
    // Nezlomitelná mezera z prohlížeče je pro náš text obyčejná mezera.
    .replace(/ /g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    // Prazdne radky na konci vyrabi prohlizec sam - do ulozeneho textu nepatri.
    .replace(/\n+$/, '');
}
