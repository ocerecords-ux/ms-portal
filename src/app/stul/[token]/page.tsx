import { panelPodleTokenu } from '@/lib/akcePanelServer';
import { prelozit, prelozitS } from '@/lib/jazyk';
import { nactiJazyk } from '@/lib/jazykServer';
import { PanelTlacitek } from './PanelTlacitek';

/**
 * PANEL U STOLU (zadání 29. 11. 2026: „jednoduchá tlačítka na iPad, který
 * bude stát u jídla a pití a když něco dojde, tak to může libovolný člověk
 * zmáčknout a dojde to vybraným osobám z týmu").
 *
 * Otevřená stránka z náhodného odkazu, bez přihlašování - iPad u stolu
 * nikdo nelustruje a host, který mačká „došlo pivo", účet v portálu nemá.
 * Adresa je krátká (/stul/<token>), ať se dá naťukat i ručně.
 *
 * MIMO `JazykProvider` (pravidlo 8, dávka 7av): stránka leží mimo skupinu
 * (portal), takže si jazyk bere z cookie a tlačítkům ho podává propem.
 */
export const dynamic = 'force-dynamic';

export default async function StrankaPanelu({ params }: { params: { token: string } }) {
  const jazyk = nactiJazyk();
  const t = (klic: string) => prelozit(jazyk, klic);
  const panel = await panelPodleTokenu(params.token);

  if (!panel) {
    return (
      <main className="min-h-screen bg-paper text-ink grid place-items-center p-6">
        <div className="max-w-md text-center">
          <h1 className="font-heading font-bold text-xl mb-2">{t('stul.odkazNadpis')}</h1>
          <p className="font-body text-sm text-muted">{t('stul.odkazText')}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-paper text-ink p-5 sm:p-8">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <header className="text-center">
          <h1 className="font-heading font-bold text-3xl sm:text-4xl m-0">{t('stul.nadpis')}</h1>
          <p className="font-body text-base text-muted m-0 mt-2">
            {prelozitS(jazyk, 'stul.podnadpis', { nazev: panel.nazev })}
          </p>
        </header>

        <PanelTlacitek token={params.token} sekce={panel.sekce} jazyk={jazyk} />
      </div>
    </main>
  );
}
