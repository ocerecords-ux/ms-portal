'use client';

import { TlacitkoSmazat } from '@/components/TlacitkoSmazat';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AddButton } from '@/components/AddButton';
import type { Currency, OfferStatus } from '@prisma/client';
import { ProjectSelect, type ProjectChoice } from '../../ProjectSelect';
import { VyberFirmy, type FirmaVolba } from '../../VyberFirmy';
import { VyberZCeniku } from '../../VyberZCeniku';
import { NahledDokladu } from '../../NahledDokladu';
import { SlevaPole } from '../../SlevaPole';
import { KresbaIkony } from '@/lib/ikonyTypu';
import { ObsazeniEditor } from './ObsazeniEditor';
import {
  CURRENCIES,
  CURRENCY_LABELS,
  nazevMeny,
  computeTotals,
  formatMoney,
  minorToInput,
  parseMoneyToMinor,
  OFFER_STATUS_CLASSES,
  formatAddress,
  pripravPolozky,
  vychoziSazbaDph,
} from '@/lib/doklady';
import { formatDatumCas, prelozitKolem } from '@/lib/jazyk';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { DatumPole } from '@/components/DatumPole';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';
import { VyberPole } from '@/components/VyberPole';
import {
  chybejiciZRozpoctu,
  nactiRozpocetProjektu,
  sPolozkamiZRozpoctu,
  type PolozkaRozpoctu,
  type StavRozpoctu,
} from '@/lib/polozkyZRozpoctu';

type Item = {
  description: string;
  quantity: number;
  unit: string;
  unitPriceMinor: number;
  vatRate: number;
};

type Party = {
  name: string;
  ic?: string | null;
  dic?: string | null;
  vatPayer?: boolean;
  contactEmail?: string | null;
  /** Adresy, které má firma vyplněné zvlášť na nabídky (12. 10. 2026). */
  nabidkyEmaily?: string[] | null;
  /** Další kontaktní adresy firmy (20. 10. 2026) - `contactEmail` je první. */
  kontaktEmaily?: string[] | null;
  addressStreet: string | null;
  addressCity: string | null;
  addressZip: string | null;
};

type Offer = {
  id: string;
  number: string;
  status: OfferStatus;
  issuerCompanyId: string;
  companyId: string;
  currency: Currency;
  issueDate: string;
  validUntil: string;
  subject: string;
  note: string;
  approvalToken: string;
  sentAt: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  rejectedAt: string | null;
  /**
   * Nabídka se po schválení změnila (11. 12. 2026) - schválení tím padlo
   * a klient ji musí odklepnout znovu. Viz /api/admin/offers/[id].
   */
  zmenenoPoSchvaleniAt: string | null;
  drivSchvalenoAt: string | null;
  drivSchvalilKdo: string | null;
  caflouProjectId: string;
  projectName: string | null;
  jazyk: 'CS' | 'EN';
  /** Sleva na dokladu (zadání 14. 9. 2026). */
  slevaProcent: number;
  slevaMinor: number;
  slevaPopis: string | null;
  /** Licence z projektu se mají vytisknout na nabídce (4. 12. 2026). */
  zobrazitLicence: boolean;
  /**
   * Další adresy jen pro tuhle nabídku (16. 12. 2026) - přičítají se k těm,
   * které portál najde sám podle karet firmy a projektu.
   */
  dalsiPrijemci?: string[];
  /**
   * Faktury vystavené z téhle nabídky (zadání 15. 9. 2026: „když bude nabídka
   * na nějakou cenu a my to pak částečně vyfakturujeme"). Můžou být dvě i víc
   * - portál k nim dopočítá, kolik z nabídky zbývá.
   */
  faktury: { id: string; number: string; status: string; celkemMinor: number }[];
  items: Item[];
};

const VAT_RATES = [21, 12, 0];

/**
 * Prazdny radek nabidky. Sazba podle toho, jestli je nase firma platce DPH
 * (30. 12. 2026) - u londynske Ltd zacina radek na nule.
 */
function emptyItem(sazbaDph: number): Item {
  return { description: '', quantity: 1, unit: 'ks', unitPriceMinor: 0, vatRate: sazbaDph };
}

/**
 * Stav nabidky ve slovniku (davka 4). OFFER_STATUS_LABELS z lib/doklady je
 * jen cesky - klice necha stav prelozit i v anglicke verzi portalu.
 */
const KLICE_STAVU: Record<string, string> = {
  DRAFT: 'nabidka.stav.rozpracovana',
  SENT: 'nabidka.stav.odeslana',
  APPROVED: 'nabidka.stav.schvalena',
  REJECTED: 'nabidka.stav.odmitnuta',
};

/**
 * Editor nabídky. Vypadá jako samotný doklad — hlavička s oběma firmami,
 * pod ní položky a součet — a edituje se v něm přímo, aby bylo pořád vidět,
 * co klient dostane (zadani 8. 9. 2026: "ať je vše přehledné a intuitivní").
 */
export function OfferEditor({
  offer,
  issuer,
  company,
  issuers,
  companies,
  bankAccounts,
  projects,
  klientiProjektu,
  herciProjektu = {},
  vsichniHerci = [],
}: {
  offer: Offer;
  issuer: Party;
  company: Party;
  issuers: { id: string; name: string }[];
  companies: FirmaVolba[];
  bankAccounts: { label: string; accountNumber: string | null; iban: string | null }[];
  projects: ProjectChoice[];
  /**
   * Klient vedený u projektu (ID projektu -> jméno a e-mail). Podle něj se
   * pozná, komu nabídka poletí - zadání 17. 9. 2026.
   */
  klientiProjektu: Record<string, { jmeno: string | null; email: string }>;
  /** Herci projektu (ID projektu → jména) pro tlačítko „Přidat herce z projektu". */
  herciProjektu?: Record<string, string[]>;
  /**
   * Všichni herci portálu do castingu (15. 12. 2026) - `herciProjektu` jsou
   * jen ti u téhle zakázky, a do nabídky se obsazuje i někdo, kdo u ní ještě
   * zapsaný není.
   */
  vsichniHerci?: string[];
}) {
  const router = useRouter();
  const t = usePreklad();
  const jazyk = useJazyk();
  const schvalena = offer.status === 'APPROVED';
  /**
   * SCHVÁLENÁ NABÍDKA UŽ SE NEZAMYKÁ (zadání 11. 12. 2026: „uprav to tak, ať
   * to můžu ještě měnit a projeví se to i u něj").
   *
   * Dřív tu stálo `offer.status === 'APPROVED'` a schválená nabídka se dala
   * opravit jen oklikou: nejdřív zrušit schválení, pak upravit. Teď se píše
   * rovnou - a uložení samo shodí schválení zpátky na Odeslanou, protože
   * klient odsouhlasil jiné znění (viz /api/admin/offers/[id]). Proměnná
   * zůstává u polí, ať je vidět, co je dřív zavíralo.
   */
  const locked = false;
  /**
   * Neulozena nabidka - clovek klikl na "Nova nabidka" a rovnou vidi doklad
   * (zadani 10. 9. 2026: "dej pryc ten mezikrok"). Vznikne az tlacitkem
   * Ulozit, takze rozmysleni nenechava v seznamu prazdny doklad ani diru
   * v ciselne rade.
   */
  const jesteNeulozena = offer.id === 'nova';

  const [form, setForm] = useState({
    issuerCompanyId: offer.issuerCompanyId,
    companyId: offer.companyId,
    currency: offer.currency,
    issueDate: offer.issueDate,
    validUntil: offer.validUntil,
    subject: offer.subject,
    note: offer.note,
    caflouProjectId: offer.caflouProjectId,
    jazyk: offer.jazyk,
    // Sleva na celem dokladu (zadani 14. 9. 2026). Jde s formularem, takze
    // se uklada stejnou cestou jako zbytek.
    slevaProcent: offer.slevaProcent ?? 0,
    slevaMinor: offer.slevaMinor ?? 0,
    slevaPopis: offer.slevaPopis ?? '',
    // Licence z projektu na nabídce (4. 12. 2026) - viz zaškrtávátko níž.
    zobrazitLicence: offer.zobrazitLicence ?? false,
    // Další adresy jen pro tuhle nabídku (16. 12. 2026).
    dalsiPrijemci: offer.dalsiPrijemci ?? [],
  });
  /** Co je zrovna rozepsané v poli „přidat adresu" - uloží se až tlačítkem. */
  const [novyPrijemce, setNovyPrijemce] = useState('');
  const [chybaPrijemce, setChybaPrijemce] = useState<string | null>(null);
  const sazbaDph = vychoziSazbaDph(issuer.vatPayer);
  const prazdnaPolozka = useCallback(() => emptyItem(sazbaDph), [sazbaDph]);
  const [items, setItems] = useState<Item[]>(
    offer.items.length > 0 ? offer.items : [emptyItem(vychoziSazbaDph(issuer.vatPayer))],
  );
  /**
   * LICENCE VYBRANÉHO PROJEKTU (4. 12. 2026). Nabídka si je neopisuje, jen
   * se na ně odkazuje - tady se načítají proto, aby bylo při přípravě vidět,
   * co se na doklad vytiskne, a to i když se projekt zrovna přepnul.
   */
  const [licenceProjektu, setLicenceProjektu] = useState<{ nazev: string; ikona: string | null }[]>([]);
  useEffect(() => {
    const projekt = form.caflouProjectId;
    if (!projekt) {
      setLicenceProjektu([]);
      return;
    }
    let platne = true;
    void fetch(`/api/admin/projekty/licence?projekt=${encodeURIComponent(projekt)}`)
      .then((r) => (r.ok ? r.json() : { licence: [] }))
      .then((d) => {
        if (platne) setLicenceProjektu(d.licence ?? []);
      })
      .catch(() => undefined);
    return () => {
      platne = false;
    };
  }, [form.caflouProjectId]);
  /**
   * NÁZEV SE BERE Z PROJEKTU (zadání 15. 9. 2026: „když tvořím novou nabídku,
   * mohlo by si to taky brát název nabídky z názvu projektu. Pak chci ale
   * název mít možnost upravit, když třeba budou varianty nabídek").
   *
   * Doplní se jen do PRÁZDNÉHO pole a jen dokud si název nikdo nepřepsal -
   * u druhé varianty nabídky („…varianta B") by ho portál jinak přepsal zpátky.
   */
  const [nazevRucne, setNazevRucne] = useState(Boolean(offer.subject.trim()));

  /**
   * Komu nabídka poletí. Stejné pořadí jako na serveru (lib/prijemceNabidky.ts):
   * adresy, které má firma vyplněné zvlášť na nabídky (12. 10. 2026), pak
   * klient vyplněný u projektu, a teprve když ho projekt nemá, kontakt firmy.
   * Počítá se ze současného výběru, ať je to vidět hned po přehození projektu.
   */
  const naNabidky = (company.nabidkyEmaily ?? []).map((e) => e.trim()).filter(Boolean);
  const klientProjektu = form.caflouProjectId ? klientiProjektu[form.caflouProjectId] : undefined;
  /**
   * KONTAKT FIRMY SNESE VÍC ADRES (20. 10. 2026) a server je posílá všechny -
   * tady se do 16. 12. 2026 ukazovala jen ta první, takže seznam v editoru
   * neodpovídal tomu, co doopravdy odejde.
   */
  const firemni = [
    ...new Set(
      [company.contactEmail, ...(company.kontaktEmaily ?? [])]
        .map((e) => (e ?? '').trim())
        .filter(Boolean),
    ),
  ];
  const prijemce: { jmeno: string | null; email: string; zdroj: 'nabidky' | 'klient' | 'firma' } | null =
    naNabidky.length > 0
      ? { jmeno: null, email: naNabidky.join(', '), zdroj: 'nabidky' }
      : klientProjektu
        ? { ...klientProjektu, zdroj: 'klient' }
        : firemni.length > 0
          ? { jmeno: null, email: firemni.join(', '), zdroj: 'firma' }
          : null;

  /** Adresy, které portál najde sám - jako seznam, ať jdou vypsat pod sebe. */
  const najdeneAdresy =
    naNabidky.length > 0
      ? naNabidky
      : klientProjektu
        ? [klientProjektu.email]
        : firemni;
  /**
   * Jméno příjemce je uprostřed věty tučně, takže se věta dělí přes
   * prelozitKolem - viz pravidlo 7 v docs/preklad-portalu.md.
   */
  const posleme = prelozitKolem(jazyk, 'nabidka.posleme', 'prijemce');

  /** Co se posílá do náhledu - jen to, co je na dokumentu vidět. */
  const nahledTelo = {
    druh: 'NABIDKA' as const,
    id: offer.id,
    issuerCompanyId: form.issuerCompanyId,
    companyId: form.companyId,
    currency: form.currency,
    issueDate: form.issueDate,
    validUntil: form.validUntil || null,
    subject: form.subject,
    note: form.note,
    projectName: projects.find((p) => p.id === form.caflouProjectId)?.label ?? offer.projectName ?? null,
    jazyk: form.jazyk === 'EN' ? ('en' as const) : ('cs' as const),
    // Aby sleva byla vidět i v náhledu PDF, ne až po uložení.
    slevaProcent: form.slevaProcent,
    slevaMinor: form.slevaMinor,
    slevaPopis: form.slevaPopis,
    // Licence si server dohledá podle projektu, posílá se jen přepínač -
    // náhled se tím změní i při přepnutí projektu, ještě před uložením.
    zobrazitLicence: form.zobrazitLicence,
    caflouProjectId: form.caflouProjectId || null,
    items: items.map((i) => ({
      description: i.description,
      quantity: Number(i.quantity) || 0,
      unit: i.unit,
      unitPriceMinor: i.unitPriceMinor,
      vatRate: i.vatRate,
    })),
  };
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /**
   * RUCNI SCHVALENI (zadani 14. 9. 2026: „potrebuji pridat moznost rucne
   * schvalit nabidku"). Nabidky se casto odsouhlasi telefonem nebo mailem
   * a odkaz s tokenem uz nikdo nepouzije - stav pak v portalu visi na
   * „Odeslana", i kdyz je davno domluveno.
   */
  const [schvalovani, setSchvalovani] = useState(false);
  const [kdoSchvalil, setKdoSchvalil] = useState('');
  const [schvaluji, setSchvaluji] = useState(false);

  // Kolik z nabidky uz odeslo ve fakturach a kolik zbyva (zadani 15. 9. 2026).
  const vyfakturovano = offer.faktury.reduce((soucet, f) => soucet + f.celkemMinor, 0);

  const totals = useMemo(
    () => computeTotals(items, { slevaProcent: form.slevaProcent, slevaMinor: form.slevaMinor, slevaPopis: form.slevaPopis }),
    [items, form.slevaProcent, form.slevaMinor, form.slevaPopis],
  );
  const zbyva = Math.max(0, totals.incVat - vyfakturovano);
  const approvalUrl = typeof window !== 'undefined' ? `${window.location.origin}/nabidka/${offer.approvalToken}` : '';

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setInfo(null);
  }

  function updateItem(index: number, patch: Partial<Item>) {
    setItems((current) => current.map((it, i) => (i === index ? { ...it, ...patch } : it)));
    setInfo(null);
  }

  function addItem() {
    setItems((current) => [...current, prazdnaPolozka()]);
  }

  /**
   * HERCI Z PROJEKTU DO POLOŽEK (zadání 22. 9. 2026: „jakmile budu tvořit
   * nabídku, tak se mi nějakým tlačítkem přenesou i do položkového rozpočtu
   * a já si k nim napíšu jen ceny"). Každý herec = jedna položka bez ceny;
   * kdo už v položkách je, nepřidá se znovu. Prázdný první řádek se nahradí.
   */
  /**
   * POLOŽKY Z ROZPOČTU PROJEKTU (zadání 19. 11. 2026: „u dokladů nemůžu stále
   * přidat položku z rozpočtu"). Rozpočet se načte, jakmile je vybraný
   * projekt; tlačítko se ukáže, jen když je co přidat.
   */
  const [rozpocet, setRozpocet] = useState<PolozkaRozpoctu[]>([]);
  const [rozpocetStav, setRozpocetStav] = useState<StavRozpoctu>('nic');
  useEffect(() => {
    let platne = true;
    if (!form.caflouProjectId) {
      setRozpocet([]);
      setRozpocetStav('nic');
      return;
    }
    setRozpocetStav('nacitam');
    void nactiRozpocetProjektu(form.caflouProjectId).then((v) => {
      if (!platne) return;
      setRozpocet(v.polozky);
      setRozpocetStav(v.ok ? 'hotovo' : 'chyba');
    });
    return () => {
      platne = false;
    };
  }, [form.caflouProjectId]);

  const chybejiciZRozpoctuDokladu = chybejiciZRozpoctu(rozpocet, items);
  /**
   * CO NA TLAČÍTKU STOJÍ. Dřív se schovávalo, když nebylo co vložit - a to
   * vypadalo, jako by funkce vůbec neexistovala (19. 11. 2026: „ale já to
   * potřebuju hlavně i u nabídky!!"). Teď je vidět vždycky, když je vybraný
   * projekt, a říká, proč se zrovna nedá nic vzít.
   */
  const rozpocetPopis =
    rozpocetStav === 'nacitam'
      ? t('doklad.rozpocetNacitam')
      : rozpocetStav === 'chyba'
        ? t('doklad.rozpocetChyba')
        : chybejiciZRozpoctuDokladu.length > 0
          ? t('doklad.zRozpoctu', { pocet: chybejiciZRozpoctuDokladu.length })
          : rozpocet.length > 0
            ? t('doklad.rozpocetVseVlozeno')
            : t('doklad.rozpocetPrazdny');

  function pridatZRozpoctu() {
    setItems((current) => sPolozkamiZRozpoctu(current, rozpocet, prazdnaPolozka));
    setInfo(null);
  }

  const herciVybranehoProjektu = form.caflouProjectId ? herciProjektu[form.caflouProjectId] ?? [] : [];
  const popisHerce = (jmeno: string) => (form.jazyk === 'EN' ? `Voice-over – ${jmeno}` : `Hlasový výkon – ${jmeno}`);
  const chybejiciHerci = herciVybranehoProjektu.filter(
    (j) => !items.some((i) => i.description.trim().toLowerCase() === popisHerce(j).toLowerCase()),
  );
  function pridatHerce() {
    setItems((current) => {
      const bezPrazdnych = current.filter((i) => i.description.trim() || i.unitPriceMinor);
      return [
        ...bezPrazdnych,
        ...chybejiciHerci.map((j) => ({ ...prazdnaPolozka(), description: popisHerce(j) })),
      ];
    });
  }

  function removeItem(index: number) {
    setItems((current) => (current.length === 1 ? [prazdnaPolozka()] : current.filter((_, i) => i !== index)));
  }

  async function save() {
    setSaving(true);
    setError(null);
    setInfo(null);
    try {
      if (!form.companyId) {
        setError(t('nabidka.chybaBezOdberatele'));
        return false;
      }
      /**
       * Řádek s cenou, ale bez popisu se DŘÍV tiše zahodil a doklad se uložil
       * bez položek s nulou (oprava 30. 9. 2026). Teď se uložení zastaví a
       * řekne se, o který řádek jde - viz pripravPolozky v lib/doklady.ts.
       */
      const pripravene = pripravPolozky(items);
      if (pripravene.chybiPopis !== null) {
        setError(t('doklad.chybaPolozkaBezPopisu', { radek: pripravene.chybiPopis }));
        return false;
      }

      const telo = {
        ...form,
        validUntil: form.validUntil || null,
        items: pripravene.polozky.map((i) => ({
            description: i.description.trim(),
            quantity: Number(i.quantity) || 0,
            unit: i.unit || undefined,
            unitPriceMinor: i.unitPriceMinor,
            vatRate: i.vatRate,
          })),
      };
      const res = jesteNeulozena
        ? await fetch('/api/admin/offers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(telo),
          })
        : await fetch(`/api/admin/offers/${offer.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(telo),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('nabidka.chybaUlozeni')));
        return false;
      }
      if (jesteNeulozena && data?.id) {
        router.push(`/admin/doklady/nabidky/${data.id}`);
        router.refresh();
        return true;
      }
      /**
       * Když uložení shodilo schválení (11. 12. 2026), musí to být vidět hned
       * - jinak by „Uloženo." zakrylo, že klient o nabídku přišel a čeká se
       * na jeho nové odklepnutí.
       */
      setInfo(
        data?.schvaleniZruseno
          ? jazyk === 'en'
            ? 'Saved. The approval was cancelled — the client has to approve the quote again on the same link.'
            : 'Uloženo. Schválení padlo — klient musí nabídku na stejném odkazu schválit znovu.'
          : t('nabidka.ulozeno'),
      );
      router.refresh();
      return true;
    } catch {
      setError(t('nabidka.chybaUlozeni'));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function sendToClient() {
    const saved = await save();
    if (!saved) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/offers/${offer.id}/send`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('nabidka.chybaOdeslani')));
        return;
      }
      setInfo(t('nabidka.odeslanoNa', { email: data.to }));
      router.refresh();
    } catch {
      setError(t('nabidka.chybaOdeslani'));
    } finally {
      setSending(false);
    }
  }

  async function schvalitRucne() {
    // Nejdriv ulozit: schvalena nabidka je zamcena, takze rozdelane zmeny
    // by uz do ni nesly dostat.
    const saved = await save();
    if (!saved) return;
    setSchvaluji(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/offers/${offer.id}/schvaleni`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jmeno: kdoSchvalil.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('nabidka.chybaSchvaleni')));
        return;
      }
      setSchvalovani(false);
      setKdoSchvalil('');
      setInfo(t('nabidka.oznacenaSchvalena'));
      router.refresh();
    } catch {
      setError(t('nabidka.chybaSchvaleni'));
    } finally {
      setSchvaluji(false);
    }
  }

  async function zrusitSchvaleni() {
    setSchvaluji(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/offers/${offer.id}/schvaleni`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('nabidka.chybaZruseniSchvaleni')));
        return;
      }
      setInfo(t('nabidka.schvaleniZruseno'));
      router.refresh();
    } catch {
      setError(t('nabidka.chybaZruseniSchvaleni'));
    } finally {
      setSchvaluji(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(approvalUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t('nabidka.chybaKopirovani'));
    }
  }

  /**
   * Faktura z nabídky. Nic se tu nezakládá - otevře se předvyplněný doklad
   * k úpravě a teprve tam se uloží (zadani 8. 9. 2026: "chci se dostat ještě
   * do editace faktury a až pak ji uložit"). Dřív klik rovnou založil
   * rozpracovanou fakturu a snědl číslo z řady.
   */
  function createInvoice() {
    router.push(`/admin/doklady/faktury/nova?nabidka=${offer.id}`);
  }

  async function remove() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/offers/${offer.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(hlaskaChyby(data, t, t('nabidka.chybaSmazani')));
        return;
      }
      router.push('/admin/doklady/nabidky');
      router.refresh();
    } catch {
      setError(t('nabidka.chybaSmazani'));
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    'rounded-lg border border-line bg-field px-3 py-2 text-ink font-heading text-sm outline-none focus:border-brand-purple w-full disabled:opacity-70';
  const cellClass =
    'rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink font-heading text-sm outline-none focus:border-brand-purple w-full disabled:bg-field disabled:opacity-70';
  /** Popisek nad malym polem v radku polozky - nahrazuje hlavicku tabulky. */
  const popiskaClass = 'text-[10px] font-heading text-muted uppercase tracking-wide';

  // Editor je omezeny sirkou a vycentrovany (zadani 10. 9. 2026: "ta
  // vyberova pole jsou strasne roztahana na sirku"). Formularove radky
  // natazene pres celou obrazovku se spatne ctou a doklad vedle nich by
  // zbyl uzky a nizky.
  return (
    <div className="flex flex-col gap-5 w-full max-w-[1460px] mx-auto">
      {/* CO UŽ JE Z NABÍDKY VYFAKTUROVANÉ (zadání 15. 9. 2026: „když bude
          nabídka na nějakou cenu a my to pak částečně vyfakturujeme… jestli to
          bude v pohodě, když z jedné nabídky udělám dvě faktury"). Faktur může
          být víc; tady je vidět kolik z nabídky padlo a co zbývá. */}
      {offer.faktury.length > 0 && (
        <div className="bg-surface rounded-card border border-line shadow-sm p-4 flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <span className="text-xs font-heading text-muted uppercase tracking-wide">
              {t('nabidka.vyfakturovano')}
            </span>
            <span className="text-sm font-heading text-ink">
              {t('nabidka.vyfakturovanoZ', {
                castka: formatMoney(vyfakturovano, form.currency, jazyk),
                celkem: formatMoney(totals.incVat, form.currency, jazyk),
              })}
              {zbyva > 0 ? (
                <span className="text-muted">
                  {' · '}
                  {t('nabidka.zbyva', { castka: formatMoney(zbyva, form.currency, jazyk) })}
                </span>
              ) : (
                <span className="text-status-done">
                  {' · '}
                  {t('nabidka.vyfakturovanoCele')}
                </span>
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {offer.faktury.map((f) => (
              <a
                key={f.id}
                href={`/admin/doklady/faktury/${f.id}`}
                className="inline-flex items-center gap-2 rounded-pill border border-line bg-field px-3 py-1 text-xs font-heading text-ink no-underline hover:border-brand-purple"
              >
                {f.number}
                <span className="text-muted">{formatMoney(f.celkemMinor, form.currency, jazyk)}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Lišta se stavem a akcemi - drží se nahoře, aby byla pořád po ruce. */}
      <div className="bg-surface rounded-card border border-line shadow-sm p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-display text-2xl text-ink">{offer.number}</span>
          <span
            className={`inline-flex items-center text-xs font-heading font-semibold px-2.5 py-1 rounded-pill ${OFFER_STATUS_CLASSES[offer.status]}`}
          >
            {KLICE_STAVU[offer.status] ? t(KLICE_STAVU[offer.status]) : offer.status}
          </span>
          {offer.approvedAt && (
            <span className="text-xs font-body text-muted">
              {offer.approvedByName
                ? t('nabidka.schvalenoKdyKym', {
                    datum: formatDatumCas(jazyk, new Date(offer.approvedAt)),
                    jmeno: offer.approvedByName,
                  })
                : t('nabidka.schvalenoKdy', {
                    datum: formatDatumCas(jazyk, new Date(offer.approvedAt)),
                  })}
            </span>
          )}
          {offer.rejectedAt && !offer.approvedAt && (
            <span className="text-xs font-body text-danger">
              {t('nabidka.odmitnutoKdy', { datum: formatDatumCas(jazyk, new Date(offer.rejectedAt)) })}
            </span>
          )}
          {offer.sentAt && !offer.approvedAt && !offer.rejectedAt && (
            <span className="text-xs font-body text-muted">
              {t('nabidka.odeslanoKdy', { datum: formatDatumCas(jazyk, new Date(offer.sentAt)) })}
            </span>
          )}
          {/* ZMĚNĚNO PO SCHVÁLENÍ (11. 12. 2026). Schválení tím padlo, takže
              u nabídky musí být vidět, že ji klient JEDNOU schválenou měl
              a čeká se na nové odklepnutí - jinak vypadá, jako by schválená
              nikdy nebyla. Věty jsou zatím tady: lib/jazyk.ts má
              rozpracovanou překladovou dávku, přesunou se, až doběhne. */}
          {offer.zmenenoPoSchvaleniAt && !offer.approvedAt && (
            <span className="text-xs font-body text-danger">
              {jazyk === 'en'
                ? `Changed on ${formatDatumCas(jazyk, new Date(offer.zmenenoPoSchvaleniAt))} after it had been approved${
                    offer.drivSchvalilKdo ? ` by ${offer.drivSchvalilKdo}` : ''
                  } — the client has to approve it again.`
                : `Změněno ${formatDatumCas(jazyk, new Date(offer.zmenenoPoSchvaleniAt))} až po schválení${
                    offer.drivSchvalilKdo ? ` (schválil ${offer.drivSchvalilKdo})` : ''
                  } — klient musí schválit znovu.`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!jesteNeulozena && (
          <button
            type="button"
            onClick={copyLink}
            className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-field transition-colors"
          >
            {copied ? t('nabidka.zkopirovano') : t('nabidka.odkazProKlienta')}
          </button>
          )}
          {/* NÁHLED STRÁNKY PRO KLIENTA (5. 12. 2026: „potřeboval bych vidět
              někde jak vypadá ta nabídka. Třeba nějaký náhled").

              Náhled vedle je PDF; tohle je ta WEBOVÁ stránka, na kterou vede
              odkaz z mailu - a jen tam je obsazení s přehrávači. Otevírá se
              rovnou ta skutečná stránka v novém panelu, ne kopie: kopie by
              se dřív nebo později rozešla s tím, co klient opravdu vidí.

              Text je tady, ne ve slovníku: lib/jazyk.ts si drží paralelní
              překladová dávka. Až doběhne, přestěhuje se. */}
          {!jesteNeulozena && (
          <a
            href={`/nabidka/${offer.approvalToken}`}
            target="_blank"
            rel="noreferrer"
            className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-field transition-colors no-underline"
          >
            {jazyk === 'en' ? 'Preview the client page' : 'Náhled stránky pro klienta'}
          </a>
          )}
          {/* Fakturu jde vystavit z kazde nabidky, kterou klient neodmitl
              (zadani 8. 9. 2026) - schvaleni pres odkaz je dobrovolne a
              casto se domlouva telefonem.

              Tlacitko je plna zelena plocha: zeleny text na zelenkavem
              podkladu se v tmavem rezimu ztratil (zprava uzivatele
              13. 9. 2026: "to tlacitko Vystavit fakturu nejde v nabidkach
              precist"). */}
          {offer.status !== 'REJECTED' && !jesteNeulozena && (
            <button
              type="button"
              onClick={createInvoice}
              disabled={saving || sending}
              className="bg-brand-green text-onAccent font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:brightness-95 transition-[filter] disabled:opacity-60 whitespace-nowrap"
            >
              {offer.faktury.length > 0 ? t('nabidka.vystavitDalsiFakturu') : t('nabidka.vystavitFakturu')}
            </button>
          )}
          {!locked && (
            <>
              {/* Rucni schvaleni (zadani 14. 9. 2026). Nabizi se i u odmitnute
                  nabidky: klient obcas klikne vedle nebo si to rozmysli
                  a bez teto cesty by uz nebylo jak stav opravit. */}
              {!jesteNeulozena && (
                <button
                  type="button"
                  onClick={() => {
                    setSchvalovani((v) => !v);
                    setError(null);
                  }}
                  disabled={saving || sending || schvaluji}
                  className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-field transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {t('nabidka.schvalitRucne')}
                </button>
              )}
              {!jesteNeulozena && (
              <button
                type="button"
                onClick={sendToClient}
                disabled={saving || sending}
                className="border border-brand-purple text-brand-purple font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-tint transition-colors disabled:opacity-60"
              >
                {sending ? t('nabidka.odesilam') : t('nabidka.odeslatKlientovi')}
              </button>
              )}
              <button
                type="button"
                onClick={save}
                disabled={saving || sending}
                className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
              >
                {saving ? t('obecne.ukladam') : t('obecne.ulozit')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Rucni schvaleni: kdo na strane klienta souhlasil (zadani 14. 9. 2026).
          Jmeno je nepovinne, ale uklada se do stejneho pole jako u schvaleni
          odkazem, takze se pak tiskne a zobrazuje uplne stejne. */}
      {schvalovani && !locked && (
        <div className="bg-surface rounded-card border border-line shadow-sm p-4 flex flex-col gap-3">
          <p className="text-sm text-ink m-0">{t('nabidka.schvaleniPopis')}</p>
          <div className="flex items-end gap-2 flex-wrap">
            <label className="flex flex-col gap-1 flex-1 min-w-[240px]">
              <span className="text-[10px] font-heading text-muted uppercase tracking-wide">
                {t('nabidka.kdoSchvalil')}
              </span>
              <input
                type="text"
                value={kdoSchvalil}
                onChange={(e) => setKdoSchvalil(e.target.value)}
                placeholder={t('nabidka.kdoSchvalilPlaceholder')}
                className={inputClass}
              />
            </label>
            <button
              type="button"
              onClick={schvalitRucne}
              disabled={saving || sending || schvaluji}
              className="bg-brand-green text-onAccent font-heading font-semibold text-sm rounded-lg px-5 py-2 hover:brightness-95 transition-[filter] disabled:opacity-60 whitespace-nowrap"
            >
              {schvaluji ? t('obecne.ukladam') : t('nabidka.schvalitNabidku')}
            </button>
            <button
              type="button"
              onClick={() => setSchvalovani(false)}
              disabled={schvaluji}
              className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-field transition-colors disabled:opacity-60"
            >
              {t('obecne.zpet')}
            </button>
          </div>
        </div>
      )}

      {/* DVA SLOUPCE (zadani 10. 9. 2026): vlevo udaje, vpravo hotovy doklad. */}
      {/* Dokument ma vic mista nez formular (zadani 10. 9. 2026: "nahled
          jeste trosku zvetsi") - do pulky sirky uz se vic vejit nemuze,
          takze si bere 600 bodu a formular zbytek. Dva sloupce az od xl,
          na uzsim okne by na formular zbylo pod 400 bodu. */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,620px)] gap-5 items-start">
      <div className="flex flex-col gap-5 min-w-0">

      {schvalena && (
        <div className="bg-okTint border border-line rounded-lg px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
          {/* Věta je zatím tady, ne ve slovníku: lib/jazyk.ts má rozpracovanou
              překladovou dávku. Přesune se, až doběhne. */}
          <p className="text-sm text-ink m-0">
            {jazyk === 'en'
              ? 'The client has approved this quote. You can still change it — saving a change cancels the approval, the quote goes back to Sent and the client has to approve it again on the same link.'
              : 'Klient tuhle nabídku schválil. Měnit ji jde dál — uložením změny schválení padne, nabídka se vrátí mezi odeslané a klient ji na stejném odkazu schválí znovu.'}
          </p>
          {/* Zpetne zruseni schvaleni (zadani 14. 9. 2026) - rucne se da
              kliknout vedle a bez teto cesty by zamcenou nabidku uz nikdo
              neopravil. */}
          <button
            type="button"
            onClick={zrusitSchvaleni}
            disabled={schvaluji}
            className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2 hover:bg-surface transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {schvaluji ? t('nabidka.rusim') : t('nabidka.zrusitSchvaleni')}
          </button>
        </div>
      )}
      {error && <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-4 py-3 m-0">{error}</p>}
      {info && <p className="text-sm text-ink bg-tint border border-line rounded-lg px-4 py-3 m-0">{info}</p>}

      {/* Vlastní doklad */}
      <div className="bg-surface rounded-card border border-line shadow-sm overflow-hidden">
        {/* Hlavička: dodavatel vs. odběratel */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6 border-b border-line">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-heading text-muted uppercase tracking-wide">
              {t('nabidka.dodavatel')}
            </span>
            {locked ? (
              <p className="font-heading font-semibold text-ink m-0">{issuer.name}</p>
            ) : (
              <VyberPole
                value={form.issuerCompanyId}
                onChange={(e) => set('issuerCompanyId', e.target.value)}
                className={inputClass}
              >
                {issuers.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </VyberPole>
            )}
            <p className="text-sm font-body text-muted m-0">
              {formatAddress(issuer) || '—'}
              <br />
              {issuer.ic ? `IČ ${issuer.ic}` : ''} {issuer.dic ? `· DIČ ${issuer.dic}` : ''}
              {issuer.vatPayer === false ? ` · ${t('nabidka.neplatceDph')}` : ''}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-heading text-muted uppercase tracking-wide">
              {t('nabidka.odberatel')}
            </span>
            {locked ? (
              <p className="font-heading font-semibold text-ink m-0">{company.name}</p>
            ) : (
              /* Hledani s lupou misto rozbalovaciho seznamu (zadani 13. 9. 2026). */
              <VyberFirmy firmy={companies} hodnota={form.companyId} onZmena={(id) => set('companyId', id)} />
            )}
            <p className="text-sm font-body text-muted m-0">
              {formatAddress(company) || '—'}
              <br />
              {company.ic ? `IČ ${company.ic}` : ''} {company.dic ? `· DIČ ${company.dic}` : ''}
            </p>
            {/* KOMU TO POLETÍ (zadání 17. 9. 2026: „mělo by tady být spíše
                vidět, na jakého klienta nabídku vystavuji"). Nabídka jde
                klientovi vyplněnému u projektu, a teprve když ho projekt nemá,
                na kontakt firmy - stejně to počítá server při odeslání, viz
                lib/prijemceNabidky.ts. Az kdyz je nekdo vybrany (13. 9. 2026). */}
            {form.companyId && (
              <p
                className={`text-xs font-body m-0 ${prijemce ? 'text-muted' : 'text-danger'}`}
              >
                {prijemce ? (
                  <>
                    {posleme[0]}
                    <b className="text-ink font-heading">{prijemce.jmeno ?? prijemce.email}</b>
                    {posleme[1]}
                    {prijemce.jmeno ? ` · ${prijemce.email}` : ''}
                    <span className="block">
                      {prijemce.zdroj === 'nabidky'
                        ? t('nabidka.prijemceZNabidek')
                        : prijemce.zdroj === 'klient'
                          ? t('nabidka.prijemceZKlienta')
                          : t('nabidka.prijemceZFirmy')}
                    </span>
                  </>
                ) : form.caflouProjectId ? (
                  t('nabidka.neniKomuPoslatProjekt')
                ) : (
                  t('nabidka.neniKomuPoslat')
                )}
              </p>
            )}
            {/* CELÝ SEZNAM PŘÍJEMCŮ A ADRESA NAVÍC (zadání 16. 12. 2026:
                „ať se mi to zkrátka ukáže celé hned pro dělání nabídky, komu
                to půjde + přidat další mail").
                Věty jsou zatím tady, ne ve slovníku: lib/jazyk.ts má
                rozpracovanou překladovou dávku a přesunou se, až doběhne. */}
            {form.companyId && !jesteNeulozena && (
              <PrijemciNabidky
                najdene={najdeneAdresy}
                dalsi={form.dalsiPrijemci ?? []}
                locked={locked}
                en={jazyk === 'en'}
                hodnota={novyPrijemce}
                chyba={chybaPrijemce}
                onHodnota={(v) => {
                  setNovyPrijemce(v);
                  setChybaPrijemce(null);
                }}
                onPridat={() => {
                  const adresa = novyPrijemce.trim();
                  if (!adresa) return;
                  // Stejná kontrola jako na serveru; víc po člověku nechceme.
                  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adresa)) {
                    setChybaPrijemce(jazyk === 'en' ? 'That is not an e-mail address.' : 'Tohle není e-mailová adresa.');
                    return;
                  }
                  const uzTam = new Set(
                    [...najdeneAdresy, ...(form.dalsiPrijemci ?? [])].map((e) => e.toLowerCase()),
                  );
                  if (uzTam.has(adresa.toLowerCase())) {
                    setChybaPrijemce(jazyk === 'en' ? 'That address is already here.' : 'Tahle adresa už tu je.');
                    return;
                  }
                  set('dalsiPrijemci', [...(form.dalsiPrijemci ?? []), adresa]);
                  setNovyPrijemce('');
                }}
                onSmazat={(adresa) =>
                  set(
                    'dalsiPrijemci',
                    (form.dalsiPrijemci ?? []).filter((e) => e !== adresa),
                  )
                }
              />
            )}
          </div>
        </div>

        {/* Předmět a data */}
        {/* Dva sloupce, ne ctyri: formular ted sedi v polovine sirky, ve
            ctyrech by byla policka na datum uzka na precteni. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-4 p-6 border-b border-line">
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-sm font-body text-ink">{t('nabidka.nazev')}</span>
            <input
              value={form.subject}
              disabled={locked}
              onChange={(e) => {
                setNazevRucne(true);
                set('subject', e.target.value);
              }}
              placeholder={t('nabidka.nazevPlaceholder')}
              className={inputClass}
            />
            {!nazevRucne && (
              <span className="text-xs font-body text-muted">{t('nabidka.nazevZProjektu')}</span>
            )}
          </label>
          {/* Projekt (zadani 8. 9. 2026) - nabidka se pak ukaze v detailu projektu
              a vazba se prenese i na fakturu z ni vystavenou. */}
          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-sm font-body text-ink">{t('nabidka.projekt')}</span>
            <ProjectSelect
              value={form.caflouProjectId}
              onChange={(id) => {
                const nazevProjektu = projects.find((p) => p.id === id)?.label.split(' — ')[0].trim() ?? '';
                setForm((f) => ({
                  ...f,
                  caflouProjectId: id,
                  subject: !nazevRucne && nazevProjektu ? nazevProjektu : f.subject,
                }));
              }}
              projects={projects}
              currentName={offer.projectName}
              disabled={locked}
              className={inputClass}
            />
          </label>

          {/* LICENCE NA NABÍDCE (zadání 4. 12. 2026: „chtěl bych na nabídku
              někde zaškrtnout licenci a objevila by se s ikonami přímo na
              nabídce. Podle toho, co zaškrtnu u projektu").

              Jen přepínač - které licence to jsou, rozhoduje projekt. Když
              se u projektu něco změní, změní se i nabídka, takže není co
              udržovat na dvou místech.

              UKAZUJE SE VŽDYCKY, I KDYŽ PROJEKT ŽÁDNÉ LICENCE NEMÁ (oprava
              4. 12. 2026: „nikde na nabídce se to nepropsalo"). Dřív se celý
              blok schoval a nebylo kde zaškrtnout ani proč - teď je vidět
              rovnou, že chybí zaškrtnutí u projektu, a kde se dělá. */}
          {form.caflouProjectId && (
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-sm font-body text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.zobrazitLicence}
                  disabled={locked || licenceProjektu.length === 0}
                  onChange={(e) => set('zobrazitLicence', e.target.checked)}
                  className="accent-brand-purple"
                />
                {/* Text je tady, ne ve slovníku: lib/jazyk.ts si drží
                    paralelní překladová dávka a nemá se do něj sahat
                    z více stran naráz. Až dávka doběhne, přestěhuje se. */}
                {jazyk === 'en'
                  ? 'Print the project licences on the offer'
                  : 'Vytisknout licence z projektu na nabídku'}
              </label>
              {licenceProjektu.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {licenceProjektu.map((l) => (
                    <span
                      key={l.nazev}
                      className={`inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-heading transition-colors ${
                        form.zobrazitLicence
                          ? 'border-brand-purple/40 bg-tint text-brand-purple'
                          : 'border-line bg-field text-muted'
                      }`}
                    >
                      {l.ikona && <KresbaIkony klic={l.ikona} velikost={14} />}
                      {l.nazev}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="m-0 text-xs font-body text-muted">
                  {jazyk === 'en'
                    ? 'This project has no licences ticked — tick them on the project card or on its outputs.'
                    : 'Tenhle projekt nemá zaškrtnuté žádné licence — zaškrtni je na kartě projektu nebo u jeho výstupů.'}
                </p>
              )}
            </div>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('nabidka.vystaveno')}</span>
            <DatumPole
              value={form.issueDate}
              disabled={locked}
              onChange={(e) => set('issueDate', e.target.value)}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('nabidka.platnostDo')}</span>
            <DatumPole
              value={form.validUntil}
              disabled={locked}
              onChange={(e) => set('validUntil', e.target.value)}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('nabidka.mena')}</span>
            <VyberPole
              value={form.currency}
              disabled={locked}
              onChange={(e) => set('currency', e.target.value as Currency)}
              className={inputClass}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {nazevMeny(c, jazyk)}
                </option>
              ))}
            </VyberPole>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('nabidka.jazykNabidky')}</span>
            <VyberPole
              value={form.jazyk}
              disabled={locked}
              onChange={(e) => set('jazyk', e.target.value as typeof form.jazyk)}
              className={inputClass}
            >
              <option value="CS">{t('listou.cestina')}</option>
              <option value="EN">{t('listou.anglictina')}</option>
            </VyberPole>
          </label>
        </div>

        {/* Položky */}
        <div className="p-6 flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">
              {t('nabidka.polozky')}
            </h2>
            <span className="text-xs font-body text-muted">{t('nabidka.cenyBezDph')}</span>
          </div>

          {/* Popis ma cely radek, cisla pod nim - stejne jako u faktury
              (zadani 13. 9. 2026: „pole, kam zadavam polozku, je moc kratke"). */}
          <div className="flex flex-col divide-y divide-line">
            {items.map((item, index) => (
              <div key={index} className="flex flex-col gap-2 py-3 first:pt-0">
                <div className="flex items-center gap-2">
                  <input
                    value={item.description}
                    disabled={locked}
                    onChange={(e) => updateItem(index, { description: e.target.value })}
                    placeholder={t('nabidka.popisPolozky')}
                    className={cellClass}
                  />
                  {/* PLUS U ŘÁDKU (zadání 20. 11. 2026: „dejme někde u toho řádku,
                      kde píšu položku +, a já tam přidám položku, kterou mám
                      v ceníku"). Vyplní TENHLE řádek, ne nový na konci. */}
                  {!locked && (
                    <VyberZCeniku
                      mena={form.currency}
                      onVlozit={(popis, cenaMinor) =>
                        updateItem(index, { description: popis, unitPriceMinor: cenaMinor })
                      }
                    />
                  )}
                  {!locked && (
                    <button
                      type="button"
                      onClick={() => removeItem(index)}
                      title={t('nabidka.odebratPolozku')}
                      aria-label={t('nabidka.odebratPolozku')}
                      className="shrink-0 text-muted hover:text-danger text-sm font-heading px-1"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="flex items-end gap-2 flex-wrap">
                  <label className="flex flex-col gap-1 w-20">
                    <span className={popiskaClass}>{t('nabidka.mnozstvi')}</span>
                    <input
                      inputMode="decimal"
                      value={item.quantity}
                      disabled={locked}
                      onChange={(e) =>
                        updateItem(index, { quantity: Number(e.target.value.replace(',', '.')) || 0 })
                      }
                      className={`${cellClass} text-right tabular-nums`}
                    />
                  </label>
                  <label className="flex flex-col gap-1 w-16">
                    <span className={popiskaClass}>{t('nabidka.jednotka')}</span>
                    <input
                      value={item.unit}
                      disabled={locked}
                      onChange={(e) => updateItem(index, { unit: e.target.value })}
                      placeholder="ks"
                      className={cellClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1 w-28">
                    <span className={popiskaClass}>{t('nabidka.cenaZaJednotku')}</span>
                    <input
                      inputMode="decimal"
                      defaultValue={item.unitPriceMinor ? minorToInput(item.unitPriceMinor) : ''}
                      placeholder="0,00"
                      disabled={locked}
                      onChange={(e) => updateItem(index, { unitPriceMinor: parseMoneyToMinor(e.target.value) })}
                      className={`${cellClass} text-right tabular-nums`}
                    />
                  </label>
                  <label className="flex flex-col gap-1 w-24">
                    <span className={popiskaClass}>{t('nabidka.dph')}</span>
                    <VyberPole
                      value={item.vatRate}
                      disabled={locked}
                      onChange={(e) => updateItem(index, { vatRate: Number(e.target.value) })}
                      className={`${cellClass} text-right`}
                    >
                      {VAT_RATES.map((r) => (
                        <option key={r} value={r}>
                          {t('nabidka.sazbaDph', { sazba: r })}
                        </option>
                      ))}
                    </VyberPole>
                  </label>
                  <span className="ml-auto flex flex-col gap-1 items-end">
                    <span className={popiskaClass}>{t('nabidka.celkemPolozka')}</span>
                    <span className="text-sm font-heading text-ink tabular-nums py-1.5">
                      {formatMoney(Math.round(item.quantity * item.unitPriceMinor), form.currency, jazyk)}
                    </span>
                  </span>
                </div>
              </div>
            ))}
          </div>

          {!locked && (
            <div className="flex items-center gap-3 flex-wrap">
              <AddButton type="button" onClick={addItem} className="self-start">
                {t('nabidka.pridatPolozku')}
              </AddButton>
              {chybejiciHerci.length > 0 && (
                <button
                  type="button"
                  onClick={pridatHerce}
                  title={chybejiciHerci.join(', ')}
                  className="text-sm font-heading font-semibold rounded-lg px-3 py-2 border border-line text-ink hover:border-brand-purple"
                >
                  {t('nabidka.herciZProjektu', { pocet: chybejiciHerci.length })}
                </button>
              )}
              {form.caflouProjectId && (
                <button
                  type="button"
                  onClick={pridatZRozpoctu}
                  disabled={chybejiciZRozpoctuDokladu.length === 0}
                  title={
                    chybejiciZRozpoctuDokladu.length > 0
                      ? chybejiciZRozpoctuDokladu.map((r) => r.nazev).join(', ')
                      : t('doklad.rozpocetKdeSePise')
                  }
                  className="text-sm font-heading font-semibold rounded-lg px-3 py-2 border border-line text-ink hover:border-brand-purple disabled:opacity-50 disabled:hover:border-line"
                >
                  {rozpocetPopis}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Součet */}
        <div className="border-t border-line p-6 flex justify-end">
          <div className="w-full max-w-xs flex flex-col gap-1.5">
            {/* Zaklad PRED slevou, at je videt, z ceho se slevovalo. Bez
                slevy je to totez cislo jako doted. */}
            <div className="flex items-center justify-between text-sm font-heading">
              <span className="text-muted">
                {totals.sleva > 0 ? t('nabidka.mezisoucetBezDph') : t('nabidka.zakladBezDph')}
              </span>
              <span className="text-ink tabular-nums">
                {formatMoney(totals.exVatPredSlevou, form.currency, jazyk)}
              </span>
            </div>

            <SlevaPole
              hodnoty={{
                slevaProcent: form.slevaProcent,
                slevaMinor: form.slevaMinor,
                slevaPopis: form.slevaPopis,
              }}
              onZmena={(zmena) => setForm((f) => ({ ...f, ...zmena }))}
              currency={form.currency}
              totals={totals}
              locked={locked}
            />

            {totals.sleva > 0 && (
              <div className="flex items-center justify-between text-sm font-heading">
                <span className="text-muted">{t('nabidka.zakladBezDphPoSleve')}</span>
                <span className="text-ink tabular-nums">{formatMoney(totals.exVat, form.currency, jazyk)}</span>
              </div>
            )}
            {totals.byRate.map((r) => (
              <div key={r.rate} className="flex items-center justify-between text-sm font-heading">
                <span className="text-muted">{t('nabidka.dphSazba', { sazba: r.rate })}</span>
                <span className="text-muted tabular-nums">{formatMoney(r.vat, form.currency, jazyk)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-line pt-2 mt-1">
              <span className="font-heading font-semibold text-ink">{t('nabidka.celkem')}</span>
              <span className="font-display text-xl text-ink tabular-nums">
                {formatMoney(totals.incVat, form.currency, jazyk)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* OBSAZENÍ A VÝBĚR HLASŮ (zadání 5. 12. 2026). Pod položkami, protože
          se to k nim váže - kdo ty hlasy namluví - a nad poznámkou, která je
          volný text na konec. Ukládá se vlastním tlačítkem; proč, je
          v ObsazeniEditor.tsx. */}
      <div className="grid grid-cols-1 gap-5">
        <ObsazeniEditor
          offerId={offer.id}
          locked={locked}
          herci={herciProjektu[form.caflouProjectId] ?? []}
          vsichniHerci={vsichniHerci}
        />
      </div>

      {/* Poznámka a účet */}
      <div className="grid grid-cols-1 gap-5">
        <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-2">
          <span className="text-xs font-heading text-muted uppercase tracking-wide">
            {t('nabidka.poznamkaProKlienta')}
          </span>
          <textarea
            value={form.note}
            disabled={locked}
            onChange={(e) => set('note', e.target.value)}
            rows={4}
            placeholder={t('nabidka.poznamkaPlaceholder')}
            className="rounded-lg border border-line bg-field px-3 py-2 text-ink font-body text-sm outline-none focus:border-brand-purple w-full disabled:opacity-70"
          />
        </div>

        <div className="bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-2">
          <span className="text-xs font-heading text-muted uppercase tracking-wide">
            {t('nabidka.bankovniUcet', { mena: CURRENCY_LABELS[form.currency] })}
          </span>
          {bankAccounts.length === 0 ? (
            <p className="text-sm text-muted font-body m-0">{t('nabidka.zadnyUcet')}</p>
          ) : (
            <ul className="list-none p-0 m-0 flex flex-col gap-1">
              {bankAccounts.map((a, i) => (
                <li key={i} className="text-sm font-heading text-ink">
                  {a.label}
                  <span className="block text-xs text-muted font-body tabular-nums">
                    {[a.accountNumber, a.iban].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      </div>

      <NahledDokladu
        telo={nahledTelo}
        titulek={t('nabidka.nahled')}
        nazevSouboru={`nabidka-${(jesteNeulozena ? 'nova' : offer.number).replace(/[^\w.-]+/g, '-')}.pdf`}
      />
      </div>

      {!locked && !jesteNeulozena && (
        <div>
          <TlacitkoSmazat
            onSmazat={remove}
            disabled={saving}
            popisek={t('nabidka.smazatNabidku')}
            otazka={t('nabidka.opravduSmazat')}
          />
        </div>
      )}
    </div>
  );
}

/**
 * KOMU NABÍDKA PŮJDE, CELÉ A PŘED ODESLÁNÍM (zadání 16. 12. 2026: „potřebuju
 * mít možnost, když posílám cenovou nabídku, abych mohl ručně přidat i email
 * další. Ať se mi to zkrátka ukáže celé hned pro dělání nabídky, komu to půjde
 * + přidat další mail").
 *
 * Nad tím stála jedna věta „Pošleme Janu Novákovi" - a u firmy, která má
 * kontaktů víc, se ukazoval jen první. Teď jsou adresy vypsané pod sebou tak,
 * jak doopravdy odejdou.
 *
 * ADRESA NAVÍC PATŘÍ K NABÍDCE, NE KE KARTĚ FIRMY. U konkrétní nabídky bývá
 * někdo navíc - nákupčí, asistentka, druhá strana agentury - a kvůli jednomu
 * mailu se nemá přepisovat karta firmy, odkud by chodil i příště. Proto se
 * ukládá k nabídce a přičítá se k nalezeným.
 *
 * Ukládá se SPOLU S NABÍDKOU, ne hned: dokud se nabídka neuloží, je adresa
 * jen rozepsaná - stejně jako cena nebo položka.
 */
function PrijemciNabidky({
  najdene,
  dalsi,
  locked,
  en,
  hodnota,
  chyba,
  onHodnota,
  onPridat,
  onSmazat,
}: {
  najdene: string[];
  dalsi: string[];
  locked: boolean;
  en: boolean;
  hodnota: string;
  chyba: string | null;
  onHodnota: (v: string) => void;
  onPridat: () => void;
  onSmazat: (adresa: string) => void;
}) {
  const vse = [...najdene, ...dalsi];
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {vse.length > 0 && (
        <ul className="list-none p-0 m-0 flex flex-col gap-0.5">
          {vse.map((adresa) => {
            const rucne = dalsi.includes(adresa);
            return (
              <li key={adresa} className="flex items-center gap-2 text-xs font-body text-ink">
                <span className="tabular-nums">{adresa}</span>
                {rucne && (
                  <>
                    <span className="text-muted">{en ? 'added here' : 'přidáno u nabídky'}</span>
                    {!locked && (
                      <button
                        type="button"
                        onClick={() => onSmazat(adresa)}
                        title={en ? 'Remove the address' : 'Odebrat adresu'}
                        aria-label={en ? 'Remove the address' : 'Odebrat adresu'}
                        className="text-muted hover:text-danger leading-none"
                      >
                        ×
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!locked && (
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="email"
            value={hodnota}
            onChange={(e) => onHodnota(e.target.value)}
            onKeyDown={(e) => {
              // Enter přidá adresu, ne odešle formulář.
              if (e.key === 'Enter') {
                e.preventDefault();
                onPridat();
              }
            }}
            placeholder={en ? 'Another e-mail…' : 'Další e-mail…'}
            className="rounded-lg border border-line bg-field px-2 py-1 text-ink font-body text-xs outline-none focus:border-brand-purple min-w-[200px]"
          />
          <button
            type="button"
            onClick={onPridat}
            className="border border-line text-ink font-heading font-semibold text-xs rounded-lg px-3 py-1 hover:bg-field transition-colors"
          >
            {en ? 'Add' : 'Přidat'}
          </button>
          <span className="text-[11px] font-body text-muted">
            {en ? 'Saved with the quote.' : 'Uloží se s nabídkou.'}
          </span>
        </div>
      )}
      {chyba && <span className="text-[11px] font-body text-danger">{chyba}</span>}
    </div>
  );
}
