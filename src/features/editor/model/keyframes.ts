import type { ClipKeyframes, EditorClip, Keyframe, KeyframeEasing, KeyframeProperty } from '../types';

export const KEYFRAME_PROPERTIES: Array<{ id: KeyframeProperty; label: string; min: number; max: number; step: number }> = [
  { id: 'x', label: 'Posicion X', min: -0.5, max: 1.5, step: 0.01 },
  { id: 'y', label: 'Posicion Y', min: -0.5, max: 1.5, step: 0.01 },
  { id: 'scale', label: 'Escala', min: 0.05, max: 4, step: 0.01 },
  { id: 'rotation', label: 'Rotacion', min: -360, max: 360, step: 1 },
  { id: 'opacity', label: 'Opacidad', min: 0, max: 1, step: 0.01 },
  { id: 'volume', label: 'Volumen', min: 0, max: 2, step: 0.01 },
];

/** Keyframes closer than this (seconds) are treated as the same instant. */
const SAME_TIME = 1 / 120;

/** Static (non-animated) value of a property. */
export function baseValue(clip: EditorClip, property: KeyframeProperty) {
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
  }
}

export function ease(easing: KeyframeEasing, t: number) {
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
      return from.value + (to.value - from.value) * ease(from.easing, progress);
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
  keys.push({ time, value, easing: existing?.easing ?? easing });
  keys.sort((a, b) => a.time - b.time);
  return withTrack(clip.keyframes, property, keys);
}

export function removeKeyframe(clip: EditorClip, property: KeyframeProperty, localTime: number) {
  const keys = (clip.keyframes?.[property] ?? []).filter((key) => Math.abs(key.time - localTime) >= SAME_TIME);
  return withTrack(clip.keyframes, property, keys);
}

export function setKeyframeEasing(clip: EditorClip, property: KeyframeProperty, localTime: number, easing: KeyframeEasing) {
  const keys = (clip.keyframes?.[property] ?? []).map((key) => (Math.abs(key.time - localTime) < SAME_TIME ? { ...key, easing } : key));
  return withTrack(clip.keyframes, property, keys);
}

export function clearKeyframes(clip: EditorClip, property: KeyframeProperty) {
  return withTrack(clip.keyframes, property, []);
}

/** All keyframe times of a clip (any property), sorted and unique. */
export function keyframeTimes(clip: EditorClip) {
  const times: number[] = [];
  Object.values(clip.keyframes ?? {}).forEach((keys) =>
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
export function splitKeyframes(keyframes: ClipKeyframes | undefined, offset: number): [ClipKeyframes | undefined, ClipKeyframes | undefined] {
  if (!keyframes) {
    return [undefined, undefined];
  }

  const left: ClipKeyframes = {};
  const right: ClipKeyframes = {};
  (Object.keys(keyframes) as KeyframeProperty[]).forEach((property) => {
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
export function shiftKeyframes(keyframes: ClipKeyframes | undefined, delta: number): ClipKeyframes | undefined {
  if (!keyframes || delta === 0) {
    return keyframes;
  }
  const next: ClipKeyframes = {};
  (Object.keys(keyframes) as KeyframeProperty[]).forEach((property) => {
    const keys = keyframes[property];
    if (keys) {
      next[property] = keys.map((key) => ({ ...key, time: Math.max(0, key.time - delta) }));
    }
  });
  return next;
}
