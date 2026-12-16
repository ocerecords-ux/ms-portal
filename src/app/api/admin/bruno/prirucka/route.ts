import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * Uložení příručky pro Bruna (zadání 16. 9. 2026). Jeden řádek s id
 * „default" — viz lib/brunoPrirucka.ts.
 *
 * Píše ji jen Žůžo-labůžo. Je to text, který Brunovi platí víc než chat,
 * takže kdo do něj smí psát, tomu Bruno v podstatě mění pravidla — to není
 * nic, co by mělo jít odkudkoliv jinud.
 *
 * HLÁŠKY CHODÍ KLÍČEM (dávka 7ar, 16. 12. 2026) - vzor z dávky 7o. Věta ze
 * `zod` schématu dostala klíč podle vzoru z dávky 7ao: prázdná příručka je
 * jediná vlastní věta schématu a zároveň to, na co se narazí nejčastěji.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  // Strop je vysoko schválně: příručka je celý text zadání pro model a
  // zkrácená by ztratila smysl. Přes 20 000 znaků už to ale nikdo nepíše
  // ručně a byl by to spíš omyl (vložený PDF, celý chat).
  text: z.string().trim().min(1, 'chybaApi.prirukaPrazdna').max(20_000),
});

export async function PUT(req: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      const klic = parsed.error.issues[0]?.message ?? '';
      return odpovedChyby(klic.startsWith('chybaApi.') ? klic : 'chybaApi.neplatnaData', 400);
    }

    const kdo = session.user.name || session.user.email || null;
    await prisma.brunoPrirucka.upsert({
      where: { id: 'default' },
      create: { id: 'default', text: parsed.data.text, updatedBy: kdo },
      update: { text: parsed.data.text, updatedBy: kdo },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('PUT /api/admin/bruno/prirucka selhalo:', err);
    // Klíč, který obrazovka drží jako svou záložní hlášku - táž věta, tedy
    // jeden klíč pro obě místa (vzor z dávky 7aq).
    return odpovedChyby('brunoAdmin.nejdeUlozit', 500);
  }
}
