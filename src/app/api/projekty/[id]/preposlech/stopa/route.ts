import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { pristupKPreposlechu } from '@/lib/preposlechPristup';
import { odpovedChyby } from '@/lib/chybyApi';

/**
 * „Tuhle stopu jsem doposlechl" (zadání 12. 9. 2026: „Přeposlechnuto — tam
 * bude počet tracků a kolik je z nich přeposlechnuto, třeba 3 z 24").
 *
 * Zapisuje se SAMO, jakmile přehrávání dojede na konec stopy. Klient nic
 * neodškrtává: odškrtávátko u každé stopy by byla práce navíc a lidé na ni
 * zapomínají — a číslo, které nikdo neudržuje, je horší než žádné.
 *
 * Zapsat smí každý, kdo se dostane k přeposlechu (i klient přes odkaz) —
 * je to údaj o poslechu, ne o výrobě. Druhé doposlechnutí už nic nemění.
 *
 * STOPA SE POZNÁ NÁZVEM, NE POŘADÍM (oprava 7. 12. 2026). Do té doby byl
 * klíčem `trackIndex`, jenže stopy přibývají v průběhu a pořadí se tím
 * přehází — odškrtnutí pak sedělo u cizí stopy. Hlásil to přeposlouchávač:
 * „ty první, které jsem měla poslechnuté, se posunuly v seznamu na konec…
 * prohlížeč si pamatuje poslechnuté stopy, ale ne jmenovitě, jenom pořadí".
 * Pořadí se dál zapisuje, ale už jen pro orientaci (offset v Cubase).
 */
export const dynamic = 'force-dynamic';

const schema = z.object({
  trackIndex: z.number().int().min(1).max(500),
  trackName: z.string().trim().min(1).max(300),
  /**
   * RUCNI odskrtnuti „tenhle track mam hotovy" (zadani 14. 9. 2026).
   * Kdyz chybi, jde o automaticky zapis po doposlechnuti a s hotovo se
   * nehybe - jinak by dojeti stopy na konec smazalo, co clovek odskrtl.
   */
  hotovo: z.boolean().optional(),
});

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const pristup = await pristupKPreposlechu(params.id, req.nextUrl.searchParams.get('k'));
  if (!pristup.ok) return NextResponse.json({ error: pristup.message }, { status: pristup.status });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return odpovedChyby('chybaApi.neplatnaData', 400);

  /**
   * NÁŠ POSLECH KLIENTOVI NIC NEPŘEPISUJE (zadání 21. 9. 2026: „chceme, abychom
   * na naší straně studia interně neovlivňovali posun PDF ani přehrávání
   * nahrávek, kde se skončilo, ať v tom neděláme chaos klientovi").
   * Doposlechnutí stopy (sloupec „Přeposlechnuto" a počty stop) se proto
   * zapisuje jen za klienta. Ruční „hotovo" je vědomý krok a zůstává.
   */
  if (parsed.data.hotovo === undefined && pristup.interni) {
    return NextResponse.json({ ok: true, preskoceno: 'interni' });
  }

  try {
    const kdo = pristup.jmeno ?? (pristup.pres_odkaz ? 'Klient' : null);
    const hotovo = parsed.data.hotovo;
    /**
     * DVĚ ODŠKRTÁVÁTKA, KAŽDÁ STRANA SVOJE (zadání 20. 10. 2026: „když budeme
     * poslouchat některé knihy interně… tak by to neměl vidět klient").
     * Odškrtnutá stopa je v AudioTaggeru zelená - a stopa, kterou si odškrtne
     * zvukař, by klientovi říkala, že ji má poslechnutou on.
     */
    const zmenaHotovo =
      hotovo === undefined
        ? {}
        : pristup.interni
          ? hotovo
            ? { hotovoInterniAt: new Date(), hotovoInterniKdo: kdo }
            : { hotovoInterniAt: null, hotovoInterniKdo: null }
          : hotovo
            ? { hotovoAt: new Date(), hotovoKdo: kdo }
            : { hotovoAt: null, hotovoKdo: null };

    /*
     * Radek se hleda podle NAZVU (viz hlavicka). Starsich radku se stejnym
     * nazvem muze byt z doby pred opravou vic - plati ten nejnovejsi, do
     * nej se zapisuje dal a ostatni uz nikdo nects.
     */
    const stavajici = await prisma.preposlechStopa.findFirst({
      where: { caflouProjectId: params.id, trackName: parsed.data.trackName },
      orderBy: { poslechnutoAt: 'desc' },
      select: { id: true },
    });

    if (stavajici) {
      await prisma.preposlechStopa.update({
        where: { id: stavajici.id },
        // Poradi se srovna na dnesni stav, at sedi offset v Cubase; kdo a kdy
        // zustava ten prvni - zajima nas, kdy se stopa poslechla poprve.
        data: { trackIndex: parsed.data.trackIndex, ...zmenaHotovo },
      });
    } else {
      await prisma.preposlechStopa.create({
        data: {
          caflouProjectId: params.id,
          trackIndex: parsed.data.trackIndex,
          trackName: parsed.data.trackName,
          kdo,
          ...zmenaHotovo,
        },
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Zapis preposlechnute stopy selhal:', err);
    return odpovedChyby('chybaApi.ulozitNepodarilo', 500);
  }
}
