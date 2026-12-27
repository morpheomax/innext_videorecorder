import { t } from '../../i18n';
/**
 * Sound effects synthesized in code (no recordings, no licenses): whooshes on cuts, pops when
 * a graphic appears, clicks, a bass hit, a bell, a riser and typing. Deterministic: the same
 * sound is always the same samples, so it can be cached and tested.
 */
import { encodeWav } from '../speech/text-to-speech';

export type SfxSound = 'whoosh' | 'swipe' | 'pop' | 'click' | 'hit' | 'ding' | 'success' | 'rise' | 'typing';

export const SFX_RATE = 44100;

export const SFX_SOUNDS: Array<{ id: SfxSound; label: string; hint: string; duration: number }> = [
  { id: 'whoosh', label: t('Whoosh'), hint: t('Aire que pasa: cambios de escena y transiciones'), duration: 0.6 },
  { id: 'swipe', label: t('Swipe'), hint: t('Whoosh corto y agudo: textos o tarjetas que entran deslizando'), duration: 0.32 },
  { id: 'pop', label: t('Pop'), hint: t('Burbuja: iconos, stickers o palabras que aparecen'), duration: 0.16 },
  { id: 'click', label: t('Clic'), hint: t('Clic de mouse o tecla: botones, checks, pasos'), duration: 0.06 },
  { id: 'hit', label: t('Golpe'), hint: t('Golpe grave: el gancho, una cifra o un titular fuerte'), duration: 0.9 },
  { id: 'ding', label: t('Ding'), hint: t('Campana: una idea, una notificacion o el resultado'), duration: 1.3 },
  { id: 'success', label: t('Exito'), hint: t('Dos notas que suben: algo logrado o la llamada a la accion'), duration: 0.75 },
  { id: 'rise', label: t('Subida'), hint: t('Tension que sube: antes de revelar algo'), duration: 1.5 },
  { id: 'typing', label: t('Tecleo'), hint: t('Teclas: codigo o un chat que se escribe'), duration: 1.2 },
];

export function isSfxSound(value: unknown): value is SfxSound {
  return SFX_SOUNDS.some((sound) => sound.id === value);
}

/** Small deterministic noise source (the same sound every time). */
function noise(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };
}

/** State-variable filter: band-pass output for a cutoff that can move every sample. */
function bandPass(q = 0.6) {
  let low = 0;
  let band = 0;
  return (input: number, cutoff: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(cutoff, SFX_RATE / 6)) / SFX_RATE);
    low += f * band;
    const high = input - low - q * band;
    band += f * high;
    return band;
  };
}

/** One-pole low-pass. */
function lowPass(cutoff: number) {
  const a = Math.exp((-2 * Math.PI * cutoff) / SFX_RATE);
  let y = 0;
  return (input: number) => (y = (1 - a) * input + a * y);
}

const sweep = (from: number, to: number, t: number) => from * Math.pow(to / from, Math.min(1, Math.max(0, t)));

function render(seconds: number, sample: (time: number, index: number) => number) {
  const out = new Float32Array(Math.round(seconds * SFX_RATE));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = sample(index / SFX_RATE, index);
  }
  return out;
}

/** Air noise whose band moves up then down; the loudest point is at peak (0..1). */
function whoosh(seconds: number, low: number, high: number, peak: number, seed: number) {
  const rnd = noise(seed);
  const filter = bandPass(0.5);
  return render(seconds, (time) => {
    const t = time / seconds;
    const env = t < peak ? Math.pow(t / peak, 2) : Math.pow(1 - (t - peak) / (1 - peak), 1.6);
    const cutoff = t < peak ? sweep(low, high, t / peak) : sweep(high, low * 1.6, (t - peak) / (1 - peak));
    return filter(rnd(), cutoff) * env * 2.2;
  });
}

function tone(time: number, freq: number) {
  return Math.sin(2 * Math.PI * freq * time);
}

function bell(seconds: number, base: number, partials: Array<[number, number, number]>) {
  return render(seconds, (time) => partials.reduce((sum, [ratio, gain, decay]) => sum + tone(time, base * ratio) * gain * Math.exp(-time * decay), 0) * Math.min(1, time * 400));
}

function click(time: number, rnd: () => number, filter: (input: number, cutoff: number) => number, freq = 2200) {
  const env = Math.exp(-time * 260);
  return (filter(rnd(), 4200) * 1.6 + tone(time, freq) * 0.5) * env;
}

function synthesize(sound: SfxSound): Float32Array {
  switch (sound) {
    case 'whoosh':
      return whoosh(0.6, 260, 3200, 0.58, 7);
    case 'swipe':
      return whoosh(0.32, 700, 6000, 0.45, 11);
    case 'pop':
      return render(0.16, (time) => {
        const phase = 2 * Math.PI * (900 * 0.025 * (1 - Math.exp(-time / 0.025)) + 260 * time);
        return Math.sin(phase) * Math.min(1, time * 900) * Math.exp(-time * 34);
      });
    case 'click': {
      const rnd = noise(3);
      const filter = bandPass(0.4);
      return render(0.06, (time) => click(time, rnd, filter));
    }
    case 'hit': {
      const rnd = noise(5);
      const smooth = lowPass(900);
      return render(0.9, (time) => {
        const phase = 2 * Math.PI * (40 * time + (130 - 40) * 0.06 * (1 - Math.exp(-time / 0.06)));
        const body = Math.sin(phase) * Math.exp(-time * 4.5);
        const crack = smooth(rnd()) * Math.exp(-time * 30) * 2.5;
        return (body + crack) * Math.min(1, time * 600);
      });
    }
    case 'ding':
      return bell(1.3, 1046.5, [
        [1, 0.7, 3.2],
        [2.76, 0.25, 6],
        [5.4, 0.12, 10],
        [2, 0.18, 4],
      ]);
    case 'success': {
      const notes: Array<[number, number]> = [
        [0, 784],
        [0.14, 1174.7],
      ];
      return render(0.75, (time) =>
        notes.reduce((sum, [at, freq]) => {
          const local = time - at;
          if (local < 0) {
            return sum;
          }
          const env = Math.min(1, local * 300) * Math.exp(-local * 5.5);
          return sum + (tone(local, freq) * 0.7 + tone(local, freq * 2) * 0.18 + tone(local, freq * 3) * 0.08) * env;
        }, 0),
      );
    }
    case 'rise': {
      const rnd = noise(9);
      const filter = bandPass(0.35);
      return render(1.5, (time) => {
        const t = time / 1.5;
        const env = Math.pow(t, 1.8) * (t > 0.96 ? (1 - t) / 0.04 : 1);
        const phase = 2 * Math.PI * (180 * 1.5 * (Math.pow(7, t) - 1)) / Math.log(7);
        return (filter(rnd(), sweep(300, 7000, t)) * 1.6 + Math.sin(phase) * 0.35) * env;
      });
    }
    case 'typing': {
      const rnd = noise(13);
      const filter = bandPass(0.4);
      const gap = noise(17);
      const hits: Array<[number, number]> = [];
      for (let at = 0.02; at < 1.1; at += 0.075 + (gap() + 1) * 0.04) {
        hits.push([at, 1700 + (gap() + 1) * 700]);
      }
      return render(1.2, (time) => {
        let value = 0;
        for (const [at, freq] of hits) {
          const local = time - at;
          if (local >= 0 && local < 0.05) {
            value += click(local, rnd, filter, freq) * 0.8;
          }
        }
        return value;
      });
    }
  }
}

/** Peak-normalized samples of a sound (peak 0.9). */
export function sfxSamples(sound: SfxSound): Float32Array {
  const samples = synthesize(sound);
  let peak = 0;
  for (const value of samples) {
    peak = Math.max(peak, Math.abs(value));
  }
  if (peak > 0) {
    const gain = 0.9 / peak;
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] *= gain;
    }
  }
  return samples;
}

/** WAV file of a sound. */
export function sfxWav(sound: SfxSound): Blob {
  return encodeWav(sfxSamples(sound), SFX_RATE);
}
