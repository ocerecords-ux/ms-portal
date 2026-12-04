'use client';

import { TlacitkoRozdeleni } from './RozdeleneOkno';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';
import { isExternalHref, type NavItem } from '@/lib/menu';
import { initials } from '@/lib/chat';
import { NotificationBell } from './NotificationBell';
import { ThemeToggle } from './ThemeToggle';
import { PrepinacJazyka } from './PrepinacJazyka';
import { ZpetnaVazba } from './ZpetnaVazba';
import { useJazyk, usePreklad } from './JazykProvider';
import { nazevOdkazu } from '@/lib/jazyk';
import { IkonaListy } from '@/lib/ikonyListy';
import { useZarizeni } from '@/lib/useZarizeni';

/**
 * Horní fialová lišta. Odkazy si upravuje přímo tady každý sám - tři tečky
 * vpravo a lišta se dá rovnou přetahovat, mazat i doplňovat, jako na ploše
 * iPhonu (zadani 8. 9. 2026).
 *
 * Lišta patří KONKRÉTNÍMU UŽIVATELI (zadani 8. 9. 2026: "když jsem si dal
 * pryč výkazy, zmizelo to i u zvukařů"). Nikomu jinému se nemění.
 *
 * Kdo co může mít v liště se nenastavuje - řídí se to právy ke stránce
 * (lib/menu.ts > PAGE_ACCESS); nabídka pod "+" proto obsahuje jen stránky,
 * na které uživatel opravdu smí.
 */
/**
 * NAMRZLÉ SKLO NA LIŠTĚ (vánoční mód, vybraná varianta 27. 11. 2026).
 * Pár ledových krystalků, jako když namrzne okno - skoro průhledných, bez
 * pohybu. Pevný seznam, ne náhoda: server i prohlížeč musí vykreslit totéž,
 * jinak React hlásí, že se stránka po načtení změnila, a krystalky by při
 * každém překreslení poskakovaly.
 */
/**
 * Do kolika odkazů se lišta zalamuje místo schovávání za roh. Šest proto, že
 * herec jich má tři a klient čtyři - ti se mají vejít vždycky; náš tým jich má
 * přes deset a tam je posuvný pruh to, co šetří místo. Viz `kratkaLista`.
 */
const ODKAZU_NA_ZALOMENI = 6;

/**
 * ZLOM JEN PRO KRÁTKOU LIŠTU. Platí výhradně tam, kde je odkazů pár - naší
 * lišty se nedotkne vůbec, protože ta sem nikdy nespadne.
 *
 * Měří se v `em`, ne v pixelech (poznatek 4. 12. 2026: „má na Macu nějakou
 * přehnanou velikost písma"). Písmo a odsazení v portálu jsou v `rem`, takže
 * se zvětšeným písmem rostou - ale pixelový zlom se nehne a rozvržení pro
 * široký monitor pak na obsah nestačí. `em` ve zlomu se řídí výchozím písmem
 * prohlížeče, takže se zvětší s ním: při běžném písmu je hranice 1216 px,
 * při písmu o polovinu větším 1824 px. Zapisuje se přímo v třídě, aby kvůli
 * tomu nemusel přibýt zlom do nastavení Tailwindu, který by platil všude.
 */
const ZLOM_KRATKE = {
  listaJedenRadek: '[@media(min-width:76em)]:flex-nowrap',
  odkazyVedle: '[@media(min-width:76em)]:order-2 [@media(min-width:76em)]:w-auto',
  ovladaniVpravo: '[@media(min-width:76em)]:order-3',
} as const;

const KRYSTALY = [
  { vlevo: 44.4, shora: 49.8, velikost: 21, otoceni: 28, sila: 0.26 },
  { vlevo: 57.4, shora: 19.8, velikost: 16, otoceni: 38, sila: 0.31 },
  { vlevo: 10.0, shora: 29.3, velikost: 11, otoceni: 49, sila: 0.29 },
  { vlevo: 5.0, shora: 83.6, velikost: 22, otoceni: 39, sila: 0.28 },
  { vlevo: 16.1, shora: 6.2, velikost: 16, otoceni: 4, sila: 0.21 },
  { vlevo: 24.2, shora: 7.4, velikost: 16, otoceni: 26, sila: 0.31 },
  { vlevo: 50.8, shora: 56.2, velikost: 16, otoceni: 40, sila: 0.25 },
  { vlevo: 27.7, shora: 84.8, velikost: 22, otoceni: 50, sila: 0.29 },
  { vlevo: 31.3, shora: 23.4, velikost: 13, otoceni: 4, sila: 0.30 },
  { vlevo: 39.4, shora: 72.7, velikost: 15, otoceni: 57, sila: 0.32 },
  { vlevo: 1.1, shora: 21.8, velikost: 21, otoceni: 28, sila: 0.34 },
  { vlevo: 39.2, shora: 10.8, velikost: 18, otoceni: 47, sila: 0.22 },
  { vlevo: 9.4, shora: 31.6, velikost: 22, otoceni: 45, sila: 0.20 },
  { vlevo: 24.7, shora: 13.1, velikost: 11, otoceni: 48, sila: 0.21 },
  { vlevo: 54.7, shora: 40.8, velikost: 12, otoceni: 44, sila: 0.20 },
  { vlevo: 62.8, shora: 14.3, velikost: 15, otoceni: 13, sila: 0.22 },
];

export function Topbar({
  userLabel,
  userPhotoUrl,
  items,
  itemsMobil,
  pageOptions,
  unreadNotifications = 0,
  odznaky,
  tecky,
  pripominky = 0,
  spravcePripominek = false,
  interni = false,
  napoveda = true,
  vanoce = false,
  akce = null,
}: {
  userLabel: string;
  /** Fotka z karty uživatele; bez ní se ukážou iniciály. */
  userPhotoUrl?: string | null;
  /** Kolik nepřečtených oznámení má uživatel pod zvonkem. */
  unreadNotifications?: number;
  /** Vlastní lišta přihlášeného uživatele - na počítači. */
  items: NavItem[];
  /**
   * Lišta v mobilu (zadání 19. 9. 2026: „možnost si jinak poskládat hlavní
   * nabídku nahoře na liště v mobilní aplikaci a jinak na počítači"). Kdo si
   * ji neupravil, má tu stejnou jako na počítači.
   */
  itemsMobil?: NavItem[];
  /** Stránky, které si smí do lišty přidat. */
  pageOptions: NavItem[];
  /** Vánoční výzdoba (27. 11. 2026) - namrzlá lišta. Zapíná ji server. */
  vanoce?: boolean;
  /**
   * ZKRATKA NA FIREMNÍ AKCI (27. 11. 2026). Ukáže se jen tomu, kdo akce
   * spravuje, a jen dokud je akce aktuální - den po ní zmizí sama.
   */
  akce?: { id: string; nazev: string; kdy: string | null } | null;
  /**
   * Čísla k odkazům (adresa → počet). Ukazují se jako odznak vedle názvu
   * (zadání 15. 9. 2026: „když tam přibude nový bonus, který má Petr
   * schvalovat, tak se mu v hlavním menu u odkazu Výkazy objeví odznak
   * s číslem"). Nula se nekreslí - odznak má znamenat „něco na tebe čeká".
   */
  odznaky?: Record<string, number>;
  /**
   * Odkazy, u kterých svítí jen ČERVENÉ KOLEČKO bez čísla (zadání
   * 23. 9. 2026: „na tom panelu by to mohlo být možná jen červené kolečko").
   * Používá se u Kalendáře pro konflikty: číslo v liště stejně nesedělo
   * s číslem v kalendáři - lišta kouká dva týdny dopředu, kalendář na
   * zobrazený týden - a dvě různá čísla vedle sebe mátla.
   */
  tecky?: string[];
  /** Kolik připomínek k portálu čeká na vyřízení (jen Žůžo-labůžo). */
  pripominky?: number;
  /** Vidí v bublině rovnou celý seznam připomínek? (zadání 15. 9. 2026) */
  spravcePripominek?: boolean;
  /** Je přihlášený někdo z Mediaspace? Mění to text u zpětné vazby. */
  interni?: boolean;
  /**
   * Ukázat otazník Nápovědy? Herec a klient ho mají jen tehdy, když pro ně
   * existuje návod - interní návody nevidí (zadání 19. 9. 2026).
   */
  napoveda?: boolean;
}) {
  const pathname = usePathname();
  const zarizeni = useZarizeni();
  /** Lišta zařízení, na kterém se právě kouká - ta se upravuje. */
  const listaZarizeni = zarizeni === 'MOBIL' ? (itemsMobil ?? items) : items;
  const router = useRouter();
  // Lista je u kazdeho vlastni a v databazi ulozena cesky, takze se nazvy
  // prekladaji podle adresy odkazu, ne podle textu (zadani 13. 9. 2026).
  const jazyk = useJazyk();
  const t = usePreklad();
  // Jeden rezim uprav, ne dva (zadani 8. 9. 2026: "je blbost upravovat na
  // dvakrát. Stačí kliknout na tři tečky a můžeš upravit i přesunout") -
  // v nem jde zaroven odebirat, pridavat i pretahovat poradi.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<NavItem[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragIndex = useRef<number | null>(null);

  // Kdyz server posle novy seznam, prepiseme rozdelanou praci jen mimo rezim uprav.
  useEffect(() => {
    if (!editing) setDraft(listaZarizeni);
  }, [listaZarizeni, editing]);

  function startEditing() {
    setDraft(listaZarizeni);
    setEditing(true);
    setAddOpen(false);
    setError(null);
  }

  function cancel() {
    setDraft(listaZarizeni);
    setEditing(false);
    setAddOpen(false);
    setError(null);
  }

  function removeAt(index: number) {
    setDraft((current) => current.filter((_, i) => i !== index));
  }

  function addPage(page: { href: string; label: string }) {
    setDraft((current) => [...current, { label: page.label, href: page.href }]);
    setAddOpen(false);
  }

  function onDrop(target: number) {
    const from = dragIndex.current;
    dragIndex.current = null;
    if (from === null || from === target) return;
    setDraft((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  /** Zpet na vychozi listu - smaze vlastni nastaveni uzivatele. */
  async function resetToDefault() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/menu?zarizeni=${zarizeni}`, { method: 'DELETE' });
      if (!res.ok) {
        setError(t('listou.chybaObnoveni'));
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError(t('listou.chybaObnoveni'));
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/menu', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: draft.map((d) => ({ label: d.label, href: d.href })), zarizeni }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error || t('listou.chybaUlozeni'));
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError(t('listou.chybaUlozeni'));
    } finally {
      setSaving(false);
    }
  }

  // Ikony jsou vzdycky zelene, i u neaktivnich odkazu (zadani 15. 9. 2026:
  // "mely by byt zelene a nad tim napisem") - proto maji barvu natvrdo
  // a nededi ji z odkazu, ktery je bily / pri aktivite zeleny.
  const tridaIkony = 'w-5 h-5 sm:w-[22px] sm:h-[22px] text-brand-green shrink-0';

  /**
   * KRÁTKÁ LIŠTA SE ZALOMÍ, DLOUHÁ SE SCHOVÁ ZA ROH (zadání 4. 12. 2026:
   * „herci tam přeci mají tak tři odkazy, to tam musí vejít. A u nás v týmu
   * se mají schovávat za roh, tak jak to bylo doteď").
   *
   * Blok odkazů je posuvný pruh se schovaným posuvníkem - co se nevejde,
   * ujede za okraj. Nám to vyhovuje: odkazů máme přes deset a zalomená lišta
   * by zabrala půl obrazovky. Herec má ale tři, a ty se vejdou vždycky -
   * přesto o dvou z nich nevěděl, protože ujely za roh a posuvník tam není
   * vidět (připomínka Luboše Ondráčka).
   *
   * Nerozhoduje proto šířka okna, ale POČET ODKAZŮ. Kdo jich má pár, dostane
   * zalomení a vidí všechny; kdo jich má hodně, má lištu přesně takovou, jaká
   * byla. Při úpravách lišty se zalomení vypíná vždycky: přibydou křížky
   * a tlačítka a řada by poskočila (zpráva uživatele 9. 9. 2026).
   */
  const kratkaLista =
    !editing && Math.max(items.length, itemsMobil?.length ?? 0) <= ODKAZU_NA_ZALOMENI;
  const missingPages = pageOptions.filter((p) => !draft.some((d) => d.href === p.href));

  /** Jeden odkaz lišty - v režimu úprav s křížkem a přetahováním. */
  const vykresli = (item: NavItem, index: number) => {
          const external = isExternalHref(item.href);
          // "/admin" (Firmy) by jinak jako prefix odpovidal i "/admin/users" -
          // proto je Firmy aktivni jen presne na /admin nebo na detailu firmy.
          const active =
            editing || external || !pathname
              ? false
              : item.href === '/admin'
                ? pathname === '/admin' || pathname.startsWith('/admin/companies')
                : pathname.startsWith(item.href);
          // Ikona nad nazvem (zadani 15. 9. 2026) - polozka je proto sloupec.
          const className = `flex flex-col items-center gap-1 pb-2 border-b-2 transition-colors ${
            active ? 'text-brand-green border-brand-green' : 'text-white/90 border-transparent hover:text-white'
          }`;

          if (editing) {
            return (
              <span
                key={`${item.href}-${index}`}
                draggable
                onDragStart={() => {
                  dragIndex.current = index;
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDrop(index)}
                title={t('listou.pretazenim')}
                className="relative flex flex-col items-center gap-1 pb-2 border-b-2 border-dashed border-white/40 text-white/90 select-none cursor-grab active:cursor-grabbing"
              >
                <IkonaListy href={item.href} className={tridaIkony} />
                {nazevOdkazu(jazyk, item.href, item.label)}
                <button
                  type="button"
                  onClick={() => removeAt(index)}
                  title={t('listou.odebratOdkaz', { nazev: nazevOdkazu(jazyk, item.href, item.label) })}
                  aria-label={t('listou.odebratOdkaz', { nazev: nazevOdkazu(jazyk, item.href, item.label) })}
                  className="absolute -top-2.5 -left-3 w-5 h-5 rounded-full bg-white text-brand-purpleDeep text-xs font-bold leading-none flex items-center justify-center shadow"
                >
                  ×
                </button>
              </span>
            );
          }

          if (external) {
            return (
              <a key={`${item.href}-${index}`} href={item.href} target="_blank" rel="noreferrer" className={className}>
                <IkonaListy href={item.href} className={tridaIkony} />
                {item.label}
              </a>
            );
          }

          const odznak = odznaky?.[item.href] ?? 0;
          const tecka = tecky?.includes(item.href) ?? false;

          return (
            <Link
              key={`${item.href}-${index}`}
              href={item.href}
              // Prefetch je od 9. 9. 2026 zapnutý (dřív byl u "/projekty"
              // vypnutý, protože by při každém vykreslení lišty tahal živá data
              // z Caflou). Od chvíle, kdy sekce mají loading.tsx, přednačte
              // Next.js jen tu kostru a k datům se nesáhne - proklik je díky
              // tomu okamžitý a Caflou to nezatěžuje.
              className={className}
            >
              <IkonaListy href={item.href} className={tridaIkony} />
              <span className="inline-flex items-center whitespace-nowrap">
                {nazevOdkazu(jazyk, item.href, item.label)}
                {odznak > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-pill bg-brand-green text-[11px] font-semibold text-[#0F2A18] tabular-nums align-middle">
                    {odznak > 99 ? '99+' : odznak}
                  </span>
                )}
                {tecka && odznak === 0 && (
                  <span
                    title={t('listou.tecka')}
                    aria-label={t('listou.upozorneni')}
                    className="ml-1.5 inline-block w-2 h-2 rounded-full align-middle"
                    style={{ backgroundColor: '#f97316' }}
                  />
                )}
              </span>
            </Link>
          );
        };

  return (
    // Lista zustava nahore i pri rolovani (zadani 9. 9. 2026: "hlavni fialova
    // lista at je na celem portalu zakotvena, ze nezmizi"). Vyssi vrstva nez
    // vysouvaci panely po stranach, at ji nic neprekryje.
    //
    // Lista se pri uprave NESMI prelamovat (zprava uzivatele 9. 9. 2026:
    // "cele to menu pri uprave ujede nekam doprava a jmeno s fotkou
    // a zvonecek se da na dalsi radek, chci at se to upravuje na tom samem
    // miste"). Drive tu bylo flex-wrap a v rezimu uprav pribyly krizky,
    // tlacitko "+" a Hotovo/Zrusit/Vychozi - rada se proto zalomila a cela
    // lista poskocila. Zalomit se proto smi JEN cely blok odkazu (viz nize) -
    // jmeno, zvonecek ani prepinac se nikam nestehuji.
    // NA TELEFONU MA LISTA DVA RADKY (zadani 14. 9. 2026: „v mobilu ted
    // zmizely nebo se schovaly ty odkazy na Projekty, firmy atd. ... protahnul
    // bych tu fialovou listu a dal ty odkazy na druhy radek"). Na jednom radku
    // se odkazy schovaly do posuvneho pruhu za znacku a prakticky se k nim
    // neslo dostat. Zalamuje se schvalne jen v uzkem miste: `flex-wrap` plus
    // `w-full` u odkazu je posle pod znacku a ovladaci prvky, od tabletu vys
    // (`sm:`) zustava lista presne takova, jaka byla - jeden radek.
    <header
      data-lista
      className={`relative sticky top-0 z-50 bg-gradient-to-b from-brand-purple to-brand-purpleDeep px-3 sm:px-10 py-3 sm:py-5 flex flex-wrap items-center justify-between gap-x-2 gap-y-2 sm:gap-4 shadow-md ${
        kratkaLista ? ZLOM_KRATKE.listaJedenRadek : 'sm:flex-nowrap'
      }`}
    >
      {/* NAMRZLÁ LIŠTA (upřesnění 27. 11. 2026: „pojďme to udělat namrzle,
          ten vrchní panel", po dvou pokusech zúžené na ledové sklo). Žádný
          sníh, žádný Santa, žádné rampouchy ani blikání - jen studený nádech
          přes lištu a několik krystalků namrzlých na skle. Jedna neklikatelná
          vrstva POD obsahem lišty, bez animace; portál pod ní vypadá a funguje
          přesně jako jindy. */}
      {vanoce && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{
            background:
              'linear-gradient(to bottom, rgba(226,242,255,0.20), rgba(226,242,255,0.06))',
          }}
        >
          {KRYSTALY.map((k, i) => (
            <svg
              key={i}
              viewBox="0 0 24 24"
              className="absolute"
              style={{
                left: `${k.vlevo}%`,
                top: `${k.shora}%`,
                width: k.velikost,
                height: k.velikost,
                opacity: k.sila,
                transform: `rotate(${k.otoceni}deg)`,
              }}
            >
              <g stroke="#FFFFFF" strokeWidth="1" strokeLinecap="round" fill="none">
                <path d="M12 2 V22 M3.3 7 L20.7 17 M3.3 17 L20.7 7" />
                <path d="M12 6 L9.5 8 M12 6 L14.5 8 M12 18 L9.5 16 M12 18 L14.5 16" />
                <path d="M7 9.5 L6.8 12.6 M17 14.5 L17.2 11.4 M7 14.5 L6.8 11.4 M17 9.5 L17.2 12.6" />
              </g>
            </svg>
          ))}
        </span>
      )}

      {/* Branding "MS portal | [logo]" podle referencniho mockupu uzivatele
          (12. 9. 2026) - svisla oddelovaci cara misto "by" a znatelne vetsi
          logo (jeste zvetseno 5. 9. 2026). */}
      {/* NA TELEFONU SE ZNACKA SMRSTI (zadani 14. 9. 2026: „je rozbita ta
          horni lista v portalu na mobilu v apce"). „MS portal" ve 2xl se na
          sirku telefonu nevesel a zalomil se na dva radky, cimz lista
          povyrostla a zbytek z ni vytlacil ven. Tady je text na jeden radek,
          mensi, logo nizsi a delici cara az od tabletu - na telefonu je to
          jen dalsi svisly pruh v uzkem miste. */}
      {/* ZNAČKA MÁ DVĚ RŮZNÁ TLAČÍTKA (zadání 6. 10. 2026: „potřebuju, aby
          kliknutím na MS portal jsem se dostal na domovskou stránku projekty
          a kliknutím na animované logo, aby se obnovila stránka, ale zůstalo to
          tam, kde jsem").

          NÁZEV vede domů na Projekty, LOGO načte znovu to, na čem právě jsem.
          Do 6. 10. 2026 dělalo obojí to samé - skok na Projekty - a obnovit
          stránku, kde člověk stoí, nešlo vůbec.

          OBOJÍ SÁHNE NA SERVER, schválně. Next by při `Link` jen překreslil
          obsah a nechal běžet JavaScript natažený při spuštění aplikace -
          po nasazení nové verze by člověk dál koukal na tu starou. Proto
          obyčejné <a> u názvu a `location.reload()` u loga. V okně aplikace
          stažené z Chromu není adresní řádek ani tlačítko Znovu načíst, takže
          je tohle jediné místo, kde se portál dá obnovit myší. */}
      <span className="order-1 flex items-center gap-2 sm:gap-4 shrink-0">
        <a
          href="/projekty"
          className="no-underline"
          title={t('listou.domuNaProjekty')}
        >
          <span className="font-body text-brand-green font-semibold text-lg sm:text-3xl whitespace-nowrap">
            MS portal
          </span>
        </a>
        <span className="hidden sm:block w-px h-8 sm:h-10 bg-white/40" aria-hidden="true" />
        <button
          type="button"
          onClick={() => window.location.reload()}
          title={t('listou.nacistZnovu')}
          aria-label={t('listou.nacistZnovu')}
          className="flex items-center cursor-pointer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mediaspace-logo.gif" alt="Mediaspace" className="h-8 sm:h-16 w-auto" />
        </button>
        {/* ZKRATKA NA AKCI (zadání 27. 11. 2026: „přístup bude přes nějakou
            zkratku na hlavní liště, dejme tam prozatímně nějakou ikonu vedle
            animovaného loga. Zmizí den po večírku").
            Prozatímní ikona - skleničky na přípitek. Vidí ji jen ten, kdo akci
            spravuje; o tom, jestli se vykreslí, rozhoduje server. */}
        {akce && (
          <a
            href={`/admin/akce?id=${encodeURIComponent(akce.id)}`}
            title={akce.nazev}
            aria-label={akce.nazev}
            className="shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 transition-colors no-underline"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5">
              {/* Přípitek a nad ním hvězdička - ať je na první pohled vidět,
                  že jde o vánoční akci (upřesnění 27. 11. 2026). */}
              <g
                fill="none"
                stroke="#1FDF67"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 6 L8 6 L9.4 12.4 A2.8 2.8 0 0 1 3.6 12.4 Z" />
                <path d="M6.3 15 V21 M4.2 21 H8.4" />
                <path d="M14.6 8 L18.6 8 L20 14.4 A2.8 2.8 0 0 1 14.2 14.4 Z" />
                <path d="M16.9 17 V22 M14.8 22 H19" />
              </g>
              <path
                d="M17.5 1 L18.6 4 L21.6 5.1 L18.6 6.2 L17.5 9.2 L16.4 6.2 L13.4 5.1 L16.4 4 Z"
                fill="#FFD36B"
              />
            </svg>
          </a>
        )}
      </span>

      {/* py-3 -my-3: posuvny pruh oreze vsechno, co z nej cni - a krizky
          u odkazu cni nahoru, takze se usekavaly (zprava uzivatele
          9. 9. 2026: "jsou useknute krizky"). Svisle odsazeni jim udela
          misto uvnitr pruhu, zaporny okraj vrati liste puvodni vysku. */}
      <nav
        className={`order-3 w-full flex items-center gap-5 sm:gap-8 font-heading text-sm font-medium min-w-0 py-3 -my-3 ${
          kratkaLista
            ? `flex-wrap gap-y-2 ${ZLOM_KRATKE.odkazyVedle}`
            : 'sm:order-2 sm:w-auto overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
        }`}
      >
        {editing ? (
          draft.map(vykresli)
        ) : (
          <>
            {/* DVĚ LIŠTY, KAŽDÁ PRO JINÉ ZAŘÍZENÍ (zadání 19. 9. 2026). Vykreslí
                se obě a přepíná je CSS podle šířky - server neví, na čem
                se kouká, a přepnutí až v prohlížeči by lištou po načtení
                cuklo. `contents` = obal nemá vlastní krabici, odkazy se
                chovají jako přímé položky lišty. */}
            <span className="contents md:hidden">{(itemsMobil ?? items).map(vykresli)}</span>
            <span className="hidden md:contents">{items.map(vykresli)}</span>
          </>
        )}

        {/* Tři tečky - jedno kliknutí a lišta se dá rovnou upravovat
            i přetahovat. Každý si upravuje svou vlastní.

            Zelené, ne bílé (zadání 9. 9. 2026) - na fialové lište splývaly
            s odkazy a nikdo si jich nevšiml. */}
        {!editing && (
          <button
            type="button"
            onClick={startEditing}
            title={t('listou.upravitListu')}
            aria-label={t('listou.upravitListu')}
            className="w-7 h-7 rounded-full text-brand-green hover:bg-white/15 flex flex-col items-center justify-center gap-[3px] transition-colors"
          >
            <span className="w-[3px] h-[3px] rounded-full bg-current" />
            <span className="w-[3px] h-[3px] rounded-full bg-current" />
            <span className="w-[3px] h-[3px] rounded-full bg-current" />
          </button>
        )}

      </nav>

      {/* Vpravo uz zadna rozbalovaci nabidka (zadani 8. 9. 2026: "dame pryc
          rozbalovaci nabidku i tu sipku") - kliknuti na jmeno vede rovnou na
          Muj ucet, vedle je jen odhlaseni. Do administrace se chodi odkazy
          v liste (Firmy, Uzivatele, Ceniky, Doklady). */}
      <div
        className={`order-2 flex items-center gap-0.5 sm:gap-2 shrink-0 ${
          kratkaLista ? ZLOM_KRATKE.ovladaniVpravo : 'sm:order-3'
        }`}
      >
        {/* NA TELEFONU POD JEDNOU IKONOU (zadání 21. 9. 2026: „zredukoval
            bych jazyk, připomínky a noční režim pod jednu ikonu a dal to
            nahoru na řádek s logem"). Na počítači zůstávají vedle sebe jako
            dřív - obal je tam `contents`, takže se chová, jako by nebyl.
            Vykreslují se jen jednou; na telefonu je obal rozbalovací panel. */}
        <DalsiVolby odznak={pripominky ?? 0}>
          <PrepinacJazyka />
          {/* Pripominka k portalu (zadani 15. 9. 2026) - vedle zvonku, at je
              po ruce na kazde strance. */}
          <ZpetnaVazba odznak={pripominky} spravce={spravcePripominek} interni={interni} />
          <ThemeToggle />
        </DalsiVolby>
        {/* Napoveda (zadani 16. 9. 2026: „aby se k nim vsichni dostali").
            Schvalne tady, ne v liste - listu si kazdy upravuje po svem a
            navody musi byt po ruce i tomu, kdo si ji uz prerovnal. */}
        {napoveda && (
        <Link
          href="/napoveda"
          title={t('napoveda.nadpis')}
          aria-label={t('napoveda.nadpis')}
          className="flex items-center justify-center w-9 h-9 rounded-pill text-white/80 hover:text-white hover:bg-white/10 transition-colors no-underline"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-[18px] h-[18px]"
            aria-hidden
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M9.6 9.3a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.2-2.5 4" />
            <path d="M12 17.2h.01" />
          </svg>
        </Link>
        )}
        {/* Rozdělené okno (22. 9. 2026) - jen tým, na telefonu ne. */}
        {interni && <TlacitkoRozdeleni />}
        <NotificationBell unread={unreadNotifications} />
        <Link
          href="/muj-ucet"
          title={t('listou.mujUcet')}
          className="flex items-center gap-2 text-sm font-heading text-brand-green bg-white/10 border border-white/20 rounded-pill p-1.5 sm:pl-1.5 sm:pr-3.5 no-underline hover:bg-white/20 transition-colors"
        >
          {/* Fotka u jmena (zadani 9. 9. 2026). Bez fotky iniciály, at lista
              nepreskakuje podle toho, kdo je prihlaseny. */}
          {userPhotoUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={userPhotoUrl}
              alt=""
              className="w-7 h-7 rounded-full object-cover shrink-0 bg-white/20"
            />
          ) : (
            <span className="w-7 h-7 rounded-full bg-white/20 text-white text-[11px] font-semibold grid place-items-center shrink-0">
              {initials(userLabel)}
            </span>
          )}
          {/* Na telefonu zustava jen fotka - cele jmeno chip roztahlo pres
              pravy okraj obrazovky. */}
          <span className="hidden sm:inline">{userLabel}</span>
        </Link>
        <button
          type="button"
          onClick={() => signOut({ callbackUrl: '/login' })}
          title={t('listou.odhlasit')}
          aria-label={t('listou.odhlasit')}
          className="flex items-center justify-center w-9 h-9 rounded-pill text-white/80 hover:text-white hover:bg-white/10 transition-colors"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
            aria-hidden="true"
          >
            <path d="M15 17l5-5-5-5" />
            <path d="M20 12H9" />
            <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5" />
          </svg>
        </button>
      </div>

      {error && (
        <p className="order-4 w-full text-xs text-white bg-red-600/80 rounded-lg px-3 py-2 m-0">{error}</p>
      )}
      {/* PANEL ÚPRAV POD LIŠTOU (oprava 19. 9. 2026: „když chci upravit
          nabídku, tak se schová po lištu"). Tlačítka a rozbalovací „+" byla
          uvnitř posuvného pruhu odkazů - ten oreže všechno, co z něj čouhá,
          takže nabídka stránek zmizela pod lištou a „Lišta pro…"/Hotovo se
          odsunuly mimo obraz. Teď jsou v samostatném pruhu pod lištou, kde
          je nic neořezává. */}
      {editing && (
        <div className="absolute left-0 right-0 top-full bg-brand-purpleDeep border-t border-white/15 shadow-md px-3 sm:px-10 py-2.5 flex items-center gap-3 flex-wrap">
          <span className="text-white/80 text-xs font-heading whitespace-nowrap">
            {t('listou.upravujeteListu', { zarizeni: t(`listou.zarizeni.${zarizeni}`) })}
          </span>
          <span className="relative">
            <button
              type="button"
              onClick={() => setAddOpen((v) => !v)}
              disabled={missingPages.length === 0}
              title={t('listou.pridatStranku')}
              className="inline-flex items-center gap-1.5 rounded-pill border border-dashed border-white/60 text-white text-xs font-heading font-semibold px-3 py-1.5 hover:bg-white/10 disabled:opacity-40"
            >
              <span className="text-base leading-none">+</span> {t('listou.pridatStranku')}
            </button>
            {addOpen && missingPages.length > 0 && (
              <div className="absolute left-0 top-full mt-2 bg-surface rounded-lg shadow-lg border border-line py-1 min-w-[200px] max-h-[60vh] overflow-y-auto z-[60]">
                {missingPages.map((p) => (
                  <button
                    key={p.href}
                    type="button"
                    onClick={() => addPage(p)}
                    className="block w-full text-left px-4 py-2 text-sm font-body text-ink hover:bg-field"
                  >
                    {nazevOdkazu(jazyk, p.href, p.label)}
                  </button>
                ))}
              </div>
            )}
          </span>
          <span className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="bg-brand-green text-onAccent font-heading font-semibold text-xs rounded-pill px-4 py-1.5 disabled:opacity-60"
            >
              {saving ? t('obecne.ukladam') : t('listou.hotovo')}
            </button>
            <button type="button" onClick={cancel} className="text-white/70 hover:text-white text-xs font-heading">
              {t('obecne.zrusit')}
            </button>
            <button
              type="button"
              onClick={resetToDefault}
              disabled={saving}
              title={t('listou.vychoziPopis')}
              className="text-white/70 hover:text-white text-xs font-heading underline disabled:opacity-50"
            >
              {t('listou.vychozi')}
            </button>
          </span>
        </div>
      )}
    </header>
  );
}

/**
 * „DALŠÍ VOLBY" NA TELEFONU (21. 9. 2026). Jedna ikona, pod ní jazyk,
 * připomínky a světlý/tmavý režim. Od tabletu výš (`sm:`) se obal rozpustí
 * (`contents`) a volby stojí v liště vedle sebe jako dřív.
 *
 * Panel se zavírá klepnutím mimo něj - ne klepnutím dovnitř: připomínky v něm
 * otevírají vlastní okno, které by se jinak hned zase zavřelo.
 */
function DalsiVolby({ odznak, children }: { odznak: number; children: React.ReactNode }) {
  const t = usePreklad();
  const [otevreno, setOtevreno] = useState(false);
  const obal = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!otevreno) return;
    function mimo(e: PointerEvent) {
      const cil = e.target as Node | null;
      if (cil && obal.current?.contains(cil)) return;
      // Okno pripominek se vykresluje mimo panel (fixed) - klik do nej panel
      // nezavira.
      if (cil instanceof Element && cil.closest('[role="dialog"]')) return;
      setOtevreno(false);
    }
    document.addEventListener('pointerdown', mimo);
    return () => document.removeEventListener('pointerdown', mimo);
  }, [otevreno]);

  return (
    <div ref={obal} className="relative sm:contents">
      <button
        type="button"
        onClick={() => setOtevreno((v) => !v)}
        title={t('listou.dalsiVolby')}
        aria-label={t('listou.dalsiVolby')}
        aria-expanded={otevreno}
        className="sm:hidden relative w-8 h-8 rounded-full text-white/85 hover:text-white hover:bg-white/15 inline-flex items-center justify-center"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2.2" />
          <circle cx="10" cy="17" r="2.2" />
        </svg>
        {odznak > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-pill bg-brand-green text-[10px] font-semibold text-[#0F2A18] grid place-items-center tabular-nums">
            {odznak > 99 ? '99+' : odznak}
          </span>
        )}
      </button>
      <div
        className={`${
          otevreno ? 'flex' : 'hidden'
        } absolute right-0 top-full mt-2 z-[60] items-center gap-1 rounded-card bg-brand-purpleDeep border border-white/20 shadow-xl p-2 sm:contents`}
      >
        {children}
      </div>
    </div>
  );
}
