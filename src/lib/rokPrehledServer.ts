import { prisma } from '@/lib/db';
import { jeReklamaPodleMeta, nactiCiselnikReklam } from '@/lib/reklamniProjektServer';

/**
 * KOLIK JSME TOHO ZA ROK UDĚLALI (zadání 18. 12. 2026: „potřebuju udělat
 * přehled na konec roku na poradu o tom, kolik jsme udělali audioknih a kolik
 * reklam").
 *
 * ROK SE POČÍTÁ PODLE ZAHÁJENÍ (upřesnění téhož dne: „podle začátku"), tedy
 * podle `ProjectMeta.startDate`. Projekt, který se začal natáčet v prosinci
 * a dodělal v lednu, patří do roku, ve kterém se začal.
 *
 * AUDIOKNIHA, NEBO REKLAMA se nehádá podle názvu projektu - rozhoduje
 * `jeReklamaPodleMeta` z lib/reklamniProjekt.ts, tedy přesně to pravidlo,
 * podle kterého se projektu v celém portálu nabízejí stavy a dělá rodný list.
 * Kdyby si tenhle přehled rozhodoval po svém, ukazoval by jiná čísla než
 * zbytek portálu.
 *
 * PROJEKTY BEZ DATA ZAHÁJENÍ se nikam nedopočítávají a jdou stranou jako
 * vlastní číslo. Dosadit jim třeba datum založení by znamenalo tiše si
 * přimyslet rok - a na poradě se čísla čtou nahlas.
 */

/** Jeden řádek rozpadu po typech projektu z ceníku. */
export type RozpadTypu = { typ: string; pocet: number };

export type RokUkazatele = {
  rok: number;
  audioknihy: number;
  reklamy: number;
  celkem: number;
  /** Rozpad po typu projektu - audioknihy. */
  typyAudioknih: RozpadTypu[];
  /** Rozpad po typu projektu - reklamy. */
  typyReklam: RozpadTypu[];
};

export type PrehledRoku = {
  vybrany: RokUkazatele;
  predchozi: RokUkazatele;
  /** Roky, ve kterých něco začalo - pro přepínač nahoře, od nejnovějšího. */
  roky: number[];
  /** Projekty bez data zahájení (do žádného roku nespadly). */
  bezData: number;
};

/** Prázdný rok - ať stránka nemusí hlídat, jestli se v daném roce něco dělo. */
function prazdny(rok: number): RokUkazatele {
  return { rok, audioknihy: 0, reklamy: 0, celkem: 0, typyAudioknih: [], typyReklam: [] };
}

/** Mapa typů na setříděný seznam, nejčetnější nahoře. */
function serad(mapa: Map<string, number>): RozpadTypu[] {
  const out: RozpadTypu[] = [];
  for (const [typ, pocet] of mapa) out.push({ typ, pocet });
  out.sort((a, b) => b.pocet - a.pocet || a.typ.localeCompare(b.typ, 'cs'));
  return out;
}

type Hromadka = { audioknihy: number; reklamy: number; audio: Map<string, number>; reklama: Map<string, number> };

function novaHromadka(): Hromadka {
  return { audioknihy: 0, reklamy: 0, audio: new Map(), reklama: new Map() };
}

export async function nactiPrehledRoku(rok: number): Promise<PrehledRoku> {
  const [radky, ciselnik] = await Promise.all([
    prisma.projectMeta.findMany({
      // Řádek bez názvu není projekt, jen nosič našich atributů - viz
      // lib/projektySeznamServer.ts.
      where: { name: { not: null } },
      select: {
        projectType: true,
        startDate: true,
        company: { select: { dealsAds: true, dealsAudiobooks: true } },
      },
    }),
    nactiCiselnikReklam(),
  ]);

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

    const reklama = jeReklamaPodleMeta(radek, ciselnik);
    // Prázdný řetězec = projekt bez vyplněného typu. Popisek do rozhraní
    // dosadí stránka ze slovníku, tady by se česky natvrdo neměl co dělat.
    const typ = radek.projectType?.trim() || '';
    const kam = reklama ? h.reklama : h.audio;
    kam.set(typ, (kam.get(typ) ?? 0) + 1);
    if (reklama) h.reklamy += 1;
    else h.audioknihy += 1;
  }

  const slozit = (r: number): RokUkazatele => {
    const h = roky.get(r);
    if (!h) return prazdny(r);
    return {
      rok: r,
      audioknihy: h.audioknihy,
      reklamy: h.reklamy,
      celkem: h.audioknihy + h.reklamy,
      typyAudioknih: serad(h.audio),
      typyReklam: serad(h.reklama),
    };
  };

  const seznamRoku: number[] = [];
  for (const r of roky.keys()) seznamRoku.push(r);
  // Vybraný rok je v přepínači vždycky, i když v něm zatím nic nezačalo.
  if (!seznamRoku.includes(rok)) seznamRoku.push(rok);
  seznamRoku.sort((a, b) => b - a);

  return { vybrany: slozit(rok), predchozi: slozit(rok - 1), roky: seznamRoku, bezData };
}
