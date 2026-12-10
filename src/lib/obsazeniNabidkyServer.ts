import { randomBytes } from 'crypto';
import { prisma } from '@/lib/db';
import { naData } from '@/lib/ukazkyServer';
import type { UkazkaData } from '@/lib/prezentaceNabidky';

/**
 * OBSAZENÍ A VÝBĚR HLASŮ NA NABÍDCE (zadání 5. 12. 2026: „potřebuju
 * v některých případech poslat s nabídkou na klienta i výběr hlasů … někdy
 * je třeba v rádiovém spotu i rozepsat obsazení. Třeba MUŽ 1 - Petr Štěpán,
 * MUŽ 2 - Ondřej Novák, ŽENA - Katarína Tlapák, Voiceover - Luboš Ondráček").
 *
 * JEDEN TVAR NA OBOJÍ - viz model NabidkaRole. Role s jedním hlasem je
 * rozpis, role s víc hlasy je výběr. Tenhle soubor je jediné místo, kde se
 * obsazení čte a zapisuje; stránka nabídky i editor dostanou hotová data.
 *
 * UKÁZKA JE NEPOVINNÁ. Zadání počítá s tím, že se obsazení posílá i bez
 * poslechu - jen jména u rolí.
 */

export type HlasVNabidce = {
  id: string;
  jmeno: string;
  poznamka: string | null;
  vybrano: boolean;
  /**
   * NAŠE DOPORUČENÍ - zelená hvězdička (6. 12. 2026). Nanejvýš jeden hlas
   * v roli; stejná věc jako `preferovany` u návrhů herců na projektu.
   */
  doporuceny: boolean;
  /** Účet herce, když se jméno podařilo spárovat - podle něj se hlas propíše do projektu. */
  herecId: string | null;
  /**
   * Ukázky toho hlasu, v pořadí. Prázdné, když se posílá jen jméno bez
   * poslechu. Herec jich má běžně víc (JMÉNO_1, JMÉNO_2 …) - viz
   * ukazkyPoHercich v lib/prezentaceNabidky.ts.
   */
  ukazky: UkazkaData[];
};

export type RoleVNabidce = {
  id: string;
  /** Prázdné u samostatného hlasu - viz pozn. v API; nevypisuje se nadpis. */
  nazev: string;
  /** Klient si u téhle role vybírá - má z čeho (víc než jeden hlas). */
  naVyber: boolean;
  vybranoAt: string | null;
  hlasy: HlasVNabidce[];
};

const VYBER = {
  id: true,
  nazev: true,
  vybranoAt: true,
  hlasy: {
    orderBy: { poradi: 'asc' },
    select: {
      id: true,
      jmeno: true,
      poznamka: true,
      vybrano: true,
      doporuceny: true,
      herecId: true,
      ukazkaIds: true,
    },
  },
} as const;

/** Obsazení jedné nabídky, seřazené tak, jak se má vykreslit. */
export async function nactiObsazeni(offerId: string): Promise<RoleVNabidce[]> {
  const role = await prisma.nabidkaRole
    .findMany({
      where: { offerId },
      orderBy: [{ poradi: 'asc' }, { createdAt: 'asc' }],
      select: VYBER,
    })
    .catch(() => []);

  /**
   * Ukázky jedním dotazem na celou nabídku, ne po hlasech. Rolí bývá pět
   * a hlasů pod nimi deset, takže by to jinak byla desítka dotazů na
   * stránku, kterou otevírá klient.
   *
   * Vyřazené se nenačítají - vyřazení je způsob, jak demo stáhnout z oběhu
   * (stejně to dělá /api/ukazky/<id>/soubor).
   */
  const vsechnyIds = Array.from(
    new Set(role.flatMap((r) => r.hlasy.flatMap((h) => h.ukazkaIds ?? []))),
  );
  const ukazky = new Map<string, UkazkaData>();
  if (vsechnyIds.length > 0) {
    const radky = await prisma.ukazkaNabidky
      .findMany({
        where: { id: { in: vsechnyIds }, aktivni: true },
        select: {
          id: true,
          druh: true,
          nazev: true,
          popis: true,
          typSouboru: true,
          delka: true,
          stitky: true,
          // Hotová křivka jde se stránkou (8. 12. 2026) - bez ní by prohlížeč
          // stahoval celou ukázku jen proto, aby ji nakreslil.
          peaks: true,
        },
      })
      .catch(() => []);
    for (const u of radky as Parameters<typeof naData>[0][]) ukazky.set(u.id, naData(u));
  }

  return role.map((r) => ({
    id: r.id,
    nazev: r.nazev,
    naVyber: r.hlasy.length > 1,
    vybranoAt: r.vybranoAt ? r.vybranoAt.toISOString() : null,
    hlasy: r.hlasy.map((h) => ({
      id: h.id,
      jmeno: h.jmeno,
      poznamka: h.poznamka,
      vybrano: h.vybrano,
      doporuceny: Boolean(h.doporuceny),
      herecId: h.herecId ?? null,
      // Pořadí drží seznam u hlasu; co se mezitím vyřadilo, vypadne.
      ukazky: (h.ukazkaIds ?? [])
        .map((id: string) => ukazky.get(id))
        .filter((u: UkazkaData | undefined): u is UkazkaData => Boolean(u)),
    })),
  }));
}

/** Co přijde z editoru. Prázdné `id` = nový řádek. */
export type ZapisRole = {
  id?: string | null;
  nazev: string;
  hlasy: {
    id?: string | null;
    jmeno: string;
    herecId?: string | null;
    ukazkaIds?: string[] | null;
    poznamka?: string | null;
    /** Naše hvězdička. Víc než jedna v roli se při ukládání ořízne na první. */
    doporuceny?: boolean | null;
  }[];
};

/**
 * Přepíše obsazení nabídky na to, co je ve formuláři.
 *
 * PROČ CELÉ NARÁZ: v editoru se role přidávají, mažou a přetahují; posílat
 * každou změnu zvlášť by znamenalo držet v prohlížeči rozdíl proti serveru.
 *
 * VÝBĚR KLIENTA PŘEŽIJE ÚPRAVU. Role i hlasy, které přijdou s `id`, se
 * aktualizují, takže když se po odeslání jen opraví překlep v názvu role,
 * nepřijde se o to, co už si klient vybral. Smazaný hlas svůj výběr
 * pochopitelně bere s sebou.
 */
/** Jméno na klíč pro porovnání - bez diakritiky, bez velikosti písmen. */
function klicJmena(jmeno: string): string {
  return jmeno
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('cs')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ke jménům hlasů dohledá účty herců (5. 12. 2026: „hlasy se pak propíšou
 * do projektu"). Bez účtu se hlas do projektu propsat nedá - projekt vede
 * herce jako uživatele, ne jako text.
 *
 * Páruje se podle jména bez diakritiky a velikosti písmen; co se nenajde
 * nebo najde dvakrát, zůstane bez účtu. Radši nic než špatný herec
 * v projektu.
 */
async function dohledejUcty(jmena: string[]): Promise<Map<string, string>> {
  const hledana = new Set(jmena.map(klicJmena).filter(Boolean));
  if (hledana.size === 0) return new Map();

  const herci = await prisma.user
    .findMany({ where: { role: 'HEREC', active: true }, select: { id: true, name: true } })
    .catch(() => []);

  const podleKlice = new Map<string, string | null>();
  for (const h of herci as { id: string; name: string | null }[]) {
    const klic = klicJmena(h.name ?? '');
    if (!klic || !hledana.has(klic)) continue;
    // Dvě shody = nevíme která; takový hlas zůstane bez účtu.
    podleKlice.set(klic, podleKlice.has(klic) ? null : h.id);
  }

  const vysledek = new Map<string, string>();
  for (const [klic, id] of podleKlice) if (id) vysledek.set(klic, id);
  return vysledek;
}

export async function ulozObsazeni(offerId: string, role: ZapisRole[]): Promise<void> {
  const ucty = await dohledejUcty(role.flatMap((r) => r.hlasy.map((h) => h.jmeno)));

  // Jakmile je co poslat dál, ať je připravený i odkaz na to (6. 12. 2026).
  if (role.some((r) => r.hlasy.length > 0)) await zajistiHlasyToken(offerId);

  /*
   * JEDNA HVĚZDIČKA NA SKUPINU (6. 12. 2026). Skupina je role podle názvu;
   * všechny role BEZ názvu jsou jedna skupina, protože takhle se zapisují
   * hlasy na výběr - každý jako vlastní bezejmenný řádek. Editor hlídá
   * totéž, ale rozhoduje se to tady: druhé okno nebo starý požadavek by
   * jinak dokázaly poslat doporučení dvě a klient by nevěděl, co z toho
   * doporučujeme.
   */
  const obsazenaSkupina = new Set<string>();
  const doporucene = new Set<string>();
  role.forEach((r, ri) => {
    const skupina = r.nazev.trim().toLocaleLowerCase('cs');
    r.hlasy.forEach((h, hi) => {
      if (!h.doporuceny || obsazenaSkupina.has(skupina)) return;
      obsazenaSkupina.add(skupina);
      doporucene.add(`${ri}:${hi}`);
    });
  });

  await prisma.$transaction(async (tx) => {
    const puvodni = await tx.nabidkaRole.findMany({
      where: { offerId },
      select: { id: true, hlasy: { select: { id: true } } },
    });

    const zustavaji = new Set(role.map((r) => r.id).filter((id): id is string => Boolean(id)));
    const kSmazani = puvodni.filter((r) => !zustavaji.has(r.id)).map((r) => r.id);
    if (kSmazani.length > 0) {
      await tx.nabidkaRole.deleteMany({ where: { id: { in: kSmazani }, offerId } });
    }

    for (const [poradi, r] of role.entries()) {
      // `offerId` je v podmínce, ne jen v kontrole nad ní - cizí role se
      // tudy nedá přepsat ani podvrženým `id`.
      const existujici = r.id ? puvodni.find((p) => p.id === r.id) : null;
      const roleId = existujici
        ? (
            await tx.nabidkaRole.update({
              where: { id: existujici.id },
              data: { nazev: r.nazev, poradi },
              select: { id: true },
            })
          ).id
        : (
            await tx.nabidkaRole.create({
              data: { offerId, nazev: r.nazev, poradi },
              select: { id: true },
            })
          ).id;

      const puvodniHlasy = existujici?.hlasy.map((h) => h.id) ?? [];
      const zustavajiHlasy = new Set(r.hlasy.map((h) => h.id).filter((id): id is string => Boolean(id)));
      const hlasyKSmazani = puvodniHlasy.filter((id) => !zustavajiHlasy.has(id));
      if (hlasyKSmazani.length > 0) {
        await tx.nabidkaHlas.deleteMany({ where: { id: { in: hlasyKSmazani }, roleId } });
      }

      for (const [poradiHlasu, h] of r.hlasy.entries()) {
        const data = {
          jmeno: h.jmeno,
          // Co přišlo z editoru má přednost; jinak se páruje podle jména.
          herecId: h.herecId || ucty.get(klicJmena(h.jmeno)) || null,
          ukazkaIds: h.ukazkaIds ?? [],
          poznamka: h.poznamka?.trim() || null,
          doporuceny: doporucene.has(`${poradi}:${poradiHlasu}`),
          poradi: poradiHlasu,
        };
        if (h.id && puvodniHlasy.includes(h.id)) {
          await tx.nabidkaHlas.update({ where: { id: h.id }, data });
        } else {
          await tx.nabidkaHlas.create({ data: { ...data, roleId } });
        }
      }
    }
  });
}

/**
 * Klient klepl na hlas: zapne ho, nebo vypne (5. 12. 2026: „a dejme možnost
 * vybrat hlasy").
 *
 * VÍC HLASŮ, NE JEDEN. Do teď se u role dal vybrat právě jeden a klepnutí na
 * druhý ten první zhaslo. Jenže castingem se často vybírá víc lidí naráz -
 * dvojhlas, nebo „tyhle dva nám sedí, vyberte z nich vy". Přepínač zvládne
 * obojí: kdo chce jeden, klepne jednou.
 *
 * Role se hledá přes `offerId`, ne jen podle `roleId` z těla požadavku -
 * s cizím tokenem se tak do cizí nabídky nedá sáhnout.
 */
export async function prepniHlas(
  offerId: string,
  roleId: string,
  hlasId: string,
): Promise<{ role: string; jmeno: string; vybrano: boolean } | null> {
  const role = await prisma.nabidkaRole
    .findFirst({
      where: { id: roleId, offerId },
      select: { id: true, nazev: true, hlasy: { select: { id: true, jmeno: true, vybrano: true } } },
    })
    .catch(() => null);
  if (!role) return null;

  const hlas = (role.hlasy as { id: string; jmeno: string; vybrano: boolean }[]).find(
    (h) => h.id === hlasId,
  );
  if (!hlas) return null;

  const nove = !hlas.vybrano;
  await prisma.$transaction([
    prisma.nabidkaHlas.update({ where: { id: hlas.id }, data: { vybrano: nove } }),
    prisma.nabidkaRole.update({
      where: { id: role.id },
      data: { vybranoAt: nove ? new Date() : null },
    }),
  ]);

  return { role: role.nazev, jmeno: hlas.jmeno, vybrano: nove };
}

/**
 * VYBRANÉ HLASY DO PROJEKTU (5. 12. 2026: „hlasy se pak propíšou do
 * projektu").
 *
 * Co si klient v castingu vybral, se přidá mezi herce projektu - jinak by to
 * někdo musel přepisovat ručně a při plánování frekvencí by se na to přišlo
 * pozdě. Přidává se, nikdy neodebírá: herce, který je u projektu z jiného
 * důvodu, nesmí odkliknutí v nabídce vyhodit.
 *
 * Propíšou se jen hlasy se spárovaným účtem - projekt vede herce jako
 * uživatele, ne jako text. Vrací jména, která se propsat nedala, ať je
 * o tom v portálu zmínka.
 */
export async function propisVybraneDoProjektu(
  offerId: string,
  caflouProjectId: string | null,
): Promise<{ pridano: number; bezUctu: string[] }> {
  if (!caflouProjectId) return { pridano: 0, bezUctu: [] };

  const role = await prisma.nabidkaRole
    .findMany({
      where: { offerId },
      select: { hlasy: { where: { vybrano: true }, select: { jmeno: true, herecId: true } } },
    })
    .catch(() => []);

  const vybrane = role.flatMap((r) => r.hlasy) as { jmeno: string; herecId: string | null }[];
  const ids = Array.from(new Set(vybrane.map((h) => h.herecId).filter((id): id is string => Boolean(id))));
  const bezUctu = vybrane.filter((h) => !h.herecId).map((h) => h.jmeno);
  if (ids.length === 0) return { pridano: 0, bezUctu };

  try {
    await prisma.projectMeta.update({
      where: { caflouProjectId },
      data: { herci: { connect: ids.map((id) => ({ id })) } },
    });
  } catch (err) {
    // Projekt bez karty (ProjectMeta) není chyba klienta - výběr platí dál.
    console.error('Vybrané hlasy se nepodařilo propsat do projektu:', err);
    return { pridano: 0, bezUctu };
  }

  return { pridano: ids.length, bezUctu };
}

/**
 * ODKAZ JEN NA HLASY (6. 12. 2026: „měla by tam být možnost to poslat na
 * klienta - když to pošlu na agenturu, tak on to může zkopírovat a poslat
 * přímo na klienta, jde mi o ty hlasy jen").
 *
 * Agentura dostane nabídku s cenami; svému klientovi ale potřebuje poslat
 * jen hlasy. Tenhle token otevírá stránku /hlasy/<token>, kde není ani cena,
 * ani údaje z dokladu, ani nic ke schválení.
 *
 * ZAKLÁDÁ SE SÁM, jakmile nabídka nějaký casting má - aby odkaz na stránce
 * nabídky prostě byl a nemuselo se na něj klikat „vygenerovat". Jednou
 * vzniklý se nemění: odkaz, který už někomu odešel, musí platit dál.
 */
export async function zajistiHlasyToken(offerId: string): Promise<string | null> {
  const offer = await prisma.offer
    .findUnique({ where: { id: offerId }, select: { hlasyToken: true } })
    .catch(() => null);
  if (!offer) return null;
  if (offer.hlasyToken) return offer.hlasyToken;

  const token = randomBytes(24).toString('base64url');
  try {
    await prisma.offer.update({ where: { id: offerId }, data: { hlasyToken: token } });
    return token;
  } catch (err) {
    // Souběh dvou uložení: ten druhý token už tam je, tak ho vrátíme.
    console.error('Token na hlasy se nepodařilo založit:', err);
    const znovu = await prisma.offer
      .findUnique({ where: { id: offerId }, select: { hlasyToken: true } })
      .catch(() => null);
    return znovu?.hlasyToken ?? null;
  }
}

/** Názvy rolí použité dřív - do našeptávače v editoru. */
export async function drivePouziteRole(limit = 40): Promise<string[]> {
  const radky = await prisma.nabidkaRole
    .findMany({ distinct: ['nazev'], orderBy: { createdAt: 'desc' }, take: limit, select: { nazev: true } })
    .catch(() => []);
  const z = new Set<string>(
    (radky as { nazev: string }[]).map((r) => r.nazev.trim()).filter(Boolean),
  );
  // Pár obvyklých napoprvé, ať našeptávač není prázdný u první nabídky.
  for (const vychozi of ['MUŽ 1', 'MUŽ 2', 'ŽENA', 'ŽENA 2', 'Voiceover', 'Vypravěč', 'Dítě']) {
    z.add(vychozi);
  }
  return Array.from(z);
}
