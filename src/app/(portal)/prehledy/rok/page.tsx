import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { smiNaStranku } from '@/lib/pristupyServer';
import { nactiPrehledRoku, type RozpadTypu } from '@/lib/rokPrehledServer';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit, prelozitS, type Jazyk } from '@/lib/jazyk';

/**
 * ROK V ČÍSLECH (zadání 18. 12. 2026: „potřebuju udělat přehled na konec roku
 * na poradu o tom, kolik jsme udělali audioknih a kolik reklam").
 *
 * Nahoře přepínač roků, pod ním tři dlaždice - audioknihy, reklamy, celkem -
 * a u každé loňské číslo s rozdílem. Dole rozpad po typech projektu z ceníku,
 * ať je vidět, z čeho se to velké číslo skládá.
 *
 * Počítá se podle DATA ZAHÁJENÍ projektu a rozdělení na audioknihu a reklamu
 * dělá stejné pravidlo jako zbytek portálu - obojí je vysvětlené
 * v lib/rokPrehledServer.ts.
 *
 * Žádné peníze: tenhle přehled se pouští na plátno na poradě, kde sedí celý
 * tým. Obrat a zisk mají vlastní záložku jen pro Žůžo-labůžo.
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

function Rozpad({
  nadpis,
  radky,
  jazyk,
}: {
  nadpis: string;
  radky: RozpadTypu[];
  jazyk: Jazyk;
}) {
  return (
    <section className="bg-surface border border-line rounded-card shadow-sm p-5 flex flex-col gap-3 min-w-0">
      <h2 className="font-heading font-semibold text-sm text-muted uppercase tracking-wide m-0">{nadpis}</h2>
      {radky.length === 0 ? (
        <p className="text-sm text-muted m-0">{prelozit(jazyk, 'rokPrehled.nicTady')}</p>
      ) : (
        <div className="flex flex-col divide-y divide-line">
          {radky.map((r) => (
            <span key={r.typ || 'bez-typu'} className="flex justify-between gap-3 py-1.5">
              <span className="text-ink truncate">{r.typ || prelozit(jazyk, 'rokPrehled.bezTypu')}</span>
              <span className="text-ink tabular-nums whitespace-nowrap">{r.pocet}</span>
            </span>
          ))}
        </div>
      )}
    </section>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <Rozpad nadpis={prelozit(jazyk, 'rokPrehled.audioknihyPoTypech')} radky={data.vybrany.typyAudioknih} jazyk={jazyk} />
        <Rozpad nadpis={prelozit(jazyk, 'rokPrehled.reklamyPoTypech')} radky={data.vybrany.typyReklam} jazyk={jazyk} />
      </div>

      {data.bezData > 0 && (
        <p className="text-sm font-body text-muted m-0">
          {prelozitS(jazyk, 'rokPrehled.bezData', { pocet: data.bezData })}
        </p>
      )}
    </div>
  );
}
