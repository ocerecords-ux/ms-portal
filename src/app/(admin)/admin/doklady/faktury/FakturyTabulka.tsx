'use client';

import { useState } from 'react';
import type { Currency } from '@prisma/client';
import Link from 'next/link';
import { HromadneMazani, VyberRadku } from '@/components/HromadneMazani';
import {
  RaditelnaTabulka,
  moznostiZ,
  type SloupecTabulky,
} from '@/app/(portal)/components/RaditelnaTabulka';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { jeCastFaktury, zkratkaCasti } from '@/lib/fakturaCast';
import {
  kdyOdesla,
  kdyPujde,
  popisPoradi,
  upominkaNaSpadnuti,
  type StavUpominky,
} from '@/lib/upominkaStav';
import { KalendarSplatnosti } from './KalendarSplatnosti';
import { PoslatUpominku, StitekZastaveno, ZastavitUpominky } from './PoslatUpominku';

/**
 * Tabulka vydaných faktur, řaditelná kliknutím na název sloupce (zadání
 * 9. 9. 2026). Stránka zůstává serverová a posílá sem hotové řádky - texty
 * naformátované a k nim čísla, podle kterých se řadí.
 */

export type FakturaRadek = {
  id: string;
  nazev: string;
  cislo: string;
  projekt: string | null;
  odberatel: string;
  vystaveno: string;
  vystavenoMs: number | null;
  splatnost: string;
  splatnostMs: number | null;
  poSplatnosti: boolean;
  stav: string;
  stavTrida: string;
  /** Pořadí stavu při řazení: rozpracované napřed, uhrazené nakonec. */
  stavPoradi: number;
  castka: string;
  castkaMinor: number;
  /** Měna dokladu - kvůli součtům v kalendáři splatností (7. 10. 2026). */
  mena: Currency;
  /**
   * Interní značka „1. část / 2. část" (29. 9. 2026). Jen pro nás - na
   * dokladu ani v mailu klientovi není. Prázdno = zakázka není na části.
   */
  cast: string | null;
  /**
   * KDY PŮJDE UPOMÍNKA A KDY ŠLA (zadání 29. 9. 2026). Počítá se na serveru
   * (lib/upominkaStav.ts), tabulka to jen kreslí.
   */
  upominka: StavUpominky;
  /**
   * Komu by ruční upomínka šla (10. 12. 2026). Prázdno u faktury po
   * splatnosti = není komu psát, tlačítko je zešedlé s důvodem. U faktury,
   * která po splatnosti není, se neplní vůbec - tam tlačítko není.
   */
  komuUpominka?: string | null;
  /**
   * ZASTAVENÍ UPOMÍNEK U JEDNÉ FAKTURY (14. 12. 2026). Nabízí se u odeslané
   * nezaplacené faktury - i před splatností, ať se dá říct dopředu „tuhle
   * neupomínat".
   */
  lzeZastavitUpominky?: boolean;
  /** Kdo upomínky zastavil - do bubliny u štítku. */
  upominkaZastavilKdo?: string | null;
};

export function FakturyTabulka({
  radky,
  lzeMazat = false,
  kalendar = false,
}: {
  radky: FakturaRadek[];
  /**
   * Zaškrtávátka a hromadné mazání (zadání 17. 9. 2026: „a co stornované
   * faktury? Ty potřebuju taky mazat"). Zapíná se jen v záložce Stornované -
   * jinde se doklad nejdřív stornuje a teprve stornovaný jde smazat natrvalo,
   * aby se odeslaná faktura nedala ztratit jedním kliknutím.
   */
  lzeMazat?: boolean;
  /**
   * Nabídnout přepínač do kalendáře splatností? Rozhoduje o tom stránka -
   * vidí ho jen superadmin a jen v neuhrazených (zadání 7. 10. 2026).
   */
  kalendar?: boolean;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const [pohled, setPohled] = useState<'tabulka' | 'kalendar'>('tabulka');
  const [vybrane, setVybrane] = useState<Set<string>>(new Set());

  const sloupce: SloupecTabulky<FakturaRadek>[] = [
    ...(lzeMazat
      ? [
          {
            key: 'vyber',
            label: '',
            trida: 'w-8',
            bunka: (r: FakturaRadek) => (
              <VyberRadku
                zaskrtnuto={vybrane.has(r.id)}
                onZmena={() =>
                  setVybrane((v) => {
                    const dalsi = new Set(v);
                    if (dalsi.has(r.id)) dalsi.delete(r.id);
                    else dalsi.add(r.id);
                    return dalsi;
                  })
                }
                popisek={t('faktura.vybratRadek', { cislo: r.cislo })}
              />
            ),
          } as SloupecTabulky<FakturaRadek>,
        ]
      : []),
    {
      key: 'nazev',
      label: t('faktura.sloupecNazev'),
      hodnota: (r) => r.nazev,
      trida: 'font-semibold',
      bunka: (r) => (
        <>
          <Link
            href={`/admin/doklady/faktury/${r.id}`}
            className="text-ink hover:text-brand-purple no-underline"
          >
            {r.nazev}
          </Link>
          <span className="block text-xs text-muted font-body">
            <span className="tabular-nums">{r.cislo}</span>
            {r.projekt ? ` · ${r.projekt}` : ''}
          </span>
          {jeCastFaktury(r.cast) && (
            <span
              title={t('faktura.castTabulkaTitle')}
              className="inline-flex items-center mt-1 text-[11px] font-heading font-semibold px-2 py-0.5 rounded-pill bg-field text-muted border border-line"
            >
              {zkratkaCasti(r.cast, jazyk)}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'odberatel',
      label: t('faktura.sloupecOdberatel'),
      hodnota: (r) => r.odberatel,
      trida: 'text-muted',
      bunka: (r) => r.odberatel,
    },
    {
      key: 'vystaveno',
      label: t('faktura.sloupecVystaveno'),
      hodnota: (r) => r.vystavenoMs,
      trida: 'text-muted tabular-nums whitespace-nowrap',
      bunka: (r) => r.vystaveno,
    },
    {
      key: 'splatnost',
      label: t('faktura.sloupecSplatnost'),
      hodnota: (r) => r.splatnostMs,
      trida: 'tabular-nums whitespace-nowrap',
      bunka: (r) => (
        <span className={r.poSplatnosti ? 'text-danger font-semibold' : 'text-muted'}>
          {r.splatnost}
          {r.poSplatnosti && (
            <span className="block text-[11px] font-body">{t('faktura.poSplatnosti')}</span>
          )}
        </span>
      ),
    },
    {
      /**
       * UPOMÍNKA (zadání 29. 9. 2026: „aby mi svítilo, že půjde upomínka za
       * fakturu. A že šla a kdy").
       *
       * Svítí jen den dopředu a dneškem počínaje - u faktury, která visí
       * měsíc, by trvale rozsvícený štítek nikdo nevnímal. Co už odešlo,
       * stojí pod tím tiše, ať je vidět, že se něco děje.
       */
      key: 'upominka',
      label: t('faktura.sloupecUpominka'),
      // Řadí se podle toho, co je na spadnutí - a teprve pak podle toho,
      // kolik už toho odešlo.
      hodnota: (r) =>
        r.upominka.dalsi ? r.upominka.dalsi.zaDnu : 9000 - r.upominka.odeslane.length,
      trida: 'whitespace-nowrap',
      bunka: (r) => {
        const posledni = r.upominka.odeslane[0];
        if (!r.upominka.dalsi && !posledni && !r.poSplatnosti && !r.lzeZastavitUpominky) {
          return <span className="text-muted">—</span>;
        }
        const sviti = upominkaNaSpadnuti(r.upominka);
        return (
          <span className="flex flex-col gap-0.5">
            {/* ZASTAVENÉ UPOMÍNKY (14. 12. 2026) stojí na místě termínu - je
                to ta jediná podstatná věc: tady samo nic nepůjde. */}
            {r.upominka.zastaveno && <StitekZastaveno kdo={r.upominkaZastavilKdo} />}
            {/* Ve štítku stojí KDY, ne kolikátá - „1. 5. 10." se četlo jako
                jedno rozsypané datum. Pořadí je vedlejší údaj a patří pod to. */}
            {r.upominka.dalsi && (
              <span
                title={
                  sviti
                    ? t('faktura.upominkaAutomaticky')
                    : t('faktura.upominkaTermin')
                }
                className={`inline-flex items-center self-start text-[11px] font-heading font-semibold px-2 py-0.5 rounded-pill whitespace-nowrap ${
                  sviti ? 'bg-dangerTint text-danger' : 'bg-field text-muted border border-line'
                }`}
              >
                {kdyPujde(r.upominka.dalsi, jazyk)}
              </span>
            )}
            <span className="text-[11px] font-body text-muted tabular-nums">
              {posledni
                ? t('faktura.upominkaSla', { poradi: posledni.poradi, kdy: kdyOdesla(posledni.kdy, jazyk) })
                : r.upominka.dalsi
                  ? popisPoradi(r.upominka.dalsi.poradi, jazyk)
                  : ''}
            </span>
            {/* RUČNÍ UPOMÍNKA (10. 12. 2026): u faktury po splatnosti rovnou
                tady, ať se kvůli jednomu mailu nechodí na jinou obrazovku.
                Jinde ne - routa posílá jen fakturám po splatnosti.
                U zastavené se tlačítko neukazuje (14. 12. 2026): kdo ji
                upomínat chce, nejdřív upomínky zase spustí. */}
            {r.poSplatnosti && !r.upominka.zastaveno && (
              <PoslatUpominku invoiceId={r.id} komu={r.komuUpominka} drobne />
            )}
            {/* Zastavit / spustit jde u každé nezaplacené odeslané faktury -
                i před splatností, ať se dá říct dopředu „tuhle neupomínat". */}
            {r.lzeZastavitUpominky && (
              <ZastavitUpominky invoiceId={r.id} zastaveno={r.upominka.zastaveno} drobne />
            )}
          </span>
        );
      },
    },
    {
      key: 'stav',
      label: t('faktura.sloupecStav'),
      hodnota: (r) => r.stavPoradi,
      trida: 'whitespace-nowrap',
      bunka: (r) => (
        <span
          className={`inline-flex items-center text-xs font-heading font-semibold px-2.5 py-1 rounded-pill ${r.stavTrida}`}
        >
          {r.stav}
        </span>
      ),
    },
    {
      key: 'castka',
      label: t('faktura.sloupecKUhrade'),
      hodnota: (r) => r.castkaMinor,
      vpravo: true,
      trida: 'text-ink tabular-nums whitespace-nowrap',
      bunka: (r) => r.castka,
    },
  ];

  /**
   * PŘEPÍNAČ POHLEDU (zadání 7. 10. 2026). Nevykreslí se nikomu, komu ho
   * stránka nenabídla - a protistrana toho přepínaní, kalendář splatností,
   * se bez něj nemá jak otevřít.
   */
  const prepinac = kalendar ? (
    <div className="flex items-center gap-1 self-start rounded-pill border border-line p-1">
      {(
        [
          ['tabulka', t('faktura.pohledTabulka')],
          ['kalendar', t('faktura.pohledKalendar')],
        ] as const
      ).map(([klic, popisek]) => (
        <button
          key={klic}
          type="button"
          onClick={() => setPohled(klic)}
          aria-pressed={pohled === klic}
          className={`cursor-pointer rounded-pill px-3.5 py-1.5 font-heading text-sm transition-colors ${
            pohled === klic ? 'bg-brand-purple text-white' : 'text-muted hover:text-ink'
          }`}
        >
          {popisek}
        </button>
      ))}
    </div>
  ) : null;

  if (kalendar && pohled === 'kalendar') {
    return (
      <div className="flex flex-col gap-4">
        {prepinac}
        <KalendarSplatnosti radky={radky} />
      </div>
    );
  }

  return (
    <>
    {prepinac && <div className="mb-4">{prepinac}</div>}
    <RaditelnaTabulka
      radky={radky}
      sloupce={sloupce}
      klicRadku={(r) => r.id}
      /**
       * Řadí se podle SPLATNOSTI, ne podle vystavení (29. 9. 2026: „když
       * najedu do faktur, tak mi je seřaď primárně dle data splatnosti").
       * Vzestupně: nahoře je to, co je po splatnosti nebo se k ní blíží -
       * tedy to, kvůli čemu se do faktur chodí. Kliknutím na hlavičku se to
       * dá kdykoliv přehodit.
       */
      vychoziSloupec="splatnost"
      vychoziSmer="asc"
      prazdno={t('faktura.tabulkaPrazdna')}
      minSirka={860}
      jazyk={jazyk}
      // Hledá se ve všem, co je na řádku vidět - včetně čísla faktury
      // a projektu (zadání 15. 9. 2026).
      hledat={(r) =>
        `${r.nazev} ${r.cislo} ${r.projekt ?? ''} ${r.odberatel} ${r.stav} ${
          jeCastFaktury(r.cast) ? zkratkaCasti(r.cast, jazyk) : ''
        }`
      }
      hledatPlaceholder={t('faktura.hledatPlaceholder')}
      filtry={[
        {
          key: 'odberatel',
          label: t('faktura.filtrOdberatel'),
          moznosti: moznostiZ(radky, (r) => r.odberatel),
          vyhovuje: (r, h) => r.odberatel === h,
        },
        {
          key: 'projekt',
          label: t('faktura.filtrProjekt'),
          moznosti: moznostiZ(radky, (r) => r.projekt),
          vyhovuje: (r, h) => r.projekt === h,
        },
        {
          key: 'cast',
          label: t('faktura.filtrCast'),
          moznosti: moznostiZ(radky, (r) => (jeCastFaktury(r.cast) ? zkratkaCasti(r.cast, jazyk) : null)),
          vyhovuje: (r, h) => jeCastFaktury(r.cast) && zkratkaCasti(r.cast, jazyk) === h,
        },
        {
          key: 'stav',
          label: t('faktura.filtrStav'),
          moznosti: [
            ...moznostiZ(radky, (r) => r.stav),
            { hodnota: 'po-splatnosti', popisek: t('faktura.filtrPoSplatnosti') },
          ],
          vyhovuje: (r, h) => (h === 'po-splatnosti' ? r.poSplatnosti : r.stav === h),
        },
      ]}
      rozsahDatumu={{ label: t('faktura.sloupecVystaveno'), ms: (r) => r.vystavenoMs }}
      hromadneAkce={
        lzeMazat
          ? (viditelne) => (
              <HromadneMazani
                viditelneIds={viditelne.map((r) => r.id)}
                vybrane={vybrane}
                onZmena={setVybrane}
                endpoint="/api/admin/invoices/hromadne-smazani"
                poznamka={t('faktura.hromadneMazaniPoznamka')}
              />
            )
          : undefined
      }
    />
    </>
  );
}
