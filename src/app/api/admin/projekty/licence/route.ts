import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminGuard';
import { nactiLicenceProjektu } from '@/lib/licenceProjektuServer';

/**
 * LICENCE ZAŠKRTNUTÉ U PROJEKTU (zadání 4. 12. 2026: „chtěl bych na nabídku
 * někde zaškrtnout licenci a objevila by se s ikonami přímo na nabídce.
 * Podle toho, co zaškrtnu u projektu").
 *
 * Nabídka si licence NEOPISUJE - drží jen přepínač a seznam se bere odsud.
 * Editor nabídky je potřebuje živě: když se v něm přepne projekt, musí být
 * hned vidět, co se na doklad vytiskne, ne až po uložení.
 */
export async function GET(req: Request) {
  await requireAdmin();

  const projekt = new URL(req.url).searchParams.get('projekt')?.trim();
  if (!projekt) return NextResponse.json({ licence: [] });

  return NextResponse.json({ licence: await nactiLicenceProjektu(projekt) });
}
