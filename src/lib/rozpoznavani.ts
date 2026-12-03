/**
 * POSLOUCHÁ PŘEHRÁVAČ A ŘÍKÁ, CO ZROVNA ZAZNĚLO (zadání 2. 12. 2026: „chci
 * prostě jednoduše pustit zvuk v přehrávači a najít to, co se mluví").
 *
 * Předchozí pokus šel oklikou: celá stopa se musela napřed celá projít a
 * teprve pak se podle hotové tabulky vodilo. U kapitoly knihy to znamenalo
 * minuty čekání, než se vůbec něco pohnulo - a každá chyba v té dlouhé řadě
 * se projevila tak, že se nestalo nic. Tohle je naopak: pustí se zvuk a
 * během pár vteřin vodítko skočí tam, kde se čte, a dál drží krok.
 *
 * JAK: zvuk z `<audio>` se odbočí do WebAudio, po pětivteřinových kouscích
 * posílá modelu a ten vrátí, co slyšel. Kde ta slova v textu jsou, hledá
 * lib/lokalizaceTextu.ts; mezi nálezy vodítko plyne samo podle tempa.
 *
 * ZVUK MUSÍ DÁL DO REPRODUKTORŮ. `createMediaElementSource` ho z elementu
 * odkloní, takže bez připojení na výstup by přeposlech oněměl - a to je
 * chyba, které si člověk všimne dřív než čehokoliv jiného.
 *
 * Model (~40 MB) se stáhne jednou a prohlížeč si ho pak drží. Nejde o přepis:
 * text známe přesně, takže stačí trefit se do místa, ne rozumět každému slovu.
 */

const KNIHOVNA = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';
/*
 * ČEŠTINA POTŘEBUJE ASPOŇ `base` (oprava 2. 12. 2026: „ale ono to vůbec
 * nečte ten text prostě"). `tiny` je sice o sto megabajtů menší, ale na
 * češtině z něj lezou nesmysly - a z nesmyslů se v textu nedá nic najít,
 * takže vodítko skákalo náhodně. Stahuje se jednou a prohlížeč si model
 * nechá; druhé zapnutí je okamžité.
 */
const MODEL = 'onnx-community/whisper-base';

const VZORKOVANI = 16000;
/** Jak dlouhý kousek se posílá modelu. Kratší = dřív, ale míň slov na hledání. */
const KOUSEK_SEKUND = 5;

export type StavSluchu =
  | { druh: 'spi' }
  | { druh: 'stahuje'; procenta: number }
  | { druh: 'poslouchá' }
  | { druh: 'nejde'; duvod: string };

export type Slyseno = { slova: string[]; cas: number };

function zdrojWorkeru(): string {
  return `
import { pipeline, env } from '${KNIHOVNA}';
env.allowLocalModels = false;
env.useBrowserCache = true;

let prepis = null;
let delam = false;

async function priprav() {
  if (prepis) return;
  const hlas = (p) => {
    if (p && p.status === 'progress' && typeof p.progress === 'number') {
      self.postMessage({ druh: 'stahuje', procenta: Math.round(p.progress) });
    }
  };
  try {
    prepis = await pipeline('automatic-speech-recognition', '${MODEL}', {
      dtype: 'q8', device: 'webgpu', progress_callback: hlas,
    });
    return;
  } catch (e) { void e; }
  prepis = await pipeline('automatic-speech-recognition', '${MODEL}', {
    dtype: 'q8', progress_callback: hlas,
  });
}

self.onmessage = async (e) => {
  const z = e.data;
  try {
    if (z.druh === 'priprav') {
      await priprav();
      self.postMessage({ druh: 'pripraven' });
      return;
    }
    if (z.druh === 'kousek') {
      // Kdyz model jeste pocita predchozi kousek, tenhle se zahodi. Radsi
      // vynechat nez se opozdovat - voditko si mezitim jede podle tempa.
      if (!prepis || delam) return;
      delam = true;
      try {
        const v = await prepis(z.zvuk, { language: 'cs', task: 'transcribe' });
        self.postMessage({ druh: 'slyseno', text: (v && v.text) || '', cas: z.cas });
      } finally {
        delam = false;
      }
    }
  } catch (err) {
    self.postMessage({ druh: 'nejde', duvod: String((err && err.message) || err) });
  }
};
`;
}

/** Jeden element = jeden zdroj; druhé volání by prohlížeč odmítl. */
const zdrojeElementu = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

export class Rozpoznavac {
  private worker: Worker | null = null;
  private adresa: string | null = null;
  private kontext: AudioContext | null = null;
  private uzel: ScriptProcessorNode | null = null;
  private vzorky: Float32Array[] = [];
  private naplneno = 0;

  constructor(
    private onStav: (stav: StavSluchu) => void,
    private onSlyseno: (s: Slyseno) => void,
  ) {}

  /**
   * Zapne poslech přehrávače. Model se při prvním spuštění stáhne; poslouchat
   * se začne hned, kousky se zatím zahazují.
   */
  async zapni(zvuk: HTMLAudioElement): Promise<void> {
    if (this.worker) return;

    this.adresa = URL.createObjectURL(
      new Blob([zdrojWorkeru()], { type: 'text/javascript' }),
    );
    const worker = new Worker(this.adresa, { type: 'module' });
    this.worker = worker;

    worker.onmessage = (e: MessageEvent) => {
      const z = e.data as { druh: string; procenta?: number; duvod?: string; text?: string; cas?: number };
      if (z.druh === 'stahuje') this.onStav({ druh: 'stahuje', procenta: z.procenta ?? 0 });
      else if (z.druh === 'pripraven') this.onStav({ druh: 'poslouchá' });
      else if (z.druh === 'nejde') this.onStav({ druh: 'nejde', duvod: z.duvod ?? 'neznámá chyba' });
      else if (z.druh === 'slyseno') {
        const slova = (z.text ?? '').split(/\s+/).filter(Boolean);
        if (slova.length >= 3) this.onSlyseno({ slova, cas: z.cas ?? 0 });
      }
    };
    worker.onerror = (e) =>
      this.onStav({ druh: 'nejde', duvod: e.message || 'vlákno s modelem spadlo' });

    this.onStav({ druh: 'stahuje', procenta: 0 });
    worker.postMessage({ druh: 'priprav' });

    // Odbočka zvuku. Kontext se vyrábí až tady - po klepnutí na tlačítko,
    // jinak ho prohlížeč nechá uspaný.
    const kontext = new AudioContext();
    this.kontext = kontext;
    if (kontext.state === 'suspended') await kontext.resume();

    let zdroj = zdrojeElementu.get(zvuk);
    if (!zdroj) {
      zdroj = kontext.createMediaElementSource(zvuk);
      zdrojeElementu.set(zvuk, zdroj);
    }
    zdroj.connect(kontext.destination);

    const uzel = kontext.createScriptProcessor(4096, 1, 1);
    this.uzel = uzel;
    const potreba = VZORKOVANI * KOUSEK_SEKUND;

    uzel.onaudioprocess = (e) => {
      const zmenseno = prevzorkuj(e.inputBuffer.getChannelData(0), kontext.sampleRate, VZORKOVANI);
      this.vzorky.push(zmenseno);
      this.naplneno += zmenseno.length;
      if (this.naplneno < potreba) return;

      const kousek = new Float32Array(this.naplneno);
      let kam = 0;
      for (const kus of this.vzorky) {
        kousek.set(kus, kam);
        kam += kus.length;
      }
      this.vzorky = [];
      this.naplneno = 0;
      // Čas začátku kousku: to, co model uslyší, zaznělo od téhle vteřiny.
      this.worker?.postMessage(
        { druh: 'kousek', zvuk: kousek, cas: Math.max(0, zvuk.currentTime - KOUSEK_SEKUND) },
        [kousek.buffer],
      );
    };

    zdroj.connect(uzel);
    // Bez připojeného výstupu ScriptProcessor v některých prohlížečích data
    // vůbec nedostane. Hlasitost nuly, takže to nikde nezazní.
    const ticho = kontext.createGain();
    ticho.gain.value = 0;
    uzel.connect(ticho);
    ticho.connect(kontext.destination);
  }

  vypni(): void {
    if (this.uzel) {
      this.uzel.onaudioprocess = null;
      this.uzel.disconnect();
      this.uzel = null;
    }
    // Zdroj se schválně neodpojuje od výstupu - jinak by přehrávač oněměl.
    void this.kontext?.close().catch(() => undefined);
    this.kontext = null;
    this.worker?.terminate();
    this.worker = null;
    if (this.adresa) URL.revokeObjectURL(this.adresa);
    this.adresa = null;
    this.vzorky = [];
    this.naplneno = 0;
    this.onStav({ druh: 'spi' });
  }
}

/** Převzorkování průměrováním - na řeč to stačí. */
export function prevzorkuj(vstup: Float32Array, z: number, na: number): Float32Array {
  if (z === na) return Float32Array.from(vstup);
  const pomer = z / na;
  const delka = Math.floor(vstup.length / pomer);
  const vystup = new Float32Array(delka);
  for (let i = 0; i < delka; i += 1) {
    const od = Math.floor(i * pomer);
    const do_ = Math.min(vstup.length, Math.floor((i + 1) * pomer));
    let soucet = 0;
    for (let j = od; j < do_; j += 1) soucet += vstup[j];
    vystup[i] = do_ > od ? soucet / (do_ - od) : 0;
  }
  return vystup;
}
