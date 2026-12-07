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
    .catch((err: unknown) => {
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
    const v = await brunoZpracujZpravu(z.id).catch((err: unknown) => {
      console.error('Bruno: zmeškaná zpráva selhala:', err);
      return null;
    });
    vysledek.zpracovano += 1;
    const stav = v?.stav ?? 'chyba';
    vysledek.stavy[stav] = (vysledek.stavy[stav] ?? 0) + 1;
  }

  return vysledek;
}

/**
 * ZPĚTNÉ DOBRÁNÍ (7. 12. 2026: „a proč to Bruno teda zpětně nezapíše teď?").
 *
 * Při nasazení opravy dostaly razítko všechny existující zprávy - jinak by se
 * Bruno probral nad celým archivem. Jenže právě mezi nimi jsou ty, které mu
 * tehdy utekly: zapsané strany a „dotočeno", které nikdo nepřeklepl do karty.
 * Tohle je projde znovu.
 *
 * MLČKY. Zapisuje se do karty projektu, do kanálu se nepíše nic. Vracet se
 * týden starou zprávou s dotazem „u koho je to dotočeno?" by byl jen zmatek
 * a lidi by to četli jako poruchu. Co si Bruno není jistý, nechá být.
 *
 * JEN KANÁLY PROJEKTŮ. Soukromé rozhovory a skupiny jsou povídání, ne údaje -
 * tam není co dobírat.
 *
 * OPAKOVÁNÍ NEVADÍ. Tatáž strana po sobě nezaloží druhý záznam a komu už
 * fajfka svítí, tomu se nic nepřepíše.
 */
export type VysledekDobrani = {
  nalezeno: number;
  zpracovano: number;
  stavy: Record<string, number>;
};

export async function doberZpetne(vstup: {
  /** Jak daleko zpátky jít. */
  dny: number;
  /** Strop na jeden běh - zprávy se posuzují po jedné a každá je dotaz na model. */
  strop?: number;
  /** Přeskočit prvních N - pro dobrání po dávkách. */
  preskocit?: number;
}): Promise<VysledekDobrani> {
  const prazdno: VysledekDobrani = { nalezeno: 0, zpracovano: 0, stavy: {} };
  if (!jeBrunoNastaveny()) return prazdno;

  const bruno = await prisma.user
    .findUnique({ where: { email: BRUNO_EMAIL }, select: { id: true } })
    .catch(() => null);

  const zpravy = await prisma.message
    .findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - Math.max(1, vstup.dny) * 86_400_000) },
        conversation: { is: { kind: 'PROJEKT' } },
        ...(bruno ? { userId: { not: bruno.id } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      skip: Math.max(0, vstup.preskocit ?? 0),
      take: Math.min(60, Math.max(1, vstup.strop ?? 30)),
      select: { id: true },
    })
    .catch((err: unknown) => {
      console.error('Bruno: zpětné dobrání se nepodařilo načíst:', err);
      return [] as { id: string }[];
    });

  const vysledek: VysledekDobrani = { nalezeno: zpravy.length, zpracovano: 0, stavy: {} };
  for (const z of zpravy) {
    const v = await brunoZpracujZpravu(z.id, { tiche: true, znovu: true }).catch((err: unknown) => {
      console.error('Bruno: zpětné dobrání zprávy selhalo:', err);
      return null;
    });
    vysledek.zpracovano += 1;
    const stav = v?.stav ?? 'chyba';
    vysledek.stavy[stav] = (vysledek.stavy[stav] ?? 0) + 1;
  }
  return vysledek;
}
