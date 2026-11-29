import { prisma } from '@/lib/db';
import { VYCHOZI_MILNIKY, type Milnik } from '@/lib/prubehProjektu';

/**
 * MILNÍKY FIRMY - serverová část (29. 11. 2026). Číselník a počítání mapy
 * jsou v lib/prubehProjektu.ts, tohle jen sahá do databáze.
 */

/**
 * Body průběhu pro firmu. Kdo si je nenastavil, dostane výchozí cestu
 * audioknihy - mapu má tím pádem každý projekt od prvního dne a nastavení
 * je volba, ne podmínka.
 */
export async function milnikyFirmy(companyId: string | null): Promise<Milnik[]> {
  if (companyId) {
    try {
      const radky = (await prisma.milnikFirmy.findMany({
        where: { companyId },
        orderBy: [{ poradi: 'asc' }],
        select: { id: true, nazev: true, popis: true, poradi: true, stavy: true },
      })) as unknown as Milnik[];
      if (radky.length > 0) return radky;
    } catch (err) {
      console.error('Milníky firmy se nepodařilo načíst:', err);
    }
  }
  return VYCHOZI_MILNIKY.map((m, i) => ({ ...m, id: `vychozi-${i}` }));
}

/** Má firma vlastní body, nebo jede na výchozích? Popisek v kartě firmy. */
export async function maVlastniPrubeh(companyId: string): Promise<boolean> {
  try {
    const pocet = await prisma.milnikFirmy.count({ where: { companyId } });
    return pocet > 0;
  } catch {
    return false;
  }
}

/** Uloží celý průběh firmy najednou - je to jeden seznam, ne jednotlivé řádky. */
export async function ulozMilniky(
  companyId: string,
  milniky: Omit<Milnik, 'id'>[],
): Promise<boolean> {
  try {
    await prisma.$transaction([
      prisma.milnikFirmy.deleteMany({ where: { companyId } }),
      ...milniky.map((m, i) =>
        prisma.milnikFirmy.create({
          data: {
            companyId,
            nazev: m.nazev,
            popis: m.popis,
            poradi: i,
            stavy: m.stavy,
          },
        }),
      ),
    ]);
    return true;
  } catch (err) {
    console.error('Milníky firmy se nepodařilo uložit:', err);
    return false;
  }
}
