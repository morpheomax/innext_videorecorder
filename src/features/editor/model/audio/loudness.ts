import { t } from '../../../../i18n';
/**
 * Integrated loudness (ITU-R BS.1770-4 / EBU R128) with a streaming meter: K-weighting,
 * 400 ms blocks with 75% overlap, absolute gate at -70 LUFS and relative gate at -10 LU.
 * Mono and stereo channels weigh 1 (surround weights are not needed here).
 */

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * K-weighting filters for any sample rate, derived from the analog prototype like
 * libebur128 (at 48 kHz this gives the BS.1770 table coefficients).
 */
export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  // Stage 1: high shelf, about +4 dB above 1.7 kHz (head effect).
  let k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Biquad = {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
  // Stage 2: high pass at about 38 Hz (RLB curve).
  k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  const highpass: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
  return [shelf, highpass];
}

/** Loudness of a mean-square sum (already channel-weighted), in LUFS. */
function toLufs(meanSquare: number) {
  return meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : Number.NEGATIVE_INFINITY;
}

export class LoudnessMeter {
  private readonly filters: [Biquad, Biquad];
  /** Per channel: x1, x2, y1, y2 for each of the two stages. */
  private readonly state: Float64Array[] = [];
  private readonly blockSize: number;
  /** Mean square per 100 ms sub-block, summed over channels. */
  private readonly subBlocks: number[] = [];
  private current = 0;
  private filled = 0;
  private peak = 0;

  constructor(private readonly sampleRate: number, private readonly weighted = true) {
    this.filters = kWeighting(sampleRate);
    this.blockSize = Math.max(1, Math.round(sampleRate / 10));
  }

  /** Adds samples (one array per channel, same length). */
  push(channels: Float32Array[]) {
    const length = channels[0]?.length ?? 0;
    while (this.state.length < channels.length) {
      this.state.push(new Float64Array(8));
    }
    const [s1, s2] = this.filters;
    for (let index = 0; index < length; index += 1) {
      let sum = 0;
      for (let channel = 0; channel < channels.length; channel += 1) {
        const x = channels[channel][index];
        const abs = Math.abs(x);
        if (abs > this.peak) {
          this.peak = abs;
        }
        let y = x;
        if (this.weighted) {
          const st = this.state[channel];
          const y1 = s1.b0 * x + s1.b1 * st[0] + s1.b2 * st[1] - s1.a1 * st[2] - s1.a2 * st[3];
          st[1] = st[0];
          st[0] = x;
          st[3] = st[2];
          st[2] = y1;
          y = s2.b0 * y1 + s2.b1 * st[4] + s2.b2 * st[5] - s2.a1 * st[6] - s2.a2 * st[7];
          st[5] = st[4];
          st[4] = y1;
          st[7] = st[6];
          st[6] = y;
        }
        sum += y * y;
      }
      this.current += sum;
      this.filled += 1;
      if (this.filled === this.blockSize) {
        this.subBlocks.push(this.current / this.blockSize);
        this.current = 0;
        this.filled = 0;
      }
    }
  }

  /** Sample peak seen so far (0..1+). */
  get samplePeak() {
    return this.peak;
  }

  /** Gated integrated loudness in LUFS (-Infinity for silence or under 400 ms). */
  integrated() {
    const blocks: number[] = [];
    for (let index = 0; index + 4 <= this.subBlocks.length; index += 1) {
      blocks.push((this.subBlocks[index] + this.subBlocks[index + 1] + this.subBlocks[index + 2] + this.subBlocks[index + 3]) / 4);
    }
    const absolute = blocks.filter((block) => toLufs(block) > -70);
    if (absolute.length === 0) {
      return Number.NEGATIVE_INFINITY;
    }
    const relativeGate = toLufs(absolute.reduce((sum, block) => sum + block, 0) / absolute.length) - 10;
    const gated = absolute.filter((block) => toLufs(block) > relativeGate);
    return toLufs(gated.reduce((sum, block) => sum + block, 0) / gated.length);
  }
}

export const LOUDNESS_TARGETS = [
  { value: 'peak', label: t('Pico a -1 dB'), lufs: null },
  { value: '-14', label: '-14 LUFS (YouTube, redes)', lufs: -14 },
  { value: '-16', label: '-16 LUFS (voz, podcast)', lufs: -16 },
  { value: '-23', label: '-23 LUFS (TV, EBU R128)', lufs: -23 },
] as const;

export type LoudnessTarget = (typeof LOUDNESS_TARGETS)[number]['value'];

/**
 * Gain (dB) to reach a loudness target without pushing the sample peak over -1 dBFS.
 * Null when the measurement is silent.
 */
export function loudnessGainDb(lufs: number, samplePeak: number, target: number, ceilingDb = -1) {
  if (!Number.isFinite(lufs) || samplePeak <= 0) {
    return null;
  }
  const peakDb = 20 * Math.log10(samplePeak);
  const gain = Math.min(target - lufs, ceilingDb - peakDb);
  return Math.round(Math.min(24, Math.max(-24, gain)) * 10) / 10;
}
