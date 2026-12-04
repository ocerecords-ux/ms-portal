import { createSign } from 'crypto';

// Cteni obsahu Google Disku pro sekci "Nahravky". Autentizace bezi pres
// servisni ucet (email + soukromy klic v env promennych) - zadny klient
// portalu se nemusi k Disku prihlasovat sam. Admin Mediaspace musi kazdou
// klientskou slozku (nebo nadrazenou slozku se vsemi klienty) nasdilet
// e-mailu servisniho uctu jako "Prohlizejici".
//
// DULEZITE - tenant izolace: klient smi videt jen svou slozku a jeji
// potomky. Kazdy pozadavek na konkretni ID (list i download) proto overuje
// funkce isWithinRoot(), ktera projde retezec rodicu az ke korenove slozce
// firmy. Bez tohoto by si klient mohl jen tak vyzadat cizi ID a stahnout
// soubor jine firmy.

const DRIVE_API = 'https://www.googleapis.com/drive/v3';

export type DriveItem = {
  id: string;
  name: string;
  mimeType: string;
  size: string | null;
  modifiedTime: string;
  webViewLink: string | null;
  isFolder: boolean;
};

function base64url(input: Buffer | string) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Rozsah pro cteni Disku - s nim se portal chova jako doted. */
export const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
/** Sirsi rozsah, ktery umi i zapis - potrebuje ho ukladani Rodneho listu. */
export const DRIVE_WRITE_SCOPE = 'https://www.googleapis.com/auth/drive';

// Token si drzime zvlast pro kazdy rozsah - jinak by se pro zapis pouzil
// token vydany jen ke cteni a Google by nahrani odmitl.
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/**
 * Ziska pristupovy token servisniho uctu. Vraci null, pokud env promenne
 * GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY jeste
 * nejsou nastavene - volajici pak ma zobrazit puvodni jednoduchy odkaz.
 *
 * DELEGACE (nepovinne, zadani 10. 9. 2026): kdyz je vyplnena promenna
 * GOOGLE_IMPERSONATE_EMAIL, token se vyda JMENEM toho cloveka, ne jmenem
 * servisniho uctu. Duvod: servisni ucet nema na Disku zadne vlastni misto,
 * takze do bezne slozky (Muj disk) nic nenahraje - Google to odmitne jako
 * "storageQuotaExceeded". Nahrany soubor pak patri tomu cloveku a pocita se
 * do mista Mediaspace, coz je presne to, co chceme. Podminka je zapnuta
 * celodomenova delegace v Google Workspace pro dany rozsah - bez ni Google
 * token nevyda a zapise se to do logu.
 */
export async function getAccessToken(scope: string = DRIVE_READONLY_SCOPE): Promise<string | null> {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (!email || !rawKey) return null;

  const zaKoho = process.env.GOOGLE_IMPERSONATE_EMAIL?.trim() || null;
  const klic = zaKoho ? `${scope}|${zaKoho}` : scope;

  const cached = tokenCache.get(klic);
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.token;
  }

  // GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY muze byt bud primo PEM text (s \n
  // escapy misto skutecnych zalomeni radku), nebo - spolehlivejsi varianta,
  // kterou se pri rucnim vkladani do Vercelu nic nemuze poskodit - cely PEM
  // zakodovany jako jeden radek v base64.
  const privateKey = rawKey.includes('BEGIN PRIVATE KEY')
    ? rawKey.replace(/\\n/g, '\n')
    : Buffer.from(rawKey, 'base64').toString('utf-8');
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: email,
    ...(zaKoho ? { sub: zaKoho } : {}),
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claim))}`;

  let signature: Buffer;
  try {
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    signature = signer.sign(privateKey);
  } catch (err) {
    console.error('Google Drive: podpis JWT selhal (zkontrolujte GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY):', err);
    return null;
  }

  const jwt = `${unsigned}.${base64url(signature)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
    cache: 'no-store',
  });
  if (!res.ok) {
    const telo = await res.text().catch(() => '');
    if (zaKoho) {
      console.error(
        `Google Drive: token jmenem ${zaKoho} se nepodarilo ziskat - je pro servisni ucet ` +
          'zapnuta celodomenova delegace na rozsah ' + scope + '?',
        telo,
      );
    } else {
      console.error('Google Drive: ziskani access tokenu selhalo', telo);
    }
    return null;
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  tokenCache.set(klic, { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 });
  return data.access_token;
}

// Z ruzne tvarovanych Google Disk odkazu (/folders/ID, ?id=ID) vytahneme ID slozky.
export function extractDriveFolderId(url: string): string | null {
  const patterns = [/\/folders\/([a-zA-Z0-9_-]{10,})/, /[?&]id=([a-zA-Z0-9_-]{10,})/];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

export async function listFolder(folderId: string, token: string): Promise<DriveItem[]> {
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
    orderBy: 'folder,name_natural',
    pageSize: '300',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const res = await fetch(`${DRIVE_API}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Drive list selhal: ${res.status} ${await res.text().catch(() => '')}`);
  }
  const data = (await res.json()) as { files?: any[] };
  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    size: f.size ?? null,
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink ?? null,
    isFolder: f.mimeType === 'application/vnd.google-apps.folder',
  }));
}

export async function getFileMeta(
  fileId: string,
  token: string,
): Promise<{
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  /** Velikost v bajtech; u souboru vytvorenych na Disku (Dokumenty) chybi. */
  size: number | null;
} | null> {
  const res = await fetch(
    `${DRIVE_API}/files/${fileId}?fields=id,name,mimeType,parents,size&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    },
  );
  if (!res.ok) return null;
  const data = await res.json();
  return {
    id: data.id,
    name: data.name,
    mimeType: data.mimeType,
    parents: data.parents ?? [],
    size: data.size ? Number(data.size) : null,
  };
}

/**
 * Tenant izolace: overi, ze pozadovane ID je skutecne potomkem korenove
 * slozky firmy (rootId) - klient si tak nemuze vyzadat cizi soubor jen tim,
 * ze do dotazu vlozi jine ID.
 *
 * Puvodne se overovalo "zdola nahoru" - files.get na cilove ID a cteni jeho
 * pole parents, opakovane az ke korenu. V praxi to ale u podslozek/souboru
 * hlasilo "K teto slozce nemate pristup", i kdyz byla polozka viditelne
 * vracena jako potomek korenove slozky pri normalnim vypisu (listFolder) -
 * pole parents ziskane pres samostatny files.get na cilove ID neni pro
 * nektere sdilene polozky stejne spolehlive jako vypis pres query
 * "'X' in parents", ktery uz mame overene jako funkcni (jinak by se
 * nezobrazil ani korenovy vypis). Overeni proto delame "shora dolu" - BFS
 * z jiz funkcni korenove slozky pomoci stejne funkce (listFolder), misto
 * spolehu na getFileMeta/parents ciloveho ID.
 */
export async function isWithinRoot(id: string, rootId: string, token: string, maxNodes = 500): Promise<boolean> {
  if (id === rootId) return true;
  const queue: string[] = [rootId];
  const visited = new Set<string>([rootId]);
  let visitedNodes = 0;
  while (queue.length > 0 && visitedNodes < maxNodes) {
    const current = queue.shift()!;
    let children: DriveItem[];
    try {
      children = await listFolder(current, token);
    } catch (err) {
      console.error('isWithinRoot: vypis slozky pri overovani prislusnosti selhal', current, err);
      continue;
    }
    visitedNodes++;
    for (const child of children) {
      if (child.id === id) return true;
      if (child.isFolder && !visited.has(child.id)) {
        visited.add(child.id);
        queue.push(child.id);
      }
    }
  }
  return false;
}

/** Zakladni udaje o slozce - pouziva se pro odkaz na celou slozku v sekci Nahravky. */
export async function getFolderInfo(
  folderId: string,
  token: string,
): Promise<{ id: string; name: string; webViewLink: string | null } | null> {
  const res = await fetch(
    `${DRIVE_API}/files/${folderId}?fields=id,name,webViewLink&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
  );
  if (!res.ok) return null;
  const data = await res.json();
  return { id: data.id, name: data.name, webViewLink: data.webViewLink ?? null };
}

/**
 * Prejmenovani souboru nebo slozky na Disku (zadani 5. 9. 2026 - prejmenovani
 * dvojklikem na nazev). Volajici MUSI predem overit, ze polozka lezi uvnitr
 * korenove slozky firmy (isWithinRoot) - jinak by sel prejmenovat cizi soubor.
 */
export async function renameDriveItem(
  fileId: string,
  name: string,
  token: string,
): Promise<{ id: string; name: string } | null> {
  const res = await fetch(`${DRIVE_API}/files/${fileId}?supportsAllDrives=true&fields=id,name`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    console.error('Drive rename selhal:', res.status, await res.text().catch(() => ''));
    return null;
  }
  const data = await res.json();
  return { id: data.id, name: data.name };
}

/**
 * Zalozi slozku projektu uvnitr slozky firmy (zadani 10. 9. 2026: "ta slozka
 * na disku by se mohla vytvorit automaticky, kdyz se bude zakladat novy
 * projekt a rovnou se sama zapsat").
 *
 * Vraci odkaz na novou slozku, nebo duvod, proc to neslo. NEVYHAZUJE -
 * zalozeni projektu nesmi spadnout kvuli tomu, ze Disk zrovna nespolupracuje;
 * odkaz se pak doplni rucne.
 *
 * POZOR NA PRAVA: servisni ucet portalu musi mit ve slozce firmy pravo
 * Editor. U klientskych slozek byva jen Prohlizejici a Google pak zalozeni
 * odmitne s chybou 403.
 */
export async function vytvorSlozkuProjektu(
  slozkaFirmyUrl: string,
  nazev: string,
): Promise<{ url: string; id: string } | { chyba: string }> {
  const rodicId = extractDriveFolderId(slozkaFirmyUrl);
  if (!rodicId) return { chyba: 'Odkaz na složku firmy nevypadá jako složka na Google Disku.' };

  const cistyNazev = nazev.trim().replace(/[\\/]/g, '-').slice(0, 200);
  if (!cistyNazev) return { chyba: 'Projekt nemá název, podle kterého by se složka pojmenovala.' };

  try {
    const token = await getAccessToken(DRIVE_WRITE_SCOPE);
    if (!token) return { chyba: 'Portál se nedokázal přihlásit ke Google Disku.' };

    /*
     * NEJDŘÍV SE PODÍVÁME, JESTLI UŽ TAM TAKOVÁ SLOŽKA NENÍ (oprava
     * 3. 12. 2026: „stává se, že vytvoří někdy dvě složky").
     *
     * Google Disk na rozdíl od Finderu DVĚ STEJNĚ POJMENOVANÉ SLOŽKY V JEDNÉ
     * SLOŽCE DOVOLÍ - rozlišuje je podle ID, ne podle názvu. Když se tedy
     * zakládací požadavek z jakéhokoliv důvodu provede dvakrát (dvojklik na
     * Založit, zopakování po pomalé odpovědi), vzniknou dvě a na webu Disku
     * to není poznat, protože se obě jmenují stejně. Teprve Disk v Macu, kde
     * dva stejné názvy v jedné složce být nemůžou, přidá tomu druhému místně
     * „ (1)" - a to je ta složka, která je vidět ve Finderu.
     *
     * Proto se tu nejdřív hledá a zakládá se jen to, co opravdu chybí.
     */
    const stejneNazvu = async (): Promise<
      { id: string; webViewLink?: string; createdTime?: string }[] | null
    > => {
      const dotaz = new URLSearchParams({
        q:
          `name = '${cistyNazev.replace(/'/g, "\\'")}' and ` +
          `mimeType = 'application/vnd.google-apps.folder' and ` +
          `'${rodicId}' in parents and trashed = false`,
        fields: 'files(id,webViewLink,createdTime)',
        orderBy: 'createdTime',
        pageSize: '10',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      const odpoved = await fetch(`${DRIVE_API}/files?${dotaz.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!odpoved.ok) return null;
      const nalez = (await odpoved.json()) as {
        files?: { id?: string; webViewLink?: string; createdTime?: string }[];
      };
      return (nalez.files ?? []).filter(
        (f): f is { id: string; webViewLink?: string; createdTime?: string } => Boolean(f.id),
      );
    };

    const odkaz = (f: { id: string; webViewLink?: string }) => ({
      id: f.id,
      url: f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`,
    });

    const uz = await stejneNazvu();
    if (uz && uz.length > 0) return odkaz(uz[0]);
    // Když hledání selže, založí se naslepo jako dřív: přijít kvůli tomu
    // o složku projektu by bylo horší než ji mít dvakrát.

    const res = await fetch(`${DRIVE_API}/files?supportsAllDrives=true&fields=id,webViewLink`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cistyNazev,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [rodicId],
      }),
    });

    if (!res.ok) {
      const stav = res.status;
      console.error('Zalozeni slozky na Disku selhalo:', stav);
      return {
        chyba:
          stav === 403
            ? 'Google Disk založení složky odmítl - servisní účet portálu nemá ve složce firmy právo Editor.'
            : `Google Disk odpověděl chybou ${stav}.`,
      };
    }

    const data = (await res.json()) as { id?: string; webViewLink?: string };
    if (!data.id) return { chyba: 'Google Disk nevrátil ID nové složky.' };
    const nase = data.id;

    /*
     * A JEŠTĚ JEDNOU SE PODÍVÁME. Hledání nahoře chytí opakovaný pokus, ale
     * ne dva SOUBĚŽNÉ: obě volání se podívají, obě nic nenajdou a obě složku
     * založí. Proto se po založení počítá znovu - a když jich je tam víc,
     * platí ta NEJSTARŠÍ a tahle se uklidí do koše.
     *
     * Do koše se smí jen složka, kterou jsme právě sami vyrobili a nikdo do
     * ní nestihl nic dát. Cizí složky se nikdy nemažou - a i tak je to koš,
     * ne nenávratné smazání.
     */
    const po = await stejneNazvu();
    if (po && po.length > 1) {
      const nejstarsi = po[0];
      if (nejstarsi.id !== nase) {
        await fetch(`${DRIVE_API}/files/${nase}?supportsAllDrives=true`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        }).catch(() => undefined);
        console.warn(
          `Složka „${cistyNazev}" vznikla dvakrát naráz; nechávám tu starší a svou dávám do koše.`,
        );
        return odkaz(nejstarsi);
      }
    }

    return odkaz({ id: nase, webViewLink: data.webViewLink });
  } catch (err) {
    console.error('Zalozeni slozky na Disku spadlo:', err);
    return { chyba: 'Složku na Disku se nepodařilo založit.' };
  }
}

/**
 * Prejmenuje slozku projektu podle noveho nazvu projektu (zadani 10. 9. 2026).
 * Stejne jako zalozeni: nikdy nevyhazuje, jen rekne, jestli to vyslo.
 */
export async function prejmenujSlozkuProjektu(slozkaUrl: string, novyNazev: string): Promise<boolean> {
  const id = extractDriveFolderId(slozkaUrl);
  const cistyNazev = novyNazev.trim().replace(/[\\/]/g, '-').slice(0, 200);
  if (!id || !cistyNazev) return false;
  try {
    const token = await getAccessToken(DRIVE_WRITE_SCOPE);
    if (!token) return false;
    return Boolean(await renameDriveItem(id, cistyNazev, token));
  } catch (err) {
    console.error('Prejmenovani slozky na Disku spadlo:', err);
    return false;
  }
}

/**
 * Nahraje hotove PDF do slozky projektu na Google Disku (zadani 9. 9. 2026 -
 * "uloz PDF do projektove slozky na nakonfigurovanem disku").
 *
 * ZAMERNE JE TO "BEST EFFORT" a vraci null misto vyjimky. Servisni ucet je
 * u klientskych slozek nasdileny jako Prohlizejici, takze zapis muze skoncit
 * chybou 403 - a Rodny list se kvuli tomu nesmi nevyrobit. Dokument se vzdy
 * uklada i k nam (viz lib/storage.ts) a odkaz v portalu i v mailu klientovi
 * vede tam, aby nikdy nekoukal na rozbity odkaz. Az bude slozka nasdilena
 * jako Editor, zacne fungovat i kopie na Disku, bez zasahu do kodu.
 *
 * Nahravaji se VYHRADNE vygenerovana PDF - zvukove soubory portal na Disk
 * nikdy nekopiruje ani nepresouva, nahravky uz tam v tuhle chvili jsou.
 */
/**
 * Výsledek nahrání na Disk. Když se nepovede, nese s sebou i důvod - dřív se
 * jen vrátilo null a zapsalo do logu, takže se člověk v portálu nedozvěděl,
 * proč dokument na Disku není (oprava 10. 9. 2026).
 */
export type NahraniNaDisk =
  | { ok: true; id: string; webViewLink: string | null }
  | { ok: false; duvod: string };

export async function uploadPdfToDriveFolder(
  folderUrl: string,
  fileName: string,
  bytes: Buffer,
): Promise<NahraniNaDisk> {
  const folderId = extractDriveFolderId(folderUrl);
  if (!folderId) {
    return { ok: false, duvod: 'Odkaz na složku není odkaz na Google Disk.' };
  }

  const token = await getAccessToken(DRIVE_WRITE_SCOPE);
  if (!token) {
    return { ok: false, duvod: 'Portál se nepřihlásil ke Google Disku (chybí nebo neplatí servisní účet).' };
  }

  try {
    const boundary = `mediaspace-${Date.now()}`;
    const metadata = JSON.stringify({ name: fileName, parents: [folderId], mimeType: 'application/pdf' });
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
          `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
        'utf-8',
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8'),
    ]);

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
        cache: 'no-store',
      },
    );

    if (!res.ok) {
      const telo = await res.text().catch(() => '');
      console.error('Google Drive: nahrani PDF selhalo', res.status, telo);
      return { ok: false, duvod: popisChybyDisku(res.status, telo) };
    }

    const data = (await res.json()) as { id?: string; webViewLink?: string };
    if (!data.id) return { ok: false, duvod: 'Disk soubor přijal, ale nevrátil jeho ID.' };
    return { ok: true, id: data.id, webViewLink: data.webViewLink ?? null };
  } catch (err) {
    console.error('Google Drive: nahrani PDF selhalo:', err);
    return { ok: false, duvod: 'Disk neodpověděl.' };
  }
}

/**
 * DOKUMENT, DO KTERÉHO SE DÁ PSÁT (zadání 26. 9. 2026: „ukládalo by se to do
 * editovatelného dokumentu na disku ve složce projektu").
 *
 * Ze souboru Wordu se na Disku udělá běžný dokument Google - otevře se
 * v prohlížeči a rovnou se do něj píše. Proto ne PDF: rodný list se čte,
 * natáčecí text se píše. Portál do hotového dokumentu nesahá; kdo potřebuje
 * nový, vyrobí si ho znovu a vznikne DALŠÍ soubor - přepsat rozepsaný text
 * by byla škoda.
 *
 * PROČ .DOCX A NE HTML (30. 9. 2026: „na disk se nepropisuje ten dokument
 * z výstupů... nic"). Do teď se nahrávalo totéž HTML, které se ukazuje
 * v náhledu, a Disk si z něj měl dokument udělat sám. Dvakrát po sobě z toho
 * vznikl PRÁZDNÝ dokument bez názvu: nahrání prošlo, Disk vrátil ID a soubor
 * ležel ve správné složce - jen se nepřevedl obsah, a protože si převod
 * pojmenovává dokument podle toho, co z podkladu vyčte, zůstal i bez názvu.
 * Navenek to vypadalo, že se všechno povedlo. Převod z .docx je proti tomu
 * cesta, kterou Disk umí nejlíp - je to formát Wordu, ne odhadování, co která
 * značka v HTML znamená.
 *
 * I tak se to nespoléhá na jediný dotaz:
 *   1. Soubor se nahraje rovnou s cílovým typem dokumentu Google.
 *   2. PORTÁL SI OVĚŘÍ, ŽE V DOKUMENTU OPRAVDU NĚCO JE - vytáhne si z něj
 *      čistý text. Prázdný dokument se smaže, aby na Disku nezůstal zmetek.
 *   3. Když převod neproběhl, zkusí se objížďka: soubor se uloží tak, jak je,
 *      a teprve jeho KOPIE se udělá dokumentem. Je to jiná cesta v Disku než
 *      převod při nahrání. Pomocný soubor se pak smaže.
 *   4. Název se nastaví ještě jednou, protože si ho převod přepisuje.
 *
 * Když neprojde ani jedna cesta, vrátí se chyba - lepší než tiše uložit
 * prázdný list a zjistit to až v natáčecí den.
 */
const TYP_DOKUMENTU = 'application/vnd.google-apps.document';

/** Kolik znaků v dokumentu už bereme jako „něco tam je". */
const MIN_ZNAKU_DOKUMENTU = 20;

const TYP_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function vytvorDokumentZDocx(
  folderUrl: string,
  nazev: string,
  docx: Buffer,
): Promise<NahraniNaDisk> {
  const folderId = extractDriveFolderId(folderUrl);
  if (!folderId) {
    return { ok: false, duvod: 'Odkaz na složku není odkaz na Google Disk.' };
  }

  const token = await getAccessToken(DRIVE_WRITE_SCOPE);
  if (!token) {
    return { ok: false, duvod: 'Portál se nepřihlásil ke Google Disku (chybí nebo neplatí servisní účet).' };
  }

  // 1. + 2. Převod při nahrání a kontrola, že z něj něco je.
  const prvni = await nahrajProDokument(token, folderId, nazev, docx, TYP_DOKUMENTU);
  if (!prvni.ok) return prvni;

  if (await maObsah(prvni.id, token)) {
    await renameDriveItem(prvni.id, nazev, token);
    return { ok: true, id: prvni.id, webViewLink: odkazNaDokument(prvni.id, prvni.webViewLink) };
  }

  console.error(
    `Google Drive: prevod na dokument nechal ${prvni.id} prazdny, zkousim pres kopii.`,
  );
  await smazNaDisku(prvni.id, token);

  // 3. Objížďka přes kopii.
  const pomocny = await nahrajProDokument(token, folderId, `${nazev} (podklad)`, docx, null);
  if (!pomocny.ok) return pomocny;

  const kopie = await zkopirujJakoDokument(pomocny.id, nazev, folderId, token);
  await smazNaDisku(pomocny.id, token);
  if (!kopie) {
    return { ok: false, duvod: 'Disk dokument z natáčecího textu nevyrobil. Zkuste to prosím znovu.' };
  }

  if (!(await maObsah(kopie.id, token))) {
    console.error(`Google Drive: ani kopie ${kopie.id} nema obsah, mazu ji.`);
    await smazNaDisku(kopie.id, token);
    return {
      ok: false,
      duvod: 'Disk natáčecí text nepřevedl na dokument - zůstal by prázdný. Zkuste to prosím znovu.',
    };
  }

  await renameDriveItem(kopie.id, nazev, token);
  return { ok: true, id: kopie.id, webViewLink: odkazNaDokument(kopie.id, kopie.webViewLink) };
}

function odkazNaDokument(id: string, webViewLink: string | null): string {
  return webViewLink ?? `https://docs.google.com/document/d/${id}/edit`;
}

/**
 * Nahraje soubor Wordu do složky. `cilovyTyp` je typ, na který se má převést -
 * když je `null`, uloží se soubor tak, jak je (podklad pro kopii).
 */
async function nahrajProDokument(
  token: string,
  folderId: string,
  nazev: string,
  data: Buffer,
  cilovyTyp: string | null,
): Promise<{ ok: true; id: string; webViewLink: string | null } | { ok: false; duvod: string }> {
  try {
    const boundary = `mediaspace-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const metadata = JSON.stringify({
      name: nazev,
      parents: [folderId],
      ...(cilovyTyp ? { mimeType: cilovyTyp } : {}),
    });
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
          `--${boundary}\r\nContent-Type: ${TYP_DOCX}\r\n\r\n`,
        'utf-8',
      ),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8'),
    ]);

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: new Uint8Array(body),
        cache: 'no-store',
      },
    );

    if (!res.ok) {
      const telo = await res.text().catch(() => '');
      console.error('Google Drive: vytvoreni dokumentu selhalo', res.status, telo);
      return { ok: false, duvod: popisChybyDisku(res.status, telo) };
    }

    const odpoved = (await res.json()) as { id?: string; webViewLink?: string };
    if (!odpoved.id) return { ok: false, duvod: 'Disk dokument přijal, ale nevrátil jeho ID.' };
    return { ok: true, id: odpoved.id, webViewLink: odpoved.webViewLink ?? null };
  } catch (err) {
    console.error('Google Drive: vytvoreni dokumentu spadlo:', err);
    return { ok: false, duvod: 'Disk neodpověděl.' };
  }
}

/**
 * Je v dokumentu opravdu text? Ptá se Disku na jeho podobu v čistém textu -
 * je to nejlevnější způsob, jak poznat prázdný dokument. Když se export
 * nepovede, bereme to jako „obsah je": radši nechat dokument stát než smazat
 * hotovou práci kvůli výpadku jednoho dotazu.
 */
async function maObsah(fileId: string, token: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=text/plain&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
    );
    if (!res.ok) {
      console.error('Google Drive: export dokumentu selhal', res.status);
      return true;
    }
    const text = await res.text();
    return text.replace(/[\s﻿ ]+/g, '').length >= MIN_ZNAKU_DOKUMENTU;
  } catch (err) {
    console.error('Google Drive: export dokumentu spadl:', err);
    return true;
  }
}

/** Kopie souboru rovnou jako dokument Google - druhá cesta, jak z HTML udělat dokument. */
async function zkopirujJakoDokument(
  fileId: string,
  nazev: string,
  folderId: string,
  token: string,
): Promise<{ id: string; webViewLink: string | null } | null> {
  try {
    const res = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/copy?supportsAllDrives=true&fields=id,webViewLink`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nazev, parents: [folderId], mimeType: TYP_DOKUMENTU }),
        cache: 'no-store',
      },
    );
    if (!res.ok) {
      console.error('Google Drive: kopie na dokument selhala', res.status, await res.text().catch(() => ''));
      return null;
    }
    const data = (await res.json()) as { id?: string; webViewLink?: string };
    return data.id ? { id: data.id, webViewLink: data.webViewLink ?? null } : null;
  } catch (err) {
    console.error('Google Drive: kopie na dokument spadla:', err);
    return null;
  }
}

/** Smaže soubor, který portál sám před chvílí vyrobil. Chyba se jen zaloguje. */
async function smazNaDisku(fileId: string, token: string): Promise<void> {
  try {
    const res = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
    );
    if (!res.ok) console.error('Google Drive: uklid souboru selhal', fileId, res.status);
  } catch (err) {
    console.error('Google Drive: uklid souboru spadl:', err);
  }
}

/** Srozumitelný důvod místo holého čísla stavu. */
function popisChybyDisku(status: number, telo: string): string {
  if (status === 403) {
    // storageQuotaExceeded od servisniho uctu NEZNAMENA plnou slozku.
    // Servisni ucet nema zadne vlastni misto na Disku, a soubor vlozeny do
    // bezne slozky (v Muj disk nekoho z lidi) by patril jemu - takze ho
    // Google odmitne. Na sdilenem disku soubory patri disku, ne tomu, kdo je
    // nahral, a projde to. Druha cesta je delegace (GOOGLE_IMPERSONATE_EMAIL).
    if (telo.includes('storageQuota')) {
      return (
        'Složka není na sdíleném disku. Servisní účet portálu nemá vlastní místo na Disku, ' +
        'takže do osobní složky soubor uložit nemůže — přesuňte složku na sdílený disk, ' +
        'nebo nastavte GOOGLE_IMPERSONATE_EMAIL na účet z našeho Google Workspace ' +
        '(adresa na vlastní doméně, ne @gmail.com) a v Google konzoli mu povolte delegaci.'
      );
    }
    return 'Servisní účet portálu nemá do té složky právo zápisu.';
  }
  if (status === 404) return 'Složka na Disku neexistuje nebo k ní portál nevidí.';
  if (status === 401) return 'Přihlášení portálu ke Google Disku vypršelo.';
  return `Disk odmítl soubor (chyba ${status}).`;
}

/**
 * Přesune soubor na Disku do koše. Používá se při mazání verze Rodného listu -
 * záměrně koš, a ne trvalé smazání, aby šlo omylem smazaný dokument vrátit.
 */
export async function presunDoKoseNaDisku(fileId: string): Promise<boolean> {
  const token = await getAccessToken(DRIVE_WRITE_SCOPE);
  if (!token) return false;
  try {
    const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error('Google Drive: presun do kose selhal', res.status, await res.text().catch(() => ''));
      return false;
    }
    return true;
  } catch (err) {
    console.error('Google Drive: presun do kose selhal:', err);
    return false;
  }
}

/**
 * Nahraje libovolný soubor do složky na Disku - i velký (zadání 22. 9. 2026:
 * „když přijde objednávka audioknihy a někdo vloží PDF, tak se sice udělá
 * nová složka, ale PDF se tam neuloží").
 *
 * Jde přes „resumable" nahrávání: obyčejné multipart má u Disku strop 5 MB
 * a naskenované rukopisy mají klidně stovky MB. Nikdy nevyhazuje.
 */
export async function nahrajSouborDoSlozky(
  folderId: string,
  nazev: string,
  bytes: Buffer,
  mime = 'application/octet-stream',
): Promise<NahraniNaDisk> {
  const token = await getAccessToken(DRIVE_WRITE_SCOPE);
  if (!token) return { ok: false, duvod: 'Portál se nepřihlásil ke Google Disku.' };
  try {
    const start = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mime,
          'X-Upload-Content-Length': String(bytes.length),
        },
        body: JSON.stringify({ name: nazev, parents: [folderId] }),
        cache: 'no-store',
      },
    );
    const adresa = start.headers.get('location');
    if (!start.ok || !adresa) {
      const telo = await start.text().catch(() => '');
      console.error('Google Drive: zahajeni nahravani selhalo', start.status, telo);
      return { ok: false, duvod: popisChybyDisku(start.status, telo) };
    }
    const res = await fetch(adresa, {
      method: 'PUT',
      headers: { 'Content-Type': mime },
      // Uint8Array, ne Buffer - Buffer typy fetch na Vercelu neberou (build 22. 9. 2026).
      body: new Uint8Array(bytes),
      cache: 'no-store',
    });
    if (!res.ok) {
      const telo = await res.text().catch(() => '');
      console.error('Google Drive: nahrani souboru selhalo', res.status, telo);
      return { ok: false, duvod: popisChybyDisku(res.status, telo) };
    }
    const data = (await res.json()) as { id?: string; webViewLink?: string };
    if (!data.id) return { ok: false, duvod: 'Disk soubor přijal, ale nevrátil jeho ID.' };
    return { ok: true, id: data.id, webViewLink: data.webViewLink ?? null };
  } catch (err) {
    console.error('Google Drive: nahrani souboru spadlo:', err);
    return { ok: false, duvod: 'Disk neodpověděl.' };
  }
}

/**
 * PŘEPSÁNÍ OBSAHU UŽ EXISTUJÍCÍHO SOUBORU (zadání 14. 10. 2026 - tagy
 * finálních nahrávek).
 *
 * Soubor si nechává SVÉ ID, jméno i odkaz - mění se jen obsah. To je důležité:
 * na stopy ukazuje AudioTagger, odkazy v mailech i to, co má klient otevřené.
 * Nahrát vedle a staré smazat by všechny ty odkazy utrhlo.
 *
 * Google si předchozí podobu drží ve verzích souboru, takže se dá na Disku
 * vrátit zpátky.
 */
export async function prepisObsahSouboru(
  fileId: string,
  bytes: Buffer,
  mime = 'application/octet-stream',
): Promise<{ ok: true } | { ok: false; duvod: string }> {
  const token = await getAccessToken(DRIVE_WRITE_SCOPE);
  if (!token) return { ok: false, duvod: 'Portál se nepřihlásil ke Google Disku.' };
  try {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true&keepRevisionForever=false`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': mime },
        // Uint8Array, ne Buffer - viz nahrajSouborDoSlozky.
        body: new Uint8Array(bytes),
        cache: 'no-store',
      },
    );
    if (!res.ok) {
      const telo = await res.text().catch(() => '');
      console.error('Google Drive: prepsani obsahu souboru selhalo', res.status, telo);
      return { ok: false, duvod: popisChybyDisku(res.status, telo) };
    }
    return { ok: true };
  } catch (err) {
    console.error('Google Drive: prepsani obsahu souboru spadlo:', err);
    return { ok: false, duvod: 'Disk neodpověděl.' };
  }
}

/** Obsah souboru z Disku do paměti. Velké soubory sem netahat po desítkách. */
export async function stahniSoubor(
  fileId: string,
): Promise<{ ok: true; bytes: Buffer } | { ok: false; duvod: string }> {
  const token = await getAccessToken(DRIVE_WRITE_SCOPE);
  if (!token) return { ok: false, duvod: 'Portál se nepřihlásil ke Google Disku.' };
  try {
    const res = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
    );
    if (!res.ok) {
      const telo = await res.text().catch(() => '');
      console.error('Google Drive: stazeni souboru selhalo', res.status, telo);
      return { ok: false, duvod: popisChybyDisku(res.status, telo) };
    }
    return { ok: true, bytes: Buffer.from(await res.arrayBuffer()) };
  } catch (err) {
    console.error('Google Drive: stazeni souboru spadlo:', err);
    return { ok: false, duvod: 'Disk neodpověděl.' };
  }
}

/** Soubor na Disku pro zálohu textů (viz lib/zalohaTextuServer.ts). */
export type SouborNaDisku = {
  id: string;
  name: string;
  parents: string[];
  md5Checksum: string | null;
  createdTime: string;
};

/** Hledání souborů na všech discích, které portál vidí. Nikdy nevyhazuje. */
export async function hledejNaDisku(q: string, token: string, maxStran = 20): Promise<SouborNaDisku[]> {
  const vysledek: SouborNaDisku[] = [];
  let stranka: string | undefined;
  for (let i = 0; i < maxStran; i++) {
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name,parents,md5Checksum,createdTime)',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      corpora: 'allDrives',
    });
    if (stranka) params.set('pageToken', stranka);
    const res = await fetch(`${DRIVE_API}/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error('Drive hledani selhalo:', res.status, await res.text().catch(() => ''));
      break;
    }
    const data = (await res.json()) as { nextPageToken?: string; files?: any[] };
    for (const f of data.files ?? []) {
      vysledek.push({
        id: f.id,
        name: f.name,
        parents: f.parents ?? [],
        md5Checksum: f.md5Checksum ?? null,
        createdTime: f.createdTime,
      });
    }
    stranka = data.nextPageToken;
    if (!stranka) break;
  }
  return vysledek;
}

/** Rodiče složky (pro kontrolu, jestli soubor leží v projektu). */
export async function rodiceNaDisku(id: string, token: string): Promise<string[]> {
  try {
    const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=parents&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { parents?: string[] };
    return data.parents ?? [];
  } catch {
    return [];
  }
}

/** Kopie souboru na Disku do jiné složky. Nikdy nevyhazuje. */
export async function zkopirujNaDisku(
  id: string,
  doSlozky: string,
  nazev: string,
  token: string,
): Promise<{ ok: true; id: string } | { ok: false; duvod: string }> {
  try {
    const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}/copy?supportsAllDrives=true&fields=id`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nazev, parents: [doSlozky] }),
      cache: 'no-store',
    });
    if (!res.ok) {
      const telo = await res.text().catch(() => '');
      return { ok: false, duvod: popisChybyDisku(res.status, telo) };
    }
    const data = (await res.json()) as { id?: string };
    return data.id ? { ok: true, id: data.id } : { ok: false, duvod: 'Disk nevrátil ID kopie.' };
  } catch {
    return { ok: false, duvod: 'Disk neodpověděl.' };
  }
}
