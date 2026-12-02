/**
 * ROZPOZNÁVÁNÍ ŘEČI V PROHLÍŽEČI (zadání 2. 12. 2026: „Whisper nechci, chci
 * ať je to vázané na prohlížeč, protože to budou lidi otevírat různě").
 *
 * Model běží u zvukaře v prohlížeči, ne na serveru: nahrávka nikam neodchází,
 * nepotřebuje se k tomu klíč ani nic platit a funguje to každému, kdo portál
 * otevře. Cena je první spuštění - model se stáhne (~200 MB) a prohlížeč si ho
 * pak drží v mezipaměti.
 *
 * K ČEMU TO JE: ne k přepisu. Text už známe přesně, takže nepotřebujeme
 * rozumět každému slovu - stačí pár slov natolik, aby se v knize našlo místo,
 * kde stojí (lib/lokalizaceTextu.ts). Proto vystačí i menší model, který by
 * na skutečný přepis nestačil.
 *
 * JAK TO BĚŽÍ: model ve vlastním vlákně (Worker), aby se stránka netrhala.
 * Worker se skládá tady v souboru jako text a spouští se z Blobu - dynamický
 * import vzdálené adresy jinak balíčkovač přepíše na svoje cesty a knihovna by
 * se nenašla. Táž úvaha jako u pdf.js, viz lib/pdfJs.ts.
 */

/** Verze se drží natvrdo - „nejnovější" by se pod rukama měnila. */
const KNIHOVNA = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';

/** Menší model stačí: hledá se místo v známém textu, ne přepis. */
export const MODEL_VYCHOZI = 'onnx-community/whisper-base';

/** Na kolik se zvuk převzorkuje - Whisper nic jiného nebere. */
const VZORKOVANI = 16000;

/** Jak dlouhý úsek se posílá na rozpoznání. Kratší = častěji, ale míň slov. */
export const USEK_SEKUND = 5;

export type StavRozpoznavani =
  | { druh: 'spi' }
  | { druh: 'stahuje'; procenta: number }
  | { druh: 'pripraven' }
  | { druh: 'poslouchá' }
  | { druh: 'nejde'; duvod: string };

export type SlyseneSlova = {
  /** Co model slyšel, rozložené na slova. */
  slova: string[];
  /** Čas (ve stopě) uprostřed rozpoznaného úseku. */
  cas: number;
};

function zdrojWorkeru(): string {
  // Pozor: tohle je text, ne kód téhle aplikace. Nesmí sem nic, co by
  // balíčkovač musel přeložit - proto žádné importy z '@/...'.
  return `
import { pipeline, env } from '${KNIHOVNA}';

env.allowLocalModels = false;
env.useBrowserCache = true;

let prepis = null;

self.onmessage = async (e) => {
  const zprava = e.data;

  if (zprava.druh === 'priprav') {
    const hlasProgresu = (p) => {
      if (p && p.status === 'progress' && typeof p.progress === 'number') {
        self.postMessage({ druh: 'stahuje', procenta: Math.round(p.progress) });
      }
    };
    // Napřed po grafické kartě: na procesoru je rozpoznávání pomalejší než
    // samo přehrávání a vodítko by se opožďovalo. Když WebGPU není, jede se
    // po procesoru - pomaleji, ale jede.
    try {
      prepis = await pipeline('automatic-speech-recognition', zprava.model, {
        dtype: 'q8',
        device: 'webgpu',
        progress_callback: hlasProgresu,
      });
      self.postMessage({ druh: 'pripraven', kde: 'webgpu' });
      return;
    } catch (chybaGpu) {
      void chybaGpu;
    }
    try {
      prepis = await pipeline('automatic-speech-recognition', zprava.model, {
        dtype: 'q8',
        progress_callback: hlasProgresu,
      });
      self.postMessage({ druh: 'pripraven', kde: 'procesor' });
    } catch (err) {
      self.postMessage({ druh: 'nejde', duvod: String((err && err.message) || err) });
    }
    return;
  }

  if (zprava.druh === 'usek') {
    if (!prepis) return;
    try {
      const vysledek = await prepis(zprava.zvuk, {
        language: 'cs',
        task: 'transcribe',
        chunk_length_s: 30,
        // Bez tohohle si model u ticha vymýšlí celé věty ("Titulky vytvořil…").
        condition_on_previous_text: false,
      });
      self.postMessage({
        druh: 'slyseno',
        text: (vysledek && vysledek.text) || '',
        cas: zprava.cas,
      });
    } catch (err) {
      self.postMessage({ druh: 'nejde', duvod: String((err && err.message) || err) });
    }
  }
};
`;
}

/**
 * Posluchač: bere zvuk (z přehrávače nebo z karty), krájí ho na úseky
 * a posílá je modelu. Vrací slyšená slova s časem.
 */
export class Rozpoznavac {
  private worker: Worker | null = null;
  private kontext: AudioContext | null = null;
  private uzel: ScriptProcessorNode | null = null;
  private zdroj: MediaStreamAudioSourceNode | MediaElementAudioSourceNode | null = null;
  private proud: MediaStream | null = null;
  private vzorky: Float32Array[] = [];
  private naplneno = 0;
  private cas = () => 0;

  constructor(
    private onStav: (stav: StavRozpoznavani) => void,
    private onSlyseno: (slova: SlyseneSlova) => void,
    private model: string = MODEL_VYCHOZI,
  ) {}

  /** Stáhne a připraví model. Dělá se jednou, pak už jen poslouchá. */
  priprav(): void {
    if (this.worker) return;
    try {
      const adresa = URL.createObjectURL(
        new Blob([zdrojWorkeru()], { type: 'text/javascript' }),
      );
      const worker = new Worker(adresa, { type: 'module' });
      this.worker = worker;

      worker.onmessage = (e: MessageEvent) => {
        const z = e.data as {
          druh: string;
          procenta?: number;
          duvod?: string;
          text?: string;
          cas?: number;
        };
        if (z.druh === 'stahuje') this.onStav({ druh: 'stahuje', procenta: z.procenta ?? 0 });
        else if (z.druh === 'pripraven') this.onStav({ druh: 'pripraven' });
        else if (z.druh === 'nejde') this.onStav({ druh: 'nejde', duvod: z.duvod ?? 'neznámá chyba' });
        else if (z.druh === 'slyseno') {
          const slova = (z.text ?? '')
            .split(/\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
          if (slova.length > 0) this.onSlyseno({ slova, cas: z.cas ?? 0 });
        }
      };
      worker.onerror = (e) =>
        this.onStav({ druh: 'nejde', duvod: e.message || 'vlákno s modelem spadlo' });

      this.onStav({ druh: 'stahuje', procenta: 0 });
      worker.postMessage({ druh: 'priprav', model: this.model });
    } catch (err) {
      this.onStav({
        druh: 'nejde',
        duvod: err instanceof Error ? err.message : 'model se nepodařilo spustit',
      });
    }
  }

  /**
   * Poslouchá přehrávač. Zvuk se přitom MUSÍ pustit dál do reproduktorů -
   * `createMediaElementSource` ho z elementu odkloní a bez připojení na výstup
   * by přeposlech oněměl.
   */
  poslouchejPrehravac(zvuk: HTMLAudioElement): void {
    this.rozpoj();
    const kontext = new AudioContext();
    this.kontext = kontext;
    const zdroj = zdrojZElementu(kontext, zvuk);
    this.zdroj = zdroj;
    zdroj.connect(kontext.destination);
    this.napoj(kontext, zdroj, () => zvuk.currentTime);
  }

  /** Poslouchá vstup zvukové karty (režim natáčení). */
  async poslouchejKartu(): Promise<void> {
    this.rozpoj();
    const proud = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.proud = proud;
    const kontext = new AudioContext();
    this.kontext = kontext;
    const zdroj = kontext.createMediaStreamSource(proud);
    this.zdroj = zdroj;
    // Vstup z karty se do reproduktorů nepouští - byla by zpětná vazba.
    const zacatek = performance.now();
    this.napoj(kontext, zdroj, () => (performance.now() - zacatek) / 1000);
  }

  private napoj(kontext: AudioContext, zdroj: AudioNode, cas: () => number) {
    this.cas = cas;
    const uzel = kontext.createScriptProcessor(4096, 1, 1);
    this.uzel = uzel;
    const potreba = VZORKOVANI * USEK_SEKUND;

    uzel.onaudioprocess = (e) => {
      const vstup = e.inputBuffer.getChannelData(0);
      const zmenseno = prevzorkuj(vstup, kontext.sampleRate, VZORKOVANI);
      this.vzorky.push(zmenseno);
      this.naplneno += zmenseno.length;
      if (this.naplneno < potreba) return;

      const usek = new Float32Array(this.naplneno);
      let kam = 0;
      for (const kus of this.vzorky) {
        usek.set(kus, kam);
        kam += kus.length;
      }
      this.vzorky = [];
      this.naplneno = 0;
      // Čas uprostřed úseku - tam je „průměrně" to, co model slyšel.
      this.worker?.postMessage(
        { druh: 'usek', zvuk: usek, cas: Math.max(0, this.cas() - USEK_SEKUND / 2) },
        [usek.buffer],
      );
    };

    zdroj.connect(uzel);
    // ScriptProcessor bez připojeného výstupu v některých prohlížečích vůbec
    // nedostane data. Hlasitost nuly, takže to nikde nezazní.
    const ticho = kontext.createGain();
    ticho.gain.value = 0;
    uzel.connect(ticho);
    ticho.connect(kontext.destination);
    this.onStav({ druh: 'poslouchá' });
  }

  /** Přestane poslouchat. Model zůstává připravený na další spuštění. */
  rozpoj(): void {
    if (this.uzel) {
      this.uzel.onaudioprocess = null;
      this.uzel.disconnect();
      this.uzel = null;
    }
    this.zdroj?.disconnect();
    this.zdroj = null;
    this.proud?.getTracks().forEach((s) => s.stop());
    this.proud = null;
    void this.kontext?.close().catch(() => undefined);
    this.kontext = null;
    this.vzorky = [];
    this.naplneno = 0;
  }

  znic(): void {
    this.rozpoj();
    this.worker?.terminate();
    this.worker = null;
    this.onStav({ druh: 'spi' });
  }
}

/**
 * Jeden element = jeden zdroj. Druhé volání `createMediaElementSource` na týž
 * element prohlížeč odmítne, takže si hotové zdroje pamatujeme.
 */
const zdrojeElementu = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

function zdrojZElementu(
  kontext: AudioContext,
  zvuk: HTMLAudioElement,
): MediaElementAudioSourceNode {
  const hotovy = zdrojeElementu.get(zvuk);
  if (hotovy) return hotovy;
  const novy = kontext.createMediaElementSource(zvuk);
  zdrojeElementu.set(zvuk, novy);
  return novy;
}

/**
 * Převzorkování průměrováním. Na řeč to stačí - jde o to, aby model dostal
 * 16 kHz, ne o studiovou kvalitu.
 */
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
