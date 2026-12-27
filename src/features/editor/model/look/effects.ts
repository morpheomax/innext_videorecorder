import { t } from '../../../../i18n';
/**
 * Effect stack model: definitions, defaults and the pure math behind LUTs, curves and color
 * wheels. Rendering lives in core/engine/effects-render.ts.
 */
import { interpolate, moveKeyframesAt, shiftKeyframes, splitKeyframes } from '../motion/keyframes';
import type { BlendMode, EffectInstance, EffectParamValue, EffectType, Keyframe, KeyframeEasing } from '../../types';

export type EffectCategory = 'color' | 'key' | 'stylize' | 'distort';

export interface EffectParamDef {
  key: string;
  label: string;
  type: 'range' | 'color';
  min?: number;
  max?: number;
  step?: number;
  default: EffectParamValue;
  unit?: 'percent' | 'px' | 'deg' | 'number';
}

export interface EffectDefinition {
  type: EffectType;
  label: string;
  category: EffectCategory;
  /** gl: WebGL2 pixel shader. 2d: Canvas2D (always available, applied after the gl effects). */
  engine: 'gl' | '2d';
  params: EffectParamDef[];
  /** Effects with their own editor (besides the generic params). */
  custom?: 'lut' | 'curves' | 'wheels';
  hint: string;
  /** Compact name for narrow buttons. */
  shortLabel?: string;
}

export const EFFECT_DEFINITIONS: EffectDefinition[] = [
  {
    type: 'chromaKey',
    label: t('Croma (pantalla verde)'),
    shortLabel: t('Croma'),
    category: 'key',
    engine: 'gl',
    hint: t('Vuelve transparente un color de fondo. Pon el clip en una pista superior.'),
    params: [
      { key: 'color', label: t('Color clave'), type: 'color', default: '#00d000' },
      { key: 'similarity', label: t('Similitud'), type: 'range', min: 0, max: 1, step: 0.005, default: 0.4, unit: 'percent' },
      { key: 'smoothness', label: t('Suavidad'), type: 'range', min: 0, max: 0.5, step: 0.005, default: 0.08, unit: 'percent' },
      { key: 'spill', label: t('Quitar reflejo'), type: 'range', min: 0, max: 1, step: 0.005, default: 0.1, unit: 'percent' },
    ],
  },
  {
    type: 'lut',
    label: t('LUT (.cube)'),
    category: 'color',
    engine: 'gl',
    custom: 'lut',
    hint: t('Aplica una tabla de color 3D exportada de DaVinci, Premiere u otra herramienta.'),
    params: [{ key: 'intensity', label: t('Intensidad'), type: 'range', min: 0, max: 1, step: 0.01, default: 1, unit: 'percent' }],
  },
  {
    type: 'curves',
    label: t('Curvas RGB'),
    category: 'color',
    engine: 'gl',
    custom: 'curves',
    hint: t('Ajusta sombras, medios y luces del canal maestro y de cada color.'),
    params: [],
  },
  {
    type: 'colorWheels',
    label: t('Ruedas de color'),
    category: 'color',
    engine: 'gl',
    custom: 'wheels',
    hint: t('Lift, gamma y gain: tono y brillo de sombras, medios y luces.'),
    params: [],
  },
  {
    type: 'sharpen',
    label: t('Nitidez'),
    category: 'color',
    engine: 'gl',
    hint: t('Realza los bordes.'),
    params: [{ key: 'amount', label: t('Cantidad'), type: 'range', min: 0, max: 2, step: 0.01, default: 0.6, unit: 'percent' }],
  },
  {
    type: 'grain',
    label: t('Grano de pelicula'),
    category: 'stylize',
    engine: 'gl',
    hint: t('Ruido animado como el de la pelicula.'),
    params: [
      { key: 'amount', label: t('Cantidad'), type: 'range', min: 0, max: 1, step: 0.01, default: 0.15, unit: 'percent' },
      { key: 'size', label: t('Tamano'), type: 'range', min: 1, max: 4, step: 0.1, default: 1.5, unit: 'px' },
    ],
  },
  {
    type: 'glitch',
    label: t('Glitch'),
    category: 'distort',
    engine: 'gl',
    hint: t('Separacion RGB y franjas desplazadas que cambian con el tiempo.'),
    params: [
      { key: 'amount', label: t('Intensidad'), type: 'range', min: 0, max: 1, step: 0.01, default: 0.4, unit: 'percent' },
      { key: 'split', label: t('Separacion RGB'), type: 'range', min: 0, max: 1, step: 0.01, default: 0.5, unit: 'percent' },
    ],
  },
  {
    type: 'pixelate',
    label: t('Pixelado'),
    category: 'distort',
    engine: 'gl',
    hint: t('Bloques grandes, para censurar o como estilo.'),
    params: [{ key: 'size', label: t('Tamano del bloque'), type: 'range', min: 2, max: 80, step: 1, default: 14, unit: 'px' }],
  },
  {
    type: 'shadow',
    label: t('Sombra paralela'),
    category: 'stylize',
    engine: '2d',
    hint: t('Sombra detras del contenido visible (texto, recortes, croma).'),
    params: [
      { key: 'color', label: t('Color'), type: 'color', default: '#000000' },
      { key: 'opacity', label: t('Opacidad'), type: 'range', min: 0, max: 1, step: 0.01, default: 0.6, unit: 'percent' },
      { key: 'blur', label: t('Desenfoque'), type: 'range', min: 0, max: 80, step: 1, default: 18, unit: 'px' },
      { key: 'distance', label: t('Distancia'), type: 'range', min: 0, max: 80, step: 1, default: 12, unit: 'px' },
      { key: 'angle', label: t('Angulo'), type: 'range', min: 0, max: 360, step: 1, default: 135, unit: 'deg' },
    ],
  },
  {
    type: 'glow',
    label: t('Resplandor'),
    category: 'stylize',
    engine: '2d',
    hint: t('Halo de luz alrededor del contenido visible.'),
    params: [
      { key: 'color', label: t('Color'), type: 'color', default: '#7dd3fc' },
      { key: 'strength', label: t('Fuerza'), type: 'range', min: 0, max: 1, step: 0.01, default: 0.8, unit: 'percent' },
      { key: 'radius', label: t('Radio'), type: 'range', min: 1, max: 80, step: 1, default: 20, unit: 'px' },
    ],
  },
  {
    type: 'stroke',
    label: t('Contorno'),
    category: 'stylize',
    engine: '2d',
    hint: t('Borde de color alrededor del contenido visible.'),
    params: [
      { key: 'color', label: t('Color'), type: 'color', default: '#ffffff' },
      { key: 'width', label: t('Grosor'), type: 'range', min: 1, max: 30, step: 0.5, default: 4, unit: 'px' },
    ],
  },
];

export const EFFECT_CATEGORY_LABEL: Record<EffectCategory, string> = {
  color: 'Color',
  key: 'Croma',
  stylize: 'Estilo',
  distort: 'Distorsion',
};

export function effectDefinition(type: EffectType) {
  return EFFECT_DEFINITIONS.find((entry) => entry.type === type)!;
}

/** Neutral curve: offsets of the 1/4, 1/2 and 3/4 points. */
export const FLAT_CURVE = [0, 0, 0];
/** Neutral wheel: [x, y] on the color disk and a luminance offset. */
export const FLAT_WHEEL = [0, 0, 0];

export function createEffect(type: EffectType, id: string): EffectInstance {
  const params: Record<string, EffectParamValue> = {};
  effectDefinition(type).params.forEach((param) => {
    params[param.key] = param.default;
  });
  if (type === 'curves') {
    Object.assign(params, { master: [...FLAT_CURVE], red: [...FLAT_CURVE], green: [...FLAT_CURVE], blue: [...FLAT_CURVE] });
  }
  if (type === 'colorWheels') {
    Object.assign(params, { lift: [...FLAT_WHEEL], gamma: [...FLAT_WHEEL], gain: [...FLAT_WHEEL] });
  }
  if (type === 'lut') {
    Object.assign(params, { lutName: '', lutSize: 0, lutData: '' });
  }
  return { id, type, enabled: true, params };
}

export function numberParam(effect: EffectInstance, key: string) {
  const value = effect.params[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const fallback = effectDefinition(effect.type).params.find((param) => param.key === key)?.default;
  return typeof fallback === 'number' ? fallback : 0;
}

export function arrayParam(effect: EffectInstance, key: string, length = 3) {
  const value = effect.params[key];
  return Array.isArray(value) && value.length === length && value.every((entry) => typeof entry === 'number' && Number.isFinite(entry)) ? value : new Array<number>(length).fill(0);
}

export function colorParam(effect: EffectInstance, key: string) {
  const value = effect.params[key];
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000';
}

/** '#rrggbb' -> [r, g, b] in 0..1. */
export function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export function activeEffects(effects: EffectInstance[] | undefined) {
  return (effects ?? []).filter((effect) => effect.enabled && (effect.type !== 'lut' || Boolean(effect.params.lutData)));
}

// ----- Animated params -----

/** Two keyframes closer than this (seconds) are the same key. */
const SAME_KEY = 1 / 240;

/** Numeric value of a param at clip-local time (keyframes win over the static value). */
export function effectParamAt(effect: EffectInstance, key: string, localTime: number) {
  const keys = effect.keyframes?.[key];
  if (keys && keys.length > 0) {
    return interpolate(keys, localTime) ?? numberParam(effect, key);
  }
  return numberParam(effect, key);
}

export function effectKeyframeAt(effect: EffectInstance, key: string, localTime: number) {
  return effect.keyframes?.[key]?.find((entry) => Math.abs(entry.time - localTime) < SAME_KEY) ?? null;
}

function withEffectTrack(effect: EffectInstance, key: string, keys: Keyframe[]): EffectInstance {
  const next = { ...effect.keyframes };
  if (keys.length === 0) {
    delete next[key];
  } else {
    next[key] = keys;
  }
  return { ...effect, keyframes: Object.keys(next).length > 0 ? next : undefined };
}

/** Adds or replaces the param keyframe at `localTime`. */
export function setEffectKeyframe(effect: EffectInstance, key: string, localTime: number, value: number, easing: KeyframeEasing = 'ease-in-out'): EffectInstance {
  const time = Math.max(0, localTime);
  const existing = effectKeyframeAt(effect, key, time);
  const keys = (effect.keyframes?.[key] ?? []).filter((entry) => Math.abs(entry.time - time) >= SAME_KEY);
  const next: Keyframe = existing ? { ...existing, time, value } : { time, value, easing };
  return withEffectTrack(effect, key, [...keys, next].sort((a, b) => a.time - b.time));
}

export function removeEffectKeyframe(effect: EffectInstance, key: string, localTime: number): EffectInstance {
  return withEffectTrack(effect, key, (effect.keyframes?.[key] ?? []).filter((entry) => Math.abs(entry.time - localTime) >= SAME_KEY));
}

export function clearEffectKeyframes(effect: EffectInstance, key: string): EffectInstance {
  return withEffectTrack(effect, key, []);
}

/** Effects with their animated params resolved at `localTime` (same objects when nothing is animated). */
export function resolveEffectsAt(effects: EffectInstance[] | undefined, localTime: number) {
  if (!effects?.some((effect) => effect.keyframes)) {
    return effects;
  }
  return effects.map((effect) => {
    if (!effect.keyframes) {
      return effect;
    }
    const params = { ...effect.params };
    Object.keys(effect.keyframes).forEach((key) => {
      params[key] = effectParamAt(effect, key, localTime);
    });
    return { ...effect, params };
  });
}

/** Splits every effect's keyframes at clip-local `offset` (see splitKeyframes). */
export function splitEffects(effects: EffectInstance[] | undefined, offset: number): [EffectInstance[] | undefined, EffectInstance[] | undefined] {
  if (!effects) {
    return [undefined, undefined];
  }
  const left = effects.map((effect) => ({ ...effect, keyframes: splitKeyframes(effect.keyframes, offset)[0] as Record<string, Keyframe[]> | undefined }));
  // The right piece gets fresh ids so both halves stay independent in the inspector.
  const right = effects.map((effect) => ({ ...effect, id: `${effect.id}-b`, keyframes: splitKeyframes(effect.keyframes, offset)[1] as Record<string, Keyframe[]> | undefined }));
  return [left, right];
}

/** Shifts effect keyframes when the clip start moves by `delta` (see shiftKeyframes). */
export function shiftEffects(effects: EffectInstance[] | undefined, delta: number) {
  if (!effects || delta === 0 || !effects.some((effect) => effect.keyframes)) {
    return effects;
  }
  return effects.map((effect) => (effect.keyframes ? { ...effect, keyframes: shiftKeyframes(effect.keyframes, delta) as Record<string, Keyframe[]> } : effect));
}

/** Moves every effect keyframe at `fromTime` to `toTime` (timeline diamond drag). */
export function moveEffectKeysAt(effects: EffectInstance[] | undefined, fromTime: number, toTime: number, maxTime: number) {
  if (!effects?.some((effect) => effect.keyframes)) {
    return effects;
  }
  return effects.map((effect) => (effect.keyframes ? { ...effect, keyframes: moveKeyframesAt(effect.keyframes, fromTime, toTime, maxTime) as Record<string, Keyframe[]> } : effect));
}

// ----- Blend modes -----

export const BLEND_MODES: Array<{ value: BlendMode; label: string }> = [
  { value: 'source-over', label: t('Normal') },
  { value: 'multiply', label: t('Multiplicar') },
  { value: 'screen', label: t('Trama') },
  { value: 'overlay', label: t('Superponer') },
  { value: 'soft-light', label: t('Luz suave') },
  { value: 'hard-light', label: t('Luz fuerte') },
  { value: 'darken', label: t('Oscurecer') },
  { value: 'lighten', label: t('Aclarar') },
  { value: 'color-dodge', label: t('Sobreexponer color') },
  { value: 'color-burn', label: t('Subexponer color') },
  { value: 'lighter', label: t('Sumar') },
  { value: 'difference', label: t('Diferencia') },
  { value: 'exclusion', label: t('Exclusion') },
  { value: 'hue', label: t('Tono') },
  { value: 'saturation', label: t('Saturacion') },
  { value: 'color', label: t('Color') },
  { value: 'luminosity', label: t('Luminosidad') },
];

// ----- LUT (.cube) -----

export interface CubeLut {
  title: string;
  size: number;
  /** RGB bytes, red changing fastest (the .cube order, ready for a 3D texture). */
  data: Uint8Array;
}

/** Parses an Adobe/Resolve .cube 3D LUT. Throws with a readable message when invalid. */
export function parseCubeLut(text: string): CubeLut {
  let size = 0;
  let title = '';
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const upper = line.toUpperCase();
    if (upper.startsWith('TITLE')) {
      title = line.slice(5).trim().replace(/^"|"$/g, '');
    } else if (upper.startsWith('LUT_3D_SIZE')) {
      size = Number.parseInt(line.split(/\s+/)[1], 10);
    } else if (upper.startsWith('LUT_1D_SIZE')) {
      throw new Error(t('Solo se admiten LUT 3D (.cube con LUT_3D_SIZE).'));
    } else if (upper.startsWith('DOMAIN_MIN')) {
      domainMin = line.split(/\s+/).slice(1, 4).map(Number) as [number, number, number];
    } else if (upper.startsWith('DOMAIN_MAX')) {
      domainMax = line.split(/\s+/).slice(1, 4).map(Number) as [number, number, number];
    } else if (/^[-+\d.]/.test(line)) {
      const parts = line.split(/\s+/).map(Number);
      if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
        values.push(parts[0], parts[1], parts[2]);
      }
    }
  }

  if (!Number.isInteger(size) || size < 2 || size > 65) {
    throw new Error(t('El archivo no indica un tamano LUT_3D_SIZE valido (2 a 65).'));
  }
  if (values.length !== size ** 3 * 3) {
    throw new Error(t('El LUT deberia tener {v0} filas de color y tiene {v1}.', { v0: size ** 3, v1: values.length / 3 }));
  }
  const data = new Uint8Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    const channel = index % 3;
    const span = domainMax[channel] - domainMin[channel] || 1;
    data[index] = Math.round(Math.min(1, Math.max(0, (values[index] - domainMin[channel]) / span)) * 255);
  }
  return { title, size, data };
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Looks a color up in a LUT (trilinear), the same math as the shader. For tests and previews. */
export function sampleLut(lut: Pick<CubeLut, 'size' | 'data'>, [r, g, b]: [number, number, number]): [number, number, number] {
  const n = lut.size - 1;
  const at = (ri: number, gi: number, bi: number, channel: number) => lut.data[(ri + gi * lut.size + bi * lut.size * lut.size) * 3 + channel] / 255;
  const position = [r, g, b].map((value) => Math.min(1, Math.max(0, value)) * n);
  const low = position.map((value) => Math.floor(value));
  const high = low.map((value) => Math.min(n, value + 1));
  const frac = position.map((value, index) => value - low[index]);
  const result: number[] = [];
  for (let channel = 0; channel < 3; channel += 1) {
    let value = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const pick = [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1];
      const weight = pick.reduce((product, use, axis) => product * (use ? frac[axis] : 1 - frac[axis]), 1);
      value += weight * at(pick[0] ? high[0] : low[0], pick[1] ? high[1] : low[1], pick[2] ? high[2] : low[2], channel);
    }
    result.push(value);
  }
  return result as [number, number, number];
}

// ----- Curves -----

/** Monotone cubic interpolation through the five control points (no overshoot). */
function monotoneCurve(ys: number[]) {
  const xs = [0, 0.25, 0.5, 0.75, 1];
  const slopes = xs.slice(1).map((x, index) => (ys[index + 1] - ys[index]) / (x - xs[index]));
  const tangents = xs.map((_, index) => {
    if (index === 0) return slopes[0];
    if (index === xs.length - 1) return slopes[slopes.length - 1];
    const a = slopes[index - 1];
    const b = slopes[index];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x: number) => {
    const segment = Math.min(3, Math.max(0, Math.floor(x * 4)));
    const h = xs[segment + 1] - xs[segment];
    const t = (x - xs[segment]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[segment] + (t3 - 2 * t2 + t) * h * tangents[segment] + (-2 * t3 + 3 * t2) * ys[segment + 1] + (t3 - t2) * h * tangents[segment + 1];
  };
}

/** Curve function for three offsets (shadows, midtones, highlights). */
export function curveFunction(offsets: number[]) {
  const ys = [0, 0.25 + (offsets[0] ?? 0), 0.5 + (offsets[1] ?? 0), 0.75 + (offsets[2] ?? 0), 1].map((value) => Math.min(1, Math.max(0, value)));
  const curve = monotoneCurve(ys);
  return (x: number) => Math.min(1, Math.max(0, curve(Math.min(1, Math.max(0, x)))));
}

/** 256 RGBA entries: channel curve applied after the master curve. Uploaded as a 256x1 texture. */
export function buildCurveTable(effect: EffectInstance) {
  const master = curveFunction(arrayParam(effect, 'master'));
  const channels = ['red', 'green', 'blue'].map((key) => curveFunction(arrayParam(effect, key)));
  const table = new Uint8Array(256 * 4);
  for (let index = 0; index < 256; index += 1) {
    const base = master(index / 255);
    channels.forEach((channel, offset) => {
      table[index * 4 + offset] = Math.round(channel(base) * 255);
    });
    table[index * 4 + 3] = 255;
  }
  return table;
}

// ----- Color wheels -----

/** Unit color of a hue angle, centered so a neutral offset sums to zero. */
function hueVector(x: number, y: number): [number, number, number] {
  const radius = Math.min(1, Math.hypot(x, y));
  if (radius < 1e-4) {
    return [0, 0, 0];
  }
  const angle = Math.atan2(y, x);
  const rgb = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((phase) => Math.cos(angle - phase));
  return rgb.map((value) => (value * radius) / 1.5) as [number, number, number];
}

export interface WheelUniforms {
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];
}

/** Lift/gamma/gain vectors from the three wheels ([x, y, luminance] each). */
export function wheelUniforms(effect: EffectInstance): WheelUniforms {
  const [lx, ly, ll] = arrayParam(effect, 'lift');
  const [mx, my, ml] = arrayParam(effect, 'gamma');
  const [hx, hy, hl] = arrayParam(effect, 'gain');
  const lift = hueVector(lx, ly).map((value) => value * 0.25 + ll * 0.25) as [number, number, number];
  const gamma = hueVector(mx, my).map((value) => Math.max(0.1, 1 + value * 0.5 + ml * 0.5)) as [number, number, number];
  const gain = hueVector(hx, hy).map((value) => Math.max(0, 1 + value * 0.5 + hl * 0.5)) as [number, number, number];
  return { lift, gamma, gain };
}

/** The wheels' color math for one pixel (mirrors the shader). */
export function applyWheels(rgb: [number, number, number], { lift, gamma, gain }: WheelUniforms): [number, number, number] {
  return rgb.map((value, index) => {
    const lifted = gain[index] * (value + lift[index] * (1 - value));
    return Math.min(1, Math.max(0, lifted) ** (1 / gamma[index]));
  }) as [number, number, number];
}
