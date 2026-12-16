'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { useJazyk, usePreklad } from '../components/JazykProvider';
import { formatDatum } from '@/lib/jazyk';

/**
 * MOJE FAKTURY VE VÝKAZECH (zadání 20. 11. 2026: „potřebuju, aby mohli
 * fakturu vkládat zvukaři tam, kde mají výkazy… a třeba tam i viděli stav,
 * v jakém to je").
 *
 * Nahrání je jedno tlačítko: soubor jde do Dokladů jako NEZAŘAZENÝ výdaj,
 * stejně jako faktura, která přijde do účtárenské schránky. Zvukař pak vidí,
 * kde faktura stojí - čeká na účetní, je zpracovaná, nebo zaplacená.
 */
export type MojeFaktura = {
  id: string;
  nazev: string | null;
  nahranoAt: string;
  castkaMinor: number;
  mena: string;
  stav: 'ceka' | 'zpracovana' | 'castecne' | 'uhrazena';
  uhrazenoAt: string | null;
  splatnost: string | null;
  /**
   * TERMÍN ÚHRADY (zadání 16. 12. 2026: „u týmu nastavit předpokládaný
   * termín platby faktury"). Výchozí je splatnost z faktury, Žůžo-labůžo
   * ji může přebít ručním datem.
   *
   * NA OBRAZOVCE SE TO NEROZLIŠUJE (16. 12. 2026: „a dej tam jen jednoduše
   * Termín úhrady"). Tomu, kdo na to kouká, je jedno, odkud datum je -
   * zajímá ho den, kdy mu peníze přijdou. `terminRucni` tu proto zůstává
   * jen jako údaj, kdyby se to mělo někdy zase odlišit.
   */
  terminPlatby: string | null;
  terminRucni: boolean;
  /**
   * ČÁSTEČNÁ ÚHRADA (zadání 23. 11. 2026: „dej zvukařům i stav faktury jejich
   * jako uhrazeno částečně - kolik a kdy, ať mají přehled"). Kolik už dorazilo
   * a jednotlivé splátky, od nejstarší.
   */
  uhrazenoMinor: number;
  uhrady: { castkaMinor: number; datum: string }[];
  /** Kolik na faktuře ještě zbývá zaplatit - o víc se žádat nedá. */
  zbyvaMinor: number;
  /**
   * ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU (zadání 16. 12. 2026). Poslední žádost
   * u téhle faktury, nebo nic. Čekající se dá jen koukat, rozhodnutá
   * zůstává vidět i s odpovědí.
   */
  zadost: {
    stav: 'CEKA' | 'SCHVALENO' | 'ZAMITNUTO';
    castkaMinor: number;
    odpoved: string | null;
    slibenoNa: string | null;
  } | null;
};

const BAREVNOST: Record<MojeFaktura['stav'], string> = {
  ceka: 'bg-warnTint text-status-progress',
  zpracovana: 'bg-tint text-brand-purple',
  castecne: 'bg-warnTint text-status-progress',
  uhrazena: 'bg-okTint text-status-ok',
};

export function FakturyZvukare({
  faktury,
  zbyvaZadosti,
  zadostiZaRok,
}: {
  faktury: MojeFaktura[];
  /**
   * Kolik žádostí o dřívější úhradu letos zbývá (16. 12. 2026). Počítá se
   * na serveru, tady se jen ukazuje a schovává tlačítko - routa si to
   * stejně ověří znovu.
   */
  zbyvaZadosti: number;
  zadostiZaRok: number;
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const router = useRouter();
  const vstup = useRef<HTMLInputElement | null>(null);
  const [posilam, setPosilam] = useState(false);
  /** Táhne zrovna někdo soubor nad plochou? Jen kvůli zvýraznění. */
  const [pretahuje, setPretahuje] = useState(false);
  const [chyba, setChyba] = useState<string | null>(null);

  /** U které faktury je zrovna rozepsaná žádost, a s čím. */
  const [zadam, setZadam] = useState<string | null>(null);
  const [castkaZadosti, setCastkaZadosti] = useState('');
  const [odesilam, setOdesilam] = useState(false);
  const [chybaZadosti, setChybaZadosti] = useState<string | null>(null);

  function otevriZadost(f: MojeFaktura) {
    setZadam(f.id);
    setCastkaZadosti((f.zbyvaMinor / 100).toFixed(2));
    setChybaZadosti(null);
  }

  async function posliZadost(f: MojeFaktura) {
    if (odesilam) return;
    const castkaMinor = Math.round(Number(castkaZadosti.replace(',', '.')) * 100);
    if (!Number.isFinite(castkaMinor) || castkaMinor <= 0 || castkaMinor > f.zbyvaMinor) {
      setChybaZadosti(t('proplaceni.chybaCastka'));
      return;
    }
    setOdesilam(true);
    setChybaZadosti(null);
    const res = await fetch('/api/vykazy/proplaceni', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expenseId: f.id, castkaMinor }),
    }).catch(() => null);
    setOdesilam(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { klic?: string; error?: string } | null;
      setChybaZadosti(data?.klic ? t(data.klic) : (data?.error ?? t('proplaceni.chybaUlozeni')));
      return;
    }
    setZadam(null);
    router.refresh();
  }

  /**
   * Nahraje JEDEN soubor - ať přišel z přetažení, nebo z výběru. Jedna
   * cesta pro obojí, aby se chování nerozešlo.
   */
  async function nahraj(soubor: File) {
    if (posilam) return;
    setPosilam(true);
    setChyba(null);
    const telo = new FormData();
    telo.append('soubor', soubor);
    const res = await fetch('/api/vykazy/faktura', { method: 'POST', body: telo }).catch(() => null);
    setPosilam(false);
    if (vstup.current) vstup.current.value = '';
    if (!res?.ok) {
      setChyba(t('vykazFaktura.chyba'));
      return;
    }
    router.refresh();
  }

  const penize = (minor: number, mena: string) =>
    `${(minor / 100).toLocaleString(jazyk === 'en' ? 'en-GB' : 'cs-CZ', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${mena}`;

  const castka = (f: MojeFaktura) => (f.castkaMinor > 0 ? penize(f.castkaMinor, f.mena) : '—');

  return (
    <div className="rounded-card border border-line bg-surface p-4 flex flex-col gap-3">
      <div>
        <h2 className="font-heading font-semibold text-sm text-ink m-0">{t('vykazFaktura.nadpis')}</h2>
        <p className="text-xs font-body text-muted m-0 mt-1">{t('vykazFaktura.popis')}</p>
        {/* Kolik žádostí o dřívější úhradu letos zbývá (16. 12. 2026).
            Je to nad seznamem, ne u každé faktury - je to počítadlo na
            člověka, ne na doklad. */}
        <p className="text-xs font-body text-muted m-0 mt-1">
          {zbyvaZadosti > 0
            ? t('proplaceni.zbyva', { zbyva: zbyvaZadosti, zarok: zadostiZaRok })
            : t('proplaceni.vycerpano', { zarok: zadostiZaRok })}
        </p>
      </div>

      {/* PŘETAŽENÍ SOUBORU (zadání 16. 12. 2026: „tady u zvukařů to musí být
          jinak, musí tam být i možnost drag and drop"). Systémové „Vybrat
          soubor" je schované - celá plocha je zároveň tlačítko, takže kdo
          přetahovat nechce, klikne na ni a vybere soubor jako dřív.
          Faktura se nahraje rovnou po puštění; druhé tlačítko by tu bylo
          jen proto, aby se na něj zapomnělo. */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => vstup.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            vstup.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!pretahuje) setPretahuje(true);
        }}
        onDragLeave={(e) => {
          // Přechod na vnitřní prvek není odchod z plochy.
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setPretahuje(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setPretahuje(false);
          const soubor = e.dataTransfer.files?.[0];
          if (soubor) void nahraj(soubor);
        }}
        className={`rounded-card border-2 border-dashed px-4 py-6 flex flex-col items-center gap-1 text-center cursor-pointer transition-colors ${
          pretahuje ? 'border-brand-purple bg-tint' : 'border-line bg-field hover:border-brand-purple'
        }`}
      >
        <input
          ref={vstup}
          type="file"
          accept="application/pdf,image/*"
          onChange={(e) => {
            const soubor = e.target.files?.[0];
            if (soubor) void nahraj(soubor);
          }}
          className="hidden"
        />
        <span className="font-heading font-semibold text-sm text-ink">
          {posilam
            ? t('vykazFaktura.nahravam')
            : pretahuje
              ? t('vykazFaktura.pustTady')
              : t('vykazFaktura.pretahni')}
        </span>
        <span className="text-xs font-body text-muted">{t('vykazFaktura.pretahniPod')}</span>
        {chyba && <span className="text-xs font-body text-danger">{chyba}</span>}
      </div>

      {faktury.length === 0 ? (
        <p className="text-xs font-body text-muted m-0">{t('vykazFaktura.zadne')}</p>
      ) : (
        <ul className="list-none p-0 m-0 flex flex-col gap-1.5">
          {faktury.map((f) => (
            <li key={f.id} className="flex flex-col gap-1 text-sm font-body">
              <span className="flex items-center gap-3 flex-wrap">
                <span
                  className={`shrink-0 rounded-pill px-2.5 py-0.5 text-[11px] font-heading font-semibold ${BAREVNOST[f.stav]}`}
                >
                  {t(`vykazFaktura.stav.${f.stav}`)}
                </span>
                <span className="text-ink grow min-w-0 truncate">
                  {f.nazev || t('vykazFaktura.bezNazvu')}
                </span>
                <span className="text-xs text-muted tabular-nums shrink-0">{castka(f)}</span>
                <span className="text-xs text-muted shrink-0">
                  {formatDatum(jazyk, new Date(f.nahranoAt))}
                </span>
              </span>

              {/* KDY TO PODLE NÁS ODEJDE (16. 12. 2026). U zaplacené faktury
                  už slib nikoho nezajímá - tam je vidět datum úhrady níž. */}
              {f.stav !== 'uhrazena' && f.terminPlatby && (
                <span className="pl-1 text-xs font-body text-muted">
                  {t('vykazFaktura.termin', {
                    datum: formatDatum(jazyk, new Date(f.terminPlatby)),
                  })}
                </span>
              )}

              {/* ŽÁDOST O DŘÍVĚJŠÍ ÚHRADU (16. 12. 2026). U zaplacené faktury
                  nemá o co žádat; u té, kde žádost visí nebo je rozhodnutá,
                  je vidět, jak dopadla. */}
              {f.stav !== 'uhrazena' && (
                <span className="pl-1 flex flex-col gap-1">
                  {f.zadost ? (
                    /**
                     * SCHVÁLENO JE JEN ZELENÝ ODZNAK (16. 12. 2026: „u té
                     * informace, že je dřívější úhrada schválena, dej jen
                     * zeleným Schváleno"). Kolik a na kdy už stojí o řádek
                     * výš v plánovaném termínu úhrady, který se schválením
                     * rovnou přepsal - psát to podruhé je šum.
                     */
                    f.zadost.stav === 'SCHVALENO' ? (
                      <span className="self-start rounded-pill px-2.5 py-0.5 text-[11px] font-heading font-semibold bg-okTint text-status-ok">
                        {t('proplaceni.stavSchvaleno')}
                      </span>
                    ) : (
                      <span className="text-xs font-body text-muted">
                        {f.zadost.stav === 'CEKA'
                          ? t('proplaceni.stavCeka', { castka: penize(f.zadost.castkaMinor, f.mena) })
                          : t('proplaceni.stavZamitnuto')}
                        {f.zadost.odpoved ? ` — ${f.zadost.odpoved}` : ''}
                      </span>
                    )
                  ) : zadam === f.id ? (
                    <span className="flex flex-col gap-1.5 rounded-lg border border-line bg-field px-3 py-2">
                      <span className="text-xs font-body text-muted">
                        {t('proplaceni.formulatNadpis', { zbyva: penize(f.zbyvaMinor, f.mena) })}
                      </span>
                      <span className="flex items-center gap-2 flex-wrap">
                        <input
                          value={castkaZadosti}
                          onChange={(e) => setCastkaZadosti(e.target.value)}
                          inputMode="decimal"
                          className="w-28 rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => void posliZadost(f)}
                          disabled={odesilam}
                          className="font-heading font-semibold text-xs rounded-lg px-3 py-1.5 bg-brand-purple text-white border-0 cursor-pointer disabled:opacity-50"
                        >
                          {odesilam ? t('proplaceni.odesilam') : t('proplaceni.odeslat')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setZadam(null)}
                          className="text-xs font-heading font-semibold text-muted hover:text-ink bg-transparent border-0 cursor-pointer"
                        >
                          {t('proplaceni.zrusit')}
                        </button>
                      </span>
                      {chybaZadosti && <span className="text-xs font-body text-danger">{chybaZadosti}</span>}
                    </span>
                  ) : (
                    zbyvaZadosti > 0 && (
                      <button
                        type="button"
                        onClick={() => otevriZadost(f)}
                        className="self-start text-xs font-heading font-semibold text-brand-purple bg-transparent border-0 p-0 cursor-pointer underline"
                      >
                        {t('proplaceni.pozadat')}
                      </button>
                    )
                  )}
                </span>
              )}

              {/* KOLIK A KDY DORAZILO (23. 11. 2026). U částečné úhrady je
                  vidět, co už přišlo a co zbývá; u splátek i jednotlivé dny. */}
              {f.uhrazenoMinor > 0 && f.castkaMinor > 0 && (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-1 text-xs font-body text-muted">
                  <span className="tabular-nums">
                    {t('vykazFaktura.uhrazenoZ', {
                      uhrazeno: penize(f.uhrazenoMinor, f.mena),
                      celkem: penize(f.castkaMinor, f.mena),
                    })}
                  </span>
                  {f.castkaMinor > f.uhrazenoMinor && (
                    <span className="tabular-nums text-status-progress">
                      {t('vykazFaktura.zbyva', {
                        castka: penize(f.castkaMinor - f.uhrazenoMinor, f.mena),
                      })}
                    </span>
                  )}
                  {f.uhrady.map((u, i) => (
                    <span key={`${f.id}-${i}`} className="tabular-nums">
                      {formatDatum(jazyk, new Date(u.datum))} · {penize(u.castkaMinor, f.mena)}
                    </span>
                  ))}
                  {f.uhrady.length === 0 && f.uhrazenoAt && (
                    <span>{formatDatum(jazyk, new Date(f.uhrazenoAt))}</span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
