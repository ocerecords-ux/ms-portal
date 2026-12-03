'use client';

import { TlacitkoSmazat } from '@/components/TlacitkoSmazat';
import { useEffect, useRef, useState } from 'react';
import { DRUHY_NOTIFIKACI, DRUH_POPISKY, type DruhNotifikace } from '@/lib/notifikaceFirmy';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { prelozit } from '@/lib/jazyk';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { BARVY_TEXTU, VELIKOSTI_TEXTU } from '@/lib/formatovaniZpravy';
import { PROMENNE, type Vzor } from '@/lib/vzoryZprav';
import { stavMaNahravky } from '@/lib/stavyProjektu';

/**
 * Úprava vzorů zpráv (zadání 11. 9. 2026).
 *
 * Vlevo se píše, vpravo je vidět, jak zpráva dopadne — stejný model jako
 * u rodného listu a dokladů. Náhled se překresluje se zpožděním, aby se
 * server nevolal při každém klepnutí do klávesnice.
 *
 * Proměnné se vkládají kliknutím na značku, a to NA POZICI KURZORU: psát
 * „{projekt}" ručně je zbytečná příležitost k překlepu, a překlep by se
 * projevil až v odeslané zprávě.
 */

type VzorSeStavem = Vzor & {
  druh: DruhNotifikace;
  stav: string;
  upraveno: boolean;
  upravilJmeno: string | null;
};

/** Druh zprav podle KODU druhu; bez anglictiny projde cesky popisek. */
function nazevDruhu(druh: DruhNotifikace, jazyk: 'cs' | 'en'): string {
  return jazyk === 'cs' ? DRUH_POPISKY[druh] : prelozit(jazyk, `druhZprav.${druh}`);
}

export function VzoryEditor({ pocatecni }: { pocatecni: VzorSeStavem[] }) {
  const t = usePreklad();
  const jazyk = useJazyk();
  const [vzory, setVzory] = useState(pocatecni);
  /**
   * Dva druhy zprav (zadani 14. 9. 2026): audioknihy maji zpravu ke kazdemu
   * kroku, reklamy jedinou. Znění se pise zvlast, proto zalozka nahore.
   */
  const [druh, setDruh] = useState<DruhNotifikace>('AUDIOKNIHA');
  const proDruh = vzory.filter((v) => v.druh === druh);
  const [vybrany, setVybrany] = useState(pocatecni[0]?.stav ?? '');
  const [ulozeno, setUlozeno] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [pracuje, setPracuje] = useState(false);

  const vzor = proDruh.find((v) => v.stav === vybrany) ?? proDruh[0] ?? null;

  function uprav(zmena: Partial<Vzor>) {
    setVzory((soucasne) =>
      soucasne.map((v) => (v.druh === druh && v.stav === vzor?.stav ? { ...v, ...zmena } : v)),
    );
    setUlozeno(null);
  }

  async function posli(init: RequestInit, url = '/api/admin/vzory-zprav') {
    setPracuje(true);
    setChyba(null);
    try {
      const res = await fetch(url, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('vzory.neulozeno')));
        return false;
      }
      const vracene = (data as { vzory?: VzorSeStavem[] }).vzory;
      if (Array.isArray(vracene)) {
        // Server posila jen druh, o ktery slo - druhy zustava, jak byl.
        setVzory((soucasne) => [...soucasne.filter((v) => v.druh !== druh), ...vracene]);
      }
      return true;
    } catch {
      setChyba(t('vzory.bezSpojeni'));
      return false;
    } finally {
      setPracuje(false);
    }
  }

  async function uloz() {
    if (!vzor) return;
    const ok = await posli({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        druh,
        stav: vzor.stav,
        predmet: vzor.predmet,
        nadpis: vzor.nadpis,
        text: vzor.text,
        audiotagger: vzor.audiotagger,
      }),
    });
    if (ok) setUlozeno(vzor.stav);
  }

  async function vychozi() {
    if (!vzor) return;
    const ok = await posli(
      { method: 'DELETE' },
      `/api/admin/vzory-zprav?druh=${druh}&stav=${encodeURIComponent(vzor.stav)}`,
    );
    if (ok) setUlozeno(null);
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)] gap-6 items-start">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-1.5 flex-wrap">
          {DRUHY_NOTIFIKACI.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => {
                setDruh(d);
                setVybrany(vzory.find((v) => v.druh === d)?.stav ?? '');
                setChyba(null);
                setUlozeno(null);
              }}
              className={`px-4 py-2 text-sm font-heading font-semibold rounded-lg transition-colors ${
                d === druh
                  ? 'bg-brand-purple text-white'
                  : 'bg-surface border border-line text-muted hover:text-ink'
              }`}
            >
              {nazevDruhu(d, jazyk)}
            </button>
          ))}
        </div>

        {druh === 'REKLAMA' && (
          <p className="text-sm font-body text-muted bg-tint border border-line rounded-lg px-3 py-2 m-0">
            {t('vzory.poznamkaReklama')}
          </p>
        )}

        <div className="flex items-center gap-1.5 flex-wrap">
          {proDruh.map((v) => (
            <button
              key={v.stav}
              type="button"
              onClick={() => {
                setVybrany(v.stav);
                setChyba(null);
              }}
              className={`px-3 py-1.5 text-xs font-heading font-semibold rounded-pill transition-colors ${
                v.stav === vzor?.stav
                  ? 'bg-brand-purple text-white'
                  : 'bg-surface border border-line text-muted hover:text-ink'
              }`}
            >
              {v.stav}
              {v.upraveno && <span className="ml-1.5 opacity-70">•</span>}
            </button>
          ))}
        </div>

        {vzor && (
          <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
            <Pole
              popisek={t('vzory.predmet')}
              hodnota={vzor.predmet}
              onZmena={(v) => uprav({ predmet: v })}
              napoveda={t('vzory.predmetHint')}
            />
            <Pole
              popisek={t('vzory.nadpis')}
              hodnota={vzor.nadpis}
              onZmena={(v) => uprav({ nadpis: v })}
              placeholder={t('vzory.nadpisPlaceholder')}
              napoveda={t('vzory.nadpisHint')}
            />
            <PoleText hodnota={vzor.text} onZmena={(v) => uprav({ text: v })} />

            {/* Zadani 14. 9. 2026: „muze se nekdy stat, ze vsechny tracky
                posilame najednou" - pak je preposlech potreba i u stavu,
                kde driv nechodil.

                VE STAVECH PRED PRVNIM TRACKEM je zaskrtavatko zasedle
                (30. 10. 2026: „ignorujeme i audiotagger"). Tlacitko by do
                zpravy stejne neslo - prazdny tagger je stejne zavadejici
                jako prazdna slozka - a zasedle pole to rekne rovnou tady,
                misto aby si clovek myslel, ze odkaz dorazi. */}
            <label
              className={`flex items-start gap-2.5 text-sm font-heading text-ink ${
                stavMaNahravky(vzor.stav) ? '' : 'opacity-60'
              }`}
            >
              <input
                type="checkbox"
                checked={vzor.audiotagger}
                disabled={!stavMaNahravky(vzor.stav)}
                onChange={(e) => uprav({ audiotagger: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                {t('vzory.pridatAudiotagger')}
                <br />
                <span className="text-xs font-body text-muted">
                  {stavMaNahravky(vzor.stav)
                    ? t('vzory.pridatAudiotaggerPopis')
                    : t('vzory.bezNahravek')}
                </span>
              </span>
            </label>

            <div className="flex items-center gap-3 flex-wrap border-t border-line pt-4">
              <button
                type="button"
                onClick={() => void uloz()}
                disabled={pracuje || !vzor.text.trim()}
                className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2.5 hover:bg-brand-purpleDeep transition-colors disabled:opacity-50"
              >
                {pracuje ? t('obecne.ukladam') : t('vzory.ulozitVzor')}
              </button>
              {ulozeno === vzor.stav && (
                <span className="text-sm font-heading text-brand-greenDeep">{t('vzory.ulozeno')}</span>
              )}
              {/* Obnovením se vlastní znění zahodí - proto pojistka
                  (18. 9. 2026). */}
              {vzor.upraveno && (
                <TlacitkoSmazat
                  onSmazat={() => vychozi()}
                  disabled={pracuje}
                  popisek={t('vzory.obnovitVychozi')}
                  otazka={t('vzory.opravduZahodit')}
                  trida="ml-auto text-xs"
                />
              )}
            </div>

            {chyba && (
              <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 m-0">{chyba}</p>
            )}
            {vzor.upraveno && vzor.upravilJmeno && (
              <p className="text-xs font-body text-muted m-0">{t('vzory.naposledyUpravil', { kdo: vzor.upravilJmeno })}</p>
            )}
          </div>
        )}
      </div>

      {vzor && <Nahled vzor={vzor} />}
    </div>
  );
}

/** Značky proměnných - kliknutím se vloží tam, kde je kurzor. */
function Znacky({ vloz }: { vloz: (znacka: string) => void }) {
  const t = usePreklad();
  return (
    <span className="flex items-center gap-1.5 flex-wrap">
      {PROMENNE.map((p) => (
        <button
          key={p.klic}
          type="button"
          onClick={() => vloz(`{${p.klic}}`)}
          // Popis promenne se preklada podle jejiho KLICE; ukazka zustava
          // ceska, je to vzorek dat, ne text rozhrani (pravidlo 4).
          title={t('vzory.znackaTitul', { popis: t(`promenna.${p.klic}`), ukazka: p.ukazka })}
          className="text-[11px] font-heading font-semibold rounded-pill border border-line bg-field px-2 py-0.5 text-brand-purple hover:border-brand-purple transition-colors"
        >
          {'{'}
          {p.klic}
          {'}'}
        </button>
      ))}
    </span>
  );
}

function Pole({
  popisek,
  hodnota,
  onZmena,
  napoveda,
  placeholder,
}: {
  popisek: string;
  hodnota: string;
  onZmena: (v: string) => void;
  napoveda?: string;
  placeholder?: string;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-sm font-body text-ink">{popisek}</span>
        <Znacky vloz={(z) => onZmena(vlozNaKurzor(ref.current, hodnota, z, onZmena))} />
      </span>
      <input
        ref={ref}
        value={hodnota}
        placeholder={placeholder}
        onChange={(e) => onZmena(e.target.value)}
        className="rounded-lg border border-line bg-field px-3 py-2.5 text-ink font-heading text-sm outline-none focus:border-brand-purple"
      />
      {napoveda && <span className="text-xs text-muted font-body">{napoveda}</span>}
    </label>
  );
}

function PoleText({ hodnota, onZmena }: { hodnota: string; onZmena: (v: string) => void }) {
  const t = usePreklad();
  const ref = useRef<HTMLTextAreaElement | null>(null);

  /** Obalí označený text značkou; bez označení vloží značku prázdnou. */
  function obal(pred: string, za: string) {
    onZmena(obalVyber(ref.current, hodnota, pred, za, onZmena));
  }

  const tlacitkoClass =
    'rounded-lg border border-line bg-field px-2.5 py-1 text-xs font-heading text-ink hover:border-brand-purple transition-colors';

  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-sm font-body text-ink">{t('vzory.textZpravy')}</span>
        <Znacky vloz={(z) => onZmena(vlozNaKurzor(ref.current, hodnota, z, onZmena))} />
      </span>

      {/* Lišta formátování (zadání 15. 9. 2026). Označí se text a klepne na
          tlačítko - značky se píšou samy, aby si je nikdo nemusel pamatovat.
          Víc toho nenabízíme schválně: zbytek CSS e-mailoví klienti stejně
          spolehlivě neumí. */}
      <span
        className="flex items-center gap-1.5 flex-wrap"
        // Kliknuti nesmi presunout kurzor pryc z textarea - jinak by se
        // oznaceny text ztratil driv, nez ho stihneme obalit.
        onMouseDown={(e) => e.preventDefault()}
      >
        <button type="button" onClick={() => obal('**', '**')} title={t('vzory.tucne')} className={`${tlacitkoClass} font-bold`}>
          B
        </button>
        <button type="button" onClick={() => obal('*', '*')} title={t('vzory.kurziva')} className={`${tlacitkoClass} italic`}>
          I
        </button>
        <button
          type="button"
          onClick={() => obal('__', '__')}
          title={t('vzory.podtrzeno')}
          className={`${tlacitkoClass} underline`}
        >
          U
        </button>

        <span className="w-px h-4 bg-line" aria-hidden="true" />

        {BARVY_TEXTU.map((b) => (
          <button
            key={b.klic}
            type="button"
            onClick={() => obal(`[barva=${b.klic}]`, '[/barva]')}
            title={t('vzory.barvaTitul', { nazev: t(`barva.${b.klic}`) })}
            className="w-5 h-5 rounded-full border border-line"
            style={{ backgroundColor: b.hex }}
          >
            <span className="sr-only">{t(`barva.${b.klic}`)}</span>
          </button>
        ))}

        <span className="w-px h-4 bg-line" aria-hidden="true" />

        {VELIKOSTI_TEXTU.map((v) => (
          <button
            key={v.px}
            type="button"
            onClick={() => obal(`[velikost=${v.px}]`, '[/velikost]')}
            title={t('vzory.velikostTitul', { px: v.px })}
            className={tlacitkoClass}
          >
            {t(`velikost.${v.px}`)}
          </button>
        ))}
      </span>

      <textarea
        ref={ref}
        value={hodnota}
        onChange={(e) => onZmena(e.target.value)}
        rows={8}
        className="rounded-lg border border-line bg-field px-3 py-2.5 text-ink font-body text-sm outline-none focus:border-brand-purple resize-y"
      />
      <span className="text-xs text-muted font-body">
        {/* Znacky formatovani jsou syntaxe, ne text - do vety se dosazuji. */}
        {t('vzory.napovedaText', {
          osloveni: '{osloveni}',
          tucne: '**tučně**',
          kurzivou: '*kurzívou*',
          podtrzeno: '__podtrženo__',
          barva: '[barva=cervena]…[/barva]',
          velikost: '[velikost=18]…[/velikost]',
        })}
      </span>
    </label>
  );
}

/** Vloží značku na pozici kurzoru; bez kurzoru ji připíše na konec. */
function vlozNaKurzor(
  pole: HTMLInputElement | HTMLTextAreaElement | null,
  hodnota: string,
  znacka: string,
  onZmena: (v: string) => void,
): string {
  if (!pole) return `${hodnota}${znacka}`;
  const od = pole.selectionStart ?? hodnota.length;
  const do_ = pole.selectionEnd ?? od;
  const nova = `${hodnota.slice(0, od)}${znacka}${hodnota.slice(do_)}`;
  // Kurzor za vlozenou znacku, at se da psat dal.
  window.setTimeout(() => {
    pole.focus();
    pole.setSelectionRange(od + znacka.length, od + znacka.length);
  }, 0);
  onZmena(nova);
  return nova;
}

/**
 * Obalí označený text značkami (zadání 15. 9. 2026). Když není nic označené,
 * vloží obě značky k sobě a kurzor postaví mezi ně - dá se rovnou psát.
 */
function obalVyber(
  pole: HTMLTextAreaElement | null,
  hodnota: string,
  pred: string,
  za: string,
  onZmena: (v: string) => void,
): string {
  if (!pole) return `${hodnota}${pred}${za}`;
  const od = pole.selectionStart ?? hodnota.length;
  const doKonce = pole.selectionEnd ?? od;
  const vybrane = hodnota.slice(od, doKonce);
  const nova = `${hodnota.slice(0, od)}${pred}${vybrane}${za}${hodnota.slice(doKonce)}`;
  const kurzor = od + pred.length + vybrane.length;
  window.setTimeout(() => {
    pole.focus();
    pole.setSelectionRange(od + pred.length, kurzor);
  }, 0);
  onZmena(nova);
  return nova;
}

/**
 * Náhled zprávy. Překresluje se se zpožděním - server by jinak dostal
 * požadavek na každé klepnutí do klávesnice.
 */
function Nahled({ vzor }: { vzor: VzorSeStavem }) {
  const t = usePreklad();
  const [html, setHtml] = useState('');

  useEffect(() => {
    const casovac = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/vzory-zprav/nahled', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            druh: vzor.druh,
            stav: vzor.stav,
            predmet: vzor.predmet,
            nadpis: vzor.nadpis,
            text: vzor.text,
            audiotagger: vzor.audiotagger,
          }),
        });
        if (res.ok) setHtml(await res.text());
      } catch {
        // vypadek site - nahled se prekresli pri dalsi zmene
      }
    }, 400);
    return () => window.clearTimeout(casovac);
  }, [vzor.druh, vzor.stav, vzor.predmet, vzor.nadpis, vzor.text, vzor.audiotagger]);

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm overflow-hidden xl:sticky xl:top-4">
      <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-3">
        <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">
          {t('vzory.jakDopadne')}
        </h2>
        <span className="text-[11px] font-body text-muted">{t('vzory.ukazkovaData')}</span>
      </div>
      <iframe
        title={t('vzory.nahledTitul')}
        srcDoc={html}
        className="w-full block bg-white"
        style={{ height: '72vh', border: 0 }}
      />
    </div>
  );
}
