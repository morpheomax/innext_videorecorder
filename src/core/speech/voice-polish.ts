/**
 * Makes a generated voice sound recorded rather than synthesized: each sentence is trimmed of
 * the model's own silence and joined with natural pauses (soft fades, no clicks), then the whole
 * take gets a light voice chain (low cut, presence, less hiss, gentle compression), is set to
 * -16 LUFS like a podcast voice, and carries a faint room tone instead of digital silence.
 * Pure functions on samples, so they run in the voice worker and in unit tests.
 */
import { LoudnessMeter, loudnessGainDb } from '../../features/editor/model/audio/loudness';

/** Loudness of the finished voice, LUFS. */
export const VOICE_LUFS = -16;

/** First and last sample above -45 dBFS, keeping 30 ms around the speech. */
export function trimSilence(samples: Float32Array, sampleRate: number, thresholdDb = -45, keepSeconds = 0.03) {
  const threshold = 10 ** (thresholdDb / 20);
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) {
    start += 1;
  }
  if (start >= samples.length) {
    return samples.subarray(0, 0);
  }
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < threshold) {
    end -= 1;
  }
  const keep = Math.round(keepSeconds * sampleRate);
  return samples.subarray(Math.max(0, start - keep), Math.min(samples.length, end + 1 + keep));
}

/** Sentences joined with the given pauses (seconds), each edge faded over 8 ms. */
export function joinSentences(chunks: Float32Array[], pauses: number[], sampleRate: number) {
  const fade = Math.max(1, Math.round(0.008 * sampleRate));
  const gaps = chunks.map((_, index) => (index < chunks.length - 1 ? Math.round((pauses[index] ?? 0.32) * sampleRate) : 0));
  const total = chunks.reduce((sum, chunk, index) => sum + chunk.length + gaps[index], 0);
  const out = new Float32Array(total);
  let offset = 0;
  chunks.forEach((chunk, index) => {
    out.set(chunk, offset);
    const edge = Math.min(fade, Math.floor(chunk.length / 2));
    for (let step = 0; step < edge; step += 1) {
      const gain = step / edge;
      out[offset + step] *= gain;
      out[offset + chunk.length - 1 - step] *= gain;
    }
    offset += chunk.length + gaps[index];
  });
  return out;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ cookbook filters. */
function biquad(kind: 'highpass' | 'peak' | 'highshelf', frequency: number, sampleRate: number, gainDb = 0, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w);
  const sin = Math.sin(w);
  const a = 10 ** (gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (kind === 'highpass') {
    const alpha = sin / (2 * q);
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = (1 + cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (kind === 'peak') {
    const alpha = sin / (2 * q);
    b0 = 1 + alpha * a;
    b1 = -2 * cos;
    b2 = 1 - alpha * a;
    a0 = 1 + alpha / a;
    a1 = -2 * cos;
    a2 = 1 - alpha / a;
  } else {
    const alpha = (sin / 2) * Math.SQRT2;
    const root = 2 * Math.sqrt(a) * alpha;
    b0 = a * (a + 1 + (a - 1) * cos + root);
    b1 = -2 * a * (a - 1 + (a + 1) * cos);
    b2 = a * (a + 1 + (a - 1) * cos - root);
    a0 = a + 1 - (a - 1) * cos + root;
    a1 = 2 * (a - 1 - (a + 1) * cos);
    a2 = a + 1 - (a - 1) * cos - root;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function filter(samples: Float32Array, f: Biquad) {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const x = samples[index];
    const y = f.b0 * x + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    samples[index] = y;
  }
}

/** Gentle 3:1 compression above -20 dBFS (5 ms attack, 120 ms release), on the signal level. */
function compress(samples: Float32Array, sampleRate: number, thresholdDb = -20, ratio = 3) {
  const attack = Math.exp(-1 / (0.005 * sampleRate));
  const release = Math.exp(-1 / (0.12 * sampleRate));
  let envelope = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const level = Math.abs(samples[index]);
    envelope = level > envelope ? attack * envelope + (1 - attack) * level : release * envelope + (1 - release) * level;
    const db = 20 * Math.log10(envelope + 1e-9);
    if (db > thresholdDb) {
      samples[index] *= 10 ** ((thresholdDb + (db - thresholdDb) / ratio - db) / 20);
    }
  }
}

/** Peak limiter at -1 dBFS: 2 ms look-ahead (the gain is down before the peak arrives), 60 ms release. */
function limit(samples: Float32Array, sampleRate: number, ceilingDb = -1) {
  const ceiling = 10 ** (ceilingDb / 20);
  const look = Math.max(1, Math.round(0.002 * sampleRate));
  const needed = new Float32Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const level = Math.abs(samples[index]);
    needed[index] = level > ceiling ? ceiling / level : 1;
  }
  // Each sample takes the lowest gain needed in the next 2 ms, then the gain recovers slowly.
  const release = 1 - Math.exp(-1 / (0.06 * sampleRate));
  let gain = 1;
  const queue: number[] = [];
  for (let index = 0; index < samples.length + look; index += 1) {
    if (index < samples.length) {
      while (queue.length && needed[queue[queue.length - 1]] >= needed[index]) {
        queue.pop();
      }
      queue.push(index);
    }
    const at = index - look;
    if (at < 0) {
      continue;
    }
    while (queue.length && queue[0] < at) {
      queue.shift();
    }
    const target = queue.length ? needed[queue[0]] : 1;
    gain = target < gain ? target : gain + (target - gain) * release;
    samples[at] *= gain;
  }
}

/** A faint pink-noise room tone (about -62 dBFS), the same for the same length. */
export function roomTone(length: number, levelDb = -62, seed = 1) {
  const out = new Float32Array(length);
  let state = seed >>> 0 || 1;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  const gain = 10 ** (levelDb / 20) * 3.5;
  for (let index = 0; index < length; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const white = ((state >>> 0) / 4294967296) * 2 - 1;
    // Paul Kellet's economy pink filter.
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    out[index] = (b0 + b1 + b2 + white * 0.1848) * gain * 0.25;
  }
  return out;
}

/** The voice chain, in place: EQ, compression, loudness to -16 LUFS (peak under -1 dBFS), room tone. */
export function polishVoice(samples: Float32Array, sampleRate: number, options: { lufs?: number; room?: boolean } = {}) {
  filter(samples, biquad('highpass', 70, sampleRate));
  filter(samples, biquad('peak', 3000, sampleRate, 2, 1));
  filter(samples, biquad('highshelf', 8000, sampleRate, -1.5));
  compress(samples, sampleRate);
  const meter = new LoudnessMeter(sampleRate);
  meter.push([samples, samples]);
  // Gain to the target with up to 6 dB of headroom borrowed from the limiter (short peaks only).
  const gainDb = loudnessGainDb(meter.integrated(), meter.samplePeak, options.lufs ?? VOICE_LUFS, 5);
  if (gainDb !== null) {
    const gain = 10 ** (gainDb / 20);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] *= gain;
    }
    limit(samples, sampleRate);
  }
  if (options.room !== false) {
    const tone = roomTone(samples.length);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] += tone[index];
    }
  }
  return samples;
}
