import { prisma } from '@/lib/db';
import { projektPodleTokenu } from '@/lib/preposlechOdkaz';
import { posluchacZCookie } from '@/lib/preposlechPristup';
import { prelozit } from '@/lib/jazyk';
import { nactiJazyk } from '@/lib/jazykServer';
import { FormularPodnetu } from './FormularPodnetu';

/**
 * PODNĚT K AUDIOTAGGERU (zadání 18. 11. 2026). Otevřená stránka z odkazu
 * v poděkování za kontrolní poslech - žádné přihlašování, jen token.
 *
 * Záměrně jedno pole a jedno tlačítko: kdo sem došel, chce napsat větu
 * a jít pryč, ne vyplňovat formulář.
 *
 * MIMO `JazykProvider` (pravidlo 8, dávka 7au): stránka leží mimo skupinu
 * (portal), takže si jazyk bere z cookie a formuláři ho podává propem.
 */
export const dynamic = 'force-dynamic';

export default async function StrankaPodnetu({ params }: { params: { token: string } }) {
  const jazyk = nactiJazyk();
  const t = (klic: string) => prelozit(jazyk, klic);
  const caflouProjectId = await projektPodleTokenu(params.token);

  if (!caflouProjectId) {
    return (
      <main className="min-h-screen bg-paper text-ink grid place-items-center p-6">
        <div className="max-w-md text-center">
          <h1 className="font-heading font-bold text-xl mb-2">{t('podnet.odkazNadpis')}</h1>
          <p className="font-body text-sm text-muted">{t('podnet.odkazText')}</p>
        </div>
      </main>
    );
  }

  const [projekt, ja] = await Promise.all([
    prisma.projectMeta
      .findUnique({ where: { caflouProjectId }, select: { name: true } })
      .catch(() => null),
    posluchacZCookie(caflouProjectId),
  ]);

  return (
    <main className="min-h-screen bg-paper text-ink p-6 grid place-items-center">
      <div className="w-full max-w-lg bg-surface border border-line rounded-card p-6 sm:p-8">
        <h1 className="font-heading font-bold text-xl m-0">{t('podnet.nadpis')}</h1>
        <p className="font-body text-sm text-muted mt-1 mb-5">
          {[projekt?.name, ja?.jmeno || ja?.email].filter(Boolean).join(' · ') ||
            t('podnet.dekujeme')}
        </p>
        <FormularPodnetu token={params.token} znameAdresu={Boolean(ja?.email)} jazyk={jazyk} />
      </div>
    </main>
  );
}
