/**
 * NABÍDKOVÁ PREZENTACE PRO KLIENTA (zadání 11. 10. 2026: „potřebuju udělat
 * takový maker cenových nabídek obrandovaných, které pošlu jedním odkazem
 * na klienta. Musí to být něco wow a srozumitelné").
 *
 * Tenhle soubor je ČISTÝ (bez databáze), aby šel použít i v prohlížeči -
 * stejné názvy sekcí a tytéž pomůcky má builder u projektu i veřejná stránka.
 *
 * CO PREZENTACE OBSAHUJE, v tomhle pořadí (zadání):
 *   1. Název projektu a klient
 *   2. Naše reference - ukázky z minulých projektů k poslechu
 *   3. Návrh řešení
 *   4. Nabídka herců - dema v přehrávači, klient si může jedno vybrat
 *   5. Cenová nabídka - položky z dokladu u projektu
 *   6. Podmínky spolupráce - licence, termíny dodání
 */

/**
 * CO SE DO KNIHOVNY PŘIJÍMÁ. Zvuk i video - u reference je často hotový spot
 * s obrazem, u herce stačí MP3. Přípona se dopočítá, když prohlížeč typ
 * nepošle (stává se u .m4a a u souborů z Finderu).
 */
export const TYPY_UKAZEK = [
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'video/mp4',
  'video/quicktime',
  'video/webm',
];

export const PRIJIMANE_PRIPONY_UKAZEK = `${TYPY_UKAZEK.join(',')},.mp3,.m4a,.aac,.wav,.mp4,.mov,.webm`;

/**
 * Strop velikosti. Ukázka je výřez, ne celý film - kdo sem chce nahrát
 * stominutové video, má v knihovně něco jiného, než co klient vydrží poslouchat.
 */
export const MAX_UKAZKA_BYTES = 60 * 1024 * 1024;

export function typUkazky(soubor: { type?: string; name: string }): string | null {
  if (soubor.type && TYPY_UKAZEK.includes(soubor.type)) return soubor.type;
  const pripona = soubor.name.toLowerCase().split('.').pop() ?? '';
  const podle: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
  };
  return podle[pripona] ?? null;
}

/**
 * JMÉNO HERCE Z NÁZVU UKÁZKY (5. 12. 2026: „vyberu jednoho herce a automaticky
 * to dá všechny ukázky … je to pojmenované").
 *
 * Dema se v knihovně jmenují „DALIBOR BUŠ_1", „DALIBOR BUŠ_2" … - pořadové
 * číslo za podtržítkem. Tahle jedna funkce je celé to třídění: uřízne číslo
 * a zbyde jméno, podle kterého se ukázky seskupí.
 *
 * Záměrně se nekouká na vazbu `herecId` v databázi: ta je u většiny nahraných
 * dem prázdná, kdežto název je vyplněný vždycky. Kde číslo chybí, je skupinou
 * celý název - jedno demo pod svým jménem.
 */
export function jmenoZNazvuUkazky(nazev: string): string {
  /*
   * Oddělovačem je podtržítko, pomlčka NEBO mezera: v knihovně se vyskytují
   * obě konvence („DANA ČERNÁ_4" i „ADAM JOURA 3"), a kdyby se mezera
   * neuznávala, rozpadl by se takový herec na tři jednotlivá dema.
   *
   * Cenou je, že jméno, které na číslo opravdu končí, by se seskupilo
   * s ostatními. V knihovně žádné takové není - všech osmdesát dem má na
   * konci pořadové číslo - a kdyby přibylo, pozná se to hned v nabídce
   * herců, protože by tam seděla jména dvě pod jedním.
   */
  /*
   * NORMALIZACE NA NFC. Názvy dem vznikají z názvů souborů z Macu, kde je
   * diakritika rozložená (NFD: „A" + čárka zvlášť). Dvě nahrávky téhož
   * herce, jedna z Macu a jedna odjinud, by se jinak rozpadly do dvou
   * položek v nabídce, které vypadají úplně stejně a nikdo by nepochopil
   * proč.
   */
  const cisty = nazev.normalize('NFC').replace(/[_\s-]+\d+\s*$/, '').trim();
  return cisty || nazev.normalize('NFC').trim();
}

/**
 * Klíč, pod kterým se ukázky slučují: bez diakritiky a bez velikosti písmen.
 *
 * PROČ TAK HRUBĚ (5. 12. 2026): v knihovně leží „ALES PROCHAZKA_1" i
 * „ALEŠ PROCHÁZKA_1" - tentýž člověk, jen jednou nahraný z názvu souboru bez
 * diakritiky. V nabídce herců z toho byly dvě položky a tři ukázky se
 * rozdělily na dvě a jednu.
 */
function klicHerce(nazev: string): string {
  return jmenoZNazvuUkazky(nazev)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('cs')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Kolik písmen jména nese diakritiku - podle toho se vybere lepší zápis. */
function hacku(text: string): number {
  return text.normalize('NFD').replace(/[^\u0300-\u036f]/g, '').length;
}

/**
 * Jméno, jak se ukáže v nabídce a jak se propíše do obsazení.
 *
 * Dema jsou pojmenovaná verzálkami („ADAM JOURA_1"), jenže jméno z nabídky
 * se propisuje klientovi na nabídku a do PDF, a tam by „ADAM JOURA" křičel.
 * Z více zápisů téhož jména vyhrává ten s diakritikou.
 */
function hezkeJmeno(nazvy: string[]): string {
  const nejlepsi = nazvy
    .map(jmenoZNazvuUkazky)
    .reduce((a, b) => (hacku(b) > hacku(a) ? b : a));
  return nejlepsi
    .split(' ')
    .filter(Boolean)
    .map((slovo) =>
      slovo
        .split('-')
        .map((cast) =>
          cast.length <= 1
            ? cast.toLocaleUpperCase('cs')
            : cast.charAt(0).toLocaleUpperCase('cs') + cast.slice(1).toLocaleLowerCase('cs'),
        )
        .join('-'),
    )
    .join(' ');
}

/** Ukázky poskládané po hercích, abecedně; uvnitř skupiny podle názvu. */
export function ukazkyPoHercich<T extends { nazev: string }>(ukazky: T[]): { jmeno: string; ukazky: T[] }[] {
  const mapa = new Map<string, T[]>();
  for (const u of ukazky) {
    const klic = klicHerce(u.nazev);
    const sem = mapa.get(klic);
    if (sem) sem.push(u);
    else mapa.set(klic, [u]);
  }
  return Array.from(mapa.values())
    .map((seznam) => ({
      jmeno: hezkeJmeno(seznam.map((u) => u.nazev)),
      ukazky: [...seznam].sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs', { numeric: true })),
    }))
    .sort((a, b) => a.jmeno.localeCompare(b.jmeno, 'cs'));
}

/** Dvě sekce ukázek. Tatáž nahrávka může sloužit v obou. */
export const SEKCE = { reference: 'REFERENCE', herec: 'HEREC' } as const;
export type Sekce = (typeof SEKCE)[keyof typeof SEKCE];

export type UkazkaData = {
  id: string;
  druh: Sekce;
  nazev: string;
  popis: string | null;
  typSouboru: string;
  delka: number;
  stitky: string;
  /**
   * SPOČÍTANÁ ZVUKOVÁ KŘIVKA (8. 12. 2026). Když je po ruce, přehrávač ji
   * nakreslí rovnou a nahrávku stáhne, až když ji někdo pustí. Prázdno
   * znamená „ještě ji nikdo nespočítal" - spočítá ji první prohlížeč, který
   * ukázku otevře, a pošle ji zpátky.
   */
  peaks?: number[] | null;
};

/** Je to video? Pak se nevykresluje přehrávač se zvukovou křivkou, ale obraz. */
export function jeVideo(typSouboru: string): boolean {
  return typSouboru.startsWith('video/');
}

/** „2:45" - délka ukázky k názvu, ať klient ví, do čeho jde. */
export function delkaSlovy(sekundy: number): string {
  if (!Number.isFinite(sekundy) || sekundy <= 0) return '';
  const m = Math.floor(sekundy / 60);
  const s = Math.round(sekundy % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Adresa souboru ukázky. Veřejná - prezentaci otevírá klient bez účtu. */
export function odkazNaUkazku(id: string): string {
  return `/api/ukazky/${encodeURIComponent(id)}/soubor`;
}

/**
 * Štítky z jednoho políčka. Píšou se po čárce, protože vymýšlet správu
 * číselníku kvůli slovu „žena" by bylo víc práce než užitku.
 */
export function rozdelStitky(stitky: string): string[] {
  return stitky
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Hledání v knihovně - bez diakritiky a bez ohledu na velikost písmen. */
export function srovnej(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export function hledaniSedi(ukazka: UkazkaData, dotaz: string): boolean {
  const hledane = srovnej(dotaz);
  if (!hledane) return true;
  return srovnej(`${ukazka.nazev} ${ukazka.popis ?? ''} ${ukazka.stitky}`).includes(hledane);
}
