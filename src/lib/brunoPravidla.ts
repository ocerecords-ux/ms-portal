import { prisma } from '@/lib/db';

/**
 * PRAVIDLA, KTERÁ BRUNA NĚKDO NAUČIL (zadání 29. 11. 2026: „potřebovali
 * bychom z Bruna udělat takového asistenta, který by hlídal spoustu věcí
 * a učil se. Normální člen týmu. Když mu třeba Peter něco napíše, ať si to
 * zafixuje a dělá to tak").
 *
 * TŘI VRSTVY ZNALOSTI, KAŽDÁ JINAK VZNIKLÁ:
 *   - příručka  (lib/brunoPrirucka.ts) - souvislý text, píšou ho lidé v administraci
 *   - pravidla  (tenhle soubor)        - krátké věty z chatu, s podpisem
 *   - paměť     (BrunoPamet)           - co si Bruno odnesl z rozhodování o stranách
 *
 * UČIT HO SMÍ JEN NĚKDO. Příznak `uciBruna` na kartě účtu. Bez toho by stačilo,
 * aby si někdo v chatu udělal legraci, a Bruno by se podle toho choval do konce
 * světa. Kdo příznak nemá, dostane odpověď, že tohle musí přes někoho z nich.
 */

/** Kolik pravidel se Brunovi vkládá do zadání. Víc už jen rozmělňuje. */
const STROP = 40;

export type Pravidlo = {
  id: string;
  text: string;
  caflouProjectId: string | null;
  kdoJmeno: string | null;
  zdroj: string;
  platne: boolean;
  kdy: string;
};

/** Smí ten člověk Bruna učit? */
export async function smiUcitBruna(userId: string): Promise<boolean> {
  try {
    const ucet = (await prisma.user.findUnique({
      where: { id: userId },
      select: { uciBruna: true, superadmin: true },
    })) as { uciBruna: boolean | null; superadmin: boolean | null } | null;
    return Boolean(ucet?.uciBruna || ucet?.superadmin);
  } catch (err) {
    console.error('Bruno: práva k učení se nepodařilo načíst:', err);
    return false;
  }
}

/**
 * Pravidla do zadání modelu. Obecná platí všude, projektová jen u svého
 * projektu - jinak by se Bruno u reklamy řídil pravidlem k audioknize.
 */
export async function pravidlaProZadani(caflouProjectId?: string | null): Promise<string> {
  try {
    const radky = (await prisma.brunoPravidlo.findMany({
      where: {
        platne: true,
        OR: [{ caflouProjectId: null }, ...(caflouProjectId ? [{ caflouProjectId }] : [])],
      },
      orderBy: [{ createdAt: 'desc' }],
      take: STROP,
      select: { text: true, kdoJmeno: true, caflouProjectId: true },
    })) as { text: string; kdoJmeno: string | null; caflouProjectId: string | null }[];

    if (radky.length === 0) return '';

    const seznam = radky
      .slice()
      .reverse()
      .map((r) => {
        const kdo = r.kdoJmeno ? ` (${r.kdoJmeno})` : '';
        const kde = r.caflouProjectId ? ' [jen u tohohle projektu]' : '';
        return `- ${r.text}${kde}${kdo}`;
      })
      .join('\n');

    return `CO TĚ TÝM NAUČIL. Tohle ti lidi řekli a ty se podle toho chováš. Platí to nad
obecnými zvyklostmi: když se pravidlo a tvůj odhad rozcházejí, platí pravidlo.
${seznam}`;
  } catch (err) {
    console.error('Bruno: pravidla se nepodařilo načíst:', err);
    return '';
  }
}

/** Zapíše pravidlo. Vrací text potvrzení pro model, nebo důvod odmítnutí. */
export async function zapamatujPravidlo(vstup: {
  text: string;
  caflouProjectId?: string | null;
  kdoId: string;
  kdoJmeno: string | null;
  zdroj: 'PRIMO' | 'ODVOZENE';
}): Promise<{ ok: boolean; hlaska: string }> {
  const text = vstup.text.trim().slice(0, 600);
  if (!text) return { ok: false, hlaska: 'Prázdné pravidlo si zapsat neumím.' };

  if (!(await smiUcitBruna(vstup.kdoId))) {
    return {
      ok: false,
      hlaska:
        'Tenhle člověk tě učit nesmí - pravidlo jsi nezapsal. Řekni mu, ať to probere s někým, kdo na to právo má, a dál se chovej podle toho, co už umíš.',
    };
  }

  try {
    // Totéž pravidlo dvakrát nemá cenu - jen se obnoví datum.
    const stejne = (await prisma.brunoPravidlo.findFirst({
      where: { text, caflouProjectId: vstup.caflouProjectId ?? null },
      select: { id: true },
    })) as { id: string } | null;

    if (stejne) {
      await prisma.brunoPravidlo.update({
        where: { id: stejne.id },
        data: { platne: true, kdoId: vstup.kdoId, kdoJmeno: vstup.kdoJmeno },
      });
      return { ok: true, hlaska: 'Tohle už jsem si pamatoval, jen jsem si to potvrdil.' };
    }

    await prisma.brunoPravidlo.create({
      data: {
        text,
        caflouProjectId: vstup.caflouProjectId ?? null,
        kdoId: vstup.kdoId,
        kdoJmeno: vstup.kdoJmeno,
        zdroj: vstup.zdroj,
      },
    });
    return { ok: true, hlaska: 'Zapsáno, od teď se tím řídím.' };
  } catch (err) {
    console.error('Bruno: pravidlo se nepodařilo uložit:', err);
    return { ok: false, hlaska: 'Zápis se nepovedl, portál neodpověděl.' };
  }
}

/** Pravidla do administrace - i ta vypnutá. */
export async function pravidlaProSpravu(): Promise<Pravidlo[]> {
  try {
    const radky = (await prisma.brunoPravidlo.findMany({
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
      select: {
        id: true,
        text: true,
        caflouProjectId: true,
        kdoJmeno: true,
        zdroj: true,
        platne: true,
        createdAt: true,
      },
    })) as {
      id: string;
      text: string;
      caflouProjectId: string | null;
      kdoJmeno: string | null;
      zdroj: string;
      platne: boolean;
      createdAt: Date;
    }[];
    return radky.map((r) => ({
      id: r.id,
      text: r.text,
      caflouProjectId: r.caflouProjectId,
      kdoJmeno: r.kdoJmeno,
      zdroj: r.zdroj,
      platne: r.platne,
      kdy: r.createdAt.toISOString(),
    }));
  } catch (err) {
    console.error('Bruno: pravidla pro správu se nepodařilo načíst:', err);
    return [];
  }
}
