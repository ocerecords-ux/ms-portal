import { prisma } from '@/lib/db';
import { upravNazevTracku } from '@/lib/tracklist';
import { zvonecekONovemTracklistu } from '@/lib/tracklistZvonecekServer';
import type { Track } from '@/lib/tracklist';

/**
 * TRACKLIST AUDIOKNIHY (zadání 15. 10. 2026: „vytvoř v detailu každého
 * projektu, který je audiokniha, ještě záložku tracklist. Tam bude seznam
 * tracků editovatelný" → „pořadové číslo, název tracku, název kapitoly"
 * → „01, 02, 03").
 *
 * TŘI SLOUPCE, PROTOŽE JSOU TO TŘI RŮZNÉ VĚCI:
 *  - POŘADOVÉ ČÍSLO se nezadává, dopočítá se z pořadí v seznamu a píše se
 *    vždy dvojmístně (01, 02, 03) - stejně jako na začátku názvů souborů.
 *  - NÁZEV TRACKU je jméno samotné stopy / souboru.
 *  - NÁZEV KAPITOLY je, jak se kapitola jmenuje ve výchozí knize. Nemusí
 *    být - ne každá kniha pojmenované kapitoly má, a tehdy se do tagu
 *    title dává název tracku, jen s diakritikou.
 *
 * NIC SE ODNIKUD NENAČÍTÁ (upřesnění 15. 10. 2026: „nechci nikde načítat
 * tracklist"). Tracklist je PŘEDPIS, podle kterého se stopy teprve pojmenují,
 * ne soupis toho, co na Disku leží. Zakládá se naráz z vlastního vzoru.
 */

export type { Track } from '@/lib/tracklist';
export { cisloTracku } from '@/lib/tracklist';

/**
 * SMÍ SE U TOHOHLE PROJEKTU TRACKLIST GENEROVAT Z TEXTU? (zadání
 * 30. 10. 2026: „ale takto jen u Audiotéky"). Rozhoduje PŘÍZNAK U FIRMY, ne
 * název firmy v kódu - viz Company.tracklistZTextu a lib/tracklistZTextu.ts.
 */
export async function generovaniZTextuPovoleno(caflouProjectId: string): Promise<boolean> {
  const meta = await prisma.projectMeta
    .findUnique({
      where: { caflouProjectId },
      select: { company: { select: { tracklistZTextu: true } } },
    })
    .catch(() => null);
  return meta?.company?.tracklistZTextu === true;
}

/**
 * PATŘÍ „Cast X" I DO NÁZVU STOPY? (připomínka Petera Dratvy 16. 12. 2026:
 * „pri Albatrose nesmie po rozdelení tracku vkladať názvy častí (Cast 1,
 * Cast 2 a pod.) do názvov trackov. Len do názvov kapitol - to robí
 * správne.")
 *
 * Do názvu kapitoly se část píše vždycky, tam dělení patří. Do názvu STOPY
 * si ji přáli zvukaři (Richard Hanula a Tomáš Ilavský, 12. a 17. 11. 2026),
 * protože se název stopy lepí do markeru v Cubase a dopisovali ji ručně.
 * U Albatrosu se ale název stopy rovná jménu souboru a část v něm být nesmí.
 *
 * Rozhoduje PŘÍZNAK U KARTY FIRMY, ne název firmy v kódu - viz
 * Company.castDoNazvuStopy. Výchozí je `true`: tak se portál choval dosud.
 */
export async function castPatriDoNazvuStopy(caflouProjectId: string): Promise<boolean> {
  const meta = await prisma.projectMeta
    .findUnique({
      where: { caflouProjectId },
      select: { company: { select: { castDoNazvuStopy: true } } },
    })
    .catch(() => null);
  // Projekt bez klienta se chová jako dosud.
  return meta?.company?.castDoNazvuStopy !== false;
}

export async function nactiTracklist(caflouProjectId: string): Promise<Track[]> {
  const radky = await prisma.trackProjektu
    .findMany({ where: { caflouProjectId }, orderBy: { poradi: 'asc' } })
    .catch(() => [] as { poradi: number; nazevTracku: string; nazevKapitoly: string }[]);
  return radky.map((r) => ({
    poradi: r.poradi,
    nazevTracku: r.nazevTracku ?? '',
    nazevKapitoly: r.nazevKapitoly ?? '',
  }));
}


/**
 * SMÍ TENHLE KLIENT K TRACKLISTU? (zadání 19. 11. 2026: „a pak by se k němu
 * měli dostat i v portálu").
 *
 * Dvě podmínky zároveň: firma to má na kartě zapnuté (Company.tracklistOdKlienta)
 * a zakázka té firmě opravdu patří. Firma se porovnává stejně jako v přehledu
 * zakázek - projekty z Caflou vazbu na firmu nemají, jen její jméno textem.
 */
export async function klientSmiTracklist(
  caflouProjectId: string,
  companyId: string | null | undefined,
): Promise<boolean> {
  if (!companyId) return false;
  const [firma, meta] = await Promise.all([
    prisma.company
      .findUnique({ where: { id: companyId }, select: { name: true, tracklistOdKlienta: true } })
      .catch(() => null),
    prisma.projectMeta
      .findUnique({ where: { caflouProjectId }, select: { companyId: true, companyName: true } })
      .catch(() => null),
  ]);
  const smiFirma = (firma as { name: string; tracklistOdKlienta: boolean } | null);
  if (!smiFirma?.tracklistOdKlienta) return false;
  const kdo = meta as { companyId: string | null; companyName: string | null } | null;
  if (!kdo) return false;
  if (kdo.companyId) return kdo.companyId === companyId;
  return (
    Boolean(kdo.companyName) &&
    kdo.companyName!.trim().toLowerCase() === smiFirma.name.trim().toLowerCase()
  );
}

/**
 * ULOŽÍ CELÝ TRACKLIST NARÁZ. Jedno místo pro obě cesty, kterými teď seznam
 * přichází - z karty projektu od nás i od klienta (z odkazu v mailu nebo
 * z jeho přehledu zakázek). Pravidlo o tvaru názvu stopy je tím pádem jedno,
 * ne tři kopie.
 */
export async function ulozTracklist(
  caflouProjectId: string,
  tracky: { nazevTracku: string; nazevKapitoly: string }[],
  /**
   * Uložil to KLIENT (19. 11. 2026)? Pak se při prvním přírůstku rozezvoní
   * zvonek těm, kdo to mají na kartě - viz lib/tracklistZvonecekServer.ts.
   * Naše vlastní ukládání nezvoní.
   */
  odKlienta?: { jmeno: string | null },
): Promise<Track[]> {
  const sMezerami = await generovaniZTextuPovoleno(caflouProjectId);
  // Kolik stop tu bylo PŘED uložením - podle toho se pozná přírůstek.
  const predtim = odKlienta
    ? await prisma.trackProjektu.count({ where: { caflouProjectId } }).catch(() => 0)
    : 0;
  const radky = tracky
    .map((t) => ({
      nazevTracku: upravNazevTracku(t.nazevTracku, sMezerami),
      nazevKapitoly: t.nazevKapitoly.trim(),
    }))
    // Úplně prázdné řádky se zahazují; stačí ale vyplněný jeden ze dvou názvů.
    .filter((t) => t.nazevTracku || t.nazevKapitoly);

  // Celý seznam naráz: staré pryč, nové podle pořadí v poli. Jedna transakce,
  // takže v půlce uložení nikdo neuvidí poloviční tracklist.
  await prisma.$transaction([
    prisma.trackProjektu.deleteMany({ where: { caflouProjectId } }),
    prisma.trackProjektu.createMany({
      data: radky.map((t, i) => ({ caflouProjectId, poradi: i + 1, ...t })),
    }),
  ]);

  /**
   * ZVONEK JEN PŘI PŘÍRŮSTKU. Editor ukládá sám po vteřině ticha, takže
   * zvonit při každém zápisu by zvonek utopilo. Cinkne se proto jen tehdy,
   * když tracklist u projektu VZNIKNE - do té chvíle tam žádné stopy nebyly.
   */
  if (odKlienta && predtim === 0 && radky.length > 0) {
    await zvonecekONovemTracklistu(caflouProjectId, radky.length, odKlienta.jmeno);
  }

  return nactiTracklist(caflouProjectId);
}
