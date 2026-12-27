import { describe, expect, it } from 'vitest';
import { computeScopes } from './scopes';

const fill = (width: number, height: number, pick: (x: number, y: number) => [number, number, number, number?]) => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a = 255] = pick(x, y);
      pixels.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return pixels;
};

describe('color scopes', () => {
  it('puts a black-to-white ramp on a rising waveform and reports clipping', () => {
    const data = computeScopes(fill(4, 2, (x) => [x * 85, x * 85, x * 85]), 4, 2);
    expect(data.waveform[0 * 4 + 0]).toBe(2);
    expect(data.waveform[255 * 4 + 3]).toBe(2);
    expect(data.clipped).toEqual({ blacks: 0.25, whites: 0.25 });
    expect(data.histogram.luma[85]).toBe(2);
  });

  it('keeps gray in the center of the vectorscope and moves red up and to the left', () => {
    const gray = computeScopes(fill(2, 2, () => [128, 128, 128]), 2, 2, 65);
    expect(gray.vector[32 * 65 + 32]).toBe(4);
    const red = computeScopes(fill(1, 1, () => [255, 0, 0]), 1, 1, 65);
    const cell = red.vector.findIndex((count) => count > 0);
    const [x, y] = [cell % 65, Math.floor(cell / 65)];
    expect(x).toBeLessThan(32);
    expect(y).toBeLessThan(32);
  });

  it('ignores transparent pixels', () => {
    const data = computeScopes(fill(2, 1, (x) => [255, 255, 255, x === 0 ? 0 : 255]), 2, 1);
    expect(data.histogram.r[255]).toBe(1);
  });
});
