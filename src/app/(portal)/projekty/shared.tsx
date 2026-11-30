'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import { ZnackaNabidky, type StavNabidky } from '@/lib/nabidkaReklamy';
import { ZnackyDokladu, type DokladyProjektu } from '@/lib/dokladyUProjektu';
import { ZnackyDokladuKlienta } from '@/lib/dokladyKlienta';
import type { DokladKlienta } from '@/lib/dokladyKlientaServer';
import type { ProjectPriority } from '@prisma/client';
import type { AdminDisplayProject, DisplayProject } from '@/lib/projektyTypy';
import type { ColumnSetting } from '@/lib/columnLabels';
import { OdznakSerie } from '@/components/OdznakSerie';
import { OdznakFrekvenci } from '@/components/OdznakFrekvenci';
import { projectTypeLabel } from '@/lib/projectTypes';
import { ValecProgresu } from '@/components/ValecProgresu';
import { HudbaOdKlienta } from '@/app/hudba/[token]/HudbaOdKlienta';
import type { ProgresNataceni } from '@/lib/progresNataceni';
import { IkonaPriority } from '@/components/IkonaPriority';
import {
  OdznakPreposlechu,
  maOdznakPreposlechu,
  type StavPreposlechu,
} from '@/components/OdznakPreposlechu';
import { NahledIkony } from '@/components/NahledIkony';
import { initials } from '@/lib/chat';
import { barvaStavu, kodStavu, nazevStavu, stavJeOdevzdany } from '@/lib/stavyProjektu';
import { IkonaTypu, KresbaIkony, tridaBarvyIkony } from '@/lib/ikonyTypu';
import { HerciBunka } from './HerciBunka';
import { Tracklist } from './[id]/Tracklist';
import type { Track } from '@/lib/tracklist';
import { SeznamTerminu, TlacitkoTerminu } from './TerminyKlienta';
import type { TerminKlienta } from '@/lib/terminyKlientaServer';
import { StavProjektuSelect } from './StavProjektuSelect';
import { OdkazTlacitko } from '../components/OdkazTlacitko';
import { UpravitelnaPriorita, UpravitelneDatum, UpravitelnyVyber } from './UpravitelnaBunka';
import { SchvalitSpot } from '@/components/SchvalitSpot';
import { dnuDoTerminu, odznakTerminu, stavTerminu, type StavTerminu } from '@/lib/terminProjektu';
import { formatDatum, prelozit, prelozitS, type Jazyk } from '@/lib/jazyk';

// Dva stavy se klientovi v prehledu jmenuji jinak nez u nas. Od davky 7e se
// rozhoduje podle KODU stavu (lib/stavyProjektu.ts), ne podle ceskeho textu -
// jinak by se prejmenovanim nebo prekladem stavu prepis tise prestal chytat.
const JINY_NAZEV_V_PREHLEDU: Record<string, string> = {
  // „Dokonceno" uz tady nesedi: od 15. 9. 2026 projekt konci az odeslanou
  // fakturou, ne timhle stavem.
  SCHVALENO_K_FAKTURACI: 'stav.prehled.SCHVALENO_K_FAKTURACI',
  VYFAKTUROVANO: 'stav.prehled.VYFAKTUROVANO',
};

function displayStatusName(statusName: string, jazyk: Jazyk = 'cs'): string {
  const kod = kodStavu(statusName);
  const klic = kod ? JINY_NAZEV_V_PREHLEDU[kod] : undefined;
  return klic ? prelozit(jazyk, klic) : nazevStavu(statusName, jazyk);
}

export function formatDate(d: Date | null, jazyk: Jazyk = 'cs') {
  if (!d) return '—';
  return formatDatum(jazyk, d);
}

/**
 * DATUM DOKONČENÍ, KTERÉ JE VIDĚT (zadání 18. 9. 2026).
 *
 * Do tří dnů zeleně, v den termínu oranžově, po termínu červeně - a vždycky
 * o kousek větší, s odznakem, kolik dní zbývá. Po termínu odznak odpočítává
 * do mínusu („−2 dny").
 *
 * HOTOVÉMU PROJEKTU SE NIC NEBARVÍ. Termín, který se stihnout měl a projekt
 * je odevzdaný, už není co hlídat - a červený seznam hotových zakázek by
 * z barev udělal ozdobu, které si nikdo nevšímá.
 */
const BARVY_TERMINU: Record<Exclude<StavTerminu, 'daleko'>, string> = {
  blizko: 'text-status-done',
  dnes: 'text-status-progress',
  po: 'text-danger',
};

export function TerminDokonceni({
  datum,
  hotovo,
  statusName,
  /** Co se ukáže místo data - u upravitelné buňky je to celé tlačítko. */
  obsah,
  /**
   * Datum vydání - jen kvůli kontrole (zadání 30. 11. 2026: „potřebuju spíš,
   * ať tam zařve někde konflikt v přehledu"). Nic se neblokuje a nikomu se
   * nic nepřepisuje; v přehledu to jen musí být vidět.
   */
  vydani = null,
  jazyk = 'cs',
}: {
  datum: Date | null;
  hotovo: boolean;
  vydani?: Date | null;
  /** Stav projektu - od „Dokončeno - ke schválení" se termín přestane hlídat. */
  statusName?: string | null;
  obsah?: React.ReactNode;
  /** Jazyk portálu - propem, komponenta běží na serveru i v prohlížeči. */
  jazyk?: Jazyk;
}) {
  const telo = obsah ?? formatDate(datum, jazyk);

  /**
   * DOKONČENÍ PO VYDÁNÍ JE KONFLIKT (zadání 30. 11. 2026: „ale neměnit.
   * Potřebuju spíš, ať tam zařve někde konflikt v přehledu").
   *
   * Náš termín po termínu klienta je nesmysl - odevzdat až po vydání nejde.
   * Portál do dat nesahá a uložit to nechá; jen to v přehledu křičí, ať se
   * na to přijde dřív než klient. Platí i u odevzdaných projektů: je to
   * chyba v datech, ne termín, který se blíží.
   *
   * Stejný den projde - odevzdat v den vydání je těsné, ale legitimní.
   */
  if (datum && vydani && datum.getTime() > vydani.getTime()) {
    return (
      <span
        title="Dokončení je po datu vydání — náš termín nemůže být za termínem klienta."
        className="whitespace-nowrap text-[14px] font-semibold text-danger bg-dangerTint rounded px-1.5 py-0.5"
      >
        <span aria-hidden className="mr-1">
          ⚠
        </span>
        {telo}
      </span>
    );
  }

  /**
   * ODEVZDÁNO = KLID (upřesnění 18. 9. 2026: „když bude stav na Dokončeno -
   * ke schválení, tak se datum změní třeba na bílou, protože byl odevzdán
   * v termínu").
   *
   * Datum zůstane vidět, ale bez barvy a bez odpočtu - je to už jen údaj,
   * ne termín, který se blíží. Bílá se tu jmenuje `text-ink`: v tmavém režimu
   * je opravdu bílá, ve světlém tmavá, aby byla na papíře vidět.
   */
  const odevzdano = hotovo || stavJeOdevzdany(statusName);
  if (odevzdano) {
    return datum ? <span className="text-ink font-semibold">{telo}</span> : <>{telo}</>;
  }

  const dnu = dnuDoTerminu(datum);
  const stav = stavTerminu(dnu);
  if (stav === 'daleko') return <>{telo}</>;

  const barva = BARVY_TERMINU[stav];
  const odznak = odznakTerminu(dnu);
  return (
    <span className={`whitespace-nowrap text-[14px] font-semibold ${barva}`}>
      {telo}
      {odznak && (
        /* Horní index, ne odznak s podkladem: sloupec s datem je v přehledu
           úzký a pilulka ho roztahovala („at nam to neroztahuje prehled"). */
        <sup
          /* Index je vzdycky JEDNOBAREVNY (upresneni 18. 9. 2026: „ty indexy
             tech terminu uz jsou ok, akorat bych je pro prehlednost nechal
             v jedne bile barve"). Barvu nese datum, cislo uz jen rika kolik -
             a kdyz se nebarvi, da se sloupec cist odshora dolu jako sloupec
             cisel. `text-ink` je v tmavem rezimu bila, ve svetlem tmava. */
          className="ml-0.5 text-[9px] font-bold tabular-nums text-ink"
          title={
            stav === 'po'
              ? prelozit(jazyk, 'projekty.termin.po')
              : stav === 'dnes'
                ? prelozit(jazyk, 'projekty.termin.dnes')
                : prelozit(jazyk, 'projekty.termin.do')
          }
        >
          {odznak}
        </sup>
      )}
    </span>
  );
}

export function StatusPill({
  finished,
  statusName,
  popisek,
  jazyk = 'cs',
}: {
  finished: boolean;
  statusName: string;
  /** Jazyk PROPEM - odznak se kreslí i ze serverových stránek (pravidlo 8). */
  jazyk?: Jazyk;
  /**
   * Jiný text, než je název stavu - barva se pořád bere podle skutečného
   * stavu (25. 9. 2026: klient reklamy vidí „Ke schválení" a „Dokončeno",
   * ale odznak má svítit stejnou barvou jako u nás).
   */
  popisek?: string;
}) {
  // Barva podle konkretniho stavu (lib/stavyProjektu.ts), ne jen podle toho,
  // jestli je projekt hotovy - stavu je osm a dva odstiny by je slily.
  //
  // OREZAVA SE SAM V SOBE (oprava 12. 9. 2026: „na strance klienta jsou nejake
  // useknute veci v grafice a tri tecky random"). Kdyz orezavala bunka, visely
  // tri tecky ZA bublinou jako samostatny znak a vypadaly jako omyl. Takhle se
  // orizne text uvnitr a cely stav zustane v bublinkove napovede.
  return (
    <span
      title={popisek ?? displayStatusName(statusName, jazyk)}
      className={`inline-flex items-center gap-1.5 text-xs font-heading font-semibold px-3 py-1 rounded-pill whitespace-nowrap max-w-full truncate ${barvaStavu(
        statusName,
        finished,
      )}`}
    >
      {popisek ?? displayStatusName(statusName, jazyk)}
    </span>
  );
}

export function ProjectsTable({
  projects,
  emptyText,
  terminy,
  rodneListy,
  doklady,
  preposlech,
  odkazyAudioTaggeru,
  schvaleni,
  progres,
  kontakty,
  tracklisty,
  hudbaTokeny,
  maHudbu,
  jazyk,
  normostrany = true,
}: {
  projects: DisplayProject[];
  emptyText: string;
  /**
   * Jazyk portálu. Tabulku vykresluje i serverová stránka i klientské
   * komponenty, takže si ho nebere hookem, ale dostane ho propem
   * (pravidlo 8 v docs/preklad-portalu.md).
   */
  jazyk: Jazyk;
  /**
   * PROGRES NATÁČENÍ podle ID projektu (zadání 19. 9. 2026: „měl by ho vidět
   * i klient"). Když se prop nepředá, sloupec se nevykreslí - u dokončených
   * projektů už nemá co ukazovat.
   */
  progres?: Record<string, ProgresNataceni>;
  /**
   * Odkaz do AudioTaggeru podle ID projektu (zadání 14. 9. 2026). Ukazuje se
   * ve sloupci „K přeposlechu" místo zelené fajfky — klient tak z přehledu
   * rovnou klikne do poslechu místo aby odkaz hledal v mailu.
   */
  odkazyAudioTaggeru?: Record<string, string>;
  /**
   * Stav přeposlechu podle ID projektu (zadání 12. 9. 2026). Když se prop
   * nepředá, sloupce se nevykreslí — u dokončených projektů nemá smysl
   * ukazovat, kolik zbývá doposlechnout.
   */
  preposlech?: Record<string, { stop: number; poslechnuto: number; hotovo: boolean; procent?: number | null }>;
  /**
   * Rodné listy reklamních spotů podle ID projektu v Caflou (zadání 9. 9. 2026).
   * Když se prop nepředá, sloupec se vůbec nevykreslí - u audioknih nemá RL
   * smysl a klient, který reklamy nedělá, ho v přehledu vidět nemá.
   */
  rodneListy?: Record<string, { id: string; fileName: string }>;
  /**
   * SCHVALOVÁNÍ PŘÍMO V PORTÁLU (zadání 18. 9. 2026: „tuhle možnost bych dal
   * klientům i v klientském portálu, ale zapnul bych to zatím jen u reklam").
   *
   * Klíč je ID projektu, hodnota kdy ho klient schválil (null = ještě ne).
   * Když se prop nepředá, sloupec se nevykreslí vůbec - u klienta audioknih
   * nemá co dělat.
   */
  schvaleni?: Record<string, string | null>;
  /**
   * ČÍ ZAKÁZKA TO JE (zadání 24. 9. 2026: „u těch projektů firmy by mohly být
   * ještě identifikované kolegyně, ať je jasné, čí projekt to je").
   *
   * Klíč je ID projektu, hodnota jméno kolegy z klientovy firmy, který je
   * u zakázky vedený jako kontakt. Bez tohohle propu se sloupec nevykreslí -
   * ve „svých" projektech by bylo dokola jedno a totéž jméno.
   */
  kontakty?: Record<string, string>;
  /**
   * NORMOSTRANY U REKLAMY NEJSOU (zadání 25. 9. 2026: „u firem a klientů,
   * kteří mají zaškrtnutou reklamu, dát pryč atribut NS - normostrany").
   * U reklamního klienta je ten sloupec dokola prázdný, tak se nevykreslí
   * vůbec. Firma, která dělá i audioknihy, ho má dál.
   */
  normostrany?: boolean;
  /**
   * NATÁČECÍ PLÁN (zadání 30. 9. 2026: „potřebuji udělat, aby klienti viděli
   * všechny natáčecí frekvence s hercem").
   *
   * Klíč je ID projektu, hodnota jeho potvrzené termíny. Bez tohohle propu se
   * sloupec nevykreslí - u dokončených zakázek už nemá co ukazovat.
   */
  terminy?: Record<string, TerminKlienta[]>;
  /**
   * DOKLADY K ZAKÁZCE (zadání 1. 10. 2026: „tady budou ikony dokladů Nabídka,
   * faktura a objednávka"). Klíč je ID projektu. Bez tohohle propu se sloupec
   * nevykreslí - jsou přehledy, kam doklady nepatří.
   */
  doklady?: Record<string, DokladKlienta[]>;
  /**
   * TRACKLIST U KLIENTA (zadání 19. 11. 2026: „přidáme jim nové pole
   * u projektu tracklist a po stisknutí se rozevře dolů, jako je to
   * u natáčecího plánu").
   *
   * Klíč je ID projektu, hodnota uložené stopy. Bez tohohle propu se sloupec
   * nevykreslí - nabízí se jen firmám, které tracklisty dodávají
   * (Company.tracklistOdKlienta).
   */
  tracklisty?: Record<string, Track[]>;
  /**
   * HUDBA PŘÍMO V ŘÁDKU (zadání 20. 11. 2026, varianta C: „klient nikam
   * neodchází - kniha se rozbalí přímo v seznamu a hned pod názvem vkládá").
   *
   * Klíč je ID projektu, hodnota odkazový token téhle zakázky - tentýž, jaký
   * vede z e-mailu. Bez tohohle propu se hudba v rozbaleném řádku nevykreslí;
   * nabízí se jen firmám, které hudbu dodávají (Company.hudbuDodavaKlient).
   */
  hudbaTokeny?: Record<string, string>;
  /** U kterých zakázek už nějaká hudba je - podle toho se popisuje tlačítko. */
  maHudbu?: Record<string, boolean>;
}) {
  const showKontakt = kontakty !== undefined;
  const showTerminy = terminy !== undefined;
  const showRodnyList = rodneListy !== undefined;
  const showPreposlech = preposlech !== undefined;
  const showDoklady = doklady !== undefined;
  const showSchvaleni = schvaleni !== undefined;
  const showProgres = progres !== undefined;
  const showTracklist = tracklisty !== undefined || hudbaTokeny !== undefined;

  /**
   * ROZBALENÝ NATÁČECÍ PLÁN (upřesnění 1. 10. 2026: „chci, aby se posunul
   * další projekt, který je pod tím, dolů a udělalo se mezi nimi místo a tam
   * se to zobrazí").
   *
   * Otevřený je vždycky nejvýš jeden - dva rozbalené plány pod sebou by
   * z přehledu udělaly seznam termínů. Zavírá se týmž tlačítkem.
   */
  const [otevreneTerminy, setOtevreneTerminy] = useState<string | null>(null);
  /** Rozbalený tracklist - stejné pravidlo jako u plánu: nejvýš jeden. */
  const [otevrenyTracklist, setOtevrenyTracklist] = useState<string | null>(null);
  const pocetSloupcu =
    6 +
    (showKontakt ? 1 : 0) +
    (showTerminy ? 1 : 0) +
    (showTracklist ? 1 : 0) +
    (showProgres ? 1 : 0) +
    (showPreposlech ? 1 : 0) +
    (showDoklady ? 1 : 0) +
    (showRodnyList ? 1 : 0) +
    (showSchvaleni ? 1 : 0);

  return (
    <div className="bg-surface rounded-card border border-line overflow-hidden shadow-sm">
      {/*
        ŠÍŘKY SI URČUJE OBSAH (zadání 1. 10. 2026: „je tam podle mě strašně
        moc volného místa, aby si to systém sám formátoval na doraz dle
        potřeby").

        Do té doby měla tabulka pevné poměry sloupců (`table-fixed`
        a procenta ve `<col>`). To mělo jednu výhodu - nikdy nepřetekla - ale
        dvě vady: krátký obsah (NS, datum) držel zbytečně široký sloupec
        a dlouhý obsah se usekával, i když vedle bylo místo. U klienta,
        kde jsou sloupce jen čtyři až osm, to bylo vidět nejvíc.

        `table-auto` nechá šířky na prohlížeči: každý sloupec dostane přesně
        tolik, kolik jeho nejširší buňka potřebuje, a zbytek připadne názvu
        knihy. Interní a administrační přehled si pevné poměry nechávají -
        tam je sloupců dvacet a bez nich by se tabulka roztáhla.
      */}
      <div className="overflow-x-auto [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-field [&::-webkit-scrollbar-thumb]:bg-line [&::-webkit-scrollbar-thumb]:rounded-full">
        <table className="w-full table-auto border-collapse">
          <thead>
            <tr className="bg-brand-purple text-white font-heading text-xs">
              {/* Název bere zbylé místo - ostatní sloupce si vezmou jen svoje. */}
              <th className="text-left px-4 py-3.5 w-full">{prelozit(jazyk, 'projekty.sl.projekt')}</th>
              {/* Kdo zakázku u klienta vede (24. 9. 2026). */}
              {showKontakt && <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.vede')}</th>}
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.stav')}</th>
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.herec')}</th>
              {showTerminy && (
                <th className="text-left px-4 py-3.5 whitespace-nowrap">
                  {prelozit(jazyk, 'projekty.sl.nataceciPlan')}
                </th>
              )}
              {showTracklist && (
                <th className="text-left px-4 py-3.5 whitespace-nowrap">
                  {prelozit(
                    jazyk,
                    hudbaTokeny !== undefined ? 'projekty.sl.hudbaTracklist' : 'projekty.sl.tracklist',
                  )}
                </th>
              )}
              {showProgres && (
                <th className="text-left px-4 py-3.5 whitespace-nowrap">
                  {prelozit(jazyk, 'projekty.sl.progresNataceni')}
                </th>
              )}
              {/* „NS" misto „Normostrany" - usetrena sirka se hodi nazvum
                  a hercum (zadani 12. 9. 2026). U reklamy sloupec neni
                  (25. 9. 2026). */}
              {normostrany && (
                <th
                  className="text-right px-4 py-3.5 whitespace-nowrap"
                  title={prelozit(jazyk, 'projekty.sl.normostrany')}
                >
                  {prelozit(jazyk, 'projekty.sl.normostranyZkratka')}
                </th>
              )}
              <th className="text-left px-4 py-3.5 whitespace-nowrap">
                {prelozit(jazyk, 'projekty.sl.dokonceni')}
              </th>
              <th className="text-left px-4 py-3.5 whitespace-nowrap">
                {prelozit(jazyk, 'projekty.sl.vydani')}
              </th>
              {/* JEDEN SLOUPEC „Přeposlech" (1. 10. 2026: „dal bych pryč pole
                  Přeposlechnuto a změnil bych název K přeposlechu na
                  Přeposlech"). Kam poslech došel, se vešlo pod odkaz do
                  AudioTaggeru - patří to k sobě a uvolněné místo zabraly
                  Doklady. */}
              {showPreposlech && (
                <th className="text-left px-4 py-3.5 whitespace-nowrap">
                  {prelozit(jazyk, 'projekty.sl.preposlech')}
                </th>
              )}
              {showDoklady && (
                <th className="text-left px-4 py-3.5 whitespace-nowrap">
                  {prelozit(jazyk, 'projekty.sl.doklady')}
                </th>
              )}
              {showRodnyList && (
                <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.rodnyList')}</th>
              )}
              {showSchvaleni && (
                <th className="text-left px-4 py-3.5 whitespace-nowrap">
                  {prelozit(jazyk, 'projekty.sl.schvaleni')}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {projects.length === 0 && (
              <tr>
                <td colSpan={pocetSloupcu} className="px-4 py-8 text-center text-muted text-sm font-body">
                  {emptyText}
                </td>
              </tr>
            )}
            {projects.map((p) => (
              <Fragment key={p.id}>
              <tr className={TRIDA_RADKU}>
                {/* NAZEV KNIHY MUSI BYT CELY (zadani 12. 9. 2026: „nazvy knih
                    musi byt cele. Kdyz to nevejde, dej to na dalsi radek").
                    Radek se o to zvysi - 52 px je u tabulky minimum, ne strop. */}
                <td className="px-4 py-2 font-heading font-semibold text-sm text-ink align-middle">
                  {/* SÉRIE JAKO KOLEČKO U NÁZVU (14. 10. 2026) - řádek se o ně
                      nezvýší a kniha bez série vypadá jako dřív. Díly se berou
                      z projektů, které už tahle tabulka má. */}
                  <span className="block leading-tight break-words">
                    {p.name}
                    {p.serie && (
                      <OdznakSerie
                        serie={p.serie}
                        dil={p.serieDil ?? null}
                        aktivniId={p.id}
                      />
                    )}
                  </span>
                </td>
                {showKontakt && (
                  <td className="px-4 py-2 align-middle">
                    {kontakty?.[String(p.id)] ? (
                      <span className="inline-block max-w-full truncate rounded-pill bg-tint border border-brand-purple/30 px-2.5 py-1 text-xs font-heading font-semibold text-brand-purpleDark">
                        {kontakty[String(p.id)]}
                      </span>
                    ) : (
                      <span className="text-xs font-body text-muted">
                        {prelozit(jazyk, 'projekty.bezKontaktu')}
                      </span>
                    )}
                  </td>
                )}
                <td className="px-4 py-0 overflow-hidden">
                  <StatusPill finished={p.finished} statusName={p.statusName} jazyk={jazyk} />
                </td>
                {/* Herec je bublina jako v internim prehledu (zadani
                    12. 9. 2026: „pojdme stejny princip s bublinama udelat
                    i v tom klientskem prehledu"). Bublinu ma jen herec
                    s uctem v portalu; jmeno z Caflou zustava sedym textem,
                    protoze na nem nic nestoji.

                    ZELENA LINKA „DOTOCENO" UZ I TADY (zadani 14. 9. 2026:
                    „na strane klienta nejde videt, ze je dotoceny herec,
                    neni tam ta zelena linka"). Do te doby se klientovi
                    posilalo natvrdo false s tim, ze je to nase vyroba
                    a jemu staci stav - to se timhle rusi. U audioknihy
                    s vic herci je „tenhle uz ma odtocene" informace
                    i pro nej. */}
                <td className="px-4 py-0 text-sm font-heading align-middle">
                  {p.herci && p.herci.length > 0 ? (
                    // Herci pod sebou, stejne jako v internim prehledu
                    // (zadani 12. 9. 2026).
                    <HerciBunka
                      herci={p.herci.map((h) => ({ jmeno: h.jmeno, dotoceno: h.dotoceno === true }))}
                    />
                  ) : (
                    <span className="text-muted" title={p.narrator ?? undefined}>
                      {p.narrator ?? '—'}
                    </span>
                  )}
                </td>
                {showTerminy && (
                  // `overflow-hidden`: tlačítko se nesmí dostat přes sousední
                  // sloupec, i kdyby byl popisek delší, než se do buňky vejde.
                  <td className="px-4 py-2 align-middle overflow-hidden">
                    <TlacitkoTerminu
                      terminy={terminy?.[String(p.id)] ?? []}
                      otevreno={otevreneTerminy === String(p.id)}
                      onPrepnout={() =>
                        setOtevreneTerminy((soucasne) =>
                          soucasne === String(p.id) ? null : String(p.id),
                        )
                      }
                    />
                  </td>
                )}
                {showTracklist && (
                  <td className="px-4 py-2 align-middle overflow-hidden">
                    <TlacitkoTracklistu
                      pocet={tracklisty?.[String(p.id)]?.length ?? 0}
                      chybiHudba={
                        hudbaTokeny !== undefined && !maHudbu?.[String(p.id)]
                      }
                      otevreno={otevrenyTracklist === String(p.id)}
                      jazyk={jazyk}
                      onPrepnout={() =>
                        setOtevrenyTracklist((soucasne) =>
                          soucasne === String(p.id) ? null : String(p.id),
                        )
                      }
                    />
                  </td>
                )}
                {showProgres && (
                  <td className="px-4 py-2 align-middle">
                    <ValecProgresu progres={progres?.[String(p.id)] ?? null} prazdne="—" kompaktni jazyk={jazyk} />
                  </td>
                )}
                {normostrany && (
                  <td className="px-4 py-0 text-sm font-heading text-muted tabular-nums text-right whitespace-nowrap">
                    {p.pageCount ?? '—'}
                  </td>
                )}
                <td className="px-4 py-0 text-sm font-heading text-muted tabular-nums whitespace-nowrap">
                  <TerminDokonceni
                    datum={p.endDate}
                    hotovo={p.finished}
                    statusName={p.statusName}
                    vydani={p.releaseDate}
                    jazyk={jazyk}
                  />
                </td>
                <td className="px-4 py-0 text-sm font-heading text-muted tabular-nums whitespace-nowrap">
                  {formatDate(p.releaseDate, jazyk)}
                </td>
                {showPreposlech && (
                  <BunkaPreposlechu
                    stav={preposlech?.[String(p.id)]}
                    odkaz={odkazyAudioTaggeru?.[String(p.id)]}
                    jazyk={jazyk}
                  />
                )}
                {showDoklady && (
                  <td className="px-4 py-2 align-middle">
                    <ZnackyDokladuKlienta doklady={doklady?.[String(p.id)]} />
                  </td>
                )}
                {showSchvaleni && (
                  <td className="px-4 py-2 text-sm font-heading whitespace-nowrap align-middle">
                    {/* Schvaluje se CELÝ PROJEKT, ne jednotlivá nahrávka
                        (upřesnění 18. 9. 2026). Hotové zakázky už nemá co
                        schvalovat - u nich zůstane jen datum, nebo pomlčka. */}
                    {schvaleni?.[String(p.id)] ? (
                      <SchvalitSpot
                        projekt={String(p.id)}
                        schvalenoAt={schvaleni[String(p.id)]}
                        varianta="radek"
                      />
                    ) : p.finished ? (
                      <span className="text-muted">—</span>
                    ) : (
                      <SchvalitSpot projekt={String(p.id)} schvalenoAt={null} varianta="radek" />
                    )}
                  </td>
                )}
                {showRodnyList && (
                  <td className="px-4 py-0 text-sm font-heading whitespace-nowrap">
                    {rodneListy?.[String(p.id)] ? (
                      <a
                        href={`/api/rodny-list/${rodneListy[String(p.id)].id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-brand-purple no-underline"
                      >
                        {prelozit(jazyk, 'projekty.rodnyListOtevrit')}
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                )}
              </tr>

              {/*
                ROZBALENÝ NATÁČECÍ PLÁN JAKO VLASTNÍ ŘÁDEK (1. 10. 2026).
                Přes celou šířku tabulky, takže se nemá s čím překrývat,
                a protože je to opravdový řádek, odsune další projekt dolů -
                přesně jak to má vypadat.
              */}
              {showTerminy && otevreneTerminy === String(p.id) && (
                <tr className="border-t border-line bg-surfaceSoft">
                  <td colSpan={pocetSloupcu} className="px-4 py-3">
                    <SeznamTerminu terminy={terminy?.[String(p.id)] ?? []} />
                  </td>
                </tr>
              )}

              {/* ROZBALENÝ TRACKLIST (19. 11. 2026) - týmž způsobem jako plán:
                  vlastní řádek přes celou šířku, takže odsune další zakázku
                  dolů. Editor je TENTÝŽ, jaký máme my na kartě projektu. */}
              {showTracklist && otevrenyTracklist === String(p.id) && (
                <tr className="border-t border-line bg-surfaceSoft">
                  <td colSpan={pocetSloupcu} className="px-4 py-4">
                    <div className="flex flex-col gap-5">
                      {/* HUDBA (20. 11. 2026) - tentýž panel jako za odkazem
                          z mailu, jen tady v řádku zakázky. */}
                      {hudbaTokeny?.[String(p.id)] && (
                        <HudbaOdKlienta
                          token={hudbaTokeny[String(p.id)]}
                          jazyk={jazyk}
                          uzVlozeno={Boolean(maHudbu?.[String(p.id)])}
                        />
                      )}
                      {tracklisty !== undefined && (
                        <div className={hudbaTokeny?.[String(p.id)] ? 'border-t border-line pt-5' : ''}>
                          <Tracklist
                            caflouProjectId={String(p.id)}
                            nazevProjektu={p.name}
                            pocatecni={tracklisty?.[String(p.id)] ?? []}
                            /* Rozdělování stop děláme my podle časů (19. 11. 2026). */
                            sDelenim={false}
                          />
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * TLAČÍTKO TRACKLISTU V PŘEHLEDU (19. 11. 2026). Vypadá a chová se jako
 * tlačítko natáčecího plánu vedle - jen místo počtu termínů ukazuje, kolik
 * stop je vyplněných, a u prázdné zakázky vybízí k vyplnění.
 */
function TlacitkoTracklistu({
  pocet,
  chybiHudba,
  otevreno,
  jazyk,
  onPrepnout,
}: {
  pocet: number;
  /** Firma dodává hudbu a u téhle zakázky ještě žádná není. */
  chybiHudba?: boolean;
  otevreno: boolean;
  jazyk: Jazyk;
  onPrepnout: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPrepnout}
      aria-expanded={otevreno}
      title={prelozit(jazyk, 'projekty.tracklistNapoveda')}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill border px-2.5 py-1 text-xs font-heading cursor-pointer transition-colors ${
        chybiHudba && !otevreno
          ? 'border-brand-green bg-okTint text-status-done hover:brightness-95'
          : 'border-line bg-surface text-ink hover:text-brand-purple hover:border-brand-purple'
      }`}
    >
      <span>
        {otevreno
          ? prelozit(jazyk, 'terminy.skrytKratce')
          : chybiHudba
            ? prelozit(jazyk, 'projekty.hudbaVlozit')
            : pocet > 0
              ? prelozit(jazyk, 'terminy.zobrazitKratce')
              : prelozit(jazyk, 'projekty.tracklistVyplnit')}
      </span>
      {pocet > 0 && <span className="shrink-0 tabular-nums text-muted">{pocet}</span>}
      <span aria-hidden className={`shrink-0 text-[9px] transition-transform ${otevreno ? 'rotate-180' : ''}`}>
        ▼
      </span>
    </button>
  );
}

// Admin varianta prehledu projektu - napric VSEMI firmami najednou (na
// rozdil od ProjectsTable vyse, ktera je scoped na jednu firmu pro klienta).
// Datum odevzdani je jen u mistni objednavky a s projekty v Caflou zatim
// neni spolehlive provazane (viz TODO u createCaflouProject), takze tu
// zamerne neni. Normostrany uz ale tahame primo z Caflou (viz
// custom_column_pocet_normostran v mapCaflouProjects), takze tenhle sloupec
// funguje stejne jako u klientske tabulky vyse.
export function AdminProjectsTable({
  projects,
  emptyText,
  jazyk = 'cs',
}: {
  projects: AdminDisplayProject[];
  emptyText: string;
  /** Jazyk PROPEM (pravidlo 8) - tabulka se kreslí ze serverové stránky. */
  jazyk?: Jazyk;
}) {
  return (
    <div className="bg-surface rounded-card border border-line overflow-hidden shadow-sm">
      <div className="overflow-x-auto [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-field [&::-webkit-scrollbar-thumb]:bg-line [&::-webkit-scrollbar-thumb]:rounded-full">
        <table className="w-full min-w-[620px] table-fixed border-collapse">
          <colgroup>
            {sirkySloupcu([
              'name',
              'companyName',
              'statusName',
              'pageCountSirsi',
              'endDate',
              'releaseDate',
            ]).map(
              (sirka, i) => (
                <col key={i} style={{ width: sirka }} />
              ),
            )}
          </colgroup>
          <thead>
            <tr className="bg-brand-purple text-white font-heading text-xs">
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.projekt')}</th>
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.firma')}</th>
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.stav')}</th>
              <th className="text-right px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.normostrany')}</th>
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.dokonceni')}</th>
              <th className="text-left px-4 py-3.5">{prelozit(jazyk, 'projekty.sl.vydani')}</th>
            </tr>
          </thead>
          <tbody>
            {projects.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted text-sm font-body">
                  {emptyText}
                </td>
              </tr>
            )}
            {projects.map((p) => (
              <tr key={`${p.companyName}-${p.id}`} className={TRIDA_RADKU}>
                <td
                  className="px-4 py-0 font-heading font-semibold text-sm text-ink truncate"
                  title={p.name}
                >
                  {p.name}
                  {p.serie && (
                    <OdznakSerie
                      serie={p.serie}
                      dil={p.serieDil ?? null}
                      aktivniId={p.id}
                    />
                  )}
                </td>
                <td className="px-4 py-0 text-sm font-heading text-muted truncate" title={p.companyName}>
                  {p.companyName}
                </td>
                <td className="px-4 py-0 overflow-hidden">
                  <StatusPill finished={p.finished} statusName={p.statusName} jazyk={jazyk} />
                </td>
                <td className="px-4 py-0 text-sm font-heading text-muted tabular-nums text-right whitespace-nowrap">
                  {p.pageCount ?? '—'}
                </td>
                <td className="px-4 py-0 text-sm font-heading text-muted tabular-nums whitespace-nowrap">
                  <TerminDokonceni datum={p.endDate} hotovo={p.finished} statusName={p.statusName} vydani={p.releaseDate} jazyk={jazyk} />
                </td>
                <td className="px-4 py-0 text-sm font-heading text-muted tabular-nums whitespace-nowrap">
                  {formatDate(p.releaseDate, jazyk)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Interni prehled projektu (zadani 5. 9. 2026)
// ---------------------------------------------------------------------------
// Na rozdil od AdminProjectsTable vyse ukazuje i nase vlastni atributy k
// projektu (priorita, typ, manazer - viz model ProjectMeta) a nazev projektu
// je proklik na detail, kde se daji tyto udaje editovat. Vidi ho jen interni
// ucty Mediaspace.

export type InternalProjectMeta = {
  priority: ProjectPriority | null;
  projectType: string | null;
  managerName: string | null;
  /** Fotka manazera do bunky vedle jmena (zadani 9. 9. 2026). */
  managerPhotoUrl: string | null;
  /** Slozka projektu na Google Disku - v prehledu jako tlacitko (10. 9. 2026). */
  driveUrl: string | null;
  /** Kvuli uprave manazera primo v prehledu. */
  managerUserId: string | null;
  /** Ikona typu projektu - sviti pred nazvem (zadani 10. 9. 2026). */
  ikonaTypu: string | null;
  /** Jmena hercu projektu, hlavni prvni (zadani 10. 9. 2026 - muze jich byt vic). */
  /**
   * Herci projektu v poradi. `dotoceno` = zelena fajfka u jmena (zadani
   * 11. 9. 2026: "fajfku prosim v prehledu i v detailu").
   */
  herci: { jmeno: string; dotoceno: boolean; strana?: number | null }[];
  /** Jména herců jedním textem - jen pro hledání, nikde se nevypisuje. */
  herciJmenaText: string;
  /**
   * DRUHY LICENCE (zadání 18. 9. 2026: „v přehledu projektu pod ikonku typu
   * projektu dej i typy licencí - ikonky"). Jen ikona a název do bublinky;
   * v seznamu se nevypisují slovy, na to není místo.
   */
  licence: { nazev: string; ikona: string | null }[];
  /**
   * STAV NABÍDKY (zadání 23. 9. 2026). Jen u reklam a jen tomu, kdo to má
   * zapnuté na kartě uživatele; jinak `null` a v řádku nic nepřibývá.
   */
  nabidka?: StavNabidky | null;
  /**
   * JAKÉ DOKLADY U ZAKÁZKY VISÍ (zadání 25. 9. 2026: „potřebuji ještě vedle
   * názvu projektu ikony s tím, jaký doklad je u projektu vystaven. Nabídka,
   * faktura nebo obojí… uvidím to jen já a Barbora Šíblová"). Kdo na to nemá
   * zaškrtnuté „Vidí Banku", dostane `null` a v řádku nic nepřibývá.
   */
  doklady?: DokladyProjektu | null;
  /**
   * Reklamní firma - u ní se nabízí kratší cesta projektu (zadání
   * 18. 9. 2026). Rozhoduje Druh zakázek na kartě firmy.
   */
  reklamniFirma?: boolean;
  /**
   * JAK DALEKO JE PŘEPOSLECH (zadání 25. 9. 2026) - sluchátka ve sloupci
   * „Přeposlech". Když u projektu není co poslouchat, zůstane `null` a
   * buňka je prázdná.
   */
  preposlech?: StavPreposlechu | null;
  /**
   * TERMÍNY NATÁČENÍ (připomínka Helči 15. 10. 2026) - ikona kalendáře za
   * názvem. `prvni` je nejbližší neodbytá frekvence, `zacatek` ta úplně
   * první (podle ní se řadí). Projekt bez naplánovaného natáčení ikonu nemá.
   */
  frekvence?: { prvni: string; zacatek: string; pocet: number } | null;
};

export type InternalProject = AdminDisplayProject & {
  meta: InternalProjectMeta | null;
};

// Normostrany se drive ukazovaly jen u firem oznacenych jako "delame pro ne
// audioknihy" (zadani 5. 9. 2026). Kvuli tomu chybely u projektu firem, ktere
// tenhle priznak nemely nebo v portalu jeste nejsou zalozene, i kdyz v Caflou
// normostrany byly (zprava uzivatele 8. 9. 2026). Ted plati jednoduse: co je
// v Caflou, to portal ukaze - u reklamnich klientu tam zadne cislo neni, takze
// sloupec zustane prazdny sam od sebe.

/** Sloupce, podle kterych jde v prehledu radit (zadani 5. 9. 2026). */
export type ProjectSortKey =
  | 'name'
  | 'companyName'
  | 'statusName'
  | 'priority'
  | 'projectType'
  | 'managerName'
  | 'narrator'
  | 'pageCount'
  | 'endDate'
  | 'releaseDate'
  /** Od první frekvence (připomínka Helči 15. 10. 2026) - nemá sloupec,
   *  přepíná se tlačítkem vedle hledání. */
  | 'prvniFrekvence';

export type ProjectSort = { key: ProjectSortKey; dir: 'asc' | 'desc' };

const PRIORITY_RANK: Record<ProjectPriority, number> = { LOW: 1, MEDIUM: 2, HIGH: 3 };

/**
 * Porovnani dvou projektu podle zvoleneho sloupce. Prazdne hodnoty konci vzdy dole.
 *
 * STAV SE NERADI ABECEDNE (zadání 24. 9. 2026: „potřebuju, abych si mohl
 * uspořádat projekty v přehledu podle stavu, ale abychom mohli ovlivnit
 * pořadí, jaký stav bude na jakém místě"). Řadí se podle `poradiStavu` -
 * seznamu názvů v pořadí, které si tým nastavil (viz lib/poradiStavuServer.ts).
 * Stav, který v seznamu není (starý z Caflou), jde na konec a mezi sebou se
 * takové řadí abecedně.
 */
export function compareProjects(
  a: InternalProject,
  b: InternalProject,
  sort: ProjectSort,
  poradiStavu?: Map<string, number>,
): number {
  const dir = sort.dir === 'asc' ? 1 : -1;

  if (sort.key === 'statusName' && poradiStavu && poradiStavu.size > 0) {
    const stav = (p: InternalProject) => (p.statusName ?? '').trim();
    const index = (nazev: string) => poradiStavu.get(nazev) ?? Number.MAX_SAFE_INTEGER;
    const ai = index(stav(a));
    const bi = index(stav(b));
    if (ai !== bi) return dir * (ai - bi);
    // Dva neznámé stavy (nebo prázdné) srovná aspoň abeceda.
    return dir * stav(a).localeCompare(stav(b), 'cs');
  }

  const numeric = (p: InternalProject): number | null => {
    if (sort.key === 'pageCount') return p.pageCount;
    // "Datum dokonceni" je Konec z Caflou; finished_at je jen zaloha.
    if (sort.key === 'endDate') return p.endDate?.getTime() ?? p.finishedAt?.getTime() ?? null;
    if (sort.key === 'releaseDate') return p.releaseDate?.getTime() ?? null;
    // Řadí se podle PRVNÍ frekvence projektu, ne podle nejbližší - jinak by
    // rozdělaný projekt přeskakoval nahoru a dolů podle toho, co už odbyl.
    if (sort.key === 'prvniFrekvence') {
      const zacatek = p.meta?.frekvence?.zacatek;
      return zacatek ? new Date(zacatek).getTime() : null;
    }
    if (sort.key === 'priority') {
      const value = p.priority ?? p.meta?.priority ?? null;
      return value ? PRIORITY_RANK[value] : null;
    }
    return null;
  };

  if (
    sort.key === 'pageCount' ||
    sort.key === 'endDate' ||
    sort.key === 'releaseDate' ||
    sort.key === 'prvniFrekvence' ||
    sort.key === 'priority'
  ) {
    const av = numeric(a);
    const bv = numeric(b);
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    return dir * (av - bv);
  }

  const text = (p: InternalProject): string => {
    switch (sort.key) {
      case 'companyName':
        return p.companyName ?? '';
      case 'statusName':
        return p.statusName ?? '';
      case 'projectType':
        return p.meta?.projectType ?? '';
      case 'managerName':
        return p.meta?.managerName ?? '';
      case 'narrator':
        return p.narrator ?? '';
      default:
        return p.name ?? '';
    }
  };

  const av = text(a);
  const bv = text(b);
  if (!av && !bv) return 0;
  if (!av) return 1;
  if (!bv) return -1;
  return dir * av.localeCompare(bv, 'cs');
}

/**
 * Priorita se od 18. 9. 2026 nepíše slovem, ale kreslí - viz
 * components/IkonaPriority.tsx. Jméno komponenty zůstalo, aby se nemusela
 * přepisovat všechna místa, která ji používají.
 *
 * V PŘEHLEDU SE KRESLÍ JEN VYSOKÁ (zadání 17. 11. 2026) - u normální priority
 * zůstane buňka prázdná, ať červená opravdu znamená „spěchá".
 */
export function PriorityPill({ priority }: { priority: ProjectPriority | null }) {
  return <IkonaPriority priorita={priority} vPrehledu />;
}

function SortArrow({ dir }: { dir: 'asc' | 'desc' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`w-3 h-3 shrink-0 transition-transform ${dir === 'desc' ? 'rotate-180' : ''}`}
      aria-hidden="true"
    >
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

/**
 * Obsah jedné buňky podle sloupce - jediné místo, kde je napsané, co který
 * sloupec ukazuje. Díky tomu se dá tabulka poskládat z nastavení (pořadí,
 * skrytí) místo pevně napsané řady <td>.
 */
/** Datum pro <input type="date"> - YYYY-MM-DD, nebo prazdno. */
function proInput(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : '';
}

function bunkaSloupce(
  p: InternalProject,
  key: string,
  muzeMenit: boolean,
  manazeri: { id: string; label: string }[],
  /**
   * Od dávky 7h jazyk opravdu chodí: `InternalProjectsTable` ho bere propem
   * z `InternalProjectsBrowser`, který stojí v (portal) a `useJazyk()` má.
   * Výchozí čeština zůstává pro případ, že by tabulku vzal někdo bez jazyka.
   */
  jazyk: Jazyk = 'cs',
  /** Ostatní projekty v tabulce - z nich se skládají díly série (14. 10. 2026). */
  vsechny: InternalProject[] = [],
) {
  const id = String(p.id);
  switch (key) {
    case 'name':
      // Nazev je proklik na detail projektu - nic vic.
      //
      // Kratce (10. 9. 2026) sel upravovat i tady v prehledu, ale byla to
      // past: clovek klikne na nazev knihy, protoze chce do projektu, a misto
      // toho si otevre pole a prepisuje nazev. Uprava nazvu zustava v detailu
      // projektu, kde je k tomu formular a je jasne, co se deje.
      //
      // CELY NAZEV, V NOUZI NA DVA RADKY (zadani 13. 9. 2026: „potrebujeme
      // videt cely nazev projektu. Tak zobraz cely nazev a kdyz tam nevejde,
      // dej ho na dalsi radek").
      //
      // Meni to pravidlo z 12. 9. 2026, kdy se kazda bunka orezavala na jeden
      // radek, aby „nelitaly radky". Useknuty nazev knihy je ale to posledni,
      // co se ma orezat - je to jediny udaj, podle ktereho se projekt v
      // seznamu pozna, a bublinkova napoveda se necte pri projizdeni ocima.
      // Radek uz stejne roste podle hercu (12. 9. 2026), takze zalomeny nazev
      // nic noveho nerozhodi.
      //
      // NAZEV DRZI STRED BUNKY (zadani 18. 9. 2026: „nazev projektu v prehledu
      // bych drzel vzdy uprostred toho pole, ted je nahore vuci dalsimu textu
      // na radku"). Puvodni items-start posazovalo nazev k hornimu okraji, aby
      // ikona sedela u prvniho radku dvouradkoveho nazvu - jenze od chvile,
      // kdy je pod ikonou typu jeste pruh licenci, je ten sloupec vyssi a nazev
      // vyjel nahoru proti datu a stavu vedle. items-center to srovna zpatky
      // do jedne linie s ostatnimi sloupci.
      return (
        <span className="flex items-center gap-2.5 min-w-0 max-w-full py-2" title={p.name}>
          {/* Projekt bez ikony si misto ni nechava prazdno (zadani 12. 9.
              2026: „projekty, ktere nemaji ikony, by se mely spise zarovnat
              nazvem, ne podle te ikony") - nazvy tak stoji v jedne linii. */}
          {/* Ikona typu a pod ní ikonky licencí (zadání 18. 9. 2026). Sloupec
              má pevnou šířku, aby názvy projektů stály v jedné linii i tam,
              kde licence nejsou. */}
          <span className="shrink-0 w-[34px] flex flex-col items-center gap-[3px]">
            <IkonaTypu klic={p.meta?.ikonaTypu} typProjektu={p.meta?.projectType} mezeraKdyzNeni jazyk={jazyk} />
            {/* Jak daleko je přeposlech (upřesnění 25. 9. 2026: „jako malou
                ikonu u typu projektu, co je před názvem") - oranžová, když
                se zapisují chyby, zelená, když je přeposlechnuto. */}
            {/* Klik ukáže náhled přeposlechu (25. 9. 2026, upraveno 26. 9.). */}
            {/* Obal jen tam, kde odznak opravdu je - jinak by na řádku
                zůstal prázdný klikatelný kousek plochy (26. 9. 2026). */}
            {/* NA TELEFONU SE IKONKY NEVYKRESLUJÍ (zadání 6. 10. 2026: „stejně
                tak ty ikony nabídky, faktury atd. a poslech v audiotaggeru").
                V úzkém řádku se lepily přes datum a nikdo na ně stejně
                prstem netrefí. */}
            {maOdznakPreposlechu(p.meta?.preposlech) ? (
              <span className="hidden sm:block">
                <NahledIkony
                  odkaz={`/projekty/${p.id}?zalozka=preposlech`}
                  druh="PREPOSLECH"
                  id={String(p.id)}
                  popis={prelozit(jazyk, 'prehledProjektu.nahledPreposlechu')}
                >
                  <OdznakPreposlechu stav={p.meta?.preposlech} jazyk={jazyk} />
                </NahledIkony>
              </span>
            ) : null}
            {(p.meta?.licence ?? []).length > 0 && (
              <span className="flex items-center justify-center gap-[2px] flex-wrap leading-none">
                {(p.meta?.licence ?? []).map((l) => (
                  <span
                    key={l.nazev}
                    title={`Licence: ${l.nazev}`}
                    className={`grid place-items-center w-[13px] h-[13px] rounded-full ${tridaBarvyIkony(l.ikona)}`}
                  >
                    {l.ikona ? <KresbaIkony klic={l.ikona} velikost={9} /> : null}
                  </span>
                ))}
              </span>
            )}
          </span>
          {/* break-words: nazev bez mezer (dlouhy jednoslovny titul) se jinak
              nezalomi vubec a vytekl by z bunky. */}
          {/* NÁZEV A KOLEČKO SÉRIE JSOU JEDEN TEXTOVÝ BLOK (oprava 14. 10.
              2026: „na mobilu to zasahuje do data“). Když bylo kolečko
              samostatnou položkou flexu, postavilo se za celý zalomený název
              a na úzkém displeji vyteklo z buňky přes datum. Takhle teče za
              posledním slovem a v nouzi se zalomí s ním. */}
          <span className="min-w-0 break-words leading-snug">
            <Link
              href={`/projekty/${p.id}`}
              className="text-ink hover:text-brand-purple no-underline whitespace-normal break-words leading-snug"
            >
              {p.name}
            </Link>
            {/* Série jako kolečko hned za názvem (14. 10. 2026) - viz
                components/OdznakSerie.tsx. */}
            {p.serie && (
              <OdznakSerie
                serie={p.serie}
                dil={p.serieDil ?? null}
                aktivniId={p.id}
              />
            )}
            {/* Termíny natáčení (15. 10. 2026) - viz components/OdznakFrekvenci.tsx.
                Je ve stejném textovém bloku jako název a kolečko série, aby
                na úzkém displeji tekla za posledním slovem a nevylezla přes
                sousední sloupec. */}
            {p.meta?.frekvence && (
              <OdznakFrekvenci
                caflouProjectId={String(p.id)}
                prvni={p.meta.frekvence.prvni}
                zacatek={p.meta.frekvence.zacatek}
                pocet={p.meta.frekvence.pocet}
              />
            )}
          </span>
          {/* Na telefonu se značky dokladů nevykreslují (6. 10. 2026) - viz výš. */}
          <span className="hidden sm:inline-flex items-center gap-2.5">
            {/* Nabídka u reklamy - hodiny / fajfka / křížek (23. 9. 2026). */}
            {p.meta?.nabidka ? <ZnackaNabidky stav={p.meta.nabidka} velikost={15} jazyk={jazyk} /> : null}
            {/* Nabídka / faktura u zakázky (25. 9. 2026) - jen pro ty dva. */}
            <ZnackyDokladu doklady={p.meta?.doklady} velikost={15} dvojklik jazyk={jazyk} />
          </span>
        </span>
      );
    case 'companyName':
      // Cela firma v bublince - i po rozsireni sloupce se najde nazev, ktery
      // se nevejde, a „Albatros Me…" sam o sobe nic nerika.
      return p.companyName ? (
        <span className="block truncate" title={p.companyName}>
          {p.companyName}
        </span>
      ) : (
        ''
      );
    case 'statusName':
      // Stav jde prehodit rovnou v seznamu (zadani 10. 9. 2026) - kdo na to
      // nema pravo, vidi jen odznak.
      return muzeMenit ? (
        <StavProjektuSelect
          caflouProjectId={String(p.id)}
          stav={p.statusName}
          dokonceny={p.finished}
          jeReklama={p.meta?.reklamniFirma === true}
        />
      ) : (
        <StatusPill finished={p.finished} statusName={p.statusName} jazyk={jazyk} />
      );
    case 'priority': {
      const hodnota = p.priority ?? p.meta?.priority ?? null;
      const odznak = <PriorityPill priority={hodnota} />;
      // Klepe se rovnou do sloupecku - zadne rozbalovatko se slovy
      // (upresneni 18. 9. 2026). Viz UpravitelnaBunka.tsx.
      return muzeMenit ? (
        <UpravitelnaPriorita caflouProjectId={id} priorita={hodnota} />
      ) : (
        odznak
      );
    }
    case 'projectType':
      return projectTypeLabel(p.meta?.projectType) ?? '—';
    case 'managerName': {
      // Fotka vedle jmena, stejne jako v horni liste (zadani 9. 9. 2026).
      const jmeno = p.meta?.managerName;
      const obsah = jmeno ? (
        <span className="inline-flex items-center gap-2 min-w-0 max-w-full">
          <AvatarManazera jmeno={jmeno} photoUrl={p.meta?.managerPhotoUrl ?? null} />
          <span className="truncate">{jmeno}</span>
        </span>
      ) : (
        <span className="text-muted">—</span>
      );
      return muzeMenit ? (
        <UpravitelnyVyber
          caflouProjectId={id}
          pole="managerUserId"
          hodnota={p.meta?.managerUserId ?? ''}
          moznosti={manazeri.map((m) => ({ hodnota: m.id, popisek: m.label }))}
          prazdnyPopisek={prelozit(jazyk, 'obecne.nevybrano')}
          deti={obsah}
        />
      ) : (
        obsah
      );
    }
    case 'narrator': {
      // Herec je bublina, ale v prehledu se NEEDITUJE (zadani 10. 9. 2026:
      // "ten krizek v prehledu je nebezpecny, herce bych editoval jen
      // v detailu"). Odebrat herce jednim kliknutim pri projizdeni seznamu
      // je moc snadne a nic se u toho neptá.
      //
      // Bublina ma jen ten, kdo ma prirazeny ucet. Jmeno z Caflou je porad
      // jen text, na kterem nic nestoji - proto zustava sede a bez bubliny.
      // Hercu muze byt vic (zadani 10. 9. 2026) - jdou pod sebe, kazdy ve sve
      // bubline. Kdyz zadny prirazeny ucet neni, zbyva jmeno z Caflou: jen
      // sedy text, na kterem nic nestoji.
      if (p.meta?.herci?.length) {
        // HERCI POD SEBOU, RADEK SE ZVYSI (zadani 12. 9. 2026). Drive tu byla
        // jen prvni bublina a za ni „+2" - jmeno se do ni neveslo a urizlo se
        // uprostred. Viz HerciBunka.tsx.
        return <HerciBunka herci={p.meta.herci} />;
      }
      if (!p.narrator) return '—';
      // BLOCK A TRUNCATE, ne whitespace-nowrap (oprava 13. 9. 2026: „ten
      // prehled ale vypada hrozne"). U projektu s vic herci z Caflou je to
      // jeden dlouhy retezec jmen oddelenych carkou; nowrap ho nechal vytect
      // z bunky a prejel pres Pocet NS, KZ i manazera. Cele jmeno zustava
      // v bublinkove napovede.
      return (
        <span
          className="block truncate text-muted"
          title={prelozitS(jazyk, 'projekty.herecBezUctu', { jmeno: p.narrator })}
        >
          {p.narrator}
        </span>
      );
    }
    case 'pageCount':
      return p.pageCount ?? '—';
    case 'endDate':
      return (
        <TerminDokonceni
          datum={p.endDate}
          hotovo={p.finished}
          statusName={p.statusName}
          // Konflikt s datem vydání křičí i tady (30. 11. 2026) - tohle je
          // hlavní přehled, ve kterém si toho má člověk všimnout.
          vydani={p.releaseDate}
          jazyk={jazyk}
          obsah={
            muzeMenit ? (
              <UpravitelneDatum
                caflouProjectId={id}
                pole="endDate"
                hodnota={proInput(p.endDate)}
                popisek={formatDate(p.endDate, jazyk)}
              />
            ) : undefined
          }
        />
      );
    case 'releaseDate':
      return muzeMenit ? (
        <UpravitelneDatum
          caflouProjectId={id}
          pole="releaseDate"
          hodnota={proInput(p.releaseDate)}
          popisek={formatDate(p.releaseDate, jazyk)}
        />
      ) : (
        formatDate(p.releaseDate, jazyk)
      );
    case 'driveUrl':
      // Jen tlacitko, adresa se neukazuje - v tabulce by rozhodila sirku
      // sloupcu (zadani 10. 9. 2026).
      return p.meta?.driveUrl ? (
        <OdkazTlacitko url={p.meta.driveUrl} popisek={prelozit(jazyk, 'projekty.sl.slozka')} varianta="ikona" />
      ) : (
        <span className="text-muted">—</span>
      );
    default:
      return null;
  }
}

/** Třída buňky podle sloupce - čísla doprava, data bez zalomení. */
/**
 * ŠÍŘKY SLOUPCŮ JSOU POMĚRY, NE PIXELY (zadání 12. 9. 2026: „ať se jednou pro
 * vždy neobjeví na tom přehledu projektů posuvníky, to je špatně, vymysli,
 * jak to tam vejde").
 *
 * Tabulka běží v režimu `table-fixed` a každý sloupec dostane procento
 * z toho, co je zrovna k dispozici. Součet je vždycky 100 %, takže tabulka
 * nemůže přetéct — ať je okno jakkoliv široké a ať si kdo chce zapne jakékoliv
 * sloupce. Dřív měly sloupce pevné pixely a stačilo pár zapnutých navíc, aby
 * se seznam začal posouvat do stran.
 *
 * Čísla jsou VÁHY, ne procenta: přepočítají se podle toho, které sloupce jsou
 * zrovna vidět. Název dostal nejvíc — ten se má vejít celý.
 */
const VAHA_SLOUPCE: Record<string, number> = {
  name: 24,
  // „Dokonceno - ke schvaleni" je nejdelsi stav a ma se vejit cely
  // (oprava 12. 9. 2026). Odsud se sirka nebere.
  statusName: 21,
  narrator: 16,
  managerName: 11,
  /**
   * FIRMA SE MA PRECIST CELA (zadani 13. 9. 2026: „jeste chci, at je videt
   * firma"). Pri vaze 10 z ni zbyvalo „AUDIOTEKA…" a „Albatros Me…", coz
   * neni informace. Sirka se vzala tam, kde byla rezerva: datum a priorita
   * maji obsah pevne delky a zbytecne siroke sloupce, nazev projektu ustoupil
   * jen o kousek.
   */
  companyName: 16,
  /**
   * ZVÝRAZNĚNÝ TERMÍN POTŘEBUJE VÍC MÍSTA (oprava 18. 9. 2026: „Karolína má
   * problém u termínů, má to useknuté"). Blížící se termín je o dva body
   * větší a nese za sebou horní index („11. 9. 2026 −2"), takže se do šířky
   * počítané na obyčejné datum přestal vejít. Bere se z data vydání, které
   * zvýraznění nemá.
   */
  endDate: 12,
  /**
   * Datum vydání se v klientském přehledu usekávalo na „30. 9. 20…"
   * (oprava 1. 10. 2026) - při váze 7 se do buňky celé datum nevešlo.
   */
  releaseDate: 9,
  // Od 18. 9. 2026 je tu ikona, ne slovo - sloupec uz nemusi byt siroky.
  priority: 4,
  projectType: 8,
  pageCount: 6,
  /**
   * Progres natáčení - válec s procenty (19. 9. 2026). Zvětšeno 1. 10. 2026:
   * při váze 13 se válec s číslem do buňky nevešel a kreslil se přes
   * sousední sloupec.
   */
  progres: 15,
  /**
   * Natáčecí plán u klienta (30. 9. 2026) - tlačítko s počtem termínů.
   * Popisek „Zobrazit termíny" je dlouhý; při váze 11 z buňky vylézal
   * a překrýval progres (oprava 1. 10. 2026).
   */
  terminy: 15,
  // Kdo ze zakaznikovy firmy zakazku vede (24. 9. 2026) - vejde se jmeno
  // i prijmeni, jinak by z „Radka Kopecká" zbylo „Radka K…".
  kontakt: 14,
  driveUrl: 4,
  /**
   * Klientsky prehled ma sloupec navic, ktery nese TLACITKO, ne text - kdyz
   * dostal sirku jako ikonka Disku, tlacitko z bunky vylezlo a rozsirilo
   * stranku (zadani 12. 9. 2026).
   */
  rodnyList: 10,
  /**
   * Fajfka nebo krizek. Sirka je podle popisku v hlavicce, ktery ma zustat
   * na jednom radku (zadani 12. 9. 2026).
   */
  kPreposlechu: 11,
  /** „3 z 24" nebo „Dokonceno". */
  preposlechnuto: 11,
  /**
   * V klientskem prehledu se sloupec od 12. 9. 2026 jmenuje „NS" - dlouhe
   * „Normostrany" si bralo sirku, kterou potrebuji nazvy knih a herci.
   */
  pageCountSirsi: 7,
  /** Tlacitko „Schvalit" nebo datum schvaleni (zadani 18. 9. 2026). */
  schvaleni: 10,
};

/**
 * Váhy sloupců na telefonu. Datum má pevnou délku a musí se vejít celé,
 * název se zalamuje, takže si vystačí s menším podílem než na počítači.
 */
const VAHY_NA_TELEFONU: Record<string, number> = { name: 42, endDate: 26, statusName: 32 };

export function sirkySloupcu(klice: string[], prebiti?: Record<string, number>): string[] {
  // Prebiti je kvuli telefonu: pri trech sloupcich davaji bezne vahy datu
  // sotva 15 % sirky a „14. 8. 2026" se do toho nevejde (zadani 14. 9. 2026).
  const vahy = klice.map((k) => prebiti?.[k] ?? VAHA_SLOUPCE[k] ?? 12);
  const soucet = vahy.reduce((a, b) => a + b, 0) || 1;
  return vahy.map((v) => `${((v / soucet) * 100).toFixed(3)}%`);
}

/**
 * KAŽDÁ BUŇKA JE NA JEDEN ŘÁDEK (zadání 12. 9. 2026: „hrozně nám tam lítají
 * řádky, prosím srovnat"). Co se nevejde, se ořízne třemi tečkami a celé je
 * v bublinkové nápovědě. Řádky tak mají všechny stejnou výšku a seznam se dá
 * projíždět očima.
 */
const TRIDA_BUNKY: Record<string, string> = {
  // Nazev se NEOREZAVA - zalamuje se na dalsi radek (zadani 13. 9. 2026).
  // Odsazeni shora/zdola si nese obsah bunky, aby dvouradkovy nazev nesedel
  // natesno na okraji radku.
  name: 'px-3 py-0 font-heading font-semibold text-[13px] align-middle',
  companyName: 'px-3 py-0 text-[13px] font-heading text-muted truncate',
  statusName: 'px-3 py-0 truncate',
  // Bez `truncate`: bunka uz neobsahuje text, jen tri sloupecky - a
  // overflow:hidden by u nich orezaval tlacitka (18. 9. 2026).
  priority: 'px-2 py-0 text-[13px] font-heading',
  // Typ projektu ani manazer se v prehledu uz nevykresluji (zadani
  // 13. 9. 2026) - tridy tu zustavaji, aby vraceni sloupce bylo na jeden
  // radek v columnLabels.
  projectType: 'px-3 py-0 text-[13px] font-heading text-muted truncate',
  managerName: 'px-3 py-0 text-[13px] font-heading text-muted truncate',
  // Herci nejsou na jeden radek - jdou pod sebe a radek se o to zvysi
  // (zadani 12. 9. 2026: „hlavne nesmi byt nic useknute"). Sirku hlida
  // table-fixed a procenta ve <col>, takze orezani resi truncate primo na
  // obsahu bunky - viz vetev 'narrator' v ObsahBunky.
  narrator: 'px-3 py-0 text-[13px] font-heading text-muted align-middle',
  pageCount: 'px-2 py-0 text-[13px] font-heading text-muted tabular-nums text-right whitespace-nowrap',
  /**
   * DATUM SE NEOŘEZÁVÁ (oprava 18. 9. 2026). `truncate` s sebou nese
   * `overflow: hidden` - a do téhle buňky se při úpravě vejíždí políčko
   * s kalendářem široké 9,5 rem. Ořez z něj ukrajoval pravou půlku, takže se
   * datum upravovalo poslepu. Datum má pevnou délku, takže se nemá co
   * useknout; ať radši přeteče, než aby zmizelo.
   */
  endDate: 'px-2 py-0 text-[13px] font-heading text-muted tabular-nums whitespace-nowrap',
  releaseDate: 'px-2 py-0 text-[13px] font-heading text-muted tabular-nums whitespace-nowrap',
  driveUrl: 'px-2 py-0 whitespace-nowrap',
};

/**
 * Jedna výška pro všechny řádky - kvůli tomu to celé je. U tabulky se `height`
 * chová jako MINIMUM, takže řádek s několika herci se o ně zvýší (zadání
 * 12. 9. 2026: „roztáhne se celý řádek projektu vertikálně") a zbytek seznamu
 * zůstává srovnaný na 52 px.
 */
// Radky jsou od 13. 9. 2026 nizsi spolu s mensim pismem („pojdme to mozna
// lehce zmensit cele pismo"). Porad je to MINIMUM - radek s vic herci se
// o ne zvysi, jak se zavedlo 12. 9. 2026.
const TRIDA_RADKU = 'h-[44px] border-t border-line hover:bg-surfaceSoft';

const ZAROVNANI_VPRAVO = new Set(['pageCount']);

/**
 * Který sloupec se zrovna přetahuje. Obyčejná proměnná schválně: přetahování
 * probíhá vždycky jen jedno a useRef by z tohohle souboru udělal klientský
 * modul - a ten se importuje i ze serverových stránek.
 */
let taheny: number | null = null;

/** Úchyt na přetahování - šest teček, ať je jasné, za co se sloupec bere. */
function Uchyt() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

/**
 * Hlavicka sloupce. Bezne se na ni da kliknout a seradit podle ni; v rezimu
 * uprav (tri tecky ve fialove liste, zadani 8. 9. 2026, rozsireno 9. 9. 2026)
 * se z ni stane pole s nazvem, da se pretahnout jinam a krizkem odebrat -
 * uplne stejne jako odkazy v horni liste portalu.
 */
function SortableHeader({
  sloupec,
  index,
  sort,
  onSort,
  editing,
  muzePrejmenovat = true,
  onLabelChange,
  onMove,
  onHide,
  jazyk = 'cs',
}: {
  sloupec: ColumnSetting;
  index: number;
  /** Jazyk propem, ne hookem - tabulku skládá i server (pravidlo 8). */
  jazyk?: Jazyk;
  sort: ProjectSort;
  onSort: (key: ProjectSortKey) => void;
  editing?: boolean;
  /**
   * Přejmenovat smí jen Žůžo-labůžo - názvy jsou společné. Ostatní v režimu
   * úprav jen přetahují a odebírají (zadání 19. 9. 2026).
   */
  muzePrejmenovat?: boolean;
  onLabelChange?: (key: string, label: string) => void;
  onMove?: (from: number, to: number) => void;
  onHide?: (key: string) => void;
}) {
  const vpravo = ZAROVNANI_VPRAVO.has(sloupec.key);
  // Sloupec, podle ktereho je tabulka serazena, se zvyraznuje podle toho, na
  // cem lezi (zadani 9. 9. 2026):
  //   - tmavy pruh (Doklady, Ceniky, Uzivatele) -> svetle fialova, at to
  //     tolik nerve,
  //   - fialovy pruh (tahle tabulka) -> ZELENA. Fialova na fialove proste
  //     neni videt, zkouseli jsme to.
  const active = sort.key === (sloupec.key as ProjectSortKey);

  if (editing) {
    return (
      <th
        className="px-2 py-2.5 whitespace-nowrap"
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => {
          const from = taheny;
          taheny = null;
          if (from !== null && from !== index) onMove?.(from, index);
        }}
      >
        {/* Cely obdelnicek se chyti a presune (zprava uzivatele 9. 9. 2026:
            "normalne bych ten obdelnicek chytil a presunul"). Uchyt uz neni
            porad na ocich - zelena ikonka se ukaze az po najeti mysi, takze
            v klidu je hlavicka cista.

            Krizek se z tazeni vyjima (draggable={false} a zastaveni
            mousedown), jinak by se pri chyceni za nej zase presouvalo -
            presne to uzivateli vadilo drive. */}
        <span
          draggable
          onDragStart={() => {
            taheny = index;
          }}
          onDragEnd={() => {
            taheny = null;
          }}
          title={prelozit(jazyk, 'prehledProjektu.pretazenimPoradi')}
          className="group inline-flex items-center gap-1.5 rounded-lg border border-dashed border-white/60 bg-white/10 px-1.5 py-1 cursor-grab active:cursor-grabbing hover:bg-white/20 hover:border-white transition-colors"
        >
          <span
            aria-hidden="true"
            className="text-brand-green opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
          >
            <Uchyt />
          </span>
          {!muzePrejmenovat ? (
            <span
              className={`min-w-[60px] px-1 py-0.5 font-heading text-xs text-white ${vpravo ? 'text-right' : ''}`}
            >
              {sloupec.label}
            </span>
          ) : (
          <input
            value={sloupec.label}
            onChange={(e) => onLabelChange?.(sloupec.key, e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            draggable={false}
            aria-label={prelozitS(jazyk, 'projekty.sl.nazevSloupce', { nazev: sloupec.label })}
            className={`w-full min-w-[100px] bg-transparent px-1 py-0.5 font-heading text-xs text-white placeholder-white/50 outline-none ${
              vpravo ? 'text-right' : ''
            }`}
          />
          )}
          <button
            type="button"
            draggable={false}
            onMouseDown={(e) => e.stopPropagation()}
            onDragStart={(e) => e.preventDefault()}
            onClick={() => onHide?.(sloupec.key)}
            title={prelozitS(jazyk, 'projekty.sl.odebrat', { nazev: sloupec.label })}
            aria-label={prelozitS(jazyk, 'projekty.sl.odebrat', { nazev: sloupec.label })}
            className="w-4 h-4 shrink-0 rounded-full bg-white/90 text-brand-purpleDeep text-[10px] font-bold leading-none flex items-center justify-center hover:bg-white"
          >
            ×
          </button>
        </span>
      </th>
    );
  }

  // Nazev sloupce se radeji ZALOMI na dva radky, nez aby z „Manazer projektu"
  // zbylo „Manazer proje..." (zadani 12. 9. 2026). Hlavicka je jedna, takze
  // o radek vyssi lista nikomu nevadi - vyska radku v tele zustava stejna.
  return (
    <th className={`px-3 py-3 align-bottom ${vpravo ? 'text-right' : 'text-left'}`}>
      <button
        type="button"
        onClick={() => onSort(sloupec.key as ProjectSortKey)}
        title={prelozitS(jazyk, 'projekty.sl.seraditPodle', { nazev: sloupec.label })}
        className={`inline-flex items-end gap-1.5 max-w-full text-left font-heading text-xs leading-tight transition-colors hover:text-brand-green ${
          active ? 'text-brand-green' : 'text-white/85'
        } ${vpravo ? 'flex-row-reverse text-right' : ''}`}
      >
        <span className="min-w-0">{sloupec.label}</span>
        {active && <SortArrow dir={sort.dir} />}
      </button>
    </th>
  );
}

/**
 * Fotka manazera v tabulce projektu (zadani 9. 9. 2026: "ta fotka by se mela
 * objevit i u jmena manazera v projektech").
 *
 * Kdyz fotka chybi, ukazi se iniciály - stejne jako v horni liste a v chatu.
 * Chybu nacteni obrazku tady neresime jako v chatu: tenhle soubor je
 * i serverovy, takze v nem nesmi byt stav (useState). Rozbity obrazek by
 * prohlizec ukazal jako prazdne kolecko, coz je prijatelne.
 */
/**
 * „K PŘEPOSLECHU" (zadání 12. 9. 2026: „bude tam buď zelená fajfka nebo
 * červený křížek, podle toho, jestli se už přidal první záznam
 * v AudioTaggeru").
 *
 * Fajfka znamená, že v AudioTaggeru jsou nahrávky — tedy je co poslouchat.
 * Počet stop se bere z posledního otevření AudioTaggeru, ne z Disku: padesát
 * projektů by jinak znamenalo padesát dotazů do Google API při každém
 * otevření přehledu.
 */
function BunkaPreposlechu({
  stav,
  odkaz,
  jazyk,
}: {
  stav?: { stop: number; poslechnuto: number; hotovo: boolean; procent?: number | null };
  odkaz?: string;
  jazyk: Jazyk;
}) {
  const pripraveno = (stav?.stop ?? 0) > 0;

  /**
   * MÍSTO FAJFKY PROKLIK (zadání 14. 9. 2026: „mohlo by to být vlastně v poli
   * Přeposlech, objevit se místo té zelené fajfky").
   *
   * Zelená fajfka říkala „je co poslouchat" a tím to skončilo — klient pak
   * odkaz hledal ve starém mailu. Když odkaz existuje, je z toho rovnou dveře
   * do AudioTaggeru; fajfka zůstává jen tam, kde odkaz ještě nikdo nevyrobil.
   *
   * Odkaz je TENTÝŽ token, který chodí v mailu o prvních tracích - nic se
   * nezpřístupňuje navíc a „Vygenerovat nový" u projektu ho zhasne i tady.
   */
  if (pripraveno && odkaz) {
    return (
      <td className="px-4 py-2 whitespace-nowrap">
        <span className="flex flex-col items-start gap-1">
        <a
          href={odkaz}
          target="_blank"
          rel="noreferrer"
          title={prelozitS(jazyk, 'projekty.otevritTagger', { stop: stav?.stop ?? 0 })}
          className="inline-flex items-center gap-1.5 text-xs font-heading font-semibold px-2.5 py-1 rounded-pill border border-brand-purple/40 bg-brand-purple/10 text-brand-purple no-underline hover:bg-brand-purple/20 transition-colors"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
            <path d="M3 12v-1a9 9 0 0 1 18 0v1" />
            <rect x="2.5" y="12" width="5" height="7" rx="2" />
            <rect x="16.5" y="12" width="5" height="7" rx="2" />
          </svg>
          {prelozit(jazyk, 'projekty.poslechnout')}
        </a>
        <PostupPreposlechu stav={stav} jazyk={jazyk} />
        </span>
      </td>
    );
  }

  return (
    <td className="px-4 py-0 whitespace-nowrap">
      <span
        title={
          pripraveno
            ? prelozitS(jazyk, 'projekty.nahravkyNachystane', { stop: stav?.stop ?? 0 })
            : prelozit(jazyk, 'projekty.nahravkyNejsou')
        }
        className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${
          pripraveno ? 'bg-brand-green/15 text-status-done' : 'bg-dangerTint text-danger'
        }`}
      >
        {pripraveno ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
            <path d="M5 13l4.5 4.5L19 7" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="w-3.5 h-3.5" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        )}
        <span className="sr-only">
          {pripraveno
            ? prelozit(jazyk, 'projekty.pripravenoKPreposlechu')
            : prelozit(jazyk, 'projekty.neniCoPoslouchat')}
        </span>
      </span>
    </td>
  );
}

/**
 * KAM POSLECH DOŠEL (zadání 12. 9. 2026: „tam bude počet tracků a kolik je
 * z nich přeposlechnuto, třeba 3 z 24. A když se přeposlech dokončí, rozsvítí
 * se tam Dokončeno").
 *
 * Od 1. 10. 2026 to není vlastní sloupec („dal bych pryč pole Přeposlechnuto"),
 * ale druhý řádek pod odkazem do AudioTaggeru - patří to k sobě a dva sloupce
 * na jednu věc braly místo, které potřebují doklady.
 *
 * Stopa se počítá, až když ji někdo doposlechl do konce — viz
 * /api/projekty/[id]/preposlech/stopa.
 */
function PostupPreposlechu({
  stav,
  jazyk,
}: {
  stav?: { stop: number; poslechnuto: number; hotovo: boolean; procent?: number | null };
  jazyk: Jazyk;
}) {
  if (stav?.hotovo) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-heading font-semibold px-2 py-0.5 rounded-pill bg-brand-green text-onAccent">
        {prelozit(jazyk, 'projekty.hotovo')}
      </span>
    );
  }
  if (!stav || stav.stop === 0) return null;
  // Od 21. 9. 2026 hlavne PROCENTO podle stran PDF - stopy chodi po
  // kouscich, takze „3 z 5" o cele knize nic nerekne. Stopy zustavaji
  // v bublince.
  if (stav.procent !== null && stav.procent !== undefined) {
    return (
      <span
        className="inline-flex items-center gap-2 text-xs font-heading text-muted"
        title={prelozitS(jazyk, 'projekty.doposlechnuteStopy', {
          hotovo: stav.poslechnuto,
          celkem: stav.stop,
        })}
      >
        <span className="w-12 h-1.5 rounded-full bg-field border border-line overflow-hidden" aria-hidden="true">
          <span className="block h-full bg-brand-green" style={{ width: `${stav.procent}%` }} />
        </span>
        <span className={`tabular-nums ${stav.procent > 0 ? 'text-ink font-semibold' : ''}`}>{stav.procent} %</span>
      </span>
    );
  }
  return (
    <span className="text-xs font-heading text-muted tabular-nums">
      <span className={stav.poslechnuto > 0 ? 'text-ink font-semibold' : ''}>{stav.poslechnuto}</span>{' '}
      {prelozit(jazyk, 'obecne.z')} {stav.stop}
    </span>
  );
}

function AvatarManazera({ jmeno, photoUrl }: { jmeno: string; photoUrl: string | null }) {
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={photoUrl}
        alt=""
        className="w-6 h-6 rounded-full object-cover shrink-0 border border-line bg-field"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="w-6 h-6 rounded-full shrink-0 bg-brand-purple/15 text-brand-purpleDark text-[10px] font-heading font-bold flex items-center justify-center"
    >
      {initials(jmeno)}
    </span>
  );
}

export function InternalProjectsTable({
  projects,
  emptyText,
  sort,
  onSort,
  columns,
  editing,
  canEditColumns,
  canRenameColumns = true,
  onStartEditing,
  onLabelChange,
  onMoveColumn,
  onHideColumn,
  canEditStatus = false,
  manazeri = [],
  uzke = false,
  jazyk = 'cs',
}: {
  projects: InternalProject[];
  /** Jazyk propem, ne hookem - tabulku skládá i server (pravidlo 8). */
  jazyk?: Jazyk;
  emptyText: string;
  /**
   * Telefon: tri sloupce a zadna minimalni sirka, takze se tabulka vejde
   * bez posouvani do stran (zadani 14. 9. 2026). Sirky se pri tom pocitaji
   * z vlastnich vah - bezne by datu zbylo 15 %.
   */
  uzke?: boolean;
  sort: ProjectSort;
  onSort: (key: ProjectSortKey) => void;
  /** Viditelné sloupce v pořadí - výchozí přepsané tím, co si Žůžo-labůžo nastavilo. */
  columns: ColumnSetting[];
  editing?: boolean;
  /** Přehazovat stav smí Produkce a Žůžo-labůžo (zadání 10. 9. 2026). */
  canEditStatus?: boolean;
  /** Manazeri do rozbalovaciho seznamu primo v prehledu (zadani 10. 9. 2026). */
  manazeri?: { id: string; label: string }[];
  /** Upravovat sloupce smí jen Žůžo-labůžo. */
  canEditColumns?: boolean;
  /** Přejmenovat sloupce smí jen Žůžo-labůžo (viz SortableHeader). */
  canRenameColumns?: boolean;
  onStartEditing?: () => void;
  onLabelChange?: (key: string, label: string) => void;
  onMoveColumn?: (from: number, to: number) => void;
  onHideColumn?: (key: string) => void;
}) {
  const sloupcuCelkem = columns.length + (canEditColumns ? 1 : 0);

  return (
    <div className="bg-surface rounded-card border border-line overflow-hidden shadow-sm">
      {/* ŽÁDNÉ POSUVNÍKY DO STRAN (zadání 12. 9. 2026). Tabulka je
          `table-fixed` a sloupce mají procenta, takže se vejde vždycky - ať je
          okno jakkoliv široké a ať je zapnutých sloupců kolik chce. Co se do
          sloupce nevejde, se ořízne třemi tečkami a celé je v nápovědě.
          Posouvání zbývá jen pro opravdu úzká okna, kde by se dál zmenšovat
          nedalo. */}
      <div className="overflow-x-auto [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-field [&::-webkit-scrollbar-thumb]:bg-line [&::-webkit-scrollbar-thumb]:rounded-full">
        <table className={`w-full table-fixed border-collapse ${uzke ? '' : 'min-w-[620px]'}`}>
          <colgroup>
            {sirkySloupcu(columns.map((c) => c.key), uzke ? VAHY_NA_TELEFONU : undefined).map((sirka, i) => (
              <col key={columns[i].key} style={{ width: sirka }} />
            ))}
            {canEditColumns && <col style={{ width: '44px' }} />}
          </colgroup>
          <thead>
            <tr className="bg-brand-purple text-white font-heading text-[11px]">
              {columns.map((sloupec, index) => (
                <SortableHeader
                  key={sloupec.key}
                  sloupec={sloupec}
                  index={index}
                  sort={sort}
                  onSort={onSort}
                  editing={editing}
                  muzePrejmenovat={canRenameColumns}
                  onLabelChange={onLabelChange}
                  onMove={onMoveColumn}
                  onHide={onHideColumn}
                  jazyk={jazyk}
                />
              ))}
              {/* Tri tecky primo ve fialove liste (zadani 9. 9. 2026) - stejne
                  misto jako u horni listy portalu.

                  Tlacitko se drive schovavalo za pravy okraj tabulky. Chvili
                  bylo reseni prilepit celou bunku k okraji (sticky), ale to
                  delalo pruh pres cele telo tabulky a lezlo to pres zaobleny
                  roh karty (zprava uzivatele 9. 9. 2026: "zasahuje do spodni
                  casti a tabulky jdou za roh"). Sirka obsahu se proto misto
                  toho zvetsila v layoutu tak, aby se tabulka vesla cela. */}
              {canEditColumns && (
                <th className="px-2 py-2.5 text-right whitespace-nowrap w-px">
                  {editing ? null : (
                    <button
                      type="button"
                      onClick={onStartEditing}
                      title={prelozit(jazyk, 'prehledProjektu.upravitSloupce')}
                      aria-label={prelozit(jazyk, 'prehledProjektu.upravitSloupce')}
                      className="w-7 h-7 rounded-full text-brand-green hover:bg-white/15 inline-flex flex-col items-center justify-center gap-[3px] transition-colors"
                    >
                      <span className="w-[3px] h-[3px] rounded-full bg-current" />
                      <span className="w-[3px] h-[3px] rounded-full bg-current" />
                      <span className="w-[3px] h-[3px] rounded-full bg-current" />
                    </button>
                  )}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {projects.length === 0 && (
              <tr>
                <td colSpan={sloupcuCelkem} className="px-4 py-8 text-center text-muted text-sm font-body">
                  {emptyText}
                </td>
              </tr>
            )}
            {projects.map((p) => (
              <tr key={p.id} className={TRIDA_RADKU}>
                {columns.map((sloupec) => (
                  <td
                    key={sloupec.key}
                    className={TRIDA_BUNKY[sloupec.key] ?? 'px-3 py-0 text-sm font-heading truncate'}
                  >
                    {bunkaSloupce(p, sloupec.key, canEditStatus, manazeri, jazyk, projects)}
                  </td>
                ))}
                {canEditColumns && <td />}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
