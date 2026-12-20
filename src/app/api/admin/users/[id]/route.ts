import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { CHYBA_PRIHLASOVACI_JMENO, jePrihlasovaciJmeno } from '@/lib/prihlasovaciJmeno';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { requireAdmin, requireSpravuHercu } from '@/lib/adminGuard';
import { uploadUserPhoto } from '@/lib/storage';
import { popisPrekazek, prekazkyUzivatele } from '@/lib/mazani';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';
import { jeZpusobSmazani } from '@/lib/archiv';
import { odstranUzivatele } from '@/lib/archivServer';
import { pouzeZnameSekce } from '@/lib/pristupy';
import { srovnejJmenaVKalendari } from '@/lib/jmenaVKalendariServer';
import { sjednotTelefon } from '@/lib/telefon';

const ROLE_VALUES = ['CLIENT', 'HEREC', 'ADMIN', 'ZVUKAR', 'PRODUKCE', 'ROBOT', 'TABULE'] as const;
const COMPANY_REQUIRED_ROLES: string[] = ['CLIENT'];
const INTERNAL_ROLES: string[] = ['ADMIN', 'ZVUKAR', 'PRODUKCE'];

// Umoznuje upravit vsechny udaje uzivatele - viz schema.prisma > model User.
// multipart/form-data kvuli volitelne fotce u Mediaspace uctu (viz
// /api/admin/users POST pro stejny vzor).
const schema = z.object({
  // Bez zavinace to jde taky - viz lib/prihlasovaciJmeno.ts (29. 9. 2026).
  email: z
    .string()
    .trim()
    .toLowerCase()
    .refine(jePrihlasovaciJmeno, CHYBA_PRIHLASOVACI_JMENO)
    .optional(),
  name: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  password: z.string().min(8, 'Heslo musí mít alespoň 8 znaků.').optional(),
  companyId: z.string().trim().min(1).nullable().optional(),
  role: z.enum(ROLE_VALUES).optional(),
  active: z.boolean().optional(),
  removePhoto: z.boolean().optional(),
  birthDate: z.string().trim().optional(),
  // Hodinova sazba zvukare (zadani 6. 9. 2026) - pocita se z ni vykaz prace.
  hourlyRate: z.string().trim().optional(),
  /** Od kdy nová sazba platí (YYYY-MM-DD). Prázdné = ode dneška. */
  sazbaPlatiOd: z.string().trim().optional(),
  /** "1" / "0" - je na dohodu (18. 11. 2026); jinak fakturuje. */
  naDohodu: z.string().trim().optional(),
  /** "1" / "0" - navrhy vykazu jen u audioknih (19. 11. 2026). */
  vykazyJenAudioknihy: z.string().trim().optional(),
  /** Adresa mzdové účetní (12. 10. 2026) - komu poslat holý podklad pro mzdy. */
  mzdyEmail: z.string().trim().optional(),
  /** Podil na obratu v procentech (6. 10. 2026) - Prehledy > Moje bonusy. */
  podilNaObratu: z.string().trim().optional(),
  /** "1" / "0" - smi byt manazerem projektu (zadani 10. 9. 2026). */
  manazerProjektu: z.string().trim().optional(),
  smlouvyPodepisuje: z.string().trim().optional(),
  prijimaDotazyKlientu: z.string().trim().optional(),
  /** Kopie nabídek termínů hercům (12. 10. 2026). */
  kopieNabidekTerminu: z.string().trim().optional(),
  /** Zpráva o schválení k fakturaci (12. 10. 2026). */
  fakturaceProjektu: z.string().trim().optional(),
  /** Zvoneček, když klient vyplní tracklist (19. 11. 2026). */
  tracklistKlienta: z.string().trim().optional(),
  spravujeAkce: z.string().trim().optional(),
  uciBruna: z.string().trim().optional(),
  vidiBanku: z.string().trim().optional(),
  vidiPokladnu: z.string().trim().optional(),
  spravujeTechParametry: z.string().trim().optional(),
  meniStavProjektu: z.string().trim().optional(),
  /** Sekce, do kterých člověk smí (28. 9. 2026). Mění je jen superadmin. */
  pristupy: z.array(z.string()).optional(),
  sledujeZmenyProjektu: z.string().trim().optional(),
  /** "1" / "0" - ucet jen na prohlizeni portalu (zadani 18. 9. 2026). */
  jenNahled: z.string().trim().optional(),
  dostavaDotoceno: z.string().trim().optional(),
  /** Herec si naklikal terminy (5. 10. 2026) - mail pro tym. */
  dostavaVyberTerminu: z.string().trim().optional(),
  dostavaPotvrzeniTerminu: z.string().trim().optional(),
  vidiPozadavkyStudii: z.string().trim().optional(),
  schvaleniReklam: z.string().trim().optional(),
  planovaniTerminu: z.string().trim().optional(),
  strihaExterne: z.string().trim().optional(),
  // Skladat status v chatu z kalendare (25. 9. 2026).
  statusZKalendare: z.string().trim().optional(),
  nabidkyReklam: z.string().trim().optional(),
  dostavaDotocenoKlient: z.string().trim().optional(),
  dostavaZmenuTerminuKlient: z.string().trim().optional(),
  dostavaObjednavky: z.string().trim().optional(),
  takyZvukar: z.string().trim().optional(),
  dostavaVyplneneUdaje: z.string().trim().optional(),
  vychoziManazerAudioknih: z.string().trim().optional(),
  studioLocations: z.array(z.string()).optional(),
  /** Id studií, ve kterých zvukař točí (zadání 20. 9. 2026). */
  zvukarStudia: z.array(z.string()).optional(),
  vedeStudia: z.array(z.string()).optional(),
  tabulePristup: z.array(z.string()).optional(),
  /** Složky na Disku, které tenhle člověk vidí (zadání 30. 9. 2026). */
  slozkyDisku: z.array(z.string()).optional(),
  /** Které naše firmy účet vidí v Dokladech (12. 10. 2026); prázdné = všechny. */
  viditelneFirmy: z.array(z.string()).optional(),
  /** Firmy navíc, za které klient smí vystupovat (15. 10. 2026). */
  dalsiFirmy: z.array(z.string()).optional(),
  birthNumber: z.string().trim().optional(),
  ic: z.string().trim().optional(),
  dic: z.string().trim().optional(),
  vatPayer: z.boolean().optional(),
  bankAccount: z.string().trim().optional(),
  addressStreet: z.string().trim().optional(),
  addressCity: z.string().trim().optional(),
  addressZip: z.string().trim().optional(),
  addressCountry: z.string().trim().optional(),
});

function readFormData(formData: FormData) {
  const has = (key: string) => formData.has(key);
  return {
    email: has('email') ? formData.get('email') : undefined,
    name: has('name') ? formData.get('name') : undefined,
    phone: has('phone') ? formData.get('phone') : undefined,
    password: formData.get('password') || undefined,
    companyId: has('companyId') ? formData.get('companyId') || null : undefined,
    role: has('role') ? formData.get('role') : undefined,
    active: has('active') ? formData.get('active') === 'true' : undefined,
    removePhoto: formData.get('removePhoto') === 'true',
    birthDate: has('birthDate') ? formData.get('birthDate') : undefined,
    hourlyRate: has('hourlyRate') ? formData.get('hourlyRate') : undefined,
    sazbaPlatiOd: has('sazbaPlatiOd') ? formData.get('sazbaPlatiOd') : undefined,
    naDohodu: has('naDohodu') ? formData.get('naDohodu') : undefined,
    vykazyJenAudioknihy: has('vykazyJenAudioknihy') ? formData.get('vykazyJenAudioknihy') : undefined,
    mzdyEmail: has('mzdyEmail') ? formData.get('mzdyEmail') : undefined,
    podilNaObratu: has('podilNaObratu') ? formData.get('podilNaObratu') : undefined,
    manazerProjektu: has('manazerProjektu') ? formData.get('manazerProjektu') : undefined,
    smlouvyPodepisuje: has('smlouvyPodepisuje') ? formData.get('smlouvyPodepisuje') : undefined,
    prijimaDotazyKlientu: has('prijimaDotazyKlientu') ? formData.get('prijimaDotazyKlientu') : undefined,
    kopieNabidekTerminu: has('kopieNabidekTerminu') ? formData.get('kopieNabidekTerminu') : undefined,
    fakturaceProjektu: has('fakturaceProjektu') ? formData.get('fakturaceProjektu') : undefined,
    tracklistKlienta: has('tracklistKlienta') ? formData.get('tracklistKlienta') : undefined,
    spravujeAkce: has('spravujeAkce') ? formData.get('spravujeAkce') : undefined,
    uciBruna: has('uciBruna') ? formData.get('uciBruna') : undefined,
    vidiBanku: has('vidiBanku') ? formData.get('vidiBanku') : undefined,
    vidiPokladnu: has('vidiPokladnu') ? formData.get('vidiPokladnu') : undefined,
    spravujeTechParametry: has('spravujeTechParametry') ? formData.get('spravujeTechParametry') : undefined,
    meniStavProjektu: has('meniStavProjektu') ? formData.get('meniStavProjektu') : undefined,
    sledujeZmenyProjektu: has('sledujeZmenyProjektu') ? formData.get('sledujeZmenyProjektu') : undefined,
    jenNahled: has('jenNahled') ? formData.get('jenNahled') : undefined,
    dostavaDotoceno: has('dostavaDotoceno') ? formData.get('dostavaDotoceno') : undefined,
    dostavaVyberTerminu: has('dostavaVyberTerminu') ? formData.get('dostavaVyberTerminu') : undefined,
    dostavaPotvrzeniTerminu: has('dostavaPotvrzeniTerminu')
      ? formData.get('dostavaPotvrzeniTerminu')
      : undefined,
    vidiPozadavkyStudii: has('vidiPozadavkyStudii')
      ? formData.get('vidiPozadavkyStudii')
      : undefined,
    schvaleniReklam: has('schvaleniReklam') ? formData.get('schvaleniReklam') : undefined,
    planovaniTerminu: has('planovaniTerminu') ? formData.get('planovaniTerminu') : undefined,
    strihaExterne: has('strihaExterne') ? formData.get('strihaExterne') : undefined,
    statusZKalendare: has('statusZKalendare') ? formData.get('statusZKalendare') : undefined,
    nabidkyReklam: has('nabidkyReklam') ? formData.get('nabidkyReklam') : undefined,
    dostavaDotocenoKlient: has('dostavaDotocenoKlient')
      ? formData.get('dostavaDotocenoKlient')
      : undefined,
    dostavaZmenuTerminuKlient: has('dostavaZmenuTerminuKlient')
      ? formData.get('dostavaZmenuTerminuKlient')
      : undefined,
    dostavaObjednavky: has('dostavaObjednavky') ? formData.get('dostavaObjednavky') : undefined,
    takyZvukar: has('takyZvukar') ? formData.get('takyZvukar') : undefined,
    dostavaVyplneneUdaje: has('dostavaVyplneneUdaje') ? formData.get('dostavaVyplneneUdaje') : undefined,
    vychoziManazerAudioknih: has('vychoziManazerAudioknih')
      ? formData.get('vychoziManazerAudioknih')
      : undefined,
    studioLocations: has('studioLocations') ? formData.getAll('studioLocations').map(String) : undefined,
    // `zvukarStudiaPrazdne` posílá formulář vždycky - podle něj se pozná
    // odškrtnutí VŠECH studií od „tohle pole se neposílá".
    vedeStudia: has('vedeStudiaPrazdne') ? formData.getAll('vedeStudia').map(String) : undefined,
    // Přístup na tabule (23. 9. 2026) - u všech interních rolí.
    tabulePristup: has('tabulePristupPrazdne') ? formData.getAll('tabulePristup').map(String) : undefined,
    // Složky na Disku (30. 9. 2026) - u všech rolí, klienty nevyjímaje:
    // do Klientské zóny chodí i oni.
    slozkyDisku: has('slozkyDiskuPrazdne') ? formData.getAll('slozkyDisku').map(String) : undefined,
    viditelneFirmy: has('viditelneFirmyPrazdne')
      ? formData.getAll('viditelneFirmy').map(String)
      : undefined,
    // Firmy navíc (15. 10. 2026) - stejný průvodce, ať jde poslední firmu
    // odškrtnout a přepínač tím zmizí.
    dalsiFirmy: has('dalsiFirmyPrazdne') ? formData.getAll('dalsiFirmy').map(String) : undefined,
    // Stejný trik jako u studií: prázdné pole se pozná podle průvodce, ne
    // podle chybějícího klíče - jinak by odškrtnutí všeho nic neuložilo.
    pristupy: has('pristupyPrazdne') ? formData.getAll('pristupy').map(String) : undefined,
    zvukarStudia: has('zvukarStudiaPrazdne')
      ? formData.getAll('zvukarStudia').map(String)
      : undefined,
    birthNumber: has('birthNumber') ? formData.get('birthNumber') : undefined,
    ic: has('ic') ? formData.get('ic') : undefined,
    dic: has('dic') ? formData.get('dic') : undefined,
    vatPayer: has('vatPayer') ? formData.get('vatPayer') === 'true' : undefined,
    bankAccount: has('bankAccount') ? formData.get('bankAccount') : undefined,
    addressStreet: has('addressStreet') ? formData.get('addressStreet') : undefined,
    addressCity: has('addressCity') ? formData.get('addressCity') : undefined,
    addressZip: has('addressZip') ? formData.get('addressZip') : undefined,
    addressCountry: has('addressCountry') ? formData.get('addressCountry') : undefined,
  };
}

// Oprava 12. 9. 2026: viz stejna zmena a duvod u /api/admin/users (POST) -
// bez try/catch skoncila nezachycena vyjimka jako holy 500 bez JSON tela.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
 try {
  /**
   * KARTU HERCE SMÍ UPRAVIT I PRODUKCE (zadání 20. 10. 2026: „Helča by měla
   * vidět uživatele - herce. Ostatní uživatele by ale neměla mít právo
   * měnit"). Komu se sahat nesmí, hlídá `jenHerci` níž - a role se tím
   * měnit nedá vůbec, jinak by si z herce šlo udělat cokoliv.
   */
  const pristup = await requireSpravuHercu();
  if (!pristup?.session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  const session = pristup.session;
  const jenHerci = pristup.jenHerci;

  // Přístupy do sekcí rozdává jen superadmin - viz níž u `pristupy`.
  const jsemSuperadmin = Boolean(
    (
      (await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { superadmin: true },
      })) as { superadmin: boolean } | null
    )?.superadmin,
  );

  const formData = await req.formData();
  const parsed = schema.safeParse(readFormData(formData));
  if (!parsed.success) {
    // Vlastní věta ze `zod` schématu je česky a klíč nemá (schválně, stejně
    // jako v dávkách 7s-7ag); klíč dostává jen záložní „Neplatná data.".
    const vlastni = parsed.error.issues[0]?.message;
    if (vlastni) return NextResponse.json({ error: vlastni }, { status: 400 });
    return odpovedChyby('chybaApi.neplatnaData', 400);
  }
  const data = parsed.data;

  const existingUser = await prisma.user.findUnique({ where: { id: params.id } });
  if (!existingUser) {
    return odpovedChyby('chybaApi.uzivatelNenalezen', 404);
  }

  // Kdo má jen karty herců, sáhne jen na herce - a nepřepíše mu roli.
  if (jenHerci && (existingUser.role !== 'HEREC' || (data.role && data.role !== 'HEREC'))) {
    return odpovedChyby('chybaApi.bezOpravneni', 403);
  }

  const nextRole = data.role ?? existingUser.role;
  const nextCompanyId = data.companyId !== undefined ? data.companyId : existingUser.companyId;
  if (COMPANY_REQUIRED_ROLES.includes(nextRole) && !nextCompanyId) {
    return odpovedChyby('chybaApi.proRoliVyberteFirmu', 400);
  }

  if (data.email && data.email !== existingUser.email) {
    const emailTaken = await prisma.user.findUnique({ where: { email: data.email } });
    if (emailTaken) {
      return odpovedChyby('chybaApi.uzivatelSEmailemExistuje', 409);
    }
  }

  const passwordHash = data.password ? await bcrypt.hash(data.password, 10) : undefined;

  let photoUrl: string | null | undefined = undefined;
  const photo = formData.get('photo');
  if (photo instanceof File && photo.size > 0) {
    photoUrl = await uploadUserPhoto(photo);
    // Driv se v tomhle pripade ulozil zbytek a fotka tise zmizela - ucet pak
    // vypadal, ze se fotka nahrala, a pritom v profilu nebylo nic.
    if (photoUrl === null) {
      return odpovedChyby('chybaApi.fotkaNeulozenaZkusteMensi', 400);
    }
  } else if (data.removePhoto) {
    photoUrl = null;
  }

  const user = await prisma.user.update({
    where: { id: params.id },
    data: {
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.name !== undefined ? { name: data.name || null } : {}),
      ...(data.phone !== undefined ? { phone: sjednotTelefon(data.phone) } : {}),
      ...(data.role !== undefined ? { role: data.role } : {}),
      ...(data.companyId !== undefined
        ? { companyId: COMPANY_REQUIRED_ROLES.includes(nextRole) ? data.companyId || null : null }
        : {}),
      ...(data.active !== undefined ? { active: data.active } : {}),
      ...(passwordHash ? { passwordHash } : {}),
      ...(INTERNAL_ROLES.includes(nextRole) && data.birthDate !== undefined
        ? { birthDate: data.birthDate ? new Date(data.birthDate) : null }
        : {}),
      // PŘÍZNAK MUSÍ JÍT S FOTKOU (20. 9. 2026: „mám pocit, že Ondřej Černý
      // ml. se snažil dát si fotku, ale nezobrazuje se").
      //
      // Seznamy, lišta a chat fotku NEČTOU z `photoUrl` - vybírají jen
      // `maFotku` a adresu obrázku složí z id (viz lib/fotky.ts, kvůli
      // egressu). Když se tady uložila jen fotka a příznak zůstal na `false`,
      // byla fotka v databázi, na kartě uživatele se ukazovala - a všude
      // jinde svítily iniciály.
      ...(photoUrl !== undefined ? { photoUrl, maFotku: photoUrl !== null } : {}),
      // Hodinova sazba dava smysl jen u zvukare (zadani 6. 9. 2026).
      ...(data.manazerProjektu !== undefined ? { manazerProjektu: data.manazerProjektu === '1' } : {}),
      ...(data.smlouvyPodepisuje !== undefined ? { smlouvyPodepisuje: data.smlouvyPodepisuje === '1' } : {}),
      ...(data.schvaleniReklam !== undefined
        ? { schvaleniReklam: data.schvaleniReklam === '1' }
        : {}),
      ...(data.planovaniTerminu !== undefined
        ? { planovaniTerminu: data.planovaniTerminu === '1' }
        : {}),
      ...(data.strihaExterne !== undefined ? { strihaExterne: data.strihaExterne === '1' } : {}),
      ...(data.statusZKalendare !== undefined ? { statusZKalendare: data.statusZKalendare === '1' } : {}),
      ...(data.nabidkyReklam !== undefined ? { nabidkyReklam: data.nabidkyReklam === '1' } : {}),
      ...(data.dostavaDotoceno !== undefined
        ? { dostavaDotoceno: data.dostavaDotoceno === '1' }
        : {}),
      // Mail, kdyz si herec naklika terminy (5. 10. 2026).
      ...(data.dostavaPotvrzeniTerminu !== undefined
        ? { dostavaPotvrzeniTerminu: data.dostavaPotvrzeniTerminu === '1' }
        : {}),
      ...(data.vidiPozadavkyStudii !== undefined
        ? { vidiPozadavkyStudii: data.vidiPozadavkyStudii === '1' }
        : {}),
      ...(data.dostavaVyberTerminu !== undefined
        ? { dostavaVyberTerminu: data.dostavaVyberTerminu === '1' }
        : {}),
      // Upozorneni klientovi na dotoceneho herce (zadani 16. 9. 2026).
      ...(data.dostavaDotocenoKlient !== undefined
        ? { dostavaDotocenoKlient: data.dostavaDotocenoKlient === '1' }
        : {}),
      // Upozorneni klientovi na zmenu nataceciho terminu (1. 10. 2026).
      ...(data.dostavaZmenuTerminuKlient !== undefined
        ? { dostavaZmenuTerminuKlient: data.dostavaZmenuTerminuKlient === '1' }
        : {}),
      ...(data.vychoziManazerAudioknih !== undefined
        ? { vychoziManazerAudioknih: data.vychoziManazerAudioknih === '1' }
        : {}),
      ...(data.dostavaVyplneneUdaje !== undefined
        ? { dostavaVyplneneUdaje: data.dostavaVyplneneUdaje === '1' }
        : {}),
      ...(data.dostavaObjednavky !== undefined
        ? { dostavaObjednavky: data.dostavaObjednavky === '1' }
        : {}),
      ...(data.takyZvukar !== undefined ? { takyZvukar: data.takyZvukar === '1' } : {}),
      ...(data.vidiBanku !== undefined ? { vidiBanku: data.vidiBanku === '1' } : {}),
      ...(data.vidiPokladnu !== undefined ? { vidiPokladnu: data.vidiPokladnu === '1' } : {}),
      /**
       * PŘÍSTUPY MĚNÍ JEN SUPERADMIN (zadání 28. 9. 2026). Kontrola je tady,
       * ne jen ve formuláři: kdyby seděla jen v rozhraní, stačilo by poslat
       * vlastní požadavek a rozdat si práva sám.
       */
      ...(data.pristupy !== undefined && jsemSuperadmin
        ? { pristupy: pouzeZnameSekce(data.pristupy) }
        : {}),
      ...(data.spravujeTechParametry !== undefined
        ? { spravujeTechParametry: data.spravujeTechParametry === '1' }
        : {}),
      ...(data.meniStavProjektu !== undefined
        ? { meniStavProjektu: data.meniStavProjektu === '1' }
        : {}),
      ...(data.sledujeZmenyProjektu !== undefined
        ? { sledujeZmenyProjektu: data.sledujeZmenyProjektu === '1' }
        : {}),
      // Nahledovy ucet (zadani 18. 9. 2026) - zamek na zapis resi middleware.ts,
      // tady se jen prepina priznak. Projevi se do peti minut i clovekovi, ktery
      // je zrovna prihlaseny (viz jwt callback v lib/auth.ts).
      ...(data.jenNahled !== undefined ? { jenNahled: data.jenNahled === '1' } : {}),
      ...(data.kopieNabidekTerminu !== undefined
        ? { kopieNabidekTerminu: data.kopieNabidekTerminu === '1' }
        : {}),
      ...(data.spravujeAkce !== undefined ? { spravujeAkce: data.spravujeAkce === '1' } : {}),
      ...(data.uciBruna !== undefined ? { uciBruna: data.uciBruna === '1' } : {}),
      ...(data.tracklistKlienta !== undefined
        ? { tracklistKlienta: data.tracklistKlienta === '1' }
        : {}),
      ...(data.fakturaceProjektu !== undefined
        ? { fakturaceProjektu: data.fakturaceProjektu === '1' }
        : {}),
      ...(data.prijimaDotazyKlientu !== undefined
        ? { prijimaDotazyKlientu: data.prijimaDotazyKlientu === '1' }
        : {}),
      /**
       * SAZBU MA I TEN, KDO JEN OBCAS TOCI (17. 11. 2026). Puvodne se ukladala
       * jen u role ZVUKAR, takze Peteru Dratvovi - produkce se zaskrtnutym
       * „taky zvukar" - zustavalo pole prazdne a jeho vykazy by se pocitaly
       * z vychozi sazby. Formular pole nabizi obema, tak ho obema i ulozime.
       */
      ...(data.hourlyRate !== undefined
        ? { hourlyRate: data.hourlyRate ? parseInt(data.hourlyRate, 10) || null : null }
        : {}),
      // Prázdné pole znamená „neposílat" - null, ne prázdný řetězec, ať se na
      // něj dá ptát jedním způsobem.
      ...(data.naDohodu !== undefined ? { naDohodu: data.naDohodu === '1' } : {}),
      ...(data.vykazyJenAudioknihy !== undefined
        ? { vykazyJenAudioknihy: data.vykazyJenAudioknihy === '1' }
        : {}),
      ...(data.mzdyEmail !== undefined
        ? { mzdyEmail: data.mzdyEmail || null }
        : {}),
      /**
       * PODIL NA OBRATU (6. 10. 2026). Prazdne pole znamena „zadny podil" -
       * null, ne nula: podle neho se pozna, komu se zalozka Moje bonusy vubec
       * neukaze. Carka i tecka projdou, lidi pisou obojí.
       */
      ...(data.podilNaObratu !== undefined
        ? {
            podilNaObratu: data.podilNaObratu
              ? Number.parseFloat(data.podilNaObratu.replace(',', '.')) || null
              : null,
          }
        : {}),
      // Studia zvukare (zadani 20. 9. 2026). `set` prepise cely seznam, takze
      // odskrtnute studio zmizi. U jine role se vazba necha byt - clovek
      // prepnuty na chvili na PRODUKCI o svoje studia neprijde.
      // Vedouci pobocky (22. 9. 2026) - smi upravovat kalendar techto studii.
      ...(data.tabulePristup !== undefined
        ? { tabulePristup: { set: data.tabulePristup.map((id) => ({ id })) } }
        : {}),
      // Složky na Disku (30. 9. 2026). `set` přepíše celý seznam, takže
      // odškrtnutá složka zmizí. Bez ohledu na roli - složka se přiděluje
      // člověku, ne roli.
      ...(data.viditelneFirmy !== undefined ? { viditelneFirmy: data.viditelneFirmy } : {}),
      /**
       * FIRMY NAVÍC (15. 10. 2026). Domovská firma mezi nimi být nemusí -
       * přepínač si ji přidá sám - a uloží se jen u role, která firmu má.
       */
      ...(data.dalsiFirmy !== undefined
        ? {
            dalsiFirmy: COMPANY_REQUIRED_ROLES.includes(nextRole)
              ? data.dalsiFirmy.filter((id) => id !== nextCompanyId)
              : [],
          }
        : {}),
      ...(data.slozkyDisku !== undefined
        ? { slozkyDisku: { set: data.slozkyDisku.map((id) => ({ id })) } }
        : {}),
      ...(nextRole === 'ZVUKAR' && data.vedeStudia !== undefined
        ? { vedeStudia: { set: data.vedeStudia.map((id) => ({ id })) } }
        : {}),
      ...(nextRole === 'ZVUKAR' && data.zvukarStudia !== undefined
        ? { zvukarStudia: { set: data.zvukarStudia.map((id) => ({ id })) } }
        : {}),
      ...(nextRole === 'HEREC'
        ? {
            ...(data.studioLocations !== undefined ? { studioLocations: data.studioLocations } : {}),
            ...(data.birthNumber !== undefined ? { birthNumber: data.birthNumber || null } : {}),
            ...(data.ic !== undefined ? { ic: data.ic || null } : {}),
            ...(data.dic !== undefined ? { dic: data.dic || null } : {}),
            ...(data.vatPayer !== undefined ? { vatPayer: data.vatPayer } : {}),
            ...(data.bankAccount !== undefined ? { bankAccount: data.bankAccount || null } : {}),
            ...(data.addressStreet !== undefined ? { addressStreet: data.addressStreet || null } : {}),
            ...(data.addressCity !== undefined ? { addressCity: data.addressCity || null } : {}),
            ...(data.addressZip !== undefined ? { addressZip: data.addressZip || null } : {}),
            ...(data.addressCountry !== undefined ? { addressCountry: data.addressCountry || null } : {}),
          }
        : {}),
    },
    select: {
      id: true,
      code: true,
      email: true,
      name: true,
      phone: true,
      role: true,
      companyId: true,
      active: true,
      createdAt: true,
    },
  });

  /**
   * PŘEJMENOVÁNÍ SE PROPÍŠE DO KALENDÁŘE (19. 10. 2026: „vzniklo to tim, ze
   * jsme dodatecne prejmenovali na - Brno"). Natáčení i nabídky termínů si
   * vedle id drží jméno jako otisk; bez tohohle by u starších událostí
   * zůstalo staré jméno a rozpis by jednoho člověka ukazoval jako dva.
   *
   * Bez čekání - odpověď na uložení karty to nesmí zdržet.
   */
  if (data.name !== undefined) {
    void srovnejJmenaVKalendari(params.id).catch(() => undefined);
  }

  /**
   * ZMĚNA SAZBY SE ZAPÍŠE DO HISTORIE A MŮŽE PLATIT ZPĚTNĚ (zadání
   * 17. 12. 2026: „potřebuju u Tomáše Ilavského změnit sazbu na 280. Ale
   * potřebuju upravit i zpětně předělat všechny výkazy, které jsou od
   * 1. prosince" + „a ještě chci vidět nějakou historii u toho uživatele,
   * od kdy jsme to změnili").
   *
   * Výkaz si sazbu nese jako otisk, takže se změnou na kartě se starší
   * výkazy samy nepřepočítají - to je správně, loňské peníze se měnit
   * nemají. Když se ale člověku zvedne sazba od nějakého data zpětně,
   * musí se otisky od toho dne přepsat; kolik jich bylo, zůstane
   * v historii, ať je za půl roku vidět, co se stalo.
   */
  const novaSazba =
    data.hourlyRate !== undefined ? parseInt(data.hourlyRate, 10) || null : undefined;
  if (novaSazba !== undefined && novaSazba !== null && novaSazba !== existingUser.hourlyRate) {
    const platiOd = /^\d{4}-\d{2}-\d{2}$/.test(data.sazbaPlatiOd ?? '')
      ? new Date(`${data.sazbaPlatiOd}T00:00:00.000Z`)
      : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');

    try {
      const prepsano = await prisma.timesheetEntry.updateMany({
        where: { userId: params.id, date: { gte: platiOd } },
        data: { hourlyRateSnapshot: novaSazba },
      });
      await prisma.sazbaZvukare.create({
        data: {
          userId: params.id,
          sazba: novaSazba,
          predchozi: existingUser.hourlyRate,
          platiOd,
          prepsanoVykazu: prepsano.count,
          zapsalId: session?.user?.id ?? null,
          zapsalJmeno: session?.user?.name || session?.user?.email || null,
        },
      });
    } catch (err) {
      // Historie nesmí shodit uložení karty - sazba je uložená tak jako tak.
      console.error('Zápis historie sazby selhal:', err);
    }
  }

  return NextResponse.json(user);
 } catch (err) {
  console.error('PATCH /api/admin/users/[id] selhalo:', err);
  const message = err instanceof Error ? err.message : 'Neznámá chyba.';
  return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
 }
}

/**
 * Tvrde smazani uzivatele (zadani 10. 9. 2026). Stejne pravidlo jako u firmy:
 * smaze se jen ucet, na kterem nic nevisi. Kdyz neco visi, portal to odmitne
 * a vypise co; pro vsechno ostatni je vyrazeni (PATCH s active: false).
 *
 * Sam sebe smazat nejde - kdyby si admin omylem smazal ucet, nema se jak
 * vratit.
 */
/**
 * Smazani uctu. Viz poznamka u DELETE firmy - bez parametru se smaze jen
 * ucet, na kterem nic nevisi; s ?zpusob=archivovat / ?zpusob=smazat-vse se
 * vyresi i to navazane (zadani 10. 9. 2026).
 *
 * Projekt se smazanim cloveka nezanika - jen u nej prestane byt vyplneny
 * jako manazer, herec nebo klient.
 */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireAdmin();
  if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);
  if (session.user.id === params.id) {
    return odpovedChyby('chybaApi.vlastniUcetNejdeSmazat', 400);
  }

  const uzivatel = await prisma.user.findUnique({
    where: { id: params.id },
    select: { name: true, email: true },
  });
  if (!uzivatel) return odpovedChyby('chybaApi.uzivatelNenalezen', 404);
  const jmeno = uzivatel.name || uzivatel.email;

  const zpusob = req.nextUrl.searchParams.get('zpusob') ?? '';
  const prekazky = await prekazkyUzivatele(params.id);

  if (prekazky.length > 0 && !jeZpusobSmazani(zpusob)) {
    return NextResponse.json(
      {
        error: `${jmeno} nejde rovnou smazat, visí na něm: ${popisPrekazek(prekazky)}.`,
        prekazky,
      },
      { status: 409 },
    );
  }

  if (prekazky.length === 0) {
    await prisma.user.delete({ where: { id: params.id } });
    return NextResponse.json({ smazano: true, jmeno });
  }

  try {
    const vysledek = await odstranUzivatele({
      userId: params.id,
      jmeno,
      prekazky,
      archivovat: zpusob === 'archivovat',
      puvodce: { id: session.user.id, jmeno: session.user.name || session.user.email },
    });
    return NextResponse.json({ smazano: true, jmeno, ...vysledek });
  } catch (err) {
    console.error('Smazání uživatele selhalo:', err);
    return odpovedChyby('chybaApi.smazaniNedokonceno', 409);
  }
}
