'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { SEKCE, ukazkyPoHercich, type UkazkaData } from '@/lib/prezentaceNabidky';
import { VyberPole } from '@/components/VyberPole';

/**
 * OBSAZENÍ A VÝBĚR HLASŮ U NABÍDKY (zadání 5. 12. 2026: „potřebuju
 * v některých případech poslat s nabídkou na klienta i výběr hlasů. Dáváme
 * na výběr třeba někdy i tři hlasy a někdy je to i více herců. Někdy je
 * třeba v rádiovém spotu i rozepsat obsazení. Třeba MUŽ 1 - Petr Štěpán,
 * MUŽ 2 - Ondřej Novák, ŽENA - Katarína Tlapák, Voiceover - Luboš Ondráček").
 *
 * JEDEN TVAR NA OBOJÍ: role a pod ní hlasy. Jeden hlas = rozpis obsazení,
 * víc hlasů = klient si vybere. Nikdo se tedy nemusí rozhodovat, který
 * z „režimů" zrovna vyplňuje, a v jednom spotu jdou obě věci naráz.
 *
 * UKÁZKA JE NEPOVINNÁ - obsazení se posílá i bez poslechu, pak je to jen
 * jméno u role.
 *
 * UKLÁDÁ SE SAMO a vlastní adresou. Vlastní adresou proto, že nabídka jde
 * jedním velkým PATCHem s položkami a obsazení je vnořený seznam - kdyby
 * jelo s ním, shodila by ho každá chyba v cenách. Samo proto, že druhé
 * tlačítko Uložit na jedné obrazovce nikdo nehledá (oprava 5. 12. 2026:
 * „dal jsem více herců a není to tam") - ukládá se vteřinu po poslední
 * změně a stav je vidět nahoře.
 */

type Hlas = {
  id?: string | null;
  jmeno: string;
  herecId?: string | null;
  ukazkaIds: string[];
  poznamka?: string | null;
  vybrano?: boolean;
  /** Naše hvězdička - viz tlačítko u jména. */
  doporuceny?: boolean;
};

type Role = {
  id?: string | null;
  nazev: string;
  vybranoAt?: string | null;
  hlasy: Hlas[];
};

type NactenaRole = {
  id: string;
  nazev: string;
  naVyber: boolean;
  vybranoAt: string | null;
  hlasy: {
    id: string;
    jmeno: string;
    poznamka: string | null;
    vybrano: boolean;
    doporuceny: boolean;
    herecId: string | null;
    ukazky: UkazkaData[];
  }[];
};

const pole =
  'rounded-lg border border-line bg-field px-3 py-2 text-ink font-body text-sm outline-none focus:border-brand-purple disabled:opacity-70';

/**
 * Ze kterého herce jsou ukázky toho hlasu. Nedrží se zvlášť - pozná se to
 * z první ukázky, takže se nemůže rozejít s tím, co je opravdu vybrané.
 */
/**
 * JEDNA HVĚZDIČKA NA SKUPINU, NE NA ŘÁDEK (6. 12. 2026).
 *
 * Tři hlasy na výběr se obvykle zapíšou jako tři řádky BEZ role - každý
 * takový řádek je v datech vlastní „role" s jedním hlasem. Kdyby se
 * doporučení počítalo po rolích, dala by se hvězdička zapnout u všech tří
 * a nic by to neznamenalo. Role bez názvu proto patří do jedné skupiny;
 * pojmenované role (MUŽ 1, ŽENA) mají každá svoji.
 */
function klicSkupiny(nazevRole: string): string {
  return nazevRole.trim().toLocaleLowerCase('cs');
}

function jmenoHlasu(h: Hlas, skupiny: { jmeno: string; ukazky: UkazkaData[] }[]): string {
  const prvni = h.ukazkaIds[0];
  if (!prvni) return '';
  return skupiny.find((x) => x.ukazky.some((u) => u.id === prvni))?.jmeno ?? '';
}

export function ObsazeniEditor({
  offerId,
  locked,
  herci,
  vsichniHerci = [],
}: {
  offerId: string;
  /** Schválená nabídka se nemění. */
  locked: boolean;
  /** Jména herců vedených u projektu - do nabídky jmen. */
  herci: string[];
  /**
   * Všichni herci portálu (15. 12. 2026) - do výběru u hlasu. `herci` jsou
   * jen ti vedení u téhle zakázky, jenže do nabídky se obsazuje i někdo, kdo
   * u ní zapsaný ještě není.
   */
  vsichniHerci?: string[];
}) {
  const jazyk = useJazyk();
  const en = jazyk === 'en';
  /** Hláška z routy chodí od dávky 7au s klíčem - `hlaskaChyby` ji přeloží. */
  const t = usePreklad();

  const [role, setRole] = useState<Role[]>([]);
  const [nazvyRoli, setNazvyRoli] = useState<string[]>([]);
  const [knihovna, setKnihovna] = useState<UkazkaData[]>([]);
  const [nacteno, setNacteno] = useState(false);
  /** Co klient odklepl u castingu (5. 12. 2026) - chodí s obsazením. */
  const [rozhodnuti, setRozhodnuti] = useState<{
    at: string | null;
    bezVyberu: boolean;
    kdo: string | null;
  } | null>(null);
  const [uklada, setUklada] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);
  /**
   * Je co ukládat? Obsazení se ukládá vlastním tlačítkem, takže se dá
   * odejít s rozdělanou rolí a nevšimnout si toho - tohle to řekne nahlas.
   */
  const [zmeneno, setZmeneno] = useState(false);

  const nova = offerId === 'nova';

  /** Kolik hlasů je ve skupině té role - viz klicSkupiny. */
  function pocetVeSkupine(nazevRole: string): number {
    const klic = klicSkupiny(nazevRole);
    return role.reduce((p, x) => (klicSkupiny(x.nazev) === klic ? p + x.hlasy.length : p), 0);
  }

  /**
   * Knihovna poskládaná po hercích podle názvů dem (JMÉNO_1, JMÉNO_2 …) -
   * viz ukazkyPoHercich. Vazba `herecId` na účet je u většiny nahraných dem
   * prázdná, kdežto název je vyplněný vždycky, takže třídí název.
   */
  const podleHercu = useMemo(() => ukazkyPoHercich(knihovna), [knihovna]);

  /**
   * CO SE NABÍZÍ U HLASU (15. 12. 2026: „nenajde mi to všechny herce, když
   * hledám v castingu" + „chci mít i možnost hledat").
   *
   * Do teď tu byli jen herci, kteří mají v knihovně nahrané demo - a protože
   * se řadí podle křestního jména, vypadal seznam jako useknutý: po Daně
   * Černé rovnou Martin Sláma. Kdo demo nemá, v nabídce nebyl vůbec a musel
   * se vypsat rukou.
   *
   * Teď jsou tu všichni a je vidět, u koho ukázky jsou. Herci u knihovny
   * stojí napřed - ty se vybírají nejčastěji a jde s nimi celé demo.
   */
  const hereckeVolby = useMemo(() => {
    const sUkazkami = podleHercu.map((x) => ({ jmeno: x.jmeno, maUkazky: true }));
    const znami = new Set(sUkazkami.map((x) => x.jmeno.toLocaleLowerCase('cs')));
    const bezUkazek = Array.from(new Set([...vsichniHerci, ...herci]))
      .map((j) => j.trim())
      .filter((j) => j && !znami.has(j.toLocaleLowerCase('cs')))
      .sort((a, b) => a.localeCompare(b, 'cs'))
      .map((jmeno) => ({ jmeno, maUkazky: false }));
    return { sUkazkami, bezUkazek };
  }, [podleHercu, vsichniHerci, herci]);

  /**
   * Co je v poli vybrané: herec z knihovny podle připnutých ukázek, a když
   * ukázky nejsou, jméno samo - pokud je to někdo ze seznamu.
   */
  function vybranyHerec(h: Hlas): string {
    const zKnihovny = jmenoHlasu(h, podleHercu);
    if (zKnihovny) return zKnihovny;
    const jmeno = h.jmeno.trim();
    return hereckeVolby.bezUkazek.some((x) => x.jmeno === jmeno) ? jmeno : '';
  }

  useEffect(() => {
    if (nova) {
      setNacteno(true);
      return;
    }
    let zivy = true;
    void Promise.all([
      fetch(`/api/admin/offers/${offerId}/obsazeni`).then((r) => (r.ok ? r.json() : null)),
      // Knihovna ukázek je společná s nabídkovou prezentací - dema herců se
      // nahrávají jednou a tady se jen vybírají.
      fetch('/api/admin/ukazky').then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([o, u]) => {
        if (!zivy) return;
        if (o) {
          setRole(
            (o.obsazeni as NactenaRole[]).map((r) => ({
              id: r.id,
              nazev: r.nazev,
              vybranoAt: r.vybranoAt,
              hlasy: r.hlasy.map((h) => ({
                id: h.id,
                jmeno: h.jmeno,
                poznamka: h.poznamka,
                ukazkaIds: h.ukazky.map((u) => u.id),
                vybrano: h.vybrano,
                doporuceny: h.doporuceny,
                herecId: h.herecId,
              })),
            })),
          );
          setNazvyRoli((o.nazvyRoli as string[]) ?? []);
          setRozhodnuti(o.rozhodnuti ?? null);
        }
        if (u) setKnihovna(((u.ukazky as UkazkaData[]) ?? []).filter((x) => x.druh === SEKCE.herec));
        setNacteno(true);
      })
      .catch(() => setNacteno(true));
    return () => {
      zivy = false;
    };
  }, [offerId, nova]);

  const zmena = useCallback((stav?: Role[]) => {
    setChyba(null);
    setZmeneno(true);
    if (casovac.current) window.clearTimeout(casovac.current);
    // Vteřina po poslední změně - psaní jména se tím nerozseká na deset
    // ukládání za sebou.
    casovac.current = window.setTimeout(() => ulozRef.current(stav ?? []), 1000);
  }, []);

  /**
   * PŘIDÁNÍ PRÁZDNÉHO ŘÁDKU NEZAHAJUJE UKLÁDÁNÍ (oprava 8. 12. 2026: „nemůžu
   * přidat další hlas, hned mi to zmizí, když zmáčknu tlačítko").
   *
   * Tlačítko přidalo řádek a rovnou rozjelo ukládání. Jenže hlas bez jména se
   * schválně neukládá - na nabídce by z něj byl prázdný řádek -, takže se
   * vteřinu po kliknutí vrátil ze serveru seznam bez něj a nový řádek zmizel
   * dřív, než se do něj stihlo psát.
   *
   * Prázdný řádek tedy jen přibude na obrazovku. Ukládat se začne, až do něj
   * někdo něco napíše - a od té chvíle je co ukládat.
   */
  function pridejRadek(novy: Role[]) {
    setRole(novy);
    setChyba(null);
  }

  function upravRoli(i: number, patch: Partial<Role>) {
    const novy = role.map((x, j) => (i === j ? { ...x, ...patch } : x));
    setRole(novy);
    zmena(novy);
  }

  function upravHlas(i: number, j: number, patch: Partial<Hlas>) {
    const novy = role.map((x, ri) =>
      ri === i ? { ...x, hlasy: x.hlasy.map((h, hi) => (hi === j ? { ...h, ...patch } : h)) } : x,
    );
    setRole(novy);
    zmena(novy);
  }

  /**
   * UKLÁDÁ SE SAMO (oprava 5. 12. 2026: „dal jsem více herců a není to tam").
   *
   * Obsazení mělo vlastní tlačítko Uložit, protože nejede se zbytkem
   * nabídky. Jenže tím vzniklo druhé tlačítko na jedné obrazovce a kdo
   * přidal hlas a odešel, přišel o něj - a nic mu to neřeklo. Teď se vteřinu
   * po poslední změně uloží samo; stav je vidět nad sekcí.
   *
   * Ref proto, že časovač volá tu verzi funkce, která zná současná data.
   */
  const ulozRef = useRef<(r: Role[]) => void>(() => undefined);
  const casovac = useRef<number | null>(null);

  // Časovač musí volat tu verzi, co vidí aktuální data a stav načtení.
  ulozRef.current = (stav: Role[]) => {
    if (nova || locked || !nacteno) return;
    void uloz(stav);
  };

  useEffect(() => () => {
    if (casovac.current) window.clearTimeout(casovac.current);
  }, []);

  async function uloz(stav: Role[] = role) {
    /*
     * NEDODĚLANÝ ŘÁDEK SE NESMÍ ZTRATIT POTICHU (oprava 5. 12. 2026: „dal
     * jsem tam ukázku a není tam").
     *
     * Hlas bez jména se neuloží - na nabídce by z něj byl prázdný řádek.
     * Do teď se takový řádek tiše zahodil a na nabídce pak nebylo nic.
     * Teď se řekne, co chybí.
     *
     * NÁZEV ROLE SE NEVYŽADUJE (5. 12. 2026: „někdy je to jen jeden hlas,
     * v 90 % případů"). Role se vyplní, teprve když se rozepisuje obsazení
     * spotu; u jednoho hlasu by to byla otravná povinnost navíc.
     */
    const bezJmena = stav.filter((r) => r.nazev.trim() && !r.hlasy.some((h) => h.jmeno.trim()));
    if (bezJmena.length > 0) {
      setChyba(
        en
          ? `The role “${bezJmena[0].nazev.trim()}” has no voice with a name.`
          : `Role „${bezJmena[0].nazev.trim()}" nemá žádný hlas se jménem.`,
      );
      return;
    }

    setUklada(true);
    setChyba(null);
    try {
      /*
       * CO SE POSÍLÁ A CO JEN ČEKÁ (oprava 8. 12. 2026). Prázdné řádky se
       * neukládají - člověk přidá hlas, rozmyslí si to a nechá ho viset.
       * Zároveň se ale musí vědět, KTERÉ řádky se neposlaly, aby je odpověď
       * ze serveru nesmazala z obrazovky; proto se vedle těla skládá i soupis
       * poslaných pozic.
       */
      const poslane: { role: number; hlasy: number[] }[] = [];
      const radky: {
        id: string | null;
        nazev: string;
        hlasy: {
          id: string | null;
          jmeno: string;
          herecId: string | null;
          ukazkaIds: string[];
          poznamka: string | null;
          doporuceny: boolean;
        }[];
      }[] = [];

      stav.forEach((r, ri) => {
        const indexyHlasu: number[] = [];
        const hlasy = r.hlasy
          .map((h, hi) => ({ h, hi }))
          .filter(({ h }) => Boolean(h.jmeno.trim()))
          .map(({ h, hi }) => {
            indexyHlasu.push(hi);
            return {
              id: h.id ?? null,
              jmeno: h.jmeno.trim(),
              herecId: h.herecId ?? null,
              ukazkaIds: h.ukazkaIds ?? [],
              poznamka: h.poznamka?.trim() || null,
              doporuceny: Boolean(h.doporuceny),
            };
          });
        // Role bez názvu projde - jen hlas bez jména nemá co ukládat.
        if (hlasy.length === 0) return;
        poslane.push({ role: ri, hlasy: indexyHlasu });
        radky.push({ id: r.id ?? null, nazev: r.nazev.trim(), hlasy });
      });

      const telo = { role: radky };
      const res = await fetch(`/api/admin/offers/${offerId}/obsazeni`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(telo),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(
          hlaskaChyby(data, t, en ? 'The cast could not be saved.' : 'Obsazení se nepodařilo uložit.'),
        );
        return;
      }
      /*
       * ODPOVĚĎ SE SPOJÍ S TÍM, CO SE NEPOSLALO (oprava 8. 12. 2026: „nemůžu
       * přidat další hlas, hned mi to zmizí").
       *
       * Do teď odpověď nahradila celý seznam. Protože se ale prázdné řádky
       * neposílají, vrátil se seznam bez nich a rozdělaný řádek z obrazovky
       * zmizel - stejně tak hlas, do kterého se zrovna psalo jméno, když
       * doběhlo ukládání vyvolané něčím jiným.
       *
       * Teď se jde po původním seznamu: co se poslalo, přebere čerstvá data
       * ze serveru (ID, vybráno, doporučeno), co se neposlalo, zůstane tak,
       * jak to člověk má před sebou.
       */
      const zeServeru = (data.obsazeni as NactenaRole[]) ?? [];
      const naRoli = (r: NactenaRole): Role => ({
        id: r.id,
        nazev: r.nazev,
        vybranoAt: r.vybranoAt,
        hlasy: r.hlasy.map((h) => ({
          id: h.id,
          jmeno: h.jmeno,
          poznamka: h.poznamka,
          ukazkaIds: h.ukazky.map((u) => u.id),
          vybrano: h.vybrano,
          doporuceny: h.doporuceny,
          herecId: h.herecId,
        })),
      });

      const spojene: Role[] = stav.map((puvodni, ri) => {
        const poradi = poslane.findIndex((p) => p.role === ri);
        const serverova = poradi >= 0 ? zeServeru[poradi] : undefined;
        if (!serverova) return puvodni;

        const srovnana = naRoli(serverova);
        // Hlasy po jednom: poslaný si vezme svou odpověď, neposlaný zůstane.
        const mapaHlasu = poslane[poradi].hlasy;
        const hlasy = puvodni.hlasy.map((h, hi) => {
          const kde = mapaHlasu.indexOf(hi);
          return kde >= 0 && srovnana.hlasy[kde] ? srovnana.hlasy[kde] : h;
        });
        return { ...srovnana, hlasy };
      });

      setRole(spojene);
      // Rozdělaný prázdný řádek není neuložená změna - uložené je všechno,
      // co uložit šlo.
      setZmeneno(false);
    } catch {
      setChyba(en ? 'The cast could not be saved.' : 'Obsazení se nepodařilo uložit.');
    } finally {
      setUklada(false);
    }
  }

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <span className="text-xs font-heading text-muted uppercase tracking-wide">
          {/* Texty jsou tady, ne ve slovníku: lib/jazyk.ts si drží paralelní
              překladová dávka. Až doběhne, přestěhují se. */}
          {/* Jmenuje se to CASTING (zadání 5. 12. 2026) - pod tím jménem
              si to představí produkce i klient. */}
          Casting
        </span>
        {/* Žádné druhé tlačítko Uložit - ukládá se samo, tady je jen stav. */}
        {!nova && (
          <span className="flex items-center gap-2 text-xs font-heading">
            {uklada ? (
              <span className="text-muted">{en ? 'Saving…' : 'Ukládám…'}</span>
            ) : chyba ? (
              <button
                type="button"
                onClick={() => void uloz()}
                className="rounded-lg border border-danger px-3 py-1.5 text-danger hover:bg-dangerTint transition-colors"
              >
                {en ? 'Try saving again' : 'Zkusit uložit znovu'}
              </button>
            ) : zmeneno ? (
              <span className="text-muted">{en ? 'Not saved yet' : 'Neuloženo'}</span>
            ) : (
              nacteno && <span className="text-muted">{en ? 'Saved' : 'Uloženo'}</span>
            )}
          </span>
        )}
      </div>

      <p className="m-0 text-xs font-body text-muted">
        {en
          ? 'Saves itself a second after the last change. Pick a voice and all of that actor’s samples go with it. With two or more voices the client ticks the ones they want on the offer page — and what they tick is added to the project’s actors. The role (MAN 1, WOMAN…) is only needed when you are writing out the cast of a spot.'
          : 'Ukládá se samo vteřinu po poslední změně. Vyber hlas a půjdou s ním všechny ukázky toho herce. Při dvou a víc hlasech si klient na stránce nabídky zaškrtne, které chce — a co zaškrtne, přibude mezi herce projektu. Roli (MUŽ 1, ŽENA…) vyplňuj, jen když rozepisuješ obsazení spotu.'}
      </p>

      {/* ROZHODNUTÍ KLIENTA. „Chci další hlasy" je pokyn připravit další,
          tak ať to není schované mezi řádky (zadání 5. 12. 2026). */}
      {rozhodnuti?.at && (
        <p
          className={`text-sm font-heading m-0 rounded-lg border px-3 py-2 ${
            rozhodnuti.bezVyberu
              ? 'text-danger bg-dangerTint border-line'
              : 'text-ink bg-tint border-line'
          }`}
        >
          {rozhodnuti.bezVyberu
            ? en
              ? 'The client asked for more voices — none of these fitted.'
              : 'Klient chce další hlasy — z nabídnutých si nevybral.'
            : en
              ? 'The client confirmed the casting.'
              : 'Klient casting potvrdil.'}
          {rozhodnuti.kdo ? ` (${rozhodnuti.kdo})` : ''}
        </p>
      )}

      {nova ? (
        <p className="m-0 text-sm font-body text-muted">
          {en ? 'Save the offer first, then the cast can be filled in.' : 'Nejdřív ulož nabídku, pak se dá obsazení vyplnit.'}
        </p>
      ) : !nacteno ? (
        <p className="m-0 text-sm font-body text-muted">{en ? 'Loading…' : 'Načítám…'}</p>
      ) : (
        <>
          {chyba && (
            <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 m-0">
              {chyba}
            </p>
          )}

          {/* Našeptávač názvů rolí - dřív použité plus pár obvyklých.
              Volné pole, ale samo se tím sjednotí. */}
          <datalist id="obsazeni-nazvy-roli">
            {nazvyRoli.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>

          <div className="flex flex-col gap-4">
            {role.map((r, i) => (
              <div key={r.id ?? `nova-${i}`} className="rounded-card border border-line p-4 flex flex-col gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    value={r.nazev}
                    list="obsazeni-nazvy-roli"
                    disabled={locked}
                    onChange={(e) => upravRoli(i, { nazev: e.target.value })}
                    placeholder={
                      en
                        ? 'Role — optional (MAN 1, WOMAN, Voiceover…)'
                        : 'Role — nepovinné (MUŽ 1, ŽENA, Voiceover…)'
                    }
                    className={`${pole} flex-1 min-w-[180px] font-heading`}
                  />
                  {r.vybranoAt && (
                    <span className="text-xs font-heading text-brand-green">
                      {en ? 'Client has chosen' : 'Klient vybral'}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      const novy = role.filter((_, j) => j !== i);
                      setRole(novy);
                      zmena(novy);
                    }}
                    className="text-sm font-heading text-muted hover:text-danger transition-colors disabled:opacity-50"
                  >
                    {en ? 'Remove' : 'Smazat'}
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  {r.hlasy.map((h, j) => (
                    <div key={h.id ?? `h-${j}`} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {/* NAŠE DOPORUČENÍ (6. 12. 2026: „ještě tam potřebuju
                            dát nějakou hvězdičku jako moje doporučení, tak jak
                            to mám u schvalování castingu u audioknih").

                            Tatáž hvězdička jako u návrhů herců na projektu:
                            zelená, jedna ve skupině (viz klicSkupiny), a
                            klient ji na nabídce vidí jako náš tip. Ukazuje
                            se, až když je z čeho vybírat - u jediného hlasu
                            není co doporučovat. */}
                        {pocetVeSkupine(r.nazev) > 1 && (
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => {
                              /* Zhasne se celá skupina, ne jen tahle role -
                                 hlasy na výběr bývají každý ve vlastní
                                 bezejmenné roli. */
                              const novy = role.map((x, ri) =>
                                klicSkupiny(x.nazev) === klicSkupiny(r.nazev)
                                  ? {
                                      ...x,
                                      hlasy: x.hlasy.map((y, k) => ({
                                        ...y,
                                        doporuceny: ri === i && k === j ? !h.doporuceny : false,
                                      })),
                                    }
                                  : x,
                              );
                              setRole(novy);
                              zmena(novy);
                            }}
                            title={
                              h.doporuceny
                                ? en
                                  ? 'Remove the recommendation'
                                  : 'Zrušit doporučení'
                                : en
                                  ? 'Recommend to the client'
                                  : 'Doporučit klientovi'
                            }
                            aria-label={
                              h.doporuceny
                                ? en
                                  ? 'Remove the recommendation'
                                  : 'Zrušit doporučení'
                                : en
                                  ? 'Recommend to the client'
                                  : 'Doporučit klientovi'
                            }
                            aria-pressed={Boolean(h.doporuceny)}
                            className={`shrink-0 text-base leading-none transition-colors disabled:opacity-50 ${
                              h.doporuceny ? 'text-brand-green' : 'text-muted/50 hover:text-muted'
                            }`}
                          >
                            ★
                          </button>
                        )}
                        <input
                          value={h.jmeno}
                          list="obsazeni-herci"
                          disabled={locked}
                          onChange={(e) => upravHlas(i, j, { jmeno: e.target.value })}
                          placeholder={en ? 'Name' : 'Jméno'}
                          className={`${pole} flex-1 min-w-0`}
                        />
                      </div>
                      {/* HEREC Z KNIHOVNY, NE JEDNOTLIVÉ UKÁZKY (5. 12. 2026:
                          „vyberu jednoho herce a automaticky to dá všechny
                          ukázky", zjednodušeno týž den: „nepotřebuju vidět
                          a vybírat, kolik je tam ukázek a kterou poslat -
                          tohle bych pevně nastavil na všechny toho daného
                          hlasu").
                          
                          Dema se jmenují JMÉNO_1, JMÉNO_2 … a podle toho se
                          tu seskupují. Vybráním herce se k hlasu přidají
                          VŠECHNY jeho ukázky a jméno se vyplní taky; počet
                          ani seznam se neukazuje, protože se s tím stejně nic
                          nedělá. */}
                      {/* VYHLEDÁVACÍ POLE, NE ROLOVACÍ SEZNAM (15. 12. 2026:
                          „chci mít i možnost hledat"). VyberPole se používá
                          stejně jako <select>, jen si od šesti položek samo
                          nasadí lupu - tak to má portál všude jinde. */}
                      <VyberPole
                        value={vybranyHerec(h)}
                        disabled={locked}
                        placeholder={en ? 'Find an actor…' : 'Najdi herce…'}
                        aria-label={en ? 'Actor' : 'Herec'}
                        onChange={(e) => {
                          const skupina = podleHercu.find((x) => x.jmeno === e.target.value);
                          // Herec bez dema: ukázky žádné, ale jméno se vyplní
                          // stejně jako u herce z knihovny.
                          const jmeno = skupina ? skupina.jmeno : e.target.value;
                          upravHlas(i, j, {
                            ukazkaIds: skupina ? skupina.ukazky.map((u) => u.id) : [],
                            jmeno: jmeno || h.jmeno,
                          });
                        }}
                        className={pole}
                      >
                        <option value="">{en ? 'No samples' : 'Bez ukázek'}</option>
                        {hereckeVolby.sUkazkami.length > 0 && (
                          <optgroup label={en ? 'With samples' : 'S ukázkami'}>
                            {hereckeVolby.sUkazkami.map((x) => (
                              <option key={x.jmeno} value={x.jmeno}>
                                {x.jmeno}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {hereckeVolby.bezUkazek.length > 0 && (
                          <optgroup label={en ? 'Without samples' : 'Bez ukázek'}>
                            {hereckeVolby.bezUkazek.map((x) => (
                              <option key={x.jmeno} value={x.jmeno}>
                                {x.jmeno}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </VyberPole>
                      <div className="flex items-center gap-2">
                        {/* Bez účtu herce se vybraný hlas nepropíše mezi herce
                            projektu - párujeme podle jména, tak ať je vidět,
                            když se nenašel (zadání 5. 12. 2026). */}
                        {h.jmeno.trim() && !h.herecId && (
                          <span
                            title={
                              en
                                ? 'No actor account matches this name — the voice will not be added to the project.'
                                : 'K tomuhle jménu se nenašel účet herce — do projektu se nepropíše.'
                            }
                            className="text-xs font-heading text-muted whitespace-nowrap"
                          >
                            {en ? 'no account' : 'bez účtu'}
                          </span>
                        )}
                        {h.vybrano && (
                          <span className="text-xs font-heading text-brand-green whitespace-nowrap">
                            {en ? 'Chosen' : 'Vybráno'}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => {
                            upravRoli(i, { hlasy: r.hlasy.filter((_, k) => k !== j) });
                          }}
                          className="text-sm font-heading text-muted hover:text-danger transition-colors disabled:opacity-50"
                        >
                          ✕
                        </button>
                      </div>
                      <input
                        value={h.poznamka ?? ''}
                        disabled={locked}
                        onChange={(e) => upravHlas(i, j, { poznamka: e.target.value })}
                        placeholder={en ? 'Note under the name (optional)' : 'Řádek pod jménem (nepovinné)'}
                        className={`${pole} sm:col-span-3`}
                      />
                    </div>
                  ))}
                  {/* Druhý hlas POD TOUTEŽ ROLI má smysl jen tam, kde role
                      je - jinak se hlasy přidávají tlačítkem dole a každý
                      stojí sám za sebe. Dvě skoro stejná tlačítka vedle sebe
                      by se jen pletla. */}
                  {r.nazev.trim() && (
                    <button
                      type="button"
                      disabled={locked}
                      /* Prázdný řádek se nikam neukládá (nemá co), takže se
                         tu ani nezahajuje ukládání - viz pridejRadek. */
                      onClick={() =>
                        pridejRadek(role.map((x, ri) => (ri === i ? { ...x, hlasy: [...x.hlasy, { jmeno: '', ukazkaIds: [] }] } : x)))
                      }
                      className="self-start text-sm font-heading text-brand-purple hover:underline disabled:opacity-50"
                    >
                      {en ? '+ Another voice for this role' : '+ Další hlas k téhle roli'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Jména herců z projektu - ať se nepřeklepne příjmení. */}
          {/* Našeptávač u pole Jméno. Herci zakázky napřed, za nimi všichni
              ostatní (15. 12. 2026) - do nabídky se obsazuje i někdo, kdo
              u téhle zakázky ještě zapsaný není. */}
          <datalist id="obsazeni-herci">
            {Array.from(new Set([...herci, ...vsichniHerci])).map((h) => (
              <option key={h} value={h} />
            ))}
          </datalist>

          <button
            type="button"
            disabled={locked}
            onClick={() => pridejRadek([...role, { nazev: '', hlasy: [{ jmeno: '', ukazkaIds: [] }] }])}
            className="self-start font-heading font-semibold text-sm rounded-lg border border-line px-4 py-2 text-ink hover:border-brand-purple transition-colors disabled:opacity-60"
          >
            {en ? '+ Add a voice' : '+ Přidat hlas'}
          </button>
        </>
      )}
    </div>
  );
}
