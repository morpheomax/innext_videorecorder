import { t } from '../../../../i18n';
import type { BezierHandles, ClipKeyframes, ClipMask, EditorClip, Keyframe, KeyframeEasing, KeyframeProperty } from '../../types';

export type KeyframeGroup = 'transform' | 'crop' | 'effect' | 'text' | 'mask' | 'audio';

export interface KeyframePropertyInfo {
  id: KeyframeProperty;
  label: string;
  group: KeyframeGroup;
  min: number;
  max: number;
  step: number;
  /** How the value is shown. */
  unit: 'percent' | 'times' | 'degrees' | 'pixels';
}

export const KEYFRAME_PROPERTIES: KeyframePropertyInfo[] = [
  { id: 'x', label: t('Posicion X'), group: 'transform', min: -0.5, max: 1.5, step: 0.005, unit: 'percent' },
  { id: 'y', label: t('Posicion Y'), group: 'transform', min: -0.5, max: 1.5, step: 0.005, unit: 'percent' },
  { id: 'scale', label: t('Escala'), group: 'transform', min: 0.05, max: 4, step: 0.01, unit: 'times' },
  { id: 'rotation', label: t('Rotacion'), group: 'transform', min: -360, max: 360, step: 1, unit: 'degrees' },
  { id: 'opacity', label: t('Opacidad'), group: 'transform', min: 0, max: 1, step: 0.01, unit: 'percent' },
  { id: 'anchorX', label: t('Anclaje X'), group: 'transform', min: -0.5, max: 0.5, step: 0.005, unit: 'percent' },
  { id: 'anchorY', label: t('Anclaje Y'), group: 'transform', min: -0.5, max: 0.5, step: 0.005, unit: 'percent' },
  { id: 'cropLeft', label: t('Recorte izquierda'), group: 'crop', min: 0, max: 0.9, step: 0.005, unit: 'percent' },
  { id: 'cropRight', label: t('Recorte derecha'), group: 'crop', min: 0, max: 0.9, step: 0.005, unit: 'percent' },
  { id: 'cropTop', label: t('Recorte arriba'), group: 'crop', min: 0, max: 0.9, step: 0.005, unit: 'percent' },
  { id: 'cropBottom', label: t('Recorte abajo'), group: 'crop', min: 0, max: 0.9, step: 0.005, unit: 'percent' },
  { id: 'blur', label: t('Desenfoque'), group: 'effect', min: 0, max: 40, step: 0.5, unit: 'pixels' },
  { id: 'textReveal', label: t('Revelar texto'), group: 'text', min: 0, max: 1, step: 0.01, unit: 'percent' },
  { id: 'maskX', label: t('Mascara X'), group: 'mask', min: -0.5, max: 1.5, step: 0.005, unit: 'percent' },
  { id: 'maskY', label: t('Mascara Y'), group: 'mask', min: -0.5, max: 1.5, step: 0.005, unit: 'percent' },
  { id: 'maskWidth', label: t('Mascara ancho'), group: 'mask', min: 0.02, max: 2, step: 0.005, unit: 'percent' },
  { id: 'maskHeight', label: t('Mascara alto'), group: 'mask', min: 0.02, max: 2, step: 0.005, unit: 'percent' },
  { id: 'maskFeather', label: t('Suavizado'), group: 'mask', min: 0, max: 200, step: 1, unit: 'pixels' },
  { id: 'volume', label: t('Volumen'), group: 'audio', min: 0, max: 2, step: 0.01, unit: 'percent' },
];

export function propertyInfo(property: KeyframeProperty) {
  return KEYFRAME_PROPERTIES.find((entry) => entry.id === property)!;
}

export function formatPropertyValue(property: KeyframeProperty, value: number) {
  switch (propertyInfo(property).unit) {
    case 'percent':
      return `${Math.round(value * 100)}%`;
    case 'times':
      return `${value.toFixed(2)}x`;
    case 'degrees':
      return `${Math.round(value)}°`;
    default:
      return `${value.toFixed(1)} px`;
  }
}

/** Mask used when a clip gets one for the first time. */
export const DEFAULT_MASK: ClipMask = { shape: 'rectangle', x: 0.5, y: 0.5, width: 0.6, height: 0.6, feather: 0 };

const MASK_FIELDS: Partial<Record<KeyframeProperty, keyof ClipMask>> = {
  maskX: 'x',
  maskY: 'y',
  maskWidth: 'width',
  maskHeight: 'height',
  maskFeather: 'feather',
};

/** Keyframes closer than this (seconds) are treated as the same instant. */
const SAME_TIME = 1 / 120;

/** Static (non-animated) value of a property. */
export function baseValue(clip: EditorClip, property: KeyframeProperty): number {
  const maskField = MASK_FIELDS[property];
  if (maskField) {
    return (clip.mask ?? DEFAULT_MASK)[maskField] as number;
  }
  switch (property) {
    case 'x':
      return clip.x ?? 0.5;
    case 'y':
      return clip.y ?? 0.5;
    case 'scale':
      return clip.scale ?? 1;
    case 'rotation':
      return clip.rotation ?? 0;
    case 'opacity':
      return clip.opacity ?? 1;
    case 'volume':
      return clip.volume;
    case 'blur':
      return clip.adjustments?.blur ?? 0;
    case 'textReveal':
      return clip.textReveal ?? 1;
    case 'anchorX':
    case 'anchorY':
    case 'cropLeft':
    case 'cropRight':
    case 'cropTop':
    case 'cropBottom':
      return clip[property] ?? 0;
    default:
      return 0;
  }
}

/** Patch that sets the static value of a property (where it is stored depends on the property). */
export function withBaseValue(clip: EditorClip, property: KeyframeProperty, value: number): Partial<EditorClip> {
  const maskField = MASK_FIELDS[property];
  if (maskField) {
    return { mask: { ...(clip.mask ?? DEFAULT_MASK), [maskField]: value } };
  }
  if (property === 'blur') {
    return { adjustments: { ...clip.adjustments, blur: value } };
  }
  return { [property]: value } as Partial<EditorClip>;
}

/** Bezier handles equivalent to the named easings (for the curve editor). */
export const EASING_HANDLES: Record<Exclude<KeyframeEasing, 'hold' | 'bezier'>, BezierHandles> = {
  linear: [0, 0, 1, 1],
  'ease-in': [0.55, 0.05, 0.85, 0.35],
  'ease-out': [0.15, 0.65, 0.45, 0.95],
  'ease-in-out': [0.65, 0, 0.35, 1],
};

/** Ready-made curves for the editor, including overshoot. */
export const BEZIER_PRESETS: Array<{ id: string; label: string; handles: BezierHandles }> = [
  { id: 'linear', label: t('Lineal'), handles: [0, 0, 1, 1] },
  { id: 'smooth', label: t('Suave'), handles: [0.42, 0, 0.58, 1] },
  { id: 'in', label: t('Acelerar'), handles: [0.55, 0.05, 0.85, 0.35] },
  { id: 'out', label: t('Frenar'), handles: [0.15, 0.65, 0.45, 0.95] },
  { id: 'back', label: t('Rebote'), handles: [0.34, 1.56, 0.64, 1] },
  { id: 'anticipate', label: t('Anticipar'), handles: [0.36, -0.4, 0.66, 0] },
];

/** y of a cubic-bezier timing curve at x (0..1). */
export function cubicBezier([x1, y1, x2, y2]: BezierHandles, x: number) {
  const t0 = Math.min(1, Math.max(0, x));
  const ax = 3 * x1 - 3 * x2 + 1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  // Bisection on x(t) = x: monotonic for x1, x2 in 0..1.
  let low = 0;
  let high = 1;
  let t = t0;
  for (let step = 0; step < 30; step += 1) {
    const value = sampleX(t);
    if (Math.abs(value - t0) < 1e-6) {
      break;
    }
    if (value < t0) {
      low = t;
    } else {
      high = t;
    }
    t = (low + high) / 2;
  }
  const ay = 3 * y1 - 3 * y2 + 1;
  const by = 3 * y2 - 6 * y1;
  const cy = 3 * y1;
  return ((ay * t + by) * t + cy) * t;
}

export function ease(easing: KeyframeEasing, t: number, handles?: BezierHandles) {
  const x = Math.min(1, Math.max(0, t));
  switch (easing) {
    case 'hold':
      return 0;
    case 'ease-in':
      return x * x * x;
    case 'ease-out':
      return 1 - (1 - x) ** 3;
    case 'ease-in-out':
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case 'bezier':
      return cubicBezier(handles ?? [0.42, 0, 0.58, 1], x);
    default:
      return x;
  }
}

/** Value of a keyframe track at clip-local time. Before the first key it holds the first value, after the last it holds the last. */
export function interpolate(keys: Keyframe[], localTime: number) {
  if (keys.length === 0) {
    return null;
  }
  if (localTime <= keys[0].time) {
    return keys[0].value;
  }
  const last = keys[keys.length - 1];
  if (localTime >= last.time) {
    return last.value;
  }

  for (let index = 0; index < keys.length - 1; index += 1) {
    const from = keys[index];
    const to = keys[index + 1];
    if (localTime >= from.time && localTime < to.time) {
      const span = to.time - from.time;
      const progress = span > 0 ? (localTime - from.time) / span : 1;
      return from.value + (to.value - from.value) * ease(from.easing, progress, from.bezier);
    }
  }
  return last.value;
}

/** Effective value of a property at clip-local time (keyframes win over the static value). */
export function valueAt(clip: EditorClip, property: KeyframeProperty, localTime: number) {
  const keys = clip.keyframes?.[property];
  if (keys && keys.length > 0) {
    return interpolate(keys, localTime) ?? baseValue(clip, property);
  }
  return baseValue(clip, property);
}

export function hasKeyframes(clip: EditorClip, property?: KeyframeProperty) {
  if (!clip.keyframes) {
    return false;
  }
  if (property) {
    return (clip.keyframes[property]?.length ?? 0) > 0;
  }
  return Object.values(clip.keyframes).some((keys) => (keys?.length ?? 0) > 0);
}

export function keyframeAt(clip: EditorClip, property: KeyframeProperty, localTime: number) {
  return clip.keyframes?.[property]?.find((key) => Math.abs(key.time - localTime) < SAME_TIME) ?? null;
}

function withTrack(keyframes: ClipKeyframes | undefined, property: KeyframeProperty, keys: Keyframe[]): ClipKeyframes | undefined {
  const next: ClipKeyframes = { ...keyframes };
  if (keys.length === 0) {
    delete next[property];
  } else {
    next[property] = keys;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Adds or replaces the keyframe at `localTime`. Returns the new keyframes object. */
export function setKeyframe(clip: EditorClip, property: KeyframeProperty, localTime: number, value: number, easing: KeyframeEasing = 'ease-in-out') {
  const time = Math.max(0, localTime);
  const keys = (clip.keyframes?.[property] ?? []).filter((key) => Math.abs(key.time - time) >= SAME_TIME);
  const existing = clip.keyframes?.[property]?.find((key) => Math.abs(key.time - time) < SAME_TIME);
  keys.push(existing ? { ...existing, time, value } : { time, value, easing });
  keys.sort((a, b) => a.time - b.time);
  return withTrack(clip.keyframes, property, keys);
}

export function removeKeyframe(clip: EditorClip, property: KeyframeProperty, localTime: number) {
  const keys = (clip.keyframes?.[property] ?? []).filter((key) => Math.abs(key.time - localTime) >= SAME_TIME);
  return withTrack(clip.keyframes, property, keys);
}

export function setKeyframeEasing(clip: EditorClip, property: KeyframeProperty, localTime: number, easing: KeyframeEasing, bezier?: BezierHandles) {
  const keys = (clip.keyframes?.[property] ?? []).map((key) => {
    if (Math.abs(key.time - localTime) >= SAME_TIME) {
      return key;
    }
    if (easing === 'bezier') {
      const handles = bezier ?? key.bezier ?? (key.easing !== 'hold' && key.easing !== 'bezier' ? EASING_HANDLES[key.easing] : EASING_HANDLES['ease-in-out']);
      return { ...key, easing, bezier: handles };
    }
    const { bezier: _unused, ...rest } = key;
    return { ...rest, easing };
  });
  return withTrack(clip.keyframes, property, keys);
}

/**
 * Moves one keyframe of a property to a new time and value. The time stays strictly between its
 * neighbors so keys never swap order.
 */
export function moveKeyframe(clip: EditorClip, property: KeyframeProperty, fromTime: number, toTime: number, value: number, maxTime: number) {
  const keys = clip.keyframes?.[property] ?? [];
  const index = keys.findIndex((key) => Math.abs(key.time - fromTime) < SAME_TIME);
  if (index === -1) {
    return clip.keyframes;
  }
  const min = index > 0 ? keys[index - 1].time + SAME_TIME : 0;
  const max = index < keys.length - 1 ? keys[index + 1].time - SAME_TIME : maxTime;
  const time = Math.min(max, Math.max(min, toTime));
  return withTrack(clip.keyframes, property, keys.map((key, keyIndex) => (keyIndex === index ? { ...key, time, value } : key)));
}

/** Moves every keyframe at `fromTime` (all properties) to `toTime`, replacing keys already there. */
export function moveKeyframesAt<K extends string>(keyframes: Partial<Record<K, Keyframe[]>> | undefined, fromTime: number, toTime: number, maxTime: number) {
  if (!keyframes) {
    return keyframes;
  }
  const time = Math.min(maxTime, Math.max(0, toTime));
  const next: Partial<Record<K, Keyframe[]>> = {};
  (Object.keys(keyframes) as K[]).forEach((property) => {
    const keys = keyframes[property] ?? [];
    const moving = keys.find((key) => Math.abs(key.time - fromTime) < SAME_TIME);
    if (!moving) {
      next[property] = keys;
      return;
    }
    next[property] = [...keys.filter((key) => key !== moving && Math.abs(key.time - time) >= SAME_TIME), { ...moving, time }].sort((a, b) => a.time - b.time);
  });
  return next;
}

/** Properties that have keyframes, in the order of KEYFRAME_PROPERTIES. */
export function animatedProperties(clip: EditorClip) {
  return KEYFRAME_PROPERTIES.filter((entry) => hasKeyframes(clip, entry.id)).map((entry) => entry.id);
}

export function clearKeyframes(clip: EditorClip, property: KeyframeProperty) {
  return withTrack(clip.keyframes, property, []);
}

/** All keyframe times of a clip (any property), sorted and unique. */
export function keyframeTimes(clip: EditorClip) {
  const times: number[] = [];
  const tracks: Array<Keyframe[] | undefined> = [...Object.values(clip.keyframes ?? {}), ...(clip.effects ?? []).flatMap((effect) => Object.values(effect.keyframes ?? {}))];
  tracks.forEach((keys) =>
    keys?.forEach((key) => {
      if (!times.some((time) => Math.abs(time - key.time) < SAME_TIME)) {
        times.push(key.time);
      }
    }),
  );
  return times.sort((a, b) => a - b);
}

/**
 * Splits keyframes at clip-local `offset`. Both halves get a key at the cut holding the
 * value there, so the animation looks the same after the split.
 */
export function splitKeyframes<K extends string>(keyframes: Partial<Record<K, Keyframe[]>> | undefined, offset: number): [Partial<Record<K, Keyframe[]>> | undefined, Partial<Record<K, Keyframe[]>> | undefined] {
  if (!keyframes) {
    return [undefined, undefined];
  }

  const left: Partial<Record<K, Keyframe[]>> = {};
  const right: Partial<Record<K, Keyframe[]>> = {};
  (Object.keys(keyframes) as K[]).forEach((property) => {
    const keys = keyframes[property];
    if (!keys || keys.length === 0) {
      return;
    }
    const valueAtCut = interpolate(keys, offset) ?? keys[0].value;
    const easingAtCut = [...keys].reverse().find((key) => key.time <= offset)?.easing ?? keys[0].easing;
    const before = keys.filter((key) => key.time < offset - SAME_TIME);
    const after = keys.filter((key) => key.time > offset + SAME_TIME).map((key) => ({ ...key, time: key.time - offset }));
    left[property] = [...before, { time: offset, value: valueAtCut, easing: easingAtCut }];
    right[property] = [{ time: 0, value: valueAtCut, easing: easingAtCut }, ...after];
  });

  return [Object.keys(left).length ? left : undefined, Object.keys(right).length ? right : undefined];
}

/** Shifts keyframes when the clip start is trimmed by `delta` seconds (positive = start moved later). */
export function shiftKeyframes<K extends string>(keyframes: Partial<Record<K, Keyframe[]>> | undefined, delta: number): Partial<Record<K, Keyframe[]>> | undefined {
  if (!keyframes || delta === 0) {
    return keyframes;
  }
  const next: Partial<Record<K, Keyframe[]>> = {};
  (Object.keys(keyframes) as K[]).forEach((property) => {
    const keys = keyframes[property];
    if (keys) {
      next[property] = keys.map((key) => ({ ...key, time: Math.max(0, key.time - delta) }));
    }
  });
  return next;
}
