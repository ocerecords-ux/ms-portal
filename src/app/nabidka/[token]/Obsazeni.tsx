'use client';

import { useState } from 'react';
import { UkazkyHerce } from '@/components/PrehravacUkazky';
import type { RoleVNabidce } from '@/lib/obsazeniNabidkyServer';
import type { Jazyk } from '@/lib/jazyk';

/**
 * OBSAZENÍ A VÝBĚR HLASŮ NA NABÍDCE (zadání 5. 12. 2026: „potřebuju
 * v některých případech poslat s nabídkou na klienta i výběr hlasů. Dáváme
 * na výběr třeba někdy i tři hlasy a někdy je to i více herců. Někdy je
 * třeba v rádiovém spotu i rozepsat obsazení").
 *
 * JEDNA SEKCE NA OBOJÍ. Role s jediným hlasem je rozpis obsazení - jen se
 * přečte. Role s víc hlasy je výběr: hlasy se dají pustit a jeden kliknout.
 * Klient tak v jednom spotu vidí, že MUŽ 1 je daný a ŽENA je na jeho
 * rozhodnutí, aniž by mu to někdo musel vysvětlovat mailem.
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
 * Jak se ukázka jmenuje KLIENTOVI. V knihovně se demo jmenuje „ANDREA
 * ELSNEROVÁ_4", jenže hned nad přehrávačem stojí jméno herce - dvakrát
 * totéž, podruhé navíc verzálkami a s podtržítkem. Klientovi stačí, kolikátá
 * ukázka to je.
 */
function ukazkyProKlienta(ukazky: RoleVNabidce['hlasy'][number]['ukazky'], en: boolean) {
  return ukazky.map((u, i) => ({ ...u, nazev: en ? `Sample ${i + 1}` : `Ukázka ${i + 1}` }));
}

export function Obsazeni({
  token,
  role: pocatecni,
  jazyk,
  lzeVybirat,
}: {
  token: string;
  role: RoleVNabidce[];
  jazyk: Jazyk;
  /** Schválená nabídka se už nemění - pak je to jen k přečtení. */
  lzeVybirat: boolean;
}) {
  const en = jazyk === 'en';
  const [role, setRole] = useState(pocatecni);
  const [hraje, setHraje] = useState<string | null>(null);
  const [pracuje, setPracuje] = useState<string | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  if (role.length === 0) return null;

  async function vyber(roleId: string, hlasId: string) {
    setPracuje(hlasId);
    setChyba(null);
    // Překlopí se hned, ať to pod rukou nelaguje; když zápis selže, vrátí se
    // to zpátky a klient dostane větu, co se stalo.
    const puvodni = role;
    setRole((r) =>
      r.map((x) =>
        x.id === roleId ? { ...x, hlasy: x.hlasy.map((h) => ({ ...h, vybrano: h.id === hlasId })) } : x,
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

  const nekdeSeVybira = role.some((r) => r.naVyber);
  /*
   * NADPIS PODLE TOHO, CO TAM JE (5. 12. 2026: „někdy je to jen jeden hlas,
   * v 90 % případů"). Bez vyplněných rolí to není obsazení, ale prostě hlas
   * k poslechu - a „OBSAZENÍ" nad jedním jménem zní jako nedodělek.
   */
  const jsouRole = role.some((r) => r.nazev.trim());
  const pocetHlasu = role.reduce((s, r) => s + r.hlasy.length, 0);
  const nadpis = jsouRole
    ? en
      ? 'Cast'
      : 'Obsazení'
    : pocetHlasu > 1
      ? en
        ? 'Voices'
        : 'Hlasy'
      : en
        ? 'Voice'
        : 'Hlas';

  return (
    <div className="bg-surface rounded-card border border-line shadow-sm p-6 flex flex-col gap-4">
      <div>
        <span className="text-xs font-heading text-muted uppercase tracking-wide">
          {/* Texty jsou tady, ne ve slovníku: lib/jazyk.ts si drží paralelní
              překladová dávka. Až doběhne, přestěhují se. */}
          {nadpis}
        </span>
        {lzeVybirat && nekdeSeVybira && (
          <p className="text-sm font-body text-muted m-0 mt-1">
            {en
              ? 'Where there is more than one voice, listen and pick the one you want — we will plan with it.'
              : 'Kde je hlasů víc, poslechněte si je a jeden vyberte — s ním pak budeme plánovat.'}
          </p>
        )}
      </div>

      {chyba && (
        <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 m-0">{chyba}</p>
      )}

      <div className="flex flex-col gap-4">
        {role.map((r) => (
          <div key={r.id} className="flex flex-col gap-2">
            {/* Role bez názvu nadpis nemá - viz `nadpis` výš. */}
            {r.nazev.trim() && (
              <span className="text-sm font-heading font-semibold text-brand-purple uppercase tracking-wide">
                {r.nazev}
              </span>
            )}

            {/* ROLE S JEDNÍM HLASEM: jen řádek, žádné tlačítko. Nabízet
                „vybrat" tam, kde není z čeho, by klienta jen mátlo. */}
            {!r.naVyber && r.hlasy[0] ? (
              <div className="rounded-card border border-line p-4 flex flex-col gap-2">
                <span className="font-heading font-semibold text-ink">{r.hlasy[0].jmeno}</span>
                {r.hlasy[0].poznamka && (
                  <span className="text-sm font-body text-muted">{r.hlasy[0].poznamka}</span>
                )}
                {r.hlasy[0].ukazky.length > 0 && (
                  <UkazkyHerce
                    ukazky={ukazkyProKlienta(r.hlasy[0].ukazky, en)}
                    jazyk={jazyk}
                    hraje={hraje === r.hlasy[0].id}
                    onHraje={() => setHraje(r.hlasy[0].id)}
                  />
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {r.hlasy.map((h) => (
                  <div
                    key={h.id}
                    className={`rounded-card border bg-surface p-4 flex flex-col gap-2 transition-colors ${
                      h.vybrano ? 'border-brand-green' : 'border-line'
                    }`}
                  >
                    <span className="font-heading font-semibold text-ink">{h.jmeno}</span>
                    {h.poznamka && <span className="text-sm font-body text-muted">{h.poznamka}</span>}
                    {h.ukazky.length > 0 && (
                      <UkazkyHerce
                        ukazky={ukazkyProKlienta(h.ukazky, en)}
                        jazyk={jazyk}
                        hraje={hraje === h.id}
                        onHraje={() => setHraje(h.id)}
                      />
                    )}
                    {lzeVybirat ? (
                      <button
                        type="button"
                        onClick={() => void vyber(r.id, h.id)}
                        disabled={pracuje !== null}
                        className={`mt-auto self-start rounded-pill font-heading font-semibold text-xs px-4 py-2 cursor-pointer border transition-colors disabled:opacity-50 ${
                          h.vybrano
                            ? 'bg-brand-green text-onAccent border-transparent'
                            : 'bg-surface text-ink border-line hover:border-brand-purple'
                        }`}
                      >
                        {h.vybrano
                          ? en
                            ? 'Chosen'
                            : 'Vybráno'
                          : en
                            ? 'Choose this voice'
                            : 'Vybrat tenhle hlas'}
                      </button>
                    ) : (
                      h.vybrano && (
                        <span className="mt-auto text-xs font-heading font-semibold text-brand-green">
                          {en ? 'Chosen' : 'Vybráno'}
                        </span>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
