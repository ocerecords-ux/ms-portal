/**
 * ROZPOZNÁVÁNÍ ŘEČI BEZ STAHOVÁNÍ (zadání 2. 12. 2026: „potřebuju, ať to
 * prostě poslouchá ten text z přehrávače a hledá ho v PDF a podle toho ho
 * posouvá. Žádné stahování").
 *
 * Používá se to, co Chrome umí sám - `webkitSpeechRecognition`. Nic se
 * nestahuje, nic se neinstaluje, žádný model: zapne se a za vteřinu mluví.
 * Umí česky a výsledky chodí průběžně, takže vodítko stíhá.
 *
 * DVĚ VĚCI, KTERÉ JE POCTIVÉ VĚDĚT:
 *  1. Poslouchá MIKROFON (respektive vstup, který je v systému vybraný jako
 *     vstupní zařízení), ne přehrávač - prohlížeč žádnou cestu, jak pustit
 *     rozpoznávání na `<audio>`, nenabízí. V praxi to vadí málo: ve studiu je
 *     vstupem zvukovka, která zvuk stejně vede, a u stolu stačí, aby mikrofon
 *     slyšel reproduktory.
 *  2. Rozpoznávání v Chrome běží na straně Googlu, takže to potřebuje
 *     internet. Nahrávka se nikam neukládá, ale posílá se k rozpoznání.
 *
 * K ČEMU TO JE: ne k přepisu. Text známe přesně, takže stačí pár slov
 * natolik, aby se v něm našlo místo, kde stojí (lib/lokalizaceTextu.ts).
 * Proto nevadí, že si to plete koncovky a vlastní jména.
 */

export type StavRozpoznavani =
  | { druh: 'spi' }
  | { druh: 'poslouchá' }
  | { druh: 'nejde'; duvod: string };

export type SlyseneSlova = {
  /** Co bylo slyšet, rozložené na slova. */
  slova: string[];
  /** Čas, ve kterém to bylo slyšet - bere se z přehrávače. */
  cas: number;
};

type Rozpoznavani = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechRozpoznaniUdalost) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRozpoznaniUdalost = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
};

function tridaRozpoznavani(): (new () => Rozpoznavani) | null {
  const okno = window as unknown as {
    SpeechRecognition?: new () => Rozpoznavani;
    webkitSpeechRecognition?: new () => Rozpoznavani;
  };
  return okno.SpeechRecognition ?? okno.webkitSpeechRecognition ?? null;
}

/** Umí to tenhle prohlížeč vůbec? Safari a Firefox zatím ne. */
export function umiRozpoznavat(): boolean {
  return typeof window !== 'undefined' && tridaRozpoznavani() !== null;
}

/** Kolik posledních slov se posílá hledat. Víc neznamená líp - starší slova táhnou zpátky. */
const SLOV_DOZADU = 12;

export class Rozpoznavac {
  private beh: Rozpoznavani | null = null;
  /** Má běžet? Chrome rozpoznávání sám ukončuje, tak ho zase nastartujeme. */
  private chceme = false;
  private slova: string[] = [];

  constructor(
    private onStav: (stav: StavRozpoznavani) => void,
    private onSlyseno: (slova: SlyseneSlova) => void,
    /** Čas v přehrávači - aby kotva věděla, ke které vteřině patří. */
    private cas: () => number,
  ) {}

  poslouchej(): void {
    const Trida = tridaRozpoznavani();
    if (!Trida) {
      this.onStav({
        druh: 'nejde',
        duvod: 'tenhle prohlížeč rozpoznávání neumí — zkuste Chrome',
      });
      return;
    }
    if (this.beh) return;

    this.chceme = true;
    const beh = new Trida();
    this.beh = beh;
    beh.lang = 'cs-CZ';
    // Průběžné výsledky jsou tady to hlavní: čekat na dokončenou větu by
    // znamenalo, že vodítko jede o pár vteřin pozadu.
    beh.continuous = true;
    beh.interimResults = true;
    beh.maxAlternatives = 1;

    beh.onresult = (e) => {
      let kus = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        kus += `${e.results[i][0].transcript} `;
      }
      const nova = kus.split(/\s+/).filter(Boolean);
      if (nova.length === 0) return;
      // Posledních pár slov dohromady - na trojice slov je potřeba kontext,
      // ale starší slova už jsou jinde v textu.
      this.slova = [...this.slova, ...nova].slice(-SLOV_DOZADU);
      this.onSlyseno({ slova: this.slova, cas: this.cas() });
    };

    beh.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.onStav({
        druh: 'nejde',
        duvod:
          e.error === 'not-allowed'
            ? 'prohlížeč nepustil mikrofon'
            : e.error === 'network'
              ? 'rozpoznávání se nedovolalo (Chrome ho dělá přes internet)'
              : e.error,
      });
    };

    // Chrome poslech po chvíli ticha sám ukončí - a bez tohohle by sledování
    // tiše přestalo fungovat uprostřed stopy.
    beh.onend = () => {
      if (!this.chceme) return;
      try {
        beh.start();
      } catch {
        // Start hned po konci občas neprojde; další onend to zkusí znovu.
      }
    };

    try {
      beh.start();
      this.onStav({ druh: 'poslouchá' });
    } catch (err) {
      this.onStav({
        druh: 'nejde',
        duvod: err instanceof Error ? err.message : 'poslech se nepodařilo spustit',
      });
    }
  }

  /** Zapomene slyšená slova - po přetočení jinam by táhla na staré místo. */
  zapomen(): void {
    this.slova = [];
  }

  znic(): void {
    this.chceme = false;
    if (this.beh) {
      this.beh.onend = null;
      this.beh.onresult = null;
      this.beh.onerror = null;
      try {
        this.beh.abort();
      } catch {
        // Už skončené rozpoznávání se ukončit nedá - a nevadí to.
      }
      this.beh = null;
    }
    this.slova = [];
    this.onStav({ druh: 'spi' });
  }
}
