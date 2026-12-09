import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { extractDriveFolderId } from '@/lib/googleDrive';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

/**
 * SLOŽKY NA DISKU, KTERÉ PORTÁL NABÍZÍ (zadání 30. 9. 2026: „máme na disku
 * složky: Klientská zóna, Dokumenty, Marketing. Potřebuju, ať někteří
 * uživatelé nevidí některé složky").
 *
 * Číselník, který si správce sám rozšiřuje - komu se která složka ukáže, se
 * zaškrtává na kartě účtu.
 */
/**
 * VĚTY ZE SCHÉMATU JDOU VEN KLÍČEM (dávka 7ao, 8. 12. 2026). Hlášku si píše
 * `zod`, ne routa, takže ve schématu stojí KLÍČ a routa ho pošle dál -
 * `odpovedChyby` z něj vykreslí tutéž českou větu jako dosud a anglická
 * obrazovka si ji přeloží. Jsou to dvě hlášky, na které uživatel narazí
 * nejčastěji, proto nezůstaly bez klíče jako ve dávkách 7ai a 7aj.
 */
const schema = z.object({
  nazev: z.string().trim().min(1, 'chybaApi.vyplnteNazevSlozky').max(80),
  driveUrl: z.string().trim().min(10, 'chybaApi.vyplnteOdkazNaSlozku').max(500),
  popis: z.string().trim().max(200).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      const klic = parsed.error.issues[0]?.message ?? '';
      return odpovedChyby(klic.startsWith('chybaApi.') ? klic : 'chybaApi.neplatnaData', 400);
    }

    /**
     * Odkaz se ověří hned při zakládání. Bez tohohle by se špatně zkopírovaná
     * adresa projevila až tím, že se někomu v Nahrávkách složka vůbec
     * neukáže - a hledalo by se to v přístupech, ne v překlepu.
     */
    if (!extractDriveFolderId(parsed.data.driveUrl)) {
      return odpovedChyby('chybaApi.zOdkazuNejdeVycistSlozka', 400);
    }

    const posledni = await prisma.diskovaSlozka.findFirst({
      orderBy: { poradi: 'desc' },
      select: { poradi: true },
    });

    const slozka = await prisma.diskovaSlozka.create({
      data: {
        nazev: parsed.data.nazev,
        driveUrl: parsed.data.driveUrl,
        popis: parsed.data.popis || null,
        poradi: ((posledni?.poradi as number | undefined) ?? 0) + 10,
      },
    });

    return NextResponse.json(slozka, { status: 201 });
  } catch (err) {
    console.error('POST /api/admin/slozky selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}
