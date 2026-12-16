'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useJazyk } from './JazykProvider';

/**
 * „DEJTE SI PORTÁL NA PLOCHU" PO PRVNÍM PŘIHLÁŠENÍ (zadání 16. 12. 2026:
 * „když budu posílat pozvánky do portálu, ať se tam po prvním přihlášení
 * někde ukáže postup, jak uložit jako webovou aplikaci do mobilu. Spousta
 * lidí na to nepřijde hned a musím jim posílat návod").
 *
 * Návod v portálu dávno je - stránka /instalace se vším všudy, včetně
 * obrázků a QR kódů. Jenže kdo přijde pozvánkou, netuší, že existuje; dokud
 * mu ji někdo neposlal, portál si otevírá v prohlížeči jako každý jiný web.
 * Tohle je ten chybějící krok: po přihlášení na telefonu se nahoře ukáže
 * proužek s postupem pro ten konkrétní telefon.
 *
 * KDY SE NEUKAZUJE - tři důvody, všechny důležité:
 *  1. Už to odklepl (`navodAplikaceOdkliknut` u účtu, drží server).
 *  2. Portál už BĚŽÍ Z PLOCHY. To pozná jen prohlížeč (display-mode:
 *     standalone), ne server - a je to ten nejčastější případ, kdy by
 *     proužek byl k smíchu: radit „přidejte si to na plochu" někomu, kdo to
 *     z plochy zrovna spustil.
 *  3. Na počítači. Postup je o telefonu a na širokém okně by to jen
 *     zabíralo místo nahoře na každé stránce.
 *
 * Rozhoduje se to až v prohlížeči, takže napoprvé se nevykreslí nic a
 * proužek naskočí po prvním proběhnutí. Je to lepší než ho ukázat a hned
 * schovat - to na telefonu poskočí celá stránka.
 */

const TEXTY = {
  cs: {
    nadpis: 'Dejte si portál na plochu telefonu',
    uvod: 'Pustí se pak jako aplikace, na celou obrazovku a bez hledání v prohlížeči.',
    iosKroky: [
      'Dole uprostřed ťukněte na ikonu Sdílení (čtvereček se šipkou nahoru).',
      'Sjeďte v nabídce níž a vyberte Přidat na plochu.',
      'Vpravo nahoře potvrďte Přidat.',
    ],
    androidKroky: [
      'Vpravo nahoře ťukněte na tři tečky.',
      'Vyberte Přidat na plochu (někdy se to jmenuje Nainstalovat aplikaci).',
      'Potvrďte Přidat.',
    ],
    iosPozor: 'Na iPhonu to jde jen v Safari — v Chromu volba Přidat na plochu není.',
    celyNavod: 'Celý návod s obrázky',
    mamTo: 'Mám to',
    pozdeji: 'Později',
  },
  en: {
    nadpis: 'Put the portal on your phone’s home screen',
    uvod: 'It then opens like an app, full screen, with no hunting through the browser.',
    iosKroky: [
      'Tap the Share icon at the bottom (a square with an arrow).',
      'Scroll down the menu and choose Add to Home Screen.',
      'Confirm with Add in the top right.',
    ],
    androidKroky: [
      'Tap the three dots in the top right.',
      'Choose Add to Home screen (sometimes called Install app).',
      'Confirm with Add.',
    ],
    iosPozor: 'On an iPhone this only works in Safari — Chrome has no Add to Home Screen.',
    celyNavod: 'Full guide with pictures',
    mamTo: 'Got it',
    pozdeji: 'Later',
  },
};

export function NabidkaAplikace() {
  const jazyk = useJazyk();
  const t = TEXTY[jazyk];
  /** null = ještě nevíme (první vykreslení na serveru i v prohlížeči). */
  const [ukazat, setUkazat] = useState<boolean | null>(null);
  const [iphone, setIphone] = useState(false);
  const [zavreno, setZavreno] = useState(false);

  useEffect(() => {
    try {
      const zPlochy =
        window.matchMedia('(display-mode: standalone)').matches ||
        // Safari na iPhonu standardní dotaz nezná a hlásí to po svém.
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      const telefon = window.matchMedia('(max-width: 820px)').matches;
      setIphone(/iphone|ipad|ipod/i.test(window.navigator.userAgent));
      setUkazat(!zPlochy && telefon);
    } catch {
      // Když se na prohlížeč nedá spolehnout, radši neotravujeme.
      setUkazat(false);
    }
  }, []);

  async function odklepni() {
    setZavreno(true);
    // Zavře se hned, zápis běží na pozadí: kdyby neprošel, ukáže se to
    // příště znovu - a to je menší zlo než proužek, co nejde zavřít.
    await fetch('/api/muj-ucet/navod-aplikace', { method: 'POST' }).catch(() => null);
  }

  if (!ukazat || zavreno) return null;

  const kroky = iphone ? t.iosKroky : t.androidKroky;

  return (
    <div className="bg-tint border border-brand-purple/40 rounded-card px-4 py-4 mb-3 flex flex-col gap-2">
      <p className="font-heading font-semibold text-ink text-sm m-0">{t.nadpis}</p>
      <p className="font-body text-xs text-muted m-0">{t.uvod}</p>
      <ol className="font-body text-sm text-ink m-0 pl-5 flex flex-col gap-1">
        {kroky.map((k) => (
          <li key={k}>{k}</li>
        ))}
      </ol>
      {iphone && <p className="font-body text-xs text-muted m-0">{t.iosPozor}</p>}
      <div className="flex items-center gap-2 flex-wrap mt-1">
        <button
          type="button"
          onClick={() => void odklepni()}
          className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-4 py-2"
        >
          {t.mamTo}
        </button>
        <button
          type="button"
          // „Později" nic nezapisuje - zmizí jen do příštího otevření.
          onClick={() => setZavreno(true)}
          className="border border-line text-ink font-heading font-semibold text-sm rounded-lg px-4 py-2"
        >
          {t.pozdeji}
        </button>
        <Link
          href="/instalace"
          className="font-body text-sm text-brand-purpleDark underline ml-auto"
        >
          {t.celyNavod}
        </Link>
      </div>
    </div>
  );
}
