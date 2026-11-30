/**
 * ROZŠÍŘENÉ OPAKOVÁNÍ UDÁLOSTI (zadání 30. 11. 2026: „udělej v kalendáři
 * rozšířené nastavení opakované události, jak to je např. v Apple kalendáři,
 * ať jde nastavit cokoli").
 *
 * CO SE TÍM DÁ ZADAT
 *   - každý N-tý den / týden / měsíc / rok
 *   - u týdne: které dny (po, st, pá)
 *   - u měsíce: buď „15. v měsíci", nebo „druhé úterý" či „poslední pátek"
 *   - u roku: měsíc, a v něm zase den nebo pozice v týdnu
 *   - konec: nikdy, k datu, nebo po počtu výskytů
 *
 * PROČ VLASTNÍ TVAR A NE RRULE: do databáze i do formuláře se ukládá jeden
 * objekt, který se dá přečíst očima. RRULE („FREQ=MONTHLY;BYDAY=2TU") je
 * norma pro výměnu mezi kalendáři, ne pro ruční čtení v administraci -
 * a vyměňovat zatím není s kým. Převod ven se dá doplnit kdykoliv, tvar je
 * stejně bohatý.
 *
 * ČAS SE POČÍTÁ V PRAZE. Porada „každé pondělí v 9:00" je v 9:00 i po
 * přechodu na zimní čas - proto se pracuje se dny a minutami, ne s posuny
 * v milisekundách.
 */

export type Frekvence = 'DEN' | 'TYDEN' | 'MESIC' | 'ROK';

/** Jak končí řada. */
export type KonecOpakovani =
  | { typ: 'NIKDY' }
  | { typ: 'DATUM'; den: string }
  | { typ: 'POCET'; pocet: number };

export type PravidloOpakovani = {
  frekvence: Frekvence;
  /** Každý N-tý den/týden/měsíc/rok. Nejmíň 1. */
  interval: number;
  /** Dny v týdnu (0 = neděle). Jen u TYDEN; prázdné = den prvního výskytu. */
  dny: number[];
  /**
   * U MESIC a ROK: „15. v měsíci" (DEN_V_MESICI) nebo „druhé úterý"
   * (POZICE). U DEN a TYDEN se nepoužije.
   */
  rezim: 'DEN_V_MESICI' | 'POZICE';
  /** Kolikátý v měsíci: 1-4, nebo -1 jako poslední. Jen u rezimu POZICE. */
  poradi: number;
  /** Který den v týdnu u rezimu POZICE (0 = neděle). */
  denVTydnu: number;
  /** Měsíc 1-12. Jen u ROK; prázdno = měsíc prvního výskytu. */
  mesic: number | null;
  konec: KonecOpakovani;
};

export const VYCHOZI_PRAVIDLO: PravidloOpakovani = {
  frekvence: 'TYDEN',
  interval: 1,
  dny: [],
  rezim: 'DEN_V_MESICI',
  poradi: 1,
  denVTydnu: 1,
  mesic: null,
  konec: { typ: 'NIKDY' },
};

export const DNY_V_TYDNU: { hodnota: number; zkratka: string; nazev: string }[] = [
  { hodnota: 1, zkratka: 'Po', nazev: 'pondělí' },
  { hodnota: 2, zkratka: 'Út', nazev: 'úterý' },
  { hodnota: 3, zkratka: 'St', nazev: 'středa' },
  { hodnota: 4, zkratka: 'Čt', nazev: 'čtvrtek' },
  { hodnota: 5, zkratka: 'Pá', nazev: 'pátek' },
  { hodnota: 6, zkratka: 'So', nazev: 'sobota' },
  { hodnota: 0, zkratka: 'Ne', nazev: 'neděle' },
];

export const MESICE = [
  'ledna',
  'února',
  'března',
  'dubna',
  'května',
  'června',
  'července',
  'srpna',
  'září',
  'října',
  'listopadu',
  'prosince',
];

const PORADI_SLOVY: Record<number, string> = {
  1: 'první',
  2: 'druhé',
  3: 'třetí',
  4: 'čtvrté',
  [-1]: 'poslední',
};

/** Co přišlo z formuláře nebo z databáze, očištěné na použitelný tvar. */
export function ocistiPravidlo(vstup: unknown): PravidloOpakovani | null {
  if (!vstup || typeof vstup !== 'object') return null;
  const r = vstup as Record<string, unknown>;

  const frekvence = String(r.frekvence ?? '');
  if (!['DEN', 'TYDEN', 'MESIC', 'ROK'].includes(frekvence)) return null;

  const interval = Math.min(Math.max(Math.round(Number(r.interval) || 1), 1), 365);
  const dny = Array.isArray(r.dny)
    ? Array.from(new Set(r.dny.map((x) => Math.round(Number(x))).filter((x) => x >= 0 && x <= 6))).sort()
    : [];
  const rezim = r.rezim === 'POZICE' ? 'POZICE' : 'DEN_V_MESICI';
  const poradiCislo = Math.round(Number(r.poradi) || 1);
  const poradi = [1, 2, 3, 4, -1].includes(poradiCislo) ? poradiCislo : 1;
  const denVTydnuCislo = Math.round(Number(r.denVTydnu));
  const denVTydnu = denVTydnuCislo >= 0 && denVTydnuCislo <= 6 ? denVTydnuCislo : 1;
  const mesicCislo = Math.round(Number(r.mesic));
  const mesic = mesicCislo >= 1 && mesicCislo <= 12 ? mesicCislo : null;

  const k = (r.konec ?? {}) as Record<string, unknown>;
  let konec: KonecOpakovani = { typ: 'NIKDY' };
  if (k.typ === 'DATUM' && /^\d{4}-\d{2}-\d{2}$/.test(String(k.den ?? ''))) {
    konec = { typ: 'DATUM', den: String(k.den) };
  } else if (k.typ === 'POCET') {
    const pocet = Math.min(Math.max(Math.round(Number(k.pocet) || 1), 1), 1000);
    konec = { typ: 'POCET', pocet };
  }

  return { frekvence: frekvence as Frekvence, interval, dny, rezim, poradi, denVTydnu, mesic, konec };
}

/**
 * Nejbližší hodnota starého výčtu - aby stará místa v portálu (popisky,
 * podmínky „opakuje se?") fungovala i u porady s rozšířeným pravidlem.
 */
export function naStaryVycet(
  p: PravidloOpakovani,
): 'DENNE' | 'PRACOVNI_DNY' | 'TYDNE' | 'KAZDE_DVA_TYDNY' | 'MESICNE' {
  if (p.frekvence === 'DEN') return p.interval === 1 ? 'DENNE' : 'TYDNE';
  if (p.frekvence === 'TYDEN') {
    const pracovni = [1, 2, 3, 4, 5];
    if (p.interval === 1 && p.dny.length === 5 && pracovni.every((d) => p.dny.includes(d))) {
      return 'PRACOVNI_DNY';
    }
    return p.interval >= 2 ? 'KAZDE_DVA_TYDNY' : 'TYDNE';
  }
  return 'MESICNE';
}

/** „po", „po a st", „po, st a pá" - čárky a poslední spojka, jak se to říká. */
function vyjmenujDny(dny: number[]): string | null {
  const zkratky = DNY_V_TYDNU.filter((d) => dny.includes(d.hodnota)).map((d) =>
    d.zkratka.toLowerCase(),
  );
  if (zkratky.length === 0) return null;
  if (zkratky.length === 1) return zkratky[0];
  return `${zkratky.slice(0, -1).join(', ')} a ${zkratky[zkratky.length - 1]}`;
}

/** Lidsky popsané pravidlo - do shrnutí pod formulářem i do historie. */
export function popisPravidla(p: PravidloOpakovani, prvniDen?: string): string {
  const kazdy = (jednotka: string, jednotky: string, jednotek: string) => {
    if (p.interval === 1) return `každý ${jednotka}`;
    if (p.interval <= 4) return `každé ${p.interval} ${jednotky}`;
    return `každých ${p.interval} ${jednotek}`;
  };

  let zaklad = '';
  if (p.frekvence === 'DEN') {
    zaklad = kazdy('den', 'dny', 'dnů');
  } else if (p.frekvence === 'TYDEN') {
    const dny = vyjmenujDny(p.dny);
    zaklad = `${kazdy('týden', 'týdny', 'týdnů')}${dny ? ` v ${dny}` : ''}`;
  } else if (p.frekvence === 'MESIC') {
    const kdy =
      p.rezim === 'POZICE'
        ? `${PORADI_SLOVY[p.poradi] ?? 'první'} ${DNY_V_TYDNU.find((d) => d.hodnota === p.denVTydnu)?.nazev ?? 'pondělí'}`
        : prvniDen
          ? `${Number(prvniDen.split('-')[2])}.`
          : 've stejný den';
    zaklad = `${kazdy('měsíc', 'měsíce', 'měsíců')}, ${kdy}`;
  } else {
    const mesic = p.mesic ?? (prvniDen ? Number(prvniDen.split('-')[1]) : null);
    const kdy =
      p.rezim === 'POZICE'
        ? `${PORADI_SLOVY[p.poradi] ?? 'první'} ${DNY_V_TYDNU.find((d) => d.hodnota === p.denVTydnu)?.nazev ?? 'pondělí'}`
        : prvniDen
          ? `${Number(prvniDen.split('-')[2])}.`
          : 've stejný den';
    zaklad = `${kazdy('rok', 'roky', 'let')}, ${kdy}${mesic ? ` ${MESICE[mesic - 1]}` : ''}`;
  }

  if (p.konec.typ === 'DATUM') {
    const [y, m, d] = p.konec.den.split('-');
    return `${zaklad}, do ${Number(d)}. ${Number(m)}. ${y}`;
  }
  if (p.konec.typ === 'POCET') {
    return `${zaklad}, ${p.konec.pocet}×`;
  }
  return zaklad;
}

/* ------------------------------------------------------------------ *
 * POČÍTÁNÍ VÝSKYTŮ
 * ------------------------------------------------------------------ */

const DEN_MS = 24 * 3600 * 1000;

function cisloDne(den: string): number {
  const [y, m, d] = den.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DEN_MS);
}
function denZCisla(n: number): string {
  return new Date(n * DEN_MS).toISOString().slice(0, 10);
}
function denVTydnuZeDne(den: string): number {
  const [y, m, d] = den.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
/** Kolikátý je ten den svého druhu v měsíci (1. úterý, 2. úterý…). */
function poradiVMesici(den: string): number {
  const d = Number(den.split('-')[2]);
  return Math.floor((d - 1) / 7) + 1;
}
/** Je to poslední takový den v měsíci? */
function jePosledniVMesici(den: string): boolean {
  const [y, m, d] = den.split('-').map(Number);
  const dniVMesici = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d + 7 > dniVMesici;
}
/** Rozdíl v měsících mezi dvěma dny. */
function rozdilMesicu(od: string, do_: string): number {
  const [y1, m1] = od.split('-').map(Number);
  const [y2, m2] = do_.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

/**
 * Sedí den na pravidlo? `prvni` je den prvního výskytu - od něj se počítají
 * intervaly a z něj se bere den v měsíci, když si ho uživatel nevybral.
 */
export function denSediNaPravidlo(p: PravidloOpakovani, prvni: string, den: string): boolean {
  if (den < prvni) return false;

  if (p.frekvence === 'DEN') {
    return (cisloDne(den) - cisloDne(prvni)) % p.interval === 0;
  }

  if (p.frekvence === 'TYDEN') {
    const dny = p.dny.length ? p.dny : [denVTydnuZeDne(prvni)];
    if (!dny.includes(denVTydnuZeDne(den))) return false;
    // Týdny se počítají od pondělí týdne prvního výskytu, ne po sedmi dnech
    // od data - jinak by „každý druhý týden po, st" přeskakovalo napůl.
    const pondeliPrvniho = cisloDne(prvni) - ((denVTydnuZeDne(prvni) + 6) % 7);
    const pondeliDne = cisloDne(den) - ((denVTydnuZeDne(den) + 6) % 7);
    const tydnu = Math.round((pondeliDne - pondeliPrvniho) / 7);
    return tydnu >= 0 && tydnu % p.interval === 0;
  }

  if (p.frekvence === 'MESIC') {
    if (rozdilMesicu(prvni, den) % p.interval !== 0) return false;
    if (p.rezim === 'POZICE') {
      if (denVTydnuZeDne(den) !== p.denVTydnu) return false;
      return p.poradi === -1 ? jePosledniVMesici(den) : poradiVMesici(den) === p.poradi;
    }
    // Měsíc bez toho dne (31. v dubnu) se přeskočí - jako v Apple kalendáři.
    return Number(den.split('-')[2]) === Number(prvni.split('-')[2]);
  }

  // ROK
  const mesic = p.mesic ?? Number(prvni.split('-')[1]);
  if (Number(den.split('-')[1]) !== mesic) return false;
  if ((Number(den.split('-')[0]) - Number(prvni.split('-')[0])) % p.interval !== 0) return false;
  if (p.rezim === 'POZICE') {
    if (denVTydnuZeDne(den) !== p.denVTydnu) return false;
    return p.poradi === -1 ? jePosledniVMesici(den) : poradiVMesici(den) === p.poradi;
  }
  return Number(den.split('-')[2]) === Number(prvni.split('-')[2]);
}

/**
 * Dny, které pravidlo zasáhne v rozsahu [odDne, doDne] (včetně).
 *
 * KONEC PO POČTU VÝSKYTŮ se počítá od prvního dne, ne od začátku rozsahu -
 * „deset porad" musí být deset i tehdy, když se kouká na listopad. Proto se
 * při takovém konci projde řada od začátku; strop PRUCHOD_MAX hlídá, aby to
 * neběželo donekonečna u pravidla, které nikdy nesedí.
 */
const PRUCHOD_MAX = 4000;

export function dnyPodlePravidla(
  p: PravidloOpakovani,
  prvniDen: string,
  odDne: string,
  doDne: string,
  vynechano: string[] = [],
): string[] {
  const zacatek = Math.max(cisloDne(prvniDen), cisloDne(odDne));
  let konecCislo = cisloDne(doDne);
  if (p.konec.typ === 'DATUM') konecCislo = Math.min(konecCislo, cisloDne(p.konec.den));

  // Konec po počtu výskytů - najdeme, kterým dnem řada končí.
  if (p.konec.typ === 'POCET') {
    let nalezeno = 0;
    let posledni: number | null = null;
    for (let n = cisloDne(prvniDen), i = 0; i < PRUCHOD_MAX && nalezeno < p.konec.pocet; n++, i++) {
      const den = denZCisla(n);
      if (!denSediNaPravidlo(p, prvniDen, den)) continue;
      nalezeno += 1;
      posledni = n;
    }
    if (posledni === null) return [];
    konecCislo = Math.min(konecCislo, posledni);
  }

  const vysledek: string[] = [];
  for (let n = zacatek; n <= konecCislo; n++) {
    const den = denZCisla(n);
    if (!denSediNaPravidlo(p, prvniDen, den)) continue;
    if (vynechano.includes(den)) continue;
    vysledek.push(den);
  }
  return vysledek;
}
