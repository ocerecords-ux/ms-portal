import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { nactiJazyk } from '@/lib/jazykServer';
import { nactiObsazeni } from '@/lib/obsazeniNabidkyServer';
import { Obsazeni } from '@/app/nabidka/[token]/Obsazeni';

/**
 * HLASY K PŘEPOSLÁNÍ (zadání 6. 12. 2026: „ještě by tam měla být možnost to
 * poslat na klienta. Tzn. když toto pošlu na klienta (agentura), tak on to
 * může zkopírovat a poslat přímo na klienta. Jde mi o ty hlasy jen").
 *
 * TOTÉŽ CO CASTING NA NABÍDCE, JEN BEZ VŠEHO OSTATNÍHO. Žádné ceny, žádný
 * dodavatel a odběratel, žádné číslo nabídky, nic ke schválení - agentura
 * tenhle odkaz posílá dál a nesmí s ním ze svého vztahu s klientem odejít
 * nic, co do něj nepatří.
 *
 * VLASTNÍ TOKEN, ne ten od nabídky (viz `hlasyToken` ve schématu). Kdyby to
 * byl týž, dal by se z něj složit odkaz na nabídku s cenami.
 *
 * Nabídka se hledá VÝHRADNĚ podle tokenu - z adresy se nikam nepropisuje
 * žádné ID.
 */
export const dynamic = 'force-dynamic';

export default async function HlasyProKlientaPage({ params }: { params: { token: string } }) {
  const jazyk = nactiJazyk();
  const en = jazyk === 'en';

  const offer = await prisma.offer.findUnique({
    where: { hlasyToken: params.token },
    select: { id: true, projectName: true, subject: true },
  });
  if (!offer) notFound();

  const obsazeni = await nactiObsazeni(offer.id);
  if (obsazeni.length === 0) notFound();

  /*
   * Název projektu, ne předmět nabídky. Předmět bývá „Výroba rádiového spotu
   * ČPZP - rádio 2027, 3 hlasy" a to už je kus obchodu; název projektu je
   * to, pod čím kampaň zná i klient agentury.
   */
  const nadpis = offer.projectName?.trim() || offer.subject?.trim() || '';

  return (
    <main className="min-h-screen bg-paper">
      <header className="bg-gradient-to-b from-brand-purple to-brand-purpleDeep px-6 sm:px-10 py-6 flex items-center gap-3 sm:gap-4">
        <span className="font-body text-brand-green font-semibold text-2xl sm:text-3xl">Mediaspace</span>
        <span className="w-px h-8 sm:h-10 bg-white/40" aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mediaspace-logo.gif" alt="Mediaspace" className="h-12 sm:h-14 w-auto" />
      </header>

      <div className="mx-auto max-w-2xl px-6 sm:px-10 py-8 sm:py-12 flex flex-col gap-6">
        <div>
          <p className="text-xs font-heading text-muted uppercase tracking-wide m-0">
            {en ? 'Voice casting' : 'Výběr hlasů'}
          </p>
          {nadpis && <h1 className="font-display text-3xl sm:text-4xl text-ink m-0 mt-1">{nadpis}</h1>}
        </div>

        <Obsazeni
          /* Token sem jde jen proto, že ho komponenta má v propsech; v režimu
             `jenPoslech` se z téhle stránky nikam nezapisuje. */
          token={params.token}
          role={obsazeni}
          jazyk={jazyk}
          lzeVybirat={false}
          rozhodnutoAt={null}
          bezVyberu={false}
          jenPoslech
        />
      </div>
    </main>
  );
}
