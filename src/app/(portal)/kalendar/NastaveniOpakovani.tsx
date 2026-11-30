'use client';

import {
  DNY_V_TYDNU,
  MESICE,
  popisPravidla,
  VYCHOZI_PRAVIDLO,
  type Frekvence,
  type PravidloOpakovani,
} from '@/lib/opakovani';

/**
 * ROZŠÍŘENÉ NASTAVENÍ OPAKOVÁNÍ (zadání 30. 11. 2026: „udělej v kalendáři
 * rozšířené nastavení opakované události, jak to je např. v Apple kalendáři,
 * ať jde nastavit cokoli").
 *
 * POSTAVENÉ JAKO V APPLE: nahoře „každých N jednotek", pod tím to, co má
 * ta jednotka navíc (dny v týdnu, den v měsíci versus pozice), a dole konec.
 * Co se zrovna nehodí, se neukazuje - u denního opakování nemá smysl
 * vybírat „druhé úterý".
 *
 * SHRNUTÍ JE SOUČÁST OVLÁDÁNÍ, ne ozdoba. Pravidlo se dá naklikat tak, že
 * výsledek nikdo neuhodne („každé 3 měsíce, poslední pátek, 10×"); věta pod
 * formulářem říká, co z toho vyšlo, ještě než se to uloží.
 */
export function NastaveniOpakovani({
  pravidlo,
  prvniDen,
  onChange,
}: {
  pravidlo: PravidloOpakovani;
  /** Den prvního výskytu - z něj se bere den v měsíci a měsíc u ročního. */
  prvniDen: string;
  onChange: (p: PravidloOpakovani) => void;
}) {
  const uprav = (zmena: Partial<PravidloOpakovani>) => onChange({ ...pravidlo, ...zmena });

  const pole =
    'rounded-lg border border-line bg-field px-3 py-2 text-sm font-body text-ink outline-none focus:border-brand-purple';
  const popisek = 'text-[11px] font-heading uppercase tracking-wide text-muted';

  const jednotky: { hodnota: Frekvence; jedno: string; vic: string }[] = [
    { hodnota: 'DEN', jedno: 'den', vic: 'dní' },
    { hodnota: 'TYDEN', jedno: 'týden', vic: 'týdnů' },
    { hodnota: 'MESIC', jedno: 'měsíc', vic: 'měsíců' },
    { hodnota: 'ROK', jedno: 'rok', vic: 'let' },
  ];

  const denVMesici = Number(prvniDen.split('-')[2]) || 1;
  const vybranyMesic = pravidlo.mesic ?? (Number(prvniDen.split('-')[1]) || 1);

  return (
    <div className="rounded-lg border border-line bg-field p-3 flex flex-col gap-3">
      {/* 1. JAK ČASTO */}
      <div className="flex items-end gap-2 flex-wrap">
        <label className="flex flex-col gap-1">
          <span className={popisek}>Opakovat každých</span>
          <input
            type="number"
            min={1}
            max={365}
            value={pravidlo.interval}
            onChange={(e) => uprav({ interval: Math.max(1, Number(e.target.value) || 1) })}
            className={`${pole} w-[80px] tabular-nums`}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className={popisek}>&nbsp;</span>
          <select
            value={pravidlo.frekvence}
            onChange={(e) => uprav({ frekvence: e.target.value as Frekvence })}
            className={`${pole} w-[140px]`}
          >
            {jednotky.map((j) => (
              <option key={j.hodnota} value={j.hodnota}>
                {pravidlo.interval === 1 ? j.jedno : j.vic}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 2. KTERÉ DNY V TÝDNU */}
      {pravidlo.frekvence === 'TYDEN' && (
        <div className="flex flex-col gap-1.5">
          <span className={popisek}>Ve dnech</span>
          <div className="flex flex-wrap gap-1.5">
            {DNY_V_TYDNU.map((d) => {
              const zapnuty = pravidlo.dny.includes(d.hodnota);
              return (
                <button
                  key={d.hodnota}
                  type="button"
                  onClick={() =>
                    uprav({
                      dny: zapnuty
                        ? pravidlo.dny.filter((x) => x !== d.hodnota)
                        : [...pravidlo.dny, d.hodnota].sort(),
                    })
                  }
                  className={`w-10 h-9 rounded-lg border text-xs font-heading font-semibold transition-colors ${
                    zapnuty
                      ? 'border-brand-green bg-brand-green text-onAccent'
                      : 'border-line text-muted hover:border-brand-purple hover:text-brand-purple'
                  }`}
                >
                  {d.zkratka}
                </button>
              );
            })}
          </div>
          {pravidlo.dny.length === 0 && (
            <span className="text-xs font-body text-muted">
              Nic nevybráno — opakuje se ve stejný den, jako je první výskyt.
            </span>
          )}
        </div>
      )}

      {/* 3. DEN V MĚSÍCI, NEBO POZICE */}
      {(pravidlo.frekvence === 'MESIC' || pravidlo.frekvence === 'ROK') && (
        <div className="flex flex-col gap-2">
          {pravidlo.frekvence === 'ROK' && (
            <label className="flex flex-col gap-1">
              <span className={popisek}>V měsíci</span>
              <select
                value={vybranyMesic}
                onChange={(e) => uprav({ mesic: Number(e.target.value) })}
                className={`${pole} w-[160px]`}
              >
                {MESICE.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              checked={pravidlo.rezim === 'DEN_V_MESICI'}
              onChange={() => uprav({ rezim: 'DEN_V_MESICI' })}
              className="w-4 h-4 accent-brand-purple"
            />
            <span className="text-sm font-body text-ink">
              {denVMesici}. den {pravidlo.frekvence === 'ROK' ? 'toho měsíce' : 'v měsíci'}
            </span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer flex-wrap">
            <input
              type="radio"
              checked={pravidlo.rezim === 'POZICE'}
              onChange={() => uprav({ rezim: 'POZICE' })}
              className="w-4 h-4 accent-brand-purple"
            />
            <select
              value={pravidlo.poradi}
              onChange={(e) => uprav({ poradi: Number(e.target.value), rezim: 'POZICE' })}
              className={`${pole} w-[120px]`}
            >
              <option value={1}>první</option>
              <option value={2}>druhé</option>
              <option value={3}>třetí</option>
              <option value={4}>čtvrté</option>
              <option value={-1}>poslední</option>
            </select>
            <select
              value={pravidlo.denVTydnu}
              onChange={(e) => uprav({ denVTydnu: Number(e.target.value), rezim: 'POZICE' })}
              className={`${pole} w-[130px]`}
            >
              {DNY_V_TYDNU.map((d) => (
                <option key={d.hodnota} value={d.hodnota}>
                  {d.nazev}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* 4. KDY TO SKONČÍ */}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <span className={popisek}>Konec opakování</span>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="radio"
            checked={pravidlo.konec.typ === 'NIKDY'}
            onChange={() => uprav({ konec: { typ: 'NIKDY' } })}
            className="w-4 h-4 accent-brand-purple"
          />
          <span className="text-sm font-body text-ink">Nikdy</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer flex-wrap">
          <input
            type="radio"
            checked={pravidlo.konec.typ === 'DATUM'}
            onChange={() => uprav({ konec: { typ: 'DATUM', den: prvniDen } })}
            className="w-4 h-4 accent-brand-purple"
          />
          <span className="text-sm font-body text-ink">Do data</span>
          <input
            type="date"
            value={pravidlo.konec.typ === 'DATUM' ? pravidlo.konec.den : ''}
            onChange={(e) => uprav({ konec: { typ: 'DATUM', den: e.target.value } })}
            className={`${pole} tabular-nums`}
          />
        </label>

        <label className="flex items-center gap-2 cursor-pointer flex-wrap">
          <input
            type="radio"
            checked={pravidlo.konec.typ === 'POCET'}
            onChange={() => uprav({ konec: { typ: 'POCET', pocet: 10 } })}
            className="w-4 h-4 accent-brand-purple"
          />
          <span className="text-sm font-body text-ink">Po</span>
          <input
            type="number"
            min={1}
            max={1000}
            value={pravidlo.konec.typ === 'POCET' ? pravidlo.konec.pocet : 10}
            onChange={(e) =>
              uprav({ konec: { typ: 'POCET', pocet: Math.max(1, Number(e.target.value) || 1) } })
            }
            className={`${pole} w-[80px] tabular-nums`}
          />
          <span className="text-sm font-body text-ink">výskytech</span>
        </label>
      </div>

      {/* 5. CO Z TOHO VYŠLO */}
      <p className="text-sm font-body text-brand-greenDeep bg-brand-green/10 rounded-lg px-3 py-2 m-0">
        Opakuje se {popisPravidla(pravidlo, prvniDen)}.
      </p>
    </div>
  );
}

export { VYCHOZI_PRAVIDLO };
