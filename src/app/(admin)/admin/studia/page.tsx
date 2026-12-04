import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { smiNaStranku } from '@/lib/pristupyServer';
import { StudiosManager } from './StudiosManager';
import { TabuleStudii } from './TabuleStudii';
import { RezervaceStudii } from './RezervaceStudii';
import { nazevPolozky } from '@/lib/tabule';
import { zakladPortalu } from '@/lib/preposlechOdkaz';
import { instagramNastaven, stavInstagramu } from '@/lib/instagramServer';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';

// Studia a jejich pracovni doba (zadani 8. 9. 2026). Blokace se od
// 25. 9. 2026 zapisuji primo v kalendari, tady uz nejsou.
export const dynamic = 'force-dynamic';

export default async function StudiaPage({
  searchParams,
}: {
  searchParams?: { instagram?: string; instagramKlic?: string; instagramStav?: string };
}) {
  /**
   * Nastavení studií smí i někdo mimo Žůžo-labůžo, když to má zaškrtnuté na
   * kartě (6. 10. 2026) - layout administrace pouští dovnitř podle sekcí
   * obecně, tahle stránka si hlídá přesně svoje právo.
   */
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect('/login');
  if (!(await smiNaStranku({ id: session.user.id, role: session.user.role }, '/admin/studia'))) {
    redirect('/projekty');
  }

  const jazyk = nactiJazyk();
  const igStav = await stavInstagramu();
  const [studios, tabule] = await Promise.all([
    prisma.studio.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { hours: { orderBy: { weekday: 'asc' } }, presets: { orderBy: { sortOrder: 'asc' } } },
    }),
    // Tabule ve studiích (21. 9. 2026) - jen hlavní studia, ne místnosti.
    prisma.studio
      .findMany({
        where: { active: true, parentStudioId: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          color: true,
          tabuleKlic: true,
          tabuleInstagram: true,
          tabuleUcty: { select: { id: true, email: true, active: true } },
          tabuleChybi: { where: { doplnenoAt: null }, orderBy: { nahlasenoAt: 'asc' } },
          tabulePoznamky: { where: { hotovoAt: null }, orderBy: { createdAt: 'desc' } },
        },
      })
      .catch(() => [] as never[]),
  ]);

  // Rezervace studia klienty (25. 9. 2026) - vlastní dotaz, ať se kvůli němu
  // nerozbije zbytek stránky, kdyby databáze zlobila.
  const proRezervace = (await prisma.studio
    .findMany({
      where: { active: true, parentStudioId: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        color: true,
        bookingZapnuto: true,
        bookingMinMinut: true,
        bookingDniDopredu: true,
        hours: { select: { weekday: true } },
        bookingUcty: {
          where: { active: true },
          orderBy: { email: 'asc' },
          select: { id: true, name: true, email: true, active: true, passwordSetAt: true },
        },
      },
    })
    .catch(() => [])) as unknown as {
    id: string;
    name: string;
    color: string;
    bookingZapnuto: boolean;
    bookingMinMinut: number;
    bookingDniDopredu: number;
    hours: { weekday: number }[];
    bookingUcty: { id: string; name: string | null; email: string; active: boolean; passwordSetAt: Date | null }[];
  }[];

  type Tabule = {
    id: string;
    name: string;
    color: string;
    tabuleKlic: string | null;
    tabuleInstagram: boolean;
    tabuleUcty: { id: string; email: string; active: boolean }[];
    tabuleChybi: { polozka: string; nahlasenoAt: Date }[];
    tabulePoznamky: { id: string; text: string; autor: string | null; createdAt: Date }[];
  };
  const tabuleStudii = tabule as unknown as Tabule[];

  return (
    <div className="flex flex-col gap-6">
    <StudiosManager
      studios={studios.map((s) => ({
        id: s.id,
        name: s.name,
        shortName: s.shortName,
        location: s.location,
        color: s.color,
        timezone: s.timezone,
        active: s.active,
        hovorOdkaz: s.hovorOdkaz ?? null,
        adresa: s.adresa ?? null,
        mapaUrl: s.mapaUrl ?? null,
        parkovani: s.parkovani ?? null,
        parkovaniEn: s.parkovaniEn ?? null,
        hours: s.hours.map((h) => ({
          weekday: h.weekday,
          startMinutes: h.startMinutes,
          endMinutes: h.endMinutes,
          byArrangement: h.byArrangement,
        })),
        presets: s.presets.map((p) => ({
          label: p.label,
          startMinutes: p.startMinutes,
          endMinutes: p.endMinutes,
        })),
      }))}
    />
    <RezervaceStudii
      zaklad={zakladPortalu()}
      studia={proRezervace.map((s) => ({
        id: s.id,
        nazev: s.name,
        barva: s.color,
        zapnuto: s.bookingZapnuto,
        minMinut: s.bookingMinMinut,
        dniDopredu: s.bookingDniDopredu,
        maDobu: s.hours.length > 0,
        klienti: s.bookingUcty.map((u) => ({
          id: u.id,
          jmeno: u.name,
          email: u.email,
          aktivni: u.active,
          hesloNastaveno: Boolean(u.passwordSetAt),
        })),
      }))}
    />
    <TabuleStudii
      zaklad={zakladPortalu()}
      instagram={{
        nastaven: instagramNastaven(),
        ucet: igStav ? igStav.username ?? prelozit(jazyk, 'studia.igBezJmena') : null,
        platiDo: igStav ? igStav.tokenDo.toISOString() : null,
        chyba: igStav?.chyba ?? null,
        hlaska: searchParams?.instagram ?? null,
        /* Klíč a číslo k překladu důvodu (dávka 7am) - věta v `hlaska` je záloha. */
        hlaskaKlic: searchParams?.instagramKlic ?? null,
        hlaskaStav: searchParams?.instagramStav ?? null,
      }}
      studia={tabuleStudii.map((t) => ({
        id: t.id,
        nazev: t.name,
        barva: t.color,
        klic: t.tabuleKlic,
        instagram: t.tabuleInstagram,
        ucty: t.tabuleUcty.map((u) => ({ id: u.id, email: u.email, aktivni: u.active })),
        chybi: t.tabuleChybi.map((c) => ({ polozka: c.polozka, nazev: nazevPolozky(c.polozka), kdy: c.nahlasenoAt.toISOString() })),
        poznamky: t.tabulePoznamky.map((p) => ({ id: p.id, text: p.text, autor: p.autor, kdy: p.createdAt.toISOString() })),
      }))}
    />
    </div>
  );
}
