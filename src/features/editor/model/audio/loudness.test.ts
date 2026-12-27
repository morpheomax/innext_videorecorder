import { describe, expect, it } from 'vitest';
import { kWeighting, LoudnessMeter, loudnessGainDb } from './loudness';

function sine(seconds: number, dbfs: number, rate = 48000, frequency = 1000) {
  const amplitude = 10 ** (dbfs / 20);
  return Float32Array.from({ length: Math.round(seconds * rate) }, (_, index) => amplitude * Math.sin((2 * Math.PI * frequency * index) / rate));
}

describe('BS.1770 loudness', () => {
  it('matches the BS.1770 filter coefficients at 48 kHz', () => {
    const [shelf, highpass] = kWeighting(48000);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 6);
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 6);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 6);
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 6);
    expect(highpass.a1).toBeCloseTo(-1.99004745483398, 6);
    expect(highpass.a2).toBeCloseTo(0.99007225036621, 6);
  });

  it('reads -23 LUFS for a stereo 1 kHz sine at -23 dBFS (EBU Tech 3341 case 1)', () => {
    const meter = new LoudnessMeter(48000);
    const tone = sine(20, -23);
    meter.push([tone, tone]);
    expect(meter.integrated()).toBeCloseTo(-23, 1);
  });

  it('works at other sample rates and in chunks', () => {
    const meter = new LoudnessMeter(44100);
    const tone = sine(10, -33, 44100);
    for (let start = 0; start < tone.length; start += 4096) {
      const part = tone.subarray(start, start + 4096);
      meter.push([part, part]);
    }
    expect(meter.integrated()).toBeCloseTo(-33, 0);
  });

  it('gates quiet passages (EBU Tech 3341 case 3 style)', () => {
    const meter = new LoudnessMeter(48000);
    for (const [seconds, level] of [[10, -36], [60, -23], [10, -36]] as const) {
      const tone = sine(seconds, level);
      meter.push([tone, tone]);
    }
    expect(meter.integrated()).toBeCloseTo(-23, 0);
    const silent = new LoudnessMeter(48000);
    silent.push([new Float32Array(48000)]);
    expect(silent.integrated()).toBe(Number.NEGATIVE_INFINITY);
    // 80 s of 48 kHz audio: slow when the whole suite runs in parallel.
  }, 20_000);

  it('computes gain toward a target under a -1 dB peak ceiling', () => {
    expect(loudnessGainDb(-30, 0.1, -14)).toBe(16);
    // Peak at -6 dBFS: only 5 dB of room before -1 dB.
    expect(loudnessGainDb(-30, 0.5, -14)).toBe(5);
    expect(loudnessGainDb(Number.NEGATIVE_INFINITY, 0, -14)).toBeNull();
  });
});
