import type { Role } from '@prisma/client';
import { prisma } from '@/lib/db';
import { odkazNaFotku } from '@/lib/fotky';
import { jeZminen } from '@/lib/chatUpozorneniServer';
import { isInternalRole, vidiProjektyVPriprave } from '@/lib/roles';
import { jeVPriprave } from '@/lib/stavyProjektu';
import type { ChatConversation, ChatReaction } from '@/lib/chat';
import { bezTitulu } from '@/lib/jmena';

// Serverova cast chatu - oddelena od lib/chat.ts, protoze konstanty odtamtud
// pouziva i klientsky panel a Prisma se do prohlizece dostat nesmi.

/**
 * Jmeno cloveka do seznamu - jmeno, a kdyz chybi, aspon e-mail.
 *
 * BEZ TITULU (zadani 4. 12. 2026: „nezobrazujme ty tituly u lidi. Jen at se
 * to propisuje na doklady"). Od 15. 9. 2026 to platilo jen u hercu, ted
 * u vsech: v portalu se jmeno ukazuje jako jmeno a „Mgr." pred nim jen bere
 * misto. V karte cloveka a ve fakturacnich udajich zustava titul zapsany
 * tak, jak ho ma - na doklady se proto dostane dal.
 */
export function userLabel(user: { name: string | null; email: string }): string {
  return bezTitulu(user.name) || user.email;
}

/**
 * Vidi tenhle uzivatel chat? Jen tym Mediaspace, stejne jako Ukoly - klienti
 * a herci se k nemu nedostanou ani pres API.
 */
export function canUseChat(role: Role): boolean {
  return isInternalRole(role);
}

/**
 * Konverzace, ktere ma uzivatel videt: vsechny kanaly k projektum (ty jsou
 * pro cely tym) plus soukrome a skupinove, kde je clenem. U kazde spocitame
 * neprectene zpravy - podle lastReadAt jeho radku clenstvi; kdyz radek jeste
 * nema (kanal, kam nikdy nezasel), pocitaji se vsechny cizi zpravy.
 */
export async function loadConversations(
  userId: string,
  /** Role ctenare - zvukari se neukazuji kanaly projektu v pripravě. */
  role?: Role,
): Promise<ChatConversation[]> {
  const conversations = await prisma.conversation.findMany({
    where: {
      // Skupina „Mediaspace All" je videt kazdemu z tymu, i kdyz v ni radek
      // clenstvi jeste nema - zalozi se nize (zadani 12. 9. 2026).
      OR: [{ kind: 'PROJEKT' }, { vsichni: true }, { members: { some: { userId } } }],
      // Uzavrene kanaly dotazu (projekt skoncil) uz v seznamu nestraši -
      // historie zustava v databazi (zadani 11. 9. 2026).
      uzavrenoAt: null,
    },
    orderBy: { lastMessageAt: 'desc' },
    take: 300,
    include: {
      members: { include: { user: { select: { id: true, name: true, email: true, maFotku: true } } } },
    },
  });
  if (conversations.length === 0) return [];

  // SKUPINA PRO CELY TYM (zadani 12. 9. 2026: „kde budou vzdy pridani vsichni,
  // i kdyz se prida uzivatel pozdeji"). Kdo v ni jeste neni, ten se pridá
  // ted - je to jediny zapis a jen jednou za zivot uctu; jindy se nedeje nic.
  const chybejiciClenstvi = conversations
    .filter((c) => c.vsichni && !c.members.some((m) => m.userId === userId))
    .map((c) => c.id);
  if (chybejiciClenstvi.length > 0) {
    await prisma.conversationMember.createMany({
      data: chybejiciClenstvi.map((conversationId) => ({ conversationId, userId })),
      skipDuplicates: true,
    });
    // Radek clenstvi ted uz existuje; do teto odpovedi ho nedoplnujeme, at se
    // nemichaji data z databaze s domyslenymi. Vychozi hodnoty (neztlumeno,
    // nepripnuto) plati stejne a pri pristim nacteni prijde radek skutecny.
  }

  // Neprectene spocitame jednim dotazem pres vsechny konverzace najednou.
  const meMembers = new Map<string, Date>(
    conversations
      .map((c) => c.members.find((m) => m.userId === userId))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map((m): [string, Date] => [m.conversationId, m.lastReadAt]),
  );

  /**
   * ODZNAKY PODLE UPOZORNENI (zadani 4. 12. 2026: „ani se tam neupozornuje
   * zadne upozorneni… nebavi me odklikavat kazde vlakno, kdyz se me to
   * netyka").
   *
   * Kdo ma prepinac zapnuty, pocita se mu u rozhovoru nastavenych na ZMINKY
   * (nebo NIC) jen to, co se ho tyka. Rozhovor nastaveny na VSE - typicky
   * dulezita skupina - se nemeni a pocita se dal cely.
   */
  const ja = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      email: true,
      chatOdznakJenZminky: true,
      chatUpozorneniZpravy: true,
      chatUpozorneniSkupiny: true,
      chatUpozorneniKanaly: true,
    },
  });
  const jenZminky = ja?.chatOdznakJenZminky ?? false;

  const counts = await prisma.message.groupBy({
    by: ['conversationId'],
    where: {
      conversationId: { in: conversations.map((c) => c.id) },
      userId: { not: userId },
    },
    _count: { _all: true },
  });
  const totalById = new Map(counts.map((c): [string, number] => [c.conversationId, c._count._all]));

  // Kazdy clen ma vlastni lastReadAt, coz do jednoho groupBy nedostaneme.
  // Nacteme proto jednim dotazem zpravy novejsi nez NEJSTARSI z tech hranic a
  // dopocitame v pameti - objem je u tymoveho chatu maly.
  let novejsi: { conversationId: string; createdAt: Date; body?: string; parentId?: string | null }[] = [];
  if (meMembers.size > 0) {
    const nejstarsi = new Date(Math.min(...[...meMembers.values()].map((d) => d.getTime())));
    novejsi = await prisma.message.findMany({
      where: {
        conversationId: { in: [...meMembers.keys()] },
        userId: { not: userId },
        createdAt: { gt: nejstarsi },
      },
      // `body` a `parentId` jen kdyz je potreba rozhodnout, co je zminka -
      // jinak by se seznam rozhovoru zbytecne tahal s texty zprav.
      select: jenZminky
        ? { conversationId: true, createdAt: true, body: true, parentId: true }
        : { conversationId: true, createdAt: true },
      take: 5000,
    });
  }

  /**
   * Vlakna, ve kterych uz clovek mluvil - odpoved v nich se ho tyka i bez
   * zminky, stejne jako u upozorneni (viz komuPoslatUpozorneni).
   */
  let mojeVlakna = new Set<string>();
  if (jenZminky && novejsi.length > 0) {
    const koreny = [...new Set(novejsi.map((m) => m.parentId).filter((id): id is string => Boolean(id)))];
    if (koreny.length > 0) {
      const moje = await prisma.message.findMany({
        where: { userId, OR: [{ id: { in: koreny } }, { parentId: { in: koreny } }] },
        select: { id: true, parentId: true },
      });
      mojeVlakna = new Set(moje.map((m) => m.parentId ?? m.id));
    }
  }

  /** Tyka se mě tahle zpráva? Zminka jmenem, nebo odpoved v mem vlakne. */
  const tykaSeMe = (m: { body?: string; parentId?: string | null }): boolean =>
    (typeof m.body === 'string' && jeZminen(m.body, ja?.name ?? null, ja?.email ?? '')) ||
    (m.parentId ? mojeVlakna.has(m.parentId) : false);

  /**
   * Kanaly projektu, ktere jsou teprve v pripravě, zvukar nevidi (zadani
   * 15. 9. 2026). Kanal vznika uz pri objednavce, takze bez tohohle by se
   * zvukari v chatu objevil projekt driv, nez ho vidi v Projektech.
   */
  let skryteKanaly = new Set<string>();
  if (role && !vidiProjektyVPriprave(role)) {
    const idProjektu = conversations
      .map((c) => c.caflouProjectId)
      .filter((id): id is string => Boolean(id));
    if (idProjektu.length > 0) {
      const vPripraveMeta = await prisma.projectMeta.findMany({
        where: { caflouProjectId: { in: idProjektu } },
        select: { caflouProjectId: true, statusName: true },
      });
      skryteKanaly = new Set(
        vPripraveMeta.filter((m) => jeVPriprave(m.statusName)).map((m) => m.caflouProjectId),
      );
    }
  }

  /**
   * KANÁLY PO SMAZANÝCH PROJEKTECH (zadání 15. 10. 2026: „máme nějaký
   * nepořádek v kanálech… Umění vydávat peníze je tam třeba 3x", po prvním
   * pokusu „duplicity nezmizely").
   *
   * Kanál se váže na ID projektu, ale smazáním projektu nezmizí - zůstane
   * viset v seznamu, a když se projekt mezitím založil znovu, je tam jméno
   * dvakrát i třikrát. Napoprvé jsme schovávali jen kanály prázdné, jenže
   * přesně v těch duplicitách někdo něco napsal - a zůstaly v seznamu dál.
   * Proto ze seznamu padá KAŽDÝ kanál, ke kterému už žádný projekt není,
   * ať je v něm napsáno cokoliv. Totéž platí pro kanály dotazů klienta.
   *
   * NIC SE NEMAŽE (zadání: „ale nemaž kanály, ve kterých něco je napsané").
   * Tohle je jen výpis - konverzace i všechny zprávy zůstávají v databázi
   * stejně jako u kanálů uzavřených projektů. Kdyby se projekt pod stejným
   * ID vrátil, kanál se vrátí s ním.
   *
   * KANÁL BEZ ID PROJEKTU (oprava 15. 10. 2026: „duplicity nezmizely",
   * „není založen dvakrát"). Zarchivování projektu kanálu `caflouProjectId`
   * vynulovalo (viz lib/archivServer.ts), takže podmínka výše ho vůbec
   * nedokázala poznat - právě tyhle řádky v seznamu zbyly. Kanál druhu
   * PROJEKT bez ID projektu je vždycky pozůstatek a do seznamu nepatří;
   * nově se zavírá rovnou při archivaci, tohle je záchranná síť na ty,
   * které tam už visí.
   */
  const idProjektuKanalu = conversations
    .map((c) => (c.kind === 'PROJEKT' ? c.caflouProjectId : c.kind === 'DOTAZ' ? c.dotazProjektId : null))
    .filter((id): id is string => Boolean(id));
  const osireleKanaly = new Set<string>();
  {
    const zijici = await prisma.projectMeta.findMany({
      where: { caflouProjectId: { in: idProjektuKanalu } },
      select: { caflouProjectId: true },
    });
    const maProjekt = new Set(zijici.map((m) => m.caflouProjectId));
    for (const c of conversations) {
      if (c.kind !== 'PROJEKT' && c.kind !== 'DOTAZ') continue;
      const idProjektu = c.kind === 'PROJEKT' ? c.caflouProjectId : c.dotazProjektId;
      if (!idProjektu || !maProjekt.has(idProjektu)) osireleKanaly.add(c.id);
    }
  }

  // UKLIZENE ROZHOVORY (zadani 12. 9. 2026). Zmizi ze seznamu, dokud v nich
  // nekdo nenapise - pak se vrati samy, protoze prijit o zpravu kvuli jednomu
  // prejeti prstem by bylo horsi nez mit v seznamu radek navic.
  const videt = conversations.filter((c) => {
    if (osireleKanaly.has(c.id)) return false;
    if (c.caflouProjectId && skryteKanaly.has(c.caflouProjectId)) return false;
    const moje = c.members.find((m) => m.userId === userId);
    if (!moje?.skryto) return true;
    return moje.skrytoAt ? c.lastMessageAt > moje.skrytoAt : false;
  });

  return videt.map((c) => {
    const lastRead = meMembers.get(c.id);
    /*
     * REZIM ROZHOVORU: vlastni nastaveni prebiji obecne podle druhu - stejne
     * poradi jako u upozorneni, aby cislo a cinkani nerikaly kazde neco
     * jineho. Ztlumeny rozhovor se chova jako NIC.
     */
    const mojeClenstvi = c.members.find((m) => m.userId === userId);
    const podleDruhu =
      c.kind === 'SOUKROMA'
        ? (ja?.chatUpozorneniZpravy ?? 'VSE')
        : c.kind === 'SKUPINA'
          ? (ja?.chatUpozorneniSkupiny ?? 'VSE')
          : (ja?.chatUpozorneniKanaly ?? 'ZMINKY');
    const rezim = mojeClenstvi?.ztlumeno ? 'NIC' : (mojeClenstvi?.upozorneni ?? podleDruhu);
    const pocitatJenZminky = jenZminky && rezim !== 'VSE';

    const unread = lastRead
      ? novejsi.filter(
          (m) =>
            m.conversationId === c.id && m.createdAt > lastRead && (!pocitatJenZminky || tykaSeMe(m)),
        ).length
      : pocitatJenZminky
        ? 0
        : (totalById.get(c.id) ?? 0);

    const ostatniClenove = c.members.filter((m) => m.userId !== userId);
    const ostatni = ostatniClenove.map((m) => userLabel(m.user));
    /**
     * SKUPINA BEZ NÁZVU SE JMENUJE PODLE LIDÍ (zadání 17. 11. 2026:
     * „potřeboval bych v chatu napsat třeba dvěma lidem, abych nemusel
     * zakládat skupinu… nějak jednoduše, že přidám jen uživatele do chatu").
     *
     * Kdo chce napsat Peterovi a Tomášovi, nevymýšlí název - rozhovor se
     * jmenuje „Peter Dratva, Tomáš Ilavský". Název se dá doplnit později
     * a od té chvíle platí on. „Bez názvu" zůstává jen pro skupinu, ze které
     * všichni ostatní odešli.
     */
    const label =
      c.kind === 'SOUKROMA'
        ? (ostatni[0] ?? 'Soukromá zpráva')
        : (c.name ?? (ostatni.length > 0 ? popisClenu(ostatni) : 'Bez názvu'));

    return {
      id: c.id,
      kind: c.kind,
      label,
      unread,
      lastMessageAt: c.lastMessageAt.toISOString(),
      caflouProjectId: c.caflouProjectId,
      // Odkaz misto samotne fotky - viz lib/fotky.ts.
      avatarUrl:
        c.kind === 'SOUKROMA' && ostatniClenove[0]
          ? odkazNaFotku(ostatniClenove[0].userId, ostatniClenove[0].user.maFotku)
          : null,
      memberLabels: ostatni,
      memberIds: c.members.map((m) => m.userId),
      // Kdo je na druhe strane soukrome zpravy (25. 9. 2026) - podle nej se
      // k rozhovoru pripoji jeho status.
      protejsekId: c.kind === 'SOUKROMA' ? (ostatniClenove[0]?.userId ?? null) : null,
      // Ztlumeny rozhovor (zadani 12. 9. 2026) - zpravy chodi dal a pocitaji
      // se jako neprectene, jen z nej necinka upozorneni.
      ztlumeno: c.members.find((m) => m.userId === userId)?.ztlumeno ?? false,
      // Pripnute rozhovory drzi chat nahore jako rychle volby (zadani
      // 12. 9. 2026).
      pripnuto: c.members.find((m) => m.userId === userId)?.pripnuto ?? false,
      // Vlastni poradi mezi pripnutymi (zadani 12. 9. 2026).
      poradi: c.members.find((m) => m.userId === userId)?.poradiPripnuti ?? null,
      // Upozorneni jen pro tenhle rozhovor (zadani 12. 9. 2026).
      upozorneni: c.members.find((m) => m.userId === userId)?.upozorneni ?? null,
    };
  });
}

/**
 * Ostatni clenove tymu - pro zalozeni soukrome zpravy nebo skupiny a pro
 * naseptavani zminek (@).
 *
 * ROBOTI JSOU V SEZNAMU TAKY (zadani 12. 9. 2026: „umim si predstavit, ze do
 * konverzace zapojim Bruna pomoci @bruno"). Prihlasit se pod nimi nejde -
 * to odmita sama role v lib/auth.ts, ne priznak „neaktivni".
 */
/**
 * Jména členů do názvu skupiny bez názvu. Tři se vypíšou, zbytek se sečte -
 * v úzkém sloupci seznamu se víc jmen stejně nevejde.
 */
function popisClenu(jmena: string[]): string {
  if (jmena.length <= 3) return jmena.join(', ');
  return `${jmena.slice(0, 3).join(', ')} +${jmena.length - 3}`;
}

export async function loadTeam(userId: string) {
  const users = await prisma.user.findMany({
    where: {
      id: { not: userId },
      active: true,
      role: { in: ['ADMIN', 'ZVUKAR', 'PRODUKCE', 'ROBOT'] },
    },
    select: { id: true, name: true, email: true, maFotku: true },
    orderBy: [{ name: 'asc' }, { email: 'asc' }],
  });
  return users.map((u) => ({ id: u.id, label: userLabel(u), photoUrl: odkazNaFotku(u.id, u.maFotku) }));
}


/**
 * Radky reakci z databaze -> secteny prehled pro prohlizec (zadani
 * 9. 9. 2026). Razeni: nejdriv nejcastejsi, pri shode ta, ktera prisla driv -
 * at odznaky pod zpravou neposkakuji pri kazdem obnoveni.
 */
export function shrnReakce(
  rows: { code: string; userId: string; createdAt: Date; user: { name: string | null; email: string } }[],
  me: string,
): ChatReaction[] {
  const podleKodu = new Map<string, { code: string; kdo: string[]; mine: boolean; prvni: number }>();
  for (const r of rows) {
    let zaznam = podleKodu.get(r.code);
    if (!zaznam) {
      zaznam = { code: r.code, kdo: [], mine: false, prvni: r.createdAt.getTime() };
      podleKodu.set(r.code, zaznam);
    }
    zaznam.kdo.push(r.userId === me ? 'Já' : userLabel(r.user));
    if (r.userId === me) zaznam.mine = true;
    zaznam.prvni = Math.min(zaznam.prvni, r.createdAt.getTime());
  }
  return [...podleKodu.values()]
    .sort((a, b) => b.kdo.length - a.kdo.length || a.prvni - b.prvni)
    .map((z) => ({ code: z.code, count: z.kdo.length, mine: z.mine, kdo: z.kdo }));
}


/**
 * KANÁL UKONČENÉHO PROJEKTU ZMIZÍ ZE SEZNAMU (zadání 28. 9. 2026: „zůstávají
 * nám v chatu projekty, které už jsou ukončené").
 *
 * Kanály dotazů klienta se zavíraly už od 11. 9. 2026, ale náš vlastní kanál
 * k projektu zůstával otevřený napořád - a po roce provozu je v seznamu půlka
 * jmen, na kterých se dávno nedělá.
 *
 * ZAVÍRÁ SE, NEMAŽE. Konverzace dostane `uzavrenoAt` a tím vypadne ze
 * seznamu (viz `loadConversations`); zprávy zůstávají v databázi, takže se
 * historie dá dohledat. Když se projekt vrátí mezi aktivní, kanál se otevře
 * zpátky - `otevriKanalProjektu` je zrcadlo k tomuhle.
 */
export async function uzavriKanalProjektu(caflouProjectId: string): Promise<void> {
  try {
    await prisma.conversation.updateMany({
      where: { kind: 'PROJEKT', caflouProjectId, uzavrenoAt: null },
      data: { uzavrenoAt: new Date() },
    });
  } catch (err) {
    // Zavření kanálu nikdy nesmí shodit uložení stavu projektu.
    console.error('Uzavření kanálu projektu selhalo:', err);
  }
}

/** Projekt se vrátil mezi aktivní - kanál patří zpátky do seznamu. */
export async function otevriKanalProjektu(caflouProjectId: string): Promise<void> {
  try {
    await prisma.conversation.updateMany({
      where: { kind: 'PROJEKT', caflouProjectId, NOT: { uzavrenoAt: null } },
      data: { uzavrenoAt: null },
    });
  } catch (err) {
    console.error('Otevření kanálu projektu selhalo:', err);
  }
}
