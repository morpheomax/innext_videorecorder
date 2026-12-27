import { describe, expect, it } from 'vitest';
import { applyCpuEffect, type PixelBuffer } from './effects-cpu';
import { bytesToBase64, createEffect, effectParamAt, moveEffectKeysAt, resolveEffectsAt, setEffectKeyframe, shiftEffects, splitEffects } from '../../features/editor/model/look/effects';
import { keyframeTimes } from '../../features/editor/model/motion/keyframes';
import { splitClipAt } from '../../features/editor/model/timeline/timeline-ops';
import type { EditorClip, EffectInstance } from '../../features/editor/types';

function image(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(pixel(x, y), (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const context = { unit: 1, time: 0 };
const at = (pixels: PixelBuffer, x: number, y: number) => Array.from(pixels.data.slice((y * pixels.width + x) * 4, (y * pixels.width + x) * 4 + 4));

describe('CPU pixel effects', () => {
  it('keys out green and keeps other colors', () => {
    const pixels = image(2, 1, (x) => (x === 0 ? [0, 255, 0, 255] : [200, 40, 40, 255]));
    applyCpuEffect(pixels, { ...createEffect('chromaKey', 'k'), params: { ...createEffect('chromaKey', 'k').params, color: '#00ff00' } }, context);
    expect(at(pixels, 0, 0)[3]).toBe(0);
    expect(at(pixels, 1, 0)[3]).toBe(255);
  });

  it('applies a LUT (inverting) with intensity', () => {
    const data = new Uint8Array(2 * 2 * 2 * 3);
    let offset = 0;
    for (let b = 0; b < 2; b += 1) for (let g = 0; g < 2; g += 1) for (let r = 0; r < 2; r += 1) data.set([255 - r * 255, 255 - g * 255, 255 - b * 255], (offset++) * 3);
    const effect: EffectInstance = { ...createEffect('lut', 'l'), params: { lutName: 'inv', lutSize: 2, lutData: bytesToBase64(data), intensity: 1 } };
    const pixels = image(1, 1, () => [255, 0, 64, 255]);
    applyCpuEffect(pixels, effect, context);
    expect(at(pixels, 0, 0)).toEqual([0, 255, 191, 255]);
  });

  it('leaves neutral curves and wheels untouched', () => {
    const pixels = image(3, 1, (x) => [x * 100, 50, 200, 255]);
    const before = Array.from(pixels.data);
    applyCpuEffect(pixels, createEffect('curves', 'c'), context);
    applyCpuEffect(pixels, createEffect('colorWheels', 'w'), context);
    Array.from(pixels.data).forEach((value, index) => expect(Math.abs(value - before[index])).toBeLessThanOrEqual(1));
  });

  it('sharpens edges but not flat areas', () => {
    const flat = image(4, 4, () => [100, 100, 100, 255]);
    applyCpuEffect(flat, createEffect('sharpen', 's'), context);
    expect(at(flat, 1, 1)).toEqual([100, 100, 100, 255]);
    const edge = image(4, 1, (x) => (x < 2 ? [50, 50, 50, 255] : [150, 150, 150, 255]));
    applyCpuEffect(edge, createEffect('sharpen', 's'), context);
    expect(at(edge, 2, 0)[0]).toBeGreaterThan(150);
  });

  it('pixelates into uniform blocks', () => {
    const pixels = image(8, 8, (x, y) => [x * 30, y * 30, 0, 255]);
    applyCpuEffect(pixels, { ...createEffect('pixelate', 'p'), params: { size: 4 } }, context);
    expect(at(pixels, 0, 4)).toEqual(at(pixels, 3, 7));
    expect(at(pixels, 0, 0)).not.toEqual(at(pixels, 4, 0));
  });

  it('adds grain and glitch without touching alpha', () => {
    const pixels = image(16, 16, () => [128, 128, 128, 255]);
    applyCpuEffect(pixels, { ...createEffect('grain', 'g'), params: { amount: 0.5, size: 1 } }, context);
    const values = new Set<number>();
    for (let index = 0; index < pixels.data.length; index += 4) values.add(pixels.data[index]);
    expect(values.size).toBeGreaterThan(4);
    applyCpuEffect(pixels, createEffect('glitch', 'x'), { unit: 1, time: 0.3 });
    for (let index = 3; index < pixels.data.length; index += 4) expect(pixels.data[index]).toBe(255);
  });
});

describe('animated effect params', () => {
  const base = createEffect('pixelate', 'p');
  const animated = setEffectKeyframe(setEffectKeyframe(base, 'size', 0, 10, 'linear'), 'size', 2, 30, 'linear');

  it('interpolates and resolves params at a time', () => {
    expect(effectParamAt(animated, 'size', 1)).toBe(20);
    expect(resolveEffectsAt([animated], 1)?.[0].params.size).toBe(20);
    const still = [base];
    expect(resolveEffectsAt(still, 1)).toBe(still);
  });

  it('follows splits, trims and timeline key drags', () => {
    const [left, right] = splitEffects([animated], 1);
    expect(left?.[0].keyframes?.size?.map((key) => [key.time, key.value])).toEqual([[0, 10], [1, 20]]);
    expect(right?.[0].keyframes?.size?.map((key) => [key.time, key.value])).toEqual([[0, 20], [1, 30]]);
    expect(right?.[0].id).not.toBe(left?.[0].id);
    expect(shiftEffects([animated], 0.5)?.[0].keyframes?.size?.[1].time).toBe(1.5);
    expect(moveEffectKeysAt([animated], 2, 3, 4)?.[0].keyframes?.size?.[1].time).toBe(3);
  });

  it('shows effect keys on the clip and splits them with the clip', () => {
    const clip: EditorClip = { id: 'a', name: 'a', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 4, duration: 4, volume: 1, muted: false, effects: [animated] };
    expect(keyframeTimes(clip)).toEqual([0, 2]);
    const [, right] = splitClipAt(clip, 1, 'b')!;
    expect(effectParamAt(right.effects![0], 'size', 0)).toBe(20);
  });
});
