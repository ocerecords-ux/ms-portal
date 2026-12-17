'use client';

import { useState } from 'react';
import { UkazkyHerce } from '@/components/PrehravacUkazky';
import type { RoleVNabidce } from '@/lib/obsazeniNabidkyServer';
import type { Jazyk } from '@/lib/jazyk';

/**
 * CASTING NA NABÍDCE (zadání 5. 12. 2026: „potřebuju v některých případech
 * poslat s nabídkou na klienta i výběr hlasů… někdy je třeba v rádiovém
 * spotu i rozepsat obsazení"; pojmenování 5. 12. 2026: „nazvěme to casting -
 * ne hlas").
 *
 * JEDNA SEKCE NA OBOJÍ. Role s jediným hlasem je rozpis obsazení - jen se
 * přečte. Role s víc hlasy je výběr. Klient tak v jednom spotu vidí, že
 * MUŽ 1 je daný a ŽENA je na jeho rozhodnutí, aniž by mu to někdo musel
 * vysvětlovat mailem.
 *
 * VYBRAT JDE VÍC HLASŮ (5. 12. 2026: „a dejme možnost vybrat hlasy").
 * Klepnutí hlas zapne, druhé vypne - castingem se často vybírá dvojice,
 * nebo se nechává užší výběr k doladění. Co je vybrané, se propisuje mezi
 * herce projektu; zařizuje to server, viz propisVybraneDoProjektu.
 *
 * UKÁZKA JE NEPOVINNÁ. Bez ní zůstane řádek se jménem - obsazení se posílá
 * i bez poslechu.
 *
 * UKÁZEK MÁ HEREC VÍC (5. 12. 2026). Přepínají se číslovanými puntíky nad
 * přehrávačem - UkazkyHerce to umí stejně jako v nabídkové prezentaci, takže
 * klient zná ovládání odjinud.
 *
 * VÝBĚR JDE ZMĚNIT, dokud nabídka není schválená; po schválení se jen
 * ukazuje, co je vybrané.
 */
/**
 * Jak se ukázka jmenuje KLIENTOVI: nijak.
 *
 * V knihovně se demo jmenuje „ANDREA ELSNEROVÁ_4", což je nad přehrávačem
 * podruhé totéž jméno, verzálkami a s podtržítkem. Chvíli tu místo toho
 * stálo „Ukázka 1", jenže i to je navíc (5. 12. 2026: „nemusí tam už být
 * nápis ukázka 1, když se přepínají ta čísla u ukázky") - kolikátá ukázka
 * hraje, říká zelený puntík nad přehrávačem.
 */
function ukazkyProKlienta(ukazky: RoleVNabidce['hlasy'][number]['ukazky']) {
  return ukazky.map((u) => ({ ...u, nazev: '' }));
}

export function Obsazeni({
  token,
  role: pocatecni,
  jazyk,
  lzeVybirat,
  rozhodnutoAt,
  bezVyberu,
  jenPoslech = false,
  hlasyToken = null,
}: {
  token: string;
  role: RoleVNabidce[];
  jazyk: Jazyk;
  /** Schválená nabídka se už nemění - pak je to jen k přečtení. */
  lzeVybirat: boolean;
  /** Kdy klient casting odklepl; prázdné = ještě nerozhodl. */
  rozhodnutoAt: string | null;
  /** Odklepl, že si nevybral a chce další hlasy. */
  bezVyberu: boolean;
  /**
   * PŘEPOSLANÁ STRÁNKA JEN S HLASY (6. 12. 2026: „když to pošlu na agenturu,
   * tak on to může zkopírovat a poslat přímo na klienta").
   *
   * Tohle je ta přeposlaná podoba: jen poslech. Klient agentury si tu nic
   * neschvaluje (rozhodnuto 8. 12. 2026: „když to agentura posílá klientovi,
   * tak by klient neměl nic schvalovat") - casting odklepává agentura, která
   * je naším odběratelem. Není vidět ani to, co má zatím zaškrtnuté: to je
   * její věc, ne jejího klienta.
   */
  jenPoslech?: boolean;
  /**
   * TOKEN PŘEPOSLANÉ STRÁNKY (17. 12. 2026: „potřebuju, ať hlasy v nabídce
   * může klient přeposlat dál i jednotlivě").
   *
   * S ním se u každého hlasu nabídne vlastní odkaz - `?hlas=<id>` otevře
   * přeposlanou stránku jen s tím jedním. Na samotné přeposlané stránce
   * token nechodí: tam už se dál neposílá.
   */
  hlasyToken?: string | null;
}) {
  const en = jazyk === 'en';
  /** U kterého hlasu se právě zkopíroval odkaz - jen kvůli popisku. */
  const [zkopirovanyHlas, setZkopirovanyHlas] = useState<string | null>(null);

  /**
   * Odkaz na JEDEN hlas. Adresa se skládá v prohlížeči, ne na serveru:
   * portál běží na víc adresách a odkaz má vést tam, odkud se člověk dívá.
   */
  async function posliHlasDal(hlasId: string) {
    if (!hlasyToken || typeof window === 'undefined') return;
    const odkaz = `${window.location.origin}/hlasy/${hlasyToken}?hlas=${hlasId}`;
    try {
      await navigator.clipboard.writeText(odkaz);
      setZkopirovanyHlas(hlasId);
      window.setTimeout(() => setZkopirovanyHlas(null), 2500);
    } catch {
      // Když schránka nejde, otevře se aspoň stránka a adresa je v řádku.
      window.open(odkaz, '_blank', 'noopener');
    }
  }
  const [role, setRole] = useState(pocatecni);
  const [hraje, setHraje] = useState<string | null>(null);
  const [pracuje, setPracuje] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  /**
   * ROZHODNUTÍ O CASTINGU, ODDĚLENÉ OD CENY (zadání 5. 12. 2026). Drží se
   * tady, aby se stránka po odklepnutí nemusela načítat znovu.
   */
  const [rozhodnuto, setRozhodnuto] = useState<string | null>(rozhodnutoAt);
  const [zadny, setZadny] = useState(bezVyberu);

  if (role.length === 0) return null;

  async function vyber(roleId: string, hlasId: string) {
    setPracuje(hlasId);
    setChyba(null);
    // Překlopí se hned, ať to pod rukou nelaguje; když zápis selže, vrátí se
    // to zpátky a klient dostane větu, co se stalo.
    const puvodni = role;
    // Přepíná se, nevybírá jeden z - viz hlavička. Ostatní hlasy zůstanou,
    // jak byly.
    setRole((r) =>
      r.map((x) =>
        x.id === roleId
          ? { ...x, hlasy: x.hlasy.map((h) => (h.id === hlasId ? { ...h, vybrano: !h.vybrano } : h)) }
          : x,
      ),
    );
    try {
      const res = await fetch(`/api/nabidka/${token}/hlas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleId, hlasId }),
      });
      if (!res.ok) {
        setRole(puvodni);
        setChyba(en ? 'The choice could not be saved.' : 'Výběr se nepodařilo uložit.');
      }
    } catch {
      setRole(puvodni);
      setChyba(en ? 'The choice could not be saved.' : 'Výběr se nepodařilo uložit.');
    } finally {
      setPracuje(null);
    }
  }

  async function rozhodni(akce: 'POTVRDIT' | 'ZADNY' | 'ZPET') {
    setPracuje(akce);
    setChyba(null);
    try {
      const res = await fetch(`/api/nabidka/${token}/casting`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ akce }),
      });
      if (!res.ok) {
        setChyba(en ? 'It could not be saved.' : 'Nepodařilo se to uložit.');
        return;
      }
      setRozhodnuto(akce === 'ZPET' ? null : new Date().toISOString());
      setZadny(akce === 'ZADNY');
    } catch {
      setChyba(en ? 'It could not be saved.' : 'Nepodařilo se to uložit.');
    } finally {
      setPracuje(null);
    }
  }

  /*
   * JE Z ČEHO VYBÍRAT? Rozhoduje počet hlasů v celém castingu, ne v jedné
   * roli (oprava 5. 12. 2026). Tři hlasy na výběr se často zapíšou jako tři
   * řádky bez role - podle role by se u žádného z nich tlačítko neukázalo.
   * U jediného hlasu není co vybírat, tam zůstává prostý řádek.
   */
  const pocetHlasu = role.reduce((p, r) => p + r.hlasy.length, 0);
  // Po odklepnutí se výběr zamkne; „Změnit" ho zase odemkne.
  const vybiratelne = lzeVybirat && !jenPoslech && pocetHlasu > 1 && !rozhodnuto;
  const vybranych = role.reduce((p, r) => p + r.hlasy.filter((h) => h.vybrano).length, 0);

  /** Kolikátý je ten hlas v celém castingu - podle toho se kreslí křivka. */
  function poradiHlasu(roleId: string, hlasId: string): number {
    let i = 0;
    for (const r of role) {
      for (const h of r.hlasy) {
        if (r.id === roleId && h.id === hlasId) return i;
        i += 1;
      }
    }
    return i;
  }

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm p-6 flex flex-col gap-4">
      <div>
        <span className="text-xs font-heading text-muted uppercase tracking-wide">
          {/* Texty jsou tady, ne ve slovníku: lib/jazyk.ts si drží paralelní
              překladová dávka. Až doběhne, přestěhují se. */}
          {/* Jmenuje se to CASTING, ať je to rozpis obsazení, nebo výběr
              hlasů (zadání 5. 12. 2026) - klient i produkce tomu tak říkají. */}
          Casting
        </span>
        {vybiratelne && (
          <p className="text-sm font-body text-muted m-0 mt-1">
            {en
              ? 'Listen and tick the voices you want — you can pick more than one. We will plan with them.'
              : 'Poslechněte si hlasy a zaškrtněte, které chcete — klidně víc než jeden. S nimi pak budeme plánovat.'}
          </p>
        )}
        {jenPoslech && (
          <p className="text-sm font-body text-muted m-0 mt-1">
            {en
              ? 'Listen to the voices and let us know which one you like.'
              : 'Poslechněte si hlasy a dejte vědět, který se vám líbí.'}
          </p>
        )}
      </div>

      {chyba && (
        <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 m-0">{chyba}</p>
      )}

      {/*
        * JEDEN ŘÁDEK NA HLAS (5. 12. 2026: „když si představím, že je tam na
        * výběr sto herců, tak se to tam nevejde na jednu stránku. Musíme to
        * zredukovat").
        *
        * Jméno, přepínač ukázek, přehrát, křivka, čas a zaškrtnutí vedle
        * sebe. Karta na tři řádky vypadala dobře u jednoho hlasu, ale
        * u dvaceti se z ní stal nekonečný sloupec. Křivka se navíc chystá
        * až na dotek - viz `kompaktni` v PrehravacUkazky.
        */}
      <div className="flex flex-col gap-3">
        {role.map((r) => (
          <div key={r.id} className="flex flex-col gap-1.5">
            {/* Role bez názvu nadpis nemá. */}
            {r.nazev.trim() && (
              <span className="text-xs font-heading font-semibold text-brand-purple uppercase tracking-wide">
                {r.nazev}
              </span>
            )}

            <div className="flex flex-col divide-y divide-line rounded-card border border-line overflow-hidden">
              {r.hlasy.map((h) => (
                /*
                 * DVA ŘÁDKY, NE JEDEN (oprava 5. 12. 2026: „dej tam tu
                 * waveformu!").
                 *
                 * Všechno na jedné lince vypadalo dobře na široké obrazovce,
                 * jenže vedle ceny má sloupec kolem 420 px - jméno, čísla
                 * ukázek, přehrát, čas a tlačítko to zaberou celé a na křivku
                 * zbyla nulová šířka, takže zmizela. Teď je nahoře jméno
                 * s tlačítkem a pod ním celý přehrávač; pořád je to zhruba
                 * polovina původní karty a křivka má vždycky kam.
                 */
                <div
                  key={h.id}
                  className={`flex flex-col gap-2 px-3 py-2.5 transition-colors ${
                    h.vybrano && !jenPoslech ? 'bg-brand-green/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 flex flex-col">
                      <span className="font-heading font-semibold text-ink text-sm truncate">
                        {/* NÁŠ TIP (6. 12. 2026: „ještě tam potřebuju dát
                            nějakou hvězdičku jako moje doporučení, tak jak to
                            mám u schvalování castingu u audioknih"). Tatáž
                            zelená hvězdička jako na stránce s návrhy herců -
                            u jednoho jména v roli. */}
                        {h.doporuceny && (
                          <span
                            className="text-brand-green mr-1"
                            title={en ? 'Our pick' : 'Náš tip'}
                            aria-label={en ? 'Our pick' : 'Náš tip'}
                          >
                            ★
                          </span>
                        )}
                        {h.jmeno}
                      </span>
                      {/* Proč hvězdička svítí - ať se nemusí hádat z barvy. */}
                      {h.doporuceny && !h.poznamka && (
                        <span className="text-xs font-body text-brand-green">
                          {en ? 'our pick' : 'náš tip'}
                        </span>
                      )}
                      {h.poznamka && (
                        <span className="text-xs font-body text-muted truncate">{h.poznamka}</span>
                      )}
                    </span>

                    {/* POSLAT JEDEN HLAS DÁL (17. 12. 2026). Vedle odkazu
                        na všechny hlasy pod castingem - někdy se posílá celý
                        výběr, jindy jediné jméno. Na přeposlané stránce
                        tlačítko není, ta se dál neposílá. */}
                    {hlasyToken && !jenPoslech && (
                      <button
                        type="button"
                        onClick={() => void posliHlasDal(h.id)}
                        title={en ? 'Copy a link to this voice' : 'Zkopírovat odkaz na tenhle hlas'}
                        className="shrink-0 rounded-pill font-heading font-semibold text-xs px-3 py-1.5 cursor-pointer border border-line bg-surface text-muted hover:border-brand-purple hover:text-ink transition-colors"
                      >
                        {zkopirovanyHlas === h.id
                          ? en
                            ? 'Copied'
                            : 'Zkopírováno'
                          : en
                            ? 'Forward'
                            : 'Poslat dál'}
                      </button>
                    )}

                    {vybiratelne ? (
                      <button
                        type="button"
                        onClick={() => void vyber(r.id, h.id)}
                        disabled={pracuje !== null}
                        title={
                          h.vybrano
                            ? en
                              ? 'Chosen — click to unselect'
                              : 'Vybráno — klepnutím odeberete'
                            : en
                              ? 'Choose this voice'
                              : 'Vybrat tenhle hlas'
                        }
                        className={`shrink-0 rounded-pill font-heading font-semibold text-xs px-3 py-1.5 cursor-pointer border transition-colors disabled:opacity-50 ${
                          h.vybrano
                            ? 'bg-brand-green text-onAccent border-transparent'
                            : 'bg-surface text-muted border-line hover:border-brand-purple hover:text-ink'
                        }`}
                      >
                        {h.vybrano ? (en ? '✓ Vybráno' : '✓ Vybráno') : en ? 'Choose' : 'Vybrat'}
                      </button>
                    ) : (
                      // Na přeposlané stránce se výběr agentury neukazuje.
                      h.vybrano &&
                      !jenPoslech && (
                        <span className="shrink-0 text-xs font-heading font-semibold text-brand-green">
                          {en ? '✓ Chosen' : '✓ Vybráno'}
                        </span>
                      )
                    )}
                  </div>

                  {h.ukazky.length > 0 && (
                    <UkazkyHerce
                      ukazky={ukazkyProKlienta(h.ukazky)}
                      jazyk={jazyk}
                      hraje={hraje === h.id}
                      onHraje={() => setHraje(h.id)}
                      kompaktni
                      /*
                       * Křivka se kreslí rovnou (5. 12. 2026: „není na první
                       * dobrou jasné, že ty nahrávky jdou pustit") - až od
                       * dvanáctého hlasu níž se čeká na najetí, aby dlouhý
                       * casting nestahoval desítky souborů naráz.
                       */
                      krivkaHned={poradiHlasu(r.id, h.id) < 12}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/*
        * ROZHODNUTÍ O CASTINGU (zadání 5. 12. 2026: „může nastat varianta, že
        * klient odsouhlasí cenu a nevybere hlas a naopak. Měla by tam být
        * možnost schválit hlas a nebo i žádný jsem nevybral").
        *
        * Vlastní tlačítka, oddělená od schválení ceny dole pod nabídkou.
        * „Chci další hlasy" není totéž jako mlčet - je to pokyn připravit
        * a nahrát další ukázky, a proto má vlastní tlačítko.
        */}
      {lzeVybirat && !jenPoslech && pocetHlasu > 0 && (
        <div className="border-t border-line pt-4 flex flex-wrap items-center gap-2">
          {rozhodnuto ? (
            <>
              <span className="text-sm font-heading font-semibold text-ink">
                {zadny
                  ? en
                    ? 'You asked for more voices. We will send them.'
                    : 'Dali jste vědět, že chcete další hlasy. Pošleme je.'
                  : en
                    ? `Casting confirmed — ${vybranych} ${vybranych === 1 ? 'voice' : 'voices'}.`
                    : `Casting potvrzen — ${vybranych} ${
                        vybranych === 1 ? 'hlas' : vybranych < 5 ? 'hlasy' : 'hlasů'
                      }.`}
              </span>
              <button
                type="button"
                onClick={() => void rozhodni('ZPET')}
                disabled={pracuje !== null}
                className="ml-auto rounded-pill font-heading font-semibold text-xs px-3 py-1.5 cursor-pointer border border-line text-muted hover:text-ink hover:border-brand-purple transition-colors disabled:opacity-50"
              >
                {en ? 'Change' : 'Změnit'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void rozhodni('POTVRDIT')}
                disabled={pracuje !== null || vybranych === 0}
                title={
                  vybranych === 0
                    ? en
                      ? 'Tick at least one voice first.'
                      : 'Nejdřív zaškrtněte aspoň jeden hlas.'
                    : undefined
                }
                className="rounded-pill font-heading font-semibold text-sm px-4 py-2 cursor-pointer bg-brand-green text-onAccent border border-transparent transition-opacity disabled:opacity-40"
              >
                {en ? 'Confirm the casting' : 'Potvrdit casting'}
              </button>
              <button
                type="button"
                onClick={() => void rozhodni('ZADNY')}
                disabled={pracuje !== null}
                className="rounded-pill font-heading font-semibold text-sm px-4 py-2 cursor-pointer border border-line text-muted hover:text-ink hover:border-brand-purple transition-colors disabled:opacity-50"
              >
                {/* „Chci další hlasy", ne „Žádný mi nesedí" (8. 12. 2026).
                    Je to pokyn, ne stížnost - a takhle je i nám rovnou
                    jasné, co se po nás chce. */}
                {en ? 'Send me more voices' : 'Chci další hlasy'}
              </button>
              <span className="basis-full text-xs font-body text-muted">
                {en
                  ? 'The price is approved separately, below the offer — one does not wait for the other.'
                  : 'Cenu schvalujete zvlášť, dole pod nabídkou — jedno na druhé nečeká.'}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
