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

  /*
   * JE Z ČEHO VYBÍRAT? Rozhoduje počet hlasů v celém castingu, ne v jedné
   * roli (oprava 5. 12. 2026). Tři hlasy na výběr se často zapíšou jako tři
   * řádky bez role - podle role by se u žádného z nich tlačítko neukázalo.
   * U jediného hlasu není co vybírat, tam zůstává prostý řádek.
   */
  const pocetHlasu = role.reduce((p, r) => p + r.hlasy.length, 0);
  const vybiratelne = lzeVybirat && pocetHlasu > 1;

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

            {/* JEDINÝ HLAS V CELÉM CASTINGU: jen řádek, žádné tlačítko.
                Nabízet „vybrat" tam, kde není z čeho, by klienta jen mátlo. */}
            {!vybiratelne && r.hlasy.length === 1 && r.hlasy[0] ? (
              <div className="rounded-card border border-line p-4 flex flex-col gap-2">
                <span className="font-heading font-semibold text-ink">{r.hlasy[0].jmeno}</span>
                {r.hlasy[0].poznamka && (
                  <span className="text-sm font-body text-muted">{r.hlasy[0].poznamka}</span>
                )}
                {r.hlasy[0].ukazky.length > 0 && (
                  <UkazkyHerce
                    ukazky={ukazkyProKlienta(r.hlasy[0].ukazky)}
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
                        ukazky={ukazkyProKlienta(h.ukazky)}
                        jazyk={jazyk}
                        hraje={hraje === h.id}
                        onHraje={() => setHraje(h.id)}
                      />
                    )}
                    {vybiratelne ? (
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
                            ? '✓ Chosen'
                            : '✓ Vybráno'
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
