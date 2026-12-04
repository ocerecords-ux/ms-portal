/**
 * SVG CESTA → PDF (4. 12. 2026).
 *
 * Portál má ikony jako SVG kresby (lib/ikonyTypu.tsx) a doklady si kreslí
 * vlastním písátkem (lib/pdf/kreslitko.ts). Aby se licence objevily i na
 * vytištěné nabídce, musí se tvar ikony přeložit do příkazů, kterým rozumí
 * PDF. Obrázkem to nejde: ikony jsou kresby, ne soubory, a vznikají v kódu.
 *
 * CO TO UMÍ: M, L, H, V, C, S, A, Z - velké i malé. Přesně to, co se
 * v ikonách vyskytuje; na nic jiného se v nich nenarazí a vymýšlet dopředu
 * celý SVG standard by bylo k ničemu.
 *
 * PDF neumí oblouk. Každé „A" se proto rozloží na kubické křivky - oblouk
 * se dělí po čtvrtkruzích a každá čtvrtka se nahradí křivkou, která se od ní
 * liší o zlomek bodu. V sedmnácti bodech velikosti ikony to není poznat.
 *
 * Souřadnice zůstávají v SVG mřížce (0-24, y dolů). Posunutí a zvětšení
 * řeší až kreslítko transformací, takže převod je čistě tvarová záležitost
 * a dá se spočítat bez PDF i bez prohlížeče.
 */

/** Zaokrouhlení na tři desetiny - víc PDF nepotřebuje a soubor je menší. */
function c(hodnota: number): string {
  return (Math.round(hodnota * 1000) / 1000).toString();
}

type Stav = {
  /** Kde teď jsme. */
  x: number;
  y: number;
  /** Začátek aktuálního podtahu - sem se vrací „Z". */
  zacatekX: number;
  zacatekY: number;
  /** Druhý řídicí bod poslední křivky - z něj se zrcadlí „S". */
  rizeniX: number | null;
  rizeniY: number | null;
};

/**
 * Oblouk na kubické křivky. Postup podle přílohy F specifikace SVG: ze
 * zadaného konce a poloměrů se dopočítá střed, z něj úhly a ty se rozdělí
 * na úseky po nejvýš 90°.
 */
function obloukNaKrivky(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  otoceniStupne: number,
  velkyOblouk: boolean,
  poSmeru: boolean,
  x2: number,
  y2: number,
): string[] {
  // Nulový poloměr není oblouk, ale úsečka.
  if (rx === 0 || ry === 0) return [`${c(x2)} ${c(y2)} l`];

  const fi = (otoceniStupne * Math.PI) / 180;
  const cosF = Math.cos(fi);
  const sinF = Math.sin(fi);

  // Do soustavy, kde je elipsa kružnicí.
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1c = cosF * dx + sinF * dy;
  const y1c = -sinF * dx + cosF * dy;

  let polomerX = Math.abs(rx);
  let polomerY = Math.abs(ry);
  // Příliš malé poloměry se podle specifikace nafouknou, ať konec dosáhne.
  const kontrola = (x1c * x1c) / (polomerX * polomerX) + (y1c * y1c) / (polomerY * polomerY);
  if (kontrola > 1) {
    const oprava = Math.sqrt(kontrola);
    polomerX *= oprava;
    polomerY *= oprava;
  }

  const jmenovatel = polomerX * polomerX * y1c * y1c + polomerY * polomerY * x1c * x1c;
  const citatel = polomerX * polomerX * polomerY * polomerY - jmenovatel;
  const podil = Math.sqrt(Math.max(0, citatel / jmenovatel)) * (velkyOblouk === poSmeru ? -1 : 1);

  const stredXc = (podil * polomerX * y1c) / polomerY;
  const stredYc = (-podil * polomerY * x1c) / polomerX;
  const stredX = cosF * stredXc - sinF * stredYc + (x1 + x2) / 2;
  const stredY = sinF * stredXc + cosF * stredYc + (y1 + y2) / 2;

  const uhel = (ux: number, uy: number, vx: number, vy: number) => {
    const delka = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
    const kosinus = delka === 0 ? 1 : Math.min(1, Math.max(-1, (ux * vx + uy * vy) / delka));
    return (ux * vy - uy * vx < 0 ? -1 : 1) * Math.acos(kosinus);
  };

  const zacatek = uhel(1, 0, (x1c - stredXc) / polomerX, (y1c - stredYc) / polomerY);
  let rozsah = uhel(
    (x1c - stredXc) / polomerX,
    (y1c - stredYc) / polomerY,
    (-x1c - stredXc) / polomerX,
    (-y1c - stredYc) / polomerY,
  );
  if (!poSmeru && rozsah > 0) rozsah -= 2 * Math.PI;
  if (poSmeru && rozsah < 0) rozsah += 2 * Math.PI;

  const useku = Math.max(1, Math.ceil(Math.abs(rozsah / (Math.PI / 2))));
  const krok = rozsah / useku;
  // Délka řídicích ramen, aby křivka seděla na kružnici - standardní vzorec.
  const rameno = (4 / 3) * Math.tan(krok / 4);

  const prikazy: string[] = [];
  let uhelOd = zacatek;
  for (let i = 0; i < useku; i += 1) {
    const uhelDo = uhelOd + krok;
    const cos1 = Math.cos(uhelOd);
    const sin1 = Math.sin(uhelOd);
    const cos2 = Math.cos(uhelDo);
    const sin2 = Math.sin(uhelDo);

    const bod = (uhelBodu: number) => {
      const bx = polomerX * Math.cos(uhelBodu);
      const by = polomerY * Math.sin(uhelBodu);
      return [cosF * bx - sinF * by + stredX, sinF * bx + cosF * by + stredY] as const;
    };
    const smer = (cosU: number, sinU: number) => {
      const bx = -polomerX * sinU;
      const by = polomerY * cosU;
      return [cosF * bx - sinF * by, sinF * bx + cosF * by] as const;
    };

    const [odX, odY] = bod(uhelOd);
    const [doX, doY] = bod(uhelDo);
    const [smerOdX, smerOdY] = smer(cos1, sin1);
    const [smerDoX, smerDoY] = smer(cos2, sin2);

    prikazy.push(
      `${c(odX + rameno * smerOdX)} ${c(odY + rameno * smerOdY)} ` +
        `${c(doX - rameno * smerDoX)} ${c(doY - rameno * smerDoY)} ` +
        `${c(doX)} ${c(doY)} c`,
    );
    uhelOd = uhelDo;
  }
  return prikazy;
}

/** Čísla z kousku cesty - zvládne „10-5", „1.5.5" i oddělení čárkou. */
function cisla(text: string): number[] {
  const nalezy = text.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  return nalezy ? nalezy.map(Number) : [];
}

/**
 * Přeloží `d` z SVG na příkazy PDF. Vrací je jako jeden řetězec; kreslítko
 * ho jen obalí transformací a tahem.
 */
export function cestaDoPdf(d: string): string {
  const useky = d.match(/[MmLlHhVvCcSsAaZz][^MmLlHhVvCcSsAaZz]*/g);
  if (!useky) return '';

  const stav: Stav = { x: 0, y: 0, zacatekX: 0, zacatekY: 0, rizeniX: null, rizeniY: null };
  const ven: string[] = [];

  for (const usek of useky) {
    const prikaz = usek[0];
    const maly = prikaz === prikaz.toLowerCase();
    const h = cisla(usek.slice(1));
    const posunX = () => (maly ? stav.x : 0);
    const posunY = () => (maly ? stav.y : 0);

    switch (prikaz.toUpperCase()) {
      case 'M': {
        for (let i = 0; i + 1 < h.length; i += 2) {
          const x = h[i] + posunX();
          const y = h[i + 1] + posunY();
          // Druhá a další dvojice za „M" je podle normy už „L".
          ven.push(`${c(x)} ${c(y)} ${i === 0 ? 'm' : 'l'}`);
          stav.x = x;
          stav.y = y;
          if (i === 0) {
            stav.zacatekX = x;
            stav.zacatekY = y;
          }
        }
        stav.rizeniX = null;
        stav.rizeniY = null;
        break;
      }
      case 'L': {
        for (let i = 0; i + 1 < h.length; i += 2) {
          const x = h[i] + posunX();
          const y = h[i + 1] + posunY();
          ven.push(`${c(x)} ${c(y)} l`);
          stav.x = x;
          stav.y = y;
        }
        stav.rizeniX = null;
        stav.rizeniY = null;
        break;
      }
      case 'H': {
        for (const hodnota of h) {
          const x = hodnota + (maly ? stav.x : 0);
          ven.push(`${c(x)} ${c(stav.y)} l`);
          stav.x = x;
        }
        stav.rizeniX = null;
        stav.rizeniY = null;
        break;
      }
      case 'V': {
        for (const hodnota of h) {
          const y = hodnota + (maly ? stav.y : 0);
          ven.push(`${c(stav.x)} ${c(y)} l`);
          stav.y = y;
        }
        stav.rizeniX = null;
        stav.rizeniY = null;
        break;
      }
      case 'C': {
        for (let i = 0; i + 5 < h.length; i += 6) {
          const x1 = h[i] + posunX();
          const y1 = h[i + 1] + posunY();
          const x2 = h[i + 2] + posunX();
          const y2 = h[i + 3] + posunY();
          const x = h[i + 4] + posunX();
          const y = h[i + 5] + posunY();
          ven.push(`${c(x1)} ${c(y1)} ${c(x2)} ${c(y2)} ${c(x)} ${c(y)} c`);
          stav.x = x;
          stav.y = y;
          stav.rizeniX = x2;
          stav.rizeniY = y2;
        }
        break;
      }
      case 'S': {
        for (let i = 0; i + 3 < h.length; i += 4) {
          // První řídicí bod je zrcadlo toho minulého - v tom je „S".
          const x1 = stav.rizeniX === null ? stav.x : 2 * stav.x - stav.rizeniX;
          const y1 = stav.rizeniY === null ? stav.y : 2 * stav.y - stav.rizeniY;
          const x2 = h[i] + posunX();
          const y2 = h[i + 1] + posunY();
          const x = h[i + 2] + posunX();
          const y = h[i + 3] + posunY();
          ven.push(`${c(x1)} ${c(y1)} ${c(x2)} ${c(y2)} ${c(x)} ${c(y)} c`);
          stav.x = x;
          stav.y = y;
          stav.rizeniX = x2;
          stav.rizeniY = y2;
        }
        break;
      }
      case 'A': {
        for (let i = 0; i + 6 < h.length; i += 7) {
          const x = h[i + 5] + posunX();
          const y = h[i + 6] + posunY();
          ven.push(
            ...obloukNaKrivky(stav.x, stav.y, h[i], h[i + 1], h[i + 2], h[i + 3] !== 0, h[i + 4] !== 0, x, y),
          );
          stav.x = x;
          stav.y = y;
        }
        stav.rizeniX = null;
        stav.rizeniY = null;
        break;
      }
      case 'Z': {
        ven.push('h');
        stav.x = stav.zacatekX;
        stav.y = stav.zacatekY;
        stav.rizeniX = null;
        stav.rizeniY = null;
        break;
      }
      default:
        break;
    }
  }

  return ven.join(' ');
}

/** Kružnice - PDF ji neumí, čtyři křivky ji nahradí. */
export function kruznaceDoPdf(cx: number, cy: number, r: number): string {
  const k = r * 0.5522847498;
  return (
    `${c(cx + r)} ${c(cy)} m ` +
    `${c(cx + r)} ${c(cy + k)} ${c(cx + k)} ${c(cy + r)} ${c(cx)} ${c(cy + r)} c ` +
    `${c(cx - k)} ${c(cy + r)} ${c(cx - r)} ${c(cy + k)} ${c(cx - r)} ${c(cy)} c ` +
    `${c(cx - r)} ${c(cy - k)} ${c(cx - k)} ${c(cy - r)} ${c(cx)} ${c(cy - r)} c ` +
    `${c(cx + k)} ${c(cy - r)} ${c(cx + r)} ${c(cy - k)} ${c(cx + r)} ${c(cy)} c h`
  );
}

/** Obdélník, případně se zakulacenými rohy. */
export function obdelnikDoPdf(x: number, y: number, w: number, v: number, r = 0): string {
  const polomer = Math.min(r, w / 2, v / 2);
  if (polomer <= 0) return `${c(x)} ${c(y)} ${c(w)} ${c(v)} re`;
  const k = polomer * 0.5522847498;
  return (
    `${c(x + polomer)} ${c(y)} m ` +
    `${c(x + w - polomer)} ${c(y)} l ` +
    `${c(x + w - polomer + k)} ${c(y)} ${c(x + w)} ${c(y + polomer - k)} ${c(x + w)} ${c(y + polomer)} c ` +
    `${c(x + w)} ${c(y + v - polomer)} l ` +
    `${c(x + w)} ${c(y + v - polomer + k)} ${c(x + w - polomer + k)} ${c(y + v)} ${c(x + w - polomer)} ${c(y + v)} c ` +
    `${c(x + polomer)} ${c(y + v)} l ` +
    `${c(x + polomer - k)} ${c(y + v)} ${c(x)} ${c(y + v - polomer + k)} ${c(x)} ${c(y + v - polomer)} c ` +
    `${c(x)} ${c(y + polomer)} l ` +
    `${c(x)} ${c(y + polomer - k)} ${c(x + polomer - k)} ${c(y)} ${c(x + polomer)} ${c(y)} c h`
  );
}
