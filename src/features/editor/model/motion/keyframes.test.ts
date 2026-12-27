import { describe, expect, it } from 'vitest';
import type { EditorClip } from '../../types';
import { ease, interpolate, removeKeyframe, setKeyframe, splitKeyframes, valueAt } from './keyframes';

function clip(patch: Partial<EditorClip> = {}): EditorClip {
  return { id: 'c', name: 'c', kind: 'image', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 10, duration: 10, volume: 1, muted: false, ...patch };
}

describe('keyframes', () => {
  it('holds the first and last values outside the keyed range', () => {
    const keys = [
      { time: 2, value: 0, easing: 'linear' as const },
      { time: 4, value: 1, easing: 'linear' as const },
    ];
    expect(interpolate(keys, 0)).toBe(0);
    expect(interpolate(keys, 3)).toBeCloseTo(0.5);
    expect(interpolate(keys, 9)).toBe(1);
  });

  it('applies easing and hold', () => {
    expect(ease('ease-in', 0.5)).toBeCloseTo(0.125);
    expect(ease('ease-out', 0.5)).toBeCloseTo(0.875);
    const keys = [
      { time: 0, value: 10, easing: 'hold' as const },
      { time: 1, value: 20, easing: 'linear' as const },
    ];
    expect(interpolate(keys, 0.99)).toBe(10);
    expect(interpolate(keys, 1)).toBe(20);
  });

  it('falls back to the static value without keys', () => {
    expect(valueAt(clip({ scale: 2 }), 'scale', 5)).toBe(2);
    expect(valueAt(clip(), 'x', 5)).toBe(0.5);
  });

  it('adds, replaces and removes keys in time order', () => {
    let target = clip();
    target = { ...target, keyframes: setKeyframe(target, 'opacity', 3, 1) };
    target = { ...target, keyframes: setKeyframe(target, 'opacity', 1, 0) };
    target = { ...target, keyframes: setKeyframe(target, 'opacity', 3, 0.5) };
    expect(target.keyframes?.opacity?.map((key) => [key.time, key.value])).toEqual([
      [1, 0],
      [3, 0.5],
    ]);
    target = { ...target, keyframes: removeKeyframe(target, 'opacity', 1) };
    target = { ...target, keyframes: removeKeyframe(target, 'opacity', 3) };
    expect(target.keyframes).toBeUndefined();
  });

  it('splits keeping the animation continuous', () => {
    const keyframes = {
      x: [
        { time: 0, value: 0, easing: 'linear' as const },
        { time: 4, value: 1, easing: 'linear' as const },
      ],
    };
    const [left, right] = splitKeyframes(keyframes, 1);
    expect(left?.x?.map((key) => [key.time, key.value])).toEqual([
      [0, 0],
      [1, 0.25],
    ]);
    expect(right?.x?.map((key) => [key.time, key.value])).toEqual([
      [0, 0.25],
      [3, 1],
    ]);
  });
});
