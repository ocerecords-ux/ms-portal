import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { canEditProjectMeta } from '@/lib/roles';
import { vytvorSlozkuProjektu } from '@/lib/googleDrive';
import { STAVY_PROJEKTU, jeNasStav, stavJeDokonceny } from '@/lib/stavyProjektu';
import { zapisZalozeniProjektu } from '@/lib/projektLogServer';
import { nazevProjektuVelky } from '@/lib/nazevProjektu';
import { zalozKanalProjektu } from '@/lib/kanalProjektuServer';
import { noveIdProjektu } from '@/lib/projektId';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';
import { prelozit, prelozitS } from '@/lib/jazyk';

/**
 * Založení projektu v portálu (zadání 10. 9. 2026: "teď potřebuju, aby šlo
 * přidat projekt").
 *
 * Do 10. 9. 2026 projekty vznikaly v Caflou a portál je jen četl. Mediaspace
 * Caflou opouští, takže od téhle chvíle projekt vzniká tady.
 *
 * ID PROJEKTU: doklady, výkazy, rozpočty i rodné listy si projekt drží jako
 * číslo v textu - tak to bylo v Caflou. Nový projekt proto dostane číslo
 * odvozené z času založení, ne náhodný řetězec: vazby se tím chovají stejně
 * jako u přenesených projektů a s ničím z Caflou se nemůže srazit (Caflou
 * čísluje od jedničky, tohle je řádově miliardy).
 */
export const dynamic = 'force-dynamic';
// Zakladani slozky na Disku muze chvili trvat.
export const maxDuration = 60;

const schema = z.object({
  name: z.string().trim().min(1, 'Vyplňte název projektu.').max(300),
  companyId: z.string().trim().optional(),
  klientUserId: z.string().trim().optional(),
  projectType: z.string().trim().optional(),
  managerUserId: z.string().trim().optional(),
  priority: z.enum(['', 'LOW', 'MEDIUM', 'HIGH']).optional(),
  /** Ucty hercu v poradi - prvni je hlavni (zadani 10. 9. 2026). */
  actorUserIds: z.array(z.string().trim().min(1)).max(20).optional(),
  /** Prichazi jako text z <input type="number">. */
  pageCount: z.union([z.string().trim(), z.number()]).optional(),
  /** YYYY-MM-DD. */
  releaseDate: z.string().trim().optional(),
  /**
   * Náš termín dokončení, YYYY-MM-DD (8. 10. 2026). U reklamy se zakládací
   * formulář ptá právě na něj - datum vydání u ní neexistuje.
   */
  endDate: z.string().trim().optional(),
  statusName: z.string().trim().max(120).optional(),
  /** Zakladat slozku na Disku? Kdyz uz slozka existuje, da se to vypnout. */
  zalozitSlozku: z.boolean().optional(),
});

function naDatum(hodnota?: string): Date | null {
  if (!hodnota) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hodnota)) return null;
  const d = new Date(`${hodnota}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !canEditProjectMeta(session.user.role)) {
      return odpovedChyby('chybaApi.bezOpravneni', 403);
    }

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      // Vety u jednotlivych poli si pise schema vys a jdou ven bez klice jako
      // dosud (vzor davky 7ah); bez nich odejde obecna hlaska klicem.
      const zod = parsed.error.issues[0]?.message;
      if (zod) return NextResponse.json({ error: zod }, { status: 400 });
      return odpovedChyby('chybaApi.neplatnaData', 400);
    }
    const d = parsed.data;

    // Firma: nepovinna, ale bez ni nejde zalozit slozku ani poslat notifikace.
    let companyName: string | null = null;
    let slozkaFirmy: string | null = null;
    if (d.companyId) {
      const firma = await prisma.company.findUnique({
        where: { id: d.companyId },
        select: { name: true, driveFolderUrl: true },
      });
      if (!firma) return odpovedChyby('chybaApi.firmaNeexistuje', 400);
      companyName = firma.name;
      slozkaFirmy = firma.driveFolderUrl;
    }

    // Duplicity pryc - tentyz herec dvakrat u jednoho projektu nedava smysl.
    const herciIds: string[] = Array.from(new Set<string>(d.actorUserIds ?? []));
    if (herciIds.length > 0) {
      const nalezeni = await prisma.user.count({ where: { id: { in: herciIds }, role: 'HEREC' } });
      if (nalezeni !== herciIds.length) {
        return odpovedChyby('chybaApi.herecNeexistuje', 400);
      }
    }

    if (d.klientUserId) {
      const klient = await prisma.user.findFirst({
        where: { id: d.klientUserId, role: 'CLIENT' },
        select: { id: true },
      });
      if (!klient) return odpovedChyby('chybaApi.klientNeexistuje', 400);
    }

    if (d.projectType) {
      const polozka = await prisma.priceListItem.findUnique({ where: { name: d.projectType } });
      if (!polozka) {
        return odpovedChyby('chybaApi.typProjektuZCeniku', 400);
      }
    }

    const stav = d.statusName && jeNasStav(d.statusName) ? d.statusName : STAVY_PROJEKTU[0].nazev;

    let pageCount: number | null = null;
    if (d.pageCount !== undefined && d.pageCount !== '') {
      const n = Number(d.pageCount);
      if (!Number.isFinite(n) || n < 0) {
        return odpovedChyby('chybaApi.pocetNormostranCislo', 400);
      }
      pageCount = Math.round(n);
    }

    // Slozka na Disku. Kdyz se nepovede, projekt se presto zalozi - odkaz se
    // doplni rucne. Prijit o zadani projektu kvuli Disku by bylo horsi.
    let driveUrl: string | null = null;
    let varovaniDisk: string | null = null;
    /**
     * Klic k varovani (davka 7ai). Varovani neprochazi odpovedChyby - projekt
     * vznikl, takze odpoved neni chybova - a klic proto jde ven vedle vety:
     * obrazovka si ho dosadi do `novyProjekt.varovaniDisk`. Duvod od Google
     * Disku klic nema, neni to veta portalu.
     */
    let varovaniDiskKlic: string | null = null;
    let varovaniDiskHodnoty: Record<string, string> | undefined;
    if (d.zalozitSlozku !== false) {
      if (!slozkaFirmy) {
        if (companyName) {
          varovaniDiskKlic = 'chybaApi.firmaBezOdkazuNaSlozkuS';
          varovaniDiskHodnoty = { firma: companyName };
          varovaniDisk = prelozitS('cs', varovaniDiskKlic, varovaniDiskHodnoty);
        } else {
          varovaniDiskKlic = 'chybaApi.bezFirmyNejdeSlozka';
          varovaniDisk = prelozit('cs', varovaniDiskKlic);
        }
      } else {
        const vysledek = await vytvorSlozkuProjektu(slozkaFirmy, d.name);
        if ('chyba' in vysledek) varovaniDisk = vysledek.chyba;
        else driveUrl = vysledek.url;
      }
    }

    const caflouProjectId = noveIdProjektu();

    const projekt = await prisma.projectMeta.create({
      data: {
        caflouProjectId,
        // Název projektu držíme velkými (22. 9. 2026).
        name: nazevProjektuVelky(d.name),
        companyId: d.companyId || null,
        companyName,
        klientUserId: d.klientUserId || null,
        projectType: d.projectType || null,
        managerUserId: d.managerUserId || null,
        // Vychozi stredni priorita (zadani 10. 9. 2026) - stejne jako ve
        // formulari, aby ji projekt zalozeny odjinud (napr. z objednavky)
        // nemel prazdnou.
        priority: d.priority || 'MEDIUM',
        // Hlavni herec = prvni v seznamu; dopocitava se, nenastavuje zvlast.
        actorUserId: herciIds[0] ?? null,
        ...(herciIds.length > 0 ? { herci: { connect: herciIds.map((id) => ({ id })) } } : {}),
        pageCount,
        releaseDate: naDatum(d.releaseDate),
        endDate: naDatum(d.endDate),
        statusName: stav,
        finished: stavJeDokonceny(stav) ?? false,
        driveUrl,
        zdroj: 'PORTAL',
      },
    });

    /**
     * KANAL V CHATU rovnou (zadani 17. 9. 2026). Ceka se na nej: kdyz clovek
     * po zalozeni skoci do projektu a do chatu, ma tam kanal uz byt. Je to
     * jeden zapis a nikdy nevyhazuje - viz lib/kanalProjektuServer.ts.
     */
    await zalozKanalProjektu({
      caflouProjectId,
      nazev: d.name,
      zakladatelId: session.user.id,
      managerUserId: d.managerUserId || null,
    });

    // Prvni radek historie projektu (zadani 10. 9. 2026). Bez cekani - zaznam
    // o praci nesmi zdrzet zalozeni projektu.
    void zapisZalozeniProjektu(caflouProjectId, d.name, {
      id: session.user.id,
      jmeno: session.user.name || session.user.email,
    }).catch(() => undefined);

    return NextResponse.json(
      { id: projekt.caflouProjectId, varovaniDisk, varovaniDiskKlic, varovaniDiskHodnoty },
      { status: 201 },
    );
  } catch (err) {
    console.error('POST /api/admin/projekty selhalo:', err);
    // Technicky duvod jde do znacky bez klice (vzor davky 7s); kdyz zadny
    // neni, odejde veta portalu sama.
    const message = err instanceof Error ? err.message : '';
    return message
      ? odpovedChybyS('chybaApi.zalozeniProjektuNezdariloS', { zprava: message }, 500)
      : odpovedChyby('chybaApi.zalozeniProjektuNezdarilo', 500);
  }
}
