import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * SPOČÍTANÁ ZVUKOVÁ KŘIVKA UKÁZKY (oprava 8. 12. 2026: „strašně pomalu se
 * načítají ty hlasy").
 *
 * Křivku kreslí prohlížeč a aby ji spočítal, musel stáhnout a rozkódovat
 * CELOU ukázku — pokaždé, když někdo stránku otevřel. Tři hlasy znamenaly tři
 * stažená mp3 ještě než si klient cokoliv pustil, a na pomalejší lince to
 * byly vteřiny čekání nad prázdnou stránkou.
 *
 * Teď ji spočítá první prohlížeč, který ukázku otevře, a pošle ji sem.
 * Všichni další ji dostanou hotovou se stránkou a nahrávka se stahuje, teprve
 * až ji někdo pustí.
 *
 * VEŘEJNÉ BEZ PŘIHLÁŠENÍ, stejně jako samotné bajty ukázky: počítá ji klient,
 * který u nás účet nemá. Dá se tím přepsat obrázek křivky u ukázky, nic víc —
 * je to odvozená věc, kterou kdokoliv spočítá znovu z nahrávky, a nahrávka
 * sama je veřejná. Proto se taky zapisuje JEN JEDNOU: co už spočítané je, se
 * nepřepisuje, takže si s tím nikdo nemůže hrát.
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  /**
   * Dvojice min/max na sloupec, jak je vrací wavesurfer. Strop je proti
   * tomu, aby někdo poslal megabajt čísel - na obrázek jich tolik netřeba.
   */
  peaks: z.array(z.number().min(-1).max(1)).min(8).max(4000),
});

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  try {
    const ukazka = await prisma.ukazkaNabidky.findUnique({
      where: { id: params.id },
      select: { id: true, aktivni: true, peaks: true },
    });
    // Vyřazená ukázka se nevydává ani jinde - nemá smysl k ní něco dopisovat.
    if (!ukazka || !ukazka.aktivni) return NextResponse.json({ ok: true, preskoceno: 'neni' });
    if (ukazka.peaks) return NextResponse.json({ ok: true, preskoceno: 'uz je' });

    await prisma.ukazkaNabidky.update({
      where: { id: ukazka.id },
      // Zaokrouhleno na tři místa: na obrázku se to nepozná a záznam je
      // zlomek velikosti proti plným číslům z plovoucí čárky.
      data: { peaks: parsed.data.peaks.map((x) => Math.round(x * 1000) / 1000) },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Uložení křivky ukázky selhalo:', err);
    // Křivka je k dobru, ne podmínka - chyba tu nikomu nic nerozbije.
    return NextResponse.json({ ok: false });
  }
}
