'use client';

import { useMemo, useState } from 'react';

import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { kodJazyka, prelozitS, type Jazyk } from '@/lib/jazyk';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';

/**
 * STÁHNOUT PŘÍLOHY DOKLADŮ ZA MĚSÍC (zadání 16. 9. 2026: „potřebuji ještě mít
 * u Výdajů a faktur tlačítko, kdy můžu stáhnout kompletní přílohy dokladů za
 * minulý měsíc").
 *
 * Jeden ZIP místo dvaceti kliknutí — přesně to, co se jednou za měsíc posílá
 * účetní. Výchozí je MINULÝ měsíc, protože pro ten se to dělá; vedle je
 * i tenhle a pár předchozích, ať se dá dojet zpětně.
 *
 * Nejdřív se portál zeptá (probe), jestli je vůbec co stahovat. Teprve pak se
 * spustí stahování - prohlížeč si na tu adresu jde sám a případnou chybu by
 * jinak ukázal jako holý JSON místo hlášky.
 */
export function StahnoutPrilohy({ druh }: { druh: 'vydaje' | 'faktury' }) {
  const jazyk = useJazyk();
  const t = usePreklad();
  const mesice = useMemo(() => posledniMesice(6, jazyk), [jazyk]);
  const [mesic, setMesic] = useState(mesice[0].hodnota);
  const [bezi, setBezi] = useState(false);
  const [zprava, setZprava] = useState<string | null>(null);

  async function stahni() {
    setBezi(true);
    setZprava(null);
    try {
      const adresa = `/api/admin/doklady/prilohy-zip?druh=${druh}&mesic=${encodeURIComponent(mesic)}`;
      const res = await fetch(`${adresa}&probe=1`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setZprava(
          hlaskaChyby(
            data,
            t,
            druh === 'vydaje' ? t('doklady.zadnaPrilohaZaMesic') : t('doklady.zadnaFakturaZaMesic'),
          ),
        );
        return;
      }
      // Kolik dokladů přílohu nemá, ať se po nich dá jít.
      if (data.bezPrilohy > 0) {
        setZprava(
          t(klicBezPrilohy(data.bezPrilohy), { pocet: data.pocet, bez: data.bezPrilohy }),
        );
      } else {
        setZprava(t('doklady.stahujiSouboru', { pocet: data.pocet }));
      }
      window.location.href = adresa;
    } catch {
      setZprava(t('doklady.stazeniSelhalo'));
    } finally {
      setBezi(false);
    }
  }

  return (
    /**
     * MĚSÍC STOJÍ AŽ ZA TLAČÍTKEM (oprava 29. 9. 2026: „u faktur bych chtěl
     * vidět primárně všechno neuhrazené a až pak filtrovat podle data").
     *
     * Výběr měsíce patří jen ke stahování balíku, se seznamem faktur nemá nic
     * společného - ten ukazuje všechno neuhrazené bez ohledu na měsíc. Když
     * ale rozbalovátko stálo v hlavičce PŘED tlačítkem, četlo se jako filtr
     * celé stránky. Teď je z pořadí vidět, co k čemu patří: „Stáhnout faktury
     * za [měsíc]".
     */
    <span className="inline-flex flex-col gap-1 items-start">
      <span className="inline-flex items-center gap-2">
        <button
          type="button"
          onClick={() => void stahni()}
          disabled={bezi}
          className="text-sm font-heading font-semibold rounded-lg border border-line px-3 py-2 text-ink hover:border-brand-purple hover:text-brand-purple transition-colors disabled:opacity-60"
        >
          {bezi
            ? t('doklady.pripravuji')
            : druh === 'vydaje'
              ? t('doklady.stahnoutPrilohy')
              : t('doklady.stahnoutFaktury')}
        </button>
        <span className="text-sm font-body text-muted">{t('doklady.zaMesic')}</span>
        <select
          value={mesic}
          onChange={(e) => setMesic(e.target.value)}
          aria-label={t('doklady.zaMesic')}
          title={t('doklady.mesicJenProStazeni')}
          className="rounded-lg border border-line bg-field px-2.5 py-2 text-ink font-heading text-sm outline-none focus:border-brand-purple"
        >
          {mesice.map((m) => (
            <option key={m.hodnota} value={m.hodnota}>
              {m.popisek}
            </option>
          ))}
        </select>
      </span>
      {zprava && <span className="text-xs font-body text-muted">{zprava}</span>}
    </span>
  );
}

/** Měsíc a rok v jazyce portálu - „září 2026" i „September 2026". */
function nazevMesice(d: Date, jazyk: Jazyk): string {
  const text = new Intl.DateTimeFormat(kodJazyka(jazyk), { month: 'long', year: 'numeric' }).format(d);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Posledních pár měsíců, MINULÝM POČÍNAJE. Tenhle měsíc je až druhý v pořadí:
 * balík se dělá za uzavřený měsíc, a kdyby byl první v nabídce, stahoval by
 * se omylem rozdělaný.
 */
function posledniMesice(kolik: number, jazyk: Jazyk): { hodnota: string; popisek: string }[] {
  const dnes = new Date();
  const out: { hodnota: string; popisek: string }[] = [];
  for (let i = 1; i <= kolik; i++) {
    const d = new Date(dnes.getFullYear(), dnes.getMonth() - i, 1);
    out.push({
      hodnota: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      popisek: nazevMesice(d, jazyk),
    });
  }
  // Tenhle měsíc na konec - občas se hodí, ale nemá být po ruce jako první.
  out.push({
    hodnota: `${dnes.getFullYear()}-${String(dnes.getMonth() + 1).padStart(2, '0')}`,
    popisek: prelozitS(jazyk, 'doklady.mesicRozdelany', { mesic: nazevMesice(dnes, jazyk) }),
  });
  return out;
}

/**
 * Celá věta je jeden klíč (pravidlo 7 v docs/preklad-portalu.md) - tady se
 * vybírá jen ten správný podle počtu, protože čeština skloňuje „doklad".
 */
function klicBezPrilohy(pocet: number): string {
  if (pocet === 1) return 'doklady.stahujiBezPrilohyJeden';
  if (pocet >= 2 && pocet <= 4) return 'doklady.stahujiBezPrilohyMalo';
  return 'doklady.stahujiBezPrilohyVice';
}
