import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { canEditProjectMeta } from '@/lib/roles';
import { jenZmenaStavu, smiMenitStavProjektu } from '@/lib/stavProjektuPravo';
import { STAV_PLANUJEME, jeNasStav, stavJeDokonceny } from '@/lib/stavyProjektu';
import { zvonekOPlanovani } from '@/lib/planovaniServer';
import { zpravaOSchvaleniKFakturaci } from '@/lib/fakturaceZpravaServer';
import { automatickaFakturaReklamy } from '@/lib/automatickaFakturaServer';
import { syncRodneListy } from '@/lib/rodnyListServer';
import { prejmenujSlozkuProjektu } from '@/lib/googleDrive';
import { nazevProjektuVelky, nazevSerieVelky } from '@/lib/nazevProjektu';
import { cisloDilu } from '@/lib/serie';
import { zkopirujHudbuSerie } from '@/lib/hudbaSerieServer';
import { posliNotifikaciPoProdleve } from '@/lib/prodlevaNotifikaciServer';
import { zkontrolujUplnostStop } from '@/lib/kontrolaStopServer';
import { navrhniBonusyZaProjekt } from '@/lib/bonusyServer';

/**
 * Stav, pri kterem portal navrhne bonus zvukari (zadani 15. 9. 2026,
 * upresneno tyz den: „spustit ty bonusy az od ted - od prvniho preklopeni
 * stavu na Dokonceno - ke schvaleni").
 */
const STAV_PRO_BONUS = 'Dokončeno - ke schválení';
/**
 * Stav, po kterém se fakturuje (zadání Barbory Šíblové 12. 10. 2026) - viz
 * lib/fakturaceZpravaServer.ts.
 */
const STAV_K_FAKTURACI = 'Schváleno - k fakturaci';
import { uzavriDotazyProjektu } from '@/lib/dotazyServer';
import { otevriKanalProjektu, uzavriKanalProjektu } from '@/lib/chatServer';
import { isActiveProjectStatus } from '@/lib/projectTypes';
import { zapisNotifikaci, zapisZmenyProjektu, type CitelnaJmena } from '@/lib/projektLogServer';


// Ulozeni internich atributu projektu (model ProjectMeta) - zadani
// 5. 9. 2026. Menit je smi POUZE Produkce a Zuzo-labuzo; zvukar ma jen
// nahled ke cteni, klient se sem nedostane vubec.
//
// Zmena 9. 9. 2026 (Rodny list): route ted uklada jen ta pole, ktera opravdu
// prisla v pozadavku. Formularu na detailu projektu je vic (Interni udaje,
// Rodny list) a kazdy posila jen svou cast - kdyby se ukladalo vsechno
// najednou jako driv, jeden formular by pri ulozeni vymazal pole druheho.
const schema = z.object({
  driveUrl: z.string().trim().max(2000).optional(),
  managerUserId: z.string().trim().optional(),
  priority: z.enum(['', 'LOW', 'MEDIUM', 'HIGH']).optional(),
  projectType: z.string().trim().optional(),

  // --- Stav a herec se od 10. 9. 2026 zadavaji rucne ---------------------
  // Do te doby chodily z Caflou a portal je jen ukazoval. Mediaspace Caflou
  // opousti, takze o stavu i o herci rozhoduje ted portal.
  statusName: z.string().trim().max(120).optional(),
  narrator: z.string().trim().max(200).optional(),
  /** Nazev projektu - u projektu zalozenych v portalu jde zmenit. */
  name: z.string().trim().max(300).optional(),
  /**
   * SÉRIE AUDIOKNIHY (zadání 14. 10. 2026). Mění se spolu s názvem v detailu
   * projektu, protože se obojí často přepisuje naráz - typicky když se série
   * vyndává z názvu, který klient napsal celý do jednoho pole.
   * Prázdný řetězec = sérii zrušit.
   */
  serie: z.string().trim().max(200).optional(),
  serieDil: z.string().trim().max(4).optional(),
  /** YYYY-MM-DD, prazdny retezec = smazat. Upravuje se i primo v prehledu. */
  endDate: z.string().trim().optional(),
  // Ucel a uzemi uziti licence u reklamy (zadani 17. 9. 2026).
  licenceUziti: z.string().trim().max(300).optional(),
  // Úvod a závěr audioknihy (zadání 22. 9. 2026).
  uvodKnihy: z.string().trim().max(3000).optional(),
  zaverKnihy: z.string().trim().max(3000).optional(),
  /**
   * DRUHY LICENCE (zadání 18. 9. 2026). Posílá se celý seznam zaškrtnutých
   * ID - prázdné pole tedy znamená „žádná licence", ne „neměň".
   */
  licenceIds: z.array(z.string().trim().min(1)).max(20).optional(),
  releaseDate: z.string().trim().optional(),
  /**
   * NORMOSTRANY PROJEKTU (zadání 29. 9. 2026: „potřeboval bych u projektů
   * upravovat počty NS"). Rozsah textu celé knihy - podle něj se plánují
   * frekvence, počítá progres natáčení a u části klientů i cena.
   *
   * Přicházelo to z Caflou a z objednávky a jinak s tím nešlo hnout; když
   * klient poslal jiný rozsah, nebylo ho kam zapsat. Prázdný řetězec maže -
   * nula by v plánování znamenala „nic se netočí".
   */
  pageCount: z.union([z.string().trim(), z.number()]).optional(),
  /**
   * Ucty hercu v poradi - prvni je hlavni (zadani 10. 9. 2026: "chci jich tam
   * dat vice"). Prazdne pole = projekt herce nema.
   */
  actorUserIds: z.array(z.string().trim().min(1)).max(20).optional(),
  /** Firma, pro kterou se projekt dela. */
  companyId: z.string().trim().optional(),
  /** Klient projektu - konkretni clovek, na ktereho chodi notifikace. */
  klientUserId: z.string().trim().optional(),

  // --- Rodny list reklamniho spotu (zadani 9. 9. 2026) ---
  spotName: z.string().trim().max(300).optional(),
  /** Klient na Rodnem listu - predvyplneny nazvem firmy, jde prepsat. */
  rlClientName: z.string().trim().max(300).optional(),
  /** Prichazi jako text z <input type="number"> - prazdny retezec = smazat. */
  spotLengthSeconds: z.union([z.string().trim(), z.number()]).optional(),
  directorName: z.string().trim().max(200).optional(),
  musicTitle: z.string().trim().max(300).optional(),
  musicAuthor: z.string().trim().max(300).optional(),
  noMusic: z.boolean().optional(),
  /** Rodny list dela agentura - portal zadny nevyrabi (29. 10. 2026). */
  rodnyListAgentura: z.boolean().optional(),
  /** YYYY-MM-DD z <input type="date">; prazdny retezec = smazat. */
  productionDate: z.string().trim().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: 'Nemáte oprávnění tyto údaje měnit.' }, { status: 403 });
    }

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Neplatná data.' }, { status: 400 });
    }
    const data = parsed.data;

    /**
     * ZVUKAŘ SE ZAŠKRTÁVÁTKEM SMÍ JEN STAV (17. 11. 2026) - viz
     * lib/stavProjektuPravo.ts. Kdo nemá právo na celou kartu, projde jen
     * s požadavkem, ve kterém není nic jiného než `statusName`; jinak by se
     * tím zaškrtávátkem otevřel i herec, firma, klient nebo název projektu.
     */
    if (!canEditProjectMeta(session.user.role)) {
      const smi = jenZmenaStavu(data) && (await smiMenitStavProjektu(session.user.id, session.user.role));
      if (!smi) {
        return NextResponse.json({ error: 'Nemáte oprávnění tyto údaje měnit.' }, { status: 403 });
      }
    }

    if (data.driveUrl && !/^https?:\/\//i.test(data.driveUrl)) {
      return NextResponse.json({ error: 'Odkaz na KZ musí začínat http:// nebo https://.' }, { status: 400 });
    }
    // Typ projektu musi byt polozka ceniku (zadani 5. 9. 2026).
    if (data.projectType) {
      const item = await prisma.priceListItem.findUnique({ where: { name: data.projectType } });
      if (!item) {
        return NextResponse.json({ error: 'Typ projektu musí být položka z ceníku.' }, { status: 400 });
      }
    }

    // Jmena k zaznamu do historie projektu (zadani 10. 9. 2026). Sbiraji se
    // rovnou pri overovani uctu - jinak by to znamenalo tytez dotazy podruhe.
    const jmenaPo: CitelnaJmena = {};

    // Manazer musi byt existujici interni ucet Mediaspace.
    //
    // Zamerne se NEKONTROLUJE priznak manazerProjektu (zadani 10. 9. 2026):
    // ten ridi, kdo se NABIZI. Projekt, ktery manazera dostal driv, o nej
    // nema prijit jen proto, ze se nabidka pozdeji zuzila.
    if (data.managerUserId) {
      const manager = await prisma.user.findFirst({
        where: { id: data.managerUserId, role: { in: ['ADMIN', 'ZVUKAR', 'PRODUKCE'] } },
        select: { id: true, name: true, email: true },
      });
      if (!manager) {
        return NextResponse.json({ error: 'Vybraný manažer neexistuje.' }, { status: 400 });
      }
      jmenaPo.managerUserId = manager.name || manager.email;
    }

    // Herci musi byt ucty s roli Herec - na ne se vazou nabidky terminu
    // a smlouvy, takze volny text uz tady nestaci.
    let herciVPoradi: { id: string; jmeno: string }[] | undefined;
    if (data.actorUserIds) {
      // Duplicity pryc: tentyz herec dvakrat u jednoho projektu nedava smysl
      // a vazba by ho stejne ulozila jednou.
      const ids: string[] = Array.from(new Set<string>(data.actorUserIds));
      const nalezeni = await prisma.user.findMany({
        where: { id: { in: ids }, role: 'HEREC' },
        select: { id: true, name: true, email: true },
      });
      if (nalezeni.length !== ids.length) {
        return NextResponse.json({ error: 'Některý z vybraných herců neexistuje.' }, { status: 400 });
      }
      // Poradi urcuje clovek ve formulari, ne databaze - prvni je hlavni.
      const seznam: { id: string; jmeno: string }[] = ids.map((id) => {
        const u = nalezeni.find((n) => n.id === id)!;
        return { id, jmeno: u.name || u.email };
      });
      herciVPoradi = seznam;
      jmenaPo.actorUserId = seznam.map((h) => h.jmeno).join(', ') || null;
    }

    // Firma projektu musi existovat. Nazev se ulozi i textem, aby projekt
    // zustal citelny, kdyby firmu nekdo pozdeji smazal.
    let companyName: string | null | undefined;
    if (data.companyId !== undefined) {
      if (!data.companyId) {
        companyName = null;
      } else {
        const firma = await prisma.company.findUnique({
          where: { id: data.companyId },
          select: { name: true },
        });
        if (!firma) {
          return NextResponse.json({ error: 'Vybraná firma neexistuje.' }, { status: 400 });
        }
        companyName = firma.name;
        jmenaPo.companyId = firma.name;
      }
    }

    // Klient projektu musi byt ucet klienta. Zamerne se nekontroluje, jestli
    // patri prave k firme projektu - u koprodukci a agentur sedi u projektu
    // clovek z jine firmy a portal to nema zakazovat.
    if (data.klientUserId) {
      const klient = await prisma.user.findFirst({
        where: { id: data.klientUserId, role: 'CLIENT' },
        select: { id: true, name: true, email: true },
      });
      if (!klient) {
        return NextResponse.json({ error: 'Vybraný klient neexistuje.' }, { status: 400 });
      }
      jmenaPo.klientUserId = klient.name || klient.email;
    }

    // Delka spotu: cislo v sekundach, prazdno = nevyplneno.
    let spotLengthSeconds: number | null | undefined;
    if (data.spotLengthSeconds !== undefined) {
      const raw = typeof data.spotLengthSeconds === 'number' ? data.spotLengthSeconds : data.spotLengthSeconds.trim();
      if (raw === '' || raw === null) {
        spotLengthSeconds = null;
      } else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n <= 0 || n > 3600) {
          return NextResponse.json({ error: 'Délka spotu musí být počet sekund mezi 1 a 3600.' }, { status: 400 });
        }
        spotLengthSeconds = Math.round(n);
      }
    }

    // Normostrany: cele cislo, prazdno = nevyplneno.
    let pageCount: number | null | undefined;
    if (data.pageCount !== undefined) {
      const raw = typeof data.pageCount === 'number' ? data.pageCount : data.pageCount.trim();
      if (raw === '' || raw === null) {
        pageCount = null;
      } else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 100000) {
          return NextResponse.json({ error: 'Normostrany musí být číslo od 0 do 100 000.' }, { status: 400 });
        }
        pageCount = Math.round(n) || null;
      }
    }

    // Datum vyroby drzime jako pulnoc UTC - v dokumentu se tiskne jen datum a
    // nesmi se posunout podle toho, v jakem pasmu se PDF vyrabi.
    let productionDate: Date | null | undefined;
    if (data.productionDate !== undefined) {
      if (data.productionDate === '') {
        productionDate = null;
      } else {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.productionDate);
        if (!match) {
          return NextResponse.json({ error: 'Datum výroby má neplatný tvar.' }, { status: 400 });
        }
        productionDate = new Date(`${data.productionDate}T00:00:00.000Z`);
        if (Number.isNaN(productionDate.getTime())) {
          return NextResponse.json({ error: 'Datum výroby má neplatný tvar.' }, { status: 400 });
        }
      }
    }

    // Stav musi byt z nasi cesty projektu (lib/stavyProjektu.ts). Stary stav
    // prenesen z Caflou se da nechat byt, ale novy uz jde nastavit jen z naseho
    // ciselniku - jinak by se cesta projektu rozpadla na desitky variant.
    if (data.statusName && !jeNasStav(data.statusName)) {
      return NextResponse.json({ error: 'Tenhle stav projektu neznáme.' }, { status: 400 });
    }

    // Do databaze jde jen to, co prislo. Prazdny retezec znamena "smazat".
    const values: Record<string, unknown> = {};
    const text = (key: string, value: string | undefined) => {
      if (value !== undefined) values[key] = value ? value : null;
    };
    text('driveUrl', data.driveUrl);
    text('managerUserId', data.managerUserId);
    text('priority', data.priority);
    text('projectType', data.projectType);
    text('narrator', data.narrator);
    text('licenceUziti', data.licenceUziti);
    text('uvodKnihy', data.uvodKnihy);
    text('zaverKnihy', data.zaverKnihy);
    // Název projektu držíme velkými (zadání 22. 9. 2026) - i když ho někdo
    // napíše malými.
    if (data.name) values.name = nazevProjektuVelky(data.name);
    /**
     * Série (14. 10. 2026). Když se zruší název série, zmizí s ním i číslo
     * dílu - samotné číslo bez série by v přehledu nebylo k čemu.
     */
    if (data.serie !== undefined) {
      // Velkými jako název projektu (20. 10. 2026).
      const nazevSerie = nazevSerieVelky(data.serie);
      values.serie = nazevSerie || null;
      if (!nazevSerie) values.serieDil = null;
    }
    if (data.serieDil !== undefined && (data.serie === undefined || data.serie.trim())) {
      values.serieDil = cisloDilu(data.serieDil);
    }
    // Data se drzi jako pulnoc UTC - v prehledu se tiskne jen datum a nesmi
    // se posunout podle pasma, ve kterem se zrovna uklada.
    for (const klic of ['endDate', 'releaseDate'] as const) {
      const hodnota = data[klic];
      if (hodnota === undefined) continue;
      if (hodnota === '') {
        values[klic] = null;
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(hodnota)) {
        return NextResponse.json({ error: 'Datum má neplatný tvar.' }, { status: 400 });
      }
      const d2 = new Date(`${hodnota}T00:00:00.000Z`);
      if (Number.isNaN(d2.getTime())) {
        return NextResponse.json({ error: 'Datum má neplatný tvar.' }, { status: 400 });
      }
      values[klic] = d2;
    }
    text('klientUserId', data.klientUserId);
    // Hlavni herec se dopocitava ze seznamu, nenastavuje se zvlast - dva
    // zdroje pravdy by se driv nebo pozdeji rozesly.
    if (herciVPoradi) {
      values.actorUserId = herciVPoradi[0]?.id ?? null;
    }
    // `set` prepise cely seznam, `connect` ho zaklada - upsert potrebuje
    // obojí a kazde do sve vetve.
    const vazbaHercu = herciVPoradi ? herciVPoradi.map((h) => ({ id: h.id })) : null;
    // Licence se nastavuji celym seznamem (viz poznamka u schematu).
    const vazbaLicenci = data.licenceIds ? data.licenceIds.map((id) => ({ id })) : null;
    text('companyId', data.companyId);
    if (companyName !== undefined) values.companyName = companyName;
    if (data.statusName !== undefined) {
      values.statusName = data.statusName || null;
      /**
       * Rucni zmena stavu zahazuje pamet tlacitka "Dotoceno" (zadani
       * 11. 9. 2026). Kdyz clovek stav prehodi sam, odskrtnuti herce uz nema
       * co vracet - vratilo by projekt do stavu, ktery mezitim prestal
       * platit. Viz lib/dotoceniStavServer.ts.
       */
      values.dotocenoStavPred = null;
      values.dotocenoStavPo = null;
      // Rozpracovanost drzi krok se stavem, at zalozky Aktivni/Dokoncene
      // sedi bez toho, aby to nekdo prepinal zvlast.
      const dokonceny = stavJeDokonceny(data.statusName);
      if (dokonceny !== null) values.finished = dokonceny;
    }
    text('spotName', data.spotName);
    text('rlClientName', data.rlClientName);
    text('directorName', data.directorName);
    text('musicTitle', data.musicTitle);
    text('musicAuthor', data.musicAuthor);
    if (data.noMusic !== undefined) values.noMusic = data.noMusic;
    if (data.rodnyListAgentura !== undefined) values.rodnyListAgentura = data.rodnyListAgentura;
    if (pageCount !== undefined) values.pageCount = pageCount;
    if (spotLengthSeconds !== undefined) values.spotLengthSeconds = spotLengthSeconds;
    if (productionDate !== undefined) values.productionDate = productionDate;

    // Stav pred ulozenim - z nej se pozna, co se opravdu zmenilo, a zapise se
    // to do historie projektu (zadani 10. 9. 2026). Cte se az tady, kdyz uz je
    // jiste, ze se bude ukladat.
    const pred = await prisma.projectMeta.findUnique({
      where: { caflouProjectId: params.id },
      include: {
        manager: { select: { name: true, email: true } },
        actor: { select: { name: true, email: true } },
        klient: { select: { name: true, email: true } },
        company: { select: { name: true } },
        herci: { select: { id: true, name: true, email: true } },
      },
    });

    /**
     * DOKONČENÍ NEMŮŽE BÝT PO VYDÁNÍ (zadání 30. 11. 2026: „pojďme
     * zadefinovat pravidlo, že datum dokončení nemůže být dál, než datum
     * vydání").
     *
     * Dokončení je NÁŠ termín, vydání je termín klienta - odevzdat až po
     * vydání nedává smysl a v přehledu to vypadalo jako překlep, který nikdo
     * nechytil (projekt Ve stínu jeřabiny: dokončení 17. 12., vydání 4. 12.).
     *
     * POROVNÁVÁ SE VÝSLEDNÝ STAV, ne jen to, co zrovna přišlo. Kdo posune
     * vydání dopředu, musí se dozvědět totéž, co ten, kdo posune dokončení
     * dozadu - jinak by se pravidlo dalo obejít z druhé strany.
     *
     * STEJNÝ DEN PROJDE. Odevzdat v den vydání je těsné, ale legitimní.
     */
    const koncovyTermin =
      values.endDate !== undefined ? (values.endDate as Date | null) : (pred?.endDate ?? null);
    const terminVydani =
      values.releaseDate !== undefined
        ? (values.releaseDate as Date | null)
        : (pred?.releaseDate ?? null);
    if (
      koncovyTermin &&
      terminVydani &&
      koncovyTermin.getTime() > terminVydani.getTime() &&
      (data.endDate !== undefined || data.releaseDate !== undefined)
    ) {
      return NextResponse.json(
        {
          error:
            'Datum dokončení nemůže být po datu vydání. Nejdřív posuň vydání, nebo dokončení dej dřív.',
        },
        { status: 400 },
      );
    }

    const meta = await prisma.projectMeta.upsert({
      where: { caflouProjectId: params.id },
      create: {
        caflouProjectId: params.id,
        ...values,
        ...(vazbaHercu ? { herci: { connect: vazbaHercu } } : {}),
        ...(vazbaLicenci ? { licence: { connect: vazbaLicenci } } : {}),
      },
      update: {
        ...values,
        ...(vazbaHercu ? { herci: { set: vazbaHercu } } : {}),
        ...(vazbaLicenci ? { licence: { set: vazbaLicenci } } : {}),
      },
      include: { company: { select: { caflouCompanyId: true } } },
    });

    // Historie projektu. Zamerne bez cekani - zaznam o praci nesmi zdrzet
    // ani shodit samotne ulozeni.
    const predProHistorii = pred
      ? { ...pred, actorUserId: pred.herci.map((h) => h.id).join(',') || pred.actorUserId }
      : null;

    // ČEKÁ SE (oprava 18. 9. 2026): je v tom i upozornění pod zvonek a to by
    // po odeslané odpovědi na Vercelu nemuselo doběhnout. Viz projektLogServer.
    await zapisZmenyProjektu({
      caflouProjectId: params.id,
      pred: predProHistorii,
      // Seznam hercu se do porovnani posila jako obycejny udaj - `values.herci`
      // je vazba a porovnat by se neda.
      // Do porovnani jde CELY seznam hercu slepeny do jedne hodnoty. Kdyby se
      // porovnaval jen hlavni herec, pridani druheho by se do historie
      // nezapsalo - hlavni zustal stejny.
      ulozeno: herciVPoradi ? { ...values, actorUserId: herciVPoradi.map((h) => h.id).join(',') } : values,
      jmenaPred: {
        managerUserId: pred?.manager ? pred.manager.name || pred.manager.email : null,
        actorUserId: pred?.herci?.length
          ? pred.herci.map((h) => h.name || h.email).join(', ')
          : pred?.actor
            ? pred.actor.name || pred.actor.email
            : null,
        klientUserId: pred?.klient ? pred.klient.name || pred.klient.email : null,
        companyId: pred?.company?.name ?? pred?.companyName ?? null,
      },
      jmenaPo,
      puvodce: { id: session.user.id, jmeno: session.user.name || session.user.email },
    }).catch(() => undefined);

    // Prejmenovani projektu prejmenuje i jeho slozku na Disku (zadani
    // 10. 9. 2026). Zamerne bez cekani a bez hlaseni chyby - kdyz Disk
    // nespolupracuje, nazev projektu se stejne ulozit ma.
    if (data.name && meta.driveUrl) {
      void prejmenujSlozkuProjektu(meta.driveUrl, meta.name ?? data.name).catch(() => undefined);
    }

    // Přejmenování projektu přejmenuje i jeho kanál v chatu (22. 9. 2026:
    // „ať je to jednotné v názvech i v kanálech v chatu").
    if (data.name && meta.name) {
      void prisma.conversation
        .updateMany({ where: { caflouProjectId: params.id }, data: { name: meta.name } })
        .catch(() => undefined);
    }

    // Rodny list se vyrabi pri prechodu do stavu "Dokonceno - ke schvaleni".
    // Driv se ten prechod poznaval porovnanim s poslednim stavem videnym
    // v Caflou; ted stav prehazuje clovek, takze se kontrola pousti tady.
    // Zamerne bez cekani - kdyby vyroba PDF vazla, ulozeni stavu to nesmi
    // zdrzet ani shodit.
    // Zprava klientovi podle nastaveni u firmy (zadani 10. 9. 2026).
    // Zamerne bez cekani: prehozeni stavu je hlavni vec, kterou clovek dela,
    // a nesmi ho zdrzet ani shodit to, ze zrovna nejede SMTP.
    if (data.statusName) {
      /**
       * ZPRÁVA ODEJDE JEN PŘI SKUTEČNÉ ZMĚNĚ STAVU A JEN U ŽIVÉHO PROJEKTU
       * (zadání 13. 9. 2026: „když teď přiřadím klienta, bere to stav
       * Schváleno k fakturaci a odešle se notifikace... u ukončených projektů
       * se žádné notifikace už neposílají").
       *
       * Formulář projektu posílá všechna pole najednou, takže stav dorazí
       * i tehdy, když se měnilo jen jméno klienta. Dřív to stačilo na to, aby
       * zpráva odešla znovu — a u dávno hotových zakázek, kde se klient jen
       * doplňoval zpětně, aby odešla vůbec poprvé, roky po odevzdání.
       *
       * Rozhoduje stav PŘED uložením. Projekt zhasíná až odeslanou fakturou
       * (zadání 15. 9. 2026), takže všechny zprávy včetně té poslední
       * („Schváleno - k fakturaci") normálně odejdou; po vyfakturování už
       * nic.
       */
      const stavSeZmenil = data.statusName !== (pred?.statusName ?? null);
      /**
       * DÍRY V ČÍSLOVÁNÍ STOP (zadání 19. 11. 2026 po mailu z Audioteky
       * „mrkněte prosím na chybějící tracky 17 - 20").
       *
       * Přehození stavu je ten okamžik, kdy se kniha posouvá dál a na Disku
       * už má ležet celá - proto se kontroluje právě tady. Bez čekání: nález
       * nesmí zdržet uložení stavu, a když Disk zrovna nejde, mlčí se.
       */
      if (stavSeZmenil) {
        void zkontrolujUplnostStop(params.id).catch(() => undefined);
      }
      if (stavSeZmenil && !pred?.finished) {
        // Po prodlevě a jen když stav vydrží (zadání 22. 9. 2026).
        posliNotifikaciPoProdleve(params.id, data.statusName);
      } else if (stavSeZmenil && pred?.finished) {
        /**
         * PROČ ZPRÁVA NEODEŠLA, MUSÍ BÝT VIDĚT (12. 10. 2026). Do teď se
         * u dokončeného projektu prostě nestalo nic - v historii po tom
         * nezbyla ani stopa a hledat se to dalo jen v kódu.
         */
        await zapisNotifikaci({
          caflouProjectId: params.id,
          stav: data.statusName,
          popis: `Zpráva ke stavu „${data.statusName}" neodešla — projekt je mezi dokončenými.`,
        }).catch(() => undefined);
      }

      /**
       * ZVONEK „MŮŽEME PLÁNOVAT" (zadání 24. 9. 2026: „v tomto stavu půjde
       * notifikace přes zvoneček jen Helči").
       *
       * Jen při skutečném přechodu do stavu - formulář projektu posílá
       * všechna pole najednou, takže uložení téhož stavu podruhé už nic
       * nerozesílá. Bez čekání: zvonek nesmí zdržet uložení stavu.
       */
      if (stavSeZmenil && !pred?.finished && data.statusName === STAV_PLANUJEME) {
        // Nazev firmy bereme z `pred` (tam se company nacita i se jmenem) nebo
        // z textoveho pole na projektu - `meta` z upsertu nese u firmy jen
        // caflouCompanyId.
        void zvonekOPlanovani(
          params.id,
          meta.name ?? null,
          pred?.company?.name ?? meta.companyName ?? null,
        ).catch(() => undefined);
      }

      /**
       * ZPRÁVA O SCHVÁLENÍ K FAKTURACI (zadání Barbory Šíblové 12. 10. 2026).
       * Mail s proklikem na projekt a zvonek tomu, kdo to má na kartě účtu
       * zaškrtnuté. Bez čekání - fakturace nesmí zdržet uložení stavu.
       */
      if (stavSeZmenil && !pred?.finished && data.statusName === STAV_K_FAKTURACI) {
        void zpravaOSchvaleniKFakturaci(
          params.id,
          meta.name ?? pred?.name ?? null,
          pred?.company?.name ?? meta.companyName ?? null,
        );

        /**
         * FAKTURA U REKLAM SE VYSTAVI A ODESLE SAMA (zadani 19. 10. 2026:
         * „potrebuju nastavit u reklam, aby se automaticky po preklopeni
         * stavu na schvaleno - k fakturaci, vystavila z nabidky faktura
         * a odeslala se na klienta. Jen u reklam zatim").
         *
         * Jen u reklam a jen kdyz je u projektu prave jedna nabidka a zadna
         * faktura - o tom rozhoduje lib/automatickaFakturaServer.ts, ktery
         * v kazdem jinem pripade odstoupi a da o sobe vedet. Bez cekani:
         * ulozeni stavu nesmi zdrzet vystavovani dokladu.
         *
         * Posila to clovek, ktery prehodil stav - jeho jmeno je v zaznamu
         * o odeslani faktury.
         */
        void automatickaFakturaReklamy({
          caflouProjectId: params.id,
          nazevProjektu: meta.name ?? pred?.name ?? null,
          nazevFirmy: pred?.company?.name ?? meta.companyName ?? null,
          kdo: { id: session.user.id, jmeno: session.user.name || session.user.email || null },
        });
      }

      /**
       * NÁVRH BONUSU ZVUKAŘI (zadání 15. 9. 2026).
       *
       * Jen při PRVNÍM překlopení do „Dokončeno - ke schválení": v tu chvíli
       * je střih hotový a podíl platí. Uložení téhož stavu podruhé (formulář
       * posílá všechna pole) už nic nedělá, a u projektu, který je ukončený,
       * se bonus neřeší vůbec — zpětně se nic nedohání.
       *
       * Portál bonus jen NAVRHNE; přiznat ho musí člověk v záložce Bonusy
       * ke schválení.
       */
      if (stavSeZmenil && !pred?.finished && data.statusName === STAV_PRO_BONUS) {
        void navrhniBonusyZaProjekt(params.id).catch(() => undefined);
      }

      /**
       * NÁŠ KANÁL K PROJEKTU SE ŘÍDÍ DOKONČENOSTÍ, NE ŠTÍTKEM STAVU (oprava
       * 6. 10. 2026: „nejde otevřít v chatu kanál Nástroje pro život").
       *
       * Od 28. 9. se kanál zavíral při každém stavu, který nebyl v seznamu
       * aktivních - tedy i u „Dotočeno" nebo „Dokončeno - ke schválení".
       * Jenže záložka Projekty v chatu stojí na příznaku `finished`, takže
       * projekt v seznamu zůstal, kanál už v seznamu rozhovorů nebyl, a
       * kliknutí skončilo na prázdném okně „Vyberte vlevo projekt nebo
       * člověka". Obojí teď řídí jedna a tatáž věc: dokončenost projektu.
       */
      const projektDokoncen = stavJeDokonceny(data.statusName);
      if (projektDokoncen === true) {
        void uzavriKanalProjektu(params.id).catch(() => undefined);
      } else if (projektDokoncen === false) {
        // Vraceny projekt patri zpatky do seznamu.
        void otevriKanalProjektu(params.id).catch(() => undefined);
      }

      // Dokoncenym projektem se uzavira kanal dotazu klienta (zadani
      // 11. 9. 2026) - historie zustava, jen uz do nej neni kam psat.
      if (!isActiveProjectStatus(data.statusName)) {
        void uzavriDotazyProjektu(params.id).catch(() => undefined);
      }
    }

    if (data.statusName !== undefined && meta.name) {
      void syncRodneListy([
        {
          caflouProjectId: meta.caflouProjectId,
          projectName: meta.name,
          statusName: meta.statusName ?? '',
          caflouCompanyId: meta.company?.caflouCompanyId ?? null,
        },
      ]).catch(() => undefined);
    }

    /**
     * SÉRIE PŘIŘAZENÁ AŽ DODATEČNĚ (zadání 17. 10. 2026). Díl se často zařadí
     * do série až potom, co vznikl - tehdy se k němu hudba série nakopíruje
     * stejně, jako by u ní byl od začátku. Co u projektu už leží, se nepřidá
     * znovu, takže opakované uložení formuláře hudbu nezdvojí.
     */
    if (data.serie !== undefined && nazevSerieVelky(data.serie)) {
      void zkopirujHudbuSerie({
        caflouProjectId: params.id,
        serie: nazevSerieVelky(data.serie),
        companyId: meta.companyId ?? null,
        pridalId: session.user.id,
      }).catch(() => undefined);
    }

    return NextResponse.json(meta);
  } catch (err) {
    console.error('PATCH /api/projects/[id]/meta selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return NextResponse.json({ error: `Uložení se nezdařilo (${message}).` }, { status: 500 });
  }
}
