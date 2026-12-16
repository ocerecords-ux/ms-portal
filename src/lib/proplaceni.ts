/**
 * ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU FAKTURY (zadání 16. 12. 2026: „ještě bych
 * nastavil, že si můžou třikrát za rok požádat zvukaři o okamžité proplacení
 * faktury nebo její část").
 *
 * JEDNO MÍSTO PRO PRAVIDLO. Kolik žádostí člověku v roce zbývá, počítá
 * `zbyvaZadosti()` - ptá se na to obrazovka Výkazů (aby to člověk viděl
 * dopředu) i routa, která žádost zakládá (aby to nešlo obejít odesláním
 * formuláře dvakrát). Kdyby to bylo napsané dvakrát, rozejde se to.
 */

import { prisma } from '@/lib/db';

/**
 * TŘI ZA KALENDÁŘNÍ ROK. Rok, ne „posledních dvanáct měsíců": lidé počítají
 * v rocích a na přelomu prosince je tak jasné, že se počítadlo nuluje.
 *
 * Je to číslo na jednom místě schválně - kdyby se mělo měnit, mění se tady
 * (a dá se z něj snadno udělat nastavení, až to bude potřeba).
 */
export const ZADOSTI_ZA_ROK = 3;

/**
 * Co pokus spotřebuje: všechno kromě zamítnutí. Píše se to jako „není
 * zamítnutá" schválně - kdyby přibyl další stav (třeba zrušeno žadatelem),
 * musí se k němu rozhodnout vědomě, ne aby tiše propadl mezi počítané.
 */
const NEPOCITA_SE = 'ZAMITNUTO';

export type PrehledZadosti = {
  /** Kolik pokusů už letos padlo (čekající + schválené). */
  pouzito: number;
  /** Kolik jich zbývá. Nikdy záporné. */
  zbyva: number;
  rok: number;
};

/** Od kdy do kdy běží kalendářní rok, do kterého datum patří. */
export function rozsahRoku(kdy: Date): { od: Date; do: Date; rok: number } {
  const rok = kdy.getFullYear();
  return { od: new Date(rok, 0, 1), do: new Date(rok + 1, 0, 1), rok };
}

/**
 * Kolik žádostí člověku letos zbývá. Když se dotaz nepovede, vrací se
 * nula zbývajících: raději ať tlačítko zmizí, než aby se založila čtvrtá.
 */
export async function zbyvaZadosti(userId: string, ted = new Date()): Promise<PrehledZadosti> {
  const { od, do: doKdy, rok } = rozsahRoku(ted);
  const pouzito = await prisma.zadostOProplaceni
    .count({
      where: {
        userId,
        NOT: { stav: NEPOCITA_SE },
        podanoAt: { gte: od, lt: doKdy },
      },
    })
    .catch(() => ZADOSTI_ZA_ROK);

  return { pouzito, zbyva: Math.max(0, ZADOSTI_ZA_ROK - pouzito), rok };
}

/**
 * KOLIK JEŠTĚ ZBÝVÁ ZAPLATIT. Žádat o víc, než kolik na faktuře zbývá,
 * nedává smysl - a o nulu taky ne. Počítá se z celkové částky s DPH
 * a toho, co už odešlo; stejně jako ve Výkazech.
 */
export function castkaVPoradku(zadano: number, zbyvaNaFakture: number): boolean {
  return Number.isInteger(zadano) && zadano > 0 && zadano <= zbyvaNaFakture;
}
