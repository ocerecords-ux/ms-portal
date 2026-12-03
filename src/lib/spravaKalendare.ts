import { prisma } from '@/lib/db';
import { canManageCalendar } from '@/lib/roles';
import type { Role } from '@prisma/client';

/**
 * KDO SMÍ UPRAVOVAT KALENDÁŘ KTERÉHO STUDIA (zadání 22. 9. 2026: „Tomáš
 * Ilavský by měl mít přístup k úpravám i brněnských kalendářů. Je to vedoucí
 * pobočky. A to samé Ondřej Černý ml. v Praze").
 *
 * Produkce a Žůžo-labůžo smí všude. Ostatní tam, kde to mají zaškrtnuté na
 * kartě uživatele („Smí spravovat studia") - a v místnostech těch studií.
 *
 * NENÍ TO TITUL, JEN PŘÍSTUP (upřesnění 2. 12. 2026: „ale on není vedoucí
 * v Praze. Jen v Brně. Potřebuju jen, ať může zasahovat do kalendáře").
 * Pole se dřív jmenovalo „Vedoucí pobočky" a kvůli tomu se nezaškrtávalo
 * tam, kde někdo jen potřebuje sáhnout do cizího kalendáře. Vazba v databázi
 * se pořád jmenuje `vedeStudia` - přejmenovat ji by znamenalo migraci kvůli
 * slovu.
 *
 * `'vse'` = všechna studia, jinak seznam id.
 */
export type SpravovanaStudia = 'vse' | string[];

export async function spravovanaStudia(userId: string, role: Role): Promise<SpravovanaStudia> {
  if (canManageCalendar(role)) return 'vse';
  try {
    const ucet = await prisma.user.findUnique({
      where: { id: userId },
      select: { vedeStudia: { select: { id: true, rooms: { select: { id: true } } } } },
    });
    const studia = (ucet?.vedeStudia ?? []) as { id: string; rooms: { id: string }[] }[];
    return studia.flatMap((s) => [s.id, ...s.rooms.map((r) => r.id)]);
  } catch (err) {
    console.error('Vedená studia se nepodařilo načíst:', err);
    return [];
  }
}

export function smiStudio(sprava: SpravovanaStudia, studioId: string | null | undefined): boolean {
  if (sprava === 'vse') return true;
  return Boolean(studioId) && sprava.includes(studioId as string);
}

export function spravujeNeco(sprava: SpravovanaStudia): boolean {
  return sprava === 'vse' || sprava.length > 0;
}
