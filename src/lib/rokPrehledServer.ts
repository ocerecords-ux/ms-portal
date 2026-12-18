import { prisma } from '@/lib/db';
import { slovoReklamy } from '@/lib/reklamaPodleNazvu';

/**
 * KOLIK JSME TOHO ZA ROK UDĚLALI (zadání 18. 12. 2026: „potřebuju udělat
 * přehled na konec roku na poradu o tom, kolik jsme udělali audioknih a kolik
 * reklam").
 *
 * ROK SE POČÍTÁ PODLE ZAHÁJENÍ (upřesnění téhož dne: „podle začátku"), tedy
 * podle `ProjectMeta.startDate`. Projekt, který se začal natáčet v prosinci
 * a dodělal v lednu, patří do roku, ve kterém se začal.
 *
 * AUDIOKNIHA, NEBO REKLAMA SE POZNÁ Z NÁZVU ZAKÁZKY (upřesnění téhož dne:
 * „musíš to brát podle názvu") - viz lib/reklamaPodleNazvu.ts. První verze
 * přehledu se ptala na typ projektu a na zaškrtávátka firmy a napočítala
 * deset reklam za rok; u starých zakázek z Caflou tyhle údaje prostě nejsou.
 *
 * ZNAČKY JSOU TU DŮLEŽITĚJŠÍ NEŽ SOUČET (zadání téhož dne: „potřebuju ukázat
 * a vyjmenovat hlavně velké značky"), proto se u reklam i u knih vedle počtu
 * vrací i jmenný seznam firem seřazený od té, pro kterou jsme dělali nejvíc.
 *
 * PROJEKTY BEZ DATA ZAHÁJENÍ se nikam nedopočítávají a jdou stranou jako
 * vlastní číslo. Dosadit jim třeba datum založení by znamenalo tiše si
 * přimyslet rok - a na poradě se čísla čtou nahlas.
 */

/** Firma a kolik jsme pro ni ve vybraném roce udělali zakázek. */
export type Znacka = { nazev: string; pocet: number };

/** Jeden projekt ve výpisu - u reklamy i se slovem, podle kterého se poznala. */
export type RadekProjektu = { nazev: string; znacka: string; slovo: string | null };

export type RokUkazatele = {
  rok: number;
  audioknihy: number;
  reklamy: number;
  celkem: number;
  /** Firmy, pro které jsme dělali reklamu, od nejčetnější. */
  znackyReklam: Znacka[];
  /** Vydavatelé a další firmy u audioknih, od nejčetnější. */
  znackyKnih: Znacka[];
  /** Jmenný výpis reklam - ať je číslo čím doložit. */
  seznamReklam: RadekProjektu[];
  /** Jmenný výpis audioknih. */
  seznamKnih: RadekProjektu[];
};

export type PrehledRoku = {
  vybrany: RokUkazatele;
  predchozi: RokUkazatele;
  /** Roky, ve kterých něco začalo - pro přepínač nahoře, od nejnovějšího. */
  roky: number[];
  /** Projekty bez data zahájení (do žádného roku nespadly). */
  bezData: number;
};

const BEZ_FIRMY = '';

function prazdny(rok: number): RokUkazatele {
  return {
    rok,
    audioknihy: 0,
    reklamy: 0,
    celkem: 0,
    znackyReklam: [],
    znackyKnih: [],
    seznamReklam: [],
    seznamKnih: [],
  };
}

/** Mapa firem na setříděný seznam, nejčetnější nahoře. */
function seradZnacky(mapa: Map<string, number>): Znacka[] {
  const out: Znacka[] = [];
  for (const [nazev, pocet] of mapa) out.push({ nazev, pocet });
  out.sort((a, b) => b.pocet - a.pocet || a.nazev.localeCompare(b.nazev, 'cs'));
  return out;
}

function seradProjekty(radky: RadekProjektu[]): RadekProjektu[] {
  return radky.sort((a, b) => a.znacka.localeCompare(b.znacka, 'cs') || a.nazev.localeCompare(b.nazev, 'cs'));
}

type Hromadka = {
  reklamy: RadekProjektu[];
  knihy: RadekProjektu[];
  firmyReklam: Map<string, number>;
  firmyKnih: Map<string, number>;
};

function novaHromadka(): Hromadka {
  return { reklamy: [], knihy: [], firmyReklam: new Map(), firmyKnih: new Map() };
}

export async function nactiPrehledRoku(rok: number): Promise<PrehledRoku> {
  const radky = await prisma.projectMeta.findMany({
    // Řádek bez názvu není projekt, jen nosič našich atributů - viz
    // lib/projektySeznamServer.ts.
    where: { name: { not: null } },
    select: {
      name: true,
      startDate: true,
      companyName: true,
      klientName: true,
      company: { select: { name: true } },
    },
  });

  const roky = new Map<number, Hromadka>();
  let bezData = 0;

  for (const radek of radky) {
    if (!radek.startDate) {
      bezData += 1;
      continue;
    }
    const r = radek.startDate.getUTCFullYear();
    let h = roky.get(r);
    if (!h) {
      h = novaHromadka();
      roky.set(r, h);
    }

    const nazev = radek.name?.trim() ?? '';
    // Firma z karty má přednost před textem přeneseným z Caflou.
    const znacka = radek.company?.name?.trim() || radek.companyName?.trim() || radek.klientName?.trim() || BEZ_FIRMY;
    const slovo = slovoReklamy(nazev);

    if (slovo) {
      h.reklamy.push({ nazev, znacka, slovo });
      h.firmyReklam.set(znacka, (h.firmyReklam.get(znacka) ?? 0) + 1);
    } else {
      h.knihy.push({ nazev, znacka, slovo: null });
      h.firmyKnih.set(znacka, (h.firmyKnih.get(znacka) ?? 0) + 1);
    }
  }

  const slozit = (r: number): RokUkazatele => {
    const h = roky.get(r);
    if (!h) return prazdny(r);
    return {
      rok: r,
      audioknihy: h.knihy.length,
      reklamy: h.reklamy.length,
      celkem: h.knihy.length + h.reklamy.length,
      znackyReklam: seradZnacky(h.firmyReklam),
      znackyKnih: seradZnacky(h.firmyKnih),
      seznamReklam: seradProjekty(h.reklamy),
      seznamKnih: seradProjekty(h.knihy),
    };
  };

  const seznamRoku: number[] = [];
  for (const r of roky.keys()) seznamRoku.push(r);
  // Vybraný rok je v přepínači vždycky, i když v něm zatím nic nezačalo.
  if (!seznamRoku.includes(rok)) seznamRoku.push(rok);
  seznamRoku.sort((a, b) => b - a);

  return { vybrany: slozit(rok), predchozi: slozit(rok - 1), roky: seznamRoku, bezData };
}
