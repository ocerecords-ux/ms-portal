'use client';

import { TlacitkoSmazat } from '@/components/TlacitkoSmazat';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { VyberPole } from '@/components/VyberPole';
import { usePreklad } from '@/app/(portal)/components/JazykProvider';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { PlochaProPretazeni } from '@/components/PlochaProPretazeni';

/**
 * Obrazovka Banka (zadání 17. 9. 2026: „potřebuju, ať se ta banka páruje
 * sama"). Napojení účtu, stažení pohybů a doklepnutí toho, co portál nechtěl
 * rozhodnout sám.
 */

export type NapojeniRadek = {
  id: string;
  nazev: string;
  firma: string | null;
  iban: string | null;
  stav: string;
  souhlasDo: string;
  souhlasDnu: number | null;
  posledni: string | null;
  chyba: string | null;
};

export type PohybRadek = {
  id: string;
  datum: string;
  castka: string;
  prichozi: boolean;
  vs: string | null;
  protistrana: string | null;
  zprava: string | null;
  stav: string;
  duvod: string | null;
  fakturaId: string | null;
  fakturaPopis: string | null;
  navrhInvoiceId: string | null;
  navrhPopis: string | null;
};

export type FakturaVolba = { id: string; popis: string; variableSymbol: string };

const tlacitko =
  'font-heading font-semibold text-sm rounded-lg px-4 py-2 transition-colors disabled:opacity-60';
const hlavni = `${tlacitko} bg-brand-purple text-white hover:bg-brand-purpleDeep`;
const vedlejsi = `${tlacitko} border border-line text-ink hover:bg-field`;

const STAVY: Record<string, { klic: string; trida: string }> = {
  AUTO: { klic: 'banka.stavAuto', trida: 'text-brand-green' },
  RUCNE: { klic: 'banka.stavRucne', trida: 'text-brand-green' },
  NAVRH: { klic: 'banka.stavNavrh', trida: 'text-status-progress' },
  NOVA: { klic: 'banka.stavNova', trida: 'text-muted' },
  IGNOROVANA: { klic: 'banka.stavIgnorovana', trida: 'text-muted' },
};

/**
 * Věta o nenastavené bance je JEDEN klíč (pravidlo 7 v docs/preklad-portalu.md);
 * značky {kod1} a {kod2} se při vykreslení promění v <code> s názvy proměnných.
 */
function sKody(veta: string, kody: Record<string, string>) {
  return veta.split(/(\{kod\d\})/).map((cast, i) => {
    const znacka = cast.match(/^\{(kod\d)\}$/);
    return znacka ? <code key={i}>{kody[znacka[1]]}</code> : <span key={i}>{cast}</span>;
  });
}

/** Stav schránky s upozorněními z banky - jen to, co se ukazuje na stránce. */
export type StavPostyProKlienta = {
  nastaveno: boolean;
  posledniKontrolaAt: string | null;
  posledniChyba: string | null;
};

export function BankaKlient({
  otevrenaVsem,
  nastaveno,
  posta,
  napojeni,
  pohyby,
  faktury,
}: {
  /** Sekci zatím vidí všichni Žůžo-labůžo, protože příznak nemá nikdo. */
  otevrenaVsem: boolean;
  nastaveno: boolean;
  posta: StavPostyProKlienta;
  napojeni: NapojeniRadek[];
  pohyby: PohybRadek[];
  faktury: FakturaVolba[];
}) {
  const t = usePreklad();
  const router = useRouter();
  const params = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [hlaska, setHlaska] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [vyber, setVyber] = useState<Record<string, string>>({});
  /** Výsledek zkoušky párování - viz lib/bankaZkouskaServer.ts. */
  const [zkouska, setZkouska] = useState<{
    kroky: { nazev: string; ok: boolean; detail: string }[];
    proslo: boolean;
    chyba: string | null;
  } | null>(null);

  /**
   * ČTENÍ OPRAVDOVÉHO E-MAILU NANEČISTO (19. 12. 2026: „můžu tomu věřit, že
   * to vždy přečte?"). Zkouška s napodobeným e-mailem dokáže jen to, že
   * portál rozumí tomu, co jsme si sami vymysleli — tohle se pustí na text
   * skutečného upozornění z banky. Nic se neukládá.
   */
  const [mailText, setMailText] = useState('');
  const [precteno, setPrecteno] = useState<{
    precteno: {
      castka: string;
      prichozi: boolean;
      variabilniSymbol: string | null;
      specifickySymbol: string | null;
      protistrana: string | null;
      protiucet: string | null;
      ucet: string | null;
      zprava: string | null;
    } | null;
    prirazeni: { druh: string; duvod: string; faktura: string | null } | null;
  } | null>(null);

  /**
   * REVOLUT (30. 12. 2026: „musíme nastavit synchronizaci plateb a faktur
   * zvlášť na Ltd. Máme Revolut."). Londýnská Ltd má účet v Revolutu, do
   * schránky chodí jen upozornění z Air Bank - pohyby se proto stahují z
   * jejich API. Tohle je zkouška: ukáže, co portál pod klíčem vidí a co z
   * posledních pohybů přečetl. Nic neukládá.
   */
  const [revolut, setRevolut] = useState<{
    nastaveno: boolean;
    ok: boolean;
    chyba: string | null;
    klic: {
      zacatek: string;
      delka: number;
      podepisuje: boolean;
      podpisChyba: string | null;
      podpisRadku: number;
      podpisZnaku: number;
      podpisMaHlavicku: boolean;
    } | null;
    ucty: { nazev: string; mena: string | null; firma: string | null }[];
    ukazka: {
      kdy: string;
      castka: number;
      mena: string;
      protistrana: string | null;
      reference: string | null;
      variabilniSymbol: string | null;
    }[];
    preskocene: string[];
  } | null>(null);

  async function zkusRevolut() {
    setBusy('revolut');
    setChyba(null);
    setHlaska(null);
    setRevolut(null);
    try {
      const res = await fetch('/api/admin/banka/revolut');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.revolutNepodarilo')));
        return;
      }
      setRevolut(data);
    } catch {
      setChyba(t('banka.revolutNepodarilo'));
    } finally {
      setBusy(null);
    }
  }

  /** Stáhnout pohyby z Revolutu hned, bez čekání na úlohu. */
  async function stahniRevolut() {
    setBusy('revolut-sync');
    setChyba(null);
    setHlaska(null);
    try {
      const res = await fetch('/api/admin/banka/revolut', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.revolutNepodarilo')));
        return;
      }
      setHlaska(
        t('banka.revolutStazeno', {
          nove: data?.nove ?? 0,
          sparovano: data?.sparovano ?? 0,
          navrhy: data?.navrhy ?? 0,
        }),
      );
      router.refresh();
    } catch {
      setChyba(t('banka.revolutNepodarilo'));
    } finally {
      setBusy(null);
    }
  }

  async function prectiMail() {
    setBusy('mail');
    setChyba(null);
    setHlaska(null);
    setPrecteno(null);
    try {
      const res = await fetch('/api/admin/banka/zkouska-mailu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: mailText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.mailNepodarilo')));
        return;
      }
      setPrecteno(data);
    } catch {
      setChyba(t('banka.mailNepodarilo'));
    } finally {
      setBusy(null);
    }
  }

  /** Co leží ve schránce s upozorněními - viz lib/bankaMailServer.ts. */
  const [schranka, setSchranka] = useState<{
    pruzkum: {
      slozka: string;
      odesilatel: string;
      ucet: string | null;
      celkem: number;
      nejvyssiUid: number;
      posledniUid: number;
      ceka: number;
      posledni: { od: string; predmet: string; kdy: string | null; odBanky: boolean }[];
      slozky: { cesta: string; zprav: number | null; posledni: string | null; odBanky: boolean }[];
      chyba: string | null;
    };
    kolo: { precteno: number; nove: number; sparovano: number; preskoceno: number; nerozpoznano: number; chyba: string | null } | null;
  } | null>(null);

  /**
   * CO JE VE SCHRÁNCE (19. 12. 2026). Portál se do ní podívá a hned pustí
   * jedno kolo čtení - z toho je vidět, jestli banka e-maily posílá.
   */
  async function zkontrolujSchranku() {
    setBusy('schranka');
    setChyba(null);
    setHlaska(null);
    setSchranka(null);
    try {
      const res = await fetch('/api/admin/banka/schranka', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.schrankaNepodarila')));
        return;
      }
      setSchranka(data);
      router.refresh();
    } catch {
      setChyba(t('banka.schrankaNepodarila'));
    } finally {
      setBusy(null);
    }
  }

  /**
   * ZKOUŠKA PÁROVÁNÍ NANEČISTO (19. 12. 2026: „a nemůžeme to nějak
   * vytestovat? Třeba napodobit nějaký mail z banky a vytvořit fiktivní
   * fakturu"). Všechno zkušební se po sobě zase smaže - a opravdových plateb
   * ani faktur se to nedotkne.
   */
  async function vyzkousej() {
    setBusy('zkouska');
    setChyba(null);
    setHlaska(null);
    setZkouska(null);
    try {
      const res = await fetch('/api/admin/banka/zkouska', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.zkouskaNepodarila')));
        return;
      }
      setZkouska(data);
    } catch {
      setChyba(t('banka.zkouskaNepodarila'));
    } finally {
      setBusy(null);
    }
  }

  /**
   * NAHRÁNÍ VÝPISU (29. 9. 2026). Stahování přes API skončilo - GoCardless
   * přestal brát nové zákazníky - a výpis ve formátu ABO je náhrada, která
   * nestojí na nikom třetím. Tentýž soubor jde nahrát vícekrát, pohyby se
   * nezdvojí.
   */
  async function nahrajVypis(soubor: File) {
    setBusy('import');
    setChyba(null);
    setHlaska(null);
    try {
      const fd = new FormData();
      fd.append('vypis', soubor);
      const res = await fetch('/api/admin/banka/import', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.vypisNepodarilo')));
        return;
      }
      // Každá část je svůj klíč se značkou (pravidlo 7) - není to jedna
      // věta, ale výčet oddělený tečkami, který se poskládá až tady.
      const casti = [
        t('banka.vypisNacten', { pocet: data.stazeno }),
        data.nove ? t('banka.vypisNovych', { pocet: data.nove }) : t('banka.vypisNicNoveho'),
        data.sparovano ? t('banka.vypisSparovano', { pocet: data.sparovano }) : null,
        data.navrhy ? t('banka.vypisNavrhy', { pocet: data.navrhy }) : null,
      ].filter(Boolean);
      setHlaska(`${casti.join(' · ')}.`);
      router.refresh();
    } catch {
      setChyba(t('banka.vypisNepodarilo'));
    } finally {
      setBusy(null);
    }
  }

  // Návrat z banky: portál si doťukne, jestli je souhlas potvrzený, a rovnou
  // stáhne první pohyby - ať člověk nemusí klikat podruhé.
  useEffect(() => {
    if (params?.get('hotovo') !== '1') return;
    let platne = true;
    (async () => {
      setBusy('navrat');
      try {
        await fetch('/api/admin/banka/dokoncit', { method: 'POST' });
        const res = await fetch('/api/admin/banka/sync', { method: 'POST' });
        const data = await res.json().catch(() => null);
        if (!platne) return;
        setHlaska(
          res.ok
            ? t('banka.napojenoStazeno', { nove: data?.nove ?? 0, sparovano: data?.sparovano ?? 0 })
            : t('banka.napojenoBezStazeni'),
        );
      } finally {
        if (platne) {
          setBusy(null);
          router.replace('/admin/doklady/banka');
          router.refresh();
        }
      }
    })();
    return () => {
      platne = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  async function napoj() {
    setBusy('napojeni');
    setChyba(null);
    try {
      const res = await fetch('/api/admin/banka/napojeni', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Air Bank' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.link) {
        setChyba(hlaskaChyby(data, t, t('banka.napojeniSelhalo')));
        return;
      }
      // Odsud se jde do internetového bankovnictví; zpátky to pustí samo.
      window.location.href = data.link;
    } finally {
      setBusy(null);
    }
  }

  async function stahni() {
    setBusy('sync');
    setChyba(null);
    setHlaska(null);
    try {
      const res = await fetch('/api/admin/banka/sync', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.stazeniSelhalo')));
        return;
      }
      const chyby: string[] = data?.chyby ?? [];
      setHlaska(
        t('banka.stazenoHlaska', {
          nove: data?.nove ?? 0,
          sparovano: data?.sparovano ?? 0,
          navrhy: data?.navrhy ?? 0,
        }),
      );
      if (chyby.length > 0) setChyba(chyby.join(' '));
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function rozhodni(id: string, akce: 'sparovat' | 'ignorovat' | 'odparovat', invoiceId?: string | null) {
    setBusy(id);
    setChyba(null);
    try {
      const res = await fetch(`/api/admin/banka/pohyb/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ akce, invoiceId: invoiceId ?? null }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setChyba(hlaskaChyby(data, t, t('banka.ulozeniSelhalo')));
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function odpoj(id: string) {
    setBusy(id);
    try {
      await fetch(`/api/admin/banka/napojeni?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const cekajici = pohyby.filter((p) => p.stav === 'NAVRH' || (p.stav === 'NOVA' && p.prichozi));
  const zbytek = pohyby.filter((p) => !cekajici.includes(p));

  return (
    <div className="flex flex-col gap-6">
      {otevrenaVsem && (
        <div className="rounded-card border border-status-progress bg-status-progress/10 px-4 py-3 text-sm font-body text-ink">
          <p className="m-0 font-semibold">{t('banka.vidiKazdyNadpis')}</p>
          <p className="m-0 mt-1 text-muted">{t('banka.vidiKazdyPopis')}</p>
        </div>
      )}

      {!nastaveno && (
        <div className="rounded-card border border-line bg-tint px-4 py-3 text-sm font-body text-ink">
          <p className="m-0 font-semibold">{t('banka.nenastavenoNadpis')}</p>
          <p className="m-0 mt-1 text-muted">
            {sKody(t('banka.nenastavenoPopis'), {
              kod1: 'GOCARDLESS_SECRET_ID',
              kod2: 'GOCARDLESS_SECRET_KEY',
            })}
          </p>
        </div>
      )}

      <div className="rounded-card border border-line bg-tint px-4 py-3 text-sm font-body text-ink">
        <p className="m-0 font-semibold">
          {posta.nastaveno ? t('banka.parovaniBezi') : t('banka.parovaniNebezi')}
        </p>
        <p className="m-0 mt-1 text-muted">
          {posta.nastaveno
            ? `${t('banka.parovaniKazdeDveMinuty')} ${
                posta.posledniKontrolaAt
                  ? t('banka.parovaniNaposledy', { kdy: posta.posledniKontrolaAt })
                  : t('banka.parovaniZatimNedival')
              }`
            : sKody(t('banka.parovaniJakZapnout'), {
                kod1: 'BANKA_IMAP_HOST',
                kod2: 'BANKA_IMAP_USER',
                kod3: 'BANKA_IMAP_PASSWORD',
              })}
        </p>
        {posta.posledniChyba && <p className="m-0 mt-1 text-status-danger">{posta.posledniChyba}</p>}
      </div>

      {hlaska && (
        <p className="rounded-card border border-line bg-field px-4 py-3 text-sm font-body text-ink m-0">{hlaska}</p>
      )}
      {chyba && (
        <p className="rounded-card border border-status-danger bg-status-danger/10 px-4 py-3 text-sm font-body text-status-danger m-0">
          {chyba}
        </p>
      )}

      <PlochaProPretazeni
        onSoubory={(soubory) => void nahrajVypis(soubory[0])}
        vypnuto={busy !== null}
        popisek={t('obecne.pustteSoubor')}
      >
      <section className="rounded-card border border-line bg-surface p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="font-display text-xl text-ink m-0">{t('banka.napojeneUcty')}</h2>
          <div className="flex items-center gap-2 flex-wrap">
            {/* NAHRÁT VÝPIS je záloha, ne hlavní cesta: pohyby chodí samy
                z upozornění banky e-mailem (viz proužek nahoře). Hodí se na
                dotažení historie a na záchranu, kdyby výpadek spolkl e-mail. */}
            <label
              className={`${vedlejsi} cursor-pointer ${busy !== null ? 'opacity-60 pointer-events-none' : ''}`}
              title={t('banka.nahratVypisTitle')}
            >
              {busy === 'import' ? t('banka.nahravam') : t('banka.nahratVypis')}
              <input
                type="file"
                accept=".gpc,.abo,.txt,text/plain"
                className="hidden"
                disabled={busy !== null}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void nahrajVypis(f);
                }}
              />
            </label>
            <button type="button" onClick={stahni} disabled={!nastaveno || busy !== null} className={vedlejsi}>
              {busy === 'sync' ? t('banka.stahuju') : t('banka.stahnoutPohyby')}
            </button>
            <button
              type="button"
              onClick={zkontrolujSchranku}
              disabled={busy !== null}
              className={vedlejsi}
              title={t('banka.schrankaTitle')}
            >
              {busy === 'schranka' ? t('banka.koukamDoSchranky') : t('banka.zkontrolovatSchranku')}
            </button>
            <button
              type="button"
              onClick={vyzkousej}
              disabled={busy !== null}
              className={vedlejsi}
              title={t('banka.vyzkousetTitle')}
            >
              {busy === 'zkouska' ? t('banka.zkousim') : t('banka.vyzkouset')}
            </button>
            <button type="button" onClick={napoj} disabled={!nastaveno || busy !== null} className={hlavni}>
              {busy === 'napojeni' ? t('banka.pripravuju') : t('banka.napojitUcet')}
            </button>
          </div>
        </div>

        {/* REVOLUT. Účet londýnské Ltd nechodí do schránky, bere se z jejich
            API - tohle ukáže, co pod klíčem vidíme a co z pohybů čteme. */}
        <details className="rounded-card border border-line bg-field/40 p-4">
          <summary className="font-heading font-semibold text-sm text-muted uppercase tracking-wide cursor-pointer">
            {t('banka.revolutNadpis')}
          </summary>
          <div className="flex flex-col gap-2 mt-3">
            <p className="text-sm font-body text-muted m-0">{t('banka.revolutPopis')}</p>
            <div className="flex items-center gap-2 flex-wrap">
              <button type="button" onClick={zkusRevolut} disabled={busy !== null} className={vedlejsi}>
                {busy === 'revolut' ? t('banka.zkousim') : t('banka.revolutVyzkouset')}
              </button>
              <button type="button" onClick={stahniRevolut} disabled={busy !== null} className={vedlejsi}>
                {busy === 'revolut-sync' ? t('banka.stahuju') : t('banka.revolutStahnout')}
              </button>
            </div>

            {revolut && !revolut.nastaveno && (
              <p className="text-sm font-body text-danger m-0">{t('banka.revolutBezKlice')}</p>
            )}
            {revolut?.chyba && <p className="text-sm font-body text-danger m-0">{revolut.chyba}</p>}

            {/* Otisk klice - zacatek a delka. Cely klic se nikde neukazuje. */}
            {revolut?.klic && (
              <p className="text-sm font-body text-muted m-0">
                {t('banka.revolutKlic', {
                  zacatek: revolut.klic.zacatek,
                  delka: revolut.klic.delka,
                })}
                {revolut.klic.podepisuje
                  ? ` · ${t('banka.revolutPodepisuje', {
                      radku: revolut.klic.podpisRadku,
                      znaku: revolut.klic.podpisZnaku,
                      hlavicka: revolut.klic.podpisMaHlavicku ? 'ano' : 'ne',
                    })}`
                  : ''}
                {revolut.klic.podpisChyba
                  ? ` · ${t('banka.revolutPodpisChyba', { chyba: revolut.klic.podpisChyba })}`
                  : ''}
              </p>
            )}

            {revolut?.ok && (
              <>
                <p className="text-sm font-body text-ink m-0">
                  {t('banka.revolutUcty', { pocet: revolut.ucty.length })}
                </p>
                <ul className="flex flex-col gap-1 m-0 p-0 list-none text-sm font-body">
                  {revolut.ucty.map((u, i) => (
                    <li key={i} className="text-muted">
                      {u.nazev}
                      {u.mena ? ` · ${u.mena}` : ''}
                      {u.firma ? ` · ${u.firma}` : ` · ${t('banka.revolutBezFirmy')}`}
                    </li>
                  ))}
                </ul>

                {revolut.ukazka.length > 0 && (
                  <ul className="flex flex-col gap-1 m-0 p-0 list-none text-sm font-body">
                    {revolut.ukazka.map((u, i) => (
                      <li key={i} className="text-muted">
                        {u.kdy.slice(0, 10)} · {(u.castka / 100).toFixed(2)} {u.mena}
                        {u.protistrana ? ` · ${u.protistrana}` : ''}
                        {u.reference ? ` · ${u.reference}` : ''}
                        {u.variabilniSymbol ? ` · VS ${u.variabilniSymbol}` : ''}
                      </li>
                    ))}
                  </ul>
                )}

                {revolut.preskocene.length > 0 && (
                  <p className="text-sm font-body text-muted m-0">
                    {t('banka.revolutPreskocene', { pocet: revolut.preskocene.length })}
                  </p>
                )}
              </>
            )}
          </div>
        </details>

        {/* ČTENÍ OPRAVDOVÉHO E-MAILU. Vedle zkoušky s napodobeným mailem je
            tohle to, čemu se dá věřit: text, který banka opravdu poslala. */}
        <details className="rounded-card border border-line bg-field/40 p-4">
          <summary className="font-heading font-semibold text-sm text-muted uppercase tracking-wide cursor-pointer">
            {t('banka.mailNadpis')}
          </summary>
          <div className="flex flex-col gap-2 mt-3">
            <p className="text-sm font-body text-muted m-0">{t('banka.mailPopis')}</p>
            <textarea
              value={mailText}
              onChange={(e) => setMailText(e.target.value)}
              rows={6}
              placeholder={t('banka.mailPlaceholder')}
              className="w-full rounded-lg border border-line bg-field px-3 py-2 text-ink font-body text-sm outline-none"
            />
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={prectiMail}
                disabled={busy !== null || mailText.trim().length === 0}
                className={vedlejsi}
              >
                {busy === 'mail' ? t('banka.ctu') : t('banka.prectiMail')}
              </button>
              {precteno && (
                <button
                  type="button"
                  className="text-sm font-body text-muted underline"
                  onClick={() => {
                    setPrecteno(null);
                    setMailText('');
                  }}
                >
                  {t('obecne.zavrit')}
                </button>
              )}
            </div>

            {precteno && !precteno.precteno && (
              <p className="text-sm font-body text-danger m-0">{t('banka.mailNerozumim')}</p>
            )}

            {precteno?.precteno && (
              <ul className="flex flex-col gap-1 m-0 p-0 list-none text-sm font-body">
                <li>
                  <span className="text-muted">{t('banka.mailCastka')}: </span>
                  <span className="text-ink">
                    {precteno.precteno.castka}{' '}
                    {precteno.precteno.prichozi ? t('banka.mailPrichozi') : t('banka.mailOdchozi')}
                  </span>
                </li>
                <li>
                  <span className="text-muted">{t('banka.mailVs')}: </span>
                  <span className="text-ink">{precteno.precteno.variabilniSymbol ?? '—'}</span>
                </li>
                <li>
                  <span className="text-muted">{t('banka.mailProtistrana')}: </span>
                  <span className="text-ink">{precteno.precteno.protistrana ?? '—'}</span>
                </li>
                <li>
                  <span className="text-muted">{t('banka.mailUcet')}: </span>
                  <span className="text-ink">
                    {precteno.precteno.ucet ?? '—'} · {precteno.precteno.protiucet ?? '—'}
                  </span>
                </li>
                {precteno.prirazeni && (
                  <li>
                    <span className="text-muted">{t('banka.mailPrirazeni')}: </span>
                    <span className={precteno.prirazeni.druh === 'presna' ? 'text-status-done' : 'text-ink'}>
                      {precteno.prirazeni.faktura ? `${precteno.prirazeni.faktura} — ` : ''}
                      {precteno.prirazeni.duvod}
                    </span>
                  </li>
                )}
              </ul>
            )}
          </div>
        </details>

        {schranka && (
          <div className="rounded-card border border-line bg-field/60 p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="font-heading font-semibold text-ink">
                {t('banka.schrankaNadpis', { ucet: schranka.pruzkum.ucet ?? '—', slozka: schranka.pruzkum.slozka })}
              </span>
              <button
                type="button"
                className="text-sm font-body text-muted underline"
                onClick={() => setSchranka(null)}
              >
                {t('obecne.zavrit')}
              </button>
            </div>

            {schranka.pruzkum.chyba ? (
              <p className="text-sm font-body text-danger m-0">{schranka.pruzkum.chyba}</p>
            ) : (
              <>
                <p className="text-sm font-body text-muted m-0">
                  {t('banka.schrankaPocty', {
                    celkem: schranka.pruzkum.celkem,
                    ceka: schranka.pruzkum.ceka,
                    odesilatel: schranka.pruzkum.odesilatel,
                  })}
                </p>
                {schranka.kolo && (
                  <p className="text-sm font-body text-muted m-0">
                    {t('banka.schrankaKolo', {
                      precteno: schranka.kolo.precteno,
                      nove: schranka.kolo.nove,
                      sparovano: schranka.kolo.sparovano,
                      preskoceno: schranka.kolo.preskoceno,
                      nerozpoznano: schranka.kolo.nerozpoznano,
                    })}
                  </p>
                )}
                {schranka.kolo?.chyba && (
                  <p className="text-sm font-body text-danger m-0">{schranka.kolo.chyba}</p>
                )}
                <span className="text-xs font-heading font-semibold uppercase tracking-wide text-muted">
                  {t('banka.schrankaPosledni')}
                </span>
                {schranka.pruzkum.posledni.length === 0 ? (
                  <p className="text-sm font-body text-muted m-0">{t('banka.schrankaPrazdna')}</p>
                ) : (
                  <ul className="flex flex-col gap-1 m-0 p-0 list-none">
                    {schranka.pruzkum.posledni.map((z, i) => (
                      <li key={i} className="flex gap-2 text-sm font-body min-w-0">
                        <span className={z.odBanky ? 'text-status-done' : 'text-muted'}>
                          {z.odBanky ? '✓' : '·'}
                        </span>
                        <span className="min-w-0">
                          <span className="text-ink">{z.kdy ? new Date(z.kdy).toLocaleString('cs-CZ') : '—'}</span>{' '}
                          <span className="text-muted">
                            {z.od} · {z.predmet}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {schranka.pruzkum.slozky.length > 0 && (
                  <>
                    <span className="text-xs font-heading font-semibold uppercase tracking-wide text-muted">
                      {t('banka.schrankaSlozky')}
                    </span>
                    <ul className="flex flex-col gap-1 m-0 p-0 list-none">
                      {schranka.pruzkum.slozky.map((s) => (
                        <li key={s.cesta} className="flex gap-2 text-sm font-body min-w-0">
                          <span className={s.odBanky ? 'text-status-done' : 'text-muted'}>
                            {s.odBanky ? '✓' : '·'}
                          </span>
                          <span className="min-w-0">
                            <span className="text-ink">{s.cesta}</span>{' '}
                            <span className="text-muted">
                              {t('banka.schrankaSlozkaPocet', { pocet: s.zprav ?? 0 })}
                              {s.posledni
                                ? ` · ${new Date(s.posledni).toLocaleString('cs-CZ')}`
                                : ''}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {zkouska && (
          <div className="rounded-card border border-line bg-field/60 p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span
                className={`font-heading font-semibold ${zkouska.proslo ? 'text-status-done' : 'text-danger'}`}
              >
                {zkouska.proslo ? t('banka.zkouskaProsla') : t('banka.zkouskaNeprosla')}
              </span>
              <button
                type="button"
                className="text-sm font-body text-muted underline"
                onClick={() => setZkouska(null)}
              >
                {t('obecne.zavrit')}
              </button>
            </div>
            {zkouska.chyba && <p className="text-sm font-body text-danger m-0">{zkouska.chyba}</p>}
            <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
              {zkouska.kroky.map((k, i) => (
                <li key={i} className="flex gap-2 text-sm font-body">
                  <span className={k.ok ? 'text-status-done' : 'text-danger'}>{k.ok ? '✓' : '✕'}</span>
                  <span className="min-w-0">
                    <span className="text-ink font-heading font-semibold">{k.nazev}</span>{' '}
                    <span className="text-muted">{k.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs font-body text-muted m-0">{t('banka.zkouskaUklid')}</p>
          </div>
        )}

        {napojeni.length === 0 ? (
          <p className="text-sm font-body text-muted m-0">{t('banka.zadnyUcet')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {napojeni.map((n) => (
              <div key={n.id} className="rounded-card border border-line bg-field/60 px-4 py-3 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="font-heading font-semibold text-ink">
                    {n.nazev}
                    {n.firma ? ` · ${n.firma}` : ''}
                  </span>
                  {/* Odpojením se ztratí i souhlas v bance - znovu se napojuje
                      přes přihlášení do Air Banky, tak ať to není na jedno
                      kliknutí (18. 9. 2026). */}
                  <TlacitkoSmazat
                    onSmazat={() => odpoj(n.id)}
                    disabled={busy !== null}
                    popisek={t('banka.odpojit')}
                    otazka={t('banka.opravduOdpojit')}
                    trida="text-xs"
                  />
                </div>
                <p className="text-xs font-body text-muted m-0">
                  {n.iban ? `${n.iban} · ` : ''}
                  {n.stav === 'AKTIVNI' && t('banka.souhlasPlatiDo', { datum: n.souhlasDo })}
                  {n.stav === 'CEKA' && t('banka.souhlasCeka')}
                  {n.stav === 'VYPRSELO' && t('banka.souhlasVyprsel')}
                  {n.posledni ? ` · ${t('banka.naposledyStazeno', { kdy: n.posledni })}` : ''}
                </p>
                {typeof n.souhlasDnu === 'number' && n.souhlasDnu <= 14 && n.stav === 'AKTIVNI' && (
                  <p className="text-xs font-body text-status-progress m-0">
                    {t('banka.souhlasKonci', { dnu: Math.max(0, n.souhlasDnu) })}
                  </p>
                )}
                {n.chyba && (
                  <p className="text-xs font-body text-status-danger m-0">
                    {t('banka.posledniStazeni', { chyba: n.chyba })}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      </PlochaProPretazeni>

      <section className="rounded-card border border-line bg-surface p-5 flex flex-col gap-4">
        <h2 className="font-display text-xl text-ink m-0">{t('banka.cekaNaTebe')}</h2>
        {cekajici.length === 0 ? (
          <p className="text-sm font-body text-muted m-0">{t('banka.nicNevisi')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {cekajici.map((p) => (
              <div key={p.id} className="rounded-card border border-line bg-field/60 px-4 py-3 flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <span className="font-heading font-semibold text-ink">
                    {p.castka} · {p.protistrana || t('banka.bezNazvu')}
                  </span>
                  <span className="text-xs font-body text-muted">
                    {p.datum}
                    {p.vs ? ` · ${t('banka.vs', { vs: p.vs })}` : ''}
                  </span>
                </div>
                {p.zprava && <p className="text-xs font-body text-muted m-0">{p.zprava}</p>}
                {p.duvod && <p className="text-xs font-body text-status-progress m-0">{p.duvod}</p>}
                <div className="flex items-center gap-2 flex-wrap">
                  <VyberPole
                    value={vyber[p.id] ?? p.navrhInvoiceId ?? ''}
                    onChange={(e) => setVyber((s) => ({ ...s, [p.id]: e.target.value }))}
                    className="flex-1 min-w-[240px] rounded-lg border border-line bg-surface px-3 py-2 text-sm font-body text-ink"
                  >
                    <option value="">{t('banka.vyberteFakturu')}</option>
                    {faktury.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.popis}
                      </option>
                    ))}
                  </VyberPole>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => rozhodni(p.id, 'sparovat', vyber[p.id] ?? p.navrhInvoiceId)}
                    className={hlavni}
                  >
                    {t('banka.oznacitUhrazenou')}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => rozhodni(p.id, 'ignorovat')}
                    className={vedlejsi}
                  >
                    {t('banka.neniKFakture')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-card border border-line bg-surface p-5 flex flex-col gap-3">
        <h2 className="font-display text-xl text-ink m-0">{t('banka.posledniPohyby')}</h2>
        {zbytek.length === 0 ? (
          <p className="text-sm font-body text-muted m-0">{t('banka.nicStazeno')}</p>
        ) : (
          <div className="divide-y divide-line">
            {zbytek.map((p) => {
              const stav = STAVY[p.stav] ?? STAVY.NOVA;
              return (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex flex-col">
                    <span className="text-sm font-body text-ink">
                      {p.datum} · {p.castka} · {p.protistrana || '—'}
                    </span>
                    <span className="text-xs font-body text-muted">
                      {p.fakturaPopis
                        ? t('banka.fakturaPopis', { popis: p.fakturaPopis })
                        : p.zprava || (p.vs ? t('banka.vs', { vs: p.vs }) : '')}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-xs font-heading ${stav.trida}`}>{t(stav.klic)}</span>
                    {(p.stav === 'AUTO' || p.stav === 'RUCNE') && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => rozhodni(p.id, 'odparovat')}
                        className="text-xs font-heading text-muted hover:text-status-danger"
                      >
                        {t('banka.odparovat')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
