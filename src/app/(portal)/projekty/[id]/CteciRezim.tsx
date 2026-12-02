'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KlouzaciText } from './KlouzaciText';
import {
  blizkeZnacky,
  kapitolaVMiste,
  mistoZeZnaku,
  nactiVyslovnosti,
  vyslovnostiPred,
  znakuNaStranu,
  type RadekTextu,
} from '@/lib/sledovaniTextu';

/**
 * ČTECÍ REŽIM PRO NATÁČENÍ (zadání 2. 12. 2026: „mod, který budou zvukaři
 * používat u natáčení… tohle by mělo jít na fullscreen, jen text. Přehrávač
 * tady nepotřebujeme. Jen bych dal na levou stranu informační panel, kde
 * budou svítit upozornění").
 *
 * Přes celou obrazovku, bez přehrávače. Text si jede sám tempem, které drží
 * zvukař - mezerník start/stop, šipky dorovnání, klepnutí do textu skok.
 *
 * PROČ ZATÍM NE ZE ZVUKOVKY: číst vstup karty a z něj poznat, kde v textu
 * herec je, chce rozpoznávání řeči. To se dá přidat později a panel ani
 * klouzání se kvůli tomu měnit nebudou - mění se jen to, odkud přijde číslo
 * „kolikátý znak se právě čte". Na zkoušku v režii je tempo spolehlivější
 * než rozpoznávání, které na jméno jako Žitavský stejně nestačí.
 *
 * UPOZORNĚNÍ BLOKUJÍ: dokud zvukař nepotvrdí jingl nebo začátek kapitoly,
 * text se sám nerozjede dál (zadání: „vždycky by to tam mělo bloknout").
 */

type Props = {
  radky: RadekTextu[];
  /** Kde se začíná - přebírá se z přeposlechu, ať se nehledá podruhé. */
  pocatecniZnak: number;
  jingly: number[];
  onJingly: (jingly: number[]) => void;
  vyslovnostiText: string;
  onVyslovnosti: (text: string) => void;
  onZavri: () => void;
  nazevProjektu: string;
};

/** Stran za minutu, které zvukař vybírá. Načtené tempo se z toho dopočítá. */
const TEMPA = [1, 1.2, 1.5, 1.8, 2.2];

export function CteciRezim({
  radky,
  pocatecniZnak,
  jingly,
  onJingly,
  vyslovnostiText,
  onVyslovnosti,
  onZavri,
  nazevProjektu,
}: Props) {
  const [znak, setZnak] = useState(pocatecniZnak);
  const [bezi, setBezi] = useState(false);
  const [stranZaMinutu, setStranZaMinutu] = useState(1.5);
  const [nastaveni, setNastaveni] = useState(false);
  /** Potvrzené upozornění - řádek značky, kterou už zvukař odklepl. */
  const [odklepnute, setOdklepnute] = useState<number[]>([]);

  const naStranu = useMemo(() => znakuNaStranu(radky), [radky]);
  const tempo = (stranZaMinutu * naStranu) / 60;

  const misto = useMemo(() => mistoZeZnaku(radky, znak), [radky, znak]);
  const kapitola = useMemo(() => kapitolaVMiste(radky, znak), [radky, znak]);
  const znacky = useMemo(() => blizkeZnacky(radky, znak, jingly), [radky, znak, jingly]);
  const vyslovnosti = useMemo(
    () => vyslovnostiPred(radky, misto.index, nactiVyslovnosti(vyslovnostiText)),
    [radky, misto.index, vyslovnostiText],
  );

  /**
   * Značka, na které to stojí. Blok se počítá z místa, ne z času - při
   * dorovnání šipkou zpátky se tedy objeví znovu, a to je správně: zvukař
   * si ten kus pouští znovu a jingl tam pořád patří.
   */
  const blokuje = znacky.find((z) => z.stran <= 0.02 && !odklepnute.includes(z.radek)) ?? null;

  useEffect(() => {
    if (blokuje) setBezi(false);
  }, [blokuje]);

  /** Vlastní posun času. Plynulý údaj, klouzání řeší KlouzaciText. */
  const bezRef = useRef(bezi);
  bezRef.current = bezi && !blokuje;
  const tempoRef = useRef(tempo);
  tempoRef.current = tempo;

  useEffect(() => {
    let posledni = performance.now();
    let id = 0;
    function snimek(cas: number) {
      const dt = Math.min(0.2, (cas - posledni) / 1000);
      posledni = cas;
      if (bezRef.current) setZnak((s) => s + tempoRef.current * dt);
      id = requestAnimationFrame(snimek);
    }
    id = requestAnimationFrame(snimek);
    return () => cancelAnimationFrame(id);
  }, []);

  const posun = useCallback(
    (oRadku: number) => {
      setZnak((s) => {
        const m = mistoZeZnaku(radky, s);
        const cil = radky[Math.min(radky.length - 1, Math.max(0, m.index + oRadku))];
        return cil ? cil.odZnaku : s;
      });
    },
    [radky],
  );

  /** Klávesy. Celá obrazovka se ovládá bez myši - v režii není čas hledat. */
  useEffect(() => {
    function klavesa(e: KeyboardEvent) {
      const cil = e.target as HTMLElement | null;
      if (cil && (cil.tagName === 'TEXTAREA' || cil.tagName === 'INPUT')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onZavri();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (blokuje) setOdklepnute((s) => [...s, blokuje.radek]);
        else setBezi((s) => !s);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        posun(1);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        posun(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        posun(10);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        posun(-10);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        const i = misto.index;
        onJingly(jingly.includes(i) ? jingly.filter((x) => x !== i) : [...jingly, i]);
      }
    }
    window.addEventListener('keydown', klavesa);
    return () => window.removeEventListener('keydown', klavesa);
  }, [onZavri, posun, blokuje, misto.index, jingly, onJingly]);

  const strana = radky[misto.index]?.strana ?? 0;

  return (
    <div className="fixed inset-0 z-[90] bg-[#0C0A16] text-white flex">
      {/* ------------------------------------------------ panel vlevo */}
      <aside className="w-[310px] shrink-0 border-r border-line/40 p-4 flex flex-col gap-3 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-heading font-semibold tracking-[.14em] uppercase text-muted truncate">
            {nazevProjektu}
          </span>
          <button
            type="button"
            onClick={onZavri}
            className="rounded-pill border border-line/60 px-2.5 py-0.5 text-[11px] text-muted hover:text-white hover:border-white/60 transition-colors"
          >
            Zavřít ⎋
          </button>
        </div>

        <Box popis="Kapitola">
          <p className="m-0 text-[40px] leading-none font-heading font-extrabold">
            {kapitola.cislo || '—'}
            <span className="ml-2 text-sm font-body font-semibold text-muted">
              z {kapitola.celkem || '?'}
            </span>
          </p>
          <p className="m-0 mt-1 text-[11px] font-body text-muted">strana {strana}</p>
        </Box>

        {(['KAPITOLA', 'JINGL'] as const).map((druh) => {
          const z = znacky.find((x) => x.druh === druh) ?? null;
          const blizko = z ? z.stran <= 1 : false;
          const ted = z ? z.stran <= 0.02 : false;
          return (
            <Box
              key={druh}
              popis={druh === 'KAPITOLA' ? 'Nová kapitola' : 'Jingl'}
              blizko={blizko}
              ted={ted}
            >
              {z ? (
                <>
                  <p className="m-0 flex items-baseline gap-2">
                    <b className="text-[26px] font-heading font-extrabold leading-none">
                      {z.stran.toFixed(1).replace('.', ',')}
                    </b>
                    <span className="text-xs font-body opacity-75">
                      {z.stran < 1.5 ? 'strany' : 'stran'}
                    </span>
                  </p>
                  <div className="mt-2 h-1.5 rounded-pill bg-white/15 overflow-hidden">
                    <i
                      className="block h-full rounded-pill transition-[width] duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(0, (1 - z.stran / 4) * 100))}%`,
                        background: ted ? '#201A33' : blizko ? '#E08A00' : '#7B55FF',
                      }}
                    />
                  </div>
                </>
              ) : (
                <p className="m-0 text-xs font-body text-muted">Žádný další</p>
              )}
            </Box>
          );
        })}

        <div className="flex-1 min-h-0 rounded-card border border-line/50 bg-surface/40 p-3 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="m-0 text-[10px] font-heading font-bold tracking-[.14em] uppercase text-muted">
              Výslovnosti
            </p>
            <button
              type="button"
              onClick={() => setNastaveni((s) => !s)}
              className="text-[11px] text-muted hover:text-white transition-colors"
            >
              {nastaveni ? 'hotovo' : 'upravit'}
            </button>
          </div>

          {nastaveni ? (
            <textarea
              value={vyslovnostiText}
              onChange={(e) => onVyslovnosti(e.target.value)}
              placeholder={'Zbraslavská = ZBRA-slav-ská\nŽitavský = ŽI-tav-ský'}
              className="flex-1 min-h-0 w-full resize-none rounded-lg border border-line/60 bg-black/30 p-2 text-xs font-body text-white outline-none focus:border-brand-purple"
            />
          ) : vyslovnosti.length === 0 ? (
            <p className="m-0 text-xs font-body text-muted">
              Nic v nejbližších řádcích. Seznam se píše přes „upravit“.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5 overflow-y-auto">
              {vyslovnosti.map((v) => (
                <div
                  key={v.slovo}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs border ${
                    v.zaRadku <= 2
                      ? 'border-brand-green/70 bg-brand-green/10'
                      : 'border-transparent bg-white/5'
                  }`}
                >
                  <b className="font-heading font-semibold truncate">{v.slovo}</b>
                  <span className="text-brand-green font-semibold shrink-0">{v.jak}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="text-[11px] font-body text-muted leading-relaxed">
          <div className="flex items-center gap-2 mb-1.5">
            <span>Tempo</span>
            {TEMPA.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setStranZaMinutu(x)}
                className={`rounded-pill px-2 py-0.5 border transition-colors ${
                  stranZaMinutu === x
                    ? 'border-brand-green bg-brand-green text-onAccent font-semibold'
                    : 'border-line/60 hover:border-white/60'
                }`}
              >
                {String(x).replace('.', ',')}
              </button>
            ))}
            <span>str./min</span>
          </div>
          mezerník start · šipky řádek · J jingl · ⎋ zavřít
        </div>
      </aside>

      {/* ------------------------------------------------ text vpravo */}
      <div className="flex-1 min-w-0 relative">
        {/* ČERNÝ TEXT NA BÍLÉM, JAKO TEN PAPÍR (oprava 2. 12. 2026: „to PDF
            musí být v čtecím režimu tak, jak je. Tzn. náhled černý text na
            bílém pozadí"). Čtecí režim je náhled dokumentu, ne druhá kůže
            portálu - kdo čte osm hodin, čte z papíru, ne z inverze. Tmavý
            zůstává jen panel vlevo, aby od textu odstoupil. */}
        <KlouzaciText
          radky={radky}
          misto={misto}
          vyskaRadku={54}
          velikostPx={27}
          jingly={jingly}
          onKlik={(i) => setZnak(radky[i]?.odZnaku ?? znak)}
          popisek="Text k natáčení"
        />

        {/* Blok na značce. Přes text schválně - má zastavit, ne doplnit. */}
        {blokuje && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/85">
            <div
              className="rounded-card px-10 py-8 text-center animate-pulse"
              style={{ background: blokuje.druh === 'JINGL' ? '#E08A00' : '#1FDF67', color: '#201A33' }}
            >
              <p className="m-0 text-[11px] font-heading font-bold tracking-[.16em] uppercase opacity-70">
                {blokuje.druh === 'JINGL' ? 'Jingl' : 'Nová kapitola'}
              </p>
              <p className="m-0 mt-1 text-3xl font-heading font-extrabold">{blokuje.popis}</p>
              <p className="m-0 mt-3 text-sm font-body font-semibold">
                mezerníkem pokračovat
              </p>
            </div>
          </div>
        )}

        {!bezi && !blokuje && (
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 rounded-pill bg-[#201A33]/85 px-4 py-1.5 text-xs font-body text-white">
            stojí — mezerníkem rozjet
          </div>
        )}
      </div>
    </div>
  );
}

function Box({
  popis,
  children,
  blizko = false,
  ted = false,
}: {
  popis: string;
  children: ReactNode;
  blizko?: boolean;
  ted?: boolean;
}) {
  return (
    <div
      className={`rounded-card border p-3 transition-colors ${
        ted
          ? 'border-solidProgress text-onAccent animate-pulse'
          : blizko
            ? 'border-solidProgress bg-solidProgress/10'
            : 'border-line/50 bg-surface/40'
      }`}
      style={ted ? { background: '#E08A00' } : undefined}
    >
      <p
        className={`m-0 mb-1.5 text-[10px] font-heading font-bold tracking-[.14em] uppercase ${
          ted ? 'opacity-70' : 'text-muted'
        }`}
      >
        {popis}
      </p>
      {children}
    </div>
  );
}
