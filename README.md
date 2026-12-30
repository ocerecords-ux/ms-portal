# MS Portal

Klientský portál Mediaspace (Next.js 14, App Router, TypeScript, Tailwind, Prisma/PostgreSQL).
Veřejný web Mediaspace zůstává na Wixu — tohle je samostatná aplikace pro `www.msportal.cz`.

## Co je hotové (fáze 1, část 1)

- Přihlášení klientů e-mailem/heslem (NextAuth), účty zakládá pouze administrátor (žádná veřejná registrace).
- **Bezpečná izolace dat mezi klienty** — `companyId` se vždy bere ze session na serveru, nikdy z URL/parametrů. Viz `src/app/(portal)/layout.tsx` a každou stránku v `src/app/(portal)/`.
- Design systém odpovídající vzhledu **msportal.cz** (barvy, fonty — viz níže).
- Obrazovka **Moje projekty**.
- Formulář **Objednávka audioknihy** s automatickým výpočtem předběžné ceny (počet normostran × sazba klienta), uložením objednávky, e-mailem členům týmu, kteří mají na kartě uživatele zaškrtnuté „Dostává objednávky", a založením projektu (název, firma/štítek, počet normostran).
- Obrazovka **Nahrávky** — odkaz na Google Drive složku klienta.
- **Administrace** (`/admin`, jen pro účty s rolí ADMIN) — zakládání a úprava klientů (název, sazba za normostranu, Caflou štítek, odkaz na Drive složku) a zakládání přihlašovacích účtů klientům. Odkaz na ni najdete po přihlášení jako admin v menu vpravo nahoře.

## Co ještě chybí (další kroky)

- Ověření přesné specifikace Caflou API (endpoint, pole, autentizace) — `src/lib/caflou.ts` má připravenou strukturu, ale tvar požadavku je potřeba doladit s reálným API klíčem.
- Import už existujících projektů z Caflou (podle štítku klienta) do sekce Projekty — teď se tam objevují jen projekty založené přes portál.

## Design systém

Vytaženo přímo z živého webu msportal.cz (Wix), aby portál vizuálně navazoval:

| Token | Hodnota | Použití |
|---|---|---|
| `brand.purple` | `#7B55FF` | hlavní pozadí, hlavička |
| `brand.green` | `#1FDF67` | akcent, nadpisy, odkazy, tlačítka |
| Nadpisy / navigace | Inter (bold/semibold) | náhrada za Helvetica Neue z Wixu |
| Nadpisy formulářů | Jost | náhrada za Futura z Wixu |
| Popisky / běžný text | Poppins | náhrada za Avenir z Wixu |

Vše je nastavené v `tailwind.config.ts` a `src/app/layout.tsx` (Google Fonts přes `next/font`).

## Nasazení bez terminálu (doporučený postup pro spuštění na www.msportal.cz)

Build (`npm run build`) je nastavený tak, že si při každém nasazení sám spustí databázové migrace i počáteční data (`prisma migrate deploy` + seed) — po nahrání kódu tedy není potřeba nic spouštět z příkazové řádky.

1. **GitHub** — založte si účet na github.com (zdarma), vytvořte nový repozitář (např. `ms-portal`) a nahrajte do něj obsah složky `web/` (na stránce repozitáře jde použít "uploading an existing file" — přetažením souborů v prohlížeči, terminál není potřeba).
2. **Supabase** — účet na supabase.com (zdarma tarif stačí), založte nový projekt → v nastavení projektu (Project Settings → Database) zkopírujte "Connection string" → to je váš `DATABASE_URL`.
3. **Vercel** — účet na vercel.com, "Add New Project" → import repozitáře z GitHubu → v "Environment Variables" vyplňte hodnoty z `.env.example` (`DATABASE_URL` ze Supabase, `NEXTAUTH_SECRET` — cokoliv náhodného a dlouhého, `NEXTAUTH_URL=https://www.msportal.cz`, a dále S3/SMTP/Caflou údaje) → Deploy.
4. **Doména u Active24** — ve Vercelu v projektu otevřete záložku Domains, přidejte `www.msportal.cz`, Vercel vám ukáže konkrétní DNS záznamy (obvykle CNAME) → v administraci Active24 tyto záznamy nastavte místo těch, které teď vedou na Wix. Pozor: tímto krokem přestane být na `msportal.cz` dostupný současný Wix prototyp — nahradí ho ostrá aplikace.
5. Po nasazení se přihlaste jako `admin@mediaspace.cz` / `zmente-toto-heslo` a **hned si heslo změňte** (přes Prisma Studio nebo počkejte na admin obrazovku).

## Spuštění lokálně (alternativa pro vývojáře)

```bash
npm install
cp .env.example .env       # a doplňte hodnoty (viz níže)
npx prisma migrate dev --name init
npm run db:seed            # založí testovací admin + klientský účet
npm run dev
```

Otevřete `http://localhost:3000` — přihlaste se jako `admin@mediaspace.cz` / `zmente-toto-heslo` a v menu vpravo nahoře otevřete **Administrace**, kde zakládáte klienty a jejich účty. Testovací klient `ocerecords@gmail.com` / `zmente-toto-heslo` je založený automaticky (seed).

Pro pokročilejší přímý zásah do databáze (výjimečně) lze použít i `npx prisma studio`.

## Potřebné údaje pro doplnění `.env` / proměnných ve Vercelu

- `DATABASE_URL` — PostgreSQL ze Supabase (viz výše).
- `NEXTAUTH_SECRET` — libovolný náhodný dlouhý řetězec.
- `NEXTAUTH_URL` — `https://www.msportal.cz`.
- `S3_*` — úložiště příloh (AWS S3 nebo Cloudflare R2 — R2 má zdarma tarif).
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` — přihlášení k poště. Viditelná adresa odesílatele je napevno `Mediaspace <mediaspace@msportal.cz>` v `src/lib/email.ts` (`SMTP_FROM` se od 14. 9. 2026 nepoužívá).
- `ORDER_NOTIFICATION_EMAIL` — záložní schránka pro objednávky, když nikdo v týmu nemá zaškrtnuté „Dostává objednávky".
- `CAFLOU_API_BASE_URL` / `CAFLOU_API_KEY` — z vašeho Caflou účtu (Nastavení → API).
- `IMAP_*` — schránka s doklady, viz níže.
- `REVOLUT_API_KEY` — klíč z Revolut API Console (developer.revolut.com/console → API keys → New, použití „Analyse transactions", práva jen Read). Portál s ním každou čtvrthodinu stahuje pohyby na účtech londýnské Ltd a páruje je s fakturami; bez klíče se ta úloha jen přeskočí. K tomu `REVOLUT_PODPISOVY_KLIC` — privátní klíč Ed25519 v PEM. U práv na účty a transakce si Revolut podepisování **vynucuje**, jinak vrací `401 Invalid API key`: dvojice klíčů se vyrobí příkazem `openssl genpkey -algorithm ed25519 -out private.pem && openssl pkey -in private.pem -pubout -out public.pem`, veřejná půlka se nahraje v API Console ke klíči a privátní jde sem. Portál posílá podpis v hlavičkách `Revolut-Api-Signature` i `Api-Signature` (dokumentace a jejich obrazovka se v názvu neshodují). Nepovinné je `REVOLUT_PROSTREDI=sandbox` pro jejich zkušební prostředí.

## Schránka s doklady (Výdaje → Nezařazené)

Faktury herců, za nájem i od dodavatelů chodí na `uctarna@mediaspace.cz`. Portál
se do schránky přihlásí přes IMAP, vytáhne přílohy (PDF a fotky) a z každé udělá
výdaj ve stavu **Nezařazený**. Účetní ho v záložce Nezařazené překontroluje,
doplní kategorii a tlačítkem **Zařadit mezi výdaje** pustí dál. Do součtů a do
záložek Uhrazené / Neuhrazené se počítají jen zařazené doklady.

| Proměnná | K čemu |
|---|---|
| `IMAP_HOST` | server schránky, třeba `imap.forpsi.com` |
| `IMAP_PORT` | obvykle `993` (výchozí); `143` znamená nešifrované spojení |
| `IMAP_USER` | přihlašovací jméno, obvykle celá adresa |
| `IMAP_PASSWORD` | heslo ke schránce |
| `IMAP_FOLDER` | složka, výchozí `INBOX` |
| `IMAP_DNU_ZPETNE` | kolik dnů historie vzít při úplně prvním kole (výchozí 14; `0` = brát až nové zprávy od teď) |

Doporučený postup: **založit zvlášť schránku nebo složku jen pro doklady** (třeba
`doklady@mediaspace.cz`) a do ní nechat z účtárny přeposílat. Portál pak nemusí
mít přístup k celé poště účtárny a nemíchá se mu do dokladů běžná komunikace.

Ze schránky se **nic nemaže ani neoznačuje jako přečtené** — portál si jen pamatuje
nejvyšší přečtené UID zprávy (`PostaStav`). Poprvé se bere jen posledních 14 dnů,
aby se do Výdajů nevysypala celá historie. Schránka se kontroluje vždy při otevření
stránky Výdaje a tlačítkem **Zkontrolovat poštu**; plánovaná úloha zatím není.

Údaje z přílohy (dodavatel, částka, DPH, datum, číslo dokladu) vyčítá stejný model
jako u fotek účtenek (`ANTHROPIC_API_KEY`). Jsou to **návrhy** — u dokladu je vidět,
s jakou jistotou se četlo, a účetní je před zařazením překontroluje.

## Kde to běží

Funkce běží ve **Frankfurtu** (`vercel.json` → `regions: ["fra1"]`), ne ve výchozím
Washingtonu. Databáze (Supabase) je v Evropě a tým taky: než se to přepnulo,
šla každá cesta do databáze přes Atlantik a zpátky. Jeden požadavek chatu tak
trval přes dvě vteřiny, i když samotné dotazy byly rychlé — načítání
konverzace 2,3 s, prázdná route bez databáze 0,7 s (oprava 12. 9. 2026).

Kdyby se databáze někdy stěhovala, patří sem region k ní, ne k lidem: dotazů
je na jeden požadavek několik, zatímco uživatel čeká jen na jednu cestu tam a
zpátky.
