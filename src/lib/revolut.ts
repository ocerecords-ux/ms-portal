/**
 * ČTENÍ POHYBŮ Z REVOLUTU (zadání 30. 12. 2026: „musíme nastavit synchronizaci
 * plateb a faktur zvlášť na Ltd. Máme Revolut.").
 *
 * PROČ API A NE MAIL. U Air Bank se pohyby berou z upozornění e-mailem,
 * protože na české API nedosáhneme (viz lib/bankaMail.ts). Revolut Business
 * ale veřejné API má a Ondřej si vybral jeho - čte se tak rovnou číslo, ne
 * věta, a nic se nemůže ztratit po cestě přes schránku.
 *
 * TENHLE SOUBOR JE JEN PŘEKLAD JSONU NA POHYBY - bez Prismy a bez sítě, ať
 * jde otestovat samostatně. Volání API sedí v revolutServer.ts.
 *
 * ČTE SE SCHVÁLNĚ VOLNĚ, ze stejného důvodu jako u e-mailů z banky: názvy
 * polí si Revolut časem mění a dokumentace k nim není úplná. Proto se u
 * každého údaje zkouší víc jmen a co se přečíst nepovede, se zahodí i s
 * důvodem - radši pohyb přeskočit než uložit vymyšlenou částku.
 */

/** Jeden pohyb tak, jak ho Revolut vrací - jen to, co portál potřebuje. */
export type PohybZRevolutu = {
  externalId: string;
  bookedAt: Date;
  /** Kladné = peníze přišly, záporné = odešly. V nejmenší jednotce měny. */
  amountMinor: number;
  mena: string;
  counterpartyName: string | null;
  reference: string | null;
};

type Json = Record<string, unknown>;

function jeObjekt(hodnota: unknown): hodnota is Json {
  return typeof hodnota === 'object' && hodnota !== null && !Array.isArray(hodnota);
}

/** První vyplněný text z nabídnutých klíčů. */
function text(zdroj: Json | null | undefined, klice: string[]): string | null {
  if (!zdroj) return null;
  for (const klic of klice) {
    const hodnota = zdroj[klic];
    if (typeof hodnota === 'string' && hodnota.trim()) return hodnota.trim();
  }
  return null;
}

function cislo(zdroj: Json | null | undefined, klice: string[]): number | null {
  if (!zdroj) return null;
  for (const klic of klice) {
    const hodnota = zdroj[klic];
    if (typeof hodnota === 'number' && Number.isFinite(hodnota)) return hodnota;
    if (typeof hodnota === 'string' && hodnota.trim() && Number.isFinite(Number(hodnota))) {
      return Number(hodnota);
    }
  }
  return null;
}

/**
 * Částka na nejmenší jednotku. Revolut posílá hlavní jednotku jako číslo
 * („12.34" liber), u korun i haléřů by zaokrouhlení přes float vydalo o halíř
 * vedle, proto se počítá přes řetězec.
 */
export function naMinor(hodnota: number): number {
  const zaokrouhlene = Math.round(hodnota * 100);
  return Object.is(zaokrouhlene, -0) ? 0 : zaokrouhlene;
}

/**
 * Datum pohybu. Bere se čas dokončení, a když chybí, čas vzniku - nedokončený
 * pohyb sem stejně nemá chodit.
 */
function datum(t: Json): Date | null {
  const zapis = text(t, ['completed_at', 'completedAt', 'created_at', 'createdAt', 'updated_at']);
  if (!zapis) return null;
  const d = new Date(zapis);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Noha pohybu, která se týká NAŠEHO účtu.
 *
 * Revolut popisuje pohyb jako jednu nebo dvě „nohy" (legs). U příchozí platby
 * je jedna; u převodu mezi vlastními účty nebo u směny jsou dvě a liší se
 * znaménkem. Když je zadané id účtu, vezme se noha na něm, jinak ta první.
 */
function noha(t: Json, accountId: string | null): Json | null {
  const legs = t['legs'];
  if (!Array.isArray(legs) || legs.length === 0) return null;
  const nohy = legs.filter(jeObjekt);
  if (nohy.length === 0) return null;
  if (accountId) {
    const nase = nohy.find((l) => text(l, ['account_id', 'accountId']) === accountId);
    if (nase) return nase;
  }
  return nohy[0];
}

/**
 * Protistrana. U příchozí platby ji Revolut dává do nohy jako objekt
 * `counterparty`, někdy jen jako jméno v `description`.
 */
function protistrana(t: Json, l: Json | null): string | null {
  const zNohy = l?.['counterparty'];
  if (jeObjekt(zNohy)) {
    const jmeno = text(zNohy, ['name', 'account_name', 'sort_code_name']);
    if (jmeno) return jmeno;
  }
  const zPohybu = t['counterparty'];
  if (jeObjekt(zPohybu)) {
    const jmeno = text(zPohybu, ['name', 'account_name']);
    if (jmeno) return jmeno;
  }
  return text(t, ['merchant_name']);
}

/**
 * Zpráva k platbě. V Británii se platí „na referenci" - plátce do ní píše
 * číslo faktury, takže tohle je to, podle čeho se faktura najde. Spojuje se
 * víc polí, protože Revolut dává popis jednou do pohybu a jindy do nohy.
 */
function reference(t: Json, l: Json | null): string | null {
  const casti = [
    text(t, ['reference', 'payment_reference']),
    text(l, ['description', 'reference']),
    text(t, ['description']),
  ].filter((c): c is string => Boolean(c));
  const bezOpakovani = Array.from(new Set(casti));
  return bezOpakovani.length > 0 ? bezOpakovani.join(' ') : null;
}

/** Stavy, u kterých peníze opravdu jsou na účtu. */
const HOTOVE_STAVY = ['completed'];

/**
 * Jeden pohyb z JSONu. Vrací `null` i s důvodem - volající ho zapíše do
 * diagnostiky, aby bylo vidět, proč se pohyb přeskočil.
 */
export function pohybZTransakce(
  surovy: unknown,
  accountId: string | null = null,
): { ok: true; pohyb: PohybZRevolutu } | { ok: false; duvod: string } {
  if (!jeObjekt(surovy)) return { ok: false, duvod: 'Pohyb není objekt.' };

  const stav = (text(surovy, ['state']) ?? '').toLowerCase();
  if (stav && !HOTOVE_STAVY.includes(stav)) {
    return { ok: false, duvod: `Pohyb není dokončený (${stav}).` };
  }

  const id = text(surovy, ['id', 'transaction_id', 'request_id']);
  if (!id) return { ok: false, duvod: 'Pohyb nemá id.' };

  const kdy = datum(surovy);
  if (!kdy) return { ok: false, duvod: 'Pohyb nemá datum.' };

  const l = noha(surovy, accountId);
  const castka = cislo(l, ['amount']) ?? cislo(surovy, ['amount']);
  if (castka === null) return { ok: false, duvod: 'Pohyb nemá částku.' };

  const mena = text(l, ['currency']) ?? text(surovy, ['currency']);
  if (!mena) return { ok: false, duvod: 'Pohyb nemá měnu.' };

  return {
    ok: true,
    pohyb: {
      externalId: id,
      bookedAt: kdy,
      amountMinor: naMinor(castka),
      mena: mena.toUpperCase(),
      counterpartyName: protistrana(surovy, l),
      reference: reference(surovy, l),
    },
  };
}

/** Celá odpověď najednou. Co se přečíst nepovede, jde do `preskocene`. */
export function pohybyZOdpovedi(
  surova: unknown,
  accountId: string | null = null,
): { pohyby: PohybZRevolutu[]; preskocene: string[] } {
  const seznam = Array.isArray(surova)
    ? surova
    : jeObjekt(surova) && Array.isArray(surova['transactions'])
      ? (surova['transactions'] as unknown[])
      : [];

  const pohyby: PohybZRevolutu[] = [];
  const preskocene: string[] = [];
  for (const polozka of seznam) {
    const vysledek = pohybZTransakce(polozka, accountId);
    if (vysledek.ok) pohyby.push(vysledek.pohyb);
    else preskocene.push(vysledek.duvod);
  }
  return { pohyby, preskocene };
}

/** Účet v Revolutu - jen to, podle čeho portál pozná, komu patří. */
export type UcetRevolutu = {
  id: string;
  nazev: string | null;
  mena: string | null;
};

export function uctyZOdpovedi(surova: unknown): UcetRevolutu[] {
  const seznam = Array.isArray(surova) ? surova : [];
  const ucty: UcetRevolutu[] = [];
  for (const polozka of seznam) {
    if (!jeObjekt(polozka)) continue;
    const id = text(polozka, ['id', 'account_id']);
    if (!id) continue;
    ucty.push({
      id,
      nazev: text(polozka, ['name', 'nickname']),
      mena: (text(polozka, ['currency']) ?? '').toUpperCase() || null,
    });
  }
  return ucty;
}
