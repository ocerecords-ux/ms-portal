import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { computeTotals, formatAddress, formatMoney } from '@/lib/doklady';
import { OfferApproval } from './OfferApproval';
import { nactiJazyk } from '@/lib/jazykServer';
import { KresbaIkony } from '@/lib/ikonyTypu';
import { nactiLicenceProjektu } from '@/lib/licenceProjektuServer';
import { nactiObsazeni, zajistiHlasyToken } from '@/lib/obsazeniNabidkyServer';
import { Obsazeni } from './Obsazeni';
import { OdkazNaHlasy } from './OdkazNaHlasy';
import { formatDatum, prelozit, prelozitS, type Jazyk } from '@/lib/jazyk';

// Nabidka pro klienta (zadani 6. 9. 2026). Verejna stranka - klient sem prijde
// z e-mailu odkazem s tokenem a nemusi se prihlasovat. Nabidka se hleda
// VYHRADNE podle tokenu, zadne ID z adresy se nikam nepropisuje.
export const dynamic = 'force-dynamic';

// Britsky 13/09/2026, česky 13. 9. 2026 - viz formatDatum v lib/jazyk.ts.
function formatDate(jazyk: Jazyk, date: Date | null): string {
  return formatDatum(jazyk, date);
}

export default async function PublicOfferPage({ params }: { params: { token: string } }) {
  const jazyk = nactiJazyk();
  const offer = await prisma.offer.findUnique({
    where: { approvalToken: params.token },
    include: {
      issuer: true,
      company: true,
      items: { orderBy: { sortOrder: 'asc' } },
      odeslal: { select: { name: true, email: true, phone: true, maFotku: true } },
    },
  });
  if (!offer) notFound();

  const totals = computeTotals(offer.items, offer);

  /**
   * Člověk pod nabídkou (zadání 13. 9. 2026: „v detailu pak přidej manažera
   * projektu" a „mělo by se to měnit podle toho, kdo je manažer projektu a kdo
   * je přihlášený"). Mail je teď jen pozvánka, takže jméno člověka, se kterým
   * klient nabídku domlouval, musí být vidět tady - je to první věc, kterou
   * hledá, když chce něco doladit.
   *
   * Bere se ten, kdo nabídku odeslal; u starších nabídek, kde se to
   * neevidovalo, zaskočí manažer projektu.
   */
  const meta =
    !offer.odeslal && offer.caflouProjectId
      ? await prisma.projectMeta.findUnique({
          where: { caflouProjectId: offer.caflouProjectId },
          select: { manager: { select: { name: true, email: true, phone: true, maFotku: true } } },
        })
      : null;
  const manazer = offer.odeslal ?? meta?.manager ?? null;

  /**
   * LICENCE Z PROJEKTU (zadání 4. 12. 2026: „chtěl bych na nabídku někde
   * zaškrtnout licenci a objevila by se s ikonami přímo na nabídce. Podle
   * toho, co zaškrtnu u projektu").
   *
   * Nabídka si je neopisuje - drží jen přepínač a seznam se bere z projektu.
   * Oprava u projektu se tím propíše i do nabídky, která už je u klienta.
   */
  const licence = offer.zobrazitLicence
    ? await nactiLicenceProjektu(offer.caflouProjectId)
    : [];

  /**
   * OBSAZENÍ A VÝBĚR HLASŮ (zadání 5. 12. 2026). Žádný přepínač: když se
   * u nabídky role nevyplní, sekce se nevykreslí. Jeden přepínač navíc by
   * jen přidal způsob, jak omylem poslat prázdnou nabídku s nadpisem.
   */
  const obsazeni = await nactiObsazeni(offer.id);

  /**
   * ODKAZ JEN NA HLASY (6. 12. 2026: „když to pošlu na klienta (agentura),
   * tak on to může zkopírovat a poslat přímo na klienta").
   *
   * Zakládá se při ukládání castingu; tohle je pojistka pro nabídky, které
   * vznikly dřív, než tahle věc existovala - jinak by u nich odkaz chyběl
   * až do další úpravy obsazení.
   */
  const hlasyToken = obsazeni.length > 0 ? await zajistiHlasyToken(offer.id) : null;

  return (
    <main className="min-h-screen bg-paper">
      <header className="bg-gradient-to-b from-brand-purple to-brand-purpleDeep px-6 sm:px-10 py-6 flex items-center gap-3 sm:gap-4">
        <span className="font-body text-brand-green font-semibold text-2xl sm:text-3xl">Mediaspace</span>
        <span className="w-px h-8 sm:h-10 bg-white/40" aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mediaspace-logo.gif" alt="Mediaspace" className="h-12 sm:h-14 w-auto" />
      </header>

      {/* DVA SLOUPCE, KDYŽ JE CASTING (zadání 5. 12. 2026: „ať je to vše na
          jedné stránce a jde vidět vše, tzn. vlevo nabídka ceny a vpravo
          nabídka hlasů"). Bez castingu zůstává nabídka úzká a uprostřed,
          jak byla - roztahovat samotnou tabulku položek přes celou šířku
          by se nečetlo. Na telefonu je to pod sebou, cena první. */}
      <div
        className={`mx-auto px-6 sm:px-10 py-8 sm:py-12 flex flex-col gap-6 ${
          obsazeni.length > 0 ? 'max-w-6xl' : 'max-w-3xl'
        }`}
      >
        <div>
          <p className="text-xs font-heading text-muted uppercase tracking-wide m-0">
            {prelozitS(jazyk, 'nabidkaVerejna.cislo', { cislo: offer.number })}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl text-ink m-0 mt-1">
            {offer.subject || prelozit(jazyk, 'nabidkaVerejna.bezPredmetu')}
          </h1>
          <p className="text-muted text-sm mt-2 font-body m-0">
            {offer.validUntil
              ? prelozitS(jazyk, 'nabidkaVerejna.vystavenoPlatnost', {
                  datum: formatDate(jazyk, offer.issueDate),
                  do: formatDate(jazyk, offer.validUntil),
                })
              : prelozitS(jazyk, 'nabidkaVerejna.vystaveno', { datum: formatDate(jazyk, offer.issueDate) })}
          </p>
        </div>

        <div
          className={
            obsazeni.length > 0
              ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-6 items-start'
              : 'contents'
          }
        >
        {/* Levý sloupec: celá cenová nabídka i s poznámkou pod ní. */}
        <div className={obsazeni.length > 0 ? 'flex flex-col gap-6 min-w-0' : 'contents'}>
        <div className="bg-surface rounded-card border border-line shadow-sm overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 p-6 border-b border-line">
            <div>
              <span className="text-xs font-heading text-muted uppercase tracking-wide">
                {prelozit(jazyk, 'nabidkaVerejna.dodavatel')}
              </span>
              <p className="font-heading font-semibold text-ink m-0 mt-1">{offer.issuer.name}</p>
              <p className="text-sm font-body text-muted m-0 mt-0.5">
                {formatAddress(offer.issuer) || '—'}
                <br />
                {offer.issuer.ic ? prelozitS(jazyk, 'nabidkaVerejna.ic', { cislo: offer.issuer.ic }) : ''}
                {offer.issuer.dic
                  ? ` · ${prelozitS(jazyk, 'nabidkaVerejna.dic', { cislo: offer.issuer.dic })}`
                  : ''}
              </p>
            </div>
            <div>
              <span className="text-xs font-heading text-muted uppercase tracking-wide">
                {prelozit(jazyk, 'nabidkaVerejna.odberatel')}
              </span>
              <p className="font-heading font-semibold text-ink m-0 mt-1">{offer.company.name}</p>
              <p className="text-sm font-body text-muted m-0 mt-0.5">
                {formatAddress(offer.company) || '—'}
                <br />
                {offer.company.ic ? prelozitS(jazyk, 'nabidkaVerejna.ic', { cislo: offer.company.ic }) : ''}
                {offer.company.dic
                  ? ` · ${prelozitS(jazyk, 'nabidkaVerejna.dic', { cislo: offer.company.dic })}`
                  : ''}
              </p>
            </div>
          </div>

          {/* KDO NABÍDKU PŘIPRAVIL - přes celou šířku, ne v buňce dodavatele
              (oprava 5. 12. 2026: „ten můj mail je divně rozdělený na řádky").
              Vedle castingu je levý sloupec užší a v půlce z něj se dlouhá
              adresa lámala uprostřed slova. Tady má celý řádek. */}
            {manazer && (
              <div className="px-6 pt-5 pb-6">
                <span className="text-xs font-heading text-muted uppercase tracking-wide">
                  {prelozit(jazyk, 'nabidkaVerejna.pripravil')}
                </span>
                <div className="flex items-center gap-3 mt-2">
                  {manazer.maFotku ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={`/api/nabidka/${offer.approvalToken}/fotka`}
                      alt={manazer.name ?? ''}
                      className="w-14 h-14 rounded-full object-cover border border-line"
                    />
                  ) : (
                    <span className="w-14 h-14 rounded-full bg-tint text-brand-purpleDark font-heading font-semibold grid place-items-center">
                      {(manazer.name || manazer.email || '?')
                        .split(' ')
                        .map((c) => c[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block font-heading font-semibold text-ink">
                      {manazer.name || manazer.email}
                    </span>
                    {manazer.email && (
                      <a
                        href={`mailto:${manazer.email}`}
                        className="block text-sm font-body text-brand-purple break-words"
                      >
                        {manazer.email}
                      </a>
                    )}
                    {manazer.phone && (
                      <a
                        href={`tel:${manazer.phone.replace(/\s+/g, '')}`}
                        className="block text-sm font-body text-muted"
                      >
                        {manazer.phone}
                      </a>
                    )}
                  </span>
                </div>
              </div>
            )}

          {/* LICENCE (4. 12. 2026) - nad cenami, protože patří k tomu, co se
              nabízí, ne k částkám. Když u projektu žádné nejsou nebo se
              netisknou, nevykreslí se tu nic. */}
          {licence.length > 0 && (
            <div className="px-6 sm:px-8 pb-5 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-heading uppercase tracking-wide text-muted">
                {/* Text lokálně - viz poznámka v OfferEditoru. */}
                {jazyk === 'en' ? 'Licence' : 'Licence'}
              </span>
              {licence.map((l) => (
                <span
                  key={l.nazev}
                  className="inline-flex items-center gap-1.5 rounded-pill border border-brand-purple/30 bg-tint px-3 py-1 text-sm font-heading text-brand-purple"
                >
                  {l.ikona && <KresbaIkony klic={l.ikona} velikost={16} />}
                  {l.nazev}
                </span>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="bg-field text-muted font-heading text-[11px] uppercase tracking-wide">
                  <th className="text-left px-6 py-3">{prelozit(jazyk, 'nabidkaVerejna.slPolozka')}</th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">
                    {prelozit(jazyk, 'nabidkaVerejna.slMnozstvi')}
                  </th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">
                    {prelozit(jazyk, 'nabidkaVerejna.slCenaJ')}
                  </th>
                  <th className="text-right px-4 py-3 whitespace-nowrap">
                    {prelozit(jazyk, 'nabidkaVerejna.slDph')}
                  </th>
                  <th className="text-right px-6 py-3 whitespace-nowrap">
                    {prelozit(jazyk, 'nabidkaVerejna.slCelkem')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {offer.items.map((item) => (
                  <tr key={item.id} className="border-t border-line">
                    <td className="px-6 py-3.5 text-sm font-body text-ink">{item.description}</td>
                    <td className="px-4 py-3.5 text-sm font-heading text-muted tabular-nums text-right whitespace-nowrap">
                      {item.quantity} {item.unit ?? ''}
                    </td>
                    <td className="px-4 py-3.5 text-sm font-heading text-muted tabular-nums text-right whitespace-nowrap">
                      {formatMoney(item.unitPriceMinor, offer.currency, jazyk)}
                    </td>
                    <td className="px-4 py-3.5 text-sm font-heading text-muted tabular-nums text-right whitespace-nowrap">
                      {item.vatRate} %
                    </td>
                    <td className="px-6 py-3.5 text-sm font-heading text-ink tabular-nums text-right whitespace-nowrap">
                      {formatMoney(Math.round(item.quantity * item.unitPriceMinor), offer.currency, jazyk)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-line p-6 flex justify-end">
            <div className="w-full max-w-xs flex flex-col gap-1.5">
              {/* Sleva musí být vidět i klientovi - jinak by v nabídce
                  nepoznal, že ji dostal (zadání 14. 9. 2026). */}
              {totals.sleva > 0 && (
                <>
                  <div className="flex items-center justify-between text-sm font-heading">
                    <span className="text-muted">{prelozit(jazyk, 'nabidkaVerejna.mezisoucet')}</span>
                    <span className="text-ink tabular-nums">
                      {formatMoney(totals.exVatPredSlevou, offer.currency, jazyk)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-heading">
                    <span className="text-muted">
                      {offer.slevaProcent > 0
                        ? prelozitS(jazyk, 'nabidkaVerejna.slevaProcent', { procent: offer.slevaProcent })
                        : prelozit(jazyk, 'nabidkaVerejna.sleva')}
                      {totals.slevaPopis ? ` · ${totals.slevaPopis}` : ''}
                    </span>
                    <span className="text-danger tabular-nums">
                      − {formatMoney(totals.sleva, offer.currency, jazyk)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between text-sm font-heading">
                <span className="text-muted">{prelozit(jazyk, 'nabidkaVerejna.zaklad')}</span>
                <span className="text-ink tabular-nums">{formatMoney(totals.exVat, offer.currency, jazyk)}</span>
              </div>
              {totals.byRate.map((r) => (
                <div key={r.rate} className="flex items-center justify-between text-sm font-heading">
                  <span className="text-muted">
                    {prelozitS(jazyk, 'nabidkaVerejna.dphSazba', { sazba: r.rate })}
                  </span>
                  <span className="text-muted tabular-nums">{formatMoney(r.vat, offer.currency, jazyk)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-line pt-2 mt-1">
                <span className="font-heading font-semibold text-ink">
                  {prelozit(jazyk, 'nabidkaVerejna.slCelkem')}
                </span>
                <span className="font-display text-2xl text-ink tabular-nums">
                  {formatMoney(totals.incVat, offer.currency, jazyk)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {offer.note && (
          <div className="bg-surface rounded-card border border-line shadow-sm p-6">
            <span className="text-xs font-heading text-muted uppercase tracking-wide">
              {prelozit(jazyk, 'nabidkaVerejna.poznamka')}
            </span>
            <p className="text-sm font-body text-ink m-0 mt-2 whitespace-pre-line">{offer.note}</p>
          </div>
        )}
        </div>

        {obsazeni.length > 0 && (
          <div className="flex flex-col gap-6 min-w-0">
            <Obsazeni
              token={offer.approvalToken}
              role={obsazeni}
              jazyk={jazyk}
              lzeVybirat={offer.status !== 'APPROVED'}
              rozhodnutoAt={offer.castingRozhodnutoAt ? offer.castingRozhodnutoAt.toISOString() : null}
              bezVyberu={offer.castingBezVyberu}
              hlasyToken={hlasyToken}
            />
            {/* Pro agentury, které nabídku posílají dál svému klientovi
                (6. 12. 2026). Pod castingem, ne nad ním - je to krok, který
                přijde na řadu, až si hlasy poslechnou. */}
            {hlasyToken && <OdkazNaHlasy token={hlasyToken} jazyk={jazyk} />}
          </div>
        )}
        </div>

        {/**
          * NABÍDKA SE PO SCHVÁLENÍ ZMĚNILA (11. 12. 2026: „uprav to tak, ať to
          * můžu ještě měnit a projeví se to i u něj").
          *
          * Stránka je živá, takže se klientovi znění přepíše pod rukama. Když
          * už ji jednou odsouhlasil, musí se to dozvědět dřív, než bude
          * schvalovat podruhé - jinak odklepne něco jiného, než si prohlížel.
          * Schválení shodila úprava v portálu, viz /api/admin/offers/[id].
          */}
        {offer.zmenenoPoSchvaleniAt && offer.status !== 'APPROVED' && (
          <div className="rounded-card border border-brand-purple/40 bg-tint px-5 py-4 mb-4">
            <p className="font-heading font-semibold text-brand-purpleDark text-sm m-0">
              {jazyk === 'en' ? 'The quote has been updated' : 'Nabídka byla upravena'}
            </p>
            <p className="text-sm font-body text-ink m-0 mt-1">
              {jazyk === 'en'
                ? `We changed the quote on ${formatDate(jazyk, offer.zmenenoPoSchvaleniAt)}, after it had been approved. Please go through it once more — what you see here is what counts.`
                : `Nabídku jsme ${formatDate(jazyk, offer.zmenenoPoSchvaleniAt)} upravili, až po jejím schválení. Projděte si ji prosím ještě jednou — platí to, co vidíte tady.`}
            </p>
          </div>
        )}

        <OfferApproval
          token={offer.approvalToken}
          status={offer.status}
          approvedByName={offer.approvedByName}
          approvedAt={offer.approvedAt ? offer.approvedAt.toISOString() : null}
          rejectedAt={offer.rejectedAt ? offer.rejectedAt.toISOString() : null}
          issuerName={offer.issuer.name}
          issuerEmail={offer.issuer.email}
          jazyk={jazyk}
        />
      </div>
    </main>
  );
}
