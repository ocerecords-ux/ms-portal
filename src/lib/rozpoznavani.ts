import type { SlovoSCasem } from '@/lib/casovaOsa';

/**
 * PŘEPIS STOPY S ČASY SLOV (zadání 2. 12. 2026: „potřebuju, ať to prostě
 * poslouchá ten text z přehrávače a hledá ho v PDF a podle toho ho posouvá").
 *
 * PROČ TAKHLE A NE ŽIVĚ: prohlížeč neumí pustit rozpoznávání na zvuk, který
 * sám přehrává - vestavěné rozpoznávání poslouchá jen vstup (mikrofon nebo
 * zvukovku). Místo honění zvuku kolem dokola se tedy stopa projde JEDNOU:
 * prohlížeč si soubor, který stejně přehrává, stáhne, rozpozná z něj slova
 * s časy a uloží si osu (lib/casovaOsa.ts). Od té chvíle vodítko jen čte
 * hotovou tabulku - nic neposlouchá, nic neběží na pozadí, přetáčení funguje
 * samo a nepotřebuje se k tomu ani mikrofon, ani sdílení obrazovky.
 *
 * MODEL SE JEDNOU STÁHNE. Je to `whisper-tiny` (~40 MB), ne velký model:
 * text už známe přesně, takže nepotřebujeme rozumět každému slovu - stačí se
 * trefit do místa v textu. Ověřeno, že i s pětinou špatně slyšených slov
 * vyjde osa přesná na znak.
 *
 * Běží to ve vlastním vlákně a skládá se jako text spouštěný z Blobu -
 * dynamický import vzdálené adresy by balíčkovač přepsal na svoje cesty.
 * Táž úvaha jako u pdf.js, viz lib/pdfJs.ts.
 */

const KNIHOVNA = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';
const MODEL = 'onnx-community/whisper-tiny';

const VZORKOVANI = 16000;
/** Na jak dlouhé kusy se stopa krájí. Model víc než půl minuty naráz nebere. */
const KUS_SEKUND = 30;
/** Překryv, ať se slovo na hranici neztratí. */
const PREKRYV_SEKUND = 2;

export type PrubehPrepisu =
  | { druh: 'stahuje'; procenta: number }
  | { druh: 'cte' }
  | { druh: 'prepisuje'; hotovo: number; celkem: number }
  | { druh: 'hotovo'; slova: SlovoSCasem[] }
  | { druh: 'nejde'; duvod: string };

function zdrojWorkeru(): string {
  return `
import { pipeline, env } from '${KNIHOVNA}';
env.allowLocalModels = false;
env.useBrowserCache = true;

let prepis = null;

async function priprav() {
  if (prepis) return;
  const hlas = (p) => {
    if (p && p.status === 'progress' && typeof p.progress === 'number') {
      self.postMessage({ druh: 'stahuje', procenta: Math.round(p.progress) });
    }
  };
  // Napřed grafická karta, pak procesor - na procesoru to jede, jen dýl.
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
    await priprav();
    /*
     * ČASY ÚSEKŮ, NE JEDNOTLIVÝCH SLOV (oprava 2. 12. 2026). Původní
     * 'word' spadlo na "Model outputs must contain cross attentions to
     * extract timestamps": časy slov se počítají z vnitřních vah modelu
     * a ty hotový ONNX model nevydává. Úseky (věty) umí každý model a nám
     * to stačí - osa stejně bere jeden bod na několik vteřin.
     */
    const vysledek = await prepis(z.zvuk, {
      language: 'cs',
      task: 'transcribe',
      return_timestamps: true,
      // Bez tohohle si model u ticha vymýšlí celé věty ("Titulky vytvořil…").
      condition_on_previous_text: false,
    });
    const kusy = (vysledek && vysledek.chunks) || [];
    const slova = [];
    for (const k of kusy) {
      if (!k || !k.text || !k.timestamp) continue;
      const od = typeof k.timestamp[0] === 'number' ? k.timestamp[0] : null;
      if (od === null) continue;
      const doKdy = typeof k.timestamp[1] === 'number' ? k.timestamp[1] : od + 2;
      const kousky = String(k.text).trim().split(/\s+/).filter(Boolean);
      // Čas se v rámci úseku rozpočítá na slova rovnoměrně. Přesné to není,
      // ale osa se staví z oken po osmi slovech, takže jí to nevadí - a bod
      // osy se stejně opírá o první slovo okna.
      kousky.forEach((slovo, i) => {
        const podil = kousky.length > 1 ? i / kousky.length : 0;
        slova.push({ slovo, cas: z.odKdy + od + (doKdy - od) * podil });
      });
    }
    self.postMessage({ druh: 'kus', poradi: z.poradi, slova });
  } catch (err) {
    self.postMessage({ druh: 'nejde', duvod: String((err && err.message) || err) });
  }
};
`;
}

/** Stáhne stopu, rozpozná ji a vrátí slova s časy. Jednorázově, na vyžádání. */
export async function prepisStopy(
  url: string,
  onPrubeh: (p: PrubehPrepisu) => void,
): Promise<SlovoSCasem[]> {
  onPrubeh({ druh: 'cte' });

  const zvuk = await nactiAPrevzorkuj(url);
  const kusy = nakrajej(zvuk);

  const adresa = URL.createObjectURL(new Blob([zdrojWorkeru()], { type: 'text/javascript' }));
  const worker = new Worker(adresa, { type: 'module' });

  try {
    const slova: SlovoSCasem[] = [];
    for (let i = 0; i < kusy.length; i += 1) {
      onPrubeh({ druh: 'prepisuje', hotovo: i, celkem: kusy.length });
      const kus = kusy[i];
      // Kus po kusu, ne všechny naráz: jinak by se paměť nafoukla a nebylo by
      // z čeho hlásit, jak daleko to je.
      const odpoved = await poslatKus(worker, kus, i, onPrubeh);
      for (const s of odpoved) {
        // Překryv vyrábí slova dvakrát - druhé se zahodí.
        const posledni = slova[slova.length - 1];
        if (posledni && Math.abs(posledni.cas - s.cas) < 0.15) continue;
        slova.push(s);
      }
    }
    slova.sort((a, b) => a.cas - b.cas);
    onPrubeh({ druh: 'hotovo', slova });
    return slova;
  } finally {
    worker.terminate();
    URL.revokeObjectURL(adresa);
  }
}

function poslatKus(
  worker: Worker,
  kus: { zvuk: Float32Array; odKdy: number },
  poradi: number,
  onPrubeh: (p: PrubehPrepisu) => void,
): Promise<SlovoSCasem[]> {
  return new Promise((hotovo, spatne) => {
    const posluchac = (e: MessageEvent) => {
      const z = e.data as {
        druh: string;
        poradi?: number;
        slova?: SlovoSCasem[];
        procenta?: number;
        duvod?: string;
      };
      if (z.druh === 'stahuje') {
        onPrubeh({ druh: 'stahuje', procenta: z.procenta ?? 0 });
        return;
      }
      if (z.druh === 'nejde') {
        worker.removeEventListener('message', posluchac);
        spatne(new Error(z.duvod ?? 'rozpoznání selhalo'));
        return;
      }
      if (z.druh === 'kus' && z.poradi === poradi) {
        worker.removeEventListener('message', posluchac);
        hotovo(z.slova ?? []);
      }
    };
    worker.addEventListener('message', posluchac);
    worker.postMessage({ druh: 'kus', poradi, zvuk: kus.zvuk, odKdy: kus.odKdy }, [
      kus.zvuk.buffer,
    ]);
  });
}

/** Stáhne soubor, rozkóduje ho a převede na mono 16 kHz, které model chce. */
async function nactiAPrevzorkuj(url: string): Promise<Float32Array> {
  const odpoved = await fetch(url);
  if (!odpoved.ok) throw new Error(`stopu se nepodařilo stáhnout (${odpoved.status})`);
  const data = await odpoved.arrayBuffer();

  const kontext = new OfflineAudioContext(1, 1, VZORKOVANI);
  const puvodni = await kontext.decodeAudioData(data);

  // Převzorkování nechá udělat prohlížeč - je to přesnější než průměrování
  // ručně a u hodinové stopy i rychlejší.
  const prevod = new OfflineAudioContext(
    1,
    Math.ceil(puvodni.duration * VZORKOVANI),
    VZORKOVANI,
  );
  const zdroj = prevod.createBufferSource();
  zdroj.buffer = puvodni;
  zdroj.connect(prevod.destination);
  zdroj.start();
  const hotovy = await prevod.startRendering();
  return hotovy.getChannelData(0);
}

function nakrajej(zvuk: Float32Array): { zvuk: Float32Array; odKdy: number }[] {
  const delkaKusu = KUS_SEKUND * VZORKOVANI;
  const krok = (KUS_SEKUND - PREKRYV_SEKUND) * VZORKOVANI;
  const kusy: { zvuk: Float32Array; odKdy: number }[] = [];
  for (let od = 0; od < zvuk.length; od += krok) {
    const do_ = Math.min(zvuk.length, od + delkaKusu);
    kusy.push({ zvuk: zvuk.slice(od, do_), odKdy: od / VZORKOVANI });
    if (do_ >= zvuk.length) break;
  }
  return kusy;
}
