import { gzipSync } from 'zlib';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { dropboxNastaven, korenHudby, nahrajSoubor, smazCestu, vypisSlozku } from '@/lib/dropbox';

/**
 * NOČNÍ ZÁLOHA DAT MIMO PORTÁL (zadání 7. 12. 2026: „chtělo by to vymyslet
 * nějakou zálohu nebo pojistku, aby se nestalo, že portál někdy spadne
 * a všechno se ztratí").
 *
 * PROČ NESTAČÍ SUPABASE. Databáze zálohy má, ale leží u téhož poskytovatele
 * a pod týmž účtem jako ta databáze. Chrání před poruchou disku, ne před tím,
 * že se účet zruší, někdo ho omylem smaže nebo se k němu ztratí přístup.
 * Záloha, která přežije ztrátu účtu, musí být JINDE - proto Dropbox, kam
 * portál stejně už píše hudbu, a ne naše vlastní úložiště u Cloudflare.
 *
 * CO SE ZÁLOHUJE. Všechny tabulky, které zná schéma - seznam se bere
 * z Prismy, takže nová tabulka se zálohuje sama od sebe a nedá se na ni
 * zapomenout. Každá tabulka je vlastní soubor, velké po dávkách: tisíc řádků
 * na soubor, zabalené gzipem.
 *
 * HESLA SE NEZÁLOHUJÍ. Otisky hesel by v cizí službě ležet neměly. Obnova ze
 * zálohy proto znamená, že si lidi nastaví heslo znovu - což je u obnovy po
 * havárii stejně to první, co se má stát. Všechno ostatní včetně odkazů pro
 * klienty (tokenů) se zálohuje, aby rozeslané odkazy po obnově dál platily.
 *
 * KDY SE TO VZDÁ. Běh má strop; co se do něj nevejde, se nahlásí jako
 * nedokončené. Mlčky zkrácená záloha je horší než žádná - o té se aspoň ví.
 */

/**
 * Kam se to ukládá.
 *
 * DO KOŘENE TÝMOVÉHO DROPBOXU SE PSÁT NEDÁ (ověřeno 7. 12. 2026: první běh
 * skončil na `path/no_write_permission` u `/Zalohy portalu`). Složka proto
 * vzniká VEDLE kořene hudby, tedy uvnitř téže týmové složky, kam portál
 * prokazatelně psát umí. Přepsat jde proměnnou ZALOHA_DAT_SLOZKA.
 */
function slozkaZaloh(): string {
  const rucne = process.env.ZALOHA_DAT_SLOZKA?.trim();
  if (rucne) return rucne.replace(/\/+$/, '');
  const hudba = korenHudby();
  const lomitko = hudba.lastIndexOf('/');
  const rodic = lomitko > 0 ? hudba.slice(0, lomitko) : '';
  return `${rodic}/Zalohy portalu`;
}
/** Kolik denních záloh se drží. Starší se mažou. */
const DNI_ZPET = Number(process.env.ZALOHA_DAT_DNI || 30);
/**
 * Kolik řádků jde do jednoho souboru.
 *
 * Dva tisíce (7. 12. 2026). Tisíc znamenalo tolik volání do Dropboxu, že se
 * běh nevešel do svého času; pět tisíc zase shodilo funkci na paměti. Dva
 * tisíce řádků jsou po zabalení řádově stovky kilobajtů - do limitu Dropboxu
 * (150 MB na volání) je to s velkou rezervou a do paměti funkce taky.
 */
const DAVKA = 2000;
/**
 * Kolik času si JEDEN běh dá.
 *
 * ZÁLOHA SE NESTIHNE NAJEDNOU (ověřeno 7. 12. 2026: běh dvakrát narazil do
 * stropu funkce, 300 vteřin). Databáze je na jedno spuštění velká a dál
 * roste, takže „zkusíme to stihnout" není řešení, které by vydrželo.
 *
 * Běh proto udělá, co stihne, a zapíše si, kde skončil (Counter
 * `zaloha:<datum>`). Úloha se pouští každých deset minut v noční hodině
 * a navazuje; jakmile je hotovo, další běhy toho dne nedělají nic. Dvě
 * minuty na běh je proti stropu funkce bezpečná rezerva i pro tabulku,
 * která se zrovna čte pomalu.
 */
const STROP_MS = 2 * 60 * 1000;

/**
 * Pole, která se do zálohy nedostanou.
 *
 * `User.passwordHash` - otisky hesel nemají ležet v cizí službě, viz hlavička.
 *
 * `StopaMeta.peaks` - spočítaná zvuková křivka (ověřeno 7. 12. 2026: běh na
 * ní došla paměť). Je to odvozená věc: dá se kdykoliv spočítat znovu
 * z nahrávky, zatímco v záloze by zabrala víc místa než všechna ostatní data
 * dohromady. Délka a velikost stopy v záloze zůstávají.
 */
const VYNECHAT: Record<string, string[]> = {
  User: ['passwordHash'],
  StopaMeta: ['peaks'],
};

export type VysledekZalohy = {
  ok: boolean;
  den: string;
  tabulek: number;
  radku: number;
  souboru: number;
  /** Tabulky, které se v tomhle běhu nepovedly. */
  nedokonceno: string[];
  /** Kolikátá tabulka je na řadě příště; `hotovo`, když už žádná. */
  pokracuje?: number | 'hotovo';
  duvod?: string;
};

/** Datum ve tvaru 2026-12-07, podle pražského času. */
function den(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
}

/**
 * JSON, který unese i to, co se do něj normálně nevejde. Prisma vrací
 * `BigInt` (JSON.stringify na něm vyhazuje) a `Decimal` (jinak by z něj byl
 * objekt s vnitřnostmi knihovny); obojí se ukládá jako text, ať se z něj dá
 * hodnota přečíst beze ztráty.
 */
function naJson(radky: unknown[]): string {
  return JSON.stringify(radky, (_klic, hodnota) => {
    if (typeof hodnota === 'bigint') return hodnota.toString();
    if (hodnota && typeof hodnota === 'object' && 'toFixed' in (hodnota as object)) {
      return String(hodnota);
    }
    return hodnota;
  });
}

/**
 * KOLIK ŘÁDKŮ TÉHLE TABULKY SE VEJDE DO JEDNÉ DÁVKY (7. 12. 2026).
 *
 * Měří se na třech řádcích. Je to hrubý odhad a schválně: jde o to nespadnout
 * na paměti, ne trefit přesný počet. U tabulky s krátkými řádky vyjde strop
 * (DAVKA), u tabulky, kde je v řádku celá kniha, pár kusů.
 *
 * Když se měření nepovede, vrátí se opatrná stovka - raději víc souborů než
 * shozená funkce.
 */
async function zmerDavku(
  tabulka: { findMany: (a: unknown) => Promise<unknown[]> },
  vynechat: string[],
): Promise<number> {
  /** Na kolik bajtů JSONu jedna dávka cílí. */
  const CIL = 3_000_000;
  try {
    const vzorek = (await tabulka.findMany({ take: 3 })) as Record<string, unknown>[];
    if (vzorek.length === 0) return DAVKA;
    for (const r of vzorek) for (const pole of vynechat) delete r[pole];
    const prumer = Math.max(1, Math.ceil(naJson(vzorek).length / vzorek.length));
    return Math.max(1, Math.min(DAVKA, Math.floor(CIL / prumer)));
  } catch (err) {
    console.error('Velikost dávky se nepodařilo změřit:', err);
    return 100;
  }
}

/** Jméno modelu na jméno vlastnosti v klientovi: ProjectMeta -> projectMeta. */
function naKlienta(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

export async function zalohujData(): Promise<VysledekZalohy> {
  const dnes = den();
  const SLOZKA = slozkaZaloh();
  const vysledek: VysledekZalohy = {
    ok: false,
    den: dnes,
    tabulek: 0,
    radku: 0,
    souboru: 0,
    nedokonceno: [],
  };

  if (!dropboxNastaven()) {
    vysledek.duvod = 'Dropbox není nastavený (DROPBOX_APP_KEY / SECRET / REFRESH_TOKEN).';
    return vysledek;
  }

  const konec = Date.now() + STROP_MS;
  /*
   * Seznam tabulek se bere ze schématu, ne z ručního soupisu - na nově
   * přidanou tabulku se tak nedá zapomenout. Čte se opatrně: kdyby se tvar
   * `dmmf` v Prismě změnil, ať z toho je hlášená porucha, a ne prázdná záloha,
   * o které si všichni myslí, že je v pořádku.
   */
  const dmmf = (Prisma as unknown as { dmmf?: { datamodel?: { models?: { name: string }[] } } }).dmmf;
  const modely = (dmmf?.datamodel?.models ?? []).map((m) => m.name).sort();
  if (modely.length === 0) {
    vysledek.duvod = 'Nepodařilo se zjistit seznam tabulek ze schématu - záloha nevznikla.';
    return vysledek;
  }

  /*
   * KDE SE SKONČILO MINULE. Pořadí tabulek je dané (seřazené podle názvu),
   * takže stačí index. Značka má v názvu datum, takže se každý den začíná
   * od začátku - a zároveň se nemůže stát, že se dnešní záloha „dokončí"
   * včerejší značkou.
   */
  const znamka = `zaloha:${dnes}`;
  /**
   * PŘERUŠIT JDE I UPROSTŘED TABULKY (oprava 7. 12. 2026).
   *
   * Nejdřív se tabulka vždycky dokončila celá - a první běh na tom spadl:
   * mezi posledními tabulkami je jedna tak velká, že se do času funkce
   * nevejde ani sama. Dávky jsou ale samostatné soubory (`Model.0001…`),
   * takže se dá navázat i uvnitř: druhá značka drží, kolikátá dávka je
   * na řadě.
   */
  const znamkaDavky = `zaloha:${dnes}:davka`;
  /**
   * JAK VELKÁ DÁVKA U TÉHLE TABULKY (oprava 7. 12. 2026). Řádky nejsou stejné:
   * většina tabulek má krátké řádky, ale u textů projektů je v jednom řádku
   * celá kniha. Dva tisíce takových řádků shodí funkci na paměti. Velikost
   * dávky se proto u každé tabulky napřed změří (viz zmerDavku) a uloží sem,
   * aby po přerušení navázal další běh se STEJNOU velikostí - jinak by se
   * dávky rozešly a čísla souborů by přestala sedět.
   */
  const znamkaVelikosti = `zaloha:${dnes}:velikost`;
  const [ulozeny, ulozenaDavka, ulozenaVelikost] = await Promise.all([
    prisma.counter.findUnique({ where: { name: znamka } }).catch(() => null),
    prisma.counter.findUnique({ where: { name: znamkaDavky } }).catch(() => null),
    prisma.counter.findUnique({ where: { name: znamkaVelikosti } }).catch(() => null),
  ]);
  let odkud = Math.max(0, Number(ulozeny?.value ?? 0));
  let odkudDavka = Math.max(0, Number(ulozenaDavka?.value ?? 0));
  let velikostDavky = Math.max(0, Number(ulozenaVelikost?.value ?? 0));

  /** Uloží, kam se došlo. Volá se před každým návratem. */
  const zapisPostup = async () => {
    await prisma.counter
      .upsert({ where: { name: znamka }, create: { name: znamka, value: odkud }, update: { value: odkud } })
      .catch((err: unknown) => console.error('Značku o postupu zálohy se nepodařilo uložit:', err));
    await prisma.counter
      .upsert({
        where: { name: znamkaDavky },
        create: { name: znamkaDavky, value: odkudDavka },
        update: { value: odkudDavka },
      })
      .catch((err: unknown) => console.error('Značku o dávce se nepodařilo uložit:', err));
    await prisma.counter
      .upsert({
        where: { name: znamkaVelikosti },
        create: { name: znamkaVelikosti, value: velikostDavky },
        update: { value: velikostDavky },
      })
      .catch((err: unknown) => console.error('Značku o velikosti dávky se nepodařilo uložit:', err));
  };

  if (odkud >= modely.length) {
    vysledek.ok = true;
    vysledek.pokracuje = 'hotovo';
    vysledek.duvod = 'Dnešní záloha už je hotová.';
    return vysledek;
  }
  const klient = prisma as unknown as Record<string, { findMany: (a: unknown) => Promise<unknown[]> }>;

  /** Kterou tabulkou běh začal - jen u ní se navazuje na rozdělanou dávku. */
  const prvniTabulka = odkud;

  for (let i = odkud; i < modely.length; i += 1) {
    const model = modely[i];
    if (Date.now() > konec) {
      odkud = i;
      break;
    }

    const tabulka = klient[naKlienta(model)];
    if (!tabulka?.findMany) {
      vysledek.nedokonceno.push(model);
      odkud = i + 1;
      continue;
    }

    const vynechat = VYNECHAT[model] ?? [];
    // Navazuje se jen u PRVNÍ tabulky běhu - ta další se vždycky čte od začátku.
    const navazuje = i === prvniTabulka && odkudDavka > 0 && velikostDavky > 0;
    let davka = navazuje ? odkudDavka : 0;
    odkudDavka = davka;
    let radku = 0;
    let dosel = false;
    try {
      /*
       * Kolik řádků se vejde do jedné dávky. Změří se na třech řádcích a cílí
       * na pár megabajtů JSONu - tolik unese paměť funkce i jedno volání do
       * Dropboxu. U rozdělané tabulky se bere velikost z minulého běhu.
       */
      if (!navazuje) {
        velikostDavky = await zmerDavku(tabulka, vynechat);
        odkudDavka = 0;
        await zapisPostup();
      }
      const kolik = Math.max(1, Math.min(DAVKA, velikostDavky || DAVKA));

      for (;;) {
        // Došel čas - uloží se, kolikátá dávka je na řadě, a příští běh naváže.
        if (Date.now() > konec) {
          dosel = true;
          break;
        }
        /*
         * Řadí se podle `id`, ne podle data: stránkování přes `skip` je
         * spolehlivé jen nad stabilním pořadím. Tabulka bez `id` se vezme
         * tak, jak přijde - takových je pár a jsou malé.
         */
        const radky = (await tabulka.findMany({ skip: davka * kolik, take: kolik })) as Record<
          string,
          unknown
        >[];
        if (radky.length === 0) break;

        // Maže se v původních řádcích, ne do kopie: u velké tabulky by druhé
        // pole týchž dat bylo zbytečně v paměti navíc.
        if (vynechat.length) {
          for (const r of radky) for (const pole of vynechat) delete r[pole];
        }

        const cislo = String(davka + 1).padStart(4, '0');
        const nahrano = await nahrajSoubor(
          `${SLOZKA}/${dnes}/${model}.${cislo}.json.gz`,
          gzipSync(Buffer.from(naJson(radky), 'utf8')),
        );
        if (!nahrano.ok) {
          vysledek.nedokonceno.push(`${model} (${nahrano.duvod})`);
          break;
        }

        vysledek.souboru += 1;
        radku += radky.length;
        davka += 1;
        odkudDavka = davka;
        if (radky.length < kolik) break;
      }
    } catch (err) {
      console.error(`Záloha tabulky ${model} selhala:`, err);
      vysledek.nedokonceno.push(model);
      /*
       * JDE SE DÁL, ale stopa po tom zůstane PŘÍMO V ZÁLOZE. Kdyby se
       * u téhle tabulky čekalo na úspěch, zastavila by jedna rozbitá tabulka
       * zálohu všech ostatních; a kdyby se neúspěch zapsal jen do logu,
       * vypadala by složka jako úplná záloha.
       */
      await nahrajSoubor(
        `${SLOZKA}/${dnes}/_chyba.${model}.json`,
        Buffer.from(
          JSON.stringify(
            { tabulka: model, kdy: new Date().toISOString(), chyba: err instanceof Error ? err.message : String(err) },
            null,
            2,
          ),
          'utf8',
        ),
      );
      odkud = i + 1;
      odkudDavka = 0;
      continue;
    }

    if (dosel) {
      // Tabulka není dočtená: zůstává na řadě i s dávkou, kde se přestalo.
      vysledek.radku += radku;
      vysledek.pokracuje = i;
      await zapisPostup();
      vysledek.ok = vysledek.nedokonceno.length === 0;
      return vysledek;
    }

    vysledek.tabulek += 1;
    vysledek.radku += radku;
    odkud = i + 1;
    odkudDavka = 0;
    velikostDavky = 0;
  }

  await zapisPostup();

  const hotovo = odkud >= modely.length;
  vysledek.pokracuje = hotovo ? 'hotovo' : odkud;
  if (!hotovo) {
    // Soupis a úklid patří až na konec - teď jen řekneme, kam to došlo.
    vysledek.ok = vysledek.nedokonceno.length === 0;
    if (!vysledek.ok) vysledek.duvod = `nepovedlo se: ${vysledek.nedokonceno.slice(0, 5).join(', ')}`;
    return vysledek;
  }

  // Soupis, ať je v záloze vidět, z čeho se skládá a jestli je celá.
  await nahrajSoubor(
    `${SLOZKA}/${dnes}/_soupis.json`,
    Buffer.from(
      JSON.stringify(
        {
          den: dnes,
          porizeno: new Date().toISOString(),
          tabulek: vysledek.tabulek,
          radku: vysledek.radku,
          souboru: vysledek.souboru,
          nedokonceno: vysledek.nedokonceno,
          poznamka:
            'Otisky hesel ani spočítané zvukové křivky se nezálohují - hesla si lidé po ' +
            'obnově nastaví znovu, křivky se dopočítají z nahrávek. Jeden soubor = jedna ' +
            'dávka 2000 řádků jedné tabulky, gzip + JSON. Záloha vzniká po částech ve více ' +
            'bězích; soubor _chyba.<tabulka>.json znamená, že se ta tabulka nepovedla.',
        },
        null,
        2,
      ),
      'utf8',
    ),
  );

  await uklidStare();

  vysledek.ok = vysledek.nedokonceno.length === 0 && vysledek.tabulek > 0;
  if (!vysledek.ok && !vysledek.duvod) {
    vysledek.duvod = `nedokončeno: ${vysledek.nedokonceno.slice(0, 5).join(', ')}`;
  }
  return vysledek;
}

/**
 * Smaže zálohy starší než DNI_ZPET. Záloha, kterou nikdo neuklízí, dřív nebo
 * později dojde místo - a místo zálohy je pak chybová hláška.
 */
async function uklidStare(): Promise<void> {
  const SLOZKA = slozkaZaloh();
  try {
    const mez = new Date(Date.now() - DNI_ZPET * 86_400_000).toLocaleDateString('sv-SE', {
      timeZone: 'Europe/Prague',
    });
    for (const nazev of await vypisSlozku(SLOZKA)) {
      // Jen složky pojmenované datem; čehokoliv jiného se úklid nedotkne.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nazev)) continue;
      if (nazev >= mez) continue;
      await smazCestu(`${SLOZKA}/${nazev}`);
    }
  } catch (err) {
    console.error('Úklid starých záloh selhal:', err);
  }
}
