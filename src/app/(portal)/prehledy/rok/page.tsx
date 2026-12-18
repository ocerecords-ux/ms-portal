import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { smiNaStranku } from '@/lib/pristupyServer';
import { nactiPrehledRoku, type RadekProjektu, type Znacka } from '@/lib/rokPrehledServer';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit, prelozitS, type Jazyk } from '@/lib/jazyk';

/**
 * ROK V ČÍSLECH (zadání 18. 12. 2026: „potřebuju udělat přehled na konec roku
 * na poradu o tom, kolik jsme udělali audioknih a kolik reklam").
 *
 * Nahoře přepínač roků, pod ním tři dlaždice - audioknihy, reklamy, celkem -
 * a u každé loňské číslo s rozdílem. Pod tím ZNAČKY (zadání téhož dne:
 * „potřebuju ukázat a vyjmenovat hlavně velké značky"), protože na poradě se
 * čtou jména, ne součty. Úplný výpis zakázek je schovaný pod rozbalovátkem,
 * ať se dá číslo doložit, ale neleze na plátno.
 *
 * Co je reklama a co kniha, se pozná z názvu zakázky - viz
 * lib/reklamaPodleNazvu.ts; u každé reklamy je vidět slovo, které rozhodlo.
 *
 * Žádné peníze: pouští se na plátno, kde sedí celý tým.
 */
export const dynamic = 'force-dynamic';

/** Kolik roků se nabídne v přepínači. */
const ROKU_V_LISTE = 6;

function Dlazdice({
  nazev,
  hodnota,
  minuly,
  rokMinuly,
  jazyk,
}: {
  nazev: string;
  hodnota: number;
  minuly: number;
  rokMinuly: number;
  jazyk: Jazyk;
}) {
  const rozdil = hodnota - minuly;
  const trida = rozdil > 0 ? 'text-status-done' : rozdil < 0 ? 'text-danger' : 'text-muted';
  return (
    <div className="bg-surface border border-line rounded-card shadow-sm p-5 flex flex-col gap-1 min-w-0">
      <span className="text-xs font-heading font-semibold uppercase tracking-wide text-muted">{nazev}</span>
      <span className="font-display text-4xl text-ink tabular-nums">{hodnota}</span>
      <span className="text-sm font-body text-muted tabular-nums">
        {prelozitS(jazyk, 'rokPrehled.minulyRok', { rok: rokMinuly, pocet: minuly })}{' '}
        {rozdil !== 0 && (
          <span className={trida}>
            ({rozdil > 0 ? '+' : '−'}
            {Math.abs(rozdil)})
          </span>
        )}
      </span>
    </div>
  );
}

/** Jména firem - to, co se na poradě čte nahlas. */
function Znacky({ nadpis, znacky, jazyk }: { nadpis: string; znacky: Znacka[]; jazyk: Jazyk }) {
  return (
    <section className="bg-surface border border-line rounded-card shadow-sm p-5 flex flex-col gap-3 min-w-0">
      <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">{nadpis}</h2>
      {znacky.length === 0 ? (
        <p className="text-sm text-muted m-0">{prelozit(jazyk, 'rokPrehled.nicTady')}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {znacky.map((z) => (
            <span
              key={z.nazev || 'bez-firmy'}
              className="inline-flex items-baseline gap-2 px-3 py-1.5 rounded-full bg-field border border-line"
            >
              <span className="text-ink font-heading font-semibold">
                {z.nazev || prelozit(jazyk, 'rokPrehled.bezFirmy')}
              </span>
              <span className="text-muted tabular-nums text-sm">{z.pocet}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** Úplný výpis zakázek pod rozbalovátkem. */
function Vypis({ nadpis, radky }: { nadpis: string; radky: RadekProjektu[] }) {
  if (radky.length === 0) return null;
  return (
    <details className="bg-surface border border-line rounded-card shadow-sm p-5 min-w-0">
      <summary className="font-heading font-semibold text-sm text-muted uppercase tracking-wide cursor-pointer">
        {nadpis}
      </summary>
      <div className="flex flex-col divide-y divide-line mt-3">
        {radky.map((r, i) => (
          <span key={`${r.nazev}-${i}`} className="flex justify-between gap-3 py-1.5">
            <span className="text-ink min-w-0 truncate">
              {r.nazev}
              {r.znacka && <span className="text-muted"> · {r.znacka}</span>}
            </span>
            {r.slovo && <span className="text-muted text-sm whitespace-nowrap">{r.slovo}</span>}
          </span>
        ))}
      </div>
    </details>
  );
}

export default async function RokPage({ searchParams }: { searchParams?: { rok?: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect('/login');
  if (!(await smiNaStranku({ id: session.user.id, role: session.user.role }, '/prehledy/rok'))) {
    redirect('/projekty');
  }

  const jazyk = nactiJazyk();
  const zadany = Number(searchParams?.rok);
  const rok = Number.isInteger(zadany) && zadany > 2000 && zadany < 2100 ? zadany : new Date().getUTCFullYear();

  const data = await nactiPrehledRoku(rok);
  const nabidka = data.roky.slice(0, ROKU_V_LISTE);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2 flex-wrap">
        {nabidka.map((r) => (
          <Link
            key={r}
            href={`/prehledy/rok?rok=${r}`}
            className={`px-3 py-1.5 rounded-full text-sm font-heading font-semibold no-underline border ${
              r === rok
                ? 'bg-accent text-onAccent border-accent'
                : 'bg-surface text-ink border-line hover:border-accent'
            }`}
          >
            {r}
          </Link>
        ))}
        <span className="text-sm font-body text-muted">{prelozit(jazyk, 'rokPrehled.podleZahajeni')}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Dlazdice
          nazev={prelozit(jazyk, 'rokPrehled.audioknihy')}
          hodnota={data.vybrany.audioknihy}
          minuly={data.predchozi.audioknihy}
          rokMinuly={data.predchozi.rok}
          jazyk={jazyk}
        />
        <Dlazdice
          nazev={prelozit(jazyk, 'rokPrehled.reklamy')}
          hodnota={data.vybrany.reklamy}
          minuly={data.predchozi.reklamy}
          rokMinuly={data.predchozi.rok}
          jazyk={jazyk}
        />
        <Dlazdice
          nazev={prelozit(jazyk, 'rokPrehled.celkem')}
          hodnota={data.vybrany.celkem}
          minuly={data.predchozi.celkem}
          rokMinuly={data.predchozi.rok}
          jazyk={jazyk}
        />
      </div>

      <Znacky nadpis={prelozit(jazyk, 'rokPrehled.znackyReklam')} znacky={data.vybrany.znackyReklam} jazyk={jazyk} />
      <Znacky nadpis={prelozit(jazyk, 'rokPrehled.znackyKnih')} znacky={data.vybrany.znackyKnih} jazyk={jazyk} />

      <Vypis
        nadpis={prelozitS(jazyk, 'rokPrehled.vypisReklam', { pocet: data.vybrany.reklamy })}
        radky={data.vybrany.seznamReklam}
      />
      <Vypis
        nadpis={prelozitS(jazyk, 'rokPrehled.vypisKnih', { pocet: data.vybrany.audioknihy })}
        radky={data.vybrany.seznamKnih}
      />

      {data.bezData > 0 && (
        <p className="text-sm font-body text-muted m-0">
          {prelozitS(jazyk, 'rokPrehled.bezData', { pocet: data.bezData })}
        </p>
      )}
    </div>
  );
}
