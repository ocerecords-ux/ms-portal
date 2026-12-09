import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { klicZAdresyUloziste, podepsanyOdkazNaPrilohu } from '@/lib/storage';
import { pdfFaktury } from '@/lib/dokladNahledServer';
import { hlavickyZipu, zipStream, type PolozkaZipu } from '@/lib/zip';
import { kodJazyka, type Jazyk } from '@/lib/jazyk';
import { nactiJazyk } from '@/lib/jazykServer';
import { odpovedChybyVJazyce, odpovedChybyVJazyceS } from '@/lib/chybyApi';

/**
 * PŘÍLOHY DOKLADŮ ZA MĚSÍC V JEDNOM ZIPU (zadání 16. 9. 2026: „potřebuji ještě
 * mít u Výdajů a faktur tlačítko, kdy můžu stáhnout kompletní přílohy dokladů
 * za minulý měsíc").
 *
 * Účetní chce jednou za měsíc balík, ne dvacet kliknutí. Archiv se skládá za
 * běhu a rovnou streamuje ven (viz lib/zip.ts), takže se nikde nedrží v paměti.
 *
 * CO SE BALÍ, SE LIŠÍ PODLE DRUHU:
 * - Výdaje: naskenované doklady, které k nim někdo přiložil. Doklad bez
 *   přílohy se do archivu nedostane a je vidět v odpovědi na probe.
 * - Faktury: PDF, které jsme vystavili. Žádná „příloha" u nich není - vykreslí
 *   se tímtéž kódem jako při odeslání klientovi, takže v archivu je přesně to,
 *   co klient dostal.
 *
 * Rozhoduje DATUM VYSTAVENÍ, ne datum vzniku záznamu: doklad zadaný v říjnu
 * se zářijovým datem patří do září, protože tak ho zaúčtuje účetní.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Balík za měsíc může mít desítky souborů - výchozích 10 s nestačí.
export const maxDuration = 300;

/**
 * Rozsah měsíce v místním čase. `mesic` je YYYY-MM.
 *
 * NÁZEV MĚSÍCE SE ŘÍDÍ JAZYKEM ČTENÁŘE (dávka 7ao, 8. 12. 2026) - do té doby
 * tu stál český seznam měsíců natvrdo, takže i anglická hláška o prázdném
 * balíku mluvila o „září 2026". Jazyk je tady k ruce z cookie, protože na
 * routu chodí výhradně klik z prohlížeče, nikdy cron.
 */
function rozsahMesice(mesic: string, jazyk: Jazyk): { od: Date; do: Date; popis: string } | null {
  const shoda = /^(\d{4})-(\d{2})$/.exec(mesic);
  if (!shoda) return null;
  const rok = Number(shoda[1]);
  const m = Number(shoda[2]);
  if (m < 1 || m > 12) return null;
  const od = new Date(rok, m - 1, 1, 0, 0, 0, 0);
  return {
    od,
    do: new Date(rok, m, 1, 0, 0, 0, 0),
    popis: new Intl.DateTimeFormat(kodJazyka(jazyk), { month: 'long', year: 'numeric' }).format(od),
  };
}

/** Název souboru bez znaků, které rozbíjejí cesty. */
function bezpecny(text: string): string {
  return text.replace(/[/\\:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim() || 'doklad';
}

export async function GET(req: NextRequest) {
  // JAZYK Z COOKIE (vzor dávky 7r). Na tuhle routu se chodí dvakrát: nejdřív
  // fetchem s `probe=1`, pak odkazem v novém okně - a tam by chybu neměl kdo
  // přeložit, prohlížeč by ukázal holý JSON. Věta proto odejde hotová a klíč
  // jde vedle ní dál, ať si s ní poradí i ten probe.
  const jazyk = nactiJazyk();
  const session = await requireAdmin();
  if (!session) return odpovedChybyVJazyce(jazyk, 'chybaApi.bezOpravneni', 403);

  const druh = req.nextUrl.searchParams.get('druh') === 'faktury' ? 'faktury' : 'vydaje';
  const rozsah = rozsahMesice(req.nextUrl.searchParams.get('mesic') ?? '', jazyk);
  if (!rozsah) {
    return odpovedChybyVJazyce(jazyk, 'chybaApi.chybiMesicRRRRMM', 400);
  }

  const kdy = { gte: rozsah.od, lt: rozsah.do };
  const polozky: PolozkaZipu[] = [];
  /** Doklady, ke kterým žádný soubor není - vypíšou se, ať se po nich dá jít. */
  const bezPrilohy: string[] = [];

  if (druh === 'vydaje') {
    const vydaje = await prisma.expense.findMany({
      where: { issueDate: kdy },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      select: {
        id: true,
        number: true,
        description: true,
        issueDate: true,
        attachmentUrl: true,
        attachmentName: true,
        // Dalsi prilohy (21. 9. 2026) jdou do ZIPu taky, s poradim v nazvu.
        prilohy: { orderBy: { createdAt: 'asc' }, select: { url: true, nazev: true } },
      },
    });

    for (const v of vydaje) {
      const popis = bezpecny(
        [v.issueDate.toISOString().slice(0, 10), v.number || null, v.description || null]
          .filter(Boolean)
          .join(' '),
      );
      if (!v.attachmentUrl) {
        bezPrilohy.push(v.number || v.description || v.id);
        continue;
      }
      const pripona = (v.attachmentName || '').includes('.')
        ? `.${(v.attachmentName || '').split('.').pop()}`
        : '';

      polozky.push({
        nazev: `${popis}${pripona}`,
        datum: v.issueDate,
        nacti: async () => nactiPrilohu(v.attachmentUrl!, v.attachmentName || 'priloha'),
      });
      v.prilohy.forEach((p: { url: string; nazev: string }, i: number) => {
        const pr = p.nazev.includes('.') ? `.${p.nazev.split('.').pop()}` : '';
        polozky.push({
          nazev: `${popis} (priloha ${i + 2})${pr}`,
          datum: v.issueDate,
          nacti: async () => nactiPrilohu(p.url, p.nazev),
        });
      });
    }
  } else {
    const faktury = await prisma.invoice.findMany({
      where: { issueDate: kdy, status: { not: 'CANCELLED' } },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      select: { id: true, number: true, issueDate: true, subject: true },
    });

    for (const f of faktury) {
      polozky.push({
        nazev: `${bezpecny(`${f.number} ${f.subject || ''}`)}.pdf`,
        datum: f.issueDate,
        nacti: async () => {
          const vysledek = await pdfFaktury(f.id);
          if (!vysledek.ok) {
            console.error(`ZIP dokladu: fakturu ${f.number} se nepodarilo vykreslit:`, vysledek.message);
            return null;
          }
          return new Uint8Array(vysledek.pdf);
        },
      });
    }
  }

  /**
   * Prohlížeč stahuje ZIP prostým přechodem na tuhle adresu - chybu by pak
   * ukázal jako holý JSON. Tlačítko se proto nejdřív zeptá s probe=1 a teprve
   * když je co stahovat, spustí stahování. Stejně to dělá ZIP z Disku.
   */
  if (req.nextUrl.searchParams.get('probe') === '1') {
    return NextResponse.json({
      ok: polozky.length > 0,
      pocet: polozky.length,
      bezPrilohy: bezPrilohy.length,
      popisMesice: rozsah.popis,
    });
  }

  if (polozky.length === 0) {
    return odpovedChybyVJazyceS(
      jazyk,
      druh === 'vydaje' ? 'chybaApi.zadnaPrilohaVydajuZaMesicS' : 'chybaApi.zadnaFakturaZaMesicS',
      { mesic: rozsah.popis },
      404,
    );
  }

  const nazev = `${druh === 'vydaje' ? 'Vydaje' : 'Faktury'} ${req.nextUrl.searchParams.get('mesic')}.zip`;
  return new NextResponse(zipStream(polozky), { headers: hlavickyZipu(nazev) });
}

/**
 * Obsah přílohy výdaje. Starší doklady mají soubor jako data URL rovnou
 * v databázi (než se nastavilo úložiště), novější leží v S3/R2 a sahá se na ně
 * podepsaným odkazem - adresa úložiště bez podpisu vrátí chybu.
 */
async function nactiPrilohu(adresa: string, nazev: string): Promise<Uint8Array | ReadableStream<Uint8Array> | null> {
  if (adresa.startsWith('data:')) {
    const base64 = adresa.split(',', 2)[1] ?? '';
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }

  const klic = klicZAdresyUloziste(adresa);
  const odkaz = klic ? await podepsanyOdkazNaPrilohu(klic, nazev) : adresa;
  if (!odkaz) return null;

  const res = await fetch(odkaz, { cache: 'no-store' });
  if (!res.ok || !res.body) {
    console.error(`ZIP dokladu: prilohu "${nazev}" se nepodarilo stahnout (${res.status}).`);
    return null;
  }
  return res.body;
}
