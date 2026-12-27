/**
 * CPU versions of the WebGL pixel effects, used when WebGL2 is unavailable (or its context
 * is lost). They work on straight-alpha RGBA bytes (ImageData) and mirror the shaders in
 * effects-render.ts closely enough that preview and export look the same either way.
 */
import { base64ToBytes, buildCurveTable, colorParam, hexToRgb, numberParam, wheelUniforms } from '../../features/editor/model/look/effects';
import type { EffectInstance } from '../../features/editor/types';

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface CpuEffectContext {
  /** Output pixels per authored pixel. */
  unit: number;
  /** Seconds since the clip started. */
  time: number;
}

/** Same hash as the shaders (fract(sin(dot) * 43758.5453)). */
function hash(x: number, y: number) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const lutCache = new Map<string, Uint8Array>();

function lutBytes(data: string) {
  let bytes = lutCache.get(data);
  if (!bytes) {
    bytes = base64ToBytes(data);
    if (lutCache.size > 8) {
      lutCache.delete(lutCache.keys().next().value as string);
    }
    lutCache.set(data, bytes);
  }
  return bytes;
}

function chroma(r: number, g: number, b: number): [number, number] {
  return [r * -0.169 + g * -0.331 + b * 0.5 + 0.5, r * 0.5 + g * -0.419 + b * -0.081 + 0.5];
}

function chromaKey({ data }: PixelBuffer, effect: EffectInstance) {
  const [kr, kg, kb] = hexToRgb(colorParam(effect, 'color'));
  const [ku, kv] = chroma(kr, kg, kb);
  const similarity = numberParam(effect, 'similarity') * 0.5;
  const smoothness = Math.max(numberParam(effect, 'smoothness') * 0.5, 1e-4);
  const spill = Math.max(numberParam(effect, 'spill') * 0.5, 1e-4);
  for (let index = 0; index < data.length; index += 4) {
    const r = data[index] / 255;
    const g = data[index + 1] / 255;
    const b = data[index + 2] / 255;
    const [u, v] = chroma(r, g, b);
    const base = Math.hypot(u - ku, v - kv) - similarity;
    const alpha = Math.min(1, Math.max(0, base / smoothness)) ** 1.5;
    const keep = Math.min(1, Math.max(0, base / spill)) ** 1.5;
    const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
    data[index] = (luma + (r - luma) * keep) * 255;
    data[index + 1] = (luma + (g - luma) * keep) * 255;
    data[index + 2] = (luma + (b - luma) * keep) * 255;
    data[index + 3] = data[index + 3] * alpha;
  }
}

function lut({ data }: PixelBuffer, effect: EffectInstance) {
  const size = numberParam(effect, 'lutSize');
  const table = lutBytes(String(effect.params.lutData ?? ''));
  if (size < 2 || table.length < size * size * size * 3) {
    return;
  }
  const intensity = numberParam(effect, 'intensity');
  const n = size - 1;
  const stride1 = size;
  const stride2 = size * size;
  for (let index = 0; index < data.length; index += 4) {
    const pr = (data[index] / 255) * n;
    const pg = (data[index + 1] / 255) * n;
    const pb = (data[index + 2] / 255) * n;
    const r0 = Math.floor(pr);
    const g0 = Math.floor(pg);
    const b0 = Math.floor(pb);
    const r1 = Math.min(n, r0 + 1);
    const g1 = Math.min(n, g0 + 1);
    const b1 = Math.min(n, b0 + 1);
    const fr = pr - r0;
    const fg = pg - g0;
    const fb = pb - b0;
    for (let channel = 0; channel < 3; channel += 1) {
      const at = (r: number, g: number, b: number) => table[(r + g * stride1 + b * stride2) * 3 + channel];
      const c00 = at(r0, g0, b0) + (at(r1, g0, b0) - at(r0, g0, b0)) * fr;
      const c10 = at(r0, g1, b0) + (at(r1, g1, b0) - at(r0, g1, b0)) * fr;
      const c01 = at(r0, g0, b1) + (at(r1, g0, b1) - at(r0, g0, b1)) * fr;
      const c11 = at(r0, g1, b1) + (at(r1, g1, b1) - at(r0, g1, b1)) * fr;
      const c0 = c00 + (c10 - c00) * fg;
      const c1 = c01 + (c11 - c01) * fg;
      const mapped = c0 + (c1 - c0) * fb;
      data[index + channel] = data[index + channel] + (mapped - data[index + channel]) * intensity;
    }
  }
}

function curves({ data }: PixelBuffer, effect: EffectInstance) {
  const table = buildCurveTable(effect);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = table[data[index] * 4];
    data[index + 1] = table[data[index + 1] * 4 + 1];
    data[index + 2] = table[data[index + 2] * 4 + 2];
  }
}

function colorWheels({ data }: PixelBuffer, effect: EffectInstance) {
  const { lift, gamma, gain } = wheelUniforms(effect);
  // Each channel only depends on itself: one 256-entry table per channel.
  const tables = [0, 1, 2].map((channel) =>
    Uint8ClampedArray.from({ length: 256 }, (_, value) => {
      const c = value / 255;
      const lifted = gain[channel] * (c + lift[channel] * (1 - c));
      return Math.min(1, Math.max(0, lifted) ** (1 / gamma[channel])) * 255;
    }),
  );
  for (let index = 0; index < data.length; index += 4) {
    data[index] = tables[0][data[index]];
    data[index + 1] = tables[1][data[index + 1]];
    data[index + 2] = tables[2][data[index + 2]];
  }
}

function sharpen({ data, width, height }: PixelBuffer, effect: EffectInstance) {
  const amount = numberParam(effect, 'amount');
  const source = new Uint8ClampedArray(data);
  const at = (x: number, y: number, channel: number) => source[(Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4 + channel];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const neighbors = at(x, y - 1, channel) + at(x, y + 1, channel) + at(x - 1, y, channel) + at(x + 1, y, channel);
        data[index + channel] = source[index + channel] * (1 + 4 * amount) - neighbors * amount;
      }
    }
  }
}

function grain({ data, width, height }: PixelBuffer, effect: EffectInstance, context: CpuEffectContext) {
  const amount = numberParam(effect, 'amount') * 0.5 * 255;
  const cell = Math.max(1, numberParam(effect, 'size') * context.unit);
  const seed = Math.floor(context.time * 24) * 17;
  for (let y = 0; y < height; y += 1) {
    // Shader coordinates start at the bottom.
    const cy = Math.floor((height - 1 - y + 0.5) / cell);
    for (let x = 0; x < width; x += 1) {
      const noise = (hash(Math.floor((x + 0.5) / cell) + seed, cy + seed) - 0.5) * amount;
      const index = (y * width + x) * 4;
      data[index] += noise;
      data[index + 1] += noise;
      data[index + 2] += noise;
    }
  }
}

function glitch({ data, width, height }: PixelBuffer, effect: EffectInstance, context: CpuEffectContext) {
  const amount = numberParam(effect, 'amount');
  const split = numberParam(effect, 'split');
  const seed = Math.floor(context.time * 12);
  const offset = split * amount * 0.012 * (1 + Math.sin(context.time * 13));
  const source = new Uint8ClampedArray(data);
  const sample = (u: number, y: number, channel: number) => {
    const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
    return source[(y * width + x) * 4 + channel];
  };
  for (let y = 0; y < height; y += 1) {
    const v = 1 - (y + 0.5) / height;
    const band = Math.floor(v * 24);
    const shift = hash(band, seed) > 1 - amount * 0.35 ? (hash(seed, band) - 0.5) * amount * 0.12 : 0;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width + shift;
      const index = (y * width + x) * 4;
      data[index] = sample(u + offset, y, 0);
      data[index + 1] = sample(u, y, 1);
      data[index + 2] = sample(u - offset, y, 2);
      data[index + 3] = Math.max(sample(u, y, 3), sample(u + offset, y, 3), sample(u - offset, y, 3));
    }
  }
}

function pixelate({ data, width, height }: PixelBuffer, effect: EffectInstance, context: CpuEffectContext) {
  const block = Math.max(1, numberParam(effect, 'size') * context.unit);
  const source = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y += 1) {
    // Blocks are aligned from the bottom-left corner, like the shader.
    const fromBottom = height - 1 - y;
    const sy = Math.min(height - 1, Math.max(0, height - 1 - Math.floor((Math.floor(fromBottom / block) + 0.5) * block)));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(width - 1, Math.floor((Math.floor(x / block) + 0.5) * block));
      const from = (sy * width + sx) * 4;
      const index = (y * width + x) * 4;
      data[index] = source[from];
      data[index + 1] = source[from + 1];
      data[index + 2] = source[from + 2];
      data[index + 3] = source[from + 3];
    }
  }
}

/** Applies one pixel effect in place. Unknown or Canvas2D effects are ignored. */
export function applyCpuEffect(pixels: PixelBuffer, effect: EffectInstance, context: CpuEffectContext) {
  switch (effect.type) {
    case 'chromaKey':
      chromaKey(pixels, effect);
      break;
    case 'lut':
      lut(pixels, effect);
      break;
    case 'curves':
      curves(pixels, effect);
      break;
    case 'colorWheels':
      colorWheels(pixels, effect);
      break;
    case 'sharpen':
      sharpen(pixels, effect);
      break;
    case 'grain':
      grain(pixels, effect, context);
      break;
    case 'glitch':
      glitch(pixels, effect, context);
      break;
    case 'pixelate':
      pixelate(pixels, effect, context);
      break;
    default:
      break;
  }
}
