import { describe, expect, it } from 'vitest';
import { LoudnessMeter } from '../../features/editor/model/audio/loudness';
import { joinSentences, polishVoice, roomTone, trimSilence, VOICE_LUFS } from './voice-polish';

const RATE = 22050;

function tone(seconds: number, amplitude = 0.3, frequency = 220) {
  return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, index) => amplitude * Math.sin((2 * Math.PI * frequency * index) / RATE));
}

function padded(core: Float32Array, before: number, after: number) {
  const out = new Float32Array(Math.round(before * RATE) + core.length + Math.round(after * RATE));
  out.set(core, Math.round(before * RATE));
  return out;
}

describe('voice polish', () => {
  it('cuts the model silence around a sentence, keeping 30 ms', () => {
    const trimmed = trimSilence(padded(tone(0.5), 0.4, 0.3), RATE);
    expect(trimmed.length / RATE).toBeCloseTo(0.56, 2);
    expect(trimSilence(new Float32Array(1000), RATE).length).toBe(0);
  });

  it('joins sentences with the given pauses and no clicks at the edges', () => {
    const joined = joinSentences([tone(0.2, 0.5), tone(0.3, 0.5)], [0.4], RATE);
    expect(joined.length).toBe(Math.round(0.2 * RATE) + Math.round(0.4 * RATE) + Math.round(0.3 * RATE));
    expect(Math.abs(joined[0])).toBeLessThan(0.01);
    expect(Math.abs(joined[Math.round(0.2 * RATE) - 1])).toBeLessThan(0.01);
    const gap = joined.subarray(Math.round(0.2 * RATE) + 10, Math.round(0.6 * RATE) - 10);
    expect(Math.max(...gap.map(Math.abs))).toBe(0);
  });

  it('brings the voice to -16 LUFS without going over -1 dBFS, with a faint room tone in the pauses', () => {
    const quiet = joinSentences([tone(1.5, 0.05), tone(1.5, 0.05, 330)], [0.5], RATE);
    const polished = polishVoice(quiet, RATE);
    const meter = new LoudnessMeter(RATE);
    meter.push([polished, polished]);
    expect(meter.integrated()).toBeGreaterThan(VOICE_LUFS - 1.5);
    expect(meter.integrated()).toBeLessThan(VOICE_LUFS + 0.5);
    expect(meter.samplePeak).toBeLessThan(10 ** (-1 / 20) + 0.01);
    const pause = polished.subarray(Math.round(1.6 * RATE), Math.round(1.9 * RATE));
    const rms = Math.sqrt(pause.reduce((sum, value) => sum + value * value, 0) / pause.length);
    expect(20 * Math.log10(rms)).toBeGreaterThan(-80);
    expect(20 * Math.log10(rms)).toBeLessThan(-55);
  });

  it('makes the same room tone for the same length', () => {
    expect(roomTone(500)).toEqual(roomTone(500));
  });
});
