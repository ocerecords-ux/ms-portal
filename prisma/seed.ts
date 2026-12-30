import { PrismaClient } from '@prisma/client';
import { SEKCE, VYCHOZI_PRISTUPY } from '../src/lib/pristupy';
// Bez aliasu „@/..." - seed běží přes tsx mimo Next.js, kde by se nerozresil.
import { sjednotTelefon } from '../src/lib/telefon';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { VYCHOZI_NAVODY } from './vychoziNavody';
import { GOOGLE_KALENDAR } from './importKalendare/googleKalendar';
import { prahaNaUtc, rozeberUdalost, srovnej } from '../src/lib/importGoogleKalendar';
import { bezTitulu } from '../src/lib/jmena';
import { nazevFaktury } from '../src/lib/doklady';
import { STARY_VZOR_NATACENI, VYCHOZI_VZOR_NATACENI } from '../src/lib/nataceniText';
import { PODPIS_ONDREJ } from './podpisOndrej';
import { VYCHOZI_SADY } from './technickeParametryVychozi';
import { HISTORIE_PORTALU } from './novinkyHistorie';
import { srovnejJmenaVKalendariVsem } from '../src/lib/jmenaVKalendariServer';
import { readFileSync } from 'fs';
import { join } from 'path';

const prisma = new PrismaClient();

/**
 * Zakladni data pro prvni spusteni:
 *  - jeden interni ADMIN ucet (Mediaspace),
 *  - jedna ukazkova firma s prihlasenim (ocerecords), stejna jako ve
 *    verejnem prototypu vzhledu.
 *
 * Spustit: npm run db:seed
 * Hesla po prvnim prihlaseni doporucujeme zmenit / zalozit ostre ucty
 * primo v Prisma Studiu (npx prisma studio), dokud neni hotova admin obrazovka.
 */
async function main() {
  // --- Univerzalni admin ucet Mediaspace (zadani 5. 9. 2026) ---
  //
  // Adresa admin@mediaspace.cz neni skutecna schranka, takze na ni nechodi ani
  // obnova hesla. Ucet se proto ridi dvema promennymi prostredi na Vercelu:
  //
  //   ADMIN_EMAIL             - adresa, kterou se tym prihlasuje (nastavte
  //                             skutecnou schranku, at funguje "zapomenute
  //                             heslo"). Kdyz neni vyplnena, zustava puvodni
  //                             admin@mediaspace.cz.
  //   ADMIN_INITIAL_PASSWORD  - kdyz je vyplnena, seed pri nasazeni nastavi
  //                             tomuto uctu toto heslo. PO PRIHLASENI JI ZASE
  //                             SMAZTE, at heslo nezustava v nastaveni projektu.
  //
  // Ucet se nikdy nezaklada podruhe: kdyz uz existuje puvodni
  // admin@mediaspace.cz a ADMIN_EMAIL je jiny, jen se mu adresa prepise -
  // zustanou tak vsechny jeho vazby.
  const LEGACY_ADMIN_EMAIL = 'admin@mediaspace.cz';
  const adminEmail = (process.env.ADMIN_EMAIL?.trim() || LEGACY_ADMIN_EMAIL).toLowerCase();
  const adminResetPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  const adminPasswordHash = await bcrypt.hash(adminResetPassword || 'zmente-toto-heslo', 10);

  if (adminEmail !== LEGACY_ADMIN_EMAIL) {
    const legacyAdmin = await prisma.user.findUnique({ where: { email: LEGACY_ADMIN_EMAIL } });
    const alreadyMoved = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (legacyAdmin && !alreadyMoved) {
      await prisma.user.update({ where: { id: legacyAdmin.id }, data: { email: adminEmail } });
    }
  }

  await prisma.user.upsert({
    where: { email: adminEmail },
    // Jmeno se pri kazdem seedu srovna na aktualni podobu brandu (5. 9. 2026:
    // "Mediaspace", ne "MEDIA SPACE") - jinak by uz zalozenemu uctu zustal
    // stary nazev v topbaru.
    update: {
      name: 'Mediaspace admin',
      role: 'ADMIN',
      ...(adminResetPassword ? { passwordHash: adminPasswordHash, active: true } : {}),
    },
    create: {
      email: adminEmail,
      passwordHash: adminPasswordHash,
      name: 'Mediaspace admin',
      role: 'ADMIN',
    },
  });

  const demoCompany = await prisma.company.upsert({
    where: { id: 'demo-ocerecords' },
    update: {},
    create: {
      id: 'demo-ocerecords',
      name: 'Ocecords s.r.o.',
      ratePerPage: 180,
      driveFolderUrl: '', // doplnit odkaz na slozku klienta na Google Disku
    },
  });

  const clientPasswordHash = await bcrypt.hash('zmente-toto-heslo', 10);
  await prisma.user.upsert({
    where: { email: 'ocerecords@gmail.com' },
    update: {},
    create: {
      email: 'ocerecords@gmail.com',
      passwordHash: clientPasswordHash,
      name: 'ocerecords',
      role: 'CLIENT',
      companyId: demoCompany.id,
    },
  });

  // --- Testovaci ucty (zadani 10. 9. 2026) ------------------------------
  // "Udelali bychom podle vzoru Test - herec, Test - zvukar, Test - klient
  // nejake profily, ktere bychom pouzivali na testy. Tyhle testy by tam mohly
  // zustat do budoucna, at je nemusim zakladat."
  //
  // ADRESY: vsechny jsou aliasy jedne schranky (ocerecords+neco@gmail.com).
  // Gmail cast za plusem ignoruje pri doruceni, ale portal je bere jako ruzne
  // ucty - dorucuje se tedy vsechno na ocerecords@gmail.com a pritom jde
  // o tri samostatne uzivatele s ruznymi pravy.
  //
  // HESLO se tady schvalne nenastavuje na nic pouzitelneho. Prihlaseni se
  // resi tlacitkem "Odeslat pozvanku" u uzivatele - odkaz prijde do te same
  // schranky a heslo si nastavite sam. Heslo napsane v kodu by skoncilo
  // na GitHubu.
  const testovaciFirma = await prisma.company.upsert({
    where: { id: 'test-klient' },
    update: {},
    create: {
      id: 'test-klient',
      name: 'Test - klient s.r.o.',
      ratePerPage: 180,
    },
  });

  // Nepouzitelny hash - ucet se odemkne az pozvankou.
  const bezHesla = await bcrypt.hash(randomBytes(24).toString('hex'), 10);

  const TESTOVACI_UCTY = [
    { email: 'ocerecords+herec@gmail.com', name: 'Test - herec', role: 'HEREC' as const, companyId: null },
    { email: 'ocerecords+zvukar@gmail.com', name: 'Test - zvukař', role: 'ZVUKAR' as const, companyId: null },
    {
      email: 'ocerecords+klient@gmail.com',
      name: 'Test - klient',
      role: 'CLIENT' as const,
      companyId: testovaciFirma.id,
    },
    { email: 'ocerecords+produkce@gmail.com', name: 'Test - produkce', role: 'PRODUKCE' as const, companyId: null },
  ];

  for (const ucet of TESTOVACI_UCTY) {
    await prisma.user.upsert({
      where: { email: ucet.email },
      // Existujici testovaci ucet se nepretahuje - kdyz si u nej nekdo zmeni
      // heslo nebo jmeno, seed pri dalsim nasazeni tu zmenu nesmi vratit.
      update: {},
      create: {
        email: ucet.email,
        passwordHash: bezHesla,
        name: ucet.name,
        role: ucet.role,
        companyId: ucet.companyId,
      },
    });
  }

  // Cenik (zadani 5. 9. 2026) - pri prvnim spusteni zalozime vychozi polozky,
  // ktere zaroven slouzi jako typy projektu. Pokud uz v ceniku neco je,
  // nesahame na nej.
  // Zamerne bez importu z src/lib/priceList: seed bezi pres tsx mimo Next.js,
  // kde by se alias "@/..." uvnitr toho souboru nerozresil.
  const RADIOVY_SPOT = 'Výroba rádiového spotu';
  const DEFAULT_PRICE_LIST_ITEMS = [
    'Natáčení a postprodukce audioknihy',
    RADIOVY_SPOT,
    'Natáčení voiceoveru',
  ];
  const priceListCount = await prisma.priceListItem.count();
  if (priceListCount === 0) {
    await prisma.priceListItem.createMany({
      data: DEFAULT_PRICE_LIST_ITEMS.map((name, index) => ({
        name,
        sortOrder: (index + 1) * 10,
        // U radioveho spotu se vyrabi Rodny list (upresneni 9. 9. 2026).
        rodnyList: name === RADIOVY_SPOT,
      })),
      skipDuplicates: true,
    });
  }

  await seedStudios();
  await nastavBarvyStudii();
  await doplnKalendarDoListy();
  await zapniRodnyListURadiovehoSpotu();
  await zalozVzorNataceni();
  await srovnejVzorNataceni();

  // Nová firma se zakládá PŘED backfillCodes, aby jí rovnou přidělil kód MSF.
  await zalozFirmuMatejCerny();
  await britskaFirmaNeplatceDph();
  await backfillCodes();
  await prenesHerceDoSeznamu();
  await skupinaProCelyTym();
  await doplnIkonyTypu();
  await srovnejPriznakFotky();
  await zalozVychoziNavody();
  await zalozDruhyLicence();
  await doplnStudiaZvukaru();
  await doplnZadavateleUkolu();
  await peterTakyZvukar();
  await pristupNaTabule();
  await tabuleDoListy();
  await klientAlbatrosu();
  await dotocenoStrabag();
  await odkazyNaHovory();
  await ranniPrehledOndrejovi();
  await siteJenOndrejovi();
  await akceJenOndrejovi();
  await akceTakyPeterKarolinaHelca();
  await panelHlaskyZatimOndrejovi();
  await brunaUciOndrejAPeter();
  await zalozTechnickeParametry();
  await palubovkaJenOndrejovi();
  await zalozHistoriiPortalu();
  await srovnejJmenaHercuVKalendari();
  await zalozKategorieTechniky();
  await pokladnuVidiKdoBanku();
  await parametrySpravujiOndrejAPeter();
  await schvaleniReklamZvonek();
  await matejStrihaExterne();
  await albatrosCenuUrcujeSam();
  await audiotekaTracklistZTextu();
  await naberBezHudby();
  await stavyProjektuTomasovi();
  await prioritaDveUrovne();
  await seznamPotrebOndrejAPeter();
  await pravoNaSeznamPotrebZnovu();
  await sazbaVsemZvukarum();
  await danielJeNaDohodu();
  await vykazyJenKnihyPeterovi();
  await tracklistOdFiremSHudbou();
  await zvonecekONovemTracklistu();
  await nazvyProjektuVelkymi();
  await vycistiBrnoII();
  await prevezmiGoogleKalendar();
  await brunoZpetneOznamPreposlech();
  await vlozPodpisNaFaktury();
  await podpisNaSmlouvy();
  await backlogZListyDoPrehledu();
  await vedouciPobocek();
  await uzavriKanalyUkoncenychProjektu();
  await pristupyPodleRoli();
  await pristupyDetaily();
  await zvukariJenCteni();
  await matejCernyVedeLondyn();
  await notifikaceReklamnichFirem();
  await audiotaggerUCekameNaOpravy();
  await vyberTerminuTomuKdoHlidaPlan();
  await vratKanalyNedokoncenychProjektu();
  await podilyNaObratu();
  await importujFakturyZCaflou('caflou-2026.json', 'import-faktur-caflou-2026');
  await importujFakturyZCaflou('caflou-2026-duben-cerven.json', 'import-faktur-caflou-2026-b');
  await projektGregorZCaflou();
  await oznacCastiZakazek();
  await klientAudiolibrixu();
  await adresyStudii();
  await pribehyZvukarum();
  await pribehyCelymuTymu();
  await prispevkyNaSiteJenOndrejovi();
  await castiJenTamKdeSeNaCastiFakturuje();
  await londynAnglickyALibry();
  await sloucDvojiteSoukromeChaty();
  await rozdelPreposlechNaNasAKlienta();
  await nazvySeriiVelkymi();
  await vystupyJaecooRadio();
  await vystupyJaecooDorovnaniNazvu();
  await vystupyJaecooZbytek();
  await brunoRazitkoNaStareZpravy();
  await sloucStopyPreposlechuPodleNazvu();
  await dopisZakazkuDoNazvuFaktur();
  await sazbaTomaseIlavskeho();
  await uklidHlaskyGoCardless();
  await sjednotTelefonyLidi();
  await doplnUcetDoVzoruSmluv();

  // Datum dokončení z objednávky do projektu (oprava 22. 9. 2026: objednávka
  // chtěla 17. 11., v projektu bylo 22. 9.). Jednorázově dorovná projekty
  // založené z objednávky, kde datum dokončení chybí nebo je den založení.
  {
    const ZNAMKA = 'objednavky-datum-dokonceni-2026-09-22';
    try {
      const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
      if (!uz) {
        const objednavky = await prisma.order.findMany({
          where: { deadline: { not: null }, caflouProjectId: { not: null } },
          select: { caflouProjectId: true, deadline: true },
        });
        let opraveno = 0;
        for (const o of objednavky) {
          const meta = await prisma.projectMeta.findUnique({
            where: { caflouProjectId: o.caflouProjectId! },
            select: { endDate: true, createdAt: true },
          });
          if (!meta) continue;
          const den = (d: Date) => d.toISOString().slice(0, 10);
          const dnyObjednavky = den(o.deadline!);
          if (meta.endDate && den(meta.endDate) !== den(meta.createdAt)) continue;
          if (meta.endDate && den(meta.endDate) === dnyObjednavky) continue;
          await prisma.projectMeta.update({
            where: { caflouProjectId: o.caflouProjectId! },
            data: { endDate: new Date(`${dnyObjednavky}T00:00:00.000Z`) },
          });
          opraveno += 1;
        }
        await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
        console.log(`  objednavky: datum dokonceni doplneno u ${opraveno} projektu`);
      }
    } catch (err) {
      console.error('Doplneni data dokonceni z objednavek selhalo:', err);
    }
  }

  console.log('Seed hotov.');
  console.log(`  admin ucet: ${adminEmail}${adminResetPassword ? ' (heslo nastaveno z ADMIN_INITIAL_PASSWORD)' : ''}`);
  console.log('  ocerecords@gmail.com / zmente-toto-heslo');
}

/**
 * Studia jako kalendarove zdroje (zadani 8. 9. 2026). Drive to byly ctyri
 * texty v src/lib/roles.ts (HEREC_STUDIOS) - ted je to tabulka, ze ktere se
 * ten seznam odvozuje.
 *
 * Pracovni doba: po-pa 8:00-20:00 napevno, vikendy taky 8:00-20:00, ale
 * s priznakem byArrangement - natacet o vikendu jde jen po domluve se
 * zvukarem, takze to kalendar oznaci a neblokuje.
 *
 * Presety: nejcastejsi frekvence jsou 9-13 a 13-17. Je to jen zkratka na
 * jedno kliknuti, libovolne okno (treba 8-12) jde vytahnout dal.
 *
 * Idempotentni - bezi po kazdem nasazeni, existujici studia nechava byt.
 */
// Barvy podle kalendáře, na který je tým zvyklý z Googlu (21. 9. 2026:
// „ještě nastavme takto barvy kalendáře"). Viz nastavBarvyStudii níž.
const STUDIA: { name: string; shortName: string; location: string; color: string; timezone: string }[] = [
  { name: 'MS Studio - Brno I', shortName: 'Brno I', location: 'Brno', color: '#5422F1', timezone: 'Europe/Prague' },
  { name: 'MS Studio - Brno II', shortName: 'Brno II', location: 'Brno', color: '#D320AE', timezone: 'Europe/Prague' },
  { name: 'MS Studio - Praha', shortName: 'Praha', location: 'Praha', color: '#34C12E', timezone: 'Europe/Prague' },
  { name: 'MS Studio - London', shortName: 'London', location: 'London', color: '#9395F4', timezone: 'Europe/London' },
];

const PRESETY = [
  { label: 'Dopolední', startMinutes: 9 * 60, endMinutes: 13 * 60, sortOrder: 10 },
  { label: 'Odpolední', startMinutes: 13 * 60, endMinutes: 17 * 60, sortOrder: 20 },
];

async function seedStudios() {
  for (const [index, studio] of STUDIA.entries()) {
    const zaznam = await prisma.studio.upsert({
      where: { name: studio.name },
      update: {},
      create: { ...studio, sortOrder: (index + 1) * 10 },
    });

    const maHodiny = await prisma.studioHours.count({ where: { studioId: zaznam.id } });
    if (maHodiny === 0) {
      await prisma.studioHours.createMany({
        data: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          studioId: zaznam.id,
          weekday,
          startMinutes: 8 * 60,
          endMinutes: 20 * 60,
          // 0 = nedele, 6 = sobota
          byArrangement: weekday === 0 || weekday === 6,
        })),
        skipDuplicates: true,
      });
    }

    const maPresety = await prisma.studioSlotPreset.count({ where: { studioId: zaznam.id } });
    if (maPresety === 0) {
      await prisma.studioSlotPreset.createMany({
        data: PRESETY.map((p) => ({ ...p, studioId: zaznam.id })),
      });
    }
  }
}

/**
 * Jednorazove doplneni odkazu Kalendar do listy (zadani 8. 9. 2026:
 * "tak ho tam dej nahoru do listy").
 *
 * Lista je od 8. 9. 2026 na kazdeho uzivatele zvlast. Kdo si ji nekdy
 * upravoval, ma v databazi vlastni radky a VYCHOZI sada se mu uz nepromita -
 * novy odkaz by se mu tedy sam neobjevil. Kdo radky nema, vidi vychozi listu
 * a Kalendar v ni uz je, takze toho se to netyka.
 *
 * Bezi PRAVE JEDNOU za zivot databaze - hlida to zaznam v tabulce Counter.
 * Bez toho by se odkaz vracel po kazdem nasazeni i tomu, kdo si ho schvalne
 * odebral.
 */
/**
 * Jednorazove zapnuti priznaku "Rodny list" u polozky ceniku "Vyroba
 * radioveho spotu" (upresneni 9. 9. 2026: "plati to jen u radiovych spotu").
 *
 * Priznak je novy, takze u ceniku, ktery uz existuje, by zustal vsude vypnuty
 * a Rodny list by se nikdy sam nevyrobil. Tohle ho jednou nastavi u vychozi
 * polozky; dal si to tym prepina v administraci a seed uz do toho nesaha -
 * proto ta znamka v Counteru, stejne jako u doplneni kalendare do listy.
 */
/**
 * Výchozí vzor natáčecího textu (zadání 26. 9. 2026). Zakládá se jen tehdy,
 * když žádný není - dál si ho tým upravuje v administraci a seed do něj
 * nesahá.
 */
async function zalozVzorNataceni() {
  const uz = await prisma.vzorNataceni.count();
  if (uz > 0) return;

  await prisma.vzorNataceni.create({
    data: {
      nazev: VYCHOZI_VZOR_NATACENI.nazev,
      uvod: VYCHOZI_VZOR_NATACENI.uvod,
      blok: VYCHOZI_VZOR_NATACENI.blok,
      vychozi: true,
      poradi: 10,
    },
  });
  console.log('  vzory: zalozen vychozi natacecí text');
}

/**
 * Srovnani vzoru na novou podobu (zadani 26. 9. 2026: „dej pryc tu poradovou
 * cislovku u nadpisu spotu" a datum v uvodu). Prepise se JEN vzor, ktery ma
 * pritom puvodni text slovo od slova - do rucne upraveneho seed nesaha.
 */
async function srovnejVzorNataceni() {
  const vzory = (await prisma.vzorNataceni.findMany({
    select: { id: true, uvod: true, blok: true },
  })) as { id: string; uvod: string | null; blok: string }[];

  let zmeneno = 0;
  for (const v of vzory) {
    const data: { uvod?: string; blok?: string } = {};
    if ((v.uvod ?? '').trim() === STARY_VZOR_NATACENI.uvod.trim()) {
      data.uvod = VYCHOZI_VZOR_NATACENI.uvod;
    }
    if (v.blok.trim() === STARY_VZOR_NATACENI.blok.trim()) {
      data.blok = VYCHOZI_VZOR_NATACENI.blok;
    }
    if (Object.keys(data).length === 0) continue;
    await prisma.vzorNataceni.update({ where: { id: v.id }, data });
    zmeneno += 1;
  }

  if (zmeneno > 0) console.log(`  vzory: srovnan natacecí text (${zmeneno})`);
}

/**
 * Modul Site vidi zatim jen Ondrej (zadani 27. 9. 2026: „zatim uvidim jen
 * ja"). Stejny postup jako u ranniho prehledu - jednou nastavit a dal uz to
 * ma v ruce Administrace.
 */
async function siteJenOndrejovi() {
  const ZNAMKA = 'site-jen-ondrej';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const ondrej = await prisma.user.findFirst({
      where: {
        role: 'ADMIN',
        active: true,
        name: { contains: 'Ondřej Černý', mode: 'insensitive' },
        NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
      },
      select: { id: true, email: true },
    });
    if (!ondrej) {
      console.warn('  site: Ondrejuv ucet nenalezen, modul se nikomu nezapina');
      return;
    }
    await prisma.user.update({ where: { id: ondrej.id }, data: { vidiSite: true } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  site: modul zapnut jen u ${ondrej.email}`);
  } catch (err) {
    console.warn('  site se nepodarilo zapnout:', err);
  }
}

/**
 * AKCE A POZVANKY JEN ONDREJOVI (zadani 25. 11. 2026: „pozvanky na vanocni
 * vecirek… chci to ovladat jen ja").
 *
 * Tentyz postup jako u modulu Site: jednou nastavit a dal uz to ma v ruce
 * Administrace. Priznak je na karte uctu, takze az to ma prevzit nekdo
 * dalsi, nesaha se kvuli tomu do kodu.
 */
async function akceJenOndrejovi() {
  const ZNAMKA = 'akce-jen-ondrej';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const ondrej = await prisma.user.findFirst({
      where: {
        role: 'ADMIN',
        active: true,
        name: { contains: 'Ondřej Černý', mode: 'insensitive' },
        NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
      },
      select: { id: true, email: true },
    });
    if (!ondrej) {
      console.warn('  akce: Ondrejuv ucet nenalezen, sekce se nikomu nezapina');
      return;
    }
    await prisma.user.update({ where: { id: ondrej.id }, data: { spravujeAkce: true } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  akce: sekce zapnuta jen u ${ondrej.email}`);
  } catch (err) {
    console.warn('  akce se nepodarilo zapnout:', err);
  }
}

/**
 * VÁNOČNÍ VEČÍREK VIDÍ I PRODUKCE (zadání 27. 11. 2026: „zpřístupni teď
 * vánoční večírek Peterovi, Karolíně a Helči").
 *
 * Jednorázově, ať to nemusí nikdo doklikávat; dál to řídí zaškrtávátko
 * *Spravuje akce* na kartě uživatele. Hledá se podle příjmení, protože id
 * i tvar e-mailu se v každé databázi liší; komu příznak chybí, ten ho
 * dostane, komu už ho někdo dal, tomu se nic nemění.
 */
/**
 * ZAKÁZKA DO NÁZVU STARÝCH FAKTUR (zadání 16. 12. 2026: „a u všech to uprav
 * zpětně").
 *
 * Nové faktury si název skládají samy (lib/doklady.ts, nazevFaktury), tyhle
 * vystavené dřív se tím ale neopraví - a právě u nich leží v seznamu šest
 * řádků „Natáčení a postprodukce audioknihy" pod sebou.
 *
 * Jede to po stejném pravidle jako u nových, takže faktura, která zakázku
 * v názvu už má, se nemění. Čísla dokladů se nedotýká vůbec - mění se jen
 * předmět.
 *
 * POZOR, MĚNÍ TO I ODESLANÉ FAKTURY. PDF se kreslí až při stažení, takže
 * klient, který si doklad otevře znovu, uvidí nový název. Je to záměr: jinak
 * by se portál a doklad rozešly.
 */
/**
 * JEDNORÁZOVÁ OPRAVA SAZBY (zadání 17. 12. 2026: „potřebuju u Tomáše
 * Ilavského změnit sazbu na 280. V profilu jsme už teď nastavili. Ale
 * potřebuju upravit i zpětně předělat všechny výkazy, které jsou
 * od 1. prosince").
 *
 * Jméno v kódu je tu schválně, a jen tady: je to jednorázová oprava dat,
 * ne pravidlo. Příště se totéž udělá na kartě člověka - sazba má vedle sebe
 * políčko „platí od" a zpětný přepis i zápis do historie si portál udělá sám
 * (viz model SazbaZvukare). Běží jednou, pak to drží známka v Counteru.
 */
/**
 * ČERVENÁ HLÁŠKA O GOCARDLESS U ÚČTŮ, KTERÉ Z NĚJ NEŽIJÍ (19. 12. 2026).
 *
 * Účty napojené na upozornění e-mailem a na nahraný výpis se do 19. 12. 2026
 * taky pokoušela obsloužit stahovací úloha přes GoCardless a u každého zapsala
 * „Přihlášení do GoCardless selhalo (401)" a stav „souhlas vypršel". Na
 * obrazovce to vypadalo, že banka nefunguje, přitom pohyby nosí mail. Úloha je
 * od té verze přeskakuje (lib/bankaServer.ts) a tohle jednou uklidí, co po ní
 * zbylo.
 */
/**
 * TELEFONY V JEDNOM TVARU (zadání 19. 12. 2026: „pojďme předělat ty tel.
 * čísla v jednotném formátu").
 *
 * Každý je psal po svém - „+420 775 939 457", „+420604121823", „776371768".
 * Od téhle verze se při každém uložení srovnají samy (lib/telefon.ts); tohle
 * jednorázově projde, co v databázi leží z dřívějška.
 *
 * Co se nepozná (šest číslic, poznámka u čísla), zůstane, jak to člověk
 * napsal - viz komentář v lib/telefon.ts. Běží jednou, pak to drží známka
 * v Counteru.
 */
async function sjednotTelefonyLidi() {
  const ZNAMKA = 'telefony-jednotny-tvar';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const lide = await prisma.user.findMany({
    where: { phone: { not: null } },
    select: { id: true, phone: true },
  });
  let zmeneno = 0;
  for (const clovek of lide) {
    const novy = sjednotTelefon(clovek.phone);
    if (!novy || novy === clovek.phone) continue;
    await prisma.user.update({ where: { id: clovek.id }, data: { phone: novy } });
    zmeneno += 1;
  }
  if (zmeneno > 0) console.log(`  telefony: srovnano ${zmeneno} cisel`);
  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * ČÍSLO ÚČTU DO VZORŮ SMLUV (zadání 19. 12. 2026: „potřebuju nějak dostat na
 * smlouvy s herci, v podstatě na všechny smlouvy, čísla účtů").
 *
 * Vzory smluv se zakládají jednou a pak si je tým upravuje v portálu, takže
 * se nepřepisují. Tohle do nich jednorázově přidá JEDEN ŘÁDEK s číslem účtu
 * hned pod identifikaci protistrany - a jen tam, kde ještě není. Kdo si vzor
 * mezitím přepsal po svém, o úpravu nepřijde.
 *
 * Staré smlouvy se nechávají být (zadání: „staré smlouvy už nechme") - text
 * podepsané smlouvy je dokument, do kterého se zpětně nesahá.
 */
async function doplnUcetDoVzoruSmluv() {
  const ZNAMKA = 'vzory-smluv-cislo-uctu';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const KOTVA = '{{protistrana_identifikace}}';
  const RADEK = 'Číslo účtu: {{protistrana_ucet}}';
  const vzory = await prisma.contractTemplate.findMany({ select: { id: true, body: true, name: true } });
  let doplneno = 0;
  for (const vzor of vzory) {
    if (vzor.body.includes('{{protistrana_ucet}}')) continue;
    if (!vzor.body.includes(KOTVA)) continue;
    const telo = vzor.body.replace(KOTVA, `${KOTVA}\n${RADEK}`);
    await prisma.contractTemplate.update({ where: { id: vzor.id }, data: { body: telo } });
    doplneno += 1;
    console.log(`  vzor smlouvy „${vzor.name}": doplneno cislo uctu`);
  }
  if (doplneno === 0) console.log('  vzory smluv: cislo uctu uz v nich je, nebo chybi kotva');
  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

async function uklidHlaskyGoCardless() {
  const ZNAMKA = 'banka-mail-bez-gocardless';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const vysledek = await prisma.bankConnection.updateMany({
    where: { institutionId: { in: ['MAIL_UPOZORNENI', 'ABO_VYPIS'] } },
    data: { lastSyncError: null, consentExpiresAt: null, stav: 'AKTIVNI' },
  });
  if (vysledek.count > 0) {
    console.log(`  banka: u ${vysledek.count} napojeni smazana hlaska o GoCardless`);
  }
  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

async function sazbaTomaseIlavskeho() {
  const ZNAMKA = 'sazba-ilavsky-280-od-2026-12-01';
  const SAZBA = 280;
  const OD = new Date('2026-12-01T00:00:00.000Z');
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const lide = await prisma.user.findMany({
      where: { name: { contains: 'Ilavsk', mode: 'insensitive' } },
      select: { id: true, name: true, hourlyRate: true },
    });
    if (lide.length !== 1) {
      console.log(`  sazba Ilavsky: preskoceno, nasel jsem ${lide.length} uctu`);
      return;
    }
    const clovek = lide[0];

    const prepsano = await prisma.timesheetEntry.updateMany({
      where: { userId: clovek.id, date: { gte: OD } },
      data: { hourlyRateSnapshot: SAZBA },
    });
    await prisma.user.update({ where: { id: clovek.id }, data: { hourlyRate: SAZBA } });
    await prisma.sazbaZvukare.create({
      data: {
        userId: clovek.id,
        sazba: SAZBA,
        predchozi: clovek.hourlyRate,
        platiOd: OD,
        prepsanoVykazu: prepsano.count,
        zapsalJmeno: 'nastaveno hromadně',
      },
    });

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  sazba Ilavsky: ${SAZBA} Kc/h od 1. 12., prepsano ${prepsano.count} vykazu`);
  } catch (err) {
    console.error('Oprava sazby selhala:', err);
  }
}

async function dopisZakazkuDoNazvuFaktur() {
  const ZNAMKA = 'faktury-zakazka-v-nazvu-2026-12-16';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const faktury = await prisma.invoice.findMany({
      where: { projectName: { not: null } },
      select: { id: true, subject: true, projectName: true },
    });

    let zmeneno = 0;
    for (const f of faktury) {
      const novy = nazevFaktury(f.subject, f.projectName);
      if (!novy || novy === f.subject) continue;
      await prisma.invoice.update({ where: { id: f.id }, data: { subject: novy } });
      zmeneno += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  faktury: zakazka dopsana do nazvu u ${zmeneno} z ${faktury.length} dokladu`);
  } catch (err) {
    console.warn('  zakazku do nazvu faktur se nepodarilo dopsat:', err);
  }
}

async function akceTakyPeterKarolinaHelca() {
  const ZNAMKA = 'akce-produkce-2026-11-27';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: {
        active: true,
        OR: [
          { name: { contains: 'Dratva', mode: 'insensitive' } },
          { name: { contains: 'Zbořilová', mode: 'insensitive' } },
          { name: { contains: 'Rychlík', mode: 'insensitive' } },
        ],
      },
      data: { spravujeAkce: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  akce: sekce zapnuta u dalsich ${vysledek.count} uctu`);
  } catch (err) {
    console.warn('  akce se nepodarilo zapnout produkci:', err);
  }
}

/**
 * BRUNA ZATÍM UČÍ ONDŘEJ A PETER (zadání 29. 11. 2026: „když mu třeba Peter
 * něco napíše, ať si to zafixuje… jen vybraní lidé").
 *
 * Jednorázově, ať to nemusí nikdo doklikávat; dál to řídí zaškrtávátko
 * *Smí učit Bruna* na kartě uživatele, záložka Přístupy. Komu příznak chybí,
 * ten ho dostane; komu už ho někdo dal, tomu se nic nemění.
 */
async function brunaUciOndrejAPeter() {
  const ZNAMKA = 'bruno-uci-2026-11-29';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: {
        active: true,
        OR: [
          { email: { startsWith: 'ondrej.cerny@', mode: 'insensitive' } },
          { name: { contains: 'Dratva', mode: 'insensitive' } },
        ],
      },
      data: { uciBruna: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  bruno: ucit ho smi ${vysledek.count} uctu`);
  } catch (err) {
    console.warn('  bruno: pravo ucit se nepodarilo nastavit:', err);
  }
}

/**
 * HLÁŠKY Z PANELU U STOLU ZATÍM JEN ONDŘEJOVI (zadání 29. 11. 2026:
 * „dodělej zaškrtávátka a zatím to zaškrtni mě").
 *
 * Jednorázově, ať to nemusí nikdo doklikávat; dál to řídí zaškrtávátka
 * v kartě akce, záložka Co nakoupit. Akce, kde už někdo někoho zaškrtl,
 * se nechají být - seed nemá přepisovat, co si pořadatel nastavil.
 */
async function panelHlaskyZatimOndrejovi() {
  const ZNAMKA = 'panel-prijemci-2026-11-29';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const ondrej = await prisma.user.findFirst({
      where: { active: true, email: { startsWith: 'ondrej.cerny@', mode: 'insensitive' } },
      select: { id: true },
    });
    if (!ondrej) {
      console.log('  panel: Ondrejuv ucet nenalezen, prijemci se nechavaji prazdni');
      return;
    }
    const akce = (await prisma.akce.findMany({
      select: { id: true, panelPrijemci: true },
    })) as { id: string; panelPrijemci: unknown }[];
    let zmeneno = 0;
    for (const a of akce) {
      const uzNekdo = Array.isArray(a.panelPrijemci) && a.panelPrijemci.length > 0;
      if (uzNekdo) continue;
      await prisma.akce.update({ where: { id: a.id }, data: { panelPrijemci: [ondrej.id] } });
      zmeneno += 1;
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  panel: hlasky u ${zmeneno} akci chodi zatim Ondrejovi`);
  } catch (err) {
    console.warn('  panel: prijemce se nepodarilo nastavit:', err);
  }
}

/**
 * LONDÝNSKÁ FIRMA FAKTURUJE ANGLICKY A V LIBRÁCH (zadání 19. 10. 2026:
 * „potřebuju, aby všechny dokumenty, které se vystavují za MS studio London,
 * byly v angličtině a primárně v librách" — a pak „však to rovnou nastav").
 *
 * Nastaví se to JEDNOU, ne při každém nasazení: od té chvíle to má v ruce
 * Administrace (Doklady → Moje firmy), stejně jako u ostatních jednorázových
 * srovnání. Kdyby to seed přepisoval pořád, nešlo by to v portálu změnit.
 *
 * Hledá se podle názvu, protože id naší firmy je v každé databázi jiné.
 * Žádná londýnská firma = nic se nestane a seed jede dál; vymýšlet si, která
 * z firem to asi je, by bylo horší než neudělat nic.
 */
async function londynAnglickyALibry() {
  const ZNAMKA = 'london-en-gbp';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const firmy = (await prisma.issuerCompany.findMany({
      where: { name: { contains: 'London', mode: 'insensitive' } },
      select: { id: true, name: true },
    })) as { id: string; name: string }[];

    if (firmy.length === 0) {
      console.warn('  London: nase firma s tim nazvem nenalezena, nic se nenastavuje');
      return;
    }

    for (const f of firmy) {
      await prisma.issuerCompany.update({
        where: { id: f.id },
        data: { defaultJazyk: 'EN', defaultCurrency: 'GBP' },
      });
      console.log(`  London: ${f.name} fakturuje anglicky a v GBP`);
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  London: nastaveni jazyka a meny se nepodarilo:', err);
  }
}

/**
 * DVA ROZHOVORY S TÝMŽ ČLOVĚKEM SE SLIJÍ DO JEDNOHO (zadání 20. 10. 2026:
 * „Peter má v chatu dvě konverzace s jednou Helčou").
 *
 * Soukromý rozhovor se před založením hledal dotazem „konverzace, kde jsou
 * oba". Správně, ale ne atomicky: dva požadavky ve stejnou chvíli nenašly nic
 * obě a založily dva. Od 20. 10. 2026 to hlídá `Conversation.parKlic`
 * s unikátním indexem; tohle uklidí, co vzniklo do té doby.
 *
 * JAK SE SLÉVÁ: zůstává NEJSTARŠÍ rozhovor dvojice - ten, co lidi mají
 * v seznamu nahoře a znají ho. Zprávy z mladších se do něj přesunou (nic se
 * nemaže, jen mění konverzaci), členství se dotáhne, kdyby v mladším byl
 * někdo navíc, a prázdný mladší se smaže. Čas poslední zprávy se dopočítá,
 * ať rozhovor neskočí na konec seznamu.
 *
 * NA CO SE NESAHÁ: rozhovor, který má v sobě víc než dva lidi (to není
 * dvojice), a případ, kdy jsou „dvě Helčy" ve skutečnosti DVA ÚČTY. Druhý
 * případ tahle úprava nepozná ani poznat nemá - dvojice jsou pak různé a
 * správně mají každá svůj rozhovor; to se řeší sloučením účtů v Uživatelích.
 */
async function sloucDvojiteSoukromeChaty() {
  const ZNAMKA = 'chat-soukrome-dvojice-2026-10-20';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const rozhovory = (await prisma.conversation.findMany({
      where: { kind: 'SOUKROMA' },
      select: {
        id: true,
        createdAt: true,
        parKlic: true,
        members: { select: { userId: true } },
      },
      orderBy: { createdAt: 'asc' },
    })) as {
      id: string;
      createdAt: Date;
      parKlic: string | null;
      members: { userId: string }[];
    }[];

    /** Dvojice -> rozhovory od nejstaršího. Jiné počty členů se přeskakují. */
    const podleDvojice = new Map<string, { id: string; clenove: string[] }[]>();
    for (const r of rozhovory) {
      const lide = [...new Set(r.members.map((m) => m.userId))].sort();
      if (lide.length !== 2) continue;
      const klic = lide.join(':');
      const seznam = podleDvojice.get(klic) ?? [];
      seznam.push({ id: r.id, clenove: lide });
      podleDvojice.set(klic, seznam);
    }

    let slouceno = 0;
    let doplneno = 0;

    for (const [klic, seznam] of podleDvojice) {
      const [zustava, ...navic] = seznam;

      for (const duplicita of navic) {
        // Zpravy pod nejstarsi rozhovor - nic se nemaze.
        await prisma.message.updateMany({
          where: { conversationId: duplicita.id },
          data: { conversationId: zustava.id },
        });
        // Clenstvi uz v nejstarsim je (tataz dvojice), takze staci smazat -
        // ConversationMember visi na konverzaci kaskadou.
        await prisma.conversation.delete({ where: { id: duplicita.id } });
        slouceno += 1;
      }

      if (navic.length > 0) {
        const posledni = await prisma.message.findFirst({
          where: { conversationId: zustava.id },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
        if (posledni) {
          await prisma.conversation.update({
            where: { id: zustava.id },
            data: { lastMessageAt: posledni.createdAt },
          });
        }
      }

      // Klic doplnime i tam, kde zadna duplicita nebyla - aby zavora platila
      // pro vsechny rozhovory, ne jen pro nove zalozene.
      try {
        await prisma.conversation.update({ where: { id: zustava.id }, data: { parKlic: klic } });
        doplneno += 1;
      } catch {
        // Klic uz nekdo ma (zbytek po drivejsim behu) - nic se nedeje.
      }
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    if (slouceno > 0 || doplneno > 0) {
      console.log(`  chat: slouceno ${slouceno} dvojitych rozhovoru, klic doplnen u ${doplneno}`);
    }
  } catch (err) {
    console.warn('  chat: slouceni dvojitych rozhovoru se nepodarilo:', err);
  }
}

async function zapniRodnyListURadiovehoSpotu() {
  const ZNAMKA = 'cenik-backfill-rodny-list';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const polozka = await prisma.priceListItem.findUnique({
    where: { name: 'Výroba rádiového spotu' },
    select: { id: true, rodnyList: true },
  });
  if (polozka && !polozka.rodnyList) {
    await prisma.priceListItem.update({ where: { id: polozka.id }, data: { rodnyList: true } });
    console.log('  cenik: u "Výroba rádiového spotu" zapnut Rodný list');
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * NOTIFIKACE U REKLAMNÍCH FIREM (zadání 1. 10. 2026: „nastav u všech firem,
 * pro které děláme reklamu, defaultně notifikaci jen při stavu dokončeno-ke
 * schválení").
 *
 * U reklamy je jediný okamžik, kdy má klientovi něco přijít: spot je hotový
 * a čeká na schválení. Zprávy o natáčení a střihu jsou u zakázky, která se
 * udělá za den, jen šum.
 *
 * FIRMA, KTERÁ DĚLÁ JEN REKLAMU, se uklidí celá - ostatní stavy se vypnou.
 * Firma, která dělá i audioknihy, dostane tenhle stav navíc a nic se jí
 * nemaže: její audioknihová nastavení se zadání netýkají.
 */
async function notifikaceReklamnichFirem() {
  const ZNAMKA = 'notifikace-reklama-ke-schvaleni';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const STAV = 'Dokončeno - ke schválení';
  const firmy = await prisma.company.findMany({
    where: { type: 'KLIENT', dealsAds: true },
    select: { id: true, name: true, dealsAudiobooks: true },
  });

  for (const f of firmy) {
    await prisma.notifikaceFirmy.upsert({
      where: { companyId_stav: { companyId: f.id, stav: STAV } },
      update: { komu: 'KLIENT' },
      create: { companyId: f.id, stav: STAV, komu: 'KLIENT' },
    });
    if (!f.dealsAudiobooks) {
      await prisma.notifikaceFirmy.updateMany({
        where: { companyId: f.id, stav: { not: STAV } },
        data: { komu: 'NIKAM' },
      });
    }
    console.log(`  notifikace reklamy: ${f.name}${f.dealsAudiobooks ? ' (jen doplneno)' : ''}`);
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * PŘÍSPĚVKY NA SÍTĚ ZATÍM JEN ONDREJOVI (zadání 6. 10. 2026: „všem
 * ostatním vypni zatím ty příspěvky na sítě. Nech jim jenom možnost
 * pracovat s příběhy na instagram. Tu sekci velkého přidávání
 * příspěvků ještě doladíme později").
 *
 * Plátno a šablony v Sítích nejsou hotové, takže se právo
 * SITE.PRISPEVKY odebírá všem kromě superadminů. Příběhy
 * (SITE.PRIBEHY_*) zůstávají - o ty tu vůbec nejde.
 *
 * Ondřejovi modul otevírá příznak `vidiSite` na kartě, ne tenhle seznam,
 * takže se mu nic nezavře.
 */
async function prispevkyNaSiteJenOndrejovi() {
  const ZNAMKA = 'site-prispevky-jen-superadmin-2026-10-06';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const lide = (await prisma.user.findMany({
    where: { pristupy: { has: 'SITE.PRISPEVKY' } },
    select: { id: true, name: true, email: true, superadmin: true, pristupy: true },
  })) as { id: string; name: string | null; email: string | null; superadmin: boolean | null; pristupy: string[] | null }[];

  for (const u of lide) {
    if (u.superadmin) continue;
    const nove = (u.pristupy ?? []).filter((k) => k !== 'SITE.PRISPEVKY');
    await prisma.user.update({ where: { id: u.id }, data: { pristupy: nove } });
    console.log(`  prispevky na site odebrany: ${u.name || u.email}`);
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * NA INSTAGRAM SMÍ CELÝ TÝM (zadání 6. 10. 2026: „nemusíme to nechávat
 * schvalovat. Všichni z týmu by měli mít možnost to tam dát").
 *
 * Zvukaři právo dostali už předtím, teď se doplňuje produkci a správcům.
 * Schvalování (SITE.PRIBEHY_SCHVALIT) se nerozdává - od téhle chvíle už
 * nerozhoduje o vyvěšení, zůstává jen pro mazání cizích příběhů.
 */
async function pribehyCelymuTymu() {
  const ZNAMKA = 'pribehy-instagram-cely-tym-2026-10-06';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const lide = (await prisma.user.findMany({
    where: { active: true, role: { in: ['ADMIN', 'PRODUKCE', 'ZVUKAR'] } },
    select: { id: true, name: true, email: true, role: true, pristupy: true },
  })) as { id: string; name: string | null; email: string | null; role: string; pristupy: string[] | null }[];

  for (const u of lide) {
    const ma = u.pristupy ?? [];
    if (ma.includes('SITE.PRIBEHY_POSLAT')) continue;
    // Prazdny seznam znamena "jeste nenastaveno" - dosadi se cela vychozi sada.
    const nove =
      ma.length > 0
        ? Array.from(new Set([...ma, 'SITE', 'SITE.PRIBEHY_POSLAT']))
        : Array.from(new Set(VYCHOZI_PRISTUPY[u.role] ?? []));
    await prisma.user.update({ where: { id: u.id }, data: { pristupy: nove } });
    console.log(`  pribehy na Instagram: ${u.name || u.email}`);
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * PŘÍBĚHY NA INSTAGRAM ZVUKAŘŮM (zadání 6. 10. 2026: „můžeme dát
 * zvukařům přístup, aby mohli posílat na instagram příběhy, aniž by měli
 * přístup na instagram?").
 *
 * Nové právo SITE.PRIBEHY_POSLAT je ve výchozí sadě role ZVUKAR, ale ta platí
 * jen pro účty s prázdným seznamem - tedy pro ty, které teprve vzniknou.
 * Stávajícím zvukařům by ho Ondřej musel naklikávat jednomu po druhém.
 *
 * SCHVALOVANÍ SE NEROZDÁVÁ. Vyvěšování (SITE.PRIBEHY_SCHVALIT) zůstává na
 * superadminovi a na tom, komu se zaškrtne na kartě - celý smysl zadání je,
 * že zvukař příběh pošle, ale na účet se nedostane.
 */
async function pribehyZvukarum() {
  const ZNAMKA = 'pribehy-instagram-zvukarum-2026-10-06';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const zvukari = (await prisma.user.findMany({
    where: { active: true, role: 'ZVUKAR' },
    select: { id: true, name: true, email: true, pristupy: true },
  })) as { id: string; name: string | null; email: string | null; pristupy: string[] | null }[];

  for (const z of zvukari) {
    const ma = z.pristupy ?? [];
    if (ma.includes('SITE.PRIBEHY_POSLAT')) continue;
    /**
     * PRÁZDNÝ SEZNAM SE NESMÍ PŘEPSAT JEN NOVÝM PRÁVEM. Prázdno znamená
     * „ještě nenastaveno" a portál za něj dosazuje celou výchozí sadu role
     * (viz maPristup v lib/pristupy.ts) - zápisem dvou klíčů by takový účet
     * o projekty, kalendář i studia přišel.
     */
    const nove =
      ma.length > 0
        ? Array.from(new Set([...ma, 'SITE', 'SITE.PRIBEHY_POSLAT']))
        : Array.from(new Set(VYCHOZI_PRISTUPY.ZVUKAR));
    await prisma.user.update({ where: { id: z.id }, data: { pristupy: nove } });
    console.log(`  pribehy na Instagram: ${z.name || z.email}`);
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * ODKAZ NA AUDIOTAGGER U „ČEKÁME NA OPRAVY" (zadání 1. 10. 2026: „tady by měl
 * být odkaz na audiotagger stále").
 *
 * Výchozí hodnota se mění ve vzoryZprav.ts, jenže ta platí jen pro vzor, který
 * zaškrtávátko nikdy neměl nastavené (sloupec je null). Vzor, který se někdy
 * uložil s vypnutým tlačítkem, by o něj přišel - proto tenhle jednorázový
 * zápis.
 */
async function audiotaggerUCekameNaOpravy() {
  const ZNAMKA = 'vzor-audiotagger-cekame-na-opravy';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const zmeneno = await prisma.vzorZpravy.updateMany({
    where: { stav: 'Čekáme na opravy', druh: 'AUDIOKNIHA' },
    data: { audiotagger: true },
  });
  if (zmeneno.count > 0) console.log(`  vzor „Čekáme na opravy": AudioTagger zapnut (${zmeneno.count})`);

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * MAIL O VÝBĚRU TERMÍNŮ TOMU, KDO PLÁN HLÍDÁ (připomínka Heleny 5. 10. 2026:
 * „potřebuju dostávat mailem notifikace o vyplnění termínů").
 *
 * Nový přepínač je standardně vypnutý, takže by si ho Helena musela nejdřív
 * najít — a právě proto, že ho nenašla, tu připomínku poslala. Zapne se proto
 * jednorázově každému z týmu, kdo už dostává zprávy o dotočení: to je přesně
 * ten, kdo natáčecí plán hlídá. Kdo o to nestojí, odškrtne si to v Můj účet.
 */
async function vyberTerminuTomuKdoHlidaPlan() {
  const ZNAMKA = 'notifikace-vyber-terminu-2026-10-05';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const zmeneno = await prisma.user.updateMany({
    where: { active: true, dostavaDotoceno: true, role: { in: ['ADMIN', 'ZVUKAR', 'PRODUKCE'] } },
    data: { dostavaVyberTerminu: true },
  });
  if (zmeneno.count > 0) console.log(`  notifikace o vyberu terminu zapnuta (${zmeneno.count})`);

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * KANÁLY NEDOKONČENÝCH PROJEKTŮ ZPÁTKY DO SEZNAMU (oprava 6. 10. 2026:
 * „nejde otevřít v chatu kanál Nástroje pro život").
 *
 * Od 28. 9. se kanál zavíral při každém stavu mimo seznam aktivních - tedy
 * i u „Dotočeno" nebo „Dokončeno - ke schválení", kde práce běží dál. Kanály
 * takových projektů v databázi zůstaly zavřené a samy se neotevřou, protože
 * stav už se podruhé nepřehazuje. Tohle je jednorázově vrátí; napravovat se
 * tím nedá nic jiného, zavírá je jedině přechod projektu do dokončeného stavu.
 *
 * Projekty opravdu dokončené (`finished`) zůstávají zavřené.
 */
async function vratKanalyNedokoncenychProjektu() {
  const ZNAMKA = 'kanaly-nedokoncenych-projektu-2026-10-06';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const bezici = await prisma.projectMeta.findMany({
    where: { finished: false },
    select: { caflouProjectId: true },
  });
  const idProjektu = bezici.map((p) => p.caflouProjectId);

  if (idProjektu.length > 0) {
    const kanaly = await prisma.conversation.updateMany({
      where: { kind: 'PROJEKT', caflouProjectId: { in: idProjektu }, NOT: { uzavrenoAt: null } },
      data: { uzavrenoAt: null },
    });
    const dotazy = await prisma.conversation.updateMany({
      where: { kind: 'DOTAZ', dotazProjektId: { in: idProjektu }, NOT: { uzavrenoAt: null } },
      data: { uzavrenoAt: null },
    });
    if (kanaly.count > 0 || dotazy.count > 0) {
      console.log(`  chat: vraceno ${kanaly.count} kanalu projektu a ${dotazy.count} kanalu dotazu`);
    }
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * PODÍLY NA OBRATU (zadání 6. 10. 2026: „potřebuju ještě dát Peterovi
 * a Karolíně do Přehledů záložku Moje bonusy… Karolína 2 % a Peter 4 %").
 *
 * Jednorázově, ať to nemusí nikdo doklikávat; dál se to mění na kartě
 * uživatele (pole Podíl na obratu). Komu už podíl vyplněný je, toho se tohle
 * nedotkne - přepsat ručně zadané číslo by bylo horší než ho nedoplnit.
 */
async function podilyNaObratu() {
  const ZNAMKA = 'podily-na-obratu-2026-10-06';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const podily: { email: string; procento: number }[] = [
    { email: 'karolina.zborilova@mediaspace.cz', procento: 2 },
    { email: 'peter.dratva@mediaspace.cz', procento: 4 },
  ];

  for (const p of podily) {
    const zmeneno = await prisma.user.updateMany({
      where: { email: p.email, podilNaObratu: null },
      data: { podilNaObratu: p.procento },
    });
    if (zmeneno.count > 0) console.log(`  podil na obratu ${p.procento} % -> ${p.email}`);
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

async function doplnKalendarDoListy() {
  const ZNAMKA = 'menu-backfill-kalendar';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  // Kalendar vidi jen tym Mediaspace - viz PAGE_ACCESS v src/lib/menu.ts.
  const uzivatele = await prisma.user.findMany({
    where: { role: { in: ['ADMIN', 'PRODUKCE', 'ZVUKAR'] } },
    select: { id: true },
  });

  for (const u of uzivatele) {
    const radky = await prisma.userMenuItem.findMany({ where: { userId: u.id } });
    if (radky.length === 0) continue; // vychozi lista, Kalendar uz v ni je
    if (radky.some((r) => r.href === '/kalendar')) continue;
    const posledni = radky.reduce((max, r) => Math.max(max, r.sortOrder), 0);
    await prisma.userMenuItem.create({
      data: { userId: u.id, label: 'Kalendář', href: '/kalendar', sortOrder: posledni + 10 },
    });
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * Verejna citelna ID (zadani 5. 9. 2026) - viz src/lib/codes.ts pro stejnou
 * logiku pouzivanou z aplikacniho kodu. Tady je zamerne zduplikovana (misto
 * importu z src/lib), aby seed skript nezavisel na alias-resolveni "@/..." v
 * behovem prostredi tsx. Dopocita chybejici kody vsem zaznamum, ktere je
 * jeste nemaji (existujici data pred zavedenim teto funkce, i nove seedovane
 * demo ucty vyse) - podle poradi zalozeni. Idempotentni, muze bezet pri
 * kazdem deployi.
 */
async function nextSeedCode(prefix: 'F' | 'I' | 'H' | 'K'): Promise<string> {
  const counter = await prisma.counter.upsert({
    where: { name: prefix },
    create: { name: prefix, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `MS${prefix}${String(counter.value).padStart(4, '0')}`;
}

function codePrefixForSeedRole(role: string): 'I' | 'H' | 'K' {
  if (role === 'HEREC') return 'H';
  if (role === 'CLIENT') return 'K';
  return 'I';
}

/**
 * NOVÝ KLIENT MATEJ CERNY (zadání 30. 12. 2026: „přidej mi Mateje do firem,
 * ať mu můžu vystavit fakturu").
 *
 * Jednorázové založení karty z fakturačních údajů, které poslal: živnostník
 * (sole trader) z Londýna, neplátce DPH. Běží jednou, pak to drží známka
 * v Counteru; kdyby firma toho jména už v portálu byla, nesahá se na ni.
 *
 * PSČ se píše „E1 6RU" i když v podkladu stálo „E16RU" - britská PSČ mají
 * mezeru před posledními třemi znaky a na faktuře má adresa stát tak, jak ji
 * přečte pošta.
 *
 * MĚNA LIBRA, protože je to britský živnostník a fakturuje se mu z MS STUDIO
 * LONDON LTD. Na samotném dokladu se měna vybírá znovu, tohle je jen
 * předvyplnění.
 */
async function zalozFirmuMatejCerny() {
  const ZNAMKA = 'firma-matej-cerny';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const JMENO = 'Matej Cerny';
  const stava = await prisma.company.findFirst({ where: { name: JMENO }, select: { id: true } });
  if (!stava) {
    await prisma.company.create({
      data: {
        name: JMENO,
        type: 'KLIENT',
        addressStreet: '130A Brick Lane',
        addressCity: 'London',
        addressZip: 'E1 6RU',
        addressCountry: 'GB',
        // Sole trader, VAT status: Not VAT registered - bez IČ a DIČ.
        vatPayer: false,
        mena: 'GBP',
      },
    });
    console.log('  firma: zalozen klient Matej Cerny (Londyn)');
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

/**
 * BRITSKA FIRMA NENI PLATCE DPH (jednorazove, 30. 12. 2026).
 *
 * Ondrej: „u LTD zatim nejsme platci DPH" - na karte nasi fakturacni firmy
 * ale zustalo zaskrtnuti z vychoziho nastaveni, takze nova polozka nabizela
 * 21 %. Od ted se vychozi sazba bere podle tohohle priznaku (lib/doklady.ts),
 * takze ho srovnavame podle ZEME, ne podle jmena firmy. Az se Ltd k DPH
 * prihlasi, zaskrtne se to na karte zpatky a tahle migrace uz nebezi.
 */
async function britskaFirmaNeplatceDph() {
  const ZNAMKA = 'britska-firma-neplatce-dph';
  const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
  if (uz) return;

  const upraveno = await prisma.issuerCompany.updateMany({
    where: { addressCountry: 'GB', vatPayer: true },
    data: { vatPayer: false },
  });
  if (upraveno.count > 0) {
    console.log(`  doklady: britska firma oznacena jako neplatce DPH (${upraveno.count})`);
  }

  await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
}

async function backfillCodes() {
  const companiesWithoutCode = await prisma.company.findMany({
    where: { code: null },
    orderBy: { createdAt: 'asc' },
  });
  for (const c of companiesWithoutCode) {
    const code = await nextSeedCode('F');
    await prisma.company.update({ where: { id: c.id }, data: { code } });
  }

  // --- Bruno, asistent studia (zadani 12. 9. 2026) ---
  //
  // Ucet je tu proto, aby Bruno mohl psat do chatu jako kdokoliv jiny a bylo
  // poznat, ze to pise on. PRIHLASIT SE POD NIM NEJDE: heslo je nahodne a
  // nikde se neuklada, takze ani nahodou nesedne na nic, co by nekdo zkusil.
  // Ucet je zaroven neaktivni, takze ho odmitne i prihlasovaci formular.
  const brunoHash = await bcrypt.hash(randomBytes(24).toString('hex'), 10);
  // Fotka lezi v public/bruno-znacka.png a v uctu je na ni jen odkaz.
  // NAZEV SOUBORU NESE PODOBU, ne jen jmeno: kdyz se Bruno prekresli, musi se
  // zmenit i adresa. Pri prvnim prekresleni zustal soubor „bruno.png" a lidem
  // se dal ukazovala stara podoba z mezipameti prohlizece i z CDN. Fotky lidi se
  // drzi jako data: URL primo v databazi, ale u Bruna by to byl zbytecne
  // vlozeny obrazek v seedu - takhle je kreslena podoba verzovana v repu
  // a da se kdykoliv prekreslit bez zasahu do databaze.
  const brunoFotka = `${(process.env.NEXTAUTH_URL || 'https://www.msportal.cz').replace(/\/$/, '')}/bruno-znacka.png`;
  await prisma.user.upsert({
    where: { email: 'bruno@mediaspace.cz' },
    update: { name: 'Bruno', role: 'ROBOT', active: true, photoUrl: brunoFotka },
    create: {
      email: 'bruno@mediaspace.cz',
      passwordHash: brunoHash,
      name: 'Bruno',
      role: 'ROBOT',
      active: true,
      photoUrl: brunoFotka,
    },
  });

  const usersWithoutCode = await prisma.user.findMany({
    where: { code: null },
    orderBy: { createdAt: 'asc' },
  });
  for (const u of usersWithoutCode) {
    const code = await nextSeedCode(codePrefixForSeedRole(u.role));
    await prisma.user.update({ where: { id: u.id }, data: { code } });
  }
}

/**
 * Srovná příznak „má fotku" s tím, co je v databázi (12. 9. 2026).
 *
 * Fotky jsou uložené jako data: URL a mají desítky kilobajtů. Seznamy si
 * o ně dřív říkaly při každém doptání chatu, i když do prohlížeče posílaly
 * jen adresu — a Supabase to počítal jako odchozí přenos, až organizace
 * přerostla kvótu. Teď se v seznamech vybírá jen tenhle příznak.
 *
 * Běží při každém nasazení, je to jediný příkaz a srovná i fotky nahrané
 * mimo portál (třeba přímo v databázi).
 */
async function srovnejPriznakFotky() {
  const zmeneno = await prisma.$executeRawUnsafe(
    `UPDATE "User" SET "maFotku" = ("photoUrl" IS NOT NULL AND "photoUrl" <> '')
     WHERE "maFotku" <> ("photoUrl" IS NOT NULL AND "photoUrl" <> '')`,
  );
  if (zmeneno > 0) console.log(`  priznak fotky srovnan u ${zmeneno} uzivatelu`);
}

/**
 * JEDNORÁZOVÉ VYČIŠTĚNÍ KALENDÁŘE BRNA II (zadání 20. 9. 2026: „všechno
 * v Brně II teď vymaž a pak půjdem na události v Brně II" - upřesněno:
 * úplně všechno, i natáčení z nabídek herců).
 *
 * Běží JEDNOU (značka v Counteru), a to PŘED převzetím Google kalendáře -
 * události Brna II, které se převezmou potom, už zůstanou.
 *
 * Smaže:
 *  - všechny události studia (ruční i převzaté),
 *  - všechny termíny z nabídek herců v Brně II (nabídnuté, vybrané i potvrzené).
 * Nabídka, které tím nezbyde žádný termín, se vrátí do konceptu (DRAFT) -
 * herec ji nevidí a produkce ji může poslat znovu.
 *
 * Nic se neztratí nadobro: všechno, co se maže, se napřed uloží do Archivu
 * (Admin ▸ Archiv, druh „Kalendář studia").
 */
async function vycistiBrnoII() {
  const ZNAMKA = 'kalendar-vycisteni-brno-ii-2026-09-20';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const studio = await prisma.studio.findUnique({ where: { name: 'MS Studio - Brno II' }, select: { id: true } });
    if (!studio) {
      await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
      return;
    }

    const [bloky, sloty] = await Promise.all([
      prisma.studioBlock.findMany({ where: { studioId: studio.id } }),
      prisma.recordingSlot.findMany({ where: { studioId: studio.id } }),
    ]);

    if (bloky.length + sloty.length > 0) {
      await prisma.archiv.create({
        data: {
          druh: 'KALENDAR',
          nazev: 'MS Studio - Brno II',
          puvodniId: studio.id,
          souhrn: `${bloky.length}x událost studia, ${sloty.length}x termín z nabídky`,
          pocetZaznamu: bloky.length + sloty.length,
          obsah: JSON.parse(JSON.stringify({ udalosti: bloky, terminy: sloty })),
          uzivatelJmeno: 'Vyčištění kalendáře (seed)',
        },
      });
    }

    const dotceneNabidky = Array.from(new Set(sloty.map((s) => s.requestId)));
    await prisma.$transaction([
      prisma.studioBlock.deleteMany({ where: { studioId: studio.id } }),
      prisma.recordingSlot.deleteMany({ where: { studioId: studio.id } }),
    ]);

    // Nabidka bez jedineho terminu -> zpet do konceptu.
    let doKonceptu = 0;
    for (const requestId of dotceneNabidky) {
      const zbyva = await prisma.recordingSlot.count({ where: { requestId } });
      if (zbyva === 0) {
        await prisma.recordingRequest.update({ where: { id: requestId }, data: { status: 'DRAFT' } });
        doKonceptu += 1;
      }
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(
      `  brno II: smazano ${bloky.length} udalosti a ${sloty.length} terminu (archivovano), ${doKonceptu} nabidek do konceptu`,
    );
  } catch (err) {
    console.warn('  vycisteni Brna II se nepodarilo:', err);
  }
}

/**
 * PŘEVZETÍ STARÉHO GOOGLE KALENDÁŘE (zadání 20. 9. 2026). Data jsou
 * v prisma/importKalendare/googleKalendar.ts, rozbor textu v
 * src/lib/importGoogleKalendar.ts.
 *
 * - Natáčení / střih se zapíšou jako událost studia (StudioBlock) s druhem
 *   NATACENI / STRIH, stejně jako ručně zapsaná událost v Kalendáři.
 * - Herec, zvukař a projekt se napárují na účty a projekty v portálu podle
 *   jména (bez diakritiky a titulů). Co se nenapáruje, zůstane jako text.
 * - Každý řádek má klíč (importKlic): založí se jednou, opravený řádek se
 *   přepíše, smazaný řádek zmizí. Ruční události se nemění.
 */
async function prevezmiGoogleKalendar() {
  try {
    const [studia, lide, projekty] = await Promise.all([
      prisma.studio.findMany({ select: { id: true, name: true, shortName: true } }),
      prisma.user.findMany({ where: { active: true }, select: { id: true, name: true, role: true } }),
      prisma.projectMeta.findMany({
        where: { name: { not: null } },
        select: { caflouProjectId: true, name: true, finished: true },
      }),
    ]);

    const smazane = new Set(
      (await prisma.smazanyImport.findMany({ select: { importKlic: true } })).map((x) => x.importKlic),
    );

    const najdiStudio = (nazev: string) =>
      studia.find((s) => srovnej(s.shortName ?? '') === srovnej(nazev) || srovnej(s.name) === srovnej(nazev)) ??
      studia.find((s) => srovnej(s.name).endsWith(srovnej(nazev)));
    const najdiCloveka = (jmeno: string | null, role: string[]) => {
      if (!jmeno) return null;
      const hledane = srovnej(jmeno);
      const shody = lide.filter((u) => role.includes(u.role) && srovnej(bezTitulu(u.name)) === hledane);
      return shody.length === 1 ? shody[0] : null;
    };
    const najdiProjekt = (nazev: string) => {
      const hledane = srovnej(nazev);
      if (!hledane) return null;
      const presne = projekty.filter((p) => srovnej(p.name ?? '') === hledane);
      const zacina = presne.length ? presne : projekty.filter((p) => srovnej(p.name ?? '').startsWith(hledane + ' '));
      // Radeji rozpracovany; kdyz je jich vic, nehada se.
      const kandidati = zacina.filter((p) => !p.finished).length ? zacina.filter((p) => !p.finished) : zacina;
      return kandidati.length === 1 ? kandidati[0] : null;
    };

    const klice = new Set<string>();
    let zalozeno = 0;
    let neznameStudio = 0;
    for (const r of GOOGLE_KALENDAR) {
      const studio = najdiStudio(r.studio);
      if (!studio) {
        neznameStudio += 1;
        continue;
      }
      const u = rozeberUdalost(r.text);
      const start = prahaNaUtc(r.datum, r.od);
      const end = prahaNaUtc(r.doDatum ?? r.datum, r.do);
      const importKlic = `gcal:${studio.id}:${start.toISOString()}:${end.toISOString()}:${srovnej(r.text)}`.slice(0, 250);
      klice.add(importKlic);

      const herec = najdiCloveka(u.herec, ['HEREC']);
      const zvukar = najdiCloveka(u.zvukar, ['ADMIN', 'ZVUKAR', 'PRODUKCE']);
      // Uklid a porada nejsou prace na projektu - zadne parovani.
      const pracovni = u.druh === 'NATACENI' || u.druh === 'STRIH' || u.druh === 'CASTING';
      const projekt = pracovni && u.projekt ? najdiProjekt(u.projekt) : null;
      const data = {
        studioId: studio.id,
        start,
        end,
        kind: u.druh,
        title: projekt?.name ?? (u.projekt || u.herec || 'Casting'),
        // Znacky z Googlu (☎ ✈️ 📝 ‼️ CUT) se neprenaseji (20. 9. 2026: „ty značky dej pryč,
        // uděláme nové postupně") - poznamka zustava prazdna.
        note: null,
        caflouProjectId: projekt?.caflouProjectId ?? null,
        // Strih bez projektu (jen 'Střih (TI)') projekt nema.
        projectName: !pracovni ? null : projekt?.name ?? (u.druh === 'STRIH' && u.projekt === 'Střih' ? null : u.projekt || null),
        actorUserId: herec?.id ?? null,
        actorName: herec ? bezTitulu(herec.name) : u.herec,
        zvukarUserId: zvukar?.id ?? null,
        zvukarName: zvukar ? bezTitulu(zvukar.name) : u.zvukar ?? u.zvukarZkratka,
      };
      // Smazané v portálu se nevrací (21. 9. 2026).
      if (smazane.has(importKlic)) continue;
      const uz = await prisma.studioBlock.findUnique({
        where: { importKlic },
        select: { id: true, upravenoVPortalu: true },
      });
      if (uz) {
        // Co tým v portálu upravil (doplněný projekt u střihu, jiný čas),
        // se už z dat Googlu nepřepisuje - jinak by to s každým nasazením
        // zmizelo (21. 9. 2026).
        if (!uz.upravenoVPortalu) await prisma.studioBlock.update({ where: { id: uz.id }, data });
      } else {
        await prisma.studioBlock.create({ data: { ...data, importKlic } });
        zalozeno += 1;
      }
    }

    // Radek z dat zmizel (opraveny cas, smazana udalost) - pryc i z portalu.
    const smazano = await prisma.studioBlock.deleteMany({
      where: { importKlic: { startsWith: 'gcal:', notIn: Array.from(klice) } },
    });
    console.log(
      `  google kalendar: ${GOOGLE_KALENDAR.length} radku, nove ${zalozeno}, odebrano ${smazano.count}` +
        (neznameStudio ? `, ${neznameStudio} s neznamym studiem preskoceno` : ''),
    );
  } catch (err) {
    // Import je jen obsah - nesmi shodit cely seed (a s nim nasazeni).
    console.warn('  google kalendar se nepodarilo prevzit:', err);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

/**
 * Jednorázový přenos herce ze starého sloupce do seznamu (zadání 10. 9. 2026:
 * „chci jich tam dát více").
 *
 * Do té doby měl projekt jednoho herce v `actorUserId`. Nový seznam `herci`
 * je prázdný, takže by po nasazení vypadalo, že projekty herce nemají —
 * proto se sem jednou zkopíruje.
 *
 * Bere jen projekty, kde je seznam PRÁZDNÝ. Kdyby někdo herce mezitím
 * upravil, seed mu to nesmí přepsat zpátky.
 */
async function prenesHerceDoSeznamu() {
  const projekty = await prisma.projectMeta.findMany({
    where: { actorUserId: { not: null }, herci: { none: {} } },
    select: { id: true, actorUserId: true },
  });
  for (const p of projekty) {
    if (!p.actorUserId) continue;
    await prisma.projectMeta.update({
      where: { id: p.id },
      data: { herci: { connect: { id: p.actorUserId } } },
    });
  }
  if (projekty.length > 0) {
    console.log(`  herci přeneseni do seznamu: ${projekty.length} projektů`);
  }
}


/**
 * SKUPINA, VE KTERÉ JE CELÝ TÝM (zadání 12. 9. 2026: „a ještě nějakou skupinu
 * Mediaspace All, kde budou vždy přidáni všichni, i když se přidá uživatel
 * později").
 *
 * Existující skupinu se stejným smyslem převezmeme, ať se nezaloží druhá a
 * historie nezůstane v té staré — hledá se podle názvu. Členství se pak
 * dorovnává tady při každém nasazení a navíc při každém otevření chatu
 * (viz lib/chatServer.ts), takže nový člověk ji má hned, aniž by ho tam
 * musel někdo dávat.
 *
 * Roboti v ní nejsou: Bruno má do rozhovorů vstupovat na zavolání, ne
 * poslouchat všechno.
 */
async function skupinaProCelyTym() {
  const NAZEV = 'Mediaspace All';
  const STARE_NAZVY = [NAZEV, 'All MediaSpace', 'All Mediaspace', 'Mediaspace all'];

  const tym = await prisma.user.findMany({
    where: { active: true, role: { in: ['ADMIN', 'ZVUKAR', 'PRODUKCE'] } },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (tym.length === 0) return;

  let skupina = await prisma.conversation.findFirst({ where: { vsichni: true }, select: { id: true } });
  if (!skupina) {
    const stara = await prisma.conversation.findFirst({
      where: { kind: 'SKUPINA', name: { in: STARE_NAZVY } },
      select: { id: true },
    });
    skupina = stara
      ? await prisma.conversation.update({
          where: { id: stara.id },
          data: { vsichni: true, name: NAZEV },
          select: { id: true },
        })
      : await prisma.conversation.create({
          data: { kind: 'SKUPINA', name: NAZEV, vsichni: true, createdById: tym[0].id },
          select: { id: true },
        });
  }

  const { count } = await prisma.conversationMember.createMany({
    data: tym.map((u) => ({ conversationId: skupina!.id, userId: u.id })),
    skipDuplicates: true,
  });
  if (count > 0) console.log(`  skupina „${NAZEV}": doplneno clenu ${count}`);
}


/**
 * IKONY U TYPŮ PROJEKTU (zadání 12. 9. 2026: „pojďme ještě vytvořit další
 * ikony pro typy projektu").
 *
 * Doplňuje se JEN TAM, KDE ŽÁDNÁ IKONA NENÍ — co si tým vybral v Cenících, se
 * nepřepisuje. Je to jednorázová laskavost při nasazení, ne hádání: nová
 * položka ceníku dostane ikonu ručně, tady se řeší jen ty, které tu byly
 * dřív, než ikony vůbec existovaly.
 */
async function doplnIkonyTypu() {
  const PODLE_NAZVU: { hledej: RegExp; ikona: string }[] = [
    { hledej: /voiceover.*(mix|mix[áa]ž)/i, ikona: 'mikrofon-mix' },
    { hledej: /audiokni|audiokní/i, ikona: 'kniha-mikrofon' },
    { hledej: /r[áa]diov/i, ikona: 'radio' },
    { hledej: /voiceover/i, ikona: 'mikrofon' },
  ];

  // JEDNORÁZOVÁ OPRAVA DVOU STARÝCH VOLEB. Audiokniha měla obyčejnou knihu a
  // rádiový spot sluchátka — obojí proto, že v době, kdy se to vybíralo, lepší
  // ikona neexistovala. Zadání 12. 9. 2026 říká, jak to má být; přepisují se
  // proto právě tyhle dvě dvojice a nic jiného.
  const OPRAVY: { hledej: RegExp; stara: string; nova: string }[] = [
    { hledej: /audiokni/i, stara: 'kniha', nova: 'kniha-mikrofon' },
    { hledej: /r[áa]diov/i, stara: 'sluchatka', nova: 'radio' },
  ];
  for (const oprava of OPRAVY) {
    const stare = await prisma.priceListItem.findMany({
      where: { ikona: oprava.stara },
      select: { id: true, name: true },
    });
    for (const polozka of stare) {
      if (!oprava.hledej.test(polozka.name)) continue;
      await prisma.priceListItem.update({ where: { id: polozka.id }, data: { ikona: oprava.nova } });
      console.log(`  ikona „${polozka.name}": ${oprava.stara} -> ${oprava.nova}`);
    }
  }

  const polozky = await prisma.priceListItem.findMany({
    where: { OR: [{ ikona: null }, { ikona: '' }] },
    select: { id: true, name: true },
  });
  let doplneno = 0;
  for (const polozka of polozky) {
    const trefa = PODLE_NAZVU.find((v) => v.hledej.test(polozka.name));
    if (!trefa) continue;
    await prisma.priceListItem.update({ where: { id: polozka.id }, data: { ikona: trefa.ikona } });
    doplneno += 1;
  }
  if (doplneno > 0) console.log(`  ikony typu projektu doplneny u ${doplneno} polozek ceniku`);
}

/**
 * VÝCHOZÍ NÁVODY DO NÁPOVĚDY.
 *
 * Zakládají se jen jednou. Kdyby je seed přepisoval při každém nasazení,
 * přišel by člověk o každou svoji úpravu - a návody se mají psát v portálu,
 * ne tady.
 */
async function zalozVychoziNavody() {
  for (const n of VYCHOZI_NAVODY) {
    try {
      /**
       * NÁVOD, DO KTERÉHO NĚKDO SÁHL, SE UŽ NEPŘEPISUJE (18. 9. 2026).
       *
       * Dřív se návod zakládal jen jednou a pak už se k němu seed nevracel -
       * jenže tím se nedala opravit ani vlastní chyba v textu, který nikdo
       * nečetl. Rozhoduje proto AUTOR: návod založený portálem ho nemá,
       * a jakmile ho někdo uloží v Adminu ▸ Návody, autorem se stane on
       * a seed od textu dá ruce pryč.
       */
      const uz = await prisma.navod.findUnique({
        where: { slug: n.slug },
        select: { id: true, autorId: true },
      });
      if (uz?.autorId) continue;

      const hledaci = [n.nazev, n.perex, n.obsah]
        .join(' \n ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

      const data = {
        nazev: n.nazev,
        perex: n.perex,
        kategorie: n.kategorie,
        poradi: n.poradi,
        obsah: n.obsah,
        hledaci,
        // Pro koho navod je (23. 9. 2026). Prazdne = cely tym; navod pro
        // klienta se bez tohohle k nemu vubec nedostane (viz vidiNavod).
        proRole: n.proRole ?? [],
        // Pro jaky druh zakazek (24. 9. 2026). Prazdne = pro obojí; klient
        // uvidi jen navod na druh, ktery ma jeho firma zaskrtnuty.
        proDruhy: n.proDruhy ?? [],
      };

      if (uz) {
        await prisma.navod.update({ where: { id: uz.id }, data });
        console.log('  navod: aktualizovan "' + n.nazev + '"');
        continue;
      }

      await prisma.navod.create({ data: { slug: n.slug, ...data, zverejneno: true } });
      console.log('  navod: zalozen "' + n.nazev + '"');
    } catch (err) {
      // Navod je jen obsah - kdyby se nepovedl, nesmi to shodit cely seed.
      console.warn('  navod "' + n.nazev + '" se nepodarilo zalozit:', err);
    }
  }
}

/**
 * ZÁKLADNÍ DRUHY LICENCE (zadání 18. 9. 2026: „teď potřebuju základ. Online,
 * TV, rádio").
 *
 * Zakládají se jen tehdy, když číselník ještě žádný druh nemá - jakmile si
 * tým seznam upraví, seed do něj nesahá. Přejmenovaný ani smazaný druh se
 * proto nevrací zpátky.
 */
async function zalozDruhyLicence() {
  try {
    const uz = await prisma.druhLicence.count();
    if (uz > 0) return;

    const zaklad = [
      { nazev: 'Online', ikona: 'globus', poradi: 10 },
      { nazev: 'TV', ikona: 'obrazovka', poradi: 20 },
      { nazev: 'Rádio', ikona: 'radio', poradi: 30 },
    ];
    for (const d of zaklad) {
      await prisma.druhLicence.create({ data: d });
    }
    console.log('  druhy licence: zalozeny (Online, TV, Radio)');
  } catch (err) {
    // Ciselnik je jen nabidka - kdyby se nepovedl, nesmi to shodit cely seed.
    console.warn('  druhy licence se nepodarilo zalozit:', err);
  }
}

/**
 * LOKALIZACE ZVUKAŘŮ (zadání 20. 9. 2026: „ještě pojďme udělat lokalizace
 * zvukařů ... udělej asi ze zvukařů v uživatelích zaškrtávátka").
 *
 * Kdo v kterém studiu točí, se zaškrtává na kartě uživatele. Tohle jen jednou
 * doplní, jak to je dnes — jinak by po nasazení byla všechna zaškrtávátka
 * prázdná a kalendář by o tom nevěděl nic.
 *
 * BĚŽÍ PRÁVĚ JEDNOU za život databáze (známka v Counteru) a sahá jen na
 * zvukaře, kteří zatím nemají zaškrtnuté ŽÁDNÉ studio. Když si to tým
 * přepíše, seed už do toho nemluví.
 */
async function doplnStudiaZvukaru() {
  const ZNAMKA = 'zvukari-backfill-studia';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    // Brno I a Brno II drží ti samí lidé, Praha svoje (zadání 20. 9. 2026).
    const ROZDELENI: { jmena: string[]; studia: string[] }[] = [
      {
        jmena: ['Richard Hanula', 'Tomáš Ilavský', 'Tomáš Moravec'],
        studia: ['MS Studio - Brno I', 'MS Studio - Brno II'],
      },
      {
        jmena: ['Ondřej Černý ml.', 'Jonáš Čupa', 'Daniel Vlček'],
        studia: ['MS Studio - Praha'],
      },
    ];

    const [studia, lide] = await Promise.all([
      prisma.studio.findMany({ select: { id: true, name: true } }),
      prisma.user.findMany({
        where: { role: { in: ['ZVUKAR', 'ADMIN', 'PRODUKCE'] } },
        select: { id: true, name: true, zvukarStudia: { select: { id: true } } },
      }),
    ]);

    let doplneno = 0;
    for (const skupina of ROZDELENI) {
      const idStudii = skupina.studia
        .map((nazev) => studia.find((s) => srovnej(s.name) === srovnej(nazev))?.id)
        .filter((x): x is string => Boolean(x));
      if (idStudii.length === 0) continue;

      for (const jmeno of skupina.jmena) {
        const hledane = srovnej(bezTitulu(jmeno));
        const shody = lide.filter((u) => srovnej(bezTitulu(u.name)) === hledane);
        // Když jsou dva stejná jména, nehádáme se - ať si to tým zaškrtne sám.
        if (shody.length !== 1) continue;
        const clovek = shody[0];
        if (clovek.zvukarStudia.length > 0) continue;
        await prisma.user.update({
          where: { id: clovek.id },
          data: { zvukarStudia: { set: idStudii.map((id) => ({ id })) } },
        });
        doplneno += 1;
      }
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    if (doplneno > 0) console.log(`  zvukari: doplnena studia u ${doplneno} lidi`);
  } catch (err) {
    // Je to jen doplneni udaje - kdyby se nepovedlo, nesmi to shodit seed.
    console.warn('  studia zvukaru se nepodarilo doplnit:', err);
  }
}

/**
 * BARVY KALENDÁŘŮ JAKO V GOOGLU (zadání 21. 9. 2026: „ještě nastavme takto
 * barvy kalendáře" + screenshot z Google kalendáře).
 *
 * Brno I fialová, Brno II purpurová, Praha zelená, London levandulová.
 * Kalendář Mimo studio (v Googlu „Dovolené") má vlastní barvu a nechává se
 * být; Schůzky zatím v portálu nejsou.
 *
 * Studia už v databázi existují a seed je jinak nechává na pokoji, takže se
 * barvy přepíšou JEDNOU (známka v Counteru). Když je pak někdo změní
 * v Administraci → Studia, seed už do toho nesahá.
 */
async function nastavBarvyStudii() {
  const ZNAMKA = 'studia-barvy-google-2026-09-21';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    for (const studio of STUDIA) {
      const zmena = await prisma.studio.updateMany({ where: { name: studio.name }, data: { color: studio.color } });
      if (zmena.count > 0) console.log(`  studio ${studio.shortName}: barva ${studio.color}`);
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    // Je to jen vzhled - kdyby se nepovedl, nesmi to shodit seed.
    console.warn('  barvy studii se nepodarilo nastavit:', err);
  }
}

/**
 * PETER DRATVA I JAKO ZVUKAŘ (22. 9. 2026: „přidej Petera Dratvu, aby se mohl
 * občas i přidat jako zvukař k některým projektům"). Jednou zapne „Může být
 * i zvukař" - kdyby to pak někdo na kartě vypnul, seed to znovu nezapne.
 */
async function peterTakyZvukar() {
  const ZNAMKA = 'peter-dratva-taky-zvukar';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    await prisma.user.updateMany({ where: { email: 'peter.dratva@mediaspace.cz' }, data: { takyZvukar: true } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  Petera jako zvukare se nepodarilo nastavit:', err);
  }
}

/**
 * PŘÍSTUP NA TABULE (23. 9. 2026: „dej přístup na brněnské tabule Tomáši
 * Ilavskému a celému Žůžo-labůžo. A pak v Praze Ondřej Černý ml.").
 * Jednou nastaví; kdo se pak přidá nebo ubere na kartě uživatele, zůstane
 * tak, jak to člověk nechal.
 */
async function pristupNaTabule() {
  const ZNAMKA = 'pristup-na-tabule-23-9';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const studia = await prisma.studio.findMany({ select: { id: true, shortName: true, name: true } });
    const brno = studia.filter((s) => /brno/i.test(`${s.shortName} ${s.name}`)).map((s) => ({ id: s.id }));
    const praha = studia.filter((s) => /praha/i.test(`${s.shortName} ${s.name}`)).map((s) => ({ id: s.id }));

    const adminove = await prisma.user.findMany({ where: { role: 'ADMIN', active: true }, select: { id: true } });
    const ilavsky = await prisma.user.findFirst({ where: { email: 'tomas.ilavsky@mediaspace.cz' }, select: { id: true } });
    const cernyMl = await prisma.user.findFirst({ where: { email: 'ondrej.cernyml@mediaspace.cz' }, select: { id: true } });

    if (brno.length) {
      for (const a of [...adminove, ...(ilavsky ? [ilavsky] : [])]) {
        await prisma.user.update({ where: { id: a.id }, data: { tabulePristup: { set: brno } } });
      }
    }
    if (praha.length && cernyMl) {
      await prisma.user.update({ where: { id: cernyMl.id }, data: { tabulePristup: { set: praha } } });
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log('  pristup na tabule nastaven');
  } catch (err) {
    console.warn('  pristup na tabule se nepodarilo nastavit:', err);
  }
}

/**
 * TABULE DO LIŠTY (23. 9. 2026: „dej jim ty tabule na horní lištu přímo").
 * Kdo si lištu skládal sám, dostane položku do svých; komu sedí výchozí
 * lišta, tomu ji portál přidává sám. Běží jednou.
 */
async function tabuleDoListy() {
  const ZNAMKA = 'tabule-do-listy';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const sPristupem = await prisma.user.findMany({
      where: { tabulePristup: { some: {} } },
      select: { id: true },
    });
    for (const u of sPristupem) {
      for (const zarizeni of ['POCITAC', 'MOBIL'] as const) {
        const polozky = await prisma.userMenuItem.findMany({ where: { userId: u.id, zarizeni } });
        if (polozky.length === 0) continue;
        if (polozky.some((p: { href: string }) => p.href === '/tabule/moje')) continue;
        await prisma.userMenuItem.create({
          data: { userId: u.id, zarizeni, label: 'Tabule', href: '/tabule/moje', sortOrder: 90 },
        });
      }
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  tabule do listy: ${sPristupem.length} uctu`);
  } catch (err) {
    console.warn('  tabuli do listy se nepodarilo pridat:', err);
  }
}

/**
 * KLIENT U PŘENESENÝCH PROJEKTŮ ALBATROSU (23. 9. 2026: „potřebuju ještě
 * doplnit klienta u projektu, co jsme přenesli z Caflou pro Albatros, aby se
 * jim objevili v dokončených na portálu ... ale potichu, aby neodešla žádná
 * notifikace").
 *
 * Píše se rovnou do databáze, takže neběží nic, co posílá zprávy. Sahá jen
 * na projekty té firmy, které klienta zatím NEMAJÍ - cizí jméno nikomu
 * nepřepíše. Běží jednou.
 */
async function klientAlbatrosu() {
  const ZNAMKA = 'klient-albatros-prenesene';
  const EMAIL = 'tereza.bohdalova@albatrosmedia.cz';
  /**
   * Projekty, u kterych je klientkou Nikola Trochtova (zadani 23. 9. 2026:
   * "A tady taky Albatros a klient Nikola Trochtova"). Zbytek prenesenych
   * projektu Albatrosu pripadne Tereze Bohdalove.
   */
  const NIKOLA = ['RIVAL DARLING', 'POHLEDNÝ ĎÁBEL', 'POSLEDNÍ DOPIS', 'KLEKÁNICE'];
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const klient = await prisma.user.findFirst({ where: { email: EMAIL }, select: { id: true, companyId: true } });
    if (!klient) {
      console.warn(`  klient ${EMAIL} v portalu neni, projekty Albatrosu zustavaji bez klienta`);
      return;
    }
    const firmaId = klient.companyId;
    if (!firmaId) {
      console.warn('  klient Albatrosu nema firmu, preskakuji');
      return;
    }

    // Nikola Trochtova - hledame ji ve stejne firme podle prijmeni, aby to
    // preslo i pri jinem tvaru e-mailu.
    const nikola = await prisma.user.findFirst({
      where: { companyId: firmaId, name: { contains: 'Trochtová' } },
      select: { id: true },
    });
    let nikoline = 0;
    if (nikola) {
      for (const nazev of NIKOLA) {
        const vysledek = await prisma.projectMeta.updateMany({
          where: { companyId: firmaId, klientUserId: null, name: { startsWith: nazev } },
          data: { klientUserId: nikola.id },
        });
        nikoline += vysledek.count;
      }
    } else {
      console.warn('  Nikola Trochtova v portalu neni, jeji projekty zustavaji Tereze');
    }

    const vysledek = await prisma.projectMeta.updateMany({
      where: { companyId: firmaId, klientUserId: null },
      data: { klientUserId: klient.id },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  klient Albatrosu doplnen: Nikola u ${nikoline}, Tereza u ${vysledek.count} projektu`);
  } catch (err) {
    console.warn('  klienta Albatrosu se nepodarilo doplnit:', err);
  }
}

/**
 * CENU SI ALBATROS NAVRHUJE SAM (zadani 23. 9. 2026: "u Albatrosu bych dal
 * pryc vypocet ceny z normostran. Jen tam nechal pole NS a cenu, ale nic
 * nepocital. Oni totiz cenu navrhuji sami."). Priznak jde jinak zaskrtnout
 * i rucne na karte firmy.
 */
/**
 * NÁBĚR AUDIOKNIHY: HUDBU NEŘEŠÍME (zadání 2. 11. 2026: „když je to Náběr
 * audioknihy jako u Umění vydávat peníze, tak hudbu neřešíme, ani ji nedodává
 * klient").
 *
 * Jednorázově, ať se nemusí doklikávat; dál se to přepíná v Administraci →
 * Ceníky, sloupec Bez hudby. Viz PriceListItem.bezHudby.
 */
/**
 * TOMÁŠ ILAVSKÝ SMÍ PŘEHAZOVAT STAVY PROJEKTŮ (zadání 17. 11. 2026: „Tomáš
 * Ilavský by měl mít možnost přehazovat stavy projektů").
 *
 * Jednorázově, ať se to nemusí doklikávat; dál se to přepíná v Administraci
 * → Uživatelé, zaškrtávátko „Přehazuje stavy projektů". Viz
 * lib/stavProjektuPravo.ts.
 */
async function stavyProjektuTomasovi() {
  const ZNAMKA = 'stav-projektu-tomas-ilavsky';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: { name: { contains: 'Ilavsk', mode: 'insensitive' } },
      data: { meniStavProjektu: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  stavy projektu smi prehazovat i Tomas Ilavsky (${vysledek.count} uctu)`);
  } catch (err) {
    console.warn('  pravo na stavy projektu se nepodarilo nastavit:', err);
  }
}

/**
 * PRIORITA JEN VE DVOU ÚROVNÍCH (zadání 17. 11. 2026: „nazvěme ty priority
 * jako normální a vysoká. A nastavme teď u všech projektů, které mají jednu
 * nebo dvě čárky, prioritu normální a tam, kde jsou tři, tak vysokou").
 *
 * Jedna i dvě čárky (LOW, MEDIUM) jsou od teď „normální", tři (HIGH) zůstávají
 * „vysoká". Převádí se jen LOW → MEDIUM; HIGH se nesahá, aby projekty, které
 * opravdu spěchají, zůstaly červené.
 *
 * Hodnota LOW zůstává v číselníku schválně - kdyby se v databázi někde objevila
 * (starý import), přečte se pořád jako normální. Viz lib/projectTypes.ts a
 * components/IkonaPriority.tsx.
 */
async function prioritaDveUrovne() {
  const ZNAMKA = 'priorita-dve-urovne';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.projectMeta.updateMany({
      where: { priority: 'LOW' },
      data: { priority: 'MEDIUM' },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  priorita jen normalni/vysoka (${vysledek.count} projektu prepsano z nizke)`);
  } catch (err) {
    console.warn('  priority se nepodarilo prevest na dve urovne:', err);
  }
}

/**
 * KOMPLETNÍ SEZNAM „CO JE POTŘEBA" VIDÍ ONDŘEJ A PETER (zadání 17. 11. 2026:
 * „kompletní seznam bych měl vidět jen já a Peter. Ale hlavní zvukaři by mohli
 * přidávat na seznam své požadavky").
 *
 * Vedoucí poboček se sem NEZAPISUJÍ - právo zadávat mají automaticky z toho,
 * že jsou u studia vedení jako vedoucí (Studio.vedouci), a celý seznam přes
 * všechna studia vidět nemají. Viz lib/pozadavkyStudii.ts.
 *
 * Jednorázově, ať se to nemusí doklikávat; dál se to přepíná v Administraci
 * → Uživatelé.
 */
async function seznamPotrebOndrejAPeter() {
  const ZNAMKA = 'pozadavky-studii-ondrej-peter';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: {
        active: true,
        OR: [
          { email: { equals: 'ocerecords@gmail.com', mode: 'insensitive' } },
          { name: { contains: 'Dratva', mode: 'insensitive' } },
        ],
      },
      data: { vidiPozadavkyStudii: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  cely seznam "Co je potreba" vidi Ondrej a Peter (${vysledek.count} uctu)`);
  } catch (err) {
    console.warn('  pravo na seznam pozadavku se nepodarilo nastavit:', err);
  }
}

/**
 * OPRAVA PRÁVA NA SEZNAM „KOUPIT/UDĚLAT" (17. 11. 2026).
 *
 * První pokus (`pozadavky-studii-ondrej-peter`) hledal účet podle e-mailu
 * `ocerecords@gmail.com`. Takový účet v portálu není - přihlašovací jméno je
 * jiné - takže updateMany nenašel nikoho, značka se přesto uložila a právo
 * zůstalo vypnuté. V chatu pak chyběla celá záložka.
 *
 * Teď se to bere podle ROLE: `ADMIN` je v portálu Žůžo-labůžo, tedy ten, kdo
 * doklady a provoz stejně spravuje. Plus kdokoliv s příjmením Dratva.
 * Komukoliv dalšímu se to dá odškrtnout v Administraci → Uživatelé.
 *
 * Značka je schválně nová - stará už je v databázi uložená a znovu by
 * neproběhla.
 */
async function pravoNaSeznamPotrebZnovu() {
  const ZNAMKA = 'pozadavky-studii-podle-role';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: {
        active: true,
        OR: [{ role: 'ADMIN' }, { name: { contains: 'Dratva', mode: 'insensitive' } }],
      },
      data: { vidiPozadavkyStudii: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  seznam Koupit/Udelat vidi ${vysledek.count} uctu (ADMIN + Dratva)`);
  } catch (err) {
    console.warn('  pravo na seznam Koupit/Udelat se nepodarilo nastavit:', err);
  }
}

/**
 * KAŽDÝ, KDO PÍŠE VÝKAZY, MÁ VYPLNĚNOU SAZBU (zadání 17. 11. 2026: „a udělal
 * bych to u všech zvukařů, aby to šlo pak třeba ručně nastavit. Všichni mají
 * teď 250,-/hod. Nastav to tak i u Tomáše. My si to pak navýšíme toho
 * 1. prosince ručně").
 *
 * PRÁZDNÁ SAZBA JE TICHÁ CHYBA: výkaz se z ní počítá, a kdo ji nemá, tomu se
 * den spočítá z výchozí hodnoty, aniž by to na kartě bylo vidět. Proto se
 * doplní všem, kdo točí - roli ZVUKAR i těm, kdo mají zaškrtnuté „taky
 * zvukař" (Peter Dratva).
 *
 * PŘEPISUJE SE JEN PRÁZDNÉ POLE. Kdo už svou sazbu má, ten si ji nechá -
 * jednorázovka nesmí nikomu přepsat domluvené číslo. Zvýšení (Tomáš
 * 280 Kč/h od 1. 12.) se dělá ručně na kartě uživatele; výkazy si sazbu
 * ukládají v okamžiku zápisu, takže starší dny zůstanou na staré sazbě.
 */
async function sazbaVsemZvukarum() {
  const ZNAMKA = 'hodinova-sazba-vsem-zvukarum';
  const VYCHOZI = 250;
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: {
        active: true,
        hourlyRate: null,
        OR: [{ role: 'ZVUKAR' }, { takyZvukar: true }],
      },
      data: { hourlyRate: VYCHOZI },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  hodinova sazba ${VYCHOZI} Kc doplnena u ${vysledek.count} uctu`);
  } catch (err) {
    console.warn('  hodinovou sazbu se nepodarilo doplnit:', err);
  }
}

/**
 * JEDINY ZVUKAR NA DOHODU JE DANIEL VLCEK (zadani 18. 11. 2026). Ostatni
 * fakturuji, coz je vychozi stav sloupce, takze se nic jineho prepisovat
 * nemusi. Hleda se podle prijmeni, ne podle mailu - ten se u lidi meni.
 */
async function danielJeNaDohodu() {
  const ZNAMKA = 'daniel-vlcek-na-dohodu';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: { name: { contains: 'Vlček', mode: 'insensitive' } },
      data: { naDohodu: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  na dohodu je ${vysledek.count} uctu (Daniel Vlcek)`);
  } catch (err) {
    console.warn('  priznak "na dohodu" se nepodarilo nastavit:', err);
  }
}

/**
 * ZVONECEK, KDYZ KLIENT VYPLNI TRACKLIST (zadani 19. 11. 2026: „a kdyz
 * pribude tracklist, tak by to melo jit do zvonecku mi, Peterovi a Helci").
 *
 * Priznak je na karte uzivatele (User.tracklistKlienta); tohle ho jen jednou
 * zapne tem trem, o koho v zadani slo. Ondrej se hleda podle e-mailu, aby to
 * nechytlo jeho jmenovce.
 */
async function zvonecekONovemTracklistu() {
  const ZNAMKA = 'zvonecek-tracklist-klienta';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: {
        OR: [
          { email: 'ondrej.cerny@mediaspace.cz' },
          { name: { contains: 'Dratva', mode: 'insensitive' } },
          { name: { contains: 'Rychlík', mode: 'insensitive' } },
        ],
      },
      data: { tracklistKlienta: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  zvonecek o tracklistu zapnuty u ${vysledek.count} uctu`);
  } catch (err) {
    console.warn('  zvonecek o tracklistu se nepodarilo nastavit:', err);
  }
}

/**
 * TRACKLIST DODAVAJI FIRMY, KTERE UZ DODAVAJI HUDBU (zadani 19. 11. 2026:
 * „u klientu Melvil, u kterych mame nastaveno, ze dodavaji hudbu ..., tak nam
 * posilaji i tracklisty").
 *
 * Zapne se jednou u firem, ktere maji zaskrtnute `hudbuDodavaKlient` - tedy
 * presne u te skupiny, o ktere zadani mluvi. Dal uz to ridi zaskrtavatko na
 * karte firmy; zadne jmeno v kodu.
 */
async function tracklistOdFiremSHudbou() {
  const ZNAMKA = 'tracklist-od-klienta-start';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.company.updateMany({
      where: { hudbuDodavaKlient: true },
      data: { tracklistOdKlienta: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  tracklist od klienta zapnuty u ${vysledek.count} firem`);
  } catch (err) {
    console.warn('  priznak "tracklist od klienta" se nepodarilo nastavit:', err);
  }
}

/**
 * VYKAZY JEN U AUDIOKNIH PETEROVI (zadani 19. 11. 2026: „u Petera nenabizej
 * zapsat vykaz u reklam. Nech to jen u audioknih"). Priznak je na karte, tohle
 * ho jen jednou zapne tomu, o koho slo.
 */
async function vykazyJenKnihyPeterovi() {
  const ZNAMKA = 'vykazy-jen-audioknihy-peter';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.user.updateMany({
      where: { name: { contains: 'Dratva', mode: 'insensitive' } },
      data: { vykazyJenAudioknihy: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  vykazy jen u audioknih zapnuty u ${vysledek.count} uctu (Peter Dratva)`);
  } catch (err) {
    console.warn('  priznak "vykazy jen u audioknih" se nepodarilo nastavit:', err);
  }
}

async function naberBezHudby() {
  const ZNAMKA = 'naber-audioknihy-bez-hudby';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.priceListItem.updateMany({
      // Mala a velka pismena neresime - polozka muze byt zapsana jakkoli.
      where: { name: { contains: 'náběr', mode: 'insensitive' } },
      data: { bezHudby: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  naber audioknihy: hudbu neresime (${vysledek.count} polozek ceniku)`);
  } catch (err) {
    console.warn('  priznak "bez hudby" se u naberu nepodarilo nastavit:', err);
  }
}

/**
 * AUDIOTÉKA: TRACKLIST Z TEXTU (zadání 30. 10. 2026: „tohle je model, který se
 * dělá u firmy Audiotéka… ale takto jen u Audiotéky").
 *
 * Jednorázově, ať se nemusí doklikávat; dál se to přepíná na kartě firmy
 * (Administrace → Firmy, pole Tracklist z textu). Viz Company.tracklistZTextu
 * a src/lib/tracklistZTextu.ts.
 */
async function audiotekaTracklistZTextu() {
  const ZNAMKA = 'audioteka-tracklist-z-textu';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.company.updateMany({
      // Mala a velka pismena neresime - firma muze byt zapsana jakkoli.
      where: { name: { contains: 'audiot', mode: 'insensitive' } },
      data: { tracklistZTextu: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  Audioteka: tracklist se generuje z textu (${vysledek.count} firem)`);
  } catch (err) {
    console.warn('  priznak "tracklist z textu" se u Audioteky nepodarilo nastavit:', err);
  }
}

async function albatrosCenuUrcujeSam() {
  const ZNAMKA = 'albatros-cenu-urcuje-klient';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await prisma.company.updateMany({
      where: { name: { startsWith: 'Albatros' } },
      data: { cenuUrcujeKlient: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  Albatros: cenu urcuje klient (${vysledek.count} firem)`);
  } catch (err) {
    console.warn('  priznak "cenu urcuje klient" se u Albatrosu nepodarilo nastavit:', err);
  }
}

/**
 * STRABAG: HERCI DOTOČENÍ ZPĚTNĚ (zadání 23. 9. 2026: „u Strabagu mají všichni
 * herci dotočeno, ale ještě to nebylo v novém kalendáři. Můžeme je označit?").
 *
 * Natáčení proběhlo dřív, než se jezdilo podle portálového kalendáře, takže
 * automat po natáčení (lib/reklamaDotocenoServer.ts) nemá z čeho vyjít.
 * Fajfky se proto zapíšou přímo do databáze - je to čistý zápis, takže
 * neodejde žádná zpráva a do chatu se nic nepíše. Stav projektu zůstává.
 */
async function dotocenoStrabag() {
  const ZNAMKA = 'dotoceno-strabag';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const projekt = await prisma.projectMeta.findFirst({
      where: { name: { startsWith: 'STRABAG' } },
      select: { caflouProjectId: true, herci: { select: { id: true } } },
    });
    if (!projekt || projekt.herci.length === 0) {
      console.warn('  STRABAG: projekt nebo herci nenalezeni, dotoceno se nedoplnuje');
      return;
    }
    let pridano = 0;
    for (const herec of projekt.herci) {
      const uzMa = await prisma.herecDotocen.findUnique({
        where: { caflouProjectId_userId: { caflouProjectId: projekt.caflouProjectId, userId: herec.id } },
        select: { id: true },
      });
      if (uzMa) continue;
      await prisma.herecDotocen.create({
        data: {
          caflouProjectId: projekt.caflouProjectId,
          userId: herec.id,
          potvrdilJmeno: 'Bruno (doplněno zpětně)',
        },
      });
      pridano += 1;
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  STRABAG: dotoceno doplneno u ${pridano} hercu`);
  } catch (err) {
    console.warn('  STRABAG: dotoceno se nepodarilo doplnit:', err);
  }
}

/**
 * ODKAZY NA VIDEOHOVORY STUDIÍ (zadání 23. 9. 2026: „posílám odkazy na
 * videohovory. Mohly by se uložit někam ke studiím"). Vyplní se jednou;
 * později se mění na kartě studia v Administraci → Studia.
 */
async function odkazyNaHovory() {
  const ZNAMKA = 'odkazy-na-hovory-studii';
  const ODKAZY: { kde: string; odkaz: string }[] = [
    { kde: 'Praha', odkaz: 'https://meet.google.com/efv-xhzi-mam' },
    { kde: 'Brno I', odkaz: 'https://meet.google.com/pyq-mesb-jtw' },
    { kde: 'Brno II', odkaz: 'https://meet.google.com/qrr-duhj-zio' },
    { kde: 'London', odkaz: 'https://meet.google.com/sbr-spum-sso' },
  ];
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    let doplneno = 0;
    for (const o of ODKAZY) {
      // endsWith, ne contains: „Brno I" by jinak sedelo i na „Brno II".
      const vysledek = await prisma.studio.updateMany({
        where: { name: { endsWith: o.kde }, hovorOdkaz: null },
        data: { hovorOdkaz: o.odkaz },
      });
      doplneno += vysledek.count;
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  odkazy na videohovory doplneny u ${doplneno} studii`);
  } catch (err) {
    console.warn('  odkazy na videohovory se nepodarilo doplnit:', err);
  }
}

/**
 * RANNÍ PŘEHLED ZATÍM JEN ONDŘEJOVI (zadání 23. 9. 2026: „ten ranní přehled
 * zapni zatím jen mi"). Ostatním se vypne - kdyby ho někomu zapla starší
 * verze seedu. Dál si to každý přepíná sám v Můj účet.
 *
 * Zároveň se u něj zapne „chodím na režii na dálku", takže v přehledu má
 * i cizí natáčení, u kterých v kalendáři svítí telefon.
 */
async function ranniPrehledOndrejovi() {
  const ZNAMKA = 'ranni-prehled-jen-ondrej';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const ondrej = await prisma.user.findFirst({
      where: {
        role: 'ADMIN',
        active: true,
        name: { contains: 'Ondřej Černý', mode: 'insensitive' },
        NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
      },
      select: { id: true, email: true },
    });
    // Nejdřív všem pryč, pak jemu - ať v tom není nepořádek z dřívějška.
    await prisma.user.updateMany({ where: { ranniPrehled: true }, data: { ranniPrehled: false } });
    if (!ondrej) {
      console.warn('  ranni prehled: Ondrejuv ucet nenalezen, nikomu se nezapina');
      return;
    }
    await prisma.user.update({
      where: { id: ondrej.id },
      data: { ranniPrehled: true, rezieNaDalku: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  ranni prehled zapnut jen u ${ondrej.email}`);
  } catch (err) {
    console.warn('  ranni prehled se nepodarilo nastavit:', err);
  }
}

/**
 * ZVONEK O SCHVÁLENÍ REKLAMY A ZNAČKA NABÍDKY (zadání 23. 9. 2026: „u reklam
 * má jít notifikace zvonečkem na mě a Petera Dratvu" + „chtěl bych někde
 * vidět (jen já) ... že je nabídka schválena").
 *
 * Zvonek dostávají dva, značku nabídky zatím jen Ondřej. Dál se to překlikává
 * na kartě uživatele - tohle je jen první nastavení.
 */
async function schvaleniReklamZvonek() {
  const ZNAMKA = 'schvaleni-reklam-zvonek';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const ondrej = await prisma.user.findFirst({
      where: {
        role: 'ADMIN',
        active: true,
        name: { contains: 'Ondřej Černý', mode: 'insensitive' },
        NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
      },
      select: { id: true, email: true },
    });
    const peter = await prisma.user.findFirst({
      where: {
        active: true,
        OR: [
          { email: { contains: 'dratva', mode: 'insensitive' } },
          { name: { contains: 'Dratva', mode: 'insensitive' } },
        ],
      },
      select: { id: true, email: true },
    });

    if (ondrej) {
      await prisma.user.update({
        where: { id: ondrej.id },
        data: { schvaleniReklam: true, nabidkyReklam: true },
      });
    } else {
      console.warn('  schvaleni reklam: Ondrejuv ucet nenalezen');
    }
    if (peter) {
      await prisma.user.update({ where: { id: peter.id }, data: { schvaleniReklam: true } });
    } else {
      console.warn('  schvaleni reklam: ucet Petera Dratvy nenalezen');
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(
      `  zvonek o schvaleni reklam: ${[ondrej?.email, peter?.email].filter(Boolean).join(', ') || 'nikdo'}`,
    );
  } catch (err) {
    console.warn('  zvonek o schvaleni reklam se nepodarilo nastavit:', err);
  }
}

/**
 * MATĚJ SUK STŘÍHÁ EXTERNĚ (zadání 23. 9. 2026: „výjimka je Matěj Suk, který
 * stříhá externě. U Matěje by defaultně mohla svítit ikona s letadlem, ať je
 * to jasné. Ale Matěj se píše pod Prahu").
 *
 * Jeho práce zůstává v kalendáři pod Prahou, ale místo ve studiu nedrží -
 * proto se u ní nehlásí konflikt obsazenosti. Dál se to překlikává na kartě
 * uživatele.
 */
async function matejStrihaExterne() {
  const ZNAMKA = 'matej-striha-externe';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const matej = await prisma.user.findFirst({
      where: { active: true, name: { contains: 'Matěj Suk', mode: 'insensitive' } },
      select: { id: true, email: true },
    });
    if (!matej) {
      console.warn('  externi strih: ucet Mateje Suka nenalezen');
      return;
    }
    await prisma.user.update({ where: { id: matej.id }, data: { strihaExterne: true } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  externi strih zapnut u ${matej.email}`);
  } catch (err) {
    console.warn('  externi strih se nepodarilo nastavit:', err);
  }
}

/**
 * NÁZVY PROJEKTŮ VELKÝMI (22. 9. 2026: „i když ho někdo zadá malými písmeny,
 * držme prosím formát vždy kapitálkama velkými. Ať je to jednotné v názvech
 * i v kanálech v chatu"). Jednou srovná, co v databázi už je - projekty
 * i jejich kanály v chatu. Nové názvy už velkými ukládá portál sám.
 */
async function nazvyProjektuVelkymi() {
  const ZNAMKA = 'nazvy-projektu-velkymi';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const projekty = await prisma.projectMeta.findMany({
      where: { name: { not: null } },
      select: { caflouProjectId: true, name: true },
    });
    let zmeneno = 0;
    for (const p of projekty) {
      const velky = (p.name ?? '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('cs-CZ');
      if (!velky || velky === p.name) continue;
      await prisma.projectMeta.update({ where: { caflouProjectId: p.caflouProjectId }, data: { name: velky } });
      await prisma.conversation
        .updateMany({ where: { caflouProjectId: p.caflouProjectId }, data: { name: velky } })
        .catch(() => undefined);
      zmeneno += 1;
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    if (zmeneno > 0) console.log(`  nazvy projektu velkymi: ${zmeneno}`);
  } catch (err) {
    console.warn('  nazvy projektu se nepodarilo srovnat:', err);
  }
}

/**
 * ZADAVATEL U STARŠÍCH ÚKOLŮ Z CHATU (21. 9. 2026: „potřebuji vidět někde, že
 * jsem ho vytvořil a že ho pak ten člověk splnil").
 *
 * Úkoly z chatu mají od 18. 9. uložené JMÉNO zadavatele, ale ne jeho účet -
 * bez toho by v „Zadal jsem" chyběly. Doplní se podle jména (jen jednoznačná
 * shoda); u už splněných se jako čas splnění vezme poslední změna úkolu.
 * Běží jednou (známka v Counteru).
 */
async function doplnZadavateleUkolu() {
  const ZNAMKA = 'ukoly-backfill-zadal-id';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const [ukoly, lide] = await Promise.all([
      prisma.task.findMany({
        where: { zadalJmeno: { not: null }, zadalId: null },
        select: { id: true, zadalJmeno: true, done: true, updatedAt: true },
      }),
      prisma.user.findMany({
        where: { role: { in: ['ADMIN', 'ZVUKAR', 'PRODUKCE'] } },
        select: { id: true, name: true, email: true },
      }),
    ]);
    let doplneno = 0;
    for (const u of ukoly) {
      const shody = lide.filter((c) => (c.name || c.email) === u.zadalJmeno);
      if (shody.length !== 1) continue;
      await prisma.task.update({
        where: { id: u.id },
        data: { zadalId: shody[0].id, ...(u.done ? { splnenoAt: u.updatedAt } : {}) },
      });
      doplneno += 1;
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    if (doplneno > 0) console.log(`  ukoly z chatu: doplnen zadavatel u ${doplneno}`);
  } catch (err) {
    console.warn('  zadavatele ukolu se nepodarilo doplnit:', err);
  }
}

/**
 * BRUNO ZPĚTNĚ OHLÁSÍ DOKONČENÝ PŘEPOSLECH (zadání 21. 9. 2026: „potřebujeme
 * dostat notifikaci do kanálu projektu do chatu od Bruna o tom, že klient
 * dokončil přeposlech. Teď se to stalo u Annie bot a nevěděli jsme to. Může to
 * vyzkoušet udělat Bruno zpětně?").
 *
 * Nově to Bruno hlásí sám při odškrtnutí PŘEPOSLECHNUTO (lib/brunoOznameni.ts).
 * Tohle jednou dohoní projekty, které byly přeposlechnuté dřív - jen ty
 * s „Annie" v názvu, o které šlo. Známka v Counteru, ať se to neopakuje.
 * Text je zkrácená kopie z lib/brunoOznameni.ts (seed nesahá na „@/..." importy).
 */
async function brunoZpetneOznamPreposlech() {
  const ZNAMKA = 'bruno-zpetne-preposlech-annie';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const bruno = await prisma.user.findUnique({ where: { email: 'bruno@mediaspace.cz' }, select: { id: true } });
    if (!bruno) {
      console.warn('  bruno zpetne: Bruno nema ucet, zkusi se pri dalsim nasazeni');
      return;
    }

    const projekty = await prisma.projectMeta.findMany({
      where: { name: { contains: 'annie', mode: 'insensitive' } },
      select: { caflouProjectId: true, name: true },
    });
    let ohlaseno = 0;
    for (const projekt of projekty) {
      const stav = await prisma.preposlechStav.findUnique({
        where: { caflouProjectId: projekt.caflouProjectId },
        select: { reviewed: true, reviewedAt: true, reviewedByName: true, pocetStop: true },
      });
      if (!stav?.reviewed) continue;

      const poznamek = await prisma.preposlechChyba.count({ where: { caflouProjectId: projekt.caflouProjectId } });
      const kdy = stav.reviewedAt
        ? new Intl.DateTimeFormat('cs-CZ', {
            day: 'numeric',
            month: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/Prague',
          }).format(stav.reviewedAt)
        : null;
      const text = [
        `✅ Přeposlech je dokončený (hlásím zpětně). ${stav.reviewedByName?.trim() || 'Klient'} označil(a) nahrávku jako přeposlechnutou${kdy ? ` ${kdy}` : ''}.`,
        `Poznámek k opravě: ${poznamek}${stav.pocetStop ? ` · stop: ${stav.pocetStop}` : ''}.`,
        poznamek > 0 ? 'Poznámky jsou v AudioTaggeru v detailu projektu.' : 'Žádná poznámka k opravě.',
      ].join('\n');

      let kanal = await prisma.conversation.findUnique({
        where: { caflouProjectId: projekt.caflouProjectId },
        select: { id: true },
      });
      if (!kanal) {
        kanal = await prisma.conversation.create({
          data: { kind: 'PROJEKT', name: projekt.name || 'Projekt', caflouProjectId: projekt.caflouProjectId, createdById: bruno.id },
          select: { id: true },
        });
      }
      const ted = new Date();
      await prisma.message.create({ data: { conversationId: kanal.id, userId: bruno.id, body: text, createdAt: ted } });
      await prisma.conversation.update({ where: { id: kanal.id }, data: { lastMessageAt: ted } });
      console.log('  bruno zpetne: ohlasen dokonceny preposlech "' + projekt.name + '"');
      ohlaseno += 1;
    }

    // Znamka jen kdyz se neco ohlasilo - jinak to zkusi pri dalsim nasazeni.
    if (ohlaseno > 0) await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    else console.log('  bruno zpetne: preposlechnuty projekt "Annie" nenalezen');
  } catch (err) {
    console.warn('  bruno zpetne: nepovedlo se', err);
  }
}

/**
 * Podpis na faktury (21. 9. 2026: „na fakturách chybí můj podpis"). Jednorázově
 * ho vloží ke všem vlastním firmám, které podpis ještě nemají. Pak už se
 * nahrává/mění/odebírá v Doklady → Moje firmy → detail firmy.
 */
async function vlozPodpisNaFaktury() {
  const ZNAMKA = 'podpis-na-faktury';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const r = await prisma.issuerCompany.updateMany({ where: { podpis: null }, data: { podpis: PODPIS_ONDREJ } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  podpis na faktury: vlozen k ${r.count} firmam`);
  } catch (e) {
    console.warn('  podpis na faktury selhal:', e);
  }
}

/**
 * TENTÝŽ PODPIS I NA SMLOUVY (zadání 28. 9. 2026: „v mém účtu je místo pro
 * podpis, už jsem ho jednou dával kvůli fakturám, nastav ho i tam").
 *
 * Podpis na fakturách visí u fakturační firmy (IssuerCompany.podpis), kdežto
 * smlouvy se podepisují za člověka (User.podpisSmluv) - jsou to dvě různá
 * místa schválně: firma fakturuje, smlouvu podepisuje konkrétní člověk.
 * Naskenovaný podpis je ale jeden a týž, takže se sem jednou zkopíruje.
 *
 * JEN KDE PODPIS CHYBÍ. Kdo si v Mém účtu nahrál vlastní, o něj nepřijde.
 */
async function podpisNaSmlouvy() {
  const ZNAMKA = 'podpis-na-smlouvy-ondrej';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const r = await prisma.user.updateMany({
      where: {
        role: 'ADMIN',
        active: true,
        podpisSmluv: null,
        name: { contains: 'Ondřej Černý', mode: 'insensitive' },
        NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
      },
      data: { podpisSmluv: PODPIS_ONDREJ },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  podpis na smlouvy: vlozen ${r.count} uctum`);
  } catch (e) {
    console.warn('  podpis na smlouvy selhal:', e);
  }
}

/**
 * FAKTURY Z CAFLOU (21. 9. 2026: „stáhnul jsem fyzicky pdf faktur za letošní
 * rok. Co s tím?"). Údaje jsou vyčtené z PDF do importFaktur/caflou-2026.json
 * (2026157-2026206) a caflou-2026-duben-cerven.json (2026107-2026156) - v portálu
 * pak sedí obrat, přehled klientů i projekty. Každý soubor má vlastní známku.
 *
 * Jednorázově (známka v Counter). Faktura, jejíž číslo už v portálu je, se
 * přeskočí - nic se nepřepisuje. Všechny nesly razítko „Již uhrazeno", takže
 * jdou jako uhrazené; datum úhrady z PDF nejde poznat, bere se splatnost.
 * Odběratel se páruje podle IČO, jinak se založí. Projekt podle názvu.
 */
async function importujFakturyZCaflou(soubor: string, ZNAMKA: string) {
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    type Polozka = { popis: string; mnozstvi: number; cena: number; zaklad: number; dph: number };
    type Faktura = {
      cislo: string;
      vystaveno: string;
      duzp: string | null;
      splatnost: string | null;
      mena: 'CZK' | 'EUR';
      odberatel: string;
      ico: string | null;
      dic: string | null;
      ulice: string | null;
      mesto: string | null;
      psc: string | null;
      predmet: string | null;
      projekt: string | null;
      polozky: Polozka[];
    };
    const faktury = JSON.parse(
      readFileSync(join(process.cwd(), 'prisma/importFaktur', soubor), 'utf8'),
    ) as Faktura[];

    const vydavatel =
      (await prisma.issuerCompany.findFirst({ where: { ic: '07459424' } })) ??
      (await prisma.issuerCompany.findFirst({ orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] }));
    if (!vydavatel) {
      console.warn('  import faktur: neni fakturacni firma, zkusi se pri dalsim nasazeni');
      return;
    }
    const ucet = await prisma.bankAccount.findFirst({
      where: { issuerCompanyId: vydavatel.id, accountNumber: { contains: '3169021011' } },
      select: { id: true },
    });
    const den = (d: string | null) => (d ? new Date(`${d}T00:00:00.000Z`) : null);
    const projekty = await prisma.projectMeta.findMany({
      where: { name: { not: null } },
      select: { caflouProjectId: true, name: true },
    });
    const podleNazvu = new Map(projekty.map((p: { caflouProjectId: string; name: string | null }) => [(p.name ?? '').trim().toLowerCase(), p]));

    let vlozeno = 0;
    const preskoceno: string[] = [];
    for (const f of faktury) {
      const existuje = await prisma.invoice.findUnique({ where: { number: f.cislo }, select: { id: true } });
      if (existuje) {
        preskoceno.push(f.cislo);
        continue;
      }

      let firma = f.ico
        ? await prisma.company.findFirst({ where: { ic: f.ico }, select: { id: true } })
        : null;
      if (!firma) {
        firma = await prisma.company.findFirst({
          where: { name: { equals: f.odberatel, mode: 'insensitive' } },
          select: { id: true },
        });
      }
      if (!firma) {
        const c = await prisma.counter.upsert({
          where: { name: 'F' },
          create: { name: 'F', value: 1 },
          update: { value: { increment: 1 } },
        });
        firma = await prisma.company.create({
          data: {
            code: `MSF${String(c.value).padStart(4, '0')}`,
            type: 'KLIENT',
            name: f.odberatel,
            ic: f.ico,
            dic: f.dic,
            addressStreet: f.ulice,
            addressCity: f.mesto,
            addressZip: f.psc,
            addressCountry: 'CZ',
          },
          select: { id: true },
        });
      }

      const projekt = f.projekt ? podleNazvu.get(f.projekt.trim().toLowerCase()) : undefined;
      const splatnost = den(f.splatnost);
      const vystaveno = den(f.vystaveno)!;
      const ted = new Date();
      await prisma.invoice.create({
        data: {
          number: f.cislo,
          variableSymbol: f.cislo.replace(/\D/g, ''),
          issuerCompanyId: vydavatel.id,
          companyId: firma.id,
          bankAccountId: ucet?.id ?? null,
          currency: f.mena,
          exchangeRate: 1,
          issueDate: vystaveno,
          taxDate: den(f.duzp),
          dueDate: splatnost,
          subject: f.projekt || f.predmet,
          note: 'Importováno z PDF faktury z Caflou.',
          status: 'PAID',
          sentAt: vystaveno,
          paidAt: splatnost && splatnost < ted ? splatnost : vystaveno,
          caflouProjectId: projekt?.caflouProjectId ?? null,
          projectName: projekt?.name ?? f.projekt,
          items: {
            create: f.polozky.map((p, i) => ({
              description: p.popis,
              quantity: p.mnozstvi,
              unitPriceMinor: Math.round(p.cena * 100),
              vatRate: p.dph,
              sortOrder: i,
            })),
          },
        },
      });
      vlozeno += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: vlozeno } });
    console.log(`  import faktur z Caflou: vlozeno ${vlozeno}, preskoceno (cislo uz je v portalu): ${preskoceno.join(', ') || '-'}`);
  } catch (e) {
    console.warn('  import faktur z Caflou selhal:', e);
  }
}

/**
 * ZPĚTNÉ OZNAČENÍ ČÁSTÍ ZAKÁZKY (29. 9. 2026).
 *
 * Nové faktury se označí samy při vystavení z nabídky, ale ty už vystavené by
 * se musely proklikat ručně. Projdou se proto nabídky, ze kterých jsou PRÁVĚ
 * DVĚ nestornované faktury - to je přesně ten Albatrosí případ „polovina po
 * podpisu, zbytek potom" - a starší se označí jako první, novější jako druhá.
 *
 * Schválně jen dvojice a jen tam, kde značka ještě není: u tří a víc faktur
 * z jedné nabídky se nedá poznat, co je co, a hádat se to nemá. Kdo to má
 * jinak, přepne si to na faktuře.
 */
/**
 * KLIENT AUDIOLIBRIXU (zadání 29. 9. 2026: „potřebuji, ať tiše označíš
 * u všech projektů u Audiolibrix Libora Böhma").
 *
 * Audiolibrix má v portálu jediný klientský účet, takže se nic nerozhoduje -
 * všechny jeho projekty bez klienta připadnou jemu. Projekty, kde už klient
 * někdo je, se nepřepisují.
 *
 * TIŠE: sahá se jen na sloupec klientUserId. Zprávy o projektu chodí přes
 * notifikace v routách portálu, tady se žádná neodesílá - Libor se nedozví,
 * že ho někdo doplnil, jen mu projekty začnou chodit dál.
 *
 * Bere i dokončené projekty: klient u zakázky je údaj o tom, čí ta zakázka
 * byla, ne jen komu se teď posílá.
 */
async function klientAudiolibrixu() {
  const ZNAMKA = 'klient-audiolibrix-libor-bohm';
  const EMAIL = 'libor.bohm@audiolibrix.com';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const klient = await prisma.user.findFirst({
      where: { email: EMAIL },
      select: { id: true, companyId: true },
    });
    if (!klient?.companyId) {
      console.warn(`  klient ${EMAIL} v portalu neni (nebo nema firmu), projekty Audiolibrixu zustavaji bez klienta`);
      return;
    }
    const vysledek = await prisma.projectMeta.updateMany({
      where: {
        klientUserId: null,
        // Starsi prenesene projekty mohou mit firmu jen textem - hledaji se
        // i podle nej, jinak by cast zakazek zustala bez klienta.
        OR: [
          { companyId: klient.companyId },
          { companyId: null, companyName: { contains: 'Audiolibrix', mode: 'insensitive' } },
        ],
      },
      data: { klientUserId: klient.id },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  klient Audiolibrixu doplnen: Libor Bohm u ${vysledek.count} projektu`);
  } catch (err) {
    console.warn('  klienta Audiolibrixu se nepodarilo doplnit:', err);
  }
}

/**
 * KAM SE MA HOST DOSTAVIT (zadani 30. 9. 2026: „nemuzu u studii v Brne
 * napsat ke kazdemu svou adresu, jsou na ruznem miste" + „zkus ty informace
 * doplnit z naseho webu, je to tam vsechno popsane").
 *
 * Adresa a parkovani jsou u studia od 30. 9. 2026 (kvuli pozvankam na
 * nataceni) a doted byla prazdna. Texty jsou doslova z mediaspace.cz/cs/
 * kontakt - at si je nikdo neopisuje rucne a at se shoduji s tim, co uz
 * klientum rikame na webu.
 *
 * DOPLNUJE JEN PRAZDNE. Co si tym u studia napsal sam, ma prednost - seed
 * do toho nesaha ani pri prvnim behu. Znamka v Counteru pak zaridi, ze se
 * to nepokousi znovu pri kazdem nasazeni.
 */
async function adresyStudii() {
  const ZNAMKA = 'adresy-studii-z-webu';
  const STUDIA: { nazev: string; adresa: string; parkovani: string }[] = [
    {
      nazev: 'Brno I',
      adresa: 'Pod kaštany 2307/30, 616 00 Brno-Žabovřesky',
      parkovani:
        'Parkovat můžete v okolí na modrých zónách, ve všední dny 6:00–17:00 bezplatně; o víkendu jsou modré zóny zdarma. Při příjezdu po 17:00 vám parkování rádi zařídíme přes parkovací systém. MHD: zastávka Klusáčkova nebo Tábor.',
    },
    {
      nazev: 'Brno II',
      adresa: 'Veveří 102, 616 00 Brno-Žabovřesky',
      parkovani:
        'Zaparkujete na soukromém parkovišti přímo před budovou Centrum Veveří nebo za ní, případně v okolí na modrých zónách (všední dny 6:00–17:00 bezplatně, o víkendu zdarma). Při příjezdu po 17:00 vám parkování rádi zařídíme přes parkovací systém; po domluvě je i místo pro hosty. MHD: zastávka Tábor.',
    },
    {
      nazev: 'Praha',
      adresa: 'Bohuslava ze Švamberka 8, 140 00 Praha 4',
      parkovani:
        'V okolí jsou placené zóny, zhruba 20 Kč za hodinu. MHD: asi 200 m od stanice metra Pražského povstání (C).',
    },
    {
      nazev: 'London',
      adresa: '99-103 Lomond Grove, London SE5 7HN, Spojené království',
      parkovani: '',
    },
  ];

  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;

    let doplneno = 0;
    for (const s of STUDIA) {
      const studio = await prisma.studio.findFirst({
        where: { name: { equals: s.nazev, mode: 'insensitive' } },
        select: { id: true, adresa: true, parkovani: true },
      });
      if (!studio) {
        console.warn(`  studio ${s.nazev} v portalu neni, adresu preskakuji`);
        continue;
      }
      const data: { adresa?: string; parkovani?: string } = {};
      if (!studio.adresa?.trim()) data.adresa = s.adresa;
      if (s.parkovani && !studio.parkovani?.trim()) data.parkovani = s.parkovani;
      if (Object.keys(data).length === 0) continue;
      await prisma.studio.update({ where: { id: studio.id }, data });
      doplneno += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  adresy studii doplneny z webu: ${doplneno}`);
  } catch (err) {
    console.warn('  adresy studii se nepodarilo doplnit:', err);
  }
}

async function oznacCastiZakazek() {
  const ZNAMKA = 'faktury-casti-zakazky';
  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;

    const faktury = await prisma.invoice.findMany({
      where: { offerId: { not: null }, status: { not: 'CANCELLED' } },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      select: { id: true, offerId: true, interniCast: true },
    });

    const podleNabidky = new Map<string, { id: string; interniCast: string | null }[]>();
    for (const f of faktury) {
      if (!f.offerId) continue;
      const seznam = podleNabidky.get(f.offerId) ?? [];
      seznam.push({ id: f.id, interniCast: f.interniCast });
      podleNabidky.set(f.offerId, seznam);
    }

    let oznaceno = 0;
    for (const dvojice of podleNabidky.values()) {
      if (dvojice.length !== 2) continue;
      if (dvojice.some((f) => f.interniCast)) continue;
      await prisma.invoice.update({ where: { id: dvojice[0].id }, data: { interniCast: 'PRVNI' } });
      await prisma.invoice.update({ where: { id: dvojice[1].id }, data: { interniCast: 'DRUHA' } });
      oznaceno += 2;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: oznaceno } });
    console.log(`  casti zakazek: oznaceno ${oznaceno} faktur`);
  } catch (e) {
    console.warn('  casti zakazek selhalo:', e);
  }
}

/**
 * ZNAČKA „1. / 2. ČÁST" JEN TAM, KDE SE OPRAVDU FAKTURUJE NADVAKRÁT
 * (zadání 30. 9. 2026: „ty části faktur mají být jen u Albatrosu").
 *
 * Značka vznikla 29. 9. 2026 pro Albatros, jenže se rozdávala KAŽDÉ faktuře
 * vystavené z nabídky - takže se objevila i u klientů, kterým se fakturuje
 * najednou (Audiotéka). Od teď o tom rozhoduje zaškrtávátko na kartě firmy
 * (Company.fakturujeNaCasti); tenhle krok ho jednou zapne Albatrosu a u
 * ostatních firem značku z faktur sundá.
 *
 * NEHÁDÁ SE PODLE NÁZVU NIC JINÉHO NEŽ TO PRVNÍ ZAPNUTÍ. Kdo si zaškrtávátko
 * zapne nebo vypne sám, toho už se to netýká - krok proběhne jen jednou.
 */
async function castiJenTamKdeSeNaCastiFakturuje() {
  const ZNAMKA = 'faktury-casti-jen-albatros';
  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;

    const albatros = await prisma.company.updateMany({
      where: { name: { contains: 'Albatros', mode: 'insensitive' } },
      data: { fakturujeNaCasti: true },
    });

    // Značku sundat u všech, jejichž odběratel na části nefakturuje. Faktura
    // bez odběratele sem nespadá - tam není podle čeho rozhodnout.
    const sundano = await prisma.invoice.updateMany({
      where: { interniCast: { not: null }, company: { is: { fakturujeNaCasti: false } } },
      data: { interniCast: null },
    });

    await prisma.counter.create({ data: { name: ZNAMKA, value: sundano.count } });
    console.log(
      `  casti faktur: zapnuto u ${albatros.count} firem, znacka sundana u ${sundano.count} faktur`,
    );
  } catch (e) {
    console.warn('  omezeni casti faktur selhalo:', e);
  }
}

/**
 * PROJEKT, KTERÝ SE NEPŘEPSAL Z CAFLOU (29. 9. 2026: „tady nám zmizel jeden"
 * projekt, který se nepřepsal z Caflou. Je tam i nabídka. Můžeš ho tam tiše
 * dodat?").
 *
 * GREGOR A MĚSTO POD MĚSTEM (série Letopisy Podzemě 1), Caflou ID 625020,
 * Audiotéka, klient Radka Kopecká. Údaje jsou opsané z karty projektu
 * v Caflou a z nabídky 5260151 (PDF, vystaveno 8. 8. 2026).
 *
 * TIŠE znamená, že se nic nerozesílá: zapisuje se rovnou do databáze, takže
 * klientovi ani týmu nechodí žádná zpráva - na rozdíl od založení projektu
 * v portálu.
 *
 * Nabídka se zakládá jako ODESLANÁ, ne schválená. Že ji klient odklepl, z PDF
 * poznat nejde a radši ať to Ondřej přepne sám, než aby portál tvrdil něco,
 * co se nestalo. Číslo nabídky se bere z PDF a řadu nabídek v portálu
 * neposune - generátor čísla obsazená čísla přeskakuje.
 */
async function projektGregorZCaflou() {
  const ZNAMKA = 'projekt-gregor-625020';
  const CAFLOU_ID = '625020';
  const NAZEV = 'GREGOR A MĚSTO POD MĚSTEM (série Letopisy Podzemě 1)';
  const DRIVE = 'https://drive.google.com/drive/folders/1SawZXphH8yxX5pDLeoJI-8Zpfg87poLY?usp=sharing';
  const VYSTAVENO = new Date('2026-08-08T00:00:00.000Z');

  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;

    // Odběratel podle IČO; kdyby v portálu nebyl, založí se stejně jako při
    // importu faktur - bez firmy by projekt neměl kam patřit.
    let firma = await prisma.company.findFirst({ where: { ic: '28657144' }, select: { id: true, name: true } });
    if (!firma) {
      firma = await prisma.company.findFirst({
        where: { name: { contains: 'AUDIOT', mode: 'insensitive' } },
        select: { id: true, name: true },
      });
    }
    if (!firma) {
      const c = await prisma.counter.upsert({
        where: { name: 'F' },
        create: { name: 'F', value: 1 },
        update: { value: { increment: 1 } },
      });
      firma = await prisma.company.create({
        data: {
          code: `MSF${String(c.value).padStart(4, '0')}`,
          type: 'KLIENT',
          name: 'AUDIOTÉKA.CZ s.r.o.',
          ic: '28657144',
          dic: 'CZ28657144',
          addressStreet: 'Smetanovo náměstí 222/8',
          addressCity: 'Ostrava',
          addressZip: '70200',
          addressCountry: 'CZ',
        },
        select: { id: true, name: true },
      });
    }

    const manazer = await prisma.user.findFirst({
      where: {
        OR: [
          { email: 'karolina.zborilova@mediaspace.cz' },
          { name: { contains: 'Zbořilová', mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });
    // Klient je konkrétní člověk u Audiotéky. Když účet nemá, zůstane aspoň
    // jméno textem - tak to má ProjectMeta.klientName vymyšlené.
    const klient = await prisma.user.findFirst({
      where: { name: { contains: 'Kopeck', mode: 'insensitive' }, companyId: firma.id },
      select: { id: true },
    });

    const uzJe = await prisma.projectMeta.findUnique({
      where: { caflouProjectId: CAFLOU_ID },
      select: { id: true },
    });
    if (!uzJe) {
      await prisma.projectMeta.create({
        data: {
          caflouProjectId: CAFLOU_ID,
          name: NAZEV,
          companyId: firma.id,
          companyName: firma.name,
          statusName: 'V přípravě',
          finished: false,
          projectType: 'Natáčení a postprodukce audioknihy',
          priority: 'MEDIUM',
          managerUserId: manazer?.id ?? null,
          klientUserId: klient?.id ?? null,
          klientName: 'Radka Kopecká',
          driveUrl: DRIVE,
          popis: DRIVE,
          zdroj: 'CAFLOU',
          prenesenoAt: new Date(),
          // Ať projekt sedí v přehledu tam, kde vznikl, a ne na dnešek.
          createdAt: VYSTAVENO,
        },
      });
    }

    const vydavatel =
      (await prisma.issuerCompany.findFirst({ where: { ic: '07459424' }, select: { id: true } })) ??
      (await prisma.issuerCompany.findFirst({
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true },
      }));

    const CISLO = '5260151';
    const nabidkaJe = await prisma.offer.findUnique({ where: { number: CISLO }, select: { id: true } });
    if (vydavatel && !nabidkaJe) {
      await prisma.offer.create({
        data: {
          number: CISLO,
          issuerCompanyId: vydavatel.id,
          companyId: firma.id,
          currency: 'CZK',
          issueDate: VYSTAVENO,
          subject: NAZEV,
          jazyk: 'CS',
          status: 'SENT',
          sentAt: VYSTAVENO,
          approvalToken: randomBytes(24).toString('base64url'),
          caflouProjectId: CAFLOU_ID,
          projectName: NAZEV,
          note: 'Doplněno z PDF nabídky z Caflou.',
          items: {
            create: [
              {
                description: 'Natáčení a postprodukce audioknihy Gregor a město pod městem',
                quantity: 1,
                unit: 'ks',
                unitPriceMinor: 1_710_000,
                vatRate: 21,
                sortOrder: 0,
              },
            ],
          },
        },
      });
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(
      `  projekt Gregor: projekt ${uzJe ? 'uz byl' : 'zalozen'}, nabidka ${nabidkaJe ? 'uz byla' : vydavatel ? 'zalozena' : 'PRESKOCENA (neni fakturacni firma)'}, manazer ${manazer ? 'ano' : 'NENALEZEN'}, klient ${klient ? 'ucet' : 'jen jmenem'}`,
    );
  } catch (e) {
    console.warn('  projekt Gregor selhal:', e);
  }
}

/**
 * Backlog se přestěhoval do Přehledů (21. 9. 2026). Z upravených lišt se
 * položka /backlog odebere, ať tam nevisí odkaz, který jen přesměrovává.
 */
async function backlogZListyDoPrehledu() {
  const ZNAMKA = 'backlog-do-prehledu';
  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;
    const r = await prisma.userMenuItem.deleteMany({ where: { href: '/backlog' } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: r.count } });
    console.log(`  backlog z listy: odebrano ${r.count} polozek`);
  } catch (e) {
    console.warn('  backlog z listy selhal:', e);
  }
}

/**
 * Vedoucí poboček (22. 9. 2026: „Tomáš Ilavský by měl mít přístup k úpravám
 * i brněnských kalendářů. Je to vedoucí pobočky. A to samé Ondřej Černý ml.
 * v Praze"). Jednorázově; dál se to zaškrtává na kartě uživatele.
 */
async function vedouciPobocek() {
  const ZNAMKA = 'vedouci-pobocek';
  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;
    const studia = await prisma.studio.findMany({ select: { id: true, shortName: true } });
    const podle = (k: string) => studia.filter((s: { shortName: string }) => s.shortName === k).map((s: { id: string }) => ({ id: s.id }));

    const tomas = await prisma.user.findFirst({
      where: { OR: [{ email: 'tomas.ilavsky@mediaspace.cz' }, { name: { contains: 'Ilavsk', mode: 'insensitive' } }] },
      select: { id: true },
    });
    const ondrej = await prisma.user.findFirst({
      where: {
        OR: [
          { code: 'MSI0013' },
          { email: { contains: 'ondrej.cernyml', mode: 'insensitive' } },
          { name: { contains: 'Černý ml', mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });
    if (tomas) await prisma.user.update({ where: { id: tomas.id }, data: { vedeStudia: { connect: [...podle('Brno I'), ...podle('Brno II')] } } });
    if (ondrej) await prisma.user.update({ where: { id: ondrej.id }, data: { vedeStudia: { connect: podle('Praha') } } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  vedouci pobocek: Tomas ${tomas ? 'ano' : 'NENALEZEN'}, Ondrej ml. ${ondrej ? 'ano' : 'NENALEZEN'}`);
  } catch (e) {
    console.warn('  vedouci pobocek selhalo:', e);
  }
}

/**
 * TECHNICKÉ PARAMETRY VÝROBY (zadání 27. 9. 2026: „chci nastavit u projektu
 * ještě info o technických parametrech… Každá firma to má jinak").
 *
 * Sady se zakládají JEN JEDNOU. Jakmile je někdo v Administraci upraví, seed
 * do nich už nesahá - jinak by každé nasazení přepsalo, co člověk nastavil.
 * Firmy se napojí podle názvu; co se nenajde, se přiřadí ručně.
 */
async function zalozTechnickeParametry() {
  const ZNAMKA = 'technicke-parametry-vychozi';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const firmy = await prisma.company.findMany({ select: { id: true, name: true } });
    const klic = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim();

    for (const sada of VYCHOZI_SADY) {
      const uzJe = await prisma.technickyProfil.findUnique({ where: { nazev: sada.nazev } });
      if (uzJe) continue;

      const hledane = (sada.firmy ?? []).map(klic);
      const najite = firmy.filter((f) => hledane.some((h) => klic(f.name).includes(h)));

      await prisma.technickyProfil.create({
        data: {
          nazev: sada.nazev,
          druh: sada.druh,
          perex: sada.perex ?? null,
          sekce: sada.sekce as never,
          vychozi: sada.vychozi ?? false,
          poradi: sada.poradi ?? 100,
          firmy: najite.length > 0 ? { connect: najite.map((f) => ({ id: f.id })) } : undefined,
        },
      });
      console.log(
        `  technicke parametry: zalozena sada "${sada.nazev}"` +
          (najite.length > 0 ? ` (firmy: ${najite.map((f) => f.name).join(', ')})` : ''),
      );
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  technicke parametry se nepodarilo zalozit:', err);
  }
}

/**
 * Sady smí měnit Ondřej a Peter (zadání 27. 9. 2026: „měnit to můžu hromadně
 * já nebo Peter. Ostatní zvukaři by to neměli mít možnost upravovat").
 * Jednou nastavit, dál si to řídí Administrace.
 */
async function parametrySpravujiOndrejAPeter() {
  const ZNAMKA = 'tech-parametry-spravci';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const lide = await prisma.user.findMany({
      where: {
        role: 'ADMIN',
        active: true,
        OR: [
          {
            name: { contains: 'Ondřej Černý', mode: 'insensitive' },
            NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
          },
          { name: { contains: 'Peter Dratva', mode: 'insensitive' } },
        ],
      },
      select: { id: true, email: true },
    });

    if (lide.length === 0) {
      console.warn('  technicke parametry: spravci nenalezeni, priznak se nikomu nezapina');
      return;
    }
    await prisma.user.updateMany({
      where: { id: { in: lide.map((u) => u.id) } },
      data: { spravujeTechParametry: true },
    });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  technicke parametry: spravuji ${lide.map((u) => u.email).join(', ')}`);
  } catch (err) {
    console.warn('  technicke parametry: spravce se nepodarilo nastavit:', err);
  }
}

/**
 * JEDNORAZOVY UKLID CHATU (zadani 28. 9. 2026: „zustavaji nam v chatu
 * projekty, ktere uz jsou ukoncene").
 *
 * Kanal k projektu se od ted zavira sam, kdyz projekt skonci - viz
 * uzavriKanalProjektu v lib/chatServer.ts. Tenhle krok doresi historii:
 * projekty, ktere skoncily driv, nez se to zacalo hlidat.
 *
 * ZAVIRA, NEMAZE. Konverzace dostane uzavrenoAt a tim vypadne ze seznamu;
 * zpravy zustavaji v databazi. Rozhoduje priznak `finished` - stitek stavu
 * muze u davno uzavrene zakazky zustat na cemkoliv (viz poznamka
 * v lib/projectTypes.ts).
 */
async function uzavriKanalyUkoncenychProjektu() {
  const ZNAMKA = 'chat-uzavrit-ukoncene-projekty';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const ukoncene = await prisma.projectMeta.findMany({
      where: { finished: true },
      select: { caflouProjectId: true },
    });
    if (ukoncene.length > 0) {
      const { count } = await prisma.conversation.updateMany({
        where: {
          kind: 'PROJEKT',
          uzavrenoAt: null,
          caflouProjectId: { in: ukoncene.map((p) => p.caflouProjectId) },
        },
        data: { uzavrenoAt: new Date() },
      });
      console.log(`  chat: uzavreno ${count} kanalu ukoncenych projektu`);
    }
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  chat: kanaly ukoncenych projektu se nepodarilo uzavrit:', err);
  }
}

/**
 * PŘÍSTUPY DO SEKCÍ PODLE ZAŠKRTÁVÁTEK (zadání 28. 9. 2026: „tam mu pomocí
 * zaškrtávacích polí dávám přístup jednotlivým sekcím").
 *
 * Od téhle chvíle rozhoduje seznam na kartě uživatele, ne role. Aby se
 * přepnutím nikomu nic neztratilo, doplní se stávajícím účtům jednorázově
 * přesně to, co viděly doteď - výchozí sada podle role z lib/pristupy.ts.
 *
 * SUPERADMIN: Ondřej a Peter Drátva („super admin jsem já a druhý bude Peter
 * Drátva"). Ti vidí všechno bez ohledu na zaškrtávátka a jako jediní je
 * rozdávají. Dál se to nastavuje v Administraci, ne tady.
 */
async function pristupyPodleRoli() {
  // Druhy pokus (28. 9. 2026 vecer): prvni bezel s filtrem `pristupy:
  // { isEmpty: true }` a nedosahl na nikoho - cerstve pridany sloupec ma
  // u starych radku NULL, ne prazdne pole, a takovy radek filtr nechytne.
  // Proto se ted ctou ucty do pameti a rozhoduje se v JS.
  const ZNAMKA = 'pristupy-podle-roli-2';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const vychozi: Record<string, string[]> = {
      ADMIN: [
        'PROJEKTY',
        'DOKLADY',
        'PREHLEDY',
        'KALENDARE',
        'STUDIA',
        'FIRMY',
        'ZPRAVY_PORTALU',
        'HERCI',
        'KLIENTI',
      ],
      PRODUKCE: ['PROJEKTY', 'PREHLEDY', 'KALENDARE', 'STUDIA', 'HERCI'],
      ZVUKAR: ['PROJEKTY', 'KALENDARE', 'STUDIA'],
    };

    for (const [role, sekce] of Object.entries(vychozi)) {
      const lide = (await prisma.user.findMany({
        where: { role: role as never },
        select: { id: true, pristupy: true },
      })) as { id: string; pristupy: string[] | null }[];
      let doplneno = 0;
      for (const u of lide) {
        if ((u.pristupy ?? []).length > 0) continue;
        await prisma.user.update({ where: { id: u.id }, data: { pristupy: sekce } });
        doplneno += 1;
      }
      console.log(`  pristupy: ${role} - doplneno ${doplneno} z ${lide.length} uctu`);
    }

    // Superadmini. Hleda se podle jmena, protoze e-maily se lisi podle domeny.
    // „ratva" schvalne bez zacatku: v portalu je ucet psany „Peter Dratva"
    // bez carky a hledani na „Dratva" ho minulo.
    for (const jmeno of ['Ondřej Černý', 'ratva']) {
      const lide = await prisma.user.findMany({
        where: {
          role: 'ADMIN',
          active: true,
          name: { contains: jmeno, mode: 'insensitive' },
          ...(jmeno === 'Ondřej Černý'
            ? { NOT: { name: { contains: 'ml.', mode: 'insensitive' } } }
            : {}),
        },
        select: { id: true, email: true },
      });
      if (lide.length === 0) {
        console.warn(`  pristupy: superadmin ${jmeno} nenalezen`);
        continue;
      }
      await prisma.user.updateMany({
        where: { id: { in: lide.map((u) => u.id) } },
        data: { superadmin: true },
      });
      console.log(`  pristupy: superadmin ${lide.map((u) => u.email).join(', ')}`);
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  pristupy: doplneni podle role selhalo:', err);
  }
}

/**
 * ZVUKAŘI VIDÍ PROJEKTY, ALE NE ROZPOČTY (zadání 1. 10. 2026: „zvukaři mají
 * mít nastavena práva tak, že jen vidí projekty, nevidí rozpočty apod., vidí
 * své výkazy a vidí kalendář ke čtení").
 *
 * CO SE POKAZILO. Výchozí sada zvukaře obsahovala holé `PROJEKTY` bez jediného
 * upřesnění a `maPristup` to vykládá jako „celá sekce = všechna její práva".
 * Zvukaři tím viděli rozpočet, doklady, obchodní část karty i technické
 * parametry. `pristupyDetaily()` (28. 9.) to pak ještě zapsal naplno do
 * databáze, takže to bylo vidět i na zaškrtávátkách.
 *
 * Teď existuje `PROJEKTY.CTENI` (viz lib/pristupy.ts) a tenhle seed ho
 * zvukařům nastaví místo těch ostatních. Kalendář zůstává ke čtení -
 * `KALENDARE.VSICHNI_LIDE` je tam proto, aby sekce nebyla „bez upřesnění“,
 * zapisovat (`KALENDARE.ZAPIS`) zvukař nesmí.
 *
 * VEDOUCÍ POBOČEK SE TO NETÝKÁ. Jejich právo měnit kalendář nejede přes tenhle
 * seznam, ale přes `vedeStudia` na kartě účtu (viz lib/spravaKalendare.ts),
 * takže se tím nehne.
 *
 * Výkazy a honoráře v seznamu sekcí nejsou - o těch rozhoduje role, zvukař je
 * má tak jako tak.
 */
async function zvukariJenCteni() {
  const ZNAMKA = 'zvukari-jen-cteni-1';
  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;

    const SADA = [
      'PROCESY',
      'PROJEKTY',
      'PROJEKTY.CTENI',
      'KALENDARE',
      'KALENDARE.VSICHNI_LIDE',
      'STUDIA',
      'STUDIA.REZERVACE',
    ];

    const lide = (await prisma.user.findMany({
      where: { role: 'ZVUKAR' as never, superadmin: false },
      select: { id: true, email: true },
    })) as { id: string; email: string }[];

    for (const u of lide) {
      await prisma.user.update({ where: { id: u.id }, data: { pristupy: SADA } });
    }
    console.log(`  prava: zvukarum (${lide.length}) nastaveno jen cteni projektu`);
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  prava zvukaru selhala:', err);
  }
}

/**
 * MATĚJ ČERNÝ VEDE LONDÝN (zadání 1. 10. 2026). Stejná cesta jako u Tomáše
 * Ilavského a Ondřeje Černého ml. - vedoucí pobočky smí upravovat kalendář
 * svých studií, i když je jinak zvukař.
 */
async function matejCernyVedeLondyn() {
  const ZNAMKA = 'vedouci-london-matej';
  try {
    if (await prisma.counter.findUnique({ where: { name: ZNAMKA } })) return;

    const studia = (await prisma.studio.findMany({ select: { id: true, shortName: true } })) as {
      id: string;
      shortName: string;
    }[];
    // Pobočka se jmenuje „London"; kdyby se přejmenovala, bereme i „Lond".
    const london = studia
      .filter((s) => s.shortName.toLowerCase().includes('lond'))
      .map((s) => ({ id: s.id }));

    const matej = (await prisma.user.findFirst({
      where: {
        active: true,
        AND: [
          { name: { contains: 'Mat', mode: 'insensitive' } },
          { name: { contains: 'Čern', mode: 'insensitive' } },
        ],
      },
      select: { id: true, email: true },
    })) as { id: string; email: string } | null;

    if (!matej || london.length === 0) {
      console.warn(
        `  vedouci London: ${!matej ? 'Matej Cerny nenalezen' : 'studio London nenalezeno'} - zaskrtne se rucne`,
      );
      return;
    }

    await prisma.user.update({ where: { id: matej.id }, data: { vedeStudia: { connect: london } } });
    console.log(`  vedouci London: ${matej.email}`);
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  vedouci London selhalo:', err);
  }
}

/**
 * ROZPAD SEKCÍ NA JEDNOTLIVÁ PRÁVA (28. 9. 2026 večer: „chci třeba u dokladů,
 * projektů a kalendáře více jednotlivých parametrů").
 *
 * Kdo má celou sekci a žádné její právo, dostane všechna - tak se to i tak
 * vyhodnocuje (viz maPristup v lib/pristupy.ts), tohle to jen zapíše naplno,
 * aby zaškrtávátka na kartě ukazovala pravdu.
 */
async function pristupyDetaily() {
  const ZNAMKA = 'pristupy-detaily-1';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const lide = (await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'PRODUKCE', 'ZVUKAR'] as never } },
      select: { id: true, pristupy: true },
    })) as { id: string; pristupy: string[] | null }[];

    let doplneno = 0;
    for (const u of lide) {
      const ma = u.pristupy ?? [];
      if (ma.length === 0) continue;
      const novy = [...ma];
      for (const sekce of SEKCE) {
        if (!ma.includes(sekce.klic)) continue;
        const prava = sekce.prava.map((p) => p.klic);
        if (prava.some((p) => ma.includes(p))) continue;
        for (const p of prava) if (!novy.includes(p)) novy.push(p);
      }
      if (novy.length === ma.length) continue;
      await prisma.user.update({ where: { id: u.id }, data: { pristupy: novy } });
      doplneno += 1;
    }
    console.log(`  pristupy: prava doplnena u ${doplneno} z ${lide.length} uctu`);
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
  } catch (err) {
    console.warn('  pristupy: rozpad na prava selhal:', err);
  }
}

/**
 * Palubovku vidi zatim jen Ondrej (zadani 27. 9. 2026: „vidim jen ja a tim
 * ridim celou firmu"). Jednou nastavit, dal uz to ma v ruce Administrace.
 */
async function palubovkaJenOndrejovi() {
  const ZNAMKA = 'palubovka-jen-ondrej';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const ondrej = await prisma.user.findFirst({
      where: {
        role: 'ADMIN',
        active: true,
        name: { contains: 'Ondřej Černý', mode: 'insensitive' },
        NOT: { name: { contains: 'ml.', mode: 'insensitive' } },
      },
      select: { id: true, email: true },
    });
    if (!ondrej) {
      console.warn('  palubovka: Ondrejuv ucet nenalezen, nikomu se nezapina');
      return;
    }
    await prisma.user.update({ where: { id: ondrej.id }, data: { vidiPalubovku: true } });
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  palubovka: zapnuta jen u ${ondrej.email}`);
  } catch (err) {
    console.warn('  palubovku se nepodarilo zapnout:', err);
  }
}


/**
 * HISTORIE PORTÁLU DO NOVINEK (17. 10. 2026).
 *
 * Zpětně poskládaný seznam modulů a vychytávek z prisma/novinkyHistorie.ts.
 * ZAKLÁDÁ SE JEN TO, CO V DATABÁZI NENÍ - podle klíče z data a názvu. Co
 * Žůžo-labůžo v portálu přepíše nebo smaže, žádné další nasazení nevrátí.
 */
async function zalozHistoriiPortalu() {
  try {
    const stavajici = await prisma.novinkaPortalu.findMany({ select: { klic: true } });
    const uz = new Set(stavajici.map((n) => n.klic));

    const kZalozeni = HISTORIE_PORTALU.map((n) => {
      const jmeno = n.nazev
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
      return {
        klic: `${n.datum}-${jmeno || 'novinka'}`,
        datum: new Date(`${n.datum}T12:00:00.000Z`),
        nazev: n.nazev,
        popis: n.popis,
        proNewsletter: n.proNewsletter ?? null,
        modul: n.modul,
        typ: n.typ,
        publikum: n.publikum,
        zverejneno: true,
      };
    }).filter((n) => !uz.has(n.klic));

    if (kZalozeni.length === 0) {
      console.log('  novinky portalu: nic noveho');
      return;
    }
    await prisma.novinkaPortalu.createMany({ data: kZalozeni, skipDuplicates: true });
    console.log(`  novinky portalu: zalozeno ${kZalozeni.length}`);
  } catch (err) {
    console.warn('  historii portalu se nepodarilo zalozit:', err);
  }
}


/**
 * JMÉNA V KALENDÁŘI SROVNAT S ÚČTY (19. 10. 2026: „zmen vsechny minule
 * zanamy, at to sedi").
 *
 * Jednorázově: natáčení a nabídky termínů si vedle id účtu drží jméno jako
 * otisk, a ten u přejmenovaných účtů zůstal starý - rozpis projektu pak
 * jednoho herce ukazoval jako dva. Od teď se otisk srovná sám při
 * přejmenování na kartě uživatele (api/admin/users/[id]); tohle dožene, co
 * v databázi zůstalo z dřívějška.
 *
 * Rozhoduje ID účtu, ne podobnost jmen - ručně psaná jména bez účtu (casting,
 * host) zůstávají, jak jsou.
 */
/**
 * NAŠE STRANA PŘEPOSLECHU SE ODDĚLÍ OD KLIENTOVY (zadání 20. 10. 2026: „když
 * budeme poslouchat některé knihy interně nebo si interně v portálu značit
 * něco, tak by to neměl vidět klient a neměla by jít na něj ani žádná
 * notifikace o ukončeném přeposlechu apod.").
 *
 * Od 20. 10. 2026 si každý zápis v AudioTaggeru nese, ČÍ je (PreposlechChyba
 * .interni, PreposlechUdalost.interni, PreposlechStopa.hotovoInterniAt).
 * Záznamy z dřívějška příznak nemají, takže by naše staré poznámky zůstaly
 * klientovi na očích - a přesně o ty tady jde.
 *
 * ROZHODUJE AUTOR, ne obsah: poznámka od účtu s interní rolí (Žůžo-labůžo,
 * Produkce, Zvukař) je naše, poznámka klienta - účtem i odkazem z mailu -
 * jeho. U historie se podle jména dohledá týž klíč; jména bez účtu („Klient",
 * posluchači odkazu) zůstávají klientovi, jak byla.
 *
 * NA CO SE NESAHÁ:
 *  - `PreposlechStav.reviewed` (klientovo „mám přeposlechnuto"). I kdyby ho
 *    tehdy odškrtl někdo od nás, dnes na něm visí, že se u zakázky nemá
 *    upomínat „čekáme na opravy" - sundat ho zpětně by znamenalo rozeslat
 *    klientům upomínky na knihy, které jsou dávno hotové.
 *  - Řádky historie o zámku a o přeposlechnutí (PREPOSLECHNUTO, ZNOVU,
 *    OTEVRENO, POSLUCHAC). Mluví o klientově straně, i když u nich stojí naše
 *    jméno.
 */
async function rozdelPreposlechNaNasAKlienta() {
  const ZNAMKA = 'preposlech-interni-2026-10-20';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const nasi = (await prisma.user.findMany({
      where: { role: { in: ['ADMIN', 'ZVUKAR', 'PRODUKCE'] } },
      select: { id: true, name: true, email: true },
    })) as { id: string; name: string | null; email: string }[];

    if (nasi.length === 0) {
      await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
      return;
    }

    const idNasich = nasi.map((u) => u.id);
    /** Jak se nas clovek podepisuje do historie: jmeno, a kdyz chybi, e-mail. */
    const jmenaNasich = [
      ...new Set(nasi.map((u) => (u.name && u.name.trim() ? u.name.trim() : u.email))),
    ];

    const poznamky = await prisma.preposlechChyba.updateMany({
      where: { createdByUserId: { in: idNasich }, interni: false },
      data: { interni: true },
    });

    const historie = await prisma.preposlechUdalost.updateMany({
      where: {
        interni: false,
        kdo: { in: jmenaNasich },
        typ: { in: ['PRIDANA', 'UPRAVENA', 'SMAZANA', 'VRACENO'] },
      },
      data: { interni: true },
    });

    /**
     * ODŠKRTNUTÉ STOPY SE PŘESTĚHUJÍ. Ruční „tenhle track mám hotový" si do
     * teď odškrtával hlavně náš přeposlouchávač - a od teď je to pole
     * klientovo. Bez přestěhování by zelené stopy skočily klientovi do okna.
     */
    const stopy = (await prisma.preposlechStopa.findMany({
      where: { hotovoAt: { not: null }, hotovoInterniAt: null, hotovoKdo: { in: jmenaNasich } },
      select: { id: true, hotovoAt: true, hotovoKdo: true },
    })) as { id: string; hotovoAt: Date | null; hotovoKdo: string | null }[];

    for (const st of stopy) {
      await prisma.preposlechStopa.update({
        where: { id: st.id },
        data: {
          hotovoInterniAt: st.hotovoAt,
          hotovoInterniKdo: st.hotovoKdo,
          hotovoAt: null,
          hotovoKdo: null,
        },
      });
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(
      `  preposlech: nasich poznamek ${poznamky.count}, radku historie ${historie.count}, odskrtnutych stop ${stopy.length}`,
    );
  } catch (err) {
    console.warn('  rozdeleni preposlechu na nas a klienta se nepodarilo:', err);
  }
}

/**
 * NÁZVY SÉRIÍ VELKÝMI (zadání 20. 10. 2026: „u názvů sérií držme vše velkými
 * písmeny, jako u názvu projektu. Oprav to i zpětně, když někdo napsal
 * malými").
 *
 * Totéž, co se 22. 9. 2026 zavedlo u názvu projektu. Série se v přehledu
 * ukazuje hned vedle názvu knihy, takže „Lake Spark" vedle „STOJÍ ZA ČEKÁNÍ"
 * trčí - a sérii často píše klient do objednávky, takže se to bez pravidla
 * rozejde pokaždé. Od teď se velkými ukládá rovnou (lib/nazevProjektu.ts);
 * tohle dožene, co v databázi zůstalo.
 *
 * Srovnají se všechna tři místa, kde název série leží: projekt, objednávka
 * a předloha hudby série. Hudba se páruje bez ohledu na velikost písmen,
 * takže se tím nic neztratí - jde o to, aby seznam sérií vypadal jednotně.
 *
 * SLÉVÁ TO, CO SE SLÍT MÁ: „Lake spark" a „LAKE SPARK" byly do dneška dvě
 * série a po srovnání jsou jedna, což je přesně ten důvod, proč se to dělá.
 */
async function nazvySeriiVelkymi() {
  const ZNAMKA = 'serie-velkymi-2026-10-20';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    /** Tentýž převod jako v lib/nazevProjektu.ts - seed si ho nese sám. */
    const velkymi = (t: string) => t.replace(/\s+/g, ' ').trim().toLocaleUpperCase('cs-CZ');

    let projektu = 0;
    let objednavek = 0;
    let hudby = 0;

    const projekty = (await prisma.projectMeta.findMany({
      where: { serie: { not: null } },
      select: { caflouProjectId: true, serie: true },
    })) as { caflouProjectId: string; serie: string | null }[];
    for (const p of projekty) {
      const nove = velkymi(p.serie ?? '');
      if (!nove || nove === p.serie) continue;
      await prisma.projectMeta.update({
        where: { caflouProjectId: p.caflouProjectId },
        data: { serie: nove },
      });
      projektu += 1;
    }

    const objednavky = (await prisma.order.findMany({
      where: { serie: { not: null } },
      select: { id: true, serie: true },
    })) as { id: string; serie: string | null }[];
    for (const o of objednavky) {
      const nove = velkymi(o.serie ?? '');
      if (!nove || nove === o.serie) continue;
      await prisma.order.update({ where: { id: o.id }, data: { serie: nove } });
      objednavek += 1;
    }

    const predlohy = (await prisma.hudbaSerie.findMany({
      select: { id: true, serie: true },
    })) as { id: string; serie: string }[];
    for (const h of predlohy) {
      const nove = velkymi(h.serie ?? '');
      if (!nove || nove === h.serie) continue;
      await prisma.hudbaSerie.update({ where: { id: h.id }, data: { serie: nove } });
      hudby += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    if (projektu || objednavek || hudby) {
      console.log(
        `  serie velkymi: projekty ${projektu}, objednavky ${objednavek}, hudba serie ${hudby}`,
      );
    }
  } catch (err) {
    console.warn('  nazvy serii se nepodarilo srovnat na velka pismena:', err);
  }
}

/**
 * VÝSTUPY PRO DEALERY JAECOO 8 (zadání 20. 10. 2026: „u projektu Jaecoo8 radio
 * potřebuju uložit výstupy dle názvu z tabulky. Vzor je AF CENTRUM, s.r.o.").
 *
 * Spot se točí jednou a pak se k němu dotáčí dealerská dotáčka - jeden výstup
 * na každého prodejce. Dealerů je přes třicet a zakládat je v kartě po jednom
 * je půl hodiny klikání, proto jednorázově odsud.
 *
 * VZOREM JE EXISTUJÍCÍ VÝSTUP, ne hodnoty napsané tady: délka, typ, herci,
 * služby i licence se zkopírují z „JAECOO 8 CZ - AF CENTRUM, s.r.o.", který
 * v projektu už je. Kdyby se do nasazení změnil, pojedou podle něj i ostatní.
 * Název se skládá ze stejné předpony („JAECOO 8 CZ - ") plus jméno prodejce
 * přesně tak, jak stojí v tabulce.
 *
 * TEXT SPOTU SE NEVYPLŇUJE. Tohle zakládá řádky, ne obsah - dotáčky se liší
 * jednou větou a ta patří do textu výstupu, až bude odsouhlasená.
 *
 * MĚSTO V ZÁVORCE JEN U SHODY JMEN: Auto Hruška, MACH MOTORS, OLFIN Car
 * a SRBA SERVIS mají dvě pobočky a dva stejně pojmenované výstupy by se
 * v seznamu nedaly rozeznat.
 *
 * Co už v projektu je (podle názvu), se nezakládá znovu.
 */
const DEALERI_JAECOO: { firma: string; mesto: string }[] = [
  { firma: 'AF CENTRUM, s.r.o.', mesto: 'Ostrava - Vítkovice' },
  { firma: 'Auto Hruška s.r.o.', mesto: 'Ostrava' },
  { firma: 'AUTO KALNÝ s.r.o.', mesto: 'Klatovy' },
  { firma: 'AUTOKOMPLEX Matějka s.r.o.', mesto: 'Olomouc' },
  { firma: 'AUTO DORDA s.r.o.', mesto: 'Česká Lípa' },
  { firma: 'Autoprodej Šrámek s.r.o.', mesto: 'Plzeň' },
  { firma: 'AUTOSALON KUDRNA a.s.', mesto: 'Orlová 4-Poruba' },
  { firma: 'AUTOSALON DĚDEK, s.r.o.', mesto: 'Náchod' },
  { firma: 'BRNOCAR a.s.', mesto: 'Brno - Medlánky' },
  { firma: 'CARTec motor, s.r.o.', mesto: 'Brno - Komárov' },
  { firma: 'MACH MOTORS s.r.o.', mesto: 'České Budějovice' },
  { firma: 'MACH MOTORS s.r.o.', mesto: 'Praha' },
  { firma: 'OLFIN Car s.r.o.', mesto: 'Hradec Králové' },
  { firma: 'OLFIN Car s.r.o.', mesto: 'Trutnov' },
  { firma: 'M-CAR', mesto: 'Tábor' },
  { firma: 'ROKO - MOTOR, s.r.o.', mesto: 'Zlín' },
  { firma: 'SRBA SERVIS s.r.o.', mesto: 'Praha - západ (Jíloviště)' },
  { firma: 'UH CAR AUTO, s.r.o.', mesto: 'Staré Město' },
  { firma: 'V-group auto s.r.o.', mesto: 'Kladno' },
  { firma: 'SFR Motor s.r.o.', mesto: 'Praha' },
  { firma: 'SMAŽÍK NORD s.r.o.', mesto: 'Ústí nad Labem' },
  { firma: 'ALGON PLUS - AUTO, a.s.', mesto: 'Cheb' },
  { firma: 'SRBA SERVIS s.r.o.', mesto: 'Praha' },
  { firma: 'AGREGA a.s.', mesto: 'Bludov' },
  { firma: 'AUTO KOUTEK s.r.o.', mesto: 'Liberec' },
  { firma: 'Auto Vysočina s.r.o.', mesto: 'Jihlava' },
  { firma: 'H+H Metel-CZ (Hlouch Motors)', mesto: 'Třebíč' },
  { firma: 'Suchomel New s.r.o.', mesto: 'Ústí nad Orlicí' },
  { firma: 'Elis Auto s.r.o.', mesto: 'Znojmo' },
  { firma: 'KŠV Group s.r.o.', mesto: 'Chomutov Otvice' },
  { firma: 'Auto Hruška s.r.o.', mesto: 'Opava' },
];

async function vystupyJaecooRadio() {
  const ZNAMKA = 'vystupy-jaecoo-radio-2026-10-20';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    /** Vzor pozná projekt líp než jeho název - ten se může přepsat. */
    const vzor = (await prisma.vystup.findFirst({
      where: {
        AND: [
          { nazev: { contains: 'JAECOO', mode: 'insensitive' } },
          { nazev: { contains: 'AF CENTRUM', mode: 'insensitive' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        caflouProjectId: true,
        nazev: true,
        typKlic: true,
        delkaSekund: true,
        sluzby: true,
        rezie: true,
        hudbaNazev: true,
        hudbaAutor: true,
        bezHudby: true,
        klientNaRL: true,
        licenceUziti: true,
        licenceOd: true,
        licenceMesicu: true,
        herci: { select: { id: true } },
        licence: { select: { id: true } },
      },
    })) as
      | {
          id: string;
          caflouProjectId: string;
          nazev: string;
          typKlic: string | null;
          delkaSekund: number | null;
          sluzby: string[];
          rezie: string | null;
          hudbaNazev: string | null;
          hudbaAutor: string | null;
          bezHudby: boolean;
          klientNaRL: string | null;
          licenceUziti: string | null;
          licenceOd: Date | null;
          licenceMesicu: number | null;
          herci: { id: string }[];
          licence: { id: string }[];
        }
      | null;

    if (!vzor) {
      console.log('  vystupy JAECOO: vzor AF CENTRUM nenalezen, preskakuji');
      return;
    }

    // Predpona z nazvu vzoru: „JAECOO 8 CZ - AF CENTRUM, s.r.o." -> „JAECOO 8 CZ".
    const deli = vzor.nazev.indexOf(' - ');
    const predpona = deli > 0 ? vzor.nazev.slice(0, deli) : 'JAECOO 8 CZ';

    const uzVProjektu = (await prisma.vystup.findMany({
      where: { caflouProjectId: vzor.caflouProjectId },
      select: { nazev: true, poradi: true },
    })) as { nazev: string; poradi: number }[];
    const maji = new Set(uzVProjektu.map((v) => v.nazev.trim().toLocaleLowerCase('cs-CZ')));
    let poradi = uzVProjektu.reduce((max, v) => Math.max(max, v.poradi), 0);

    const kolikrat = new Map<string, number>();
    for (const d of DEALERI_JAECOO) {
      kolikrat.set(d.firma, (kolikrat.get(d.firma) ?? 0) + 1);
    }

    let zalozeno = 0;
    for (const dealer of DEALERI_JAECOO) {
      const sMestem = (kolikrat.get(dealer.firma) ?? 0) > 1;
      const nazev = `${predpona} - ${dealer.firma}${sMestem ? ` (${dealer.mesto})` : ''}`;
      if (maji.has(nazev.trim().toLocaleLowerCase('cs-CZ'))) continue;

      poradi += 1;
      await prisma.vystup.create({
        data: {
          caflouProjectId: vzor.caflouProjectId,
          poradi,
          nazev,
          typKlic: vzor.typKlic,
          delkaSekund: vzor.delkaSekund,
          sluzby: vzor.sluzby,
          rezie: vzor.rezie,
          hudbaNazev: vzor.hudbaNazev,
          hudbaAutor: vzor.hudbaAutor,
          bezHudby: vzor.bezHudby,
          klientNaRL: vzor.klientNaRL,
          licenceUziti: vzor.licenceUziti,
          licenceOd: vzor.licenceOd,
          licenceMesicu: vzor.licenceMesicu,
          // Zalozeno nami, ne navrh z objednavky - potvrzene rovnou.
          potvrzenoAt: new Date(),
          herci: { connect: vzor.herci.map((h) => ({ id: h.id })) },
          licence: { connect: vzor.licence.map((l) => ({ id: l.id })) },
        },
      });
      maji.add(nazev.trim().toLocaleLowerCase('cs-CZ'));
      zalozeno += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  vystupy JAECOO: zalozeno ${zalozeno} dealerskych vystupu`);
  } catch (err) {
    console.warn('  vystupy JAECOO se nepodarilo zalozit:', err);
  }
}

/**
 * DOROVNÁNÍ NÁZVŮ DEALERSKÝCH VÝSTUPŮ (20. 10. 2026, oprava téhož dne).
 *
 * První běh pojmenoval výstupy „JAECOO 8 CZ - <prodejce>", jenže vzor
 * „AF CENTRUM, s.r.o." má v portálu ještě příponu s délkou a typem
 * („... - 20s_rádio"), stejně jako hlavní spot. Dealerské řádky tedy mají mít
 * tvar PŘEDPONA + prodejce + PŘÍPONA, ne jen první dvě části.
 *
 * PŘÍPONA SE ČTE ZE VZORU, ne z napsaného řetězce: vzor je ten z výstupů,
 * který nese jméno AF CENTRUM a je nejdelší - tedy ten s příponou. Co je před
 * jménem prodejce, je předpona, co za ním, je přípona.
 *
 * A SMAŽE SE ŘÁDEK NAVÍC. První běh založil i vlastní „AF CENTRUM, s.r.o."
 * bez přípony, protože ho proti vzoru nerozpoznal - je to prázdný duplikát
 * z téhož dne, maže se jen když u něj není text ani rodný list.
 */
async function vystupyJaecooDorovnaniNazvu() {
  const ZNAMKA = 'vystupy-jaecoo-pripona-2026-10-20';
  const VZOROVA_FIRMA = 'AF CENTRUM, s.r.o.';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const kotva = (await prisma.vystup.findFirst({
      where: {
        AND: [
          { nazev: { contains: 'JAECOO', mode: 'insensitive' } },
          { nazev: { contains: 'AF CENTRUM', mode: 'insensitive' } },
        ],
      },
      select: { caflouProjectId: true },
    })) as { caflouProjectId: string } | null;
    if (!kotva) return;

    const vsechny = (await prisma.vystup.findMany({
      where: { caflouProjectId: kotva.caflouProjectId },
      select: { id: true, nazev: true, text: true, _count: { select: { rodneListy: true } } },
    })) as { id: string; nazev: string; text: string | null; _count: { rodneListy: number } }[];

    // Vzor = nejdelsi nazev s AF CENTRUM, tedy ten s priponou.
    const sAfCentrem = vsechny
      .filter((v) => v.nazev.includes(VZOROVA_FIRMA))
      .sort((a, b) => b.nazev.length - a.nazev.length);
    const vzor = sAfCentrem[0];
    if (!vzor) return;

    const kde = vzor.nazev.indexOf(VZOROVA_FIRMA);
    const predpona = vzor.nazev.slice(0, kde);
    const pripona = vzor.nazev.slice(kde + VZOROVA_FIRMA.length);
    // Bez pripony neni co dorovnavat - nazvy uz sedi.
    if (!pripona.trim()) {
      await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
      return;
    }

    const kolikrat = new Map<string, number>();
    for (const d of DEALERI_JAECOO) {
      kolikrat.set(d.firma, (kolikrat.get(d.firma) ?? 0) + 1);
    }

    const podleNazvu = new Map(vsechny.map((v) => [v.nazev, v]));
    let prejmenovano = 0;
    let smazano = 0;

    for (const dealer of DEALERI_JAECOO) {
      const sMestem = (kolikrat.get(dealer.firma) ?? 0) > 1;
      const jmeno = `${dealer.firma}${sMestem ? ` (${dealer.mesto})` : ''}`;
      const stary = `${predpona}${jmeno}`;
      const novy = `${predpona}${jmeno}${pripona}`;
      const radek = podleNazvu.get(stary);
      if (!radek || radek.id === vzor.id) continue;

      // Duplikat vzoru z prvniho behu - prazdny, takze pryc.
      if (podleNazvu.has(novy)) {
        if (!radek.text?.trim() && radek._count.rodneListy === 0) {
          await prisma.vystup.delete({ where: { id: radek.id } });
          smazano += 1;
        }
        continue;
      }

      await prisma.vystup.update({ where: { id: radek.id }, data: { nazev: novy } });
      podleNazvu.set(novy, radek);
      prejmenovano += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  vystupy JAECOO: prejmenovano ${prejmenovano}, smazan duplikat ${smazano}`);
  } catch (err) {
    console.warn('  nazvy dealerskych vystupu se nepodarilo dorovnat:', err);
  }
}

/**
 * POSLEDNÍ DOROVNÁNÍ DEALERSKÝCH VÝSTUPŮ (20. 10. 2026).
 *
 * Předchozí krok srovnával řádky podle seznamu prodejců, takže řádek, jehož
 * název se od seznamu v jediném znaku lišil, zůstal bez přípony. Tenhle
 * nekouká na seznam vůbec: vezme VŠECHNY výstupy projektu, které začínají
 * stejnou předponou jako vzor a nemají v sobě délku („20s_"), a příponu jim
 * doplní. Řádek projektu („JAECOO 8 CZ RÁDIO", bez pomlčky) ani hlavní spot
 * (ten už délku má) tím neprojdou.
 */
async function vystupyJaecooZbytek() {
  const ZNAMKA = 'vystupy-jaecoo-zbytek-2026-10-20';
  const VZOROVA_FIRMA = 'AF CENTRUM, s.r.o.';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const kotva = (await prisma.vystup.findFirst({
      where: {
        AND: [
          { nazev: { contains: 'JAECOO', mode: 'insensitive' } },
          { nazev: { contains: 'AF CENTRUM', mode: 'insensitive' } },
        ],
      },
      select: { caflouProjectId: true },
    })) as { caflouProjectId: string } | null;
    if (!kotva) return;

    const vsechny = (await prisma.vystup.findMany({
      where: { caflouProjectId: kotva.caflouProjectId },
      select: { id: true, nazev: true, text: true, _count: { select: { rodneListy: true } } },
    })) as { id: string; nazev: string; text: string | null; _count: { rodneListy: number } }[];

    const vzor = vsechny
      .filter((v) => v.nazev.includes(VZOROVA_FIRMA))
      .sort((a, b) => b.nazev.length - a.nazev.length)[0];
    if (!vzor) return;

    const kde = vzor.nazev.indexOf(VZOROVA_FIRMA);
    const predpona = vzor.nazev.slice(0, kde);
    const pripona = vzor.nazev.slice(kde + VZOROVA_FIRMA.length);
    if (!pripona.trim() || !predpona.trim()) {
      await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
      return;
    }

    const obsazene = new Set(vsechny.map((v) => v.nazev));
    let dorovnano = 0;
    let smazano = 0;

    for (const v of vsechny) {
      if (v.id === vzor.id) continue;
      if (!v.nazev.startsWith(predpona)) continue;
      // Uz ma delku v nazvu („- 20s_radio", „- 15s_radio") - nechavame byt.
      if (/\d+\s*s_/i.test(v.nazev)) continue;

      const novy = `${v.nazev}${pripona}`;
      if (obsazene.has(novy)) {
        if (!v.text?.trim() && v._count.rodneListy === 0) {
          await prisma.vystup.delete({ where: { id: v.id } });
          smazano += 1;
        }
        continue;
      }
      await prisma.vystup.update({ where: { id: v.id }, data: { nazev: novy } });
      obsazene.add(novy);
      dorovnano += 1;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  vystupy JAECOO zbytek: dorovnano ${dorovnano}, smazano ${smazano}`);
  } catch (err) {
    console.warn('  zbytek dealerskych vystupu se nepodarilo dorovnat:', err);
  }
}

async function srovnejJmenaHercuVKalendari() {
  const ZNAMKA = 'jmena-v-kalendari-srovnana';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;
    const vysledek = await srovnejJmenaVKalendariVsem();
    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(
      `  jmena v kalendari: nataceni ${vysledek.nataceni}, zvukari ${vysledek.strih}, nabidky ${vysledek.nabidky}`,
    );
  } catch (err) {
    console.warn('  jmena v kalendari se nepodarilo srovnat:', err);
  }
}

/**
 * RAZITKO NA ZPRAVY, KTERE UZ JSOU ZA NAMI (oprava 7. 12. 2026: „Bruno nam
 * nejak spi").
 *
 * Bruno nove dobira zpravy bez razitka `Message.brunoAt` - viz
 * lib/brunoZmeskaneServer.ts. Pri nasazeni je prazdne u CELE historie chatu
 * a bez tohohle by se Bruno probral nad zpravami starymi tydny a zacal na ne
 * odpovidat.
 *
 * Uloha sice bere jen poslednich par hodin, ale i to je pri nasazeni cely
 * dnesni provoz znovu. Razitko se proto jednorazove da vsemu, co uz existuje;
 * od tohoto okamziku ho dostavaji jen nove zpravy, a to az kdyz je Bruno
 * opravdu videl.
 */
async function brunoRazitkoNaStareZpravy() {
  const ZNAMKA = 'bruno-razitko-na-stare-zpravy-2026-12-07';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const vysledek = await prisma.message.updateMany({
      where: { brunoAt: null },
      data: { brunoAt: new Date() },
    });

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  Bruno: razitko dostalo ${vysledek.count} starych zprav`);
  } catch (err) {
    console.warn('  razitko na stare zpravy se nepodarilo dat:', err);
  }
}

/**
 * JEDNA STOPA = JEDEN RADEK (oprava 7. 12. 2026).
 *
 * PreposlechStopa se do te doby klicovala PORADIM stopy. Poradi se ale ridi
 * nazvem souboru, takze kdykoliv do slozky pribyla stopa, ktera se seradila
 * jinam nez na konec, posunulo se poradi vsech za ni - a tataz stopa si pak
 * zalozila dalsi radek pod novym cislem. Hlasil to preposlouchavac: „ty
 * prvni, ktere jsem mela poslechnute, se posunuly v seznamu na konec".
 *
 * Nove je identitou NAZEV. Tenhle uklid slouci duplicitni radky do jednoho:
 * plati nejnovejsi, prevezme od starsich odskrtnuti (naše i klientovo)
 * a nejstarsi cas poslechnuti; zbytek se smaze. Bez toho by „3 z 24"
 * pocitalo radky, ne stopy, a ukazovalo vic nez kolik stop vubec je.
 */
async function sloucStopyPreposlechuPodleNazvu() {
  const ZNAMKA = 'preposlech-stopy-podle-nazvu-2026-12-07';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const vsechny = await prisma.preposlechStopa.findMany({
      orderBy: { poslechnutoAt: 'desc' },
      select: {
        id: true,
        caflouProjectId: true,
        trackName: true,
        trackIndex: true,
        poslechnutoAt: true,
        kdo: true,
        hotovoAt: true,
        hotovoKdo: true,
        hotovoInterniAt: true,
        hotovoInterniKdo: true,
      },
    });

    /*
     * Tvar radku se pise rucne. Pri buildu je k dispozici vygenerovany klient
     * a typy by se odvodily, jenze v repozitari je jen zastupny `stubs` -
     * bez teto anotace by `npm run build` spadl na implicitnim `any`.
     */
    type RadekStopy = {
      id: string;
      caflouProjectId: string;
      trackName: string;
      trackIndex: number;
      poslechnutoAt: Date;
      kdo: string | null;
      hotovoAt: Date | null;
      hotovoKdo: string | null;
      hotovoInterniAt: Date | null;
      hotovoInterniKdo: string | null;
    };

    const skupiny = new Map<string, RadekStopy[]>();
    for (const radek of vsechny as RadekStopy[]) {
      const klic = `${radek.caflouProjectId}\u0000${radek.trackName}`;
      const dosud = skupiny.get(klic);
      if (dosud) dosud.push(radek);
      else skupiny.set(klic, [radek]);
    }

    let sloucenych = 0;
    let smazanych = 0;
    for (const radky of skupiny.values()) {
      if (radky.length < 2) continue;
      // Prvni je nejnovejsi (razeno sestupne) - ten zustava.
      const [zustava, ...ostatni] = radky;
      // Tvar se pise rucne, at sedi i pri vygenerovanem klientovi.
      const data: {
        hotovoAt?: Date | null;
        hotovoKdo?: string | null;
        hotovoInterniAt?: Date | null;
        hotovoInterniKdo?: string | null;
        poslechnutoAt?: Date;
        kdo?: string | null;
      } = {};
      if (!zustava.hotovoAt) {
        const s = ostatni.find((r: RadekStopy) => Boolean(r.hotovoAt));
        if (s) {
          data.hotovoAt = s.hotovoAt;
          data.hotovoKdo = s.hotovoKdo;
        }
      }
      if (!zustava.hotovoInterniAt) {
        const s = ostatni.find((r: RadekStopy) => Boolean(r.hotovoInterniAt));
        if (s) {
          data.hotovoInterniAt = s.hotovoInterniAt;
          data.hotovoInterniKdo = s.hotovoInterniKdo;
        }
      }
      // Zajima nas, kdy se stopa poslechla POPRVE.
      const nejstarsi = radky.reduce((a: RadekStopy, b: RadekStopy) =>
        a.poslechnutoAt <= b.poslechnutoAt ? a : b,
      );
      if (nejstarsi.id !== zustava.id) {
        data.poslechnutoAt = nejstarsi.poslechnutoAt;
        data.kdo = nejstarsi.kdo ?? zustava.kdo;
      }
      if (Object.keys(data).length > 0) {
        await prisma.preposlechStopa.update({ where: { id: zustava.id }, data });
      }
      const vysledek = await prisma.preposlechStopa.deleteMany({
        where: { id: { in: ostatni.map((r: RadekStopy) => r.id) } },
      });
      sloucenych += 1;
      smazanych += vysledek.count;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  preposlech: slouceno ${sloucenych} stop, smazano ${smazanych} duplicitnich radku`);
  } catch (err) {
    console.warn('  slouceni stop preposlechu se nepodarilo:', err);
  }
}

/**
 * KDO VIDI POKLADNU (zadani 23. 10. 2026: pokladnu mam videt jen ja
 * a Barbora Siblova).
 *
 * Jsou to titiz lide, kteri uz vidi Banku - at nikdo nic nedokliava. Priznak
 * je dal samostatny: hotovost a bankovni ucet se muzou rozejit a pak se to
 * nastavi v Adminu. Bezi jednou; kdo si pozdeji nekoho odskrtne, o to dalsim
 * nasazenim neprijde.
 */
async function pokladnuVidiKdoBanku() {
  const ZNAMKA = 'pokladna-vidi-kdo-banku';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const vysledek = await prisma.user.updateMany({
      where: { vidiBanku: true },
      data: { vidiPokladnu: true },
    });

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  pokladna: pravo dostalo ${vysledek.count} uctu (podle Banky)`);
  } catch (err) {
    console.warn('  pravo na pokladnu se nepodarilo nastavit:', err);
  }
}

/**
 * VYCHOZI KATEGORIE TECHNIKY (zadani 22. 10. 2026: „potrebuju vytvorit
 * kategorii, kde bude seznam techniky. Bude rozdelen do kategorii").
 *
 * Jen zacatek, ze ktereho se da vyjit - kategorie se daji v portalu
 * prejmenovat, pridat i smazat. Bezi jednou; kdo si je prejmenuje, o ne
 * dalsim nasazenim neprijde.
 */
async function zalozKategorieTechniky() {
  const ZNAMKA = 'technika-vychozi-kategorie';
  try {
    const uz = await prisma.counter.findUnique({ where: { name: ZNAMKA } });
    if (uz) return;

    const vychozi = [
      'Mikrofony',
      'Predzesilovace a prevodniky',
      'Sluchatka',
      'Monitory a reproduktory',
      'Pocitace a disky',
      'Kabelaz a stojany',
      'Kamery a svetla',
      'Nabytek a akustika',
      'Ostatni',
    ];

    let poradi = 10;
    for (const nazev of vychozi) {
      await prisma.technikaKategorie
        .upsert({ where: { nazev }, update: {}, create: { nazev, poradi } })
        .catch(() => undefined);
      poradi += 10;
    }

    await prisma.counter.create({ data: { name: ZNAMKA, value: 1 } });
    console.log(`  technika: zalozeno ${vychozi.length} kategorii`);
  } catch (err) {
    console.warn('  kategorie techniky se nepodarilo zalozit:', err);
  }
}
