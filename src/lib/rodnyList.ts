/**
 * Rodný list (RL) k reklamnímu spotu - zadání 9. 9. 2026.
 *
 * Tenhle soubor je ZÁMĚRNĚ bez Prismy a bez přístupu do databáze, aby se dal
 * importovat i v prohlížeči (formulář na detailu projektu) - stejné dělení
 * jako u kalendáře (calendar.ts / calendarServer.ts) nebo smluv.
 *
 * Co je RL: jednostránkové PDF „RODNÝ LIST" s údaji o spotu, které se
 * automaticky vyrobí ve chvíli, kdy projekt reklamního klienta přejde
 * v Caflou do stavu „Dokončeno - ke schválení". Vykreslení řeší
 * rodnyListPdf.ts, celý běh (kdy, komu, kam) pak rodnyListServer.ts.
 */

import { prelozit, prelozitS, type Jazyk } from '@/lib/jazyk';

/** Stav v Caflou, který spouští vytvoření RL. */
export const RL_TRIGGER_STATUS = 'Dokončeno - ke schválení';

/** Stav bez diakritiky a interpunkce - ať porovnání přežije překlepy a „#2". */
function normalizeStatus(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/#\s*\d+\s*$/, '')
    .replace(/[^a-z0-9]+/g, '');
}

const TRIGGER_KEY = normalizeStatus(RL_TRIGGER_STATUS);

/** Je tohle ten stav, při přechodu do kterého se má RL vyrobit? */
export function isRodnyListTriggerStatus(statusName: string | null | undefined): boolean {
  if (!statusName) return false;
  return normalizeStatus(statusName) === TRIGGER_KEY;
}

// ---------------------------------------------------------------------------
// Údaje, ze kterých RL vzniká
// ---------------------------------------------------------------------------

/**
 * Hodnoty vedené u projektu (model ProjectMeta). Do PDF se nesmí nic zapsat
 * natvrdo - všechno se bere odsud, respektive z karty firmy.
 */
export type RodnyListFields = {
  /** Název spotu; když je prázdný, použije se název projektu z Caflou. */
  spotName: string;
  /** Délka spotu v sekundách - v dokumentu se zobrazí jako „20s". */
  spotLengthSeconds: number | null;
  /** Kdo spot režíroval. */
  directorName: string;
  /** Sekce „Hudba ve spotu" - jen tahle dvě pole, nic dalšího. */
  musicTitle: string;
  musicAuthor: string;
  /** Spot hudbu nemá - pak se hudební pole nevyžadují a RL nelže. */
  noMusic: boolean;
  /** Datum výroby - jen datum, bez času. */
  productionDate: Date | null;
};

/**
 * Předvyplněná režie (zadání 10. 9. 2026: „pole režie by mělo být
 * předvyplněno jako Ondřej Černý").
 *
 * Spoty režíruje skoro vždycky týž člověk, takže vypisovat to pokaždé znovu
 * je práce navíc. Předvyplní se jen u projektu, který režii ještě nemá -
 * co je u projektu uložené, se nepřepisuje, a přepsat to jde vždycky.
 *
 * Až režíruje někdo jiný natrvalo, mění se tenhle jeden řádek.
 */
export const VYCHOZI_REZIE = 'Ondřej Černý';

/**
 * Předvyplněný název spotu: čistý název projektu (oprava 10. 9. 2026 -
 * „v názvu spotu v tabulce to nemá co dělat, tam musí být čistě název
 * projektu"). Předpona RL_ patří jen do NÁZVU SOUBORU, kde ji přidává
 * rodnyListFileName — dřív se doplňovala i sem, takže soubor vycházel jako
 * RL_RL_neco.pdf a v dokumentu stál název s předponou.
 *
 * Stejně jako u režie: doplní se jen tam, kde nic není, přepsat jde vždycky.
 */
export function vychoziNazevSpotu(nazevProjektu: string): string {
  return nazevProjektu.trim();
}

/**
 * Uklidí staré předvyplnění u projektů, které se stihly uložit s předponou.
 * Sundá ji JEN tehdy, když je uložená hodnota přesně „RL_" + název projektu —
 * tedy když to zjevně není nic, co by někdo napsal ručně.
 */
export function bezStarePredpony(spotName: string, nazevProjektu: string): string {
  const nazev = nazevProjektu.trim();
  return nazev && spotName.trim() === `RL_${nazev}` ? nazev : spotName;
}

/**
 * Dnešní datum ve tvaru YYYY-MM-DD podle českého času.
 *
 * Předvyplní se jako datum výroby - prázdné datum bylo nejčastější důvod,
 * proč Rodný list nešel vyrobit, a přitom se skoro vždycky vyrábí dneska.
 * Zóna se počítá schválně: v noci by UTC ukázalo včerejšek.
 */
export function dnesniDatum(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());
}

/**
 * České názvy polí. Zůstávají tady jako zdroj pravdy pro dokument a pro
 * hlášku, která se ukládá do ProjectMeta.rlError - ta je v databázi, takže
 * česky (pravidlo 4).
 */
export const RODNY_LIST_LABELS = {
  clientName: 'Název klienta',
  spotName: 'Název spotu',
  spotLengthSeconds: 'Délka spotu',
  directorName: 'Režie',
  musicTitle: 'Název skladby',
  musicAuthor: 'Autor hudby',
  productionDate: 'Datum výroby',
} as const;

/** Tytéž popisky ve slovníku - formulář si je bere podle jazyka (dávka 7b). */
const KLICE_POLI = {
  clientName: 'rodnyList.pole.klient',
  spotName: 'rodnyList.pole.nazevSpotu',
  spotLengthSeconds: 'rodnyList.pole.delkaSpotu',
  directorName: 'rodnyList.pole.rezie',
  musicTitle: 'rodnyList.pole.nazevSkladby',
  musicAuthor: 'rodnyList.pole.autorHudby',
  productionDate: 'rodnyList.pole.datumVyroby',
} as const;

/**
 * Co ještě chybí, aby šel RL vyrobit. Vrací rovnou lidské popisky polí, ať se
 * dají vypsat uživateli i vložit do chybové hlášky beze změny.
 *
 * Výjimka podle zadání: projekt bez hudby. Když je zaškrtnuté „spot nemá
 * hudbu", hudební pole se nevyžadují a do PDF se nedostane vymyšlený údaj.
 */
export function missingRodnyListFields(
  input: RodnyListFields & { clientName: string },
  jazyk: Jazyk = 'cs',
): string[] {
  const popisek = (pole: keyof typeof KLICE_POLI) => prelozit(jazyk, KLICE_POLI[pole]);
  const chybi: string[] = [];
  if (!input.clientName.trim()) chybi.push(popisek('clientName'));
  if (!input.spotName.trim()) chybi.push(popisek('spotName'));
  if (input.spotLengthSeconds == null || input.spotLengthSeconds <= 0) {
    chybi.push(popisek('spotLengthSeconds'));
  }
  if (!input.directorName.trim()) chybi.push(popisek('directorName'));
  if (!input.productionDate) chybi.push(popisek('productionDate'));
  if (!input.noMusic) {
    if (!input.musicTitle.trim()) chybi.push(popisek('musicTitle'));
    if (!input.musicAuthor.trim()) chybi.push(popisek('musicAuthor'));
  }
  return chybi;
}

/** Hláška pro uživatele, když RL nejde vyrobit. */
export function missingFieldsMessage(missing: string[]): string {
  return `Rodný list nejde vytvořit — u projektu chybí: ${missing.join(', ')}.`;
}

// ---------------------------------------------------------------------------
// Formátování hodnot do dokumentu
// ---------------------------------------------------------------------------

/**
 * Délka spotu tak, jak je ve vzoru: „20s". Od minuty výš jako „2min."
 * (zadání 26. 9. 2026: „potřeboval bych mít i minuty - když to přesáhne
 * 60 s") - devadesát sekund nikdo nečte jako devadesát.
 */
export function formatSpotLength(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '';
  // Stejný tvar jako u výstupů (26. 9. 2026: „min., když to bude nad 60 s,
  // a s, když to bude do 60 s") - v RL nesmí stát jiná stopáž než v listu.
  const cele = Math.round(seconds);
  const minuty = Math.floor(cele / 60);
  const zbytek = cele % 60;
  if (minuty === 0) return `${zbytek}s`;
  if (zbytek === 0) return `${minuty}min.`;
  return `${minuty}min.${zbytek}s`;
}

/** Datum výroby ve tvaru „24.08.2026" (stejně jako ve vzorovém PDF). */
export function formatProductionDate(date: Date | null | undefined): string {
  if (!date) return '';
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${d}.${m}.${date.getUTCFullYear()}`;
}

/**
 * Co se v dokumentu objeví v řádcích o hudbě. U spotu bez hudby se do RL
 * NESMÍ dostat falešný údaj - proto se napíše rovnou, že spot hudbu nemá.
 */
export function musicLines(input: Pick<RodnyListFields, 'musicTitle' | 'musicAuthor' | 'noMusic'>): {
  title: string;
  author: string;
} {
  if (input.noMusic) return { title: 'Spot bez hudby', author: '—' };
  return ocislujSkladby(input.musicTitle.trim(), input.musicAuthor.trim());
}

/**
 * VÍC SKLADEB SE OČÍSLUJE (zadání 19. 12. 2026: „když je více skladeb, musí
 * tam být třeba čísla 1, 2, tady není jasné, co se ke všemu vztahuje").
 *
 * Dokument má na hudbu dva řádky vedle sebe - NÁZEV a AUTOR - takže se víc
 * skladeb do nich spojovalo „+". U dvou skladeb a dvou autorů pak z listu
 * nešlo poznat, kdo složil kterou: „Pivot + Desert Pulse" a „Zac Nelson +
 * Videmar" může být i naopak. Čísla to spárují: „1. Pivot · 2. Desert Pulse"
 * a „1. Zac Nelson · 2. Videmar".
 *
 * ČÍSLUJE SE, JEN KDYŽ TO SEDÍ. Rozdělí se obě strany podle „+" a čísla se
 * doplní jedině tehdy, když z nich vyjde STEJNÝ počet kousků a je jich víc
 * než jeden. Skladba, která má plus přímo v názvu („Rock + Roll"), tak
 * zůstane, jak je - jeden autor proti dvěma kouskům názvu znamená, že to
 * plus není oddělovač.
 */
export function ocislujSkladby(title: string, author: string): { title: string; author: string } {
  const nazvy = rozdelPodlePlus(title);
  const autori = rozdelPodlePlus(author);
  if (nazvy.length < 2 || nazvy.length !== autori.length) return { title, author };

  const scislem = (kousky: string[]) => kousky.map((t, i) => `${i + 1}. ${t}`).join(' · ');
  return { title: scislem(nazvy), author: scislem(autori) };
}

function rozdelPodlePlus(text: string): string[] {
  return text
    .split('+')
    .map((kousek) => kousek.trim())
    .filter(Boolean);
}

/**
 * Bezpečný název souboru „RL_[nazev_spotu].pdf".
 *
 * Diakritika se převádí na základní písmena a mezery na podtržítka schválně -
 * soubor putuje na Google Disk, do S3 i do hlavičky Content-Disposition
 * a s háčky a mezerami se v některém z těch míst vždycky něco rozbije.
 */
export function rodnyListFileName(spotName: string): string {
  const zaklad = spotName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  // Kdyz uz nazev spotu s predponou zacina (starsi zaznamy), nepridava se
  // podruhe - jinak vznikne RL_RL_neco.pdf.
  const cisty = zaklad.replace(/^RL_/, '');
  return `RL_${cisty || 'spot'}.pdf`;
}

/** Popisek verze pro seznam v portálu. */
export function rodnyListVersionLabel(version: number, jazyk: Jazyk = 'cs'): string {
  return prelozitS(jazyk, 'rodnyList.verze', { cislo: Math.max(1, version) });
}
