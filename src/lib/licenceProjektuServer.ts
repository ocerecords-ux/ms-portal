import { prisma } from '@/lib/db';

/**
 * LICENCE PROJEKTU NA JEDNOM MÍSTĚ (oprava 4. 12. 2026: „nikde na nabídce se
 * to nepropsalo").
 *
 * PROČ TO NEŠLO: portál drží licence na DVOU místech. Na kartě projektu
 * (ProjectMeta.licence, 18. 9. 2026) a zvlášť u každého výstupu
 * (Vystup.licence, 26. 9. 2026: „spot běží v rádiu, voiceover online").
 * U reklamy se běžně zaškrtávají u výstupů, protože každý spot může běžet
 * jinde - jenže nabídka se dívala jen na kartu projektu a nenašla nic.
 *
 * Pro člověka je to jedna věc: „co má projekt za licence". Tahle funkce to
 * tak i vrací - obojí dohromady, bez duplicit, v pořadí z číselníku. Používá
 * ji nabídka v PDF, stránka pro klienta i editor, takže se to nemůže
 * rozejít.
 */
export type LicenceProjektu = { nazev: string; ikona: string | null };

export async function nactiLicenceProjektu(
  caflouProjectId: string | null | undefined,
): Promise<LicenceProjektu[]> {
  if (!caflouProjectId) return [];

  const [projekt, vystupy] = await Promise.all([
    prisma.projectMeta
      .findUnique({
        where: { caflouProjectId },
        select: { licence: { select: { nazev: true, ikona: true, poradi: true } } },
      })
      .catch(() => null),
    prisma.vystup
      .findMany({
        where: { caflouProjectId },
        select: { licence: { select: { nazev: true, ikona: true, poradi: true } } },
      })
      .catch(() => []),
  ]);

  const vse = [
    ...(projekt?.licence ?? []),
    ...vystupy.flatMap((v: { licence: { nazev: string; ikona: string | null; poradi: number }[] }) => v.licence),
  ];

  // Stejná licence u projektu i u tří výstupů je pořád jedna licence.
  const podleNazvu = new Map<string, { nazev: string; ikona: string | null; poradi: number }>();
  for (const l of vse) if (!podleNazvu.has(l.nazev)) podleNazvu.set(l.nazev, l);

  return [...podleNazvu.values()]
    .sort((a, b) => a.poradi - b.poradi || a.nazev.localeCompare(b.nazev, 'cs'))
    .map((l) => ({ nazev: l.nazev, ikona: l.ikona }));
}
