import { describe, expect, it } from 'vitest';
import { SFX_RATE, SFX_SOUNDS, isSfxSound, sfxSamples } from './sfx-synth';

describe('synthesized sound effects', () => {
  it('makes every sound with its length, peak-normalized and without silence at the start', () => {
    for (const sound of SFX_SOUNDS) {
      const samples = sfxSamples(sound.id);
      expect(samples.length).toBe(Math.round(sound.duration * SFX_RATE));
      const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      expect(peak).toBeCloseTo(0.9, 3);
      expect(samples.every(Number.isFinite)).toBe(true);
      // Sound starts within 60 ms (whoosh/rise build up, so their threshold is low).
      const first = samples.findIndex((value) => Math.abs(value) > 0.01);
      expect(first, sound.id).toBeLessThan(sound.id === 'rise' || sound.id === 'whoosh' ? SFX_RATE * 0.3 : SFX_RATE * 0.06);
    }
  });

  it('is deterministic and knows its sounds', () => {
    expect(sfxSamples('typing')).toEqual(sfxSamples('typing'));
    expect(isSfxSound('pop')).toBe(true);
    expect(isSfxSound('boom')).toBe(false);
  });
});
