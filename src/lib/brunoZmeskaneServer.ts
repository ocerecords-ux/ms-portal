import { prisma } from '@/lib/db';
import { brunoZpracujZpravu, jeBrunoNastaveny } from '@/lib/brunoServer';
import { BRUNO_EMAIL } from '@/lib/brunoUcet';

/**
 * DOBÍRÁNÍ ZMEŠKANÝCH ZPRÁV (oprava 7. 12. 2026: „Bruno nám nějak spí").
 *
 * PROČ TO VZNIKLO. Bruna budil výhradně prohlížeč odesílatele: zpráva se
 * uložila, odpověď se vrátila hned a hned potom šel z prohlížeče druhý dotaz
 * na `/api/bruno/zprava`. Dokud ten dotaz doběhl, fungovalo to. Jenže
 * nedoběhne pokaždé — zavřené víko, přepnutá aplikace na telefonu, výpadek
 * sítě, a na Vercelu i odpojený klient, po kterém se funkce ukončí. Taková
 * zpráva pak Brunovi nepřišla pod ruku NIKDY a nikde se to neukázalo: jeho
 * mlčení vypadá stejně jako rozhodnutí mlčet. Odtud „Bruno nezapsal dotočeno
 * u Kataríny, i když to tam Richard napsal".
 *
 * JAK TO FUNGUJE TEĎ. Každá zpráva, kterou si Bruno vezme, dostane razítko
 * `Message.brunoAt`. Tahle úloha po pěti minutách najde zprávy, které žádné
 * nemají, a pustí na ně tutéž funkci jako prohlížeč. Prohlížeč tím pádem
 * zůstává jen zrychlením: když doběhne, Bruno odpoví do vteřin; když ne,
 * ozve se o pár minut později. Nikdy to ale nezůstane nenačatě.
 *
 * OKNO, NE CELÁ HISTORIE. Bere se jen posledních pár hodin. Bez toho by se
 * po nasazení Bruno probral nad celým archivem chatu a začal odpovídat na
 * měsíc staré zprávy. Starší zpráva bez razítka tedy neznamená nic a zůstane
 * bez razítka napořád.
 *
 * MINUTA ODSTUPU. Čerstvou zprávu nechává prohlížeči - jinak by si ji úloha
 * vzala pod rukama a Bruno by odpověděl se zpožděním i tam, kde fungoval.
 */

/** Jak daleko zpátky se dobírá. Starší zprávy už jsou pod vodou. */
const OKNO_HODIN = 6;
/** Co je čerstvější, patří ještě prohlížeči. */
const ODSTUP_VTERIN = 90;
/** Strop na jeden běh - ať se úloha vejde do svého času. */
const STROP = 8;

export type VysledekDobirky = {
  nalezeno: number;
  zpracovano: number;
  stavy: Record<string, number>;
};

export async function doberZmeskaneZpravy(): Promise<VysledekDobirky> {
  const prazdno: VysledekDobirky = { nalezeno: 0, zpracovano: 0, stavy: {} };
  if (!jeBrunoNastaveny()) return prazdno;

  const ted = Date.now();
  const bruno = await prisma.user
    .findUnique({ where: { email: BRUNO_EMAIL }, select: { id: true } })
    .catch(() => null);

  const zpravy = await prisma.message
    .findMany({
      where: {
        brunoAt: null,
        createdAt: {
          gte: new Date(ted - OKNO_HODIN * 3_600_000),
          lte: new Date(ted - ODSTUP_VTERIN * 1000),
        },
        // Na vlastní zprávy nereaguje - stejně jako v brunoZpracujZpravu.
        ...(bruno ? { userId: { not: bruno.id } } : {}),
      },
      // Odpředu: odpovědi na sebe navazují a Bruno se v nich orientuje podle
      // pořadí (ptá se „u koho?" a čte odpověď o zprávu dál).
      orderBy: { createdAt: 'asc' },
      take: STROP,
      select: { id: true },
    })
    .catch((err) => {
      console.error('Bruno: zmeškané zprávy se nepodařilo načíst:', err);
      return [] as { id: string }[];
    });

  const vysledek: VysledekDobirky = { nalezeno: zpravy.length, zpracovano: 0, stavy: {} };

  /*
   * Po jedné, ne naráz. Bruno se u každé zprávy ptá modelu a bere si k tomu
   * posledních 24 zpráv kanálu - kdyby jely souběžně, mohl by na druhou
   * odpovídat dřív, než zapsal tu první.
   */
  for (const z of zpravy) {
    const v = await brunoZpracujZpravu(z.id).catch((err) => {
      console.error('Bruno: zmeškaná zpráva selhala:', err);
      return null;
    });
    vysledek.zpracovano += 1;
    const stav = v?.stav ?? 'chyba';
    vysledek.stavy[stav] = (vysledek.stavy[stav] ?? 0) + 1;
  }

  return vysledek;
}
