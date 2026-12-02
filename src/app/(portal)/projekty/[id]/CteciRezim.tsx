'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  blizkeZnacky,
  kapitolaVMiste,
  nactiVyslovnosti,
  vyslovnostiPred,
  type MistoVTextu,
  type RadekTextu,
} from '@/lib/sledovaniTextu';

/**
 * PANEL ČTECÍHO REŽIMU (zadání 2. 12. 2026: „jen bych dal na levou stranu
 * informační panel, kde budou svítit upozornění. Výslovnosti a jingly, číslo
 * kapitoly, ve které se nacházíme, a za kolik stran bude jingl nebo nová
 * kapitola — vždycky by to tam mělo bloknout").
 *
 * TEXT TADY NENÍ. Ten vede karta s PDF, která se ve čtecím režimu roztáhne
 * přes celou obrazovku - je to pořád ten původní dokument, ne jeho opis
 * (oprava 2. 12. 2026: „a hlavně to není to originální pdf"). Tahle
 * komponenta je jen ten pruh vlevo, co na obrazovce zbyl.
 *
 * Proto se tu taky nic neposouvá: o jízdu textu se stará VoditkoVPdf.
 */

type Props = {
  radky: RadekTextu[];
  /** Kolikátý znak se právě čte - z přehrávače nebo z tempa. */
  znak: number;
  misto: MistoVTextu;
  jingly: number[];
  onJingly: (jingly: number[]) => void;
  vyslovnostiText: string;
  onVyslovnosti: (text: string) => void;
  onZavri: () => void;
  nazevProjektu: string;
};

export function PanelCteni({
  radky,
  znak,
  misto,
  jingly,
  onJingly,
  vyslovnostiText,
  onVyslovnosti,
  onZavri,
  nazevProjektu,
}: Props) {
  const [nastaveni, setNastaveni] = useState(false);
  /** Značky, které už zvukař odklepl - jinak by blok visel pořád. */
  const [odklepnute, setOdklepnute] = useState<number[]>([]);

  const kapitola = useMemo(() => kapitolaVMiste(radky, znak), [radky, znak]);
  const znacky = useMemo(() => blizkeZnacky(radky, znak, jingly), [radky, znak, jingly]);
  const vyslovnosti = useMemo(
    () => vyslovnostiPred(radky, misto.index, nactiVyslovnosti(vyslovnostiText)),
    [radky, misto.index, vyslovnostiText],
  );

  const blokuje = znacky.find((z) => z.stran <= 0.02 && !odklepnute.includes(z.radek)) ?? null;

  /** Klávesy: zavřít, odklepnout blok, označit jingl na aktuálním řádku. */
  useEffect(() => {
    function klavesa(e: KeyboardEvent) {
      const cil = e.target as HTMLElement | null;
      if (cil && (cil.tagName === 'TEXTAREA' || cil.tagName === 'INPUT')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onZavri();
      } else if (e.key === ' ' && blokuje) {
        e.preventDefault();
        setOdklepnute((s) => [...s, blokuje.radek]);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        const i = misto.index;
        onJingly(jingly.includes(i) ? jingly.filter((x) => x !== i) : [...jingly, i]);
      }
    }
    window.addEventListener('keydown', klavesa);
    return () => window.removeEventListener('keydown', klavesa);
  }, [onZavri, blokuje, misto.index, jingly, onJingly]);

  const strana = radky[misto.index]?.strana ?? 0;

  return (
    <>
      <aside className="fixed left-0 top-0 bottom-0 w-[310px] z-[91] bg-[#0C0A16] text-white border-r border-line/40 p-4 flex flex-col gap-3 overflow-hidden">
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

        <p className="m-0 text-[11px] font-body text-muted leading-relaxed">
          J označí jingl na řádku, kde zrovna jsme · ⎋ zavře
        </p>
      </aside>

      {/*
       * BLOK NA ZNAČCE (zadání: „vždycky by to tam mělo bloknout"). Leží přes
       * text schválně - má zastavit, ne doplnit. Odklepne se mezerníkem.
       */}
      {blokuje && (
        <div className="fixed inset-0 left-[310px] z-[92] flex items-center justify-center bg-white/85">
          <div
            className="rounded-card px-10 py-8 text-center animate-pulse"
            style={{
              background: blokuje.druh === 'JINGL' ? '#E08A00' : '#1FDF67',
              color: '#201A33',
            }}
          >
            <p className="m-0 text-[11px] font-heading font-bold tracking-[.16em] uppercase opacity-70">
              {blokuje.druh === 'JINGL' ? 'Jingl' : 'Nová kapitola'}
            </p>
            <p className="m-0 mt-1 text-3xl font-heading font-extrabold">{blokuje.popis}</p>
            <p className="m-0 mt-3 text-sm font-body font-semibold">mezerníkem pokračovat</p>
          </div>
        </div>
      )}
    </>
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
