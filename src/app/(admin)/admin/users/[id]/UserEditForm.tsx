'use client';

import { useState } from 'react';
import { Volba } from '@/components/Volba';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SmazatSPrekazkami } from '@/components/SmazatSPrekazkami';
import type { Role } from '@prisma/client';
import { jeEmail } from '@/lib/prihlasovaciJmeno';
import { AdminField } from '../../NewCompanyForm';
import { CountrySelect } from '../../CountrySelect';
import { kodZeme } from '@/lib/countries';
import { SEKCE, celaSekce, sekcePrava } from '@/lib/pristupy';
import { IkonaTypu } from '@/lib/ikonyTypu';
import { PhotoDropzone } from '../PhotoDropzone';
import { ROLE_GROUPS, USER_TABS, roleRequiresCompany } from '@/lib/roles';
import { LOKACE_S_BARVOU, nazevMesta } from '@/lib/lokaceHercu';
import { VyberPole } from '@/components/VyberPole';
import { DatumPole } from '@/components/DatumPole';
import { useJazyk, usePreklad } from '@/app/(portal)/components/JazykProvider';
import { prelozitKolem, textPristupu } from '@/lib/jazyk';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';

const INTERNAL_ROLES: Role[] = ['ADMIN', 'ZVUKAR', 'PRODUKCE'];

/**
 * Nazev skupiny v nabidce rolí. Klic se bere podle PRVNI ROLE ve skupine, ne
 * podle ceskeho popisku z lib/roles.ts - popisek tam zustava cesky pro zbytek
 * aplikace a porovnavat text by se rozbilo pri prvni jeho zmene.
 */
const SKUPINY_KLICE: Record<string, string> = {
  CLIENT: 'uzivatel.skupinaKlientske',
  HEREC: 'uzivatel.skupinaHerec',
  ADMIN: 'uzivatel.skupinaInterni',
  ROBOT: 'uzivatel.skupinaRobot',
  TABULE: 'uzivatel.skupinaTabule',
  BOOKING: 'uzivatel.skupinaStudio',
};

type EditableUser = {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: Role;
  companyId: string | null;
  active: boolean;
  birthDate: string | null;
  photoUrl: string | null;
  hourlyRate: number | null;
  mzdyEmail: string | null;
  /** Je na dohodu (true), nebo nám fakturuje (false) - zadání 17. 11. 2026. */
  naDohodu: boolean;
  /** Které naše firmy vidí v Dokladech (12. 10. 2026); prázdné = všechny. */
  viditelneFirmy: string[];
  /** Firmy navíc, za které klient smí vystupovat (15. 10. 2026). */
  dalsiFirmy: string[];
  podilNaObratu: number | null;
  /** Smí být manažerem projektu (zadání 10. 9. 2026). */
  manazerProjektu: boolean;
  /** Podepisuje za Mediaspace smlouvy (zadání 15. 9. 2026). */
  smlouvyPodepisuje: boolean;
  prijimaDotazyKlientu: boolean;
  /** Chodí mu v kopii nabídky termínů hercům (12. 10. 2026). */
  kopieNabidekTerminu: boolean;
  /** Dostává zprávu, když je projekt schválený k fakturaci (12. 10. 2026). */
  fakturaceProjektu: boolean;
  /** Zvoneček, když klient vyplní tracklist (19. 11. 2026). */
  tracklistKlienta: boolean;
  /** Spravuje firemní akce a pozvánky (27. 11. 2026). */
  spravujeAkce: boolean;
  uciBruna: boolean;
  /** Vidí sekci Banka (zadání 17. 9. 2026). */
  vidiBanku: boolean;
  vidiPokladnu: boolean;
  /** Spravuje technické parametry výroby (zadání 27. 9. 2026). */
  spravujeTechParametry: boolean;
  meniStavProjektu: boolean;
  /** Do kterých sekcí smí - klíče ze SEKCE v lib/pristupy.ts (28. 9. 2026). */
  pristupy: string[];
  /** Superadmin vidí všechno a zaškrtávátka se u něj neřeší. */
  superadmin: boolean;
  /** Chce vědět o změně stavu a termínů u projektů (zadání 18. 9. 2026). */
  sledujeZmenyProjektu: boolean;
  /** Účet jen na prohlížení portálu z různých rolí (zadání 18. 9. 2026). */
  jenNahled: boolean;
  dostavaDotoceno: boolean;
  dostavaVyberTerminu: boolean;
  dostavaPotvrzeniTerminu: boolean;
  vidiPozadavkyStudii: boolean;
  /** Zvonek, kdyz klient schvali reklamu (23. 9. 2026). */
  schvaleniReklam: boolean;
  planovaniTerminu: boolean;
  /** Striha externe - v kalendari letadlo, do obsazenosti studia se nepocita. */
  strihaExterne: boolean;
  /** Status v chatu se sklada z kalendare (25. 9. 2026). */
  statusZKalendare: boolean;
  /** Vidi znacku stavu nabidky u reklam (23. 9. 2026). */
  nabidkyReklam: boolean;
  /** Klient chce vědět o dotočeném herci na svém projektu (zadání 16. 9. 2026). */
  dostavaDotocenoKlient: boolean;
  /** Klient chce vědět o změně natáčecího termínu (zadání 1. 10. 2026). */
  dostavaZmenuTerminuKlient: boolean;
  dostavaObjednavky: boolean;
  takyZvukar: boolean;
  vykazyJenAudioknihy: boolean;
  dostavaVyplneneUdaje: boolean;
  vychoziManazerAudioknih: boolean;
  studioLocations: string[];
  /** Studia, ve kterých zvukař točí (zadání 20. 9. 2026). */
  zvukarStudia: string[];
  /** Vedoucí pobočky - smí upravovat kalendář těchto studií (22. 9. 2026). */
  vedeStudia: string[];
  tabulePristup: string[];
  /** Složky na Disku, které ten člověk vidí (zadání 30. 9. 2026). */
  slozkyDisku: string[];
  birthNumber: string | null;
  ic: string | null;
  dic: string | null;
  vatPayer: boolean;
  bankAccount: string | null;
  addressStreet: string | null;
  addressCity: string | null;
  addressZip: string | null;
  addressCountry: string | null;
  /** Firma-dodavatel založená z tohohle herce (zadání 16. 9. 2026). */
  dodavatel: { id: string; name: string; code: string | null } | null;
};

// Editace VSECH udaju existujiciho uzivatele (email, jmeno, telefon, role,
// firma, aktivni stav, heslo, stitek v Caflou + pole specificka pro danou
// kategorii - viz zadani 5. 9. 2026). multipart/form-data kvuli volitelne
// fotce u Mediaspace uctu.
export function UserEditForm({
  user,
  companies,
  studia,
  slozkyDisku,
  naseFirmy,
  jsemSuperadmin,
  historieSazby,
}: {
  user: EditableUser;
  companies: { id: string; name: string }[];
  /** Studia z administrace - z nich jsou zaškrtávátka u zvukaře. */
  studia: { id: string; shortName: string; name: string; color: string }[];
  /**
   * Zapnuté složky na Disku (zadání 30. 9. 2026). Zakládají se
   * v Administraci ▸ Složky na Disku; tady se jen rozdávají.
   */
  slozkyDisku: { id: string; nazev: string; popis: string | null }[];
  /** Naše firmy (12. 10. 2026) - z nich se zaškrtává, které tenhle účet vidí. */
  naseFirmy: { id: string; name: string }[];
  /** Přístupy do sekcí rozdává jen superadmin (28. 9. 2026). */
  jsemSuperadmin: boolean;
  /**
   * HISTORIE SAZBY (17. 12. 2026). Datumy chodí už naformátované ze serveru -
   * formulář je jen vypíše.
   */
  historieSazby: {
    id: string;
    sazba: number;
    platiOd: string;
    zapsalJmeno: string | null;
    zapsanoAt: string;
    prepsanoVykazu: number;
  }[];
}) {
  const t = usePreklad();
  const jazyk = useJazyk();
  // Věta „zakládají se ve Složkách na Disku" s odkazem uprostřed (dávka 7j).
  const [prazdnoPred, prazdnoPo] = prelozitKolem(jazyk, 'uzivatel.zadnaSlozkaDisku', 'odkaz');
  const router = useRouter();
  const [email, setEmail] = useState(user.email);
  const [name, setName] = useState(user.name ?? '');
  const [phone, setPhone] = useState(user.phone ?? '');
  const [role, setRole] = useState<Role>(user.role);
  const [hourlyRate, setHourlyRate] = useState(String(user.hourlyRate ?? ''));
  /**
   * OD KDY NOVÁ SAZBA PLATÍ (zadání 17. 12. 2026). Prázdné = ode dneška;
   * datum v minulosti přepíše otisky sazby u výkazů od toho dne.
   */
  const [sazbaPlatiOd, setSazbaPlatiOd] = useState('');
  const [mzdyEmail, setMzdyEmail] = useState(user.mzdyEmail ?? '');
  /**
   * FAKTURUJE / NA DOHODU (zadání 17. 11. 2026: „tady bych dal rozlišení
   * lidí v týmu, kteří fakturují a kteří jsou na dohodu"). Pole pro mzdovou
   * účetní se ukazuje jen u dohody.
   */
  const [naDohodu, setNaDohodu] = useState(user.naDohodu ?? false);
  const [podilNaObratu, setPodilNaObratu] = useState(String(user.podilNaObratu ?? ''));
  const [manazerProjektu, setManazerProjektu] = useState(user.manazerProjektu);
  /** Do kterých sekcí ten člověk smí (28. 9. 2026). */
  const [pristupy, setPristupy] = useState<string[]>(user.pristupy);
  const [smlouvyPodepisuje, setSmlouvyPodepisuje] = useState(user.smlouvyPodepisuje);
  const [prijimaDotazy, setPrijimaDotazy] = useState(user.prijimaDotazyKlientu);
  /**
   * KOPIE NABÍDEK TERMÍNŮ HERCŮM (zadání 12. 10. 2026: „potřebuji, aby chodily
   * Helči v kopii emaily s nabídkou termínů, které chodí na herce").
   */
  const [kopieNabidek, setKopieNabidek] = useState(user.kopieNabidekTerminu);
  /**
   * SCHVÁLENO K FAKTURACI (zadání Barbory Šíblové 12. 10. 2026) - mail
   * s proklikem na projekt a zvonek. Viz lib/fakturaceZpravaServer.ts.
   */
  const [fakturaceProjektu, setFakturaceProjektu] = useState(user.fakturaceProjektu);
  /**
   * KLIENT VYPLNIL TRACKLIST (zadání 19. 11. 2026: „a když přibude tracklist,
   * tak by to mělo jít do zvonečku mi, Peterovi a Helči"). Příznak na kartě,
   * ne jména v kódu - seed ho jednou zapne těm třem.
   */
  const [tracklistKlienta, setTracklistKlienta] = useState(user.tracklistKlienta ?? false);
  /**
   * SPRAVUJE FIREMNÍ AKCE (zadání 27. 11. 2026: „zpřístupni teď vánoční
   * večírek Peterovi, Karolíně a Helči"). Příznak na kartě, ne jména v kódu -
   * seed ho jednou zapne těm třem a dál se to dává a bere tady.
   */
  const [spravujeAkce, setSpravujeAkce] = useState(user.spravujeAkce ?? false);
  const [uciBruna, setUciBruna] = useState(user.uciBruna ?? false);
  const [vidiBanku, setVidiBanku] = useState(user.vidiBanku);
  const [vidiPokladnu, setVidiPokladnu] = useState(user.vidiPokladnu);
  const [spravujeTechParametry, setSpravujeTechParametry] = useState(user.spravujeTechParametry);
  const [meniStavProjektu, setMeniStavProjektu] = useState(user.meniStavProjektu);
  const [sledujeZmeny, setSledujeZmeny] = useState(user.sledujeZmenyProjektu);
  const [jenNahled, setJenNahled] = useState(user.jenNahled);
  const [dostavaDotoceno, setDostavaDotoceno] = useState(user.dostavaDotoceno);
  const [dostavaVyberTerminu, setDostavaVyberTerminu] = useState(user.dostavaVyberTerminu);
  const [dostavaPotvrzeniTerminu, setDostavaPotvrzeniTerminu] = useState(
    user.dostavaPotvrzeniTerminu,
  );
  const [vidiPozadavkyStudii, setVidiPozadavkyStudii] = useState(user.vidiPozadavkyStudii);
  /** Která záložka formuláře je vidět - viz lišta níž. */
  const [zalozka, setZalozka] = useState<'UDAJE' | 'PRISTUPY' | 'UPOZORNENI' | 'SPRAVA'>('UDAJE');
  const [schvaleniReklam, setSchvaleniReklam] = useState(user.schvaleniReklam);
  const [planovaniTerminu, setPlanovaniTerminu] = useState(user.planovaniTerminu);
  const [strihaExterne, setStrihaExterne] = useState(user.strihaExterne);
  const [statusZKalendare, setStatusZKalendare] = useState(user.statusZKalendare);
  const [nabidkyReklam, setNabidkyReklam] = useState(user.nabidkyReklam);
  const [dostavaDotocenoKlient, setDostavaDotocenoKlient] = useState(user.dostavaDotocenoKlient);
  const [dostavaZmenuTerminuKlient, setDostavaZmenuTerminuKlient] = useState(
    user.dostavaZmenuTerminuKlient,
  );
  const [dostavaObjednavky, setDostavaObjednavky] = useState(user.dostavaObjednavky);
  const [takyZvukar, setTakyZvukar] = useState(user.takyZvukar);
  const [vykazyJenKnihy, setVykazyJenKnihy] = useState(user.vykazyJenAudioknihy ?? false);
  const [dostavaVyplneneUdaje, setDostavaVyplneneUdaje] = useState(user.dostavaVyplneneUdaje);
  const [vychoziManazerAudioknih, setVychoziManazerAudioknih] = useState(user.vychoziManazerAudioknih);
  const [companyId, setCompanyId] = useState(user.companyId ?? '');
  const [active, setActive] = useState(user.active);
  // Tvrde smazani (zadani 10. 9. 2026) - jen kdyz na uctu nic nevisi.
  const [newPassword, setNewPassword] = useState('');

  // Mediaspace
  const [birthDate, setBirthDate] = useState(user.birthDate ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);

  // Zvukař - ve kterých studiích točí (zadání 20. 9. 2026)
  const [zvukarStudia, setZvukarStudia] = useState<string[]>(user.zvukarStudia);
  const [vedeStudia, setVedeStudia] = useState<string[]>(user.vedeStudia);
  const [tabulePristup, setTabulePristup] = useState<string[]>(user.tabulePristup);
  /** Složky na Disku - u každé role, klienty nevyjímaje (30. 9. 2026). */
  const [slozky, setSlozky] = useState<string[]>(user.slozkyDisku);
  /**
   * KTERÉ NAŠE FIRMY TENHLE ÚČET VIDÍ V DOKLADECH (zadání 12. 10. 2026).
   * PRÁZDNÉ ZNAMENÁ VŠECHNY - omezení se zaškrtává jen tam, kde má být,
   * a účty založené dřív o nic nepřijdou. Viz lib/naseFirmy.ts.
   */
  const [viditelneFirmy, setViditelneFirmy] = useState<string[]>(user.viditelneFirmy ?? []);

  /**
   * FIRMY NAVÍC (zadání 15. 10. 2026: „máme jednoho klienta, který by
   * potřeboval přepínat mezi firmami Audiolibrix a Čti mi!"). Prázdné =
   * účet žádný přepínač nemá a chová se jako dosud.
   */
  const [dalsiFirmy, setDalsiFirmy] = useState<string[]>(user.dalsiFirmy ?? []);

  // Herec
  const [studioLocations, setStudioLocations] = useState<string[]>(user.studioLocations);
  const [birthNumber, setBirthNumber] = useState(user.birthNumber ?? '');
  const [ic, setIc] = useState(user.ic ?? '');
  const [dic, setDic] = useState(user.dic ?? '');
  const [vatPayer, setVatPayer] = useState(user.vatPayer);
  const [bankAccount, setBankAccount] = useState(user.bankAccount ?? '');
  const [addressStreet, setAddressStreet] = useState(user.addressStreet ?? '');
  const [addressCity, setAddressCity] = useState(user.addressCity ?? '');
  const [addressZip, setAddressZip] = useState(user.addressZip ?? '');
  // Ve starých záznamech je země napsaná slovem; nabídka chce kód.
  const [addressCountry, setAddressCountry] = useState(kodZeme(user.addressCountry));

  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  /**
   * HEREC, KTERÝ JE ZÁROVEŇ DODAVATEL (zadání 16. 9. 2026). Založí z jeho
   * karty firmu typu Dodavatel; hercem zůstává. Viz
   * /api/admin/users/[id]/dodavatel.
   */
  const [dodavatel, setDodavatel] = useState(user.dodavatel);
  const [prenaseni, setPrenaseni] = useState(false);

  async function prenesDoDodavatelu() {
    setPrenaseni(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/dodavatel`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('uzivatel.prenosNezdaril')));
        return;
      }
      setDodavatel((data as { firma?: typeof dodavatel })?.firma ?? null);
      router.refresh();
    } catch {
      setError(t('uzivatel.prenosNezdaril'));
    } finally {
      setPrenaseni(false);
    }
  }

  const needsCompany = roleRequiresCompany(role);
  const isMediaspace = INTERNAL_ROLES.includes(role);
  const isHerec = role === 'HEREC';
  const isZvukar = role === 'ZVUKAR';
  const isKlient = role === 'CLIENT';

  /** Zaškrtnutí studia u zvukaře. */
  function prepniStudioZvukare(id: string) {
    setZvukarStudia((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleStudio(studio: string) {
    setStudioLocations((prev) => (prev.includes(studio) ? prev.filter((s) => s !== studio) : [...prev, studio]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const fd = new FormData();
      fd.set('email', email);
      fd.set('name', name);
      fd.set('phone', phone);
      fd.set('role', role);
      fd.set('companyId', needsCompany ? companyId || '' : '');
      fd.set('active', String(active));
      // Nahledovy ucet (zadani 18. 9. 2026) - jde nastavit u kazde role, proto
      // mimo vetve podle role nize.
      fd.set('jenNahled', jenNahled ? '1' : '0');
      if (newPassword) fd.set('password', newPassword);
      if (isMediaspace) {
        fd.set('birthDate', birthDate);
        // Sazba se uklada i tomu, kdo jen obcas toci - pole se mu od
        // 17. 11. 2026 nabizi, takze by jinak odeslani zahodilo, co vyplnil.
        if (role === 'ZVUKAR' || takyZvukar) {
          fd.set('hourlyRate', hourlyRate);
          fd.set('sazbaPlatiOd', sazbaPlatiOd);
        }
        if (isMediaspace) fd.set('naDohodu', naDohodu ? '1' : '0');
        // Kdo fakturuje, nemá kam posílat podklady pro mzdy - pole se mu
        // neukazuje, takže se při přepnutí na „Fakturuje" vyprázdní.
        if (isMediaspace) fd.set('mzdyEmail', naDohodu ? mzdyEmail : '');
        if (isMediaspace) fd.set('podilNaObratu', podilNaObratu);
        if (isMediaspace) fd.set('manazerProjektu', manazerProjektu ? '1' : '0');
        if (isMediaspace) fd.set('smlouvyPodepisuje', smlouvyPodepisuje ? '1' : '0');
        if (isMediaspace) fd.set('prijimaDotazyKlientu', prijimaDotazy ? '1' : '0');
        if (isMediaspace) fd.set('kopieNabidekTerminu', kopieNabidek ? '1' : '0');
        if (isMediaspace) fd.set('fakturaceProjektu', fakturaceProjektu ? '1' : '0');
        if (isMediaspace) fd.set('tracklistKlienta', tracklistKlienta ? '1' : '0');
        if (isMediaspace) fd.set('spravujeAkce', spravujeAkce ? '1' : '0');
        if (isMediaspace) fd.set('uciBruna', uciBruna ? '1' : '0');
        if (isMediaspace) fd.set('vidiBanku', vidiBanku ? '1' : '0');
        if (isMediaspace) fd.set('vidiPokladnu', vidiPokladnu ? '1' : '0');
        if (isMediaspace) fd.set('spravujeTechParametry', spravujeTechParametry ? '1' : '0');
        if (isMediaspace) fd.set('meniStavProjektu', meniStavProjektu ? '1' : '0');
        /**
         * Přístupy posílá jen superadmin - ostatním se zaškrtávátka
         * nevykreslí a formulář je nemá odkud vzít. `pristupyPrazdne` je
         * průvodce: podle něj server pozná odškrtnutí VŠECH sekcí od toho,
         * že pole vůbec nepřišlo (stejný trik jako u studií).
         */
        if (isMediaspace && jsemSuperadmin) {
          fd.set('pristupyPrazdne', '1');
          for (const klic of pristupy) fd.append('pristupy', klic);
        }
        if (isMediaspace) fd.set('sledujeZmenyProjektu', sledujeZmeny ? '1' : '0');
        if (isMediaspace) fd.set('dostavaDotoceno', dostavaDotoceno ? '1' : '0');
        if (isMediaspace) fd.set('dostavaVyberTerminu', dostavaVyberTerminu ? '1' : '0');
        if (isMediaspace) {
          fd.set('dostavaPotvrzeniTerminu', dostavaPotvrzeniTerminu ? '1' : '0');
          fd.set('vidiPozadavkyStudii', vidiPozadavkyStudii ? '1' : '0');
        }
        if (isMediaspace) fd.set('schvaleniReklam', schvaleniReklam ? '1' : '0');
        if (isMediaspace) fd.set('planovaniTerminu', planovaniTerminu ? '1' : '0');
        if (isMediaspace) fd.set('strihaExterne', strihaExterne ? '1' : '0');
        if (isMediaspace) fd.set('statusZKalendare', statusZKalendare ? '1' : '0');
        if (isMediaspace) fd.set('nabidkyReklam', nabidkyReklam ? '1' : '0');
        if (isMediaspace) fd.set('dostavaObjednavky', dostavaObjednavky ? '1' : '0');
        if (isMediaspace && role !== 'ZVUKAR') fd.set('takyZvukar', takyZvukar ? '1' : '0');
        if (role === 'ZVUKAR' || takyZvukar) fd.set('vykazyJenAudioknihy', vykazyJenKnihy ? '1' : '0');
        // Přístup na tabule (23. 9. 2026) - prázdný seznam se musí poslat taky.
        fd.set('tabulePristupPrazdne', '1');
        tabulePristup.forEach((id) => fd.append('tabulePristup', id));
        if (isMediaspace) fd.set('dostavaVyplneneUdaje', dostavaVyplneneUdaje ? '1' : '0');
        if (isMediaspace) {
          fd.set('vychoziManazerAudioknih', vychoziManazerAudioknih ? '1' : '0');
        }
        if (photo) fd.set('photo', photo);
        else if (removePhoto) fd.set('removePhoto', 'true');
      }
      if (isKlient) fd.set('dostavaDotocenoKlient', dostavaDotocenoKlient ? '1' : '0');
      if (isKlient) fd.set('dostavaZmenuTerminuKlient', dostavaZmenuTerminuKlient ? '1' : '0');
      /**
       * Složky na Disku (30. 9. 2026) - schválně MIMO větve podle role: do
       * Klientské zóny chodí klienti i tým. Průvodce `slozkyDiskuPrazdne` je
       * tu ze stejného důvodu jako u studií - bez něj by odškrtnutí poslední
       * složky server nepoznal od „tohle pole neposílám" a složka by člověku
       * zůstala.
       */
      fd.set('slozkyDiskuPrazdne', '1');
      slozky.forEach((id) => fd.append('slozkyDisku', id));
      // Naše firmy v Dokladech (12. 10. 2026) - průvodce ze stejného důvodu
      // jako u složek: bez něj by odškrtnutí poslední firmy server nepoznal.
      fd.set('viditelneFirmyPrazdne', '1');
      viditelneFirmy.forEach((id) => fd.append('viditelneFirmy', id));
      // Firmy navíc (15. 10. 2026) - stejný průvodce jako výš.
      fd.set('dalsiFirmyPrazdne', '1');
      dalsiFirmy.forEach((id) => fd.append('dalsiFirmy', id));
      if (isZvukar) {
        fd.set('vedeStudiaPrazdne', '1');
        vedeStudia.forEach((id) => fd.append('vedeStudia', id));
        // Prázdný seznam se musí poslat taky - jinak by odškrtnutí posledního
        // studia server nepoznal od „tohle pole neposílám".
        fd.set('zvukarStudiaPrazdne', '1');
        zvukarStudia.forEach((id) => fd.append('zvukarStudia', id));
      }
      if (isHerec) {
        studioLocations.forEach((s) => fd.append('studioLocations', s));
        fd.set('birthNumber', birthNumber);
        fd.set('ic', ic);
        fd.set('dic', dic);
        fd.set('vatPayer', String(vatPayer));
        fd.set('bankAccount', bankAccount);
        fd.set('addressStreet', addressStreet);
        fd.set('addressCity', addressCity);
        fd.set('addressZip', addressZip);
        fd.set('addressCountry', addressCountry);
      }

      const res = await fetch(`/api/admin/users/${user.id}`, { method: 'PATCH', body: fd });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(hlaskaChyby(body, t, t('uzivatel.ulozeniNezdarilo')));
      }
      setSaved(true);
      setNewPassword('');
      setPhoto(null);
      setRemovePhoto(false);
      // Po ulozeni zpatky do seznamu, na zalozku podle role uctu (zadani
      // 10. 9. 2026: "kdyz zedituju herce a dam ulozit, at se vratim na kartu
      // Herci"). Bere se role PO uprave - kdyz se prave zmenila, patri ucet
      // uz jinam a vracet se na puvodni zalozku by matlo.
      router.refresh();
      router.push(`/admin/users?tab=${zalozkaProRoli(role)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('uzivatel.ulozeniNezdarilo'));
    } finally {
      setSaving(false);
    }
  }

  /**
   * ZÁLOŽKY VE FORMULÁŘI (zadání 17. 11. 2026: „a tady se to může rozdělit
   * klidně do více karet").
   *
   * Karta uživatele má přes třicet zaškrtávátek a sedm skupin polí pod sebou.
   * Kdo přišel přepnout jedno jediné, hledal ho očima v celé té ploše.
   *
   * ČTYŘI ZÁLOŽKY, JEDEN FORMULÁŘ. Ukládá se pořád najednou tlačítkem dole -
   * přepnutí záložky nic neodesílá a nic neztrácí, protože všechna pole žijí
   * ve stejném stavu. Co není vidět, se taky uloží.
   *
   *   Údaje      - jméno, role, kontakt, sazby, fakturační údaje herce
   *   Přístupy   - co ten člověk smí vidět a dělat
   *   Upozornění - co mu z portálu chodí mailem a zvonkem
   *   Správa     - heslo, vyřazení, smazání účtu
   */
  const ZALOZKY = [
    { klic: 'UDAJE' as const, nazev: t('uzivatel.zalozkaUdaje') },
    { klic: 'PRISTUPY' as const, nazev: t('uzivatel.zalozkaPristupy') },
    { klic: 'UPOZORNENI' as const, nazev: t('uzivatel.zalozkaUpozorneniKarta') },
    { klic: 'SPRAVA' as const, nazev: t('uzivatel.zalozkaSprava') },
  ];

  return (
    <form onSubmit={handleSubmit} className="bg-surface border border-line rounded-card p-6 flex flex-col gap-4">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line -mt-2 mb-1">
        {ZALOZKY.map((z) => {
          const jeTu = z.klic === zalozka;
          return (
            <button
              key={z.klic}
              type="button"
              role="tab"
              aria-selected={jeTu}
              onClick={() => setZalozka(z.klic)}
              className={`shrink-0 whitespace-nowrap px-3 sm:px-4 py-2 text-sm font-heading font-semibold rounded-t-lg -mb-px border border-b-0 transition-colors ${
                jeTu
                  ? 'bg-surface border-line text-brand-purple'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {z.nazev}
            </button>
          );
        })}
      </div>

      {/* Poradi poli (zadani 12. 9. 2026): Jmeno + Fotka (drag & drop) prvni,
          pak Role (+ Firma), az pak E-mail + Telefon. */}
      {zalozka === 'UDAJE' && (
      <div className="flex gap-4 flex-wrap">
        <div className="flex-1 min-w-[160px]">
          <AdminField label={t('uzivatel.poleJmeno')}>
            <input value={name} onChange={(e) => setName(e.target.value)} className="admin-input" />
          </AdminField>
        </div>
        {isMediaspace && (
          <div className="flex-[2] min-w-[240px]">
            <AdminField label={t('uzivatel.poleFotka')}>
              <PhotoDropzone
                file={photo}
                onChange={(f) => {
                  setPhoto(f);
                  if (f) setRemovePhoto(false);
                }}
                existingUrl={!removePhoto ? user.photoUrl : null}
                onRemoveExisting={() => setRemovePhoto(true)}
              />
            </AdminField>
          </div>
        )}
      </div>
      )}

      {/* SPOLEČNÝ OBAL VŠECH ZAŠKRTÁVÁTEK. Schovaný není nikdy - hlídá se
          každá položka v něm zvlášť podle záložky (17. 11. 2026), takže se
          z něj v jiné záložce prostě nic nevykreslí a sám se složí. */}
      <div className="flex gap-4 flex-wrap">
        {zalozka === 'UDAJE' && (
        <div className="flex-1 min-w-[200px]">
          <AdminField label={t('uzivatel.poleTypPristupu')} required>
            <VyberPole required value={role} onChange={(e) => setRole(e.target.value as Role)} className="admin-input">
              {ROLE_GROUPS.map((group) => (
                <optgroup
                  key={group.label}
                  label={SKUPINY_KLICE[group.roles[0]] ? t(SKUPINY_KLICE[group.roles[0]]) : group.label}
                >
                  {group.roles.map((r) => (
                    <option key={r} value={r}>
                      {t(`role.${r}`)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </VyberPole>
          </AdminField>
        </div>
        )}
        {/* Hodinova sazba - pocitaji se z ni vykazy prace (zadani 6. 9. 2026).
            Vsichni zvukari maji 250 Kc/h; kdo ma mit jinou, prepise se mu tady
            rucne (zadani 17. 11. 2026: „my si to pak navysime 1. prosince
            rucne"). Vykaz si sazbu ulozi v okamziku zapisu, takze zmena
            nikdy neprepise uz vykazane dny.

            UKAZUJE SE I TOMU, KDO JEN OBCAS TOCI (`takyZvukar`) - Peter Dratva
            vykazy pise, ale roli ZVUKAR nema, takze se mu pole nenabizelo
            a sazba zustavala prazdna. */}
        {zalozka === 'UDAJE' && (role === 'ZVUKAR' || takyZvukar) && (
          <div className="flex-1 min-w-[180px]">
            <AdminField label={t('uzivatel.poleHodinovaSazba')} hint={t('uzivatel.hodinovaSazbaHint')}>
              <input
                type="number"
                min={0}
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                placeholder="250"
                className="admin-input"
              />
            </AdminField>
            {/* OD KDY SAZBA PLATÍ (17. 12. 2026). Prázdné znamená ode dneška
                a starších výkazů se to nedotkne; datum zpětně přepíše otisk
                sazby u všech jeho výkazů od toho dne. Pole se nabízí, jen
                když se sazba opravdu mění - jinak by jen mátlo. */}
            {String(user.hourlyRate ?? '') !== hourlyRate && hourlyRate.trim() !== '' && (
              <AdminField
                label={t('uzivatel.sazbaPlatiOd')}
                hint={t('uzivatel.sazbaPlatiOdHint')}
              >
                <input
                  type="date"
                  value={sazbaPlatiOd}
                  onChange={(e) => setSazbaPlatiOd(e.target.value)}
                  className="admin-input"
                />
              </AdminField>
            )}

            {/* HISTORIE SAZBY (17. 12. 2026: „chci vidět nějakou historii
                u toho uživatele, od kdy jsme to změnili"). */}
            {historieSazby.length > 0 && (
              <div className="sm:col-span-2 flex flex-col gap-1">
                <span className="text-xs font-heading text-muted uppercase tracking-wide">
                  {t('uzivatel.historieSazby')}
                </span>
                <ul className="list-none p-0 m-0 flex flex-col gap-1">
                  {historieSazby.map((h) => (
                    <li key={h.id} className="text-xs font-body text-muted tabular-nums">
                      {t('uzivatel.historieSazbyRadek', {
                        sazba: h.sazba,
                        platiOd: h.platiOd,
                        kdo: h.zapsalJmeno ?? '—',
                        kdy: h.zapsanoAt,
                      })}
                      {h.prepsanoVykazu > 0
                        ? ` ${t('uzivatel.historieSazbyPrepsano', { pocet: h.prepsanoVykazu })}`
                        : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {/* FAKTURUJE / NA DOHODU (zadání 17. 11. 2026). Dvě tlačítka místo
            zaškrtávátka, ať je na kartě hned vidět, co platí. Jediný zvukař
            na dohodu je Daniel Vlček - v kódu ale žádná jména nejsou,
            drží se to na kartě člověka. */}
        {zalozka === 'UDAJE' && isMediaspace && (
          <div className="flex-1 min-w-[220px]">
            <AdminField label={t('uzivatel.poleOdmenovani')} hint={t('uzivatel.odmenovaniHint')}>
              <div role="radiogroup" className="flex gap-2">
                {[
                  { dohoda: false, nazev: t('uzivatel.odmenovaniFakturuje') },
                  { dohoda: true, nazev: t('uzivatel.odmenovaniDohoda') },
                ].map((moznost) => {
                  const jeTo = naDohodu === moznost.dohoda;
                  return (
                    <button
                      key={String(moznost.dohoda)}
                      type="button"
                      role="radio"
                      aria-checked={jeTo}
                      onClick={() => setNaDohodu(moznost.dohoda)}
                      className={`flex-1 rounded-lg border px-3 py-2 text-sm transition ${
                        jeTo
                          ? 'border-brand-green bg-brand-green text-onAccent'
                          : 'border-line bg-surface text-ink hover:border-brand-green'
                      }`}
                    >
                      {moznost.nazev}
                    </button>
                  );
                })}
              </div>
            </AdminField>
          </div>
        )}
        {/* PODKLAD PRO MZDOVOU ÚČETNÍ (zadání 12. 10. 2026: „Daniel Vlček je
            na dohodu, takže bych potřeboval, aby to šlo rovnou na mzdovou
            účetní"). Drží se u člověka, ne natvrdo v kódu - lidí na dohodu
            přibývá a účetní se mění. Kdo fakturuje, pole nemá (17. 11. 2026). */}
        {zalozka === 'UDAJE' && isMediaspace && naDohodu && (
          <div className="flex-1 min-w-[260px]">
            <AdminField label={t('uzivatel.poleMzdyEmail')} hint={t('uzivatel.mzdyEmailHint')}>
              <input
                type="email"
                value={mzdyEmail}
                onChange={(e) => setMzdyEmail(e.target.value)}
                placeholder="ucetni@firma.cz"
                className="admin-input"
              />
            </AdminField>
          </div>
        )}
        {/* PODÍL NA OBRATU (zadání 6. 10. 2026: „každý z nich má jiný podíl
            na obratu"). Procenta z obratu bez DPH; prázdno = žádný podíl
            a záložka Moje bonusy se tomu člověku vůbec neukáže. */}
        {zalozka === 'UDAJE' && isMediaspace && (
          <div className="flex-1 min-w-[180px]">
            <AdminField label={t('uzivatel.polePodilNaObratu')} hint={t('uzivatel.podilNaObratuHint')}>
              <input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={podilNaObratu}
                onChange={(e) => setPodilNaObratu(e.target.value)}
                placeholder="0"
                className="admin-input"
              />
            </AdminField>
          </div>
        )}
        {/* LOKALIZACE ZVUKAŘŮ (zadání 20. 9. 2026: „ještě pojďme udělat
            lokalizace zvukařů ... uděl[ej] asi ze zvukařů v uživatelích
            zaškrtávátka"). Zaškrtávátka jsou ze skutečných studií, takže se
            nově přidané studio objeví samo. Brno I a Brno II jsou dvě
            místnosti - kdo točí v obou, má zaškrtnuté obě. */}
        {zalozka === 'PRISTUPY' && isZvukar && (
          <div className="w-full">
            <AdminField label={t('uzivatel.poleStudia')} hint={t('uzivatel.studiaHint')}>
              <div className="flex flex-wrap gap-2">
                {studia.map((studio) => (
                  <Volba
                    key={studio.id}
                    vybrano={zvukarStudia.includes(studio.id)}
                    onZmena={() => prepniStudioZvukare(studio.id)}
                    title={studio.name}
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-body text-ink">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: studio.color }}
                        aria-hidden
                      />
                      {studio.shortName}
                    </span>
                  </Volba>
                ))}
                {studia.length === 0 && (
                  <span className="text-sm font-body text-muted">{t('uzivatel.zadneStudioZalozte')}</span>
                )}
              </div>
            </AdminField>
            {/* KTERÁ STUDIA SMÍ SPRAVOVAT (22. 9. 2026, přejmenováno
                2. 12. 2026: „ale on není vedoucí v Praze. Jen v Brně.
                Potřebuju jen, ať může zasahovat do kalendáře").
                
                Původně se tomu říkalo „Vedoucí pobočky", jenže to je titul -
                a kvůli němu se pole nezaškrtlo tam, kde někdo jen potřebuje
                sáhnout do kalendáře. Žádný titul to nikdy neuděloval: dává
                jen právo upravovat kalendář toho studia a psát pro něj
                požadavky. Texty jsou tady v komponentě, ne ve slovníku -
                ten drží překladová dávka a nové klíče by se jí pletly pod
                ruku. */}
            <div className="mt-3">
              <AdminField
                label="Smí spravovat studia"
                hint="V zaškrtnutých studiích upravuje kalendář jako produkce a může pro ně psát požadavky. Není to funkce ani titul — jen přístup."
              >
                <div className="flex flex-wrap gap-2">
                  {studia.map((studio) => (
                    <Volba
                      key={studio.id}
                      vybrano={vedeStudia.includes(studio.id)}
                      onZmena={() =>
                        setVedeStudia((p) => (p.includes(studio.id) ? p.filter((x) => x !== studio.id) : [...p, studio.id]))
                      }
                      title={studio.name}
                    >
                      <span className="inline-flex items-center gap-1.5 text-sm font-body text-ink">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: studio.color }} aria-hidden />
                        {studio.shortName}
                      </span>
                    </Volba>
                  ))}
                </div>
              </AdminField>
            </div>
          </div>
        )}
        {/* PŘÍSTUP NA TABULE (zadání 23. 9. 2026: „dej přístup na brněnské
            tabule Tomáši Ilavskému a celému Žůžo-labůžo. A pak v Praze Ondřej
            Černý ml."). Kdo má studio zaškrtnuté, otevře si jeho tabuli pod
            svým účtem - adresu ani účet tabule k tomu nepotřebuje. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="w-full">
            <AdminField label={t('uzivatel.polePristupTabule')} hint={t('uzivatel.pristupTabuleHint')}>
              <div className="flex flex-wrap gap-2">
                {studia.map((studio) => (
                  <Volba
                    key={studio.id}
                    vybrano={tabulePristup.includes(studio.id)}
                    onZmena={() =>
                      setTabulePristup((p) =>
                        p.includes(studio.id) ? p.filter((x) => x !== studio.id) : [...p, studio.id],
                      )
                    }
                    title={studio.name}
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-body text-ink">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: studio.color }} aria-hidden />
                      {studio.shortName}
                    </span>
                  </Volba>
                ))}
                {studia.length === 0 && (
                  <span className="text-sm font-body text-muted">{t('uzivatel.zadneStudio')}</span>
                )}
              </div>
            </AdminField>
          </div>
        )}

        {/* KTERÉ NAŠE FIRMY VIDÍ V DOKLADECH (zadání 12. 10. 2026: „určitě
            potřebuji oddělit účetnictví"). Nabízí se jen našim lidem a jen
            tehdy, když máme firem víc; nikdo jiný do Dokladů stejně nechodí.

            NIC ZAŠKRTNUTÉHO ZNAMENÁ VŠECHNY - ať se stávajícím účtům nic
            neuzavře. Viz lib/naseFirmy.ts. */}
        {zalozka === 'PRISTUPY' && isMediaspace && naseFirmy.length > 1 && (
          <div className="w-full">
            <AdminField label={t('uzivatel.poleViditelneFirmy')} hint={t('uzivatel.viditelneFirmyNapoveda')}>
              <div className="flex flex-wrap gap-2">
                {naseFirmy.map((f) => (
                  <Volba
                    key={f.id}
                    vybrano={viditelneFirmy.includes(f.id)}
                    onZmena={() =>
                      setViditelneFirmy((p) =>
                        p.includes(f.id) ? p.filter((x) => x !== f.id) : [...p, f.id],
                      )
                    }
                  >
                    <span className="text-sm font-body text-ink">{f.name}</span>
                  </Volba>
                ))}
              </div>
            </AdminField>
          </div>
        )}

        {/* SLOŽKY NA DISKU (zadání 30. 9. 2026: „máme na disku složky:
            Klientská zóna, Dokumenty, Marketing. Potřebuju, ať někteří
            uživatelé nevidí některé složky. Teď vidí všechno").

            Schválně u KAŽDÉ role, ne jen u našich lidí: do Klientské zóny
            chodí i klienti. Kdo složku nemá zaškrtnutou, tomu se v Nahrávkách
            ani nenabídne - o její existenci se z portálu nedozví.

            Přeloženo v dávce 7h (10. 10. 2026). */}
        {zalozka === 'PRISTUPY' && (
        <div className="w-full">
          <AdminField
            label={t('uzivatel.poleSlozkyDisku')}
            hint={t('uzivatel.slozkyDiskuNapoveda')}
          >
            <div className="flex flex-wrap gap-2">
              {slozkyDisku.map((slozka) => (
                <Volba
                  key={slozka.id}
                  vybrano={slozky.includes(slozka.id)}
                  onZmena={() =>
                    setSlozky((p) => (p.includes(slozka.id) ? p.filter((x) => x !== slozka.id) : [...p, slozka.id]))
                  }
                  title={slozka.popis ?? slozka.nazev}
                >
                  <span className="text-sm font-body text-ink">{slozka.nazev}</span>
                </Volba>
              ))}
              {slozkyDisku.length === 0 && (
                <span className="text-sm font-body text-muted">
                  {/* Celá věta je jeden klíč se značkou {odkaz} - v angličtině
                      stojí odkaz jinde (pravidlo 7, dávka 7j). */}
                  {prazdnoPred}
                  <Link href="/admin/slozky" className="text-brand-purple underline">
                    {t('uzivatel.zadnaSlozkaDiskuOdkaz')}
                  </Link>
                  {prazdnoPo}
                </span>
              )}
            </div>
          </AdminField>
        </div>
        )}

        {/* PŘÍSTUP DO SEKCÍ (zadání 28. 9. 2026: „tam mu pomocí zaškrtávacích
            polí dávám přístup jednotlivým sekcím").

            Vidí to jen superadmin a jen u našich lidí - klienti a herci mají
            vlastní úzký portál, který se tímhle neřídí. U superadmina se
            zaškrtávátka nenabízí vůbec: ten vidí všechno a je to pojistka
            proti tomu, aby se poslední správce zamknul ze správy uživatelů. */}
        {zalozka === 'PRISTUPY' && isMediaspace && jsemSuperadmin && (
          <div className="w-full">
            <AdminField label={t('uzivatel.pristupySekce')}>
              {user.superadmin ? (
                <p className="text-sm font-body text-muted m-0">
                  {t('uzivatel.pristupySuperadmin')}
                </p>
              ) : (
                <>
                  {/* DVĚ ÚROVNĚ (upřesnění 28. 9. 2026: „chci třeba u dokladů,
                      projektů a kalendáře více jednotlivých parametrů").
                      Nahoře sekce, pod ní odsazená jednotlivá práva. Sekce se
                      zaškrtne i sama, jakmile člověk klikne kterékoli právo -
                      jinak by šlo dát „vystavuje faktury" někomu, kdo se do
                      Dokladů vůbec nedostane. */}
                  <div className="flex flex-col gap-4">
                    {SEKCE.map((sekce) => {
                      const zapnuta = pristupy.includes(sekce.klic);
                      return (
                        <div
                          key={sekce.klic}
                          className="rounded-card border border-line bg-field/40 p-3.5"
                        >
                          <label className="flex items-center gap-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={zapnuta}
                              onChange={(e) =>
                                setPristupy((p) =>
                                  e.target.checked
                                    ? [...p, ...celaSekce(sekce.klic).filter((k) => !p.includes(k))]
                                    : p.filter(
                                        (k) => k !== sekce.klic && sekcePrava(k) !== sekce.klic,
                                      ),
                                )
                              }
                              className="w-4 h-4 accent-brand-purple mt-0.5"
                            />
                            {/* Ikona z naší rodiny (lib/ikonyTypu.tsx, zadání
                                28. 9. 2026: „dejme ty naše jednoduché ikony,
                                ať je to hezké") - devět zaškrtávátek pod sebou
                                se jinak čte jako seznam, ne jako sekce. */}
                            <IkonaTypu
                              klic={sekce.ikona}
                              typProjektu={textPristupu(jazyk, sekce.klic, 'nazev', sekce.nazev)}
                            />
                            <span className="text-sm font-body text-ink font-semibold">
                              {textPristupu(jazyk, sekce.klic, 'nazev', sekce.nazev)}
                              <span className="block text-xs text-muted font-normal">
                                {textPristupu(jazyk, sekce.klic, 'popis', sekce.popis)}
                              </span>
                            </span>
                          </label>

                          {zapnuta && sekce.prava.length > 0 && (
                            <div className="mt-2.5 ml-6 pl-3 border-l border-line flex flex-col gap-2">
                              {sekce.prava.map((pravo) => (
                                <label
                                  key={pravo.klic}
                                  className="flex items-start gap-2.5 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={pristupy.includes(pravo.klic)}
                                    onChange={(e) =>
                                      setPristupy((p) =>
                                        e.target.checked
                                          ? [
                                              ...p.filter((k) => k !== sekce.klic),
                                              sekce.klic,
                                              pravo.klic,
                                            ]
                                          : p.filter((k) => k !== pravo.klic),
                                      )
                                    }
                                    className="w-4 h-4 accent-brand-purple mt-0.5"
                                  />
                                  <span className="text-sm font-body text-ink">
                                    {textPristupu(jazyk, pravo.klic, 'nazev', pravo.nazev)}
                                    <span className="block text-xs text-muted">
                                      {textPristupu(jazyk, pravo.klic, 'popis', pravo.popis)}
                                    </span>
                                  </span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs font-body text-muted m-0 mt-2">
                    {t('uzivatel.pristupyPopis')}
                  </p>
                </>
              )}
            </AdminField>
          </div>
        )}

        {/* Kdo se nabizi jako manazer projektu (zadani 10. 9. 2026). */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={manazerProjektu}
                onChange={(e) => setManazerProjektu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoManazerProjektu')}
                <span className="block text-xs text-muted">{t('uzivatel.pravoManazerProjektuPopis')}</span>
              </span>
            </label>
          </div>
        )}
        {/* Kdo za Mediaspace podepisuje smlouvy (zadani 15. 9. 2026). Jeho
            podpis se ke smlouve pripoji sam pri odeslani k podpisu. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={smlouvyPodepisuje}
                onChange={(e) => setSmlouvyPodepisuje(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoSmlouvyPodepisuje')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoSmlouvyPodepisujePopis')}
                </span>
              </span>
            </label>
          </div>
        )}
        {/* Kdo sedi v kanalech, ktere klient otevre tlacitkem "Zeptat se"
            u sveho projektu (zadani 11. 9. 2026). */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={prijimaDotazy}
                onChange={(e) => setPrijimaDotazy(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoDotazyKlientu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoDotazyKlientuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* KOPIE NABÍDEK TERMÍNŮ HERCŮM (12. 10. 2026). Viditelná kopie,
            ne skrytá - herec má vidět, s kým termín řešit, a odpověď
            „žádný mi nesedí" má dorazit produkci. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={kopieNabidek}
                onChange={(e) => setKopieNabidek(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.kopieNabidekTerminu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.kopieNabidekTerminuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* SCHVÁLENO K FAKTURACI (zadání Barbory Šíblové 12. 10. 2026:
            „nastavit notifikaci při stavu projektu Schváleno - k fakturaci
            na mě. Nejlépe email… a proklik na projekt"). Mail i zvonek,
            obojí s odkazem rovnou na projekt. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={fakturaceProjektu}
                onChange={(e) => setFakturaceProjektu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.fakturaceProjektu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.fakturaceProjektuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* KLIENT VYPLNIL TRACKLIST (19. 11. 2026) - zvoneček s proklikem
            na záložku Tracklist toho projektu. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={tracklistKlienta}
                onChange={(e) => setTracklistKlienta(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.tracklistKlienta')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.tracklistKlientaPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* SPRAVUJE FIREMNÍ AKCE (27. 11. 2026) - pozvánky na večírek,
            seznam kdo dorazí a nákup. Zkratka na lištu se objeví sama. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={spravujeAkce}
                onChange={(e) => setSpravujeAkce(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                Spravuje akce
                <span className="block text-xs text-muted">
                  Firemní akce a pozvánky - rozesílání, kdo dorazí, co nakoupit.
                </span>
              </span>
            </label>
          </div>
        )}

        {/* SMÍ UČIT BRUNA (29. 11. 2026: „když mu třeba Peter něco napíše,
            ať si to zafixuje a dělá to tak"). Co takový člověk Brunovi
            napíše jako pravidlo, si Bruno zafixuje; ostatním řekne, ať to
            proberou s někým z nich. Taky jim chodí jeho nálezy z hlídek. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={uciBruna}
                onChange={(e) => setUciBruna(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                Smí učit Bruna
                <span className="block text-xs text-muted">
                  Co Brunovi napíše, si zafixuje jako pravidlo. Chodí mu i to, co Bruno uhlídá.
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Kdo vidi sekci Banka - napojeni uctu a parovani plateb
            (zadani 17. 9. 2026: „nastaveni a parovani banky bych mel videt
            jen ja a Bara Siblova"). */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={vidiBanku}
                onChange={(e) => setVidiBanku(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoVidiBanku')}
                <span className="block text-xs text-muted">{t('uzivatel.pravoVidiBankuPopis')}</span>
              </span>
            </label>
          </div>
        )}

        {/* Kdo vidi sekci Pokladna - hotovostni pokladni kniha
            (zadani 23. 10. 2026). Vlastni pravo vedle Banky: hotovost
            a bankovni ucet se muzou rozejit. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={vidiPokladnu}
                onChange={(e) => setVidiPokladnu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoVidiPokladnu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoVidiPokladnuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Kdo spravuje technicke parametry vyroby (zadani 27. 9. 2026:
            „menit to muzu hromadne ja nebo Peter. Ostatni zvukari by to
            nemeli mit moznost upravovat"). */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={spravujeTechParametry}
                onChange={(e) => setSpravujeTechParametry(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoTechParametry')}
                <span className="block text-xs text-muted">{t('uzivatel.pravoTechParametryPopis')}</span>
              </span>
            </label>
          </div>
        )}

        {/* Kdo smi prehazovat stavy projektu (zadani 17. 11. 2026: „Tomas
            Ilavsky by mel mit moznost prehazovat stavy projektu"). Pusti
            jen stav - zbytek karty projektu zustava jen ke cteni. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={meniStavProjektu}
                onChange={(e) => setMeniStavProjektu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoStavProjektu')}
                <span className="block text-xs text-muted">{t('uzivatel.pravoStavProjektuPopis')}</span>
              </span>
            </label>
          </div>
        )}

        {/* Zvonek pri zmene u projektu (zadani 18. 9. 2026: „potrebuju jeste
            at Peter vidi ve zvonecku notifikace o zmene datumu a zmene stavu
            projektu"). Vychozi je NE - jinak by zvonek zvonil vsem u kazde
            zmeny a prestal by se cist. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={sledujeZmeny}
                onChange={(e) => setSledujeZmeny(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoSledujeZmeny')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoSledujeZmenyPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* ÚČET JEN NA PROHLÍŽENÍ (zadání 18. 9. 2026: „profil pro uživatele,
            který nemůže nic měnit, jen si může vyzkoušet celý portál z různých
            rolí. Herec, Tým, Klient").

            Schválně u každé role, ne jen u Mediaspace: účet si roli stejně
            přepíná sám v liště. Role a firma na téhle kartě rozhodují jen
            o tom, ČÍ zakázky uvidí v pohledu Klient - proto se takový účet
            zakládá jako Klient nějaké firmy. */}
        {zalozka === 'PRISTUPY' && (
        <div className="flex-1 min-w-[240px] flex items-end">
          <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={jenNahled}
              onChange={(e) => setJenNahled(e.target.checked)}
              className="w-4 h-4 accent-brand-purple"
            />
            <span className="text-sm font-body text-ink">
              {t('uzivatel.pravoJenNahled')}
              <span className="block text-xs text-muted">
                {t('uzivatel.pravoJenNahledPopis')}
              </span>
            </span>
          </label>
        </div>
        )}

        {/* Zprava o dotocenem herci (zadani 11. 9. 2026: "info o dotoceno
            s hercem jde notifikaci mailem na Helenu Rychlik"). Priznak
            u uctu, ne adresa v kodu - az to bude hlidat nekdo jiny,
            preklikne se to tady. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaDotoceno}
                onChange={(e) => setDostavaDotoceno(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoDostavaDotoceno')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoDostavaDotocenoPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Mail, kdyz si herec naklika terminy (pripominka Heleny 5. 10. 2026:
            „potrebuju dostavat mailem notifikace o vyplneni terminu").
            Prepnout si to kazdy umi i sam v „Muj ucet". */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaVyberTerminu}
                onChange={(e) => setDostavaVyberTerminu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoDostavaVyberTerminu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoDostavaVyberTerminuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Kopie potvrzeni, ktere jde herci (pripominka Heleny 16. 11. 2026:
            „muze mi prosim chodit potvrzeni terminu, ktere chodi hercum, kdyz
            jim ty terminy schvali?"). Je to krok ZA zaskrtavatkem vyse - to
            hlasi, ze si herec terminy naklikal, tohle az jejich potvrzeni. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaPotvrzeniTerminu}
                onChange={(e) => setDostavaPotvrzeniTerminu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoDostavaPotvrzeniTerminu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoDostavaPotvrzeniTerminuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Cely seznam "Co je potreba" ve studiich (zadani 17. 11. 2026:
            „kompletni seznam bych mel videt jen ja a Peter"). Vedouci pobocky
            do svych studii zapisuje i bez tohohle - viz lib/pozadavkyStudii.ts. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={vidiPozadavkyStudii}
                onChange={(e) => setVidiPozadavkyStudii(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoPozadavkyStudii')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoPozadavkyStudiiPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Schvalovani reklam klientem (zadani 23. 9. 2026: „u reklam ma jit
            notifikace zvoneckem na me a Petera Dratvu"). Zvonek, ne mail. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={schvaleniReklam}
                onChange={(e) => setSchvaleniReklam(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoSchvaleniReklam')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoSchvaleniReklamPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Zvonek „muzeme planovat" (zadani 24. 9. 2026: „v tomto stavu pujde
            notifikace pres zvonecek jen Helci"). Zvonek, ne mail. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={planovaniTerminu}
                onChange={(e) => setPlanovaniTerminu(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoPlanovaniTerminu')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoPlanovaniTerminuPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Striha externe (zadani 23. 9. 2026: „vyjimka je Matej Suk, ktery
            striha externe"). V kalendari u jeho udalosti sviti letadlo
            a studio se u nich nepocita jako obsazene. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={strihaExterne}
                onChange={(e) => setStrihaExterne(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoStrihaExterne')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoStrihaExternePopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Status v chatu z kalendare (zadani 25. 9. 2026: „Tohle nastav jen
            mi"). Bez zaskrtnuti si clovek status pise jen sam; „Mimo studio"
            se ukazuje vsem tak jako tak. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={statusZKalendare}
                onChange={(e) => setStatusZKalendare(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoStatusZKalendare')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoStatusZKalendarePopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Znacka stavu nabidky u reklam (zadani 23. 9. 2026: „chtel bych
            nekde videt (jen ja) ... ze je nabidka schvalena"). */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={nabidkyReklam}
                onChange={(e) => setNabidkyReklam(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoNabidkyReklam')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoNabidkyReklamPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* NÁVRHY VÝKAZŮ JEN U AUDIOKNIH (19. 11. 2026: „u Petera nenabízej
            zapsat výkaz u reklam. Nech to jen u audioknih"). */}
        {zalozka === 'PRISTUPY' && (role === 'ZVUKAR' || takyZvukar) && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={vykazyJenKnihy}
                onChange={(e) => setVykazyJenKnihy(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoVykazyJenKnihy')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoVykazyJenKnihyPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* I ZVUKAŘ (zadání 22. 9. 2026: „aby se mohl občas i přidat jako
            zvukař k některým projektům"). Účet si nechá svou roli. */}
        {zalozka === 'PRISTUPY' && isMediaspace && role !== 'ZVUKAR' && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={takyZvukar}
                onChange={(e) => setTakyZvukar(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoTakyZvukar')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoTakyZvukarPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Nova objednavka od klienta (zadani 14. 9. 2026: "jednotlive adresy
            uzivatelu tymu, ktere si nastavim na webu v portalu"). Driv chodila
            objednavka na jednu spolecnou schranku z promenne prostredi, ktera
            se nedala z portalu ani precist, natoz zmenit. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaObjednavky}
                onChange={(e) => setDostavaObjednavky(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoDostavaObjednavky')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoDostavaObjednavkyPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Vyplnene udaje z odkazu (zadani 16. 9. 2026: „zahlasi Karoline -
            tohle bych chtel mit ale taky moznost menit do budoucna, komu to
            bude hlasit"). Proto prepinac u uctu, ne jmeno v kodu. */}
        {zalozka === 'UPOZORNENI' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaVyplneneUdaje}
                onChange={(e) => setDostavaVyplneneUdaje(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoVyplneneUdaje')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoVyplneneUdajePopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* Vychozi manazer audioknih (zadani 15. 9. 2026: „manazer projektu
            u audioknih je vzdy Karolina"). Projekt z objednavky audioknihy
            dostane rovnou jeho, at nezustava nicí. */}
        {zalozka === 'PRISTUPY' && isMediaspace && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={vychoziManazerAudioknih}
                onChange={(e) => setVychoziManazerAudioknih(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoManazerAudioknih')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoManazerAudioknihPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* UPOZORNENI KLIENTOVI NA DOTOCENEHO HERCE (zadani 16. 9. 2026:
            „potrebuji mit moznost nastavit u konkretnich klientu, aby jim
            chodily notifikace o tom, ze jsme dotocili s konkretnim hercem").
            Tyka se jen projektu, u kterych je tenhle clovek napsany jako
            klient - tedy tech, ktere v portalu vidi. Tyz prepinac ma
            i u sebe v „Muj ucet", at si to zapne a vypne sam. */}
        {zalozka === 'UPOZORNENI' && isKlient && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaDotocenoKlient}
                onChange={(e) => setDostavaDotocenoKlient(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoDotocenoKlient')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoDotocenoKlientPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {/* ZMENA NATACECIHO TERMINU (zadani 1. 10. 2026: „jeste dej klientovi
            moznost nastaveni notifikace pri zmene terminu nataceci
            frekvence"). Stejny princip jako prepinac vys - jen projekty, u
            kterych je tenhle clovek napsany jako klient, a tyz prepinac ma
            i u sebe v „Muj ucet". */}
        {zalozka === 'UPOZORNENI' && isKlient && (
          <div className="flex-1 min-w-[240px] flex items-end">
            <label className="flex items-center gap-2.5 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dostavaZmenuTerminuKlient}
                onChange={(e) => setDostavaZmenuTerminuKlient(e.target.checked)}
                className="w-4 h-4 accent-brand-purple"
              />
              <span className="text-sm font-body text-ink">
                {t('uzivatel.pravoZmenaTerminuKlient')}
                <span className="block text-xs text-muted">
                  {t('uzivatel.pravoZmenaTerminuKlientPopis')}
                </span>
              </span>
            </label>
          </div>
        )}

        {zalozka === 'UDAJE' && needsCompany && (
          <div className="flex-1 min-w-[200px]">
            <AdminField label={t('uzivatel.poleFirma')} required>
              <VyberPole required value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="admin-input">
                <option value="">{t('uzivatel.vyberteFirmu')}</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </VyberPole>
            </AdminField>

            {/* FIRMY NAVÍC (zadání 15. 10. 2026: „máme jednoho klienta, který
                by potřeboval přepínat mezi firmami Audiolibrix a Čti mi!.
                Přihlašoval by se jen tímto mailem").

                Domovská firma výše se tu schválně nenabízí - ta platí vždycky.
                Jakmile je tu aspoň jedna, objeví se takovému účtu v liště
                přepínač; prázdné pole znamená, že se nic nemění. */}
            <div className="mt-3">
              <AdminField label={t('uzivatel.poleDalsiFirmy')} hint={t('uzivatel.dalsiFirmyNapoveda')}>
                <div className="flex flex-wrap gap-2">
                  {companies
                    .filter((c) => c.id !== companyId)
                    .map((c) => (
                      <Volba
                        key={c.id}
                        vybrano={dalsiFirmy.includes(c.id)}
                        onZmena={() =>
                          setDalsiFirmy((p) =>
                            p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id],
                          )
                        }
                      >
                        <span className="text-sm font-body text-ink">{c.name}</span>
                      </Volba>
                    ))}
                </div>
              </AdminField>
            </div>
          </div>
        )}
      </div>

      {zalozka === 'UDAJE' && (
      <div className="flex gap-4 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <AdminField label={t('uzivatel.poleEmail')} required>
            {/* Bez zavináče to jde taky - tabule ve studiu se přihlašuje jako
                „brno2" a schránku nemá (29. 9. 2026). Proto `text`, ne `email`:
                prohlížeč by na vlastní pěst hlídal zavináč. Co portál přijme,
                řeší lib/prihlasovaciJmeno.ts. */}
            <input
              required
              type="text"
              inputMode="email"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="admin-input"
            />
            {email.trim() !== '' && !jeEmail(email) && (
              <span className="block text-xs font-body text-muted mt-1">
                {t('uzivatel.bezEmailu')}
              </span>
            )}
          </AdminField>
        </div>
        <div className="flex-1 min-w-[160px]">
          <AdminField label={t('uzivatel.poleTelefon')}>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="admin-input" />
          </AdminField>
        </div>
      </div>
      )}

      {zalozka === 'UDAJE' && isMediaspace && (
        <div className="flex gap-4 flex-wrap">
          <div className="flex-1 min-w-[160px]">
            <AdminField label={t('uzivatel.poleDatumNarozeni')}>
              <DatumPole value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="admin-input" />
            </AdminField>
          </div>
        </div>
      )}

      {zalozka === 'UDAJE' && isHerec && (
        <>
          <AdminField label={t('uzivatel.poleLokace')} hint={t('uzivatel.lokaceHint')}>
            {/* Barva u kazde lokace je stejna jako v seznamu hercu (zadani
                10. 9. 2026) - kdo si ji zapamatuje tady, precte pak seznam
                bez cteni textu. Brno I a Brno II sdileji barvu: jsou to dve
                mistnosti v jednom meste. */}
            <div className="flex flex-wrap gap-2">
              {LOKACE_S_BARVOU.map((studio) => (
                <Volba
                  key={studio.nazev}
                  vybrano={studioLocations.includes(studio.nazev)}
                  onZmena={() => toggleStudio(studio.nazev)}
                  title={studio.nazev}
                >
                  <span
                    className={`inline-flex items-center rounded-pill px-2 py-0.5 text-xs font-heading font-semibold ${studio.barva}`}
                  >
                    {nazevMesta(studio.popisek, jazyk)}
                  </span>
                </Volba>
              ))}
            </div>
          </AdminField>

          <div className="flex gap-4 flex-wrap">
            <div className="flex-1 min-w-[180px]">
              <AdminField label={t('uzivatel.poleRcNeboDatum')}>
                <input value={birthNumber} onChange={(e) => setBirthNumber(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
            <div className="flex-1 min-w-[140px]">
              <AdminField label={t('uzivatel.poleIc')}>
                <input value={ic} onChange={(e) => setIc(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
            <div className="flex-1 min-w-[140px]">
              <AdminField label={t('uzivatel.poleDic')}>
                <input value={dic} onChange={(e) => setDic(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm font-heading text-ink">
            <input type="checkbox" checked={vatPayer} onChange={(e) => setVatPayer(e.target.checked)} />
            {t('uzivatel.platceDph')}
          </label>

          <div className="flex gap-4 flex-wrap">
            <div className="flex-1 min-w-[180px]">
              <AdminField label={t('uzivatel.poleCisloUctu')}>
                <input value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
          </div>

          <div className="flex gap-4 flex-wrap">
            <div className="flex-[2] min-w-[220px]">
              <AdminField label={t('uzivatel.poleUlice')}>
                <input value={addressStreet} onChange={(e) => setAddressStreet(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
            <div className="flex-1 min-w-[160px]">
              <AdminField label={t('uzivatel.poleMesto')}>
                <input value={addressCity} onChange={(e) => setAddressCity(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
            <div className="flex-1 min-w-[120px]">
              <AdminField label={t('uzivatel.polePsc')}>
                <input value={addressZip} onChange={(e) => setAddressZip(e.target.value)} className="admin-input" />
              </AdminField>
            </div>
            <div className="flex-1 min-w-[140px]">
              <AdminField label={t('uzivatel.poleZeme')}>
                <CountrySelect value={addressCountry} onChange={setAddressCountry} />
              </AdminField>
            </div>
          </div>

          {/* HEREC MŮŽE BÝT ZÁROVEŇ DODAVATEL (zadání 16. 9. 2026: „někdy se
              nám stane, že herec je i dodavatel… aby pak byl zároveň herec,
              ale i dodavatel"). Nepřesouvá se, zdvojuje se: z karty vznikne
              firma typu Dodavatel a herec zůstane hercem. Smlouva o dílo si
              protistranu bere právě z dodavatelů, takže bez téhle firmy
              s ním nejde uzavřít.

              Zakládá se z ÚDAJŮ, KTERÉ JSOU NA KARTĚ TEĎ, proto je tlačítko
              až pod nimi - kdo doplní IČ a adresu, má je rovnou i ve firmě. */}
          <div className="border-t border-line pt-4 flex items-start gap-4 flex-wrap">
            <div className="flex-1 min-w-[260px]">
              <p className="font-heading font-semibold text-sm text-ink m-0">{t('uzivatel.takeDodavatel')}</p>
              <p className="text-xs font-body text-muted m-0 mt-1">
                {dodavatel
                  ? t('uzivatel.takeDodavatelJe')
                  : t('uzivatel.takeDodavatelNeni')}
              </p>
            </div>
            {dodavatel ? (
              <Link
                href={`/admin/companies/${dodavatel.id}`}
                className="text-sm font-heading font-semibold text-brand-purple no-underline rounded-pill border border-brand-purple px-3 py-1.5"
              >
                {t('uzivatel.otevritDodavatele', {
                  firma: dodavatel.code ? `${dodavatel.name} (${dodavatel.code})` : dodavatel.name,
                })}
              </Link>
            ) : (
              <button
                type="button"
                disabled={prenaseni}
                onClick={() => void prenesDoDodavatelu()}
                className="text-sm font-heading font-semibold rounded-pill border border-line px-3 py-1.5 text-ink hover:border-brand-purple hover:text-brand-purple transition-colors disabled:opacity-60"
              >
                {prenaseni ? t('uzivatel.zakladam') : t('uzivatel.prenestDoDodavatelu')}
              </button>
            )}
          </div>
        </>
      )}

      {zalozka === 'SPRAVA' && (
      <div className="flex gap-4 flex-wrap">
        <div className="flex-1 min-w-[160px]">
          <AdminField label={t('uzivatel.poleNoveHeslo')} hint={t('uzivatel.noveHesloHint')}>
            <input
              type="text"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="admin-input"
            />
          </AdminField>
        </div>
      </div>
      )}

      {/* Vyrazeni misto mazani (zadani 10. 9. 2026): na uzivateli visi smlouvy,
          vykazy a projekty, ktere musi zustat citelne. Drive to byla jen
          nenapadna zaskrtavaci polozka, takze nikdo netusil, ze tudy vede
          cesta, kdyz je potreba nekoho "smazat". */}
      {zalozka === 'SPRAVA' && (
      <div className="border-t border-line pt-4 flex items-start gap-4 flex-wrap">
        <div className="flex-1 min-w-[260px]">
          <p className="font-heading font-semibold text-sm text-ink m-0">
            {active ? t('uzivatel.vyraditNadpis') : t('uzivatel.vyrazenyNadpis')}
          </p>
          <p className="text-xs font-body text-muted m-0 mt-1">
            {active
              ? t('uzivatel.vyraditPopis')
              : t('uzivatel.vrazenyPopis')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActive(!active)}
          className={`font-heading font-semibold text-sm rounded-lg px-4 py-2.5 transition-colors ${
            active
              ? 'border border-line text-danger hover:bg-dangerTint'
              : 'bg-brand-green text-onAccent hover:brightness-95'
          }`}
        >
          {active ? t('uzivatel.vyraditUzivatele') : t('uzivatel.vratitMeziAktivni')}
        </button>
      </div>
      )}

      {/* Tvrde smazani (zadani 10. 9. 2026). Kdyz na uctu neco visi, portal
          nabidne archivaci - viz SmazatSPrekazkami. */}
      {zalozka === 'SPRAVA' && (
      <div className="flex flex-col gap-3">
        <div>
          <p className="font-heading font-semibold text-sm text-ink m-0">{t('uzivatel.smazatUplneNadpis')}</p>
          <p className="text-xs font-body text-muted m-0 mt-1">
            {t('uzivatel.smazatUplnePopis')}
          </p>
        </div>
        <SmazatSPrekazkami
          url={`/api/admin/users/${user.id}`}
          co={t('uzivatel.ucetCo', { kdo: user.name || user.email })}
          popisek={t('uzivatel.smazatUcet')}
          onSmazano={() => {
            router.push('/admin/users');
            router.refresh();
          }}
        />
      </div>
      )}

      {error && <p className="text-danger text-sm">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2.5 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
        >
          {saving ? t('obecne.ukladam') : t('uzivatel.ulozitZmeny')}
        </button>
        {saved && <span className="text-status-done text-sm font-heading">{t('uzivatel.ulozeno')}</span>}
      </div>
    </form>
  );
}

/** Na kterou záložku seznamu účet patří - podle role. */
function zalozkaProRoli(role: Role): string {
  return USER_TABS.find((t) => t.roles.includes(role))?.key ?? USER_TABS[0].key;
}
