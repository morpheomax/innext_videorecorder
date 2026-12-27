import { describe, expect, it } from 'vitest';
import {
  activeEffects,
  applyWheels,
  base64ToBytes,
  buildCurveTable,
  bytesToBase64,
  createEffect,
  curveFunction,
  EFFECT_DEFINITIONS,
  numberParam,
  parseCubeLut,
  sampleLut,
  wheelUniforms,
} from './effects';
import { resolveVisualLayers } from '../../../../core/engine/composition';
import type { EditorClip } from '../../types';

/** Identity .cube of size 2 with an optional transform per entry. */
function cube(size = 2, map = (r: number, g: number, b: number) => [r, g, b]) {
  const rows: string[] = ['TITLE "Test"', `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        rows.push(map(r / (size - 1), g / (size - 1), b / (size - 1)).map((value) => value.toFixed(6)).join(' '));
      }
    }
  }
  return rows.join('\n');
}

describe('effect definitions', () => {
  it('creates every effect with its defaults', () => {
    for (const definition of EFFECT_DEFINITIONS) {
      const effect = createEffect(definition.type, 'e');
      expect(effect.enabled).toBe(true);
      definition.params.forEach((param) => expect(effect.params[param.key]).toEqual(param.default));
    }
    expect(createEffect('curves', 'c').params.red).toEqual([0, 0, 0]);
    expect(createEffect('colorWheels', 'w').params.gain).toEqual([0, 0, 0]);
  });

  it('skips disabled effects and LUTs without data', () => {
    const lut = createEffect('lut', 'l');
    const off = { ...createEffect('sharpen', 's'), enabled: false };
    expect(activeEffects([lut, off, createEffect('grain', 'g')]).map((effect) => effect.type)).toEqual(['grain']);
  });

  it('falls back to the default for bad numbers', () => {
    expect(numberParam({ ...createEffect('pixelate', 'p'), params: { size: 'x' } }, 'size')).toBe(14);
  });
});

describe('LUT (.cube)', () => {
  it('parses an identity LUT and samples it', () => {
    const lut = parseCubeLut(cube(3));
    expect(lut.size).toBe(3);
    expect(lut.title).toBe('Test');
    const [r, g, b] = sampleLut(lut, [0.3, 0.6, 0.9]);
    expect(r).toBeCloseTo(0.3, 1);
    expect(g).toBeCloseTo(0.6, 1);
    expect(b).toBeCloseTo(0.9, 1);
  });

  it('keeps the red-fastest order', () => {
    const invert = parseCubeLut(cube(2, (r, g, b) => [1 - r, g, b]));
    expect(sampleLut(invert, [0, 0.5, 0.5])[0]).toBeCloseTo(1);
  });

  it('rejects broken files', () => {
    expect(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0')).toThrow(/filas/);
    expect(() => parseCubeLut('0 0 0')).toThrow(/LUT_3D_SIZE/);
    expect(() => parseCubeLut('LUT_1D_SIZE 4')).toThrow(/3D/);
  });

  it('round-trips the data through base64', () => {
    const bytes = new Uint8Array([0, 1, 127, 255]);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual([0, 1, 127, 255]);
  });
});

describe('curves and wheels', () => {
  it('leaves a flat curve as identity and lifts midtones', () => {
    const flat = curveFunction([0, 0, 0]);
    expect(flat(0.37)).toBeCloseTo(0.37, 2);
    expect(curveFunction([0, 0.15, 0])(0.5)).toBeCloseTo(0.65, 2);
    const table = buildCurveTable(createEffect('curves', 'c'));
    expect(table[128 * 4]).toBe(128);
  });

  it('neutral wheels change nothing; gain luminance brightens', () => {
    const neutral = wheelUniforms(createEffect('colorWheels', 'w'));
    expect(applyWheels([0.2, 0.5, 0.8], neutral).map((value) => +value.toFixed(4))).toEqual([0.2, 0.5, 0.8]);
    const brighter = wheelUniforms({ ...createEffect('colorWheels', 'w'), params: { lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0.4] } });
    expect(applyWheels([0.5, 0.5, 0.5], brighter)[0]).toBeGreaterThan(0.55);
    const warm = wheelUniforms({ ...createEffect('colorWheels', 'w'), params: { lift: [0, 0, 0], gamma: [1, 0, 0], gain: [0, 0, 0] } });
    const [r, , b] = applyWheels([0.5, 0.5, 0.5], warm);
    expect(r).toBeGreaterThan(b);
  });
});

describe('adjustment layers', () => {
  it('are visual layers on their track', () => {
    const base: EditorClip = { id: 'v', name: 'v', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 4, duration: 4, volume: 1, muted: false };
    const adjustment: EditorClip = { ...base, id: 'adj', kind: 'adjustment', trackId: 'overlay-1', duration: 4 };
    const layers = resolveVisualLayers([base, adjustment], 1, (trackId) => ['overlay-1', 'video-1'].indexOf(trackId));
    expect(layers.map((layer) => layer.clip.id)).toEqual(['v', 'adj']);
  });
});
