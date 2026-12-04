/**
 * POSLOUCHÁ PŘEHRÁVAČ A ŘÍKÁ, CO ZROVNA ZAZNĚLO.
 *
 * KLOUZAVÉ OKNO, NE KOUSKY ZA SEBOU (přepis 3. 12. 2026 podle kolegova
 * BookReaderu). Do teď se zvuk krájel na pětivteřinové díly a každý se poslal
 * jednou - jenže slovo přeťaté na hranici se nerozpozná ani v jednom dílu,
 * a mezi dvěma výsledky bylo pět vteřin ticha, ve kterých vodítko nevědělo nic.
 *
 * Teď se v paměti drží POSLEDNÍCH PÁR VTEŘIN zvuku a ty se dokola přepisují
 * znovu a znovu. Každý výsledek tak obsahuje i slova z toho minulého, překrývá
 * se s ním a zarovnání má pořád co navazovat. Když model ještě počítá, pokus
 * se přeskočí; nedohání se fronta.
 *
 * TICHO SE NEPŘEPISUJE. V pauze model vyrábí nesmysly („Titulky od…") a ty
 * se pak v knize někde najdou - přesně tak vodítko odskakovalo.
 *
 * ZVUK MUSÍ DÁL DO REPRODUKTORŮ. `createMediaElementSource` ho z elementu
 * odkloní, takže bez připojení na výstup by přeposlech oněměl.
 */

const KNIHOVNA = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';

/*
 * ČEŠTINA POTŘEBUJE ASPOŇ `base`. `tiny` je sice o sto megabajtů menší, ale
 * na češtině z něj lezou nesmysly - a z nesmyslů se v textu nedá najít nic.
 * Stahuje se jednou a prohlížeč si model nechá.
 */
const MODEL = 'onnx-community/whisper-base';

const VZORKOVANI = 16000;

/** Kolik vteřin zvuku se drží a pořád dokola přepisuje. */
export const OKNO_S = 5;
/** Nejkratší rozestup dvou pokusů. Víc stejně model nestihne. */
export const PRODLEVA_S = 0.6;
/** Pod touhle hlasitostí posledního půlvteřinu se nepřepisuje nic. */
export const TICHO = 0.0012;

export type StavSluchu =
  | { druh: 'spi' }
  | { druh: 'stahuje'; procenta: number }
  | { druh: 'poslouchá' }
  | { druh: 'nejde'; duvod: string };

export type Slyseno = { slova: string[]; cas: number };

/**
 * ODKUD SE POSLOUCHÁ (zadání 4. 12. 2026: „zkusme, ať to bere zvuk default
 * z výstupu počítače").
 *
 * Do teď to uměl jen přehrávač v portálu - WebAudio si odbočilo zvuk přímo
 * z `<audio>` na stránce. To je úzké hrdlo: kdo si stopu pustí v Cubase nebo
 * ve Finderu, nebo kdo natáčí naživo, nemá šanci.
 *
 * `vstup` je proto to samé, co dělá kolegův BookReader: čte zvukový VSTUP
 * počítače. Prohlížeč na macOS neumí odposlechnout výstup přímo - musí vést
 * přes vstupní zařízení. Buď je to Apollo (při natáčení přesně to, co je
 * potřeba), nebo virtuální zařízení BlackHole / Loopback, do kterého se
 * výstup počítače pustí.
 */
export type Zdroj =
  | { druh: 'prehravac'; prvek: HTMLAudioElement }
  | { druh: 'vstup'; deviceId?: string }
  | { druh: 'vystup' };

/**
 * VÝSTUP, NE VSTUP (zadání 4. 12. 2026: „já to ale potřebuju poslouchat
 * z výstupu a ne ze vstupu").
 *
 * Tohle je jediná cesta, jak se v prohlížeči dostat k tomu, co z počítače
 * JDE VEN, bez instalování čehokoliv: sdílení obrazovky se zvukem. Člověk
 * vybere kartu prohlížeče a zaškrtne „Sdílet zvuk karty" - a portál pak
 * slyší přesně to, co z té karty zní.
 *
 * Má to jednu mez, kterou nejde obejít: macOS zvuk CELÉHO počítače
 * prohlížeči nevydá, jen zvuk karty. Co hraje v Cubase nebo v QuickTime,
 * se takhle odposlechnout nedá - na to je potřeba smyčka (BlackHole,
 * Loopback) nebo virtuální kanál na Apollu, a ty se pak vybírají jako
 * vstup. Není to libovůle prohlížeče, systém to prostě jinak nenabízí.
 */
async function proudZVystupu(): Promise<MediaStream> {
  const media = navigator.mediaDevices as MediaDevices & {
    getDisplayMedia?: (o: unknown) => Promise<MediaStream>;
  };
  if (!media.getDisplayMedia) {
    throw new Error('Tenhle prohlížeč sdílení zvuku neumí. Zkus Chrome.');
  }
  // `video: true` je nutné - bez obrazu Chrome kartu ke sdílení vůbec
  // nenabídne. Obraz se hned zahodí, nikam se neposílá.
  const proud = await media.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  proud.getVideoTracks().forEach((t) => t.stop());
  if (proud.getAudioTracks().length === 0) {
    proud.getTracks().forEach((t) => t.stop());
    throw new Error(
      'Sdílení se zapnulo, ale bez zvuku — v okně výběru je dole potřeba zaškrtnout „Sdílet zvuk karty".',
    );
  }
  return proud;
}

/**
 * Zvukové vstupy počítače. Názvy prohlížeč vydá, teprve když člověk jednou
 * povolí mikrofon - bez povolení je seznam bezejmenný a k ničemu.
 */
export async function vstupyZvuku(): Promise<{ id: string; nazev: string }[]> {
  const media = navigator.mediaDevices;
  if (!media?.enumerateDevices) return [];
  try {
    const proud = await media.getUserMedia({ audio: true });
    proud.getTracks().forEach((t) => t.stop());
  } catch {
    // Bez povolení se aspoň zkusí vypsat, co jde.
  }
  const vse = await media.enumerateDevices();
  return vse
    .filter((d) => d.kind === 'audioinput')
    .map((d, i) => ({ id: d.deviceId, nazev: d.label || `Vstup ${i + 1}` }));
}

/**
 * Které zařízení nabídnout samo od sebe. Výstup počítače se dá odposlechnout
 * jen přes smyčku, takže ta má přednost; po ní zvukovka, a teprve nakonec
 * cokoliv ostatního (vestavěný mikrofon je poslední možnost - slyší i to,
 * co si člověk povídá v místnosti).
 */
export function vyberVstup(vstupy: { id: string; nazev: string }[]): string | undefined {
  const podle = (vzor: RegExp) => vstupy.find((v) => vzor.test(v.nazev))?.id;
  return (
    podle(/blackhole|loopback|soundflower|virtual|smy[cč]k|aggregate|multi-?output/i) ??
    podle(/universal audio|apollo|uad/i) ??
    vstupy[0]?.id
  );
}

/**
 * KOLIK TOHO PROŠLO (3. 12. 2026: „nefunguje to" - a nebylo z čeho poznat
 * proč). Když vodítko stojí, můžou za to tři různé věci a zvenčí vypadají
 * stejně: zvuk se neodposlouchává, model neodpovídá, nebo z něj nelezou
 * slova. Tohle to rozlišuje, takže se příště nemusí hádat.
 */
export type Pocty = {
  /** Kolik oken se poslalo modelu. */
  poslano: number;
  /** Kolik se jich vrátilo. */
  odpovedi: number;
  /** Kolikrát byl zvuk tak tichý, že se neposlalo nic. */
  ticho: number;
  /** Kolikrát model vrátil prázdno. */
  prazdnych: number;
  /** Jede model na procesoru, protože se grafická karta neosvědčila? */
  bezGpu: boolean;
  /**
   * Jak hlasitý zvuk právě přichází, 0-1. Tohle je ta první otázka, kterou
   * je potřeba umět zodpovědět: přichází vůbec něco? Dokud tu stojí nula,
   * nemá smysl řešit model ani text.
   */
  hlasitost: number;
};

function zdrojWorkeru(): string {
  return `
import { pipeline, env } from '${KNIHOVNA}';
env.allowLocalModels = false;
env.useBrowserCache = true;

let prepis = null;
let delam = false;
/*
 * WHISPER NA GRAFICE UMÍ MLČET. Pipeline se postaví, inference projde bez
 * chyby a vrátí prázdný řetězec - takže navenek všechno „funguje" a jen se
 * nic neděje. Proto se počítají prázdné odpovědi a po třech za sebou se
 * model postaví znovu na procesoru. Je pomalejší, ale mluví.
 */
let prazdnych = 0;
let bezGpu = false;

async function priprav() {
  if (prepis) return;
  const hlas = (p) => {
    if (p && p.status === 'progress' && typeof p.progress === 'number') {
      self.postMessage({ druh: 'stahuje', procenta: Math.round(p.progress) });
    }
  };
  if (!bezGpu) {
    try {
      prepis = await pipeline('automatic-speech-recognition', '${MODEL}', {
        dtype: 'q8', device: 'webgpu', progress_callback: hlas,
      });
      return;
    } catch (e) { void e; bezGpu = true; }
  }
  prepis = await pipeline('automatic-speech-recognition', '${MODEL}', {
    dtype: 'q8', progress_callback: hlas,
  });
}

self.onmessage = async (e) => {
  const z = e.data;
  try {
    if (z.druh === 'priprav') {
      await priprav();
      self.postMessage({ druh: 'pripraven', bezGpu });
      return;
    }
    if (z.druh === 'okno') {
      if (!prepis || delam) { self.postMessage({ druh: 'volno' }); return; }
      delam = true;
      try {
        const v = await prepis(z.zvuk, { language: 'cs', task: 'transcribe' });
        const text = ((v && v.text) || '').trim();
        self.postMessage({ druh: 'slyseno', text, cas: z.cas, bezGpu });
        if (text) {
          prazdnych = 0;
        } else {
          prazdnych += 1;
          if (prazdnych >= 3 && !bezGpu) {
            bezGpu = true;
            prazdnych = 0;
            prepis = null;
            self.postMessage({ druh: 'prepinam' });
            await priprav();
            self.postMessage({ druh: 'pripraven', bezGpu });
          }
        }
      } finally {
        delam = false;
        self.postMessage({ druh: 'volno' });
      }
    }
  } catch (err) {
    delam = false;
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
  /** Kruhová paměť posledních OKNO_S vteřin. */
  private okno = new Float32Array(VZORKOVANI * OKNO_S);
  private kam = 0;
  private naplneno = 0;
  private zaneprazdnen = false;
  private naposled = -Infinity;
  private proud: MediaStream | null = null;
  private pocty: Pocty = {
    poslano: 0, odpovedi: 0, ticho: 0, prazdnych: 0, bezGpu: false, hlasitost: 0,
  };
  /** Hlasitost se hlásí jen pár krát za vteřinu - ne šedesátkrát. */
  private hlasitostNaposled = 0;

  constructor(
    private onStav: (stav: StavSluchu) => void,
    private onSlyseno: (s: Slyseno) => void,
    private onPocty: (p: Pocty) => void = () => undefined,
  ) {}

  private hlas(): void {
    this.onPocty({ ...this.pocty });
  }

  async zapni(zdroj: Zdroj): Promise<void> {
    if (this.worker) return;

    this.adresa = URL.createObjectURL(
      new Blob([zdrojWorkeru()], { type: 'text/javascript' }),
    );
    const worker = new Worker(this.adresa, { type: 'module' });
    this.worker = worker;

    worker.onmessage = (e: MessageEvent) => {
      const z = e.data as {
        druh: string; procenta?: number; duvod?: string;
        text?: string; cas?: number; bezGpu?: boolean;
      };
      if (z.druh === 'stahuje') this.onStav({ druh: 'stahuje', procenta: z.procenta ?? 0 });
      else if (z.druh === 'prepinam') this.onStav({ druh: 'stahuje', procenta: 0 });
      else if (z.druh === 'pripraven') {
        this.pocty.bezGpu = Boolean(z.bezGpu);
        this.hlas();
        this.onStav({ druh: 'poslouchá' });
      } else if (z.druh === 'volno') this.zaneprazdnen = false;
      else if (z.druh === 'nejde') {
        this.zaneprazdnen = false;
        this.onStav({ druh: 'nejde', duvod: z.duvod ?? 'neznámá chyba' });
      } else if (z.druh === 'slyseno') {
        const slova = (z.text ?? '').split(/\s+/).filter(Boolean);
        this.pocty.odpovedi += 1;
        this.pocty.bezGpu = Boolean(z.bezGpu);
        if (slova.length === 0) this.pocty.prazdnych += 1;
        this.hlas();
        if (slova.length > 0) this.onSlyseno({ slova, cas: z.cas ?? 0 });
      }
    };
    worker.onerror = (e) =>
      this.onStav({ druh: 'nejde', duvod: e.message || 'vlákno s modelem spadlo' });

    this.onStav({ druh: 'stahuje', procenta: 0 });
    worker.postMessage({ druh: 'priprav' });

    // Kontext se vyrábí až tady - po klepnutí na tlačítko, jinak ho prohlížeč
    // nechá uspaný.
    const kontext = new AudioContext();
    this.kontext = kontext;
    if (kontext.state === 'suspended') await kontext.resume();

    let vstup: AudioNode;
    if (zdroj.druh === 'prehravac') {
      let odbocka = zdrojeElementu.get(zdroj.prvek);
      if (!odbocka) {
        odbocka = kontext.createMediaElementSource(zdroj.prvek);
        zdrojeElementu.set(zdroj.prvek, odbocka);
      }
      // ZVUK MUSÍ DÁL DO REPRODUKTORŮ - odbočka ho z elementu odkloní.
      odbocka.connect(kontext.destination);
      vstup = odbocka;
    } else if (zdroj.druh === 'vystup') {
      const proud = await proudZVystupu();
      this.proud = proud;
      vstup = kontext.createMediaStreamSource(proud);
      // Když člověk sdílení zastaví lištou „Přestat sdílet", poslech skončí
      // taky - jinak by vodítko tiše stálo a vypadalo to jako porucha.
      proud.getAudioTracks()[0]?.addEventListener('ended', () => this.vypni());
    } else {
      /*
       * Vstup z počítače. Úpravy zvuku se vypínají: potlačení ozvěny a
       * automatická hlasitost jsou dělané na hovor přes mikrofon a čtenou
       * řeč z monitorů by zdeformovaly.
       *
       * Na výstup se NEPŘIPOJUJE - to by při poslechu z mikrofonu vyrobilo
       * zpětnou vazbu a při smyčce by se zvuk zdvojil.
       */
      const proud = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: zdroj.deviceId ? { exact: zdroj.deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      this.proud = proud;
      vstup = kontext.createMediaStreamSource(proud);
    }

    const uzel = kontext.createScriptProcessor(4096, 1, 1);
    this.uzel = uzel;

    uzel.onaudioprocess = (e) => {
      const kus = prevzorkuj(e.inputBuffer.getChannelData(0), kontext.sampleRate, VZORKOVANI);
      this.pridej(kus);
      this.zmerHlasitost(kus);
      this.zkusPoslat();
    };

    vstup.connect(uzel);
    // Bez připojeného výstupu ScriptProcessor v některých prohlížečích data
    // vůbec nedostane. Hlasitost nuly, takže to nikde nezazní.
    const ticho = kontext.createGain();
    ticho.gain.value = 0;
    uzel.connect(ticho);
    ticho.connect(kontext.destination);
  }

  private pridej(kus: Float32Array): void {
    for (let i = 0; i < kus.length; i += 1) {
      this.okno[this.kam] = kus[i];
      this.kam = (this.kam + 1) % this.okno.length;
    }
    this.naplneno = Math.min(this.okno.length, this.naplneno + kus.length);
  }

  /** Okno srovnané do řady, od nejstaršího po nejnovější. */
  private vyrovnej(): Float32Array {
    const ven = new Float32Array(this.okno.length);
    const zacatek = this.kam;
    ven.set(this.okno.subarray(zacatek), 0);
    ven.set(this.okno.subarray(0, zacatek), this.okno.length - zacatek);
    return ven;
  }

  private tiche(): boolean {
    const kolik = Math.min(this.naplneno, Math.floor(VZORKOVANI * 0.6));
    let soucet = 0;
    for (let i = 0; i < kolik; i += 1) {
      const kde = (this.kam - 1 - i + this.okno.length) % this.okno.length;
      soucet += this.okno[kde] * this.okno[kde];
    }
    return kolik === 0 || Math.sqrt(soucet / kolik) < TICHO;
  }

  /** Hlasitost přicházejícího zvuku - ať je vidět, že vůbec něco chodí. */
  private zmerHlasitost(kus: Float32Array): void {
    let soucet = 0;
    for (let i = 0; i < kus.length; i += 1) soucet += kus[i] * kus[i];
    const ted = performance.now();
    const hlasitost = Math.sqrt(soucet / Math.max(1, kus.length));
    // Špička z posledních chvil, ne okamžitá hodnota - mezi slovy je ticho
    // a ukazatel by poskakoval mezi nulou a maximem.
    this.pocty.hlasitost = Math.max(this.pocty.hlasitost * 0.8, hlasitost);
    if (ted - this.hlasitostNaposled < 250) return;
    this.hlasitostNaposled = ted;
    this.hlas();
  }

  private zkusPoslat(): void {
    if (this.zaneprazdnen || !this.worker) return;
    if (this.naplneno < VZORKOVANI * 1.5) return;
    /*
     * ROZESTUP SE MĚŘÍ HODINAMI, NE ČASEM VE STOPĚ. Když zvukař přetočí
     * zpátky, `currentTime` klesne a rozdíl vyjde záporný - sledování by
     * se zaseklo a nikdy už nic neposlalo.
     */
    const ted = performance.now() / 1000;
    if (ted - this.naposled < PRODLEVA_S) return;
    if (this.tiche()) {
      this.pocty.ticho += 1;
      this.hlas();
      return;
    }

    this.naposled = ted;
    this.pocty.poslano += 1;
    this.hlas();
    this.zaneprazdnen = true;
    const zvuk = this.vyrovnej();
    /*
     * `cas` je konec okna: poslední slovo, které model uslyší, zaznělo teď.
     * Měří se HODINAMI, ne časem ve stopě - pravidla sledování z něj počítají
     * jen rozdíly a u živého vstupu žádná stopa není.
     */
    this.worker.postMessage({ druh: 'okno', zvuk, cas: ted }, [zvuk.buffer]);
  }

  vypni(): void {
    if (this.uzel) {
      this.uzel.onaudioprocess = null;
      this.uzel.disconnect();
      this.uzel = null;
    }
    this.proud?.getTracks().forEach((t) => t.stop());
    this.proud = null;
    // Odbočka z přehrávače se schválně neodpojuje od výstupu - jinak by
    // přehrávač oněměl.
    void this.kontext?.close().catch(() => undefined);
    this.kontext = null;
    this.worker?.terminate();
    this.worker = null;
    if (this.adresa) URL.revokeObjectURL(this.adresa);
    this.adresa = null;
    this.okno = new Float32Array(VZORKOVANI * OKNO_S);
    this.kam = 0;
    this.naplneno = 0;
    this.zaneprazdnen = false;
    this.naposled = -Infinity;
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
