import { describe, expect, it } from 'vitest';
import { dbToGain, duckGain, fadeShape, gainToDb, hasAudioProcessing, levelAt, normalizeGainDb, volumeFromY, volumeToY } from './audio';
import { clipAudioGain } from '../../../../core/engine/composition';
import type { EditorClip } from '../../types';

function clip(extra: Partial<EditorClip> = {}): EditorClip {
  return { id: 'a', name: 'a', kind: 'audio', trackId: 'audio-1', startTime: 0, trimStart: 0, trimEnd: 10, duration: 10, volume: 1, muted: false, ...extra };
}

/** 50 peaks per second: `level` between from and to seconds, silence elsewhere. */
function peaks(seconds: number, from: number, to: number, level = 0.5) {
  return Float32Array.from({ length: seconds * 50 }, (_, index) => (index / 50 >= from && index / 50 < to ? level : 0));
}

describe('levels', () => {
  it('converts decibels', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(gainToDb(0.5)).toBeCloseTo(-6.02, 2);
  });

  it('normalizes the loudest peak inside the trim range', () => {
    const data = peaks(10, 2, 3, 0.25);
    data[450] = 1; // loud peak at 9 s, outside the trim
    expect(normalizeGainDb(data, clip({ trimEnd: 5 }))).toBeCloseTo(-1 - gainToDb(0.25), 1);
    expect(normalizeGainDb(peaks(10, 0, 0), clip())).toBeNull();
  });

  it('reads levels through trim and speed', () => {
    const data = peaks(10, 4, 5);
    expect(levelAt(data, clip({ trimStart: 4, startTime: 1 }), 1.2)).toBe(0.5);
    expect(levelAt(data, clip({ speed: 2 }), 2.2)).toBe(0.5);
    expect(levelAt(data, clip(), 2.2)).toBe(0);
  });

  it('flags only clips with processing', () => {
    expect(hasAudioProcessing(undefined)).toBe(false);
    expect(hasAudioProcessing({ fadeCurve: 'smooth' })).toBe(false);
    expect(hasAudioProcessing({ eqLow: 3 })).toBe(true);
  });
});

describe('fades and ducking', () => {
  it('shapes fades', () => {
    expect(fadeShape('linear', 0.5)).toBe(0.5);
    expect(fadeShape('smooth', 0.5)).toBeCloseTo(Math.SQRT1_2);
    expect(fadeShape('exponential', 0.5)).toBe(0.25);
    const faded = clip({ fadeIn: 2, audio: { fadeCurve: 'exponential' } });
    expect(clipAudioGain(faded, 1, [faded])).toBeCloseTo(0.25);
  });

  it('lowers music while a voice clip has sound and ramps back', () => {
    const music = clip({ id: 'music', trackId: 'audio-2', audio: { duck: true, duckAmount: -12 } });
    const voice = clip({ id: 'voice', startTime: 3, trimEnd: 4, duration: 10 });
    const voicePeaks = peaks(10, 0, 2);
    const options = { peaksFor: (target: EditorClip) => (target.id === 'voice' ? voicePeaks : null) };
    const clips = [music, voice];
    expect(duckGain(music, 1, clips, options)).toBe(1);
    expect(duckGain(music, 4, clips, options)).toBeCloseTo(dbToGain(-12));
    // Voice is silent after 2 s of its media (5 s on the timeline): released by 6 s.
    expect(duckGain(music, 6, clips, options)).toBe(1);
    const releasing = duckGain(music, 5.15, clips, options);
    expect(releasing).toBeGreaterThan(dbToGain(-12));
    expect(releasing).toBeLessThan(1);
    expect(clipAudioGain(music, 4, clips, options)).toBeCloseTo(dbToGain(-12));
    // Muted tracks do not trigger ducking.
    expect(duckGain(music, 4, clips, { ...options, audible: (target) => target.id !== 'voice' })).toBe(1);
  });

  it('ducks a whole track, and ducked tracks do not trigger each other', () => {
    const music = clip({ id: 'music', trackId: 'audio-2' });
    const sfx = clip({ id: 'sfx', trackId: 'audio-2', startTime: 5, trimEnd: 2 });
    const voice = clip({ id: 'voice', trackId: 'audio-1', startTime: 2, trimEnd: 2 });
    const trackDuck = (target: EditorClip) => (target.trackId === 'audio-2' ? -6 : null);
    const clips = [music, sfx, voice];
    expect(duckGain(music, 3, clips, { trackDuck })).toBeCloseTo(dbToGain(-6));
    // At 5.5 s only the (ducked) sfx clip plays besides the music: no ducking.
    expect(duckGain(music, 5.5, clips, { trackDuck })).toBe(1);
    expect(duckGain(voice, 3, clips, { trackDuck })).toBe(1);
  });

  it('maps the volume line height', () => {
    expect(volumeToY(1, 100)).toBe(50);
    expect(volumeFromY(25, 100)).toBe(1.5);
    expect(volumeFromY(-10, 100)).toBe(2);
  });
});
