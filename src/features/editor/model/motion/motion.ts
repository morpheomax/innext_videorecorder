import { t } from '../../../../i18n';
/**
 * Motion engine timing: kinetic text (per letter, word or line) and motion graphic elements.
 * Everything here is a pure function of time, so a frame looks the same in the preview and in
 * the export, and an agent can reason about any instant.
 */
import { clamp } from '../timeline/timeline-utils';
import type { MotionElement, MotionElementAnimation, MotionElementLoop, TextAnimation, TextAnimationPreset, TextHighlightMode, TextLoopPreset } from '../../types';

// ----- easing -----

export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** Overshoots past 1 and settles (pop). */
export const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

// ----- catalogs (labels in Spanish for the UI, ids for agents) -----

export const TEXT_ANIMATION_PRESETS: Array<{ value: TextAnimationPreset; label: string }> = [
  { value: 'none', label: t('Sin animacion') },
  { value: 'fade', label: t('Aparecer') },
  { value: 'rise', label: t('Subir') },
  { value: 'drop', label: t('Caer') },
  { value: 'pop', label: t('Rebote') },
  { value: 'zoom', label: t('Impacto') },
  { value: 'blur', label: t('Enfocar') },
  { value: 'slide', label: t('Deslizar') },
  { value: 'spin', label: t('Girar') },
  { value: 'typewriter', label: t('Maquina de escribir') },
];

export const TEXT_LOOP_PRESETS: Array<{ value: TextLoopPreset; label: string }> = [
  { value: 'none', label: t('Ninguno') },
  { value: 'wave', label: t('Onda') },
  { value: 'float', label: t('Flotar') },
  { value: 'pulse', label: t('Pulso') },
  { value: 'shake', label: t('Temblor') },
];

export const TEXT_HIGHLIGHT_MODES: Array<{ value: TextHighlightMode; label: string }> = [
  { value: 'none', label: t('Ninguno') },
  { value: 'color', label: t('Color de la palabra') },
  { value: 'box', label: t('Caja detras de la palabra') },
];

export const ELEMENT_ANIMATIONS: Array<{ value: MotionElementAnimation; label: string }> = [
  { value: 'none', label: t('Ninguna') },
  { value: 'fade', label: t('Aparecer') },
  { value: 'rise', label: t('Subir') },
  { value: 'drop', label: t('Caer') },
  { value: 'pop', label: t('Rebote') },
  { value: 'spring', label: t('Resorte') },
  { value: 'zoom', label: t('Zoom') },
  { value: 'slide-left', label: t('Desde la izquierda') },
  { value: 'slide-right', label: t('Desde la derecha') },
  { value: 'wipe-right', label: t('Barrido a la derecha') },
  { value: 'wipe-left', label: t('Barrido a la izquierda') },
  { value: 'wipe-up', label: t('Barrido hacia arriba') },
  { value: 'wipe-down', label: t('Barrido hacia abajo') },
];

export const ELEMENT_LOOPS: Array<{ value: MotionElementLoop; label: string }> = [
  { value: 'none', label: t('Ninguno') },
  { value: 'pulse', label: t('Pulso') },
  { value: 'float', label: t('Flotar') },
  { value: 'spin', label: t('Girar') },
  { value: 'wiggle', label: t('Balanceo') },
];

/** Ready-made kinetic text looks (one click in the inspector, or `style` for agents). */
export const TEXT_ANIMATION_STYLES: Array<{ id: string; label: string; hint: string; animation: TextAnimation }> = [
  { id: 'word-pop', label: t('Palabra por palabra'), hint: t('Cada palabra entra con rebote'), animation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.12, duration: 0.35 } },
  { id: 'karaoke', label: t('Karaoke'), hint: t('Una caja de color sigue la palabra que se dice'), animation: { in: 'fade', unit: 'word', stagger: 0.03, duration: 0.2, highlight: 'box', highlightColor: '#facc15' } },
  { id: 'word-color', label: t('Palabra resaltada'), hint: t('La palabra actual cambia de color'), animation: { in: 'rise', unit: 'word', stagger: 0.05, duration: 0.3, highlight: 'color', highlightColor: '#34d399' } },
  { id: 'letters', label: t('Letra por letra'), hint: t('Las letras suben una tras otra'), animation: { in: 'rise', out: 'fade', unit: 'letter', stagger: 0.03, duration: 0.4 } },
  { id: 'lines', label: t('Lineas'), hint: t('Cada linea sube por separado'), animation: { in: 'rise', out: 'drop', unit: 'line', stagger: 0.18, duration: 0.6 } },
  { id: 'typewriter', label: t('Maquina de escribir'), hint: t('Aparece letra a letra'), animation: { in: 'typewriter', unit: 'letter', stagger: 0.045, duration: 0.05 } },
  { id: 'focus', label: t('Enfoque'), hint: t('Las palabras se enfocan'), animation: { in: 'blur', out: 'blur', unit: 'word', stagger: 0.1, duration: 0.5 } },
  { id: 'slam', label: t('Impacto'), hint: t('Palabras grandes que golpean'), animation: { in: 'zoom', out: 'fade', unit: 'word', stagger: 0.22, duration: 0.25 } },
  { id: 'wave', label: t('Onda'), hint: t('Entra y queda ondulando'), animation: { in: 'rise', unit: 'letter', stagger: 0.03, duration: 0.4, loop: 'wave' } },
];

export function hasTextAnimation(animation: TextAnimation | undefined): animation is TextAnimation {
  if (!animation) {
    return false;
  }
  const on = (value: string | undefined) => Boolean(value) && value !== 'none';
  return on(animation.in) || on(animation.out) || on(animation.loop) || on(animation.highlight) || Boolean(animation.keywords?.length);
}

// ----- kinetic text -----

/** Transform of one text unit. Offsets and blur are in font sizes, rotation in degrees. */
export interface UnitState {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  rotation: number;
  blur: number;
}

const restingUnit = (): UnitState => ({ alpha: 1, dx: 0, dy: 0, scale: 1, rotation: 0, blur: 0 });

/** Unit animation length and stagger, shrunk so the in and out sequences fit in the clip. */
export function unitTiming(animation: TextAnimation, count: number, length: number) {
  const hasIn = Boolean(animation.in) && animation.in !== 'none';
  const hasOut = Boolean(animation.out) && animation.out !== 'none';
  const budget = Math.max(0.01, length / (hasIn && hasOut ? 2 : 1));
  const duration = Math.min(Math.max(0.01, animation.duration ?? 0.4), budget);
  let stagger = Math.max(0, animation.stagger ?? 0.08);
  if (count > 1 && duration + stagger * (count - 1) > budget) {
    stagger = Math.max(0, (budget - duration) / (count - 1));
  }
  return { duration, stagger, hasIn, hasOut };
}

/** `p` is how far the unit is on screen: 0 hidden, 1 at rest. */
function applyUnitPreset(state: UnitState, preset: TextAnimationPreset, p: number) {
  const e = easeOutCubic(p);
  const away = 1 - e;
  switch (preset) {
    case 'fade':
      state.alpha *= e;
      break;
    case 'rise':
      state.dy += away * 0.6;
      state.alpha *= e;
      break;
    case 'drop':
      state.dy -= away * 0.6;
      state.alpha *= e;
      break;
    case 'pop':
      state.scale *= Math.max(0, easeOutBack(p));
      state.alpha *= clamp(p * 3, 0, 1);
      break;
    case 'zoom':
      state.scale *= 1 + away * 1.6;
      state.alpha *= e;
      break;
    case 'blur':
      state.blur += away * 0.45;
      state.alpha *= e;
      break;
    case 'slide':
      state.dx += away * 1.2;
      state.alpha *= e;
      break;
    case 'spin':
      state.rotation -= away * 90;
      state.scale *= 0.5 + 0.5 * e;
      state.alpha *= e;
      break;
    case 'typewriter':
      state.alpha *= p > 0 ? 1 : 0;
      break;
    default:
      break;
  }
}

/**
 * State of unit `index` of `count` at `time` seconds into a text that lasts `length` seconds.
 * Units come in one after the other from the start and leave one after the other at the end.
 */
export function unitStateAt(animation: TextAnimation, index: number, count: number, time: number, length: number, inStart?: number): UnitState {
  const state = restingUnit();
  const { duration, stagger, hasIn, hasOut } = unitTiming(animation, count, length);
  if (hasIn) {
    // `inStart`: when the word is actually said (captions made from speech).
    applyUnitPreset(state, animation.in!, clamp((time - (inStart ?? index * stagger)) / duration, 0, 1));
  }
  if (hasOut) {
    // With spoken word times, every word leaves together at the end (never before it is in);
    // otherwise the units leave one after the other, like they came in.
    const outStart =
      inStart !== undefined ? Math.max(length - duration, inStart + duration) : length - (duration + stagger * (count - 1)) + index * stagger;
    const progress = clamp((time - outStart) / duration, 0, 1);
    applyUnitPreset(state, animation.out!, 1 - progress);
  }
  switch (animation.loop) {
    case 'wave':
      state.dy += Math.sin(2 * Math.PI * (time * 1.1 - index * 0.09)) * 0.08;
      break;
    case 'float':
      state.dy += Math.sin(2 * Math.PI * time * 0.45) * 0.06;
      break;
    case 'pulse':
      state.scale *= 1 + 0.06 * Math.sin(2 * Math.PI * time * 1.4);
      break;
    case 'shake':
      state.dx += Math.sin(time * 47 + index * 1.7) * 0.025;
      state.dy += Math.cos(time * 39 + index * 2.3) * 0.025;
      break;
    default:
      break;
  }
  return state;
}

/**
 * Word being said at `time`, when the words are spread over `length` seconds in proportion to
 * their length (a good guess for speech without word timings). -1 before the first word.
 */
export function activeWordIndex(words: string[], time: number, length: number) {
  if (words.length === 0 || length <= 0 || time < 0) {
    return -1;
  }
  const weights = words.map((word) => Math.max(1, Array.from(word).length) + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let elapsed = 0;
  for (let index = 0; index < words.length; index += 1) {
    elapsed += (weights[index] / total) * length;
    if (time < elapsed) {
      return index;
    }
  }
  return words.length - 1;
}

/** Word said at `time` from real word timings: the last one that started (-1 before the first). */
export function activeTimedWord(times: Array<{ start: number }>, time: number) {
  let active = -1;
  times.forEach((word, index) => {
    if (word.start <= time) {
      active = index;
    }
  });
  return active;
}

/** Splits text into graphemes (emoji and accents stay whole). */
export function splitGraphemes(text: string) {
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => { segment(input: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Segmenter) {
    return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

// ----- motion elements -----

/** State of an element at a scene time. dx/dy are frame fractions; reveal is in box fractions. */
export interface ElementState {
  visible: boolean;
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  rotation: number;
  reveal: { x0: number; x1: number; y0: number; y1: number } | null;
  /** Seconds since the element appeared. */
  localTime: number;
  /** Seconds the element stays on screen. */
  length: number;
}

export function elementWindow(element: MotionElement, sceneLength: number) {
  const start = clamp(element.start ?? 0, 0, sceneLength);
  const end = clamp(element.end ?? sceneLength, start, sceneLength);
  return { start, end };
}

/** 0 → 1 with a damped bounce past 1 (reaches exactly 1 at p = 1). */
export function springOut(p: number) {
  const t = clamp(p, 0, 1);
  return 1 - Math.exp(-5.5 * t) * Math.cos(2.6 * Math.PI * t) * (1 - t);
}

function applyElementPreset(state: ElementState, preset: MotionElementAnimation, p: number) {
  const e = easeOutCubic(p);
  const away = 1 - e;
  const reveal = (box: NonNullable<ElementState['reveal']>) => {
    const current = state.reveal ?? { x0: 0, x1: 1, y0: 0, y1: 1 };
    state.reveal = { x0: Math.max(current.x0, box.x0), x1: Math.min(current.x1, box.x1), y0: Math.max(current.y0, box.y0), y1: Math.min(current.y1, box.y1) };
  };
  switch (preset) {
    case 'fade':
      state.alpha *= e;
      break;
    case 'rise':
      state.dy += away * 0.06;
      state.alpha *= e;
      break;
    case 'drop':
      state.dy -= away * 0.06;
      state.alpha *= e;
      break;
    case 'pop':
      state.scale *= Math.max(0, easeOutBack(p));
      state.alpha *= clamp(p * 3, 0, 1);
      break;
    case 'spring':
      // A damped spring: overshoots, settles, and comes up from a little below.
      state.scale *= 0.55 + 0.45 * springOut(p);
      state.dy += (1 - springOut(p)) * 0.02;
      state.alpha *= clamp(p * 4, 0, 1);
      break;
    case 'zoom':
      state.scale *= 0.6 + 0.4 * e;
      state.alpha *= e;
      break;
    case 'slide-left':
      state.dx -= away * 0.25;
      state.alpha *= e;
      break;
    case 'slide-right':
      state.dx += away * 0.25;
      state.alpha *= e;
      break;
    case 'wipe-right':
      reveal({ x0: 0, x1: e, y0: 0, y1: 1 });
      break;
    case 'wipe-left':
      reveal({ x0: 1 - e, x1: 1, y0: 0, y1: 1 });
      break;
    case 'wipe-up':
      reveal({ x0: 0, x1: 1, y0: 1 - e, y1: 1 });
      break;
    case 'wipe-down':
      reveal({ x0: 0, x1: 1, y0: 0, y1: e });
      break;
    default:
      break;
  }
}

export function elementStateAt(element: MotionElement, time: number, sceneLength: number): ElementState {
  const { start, end } = elementWindow(element, sceneLength);
  const length = end - start;
  const state: ElementState = { visible: time >= start && time < end, alpha: clamp(element.opacity ?? 1, 0, 1), dx: 0, dy: 0, scale: 1, rotation: element.rotation ?? 0, reveal: null, localTime: time - start, length };
  if (!state.visible) {
    return state;
  }
  const duration = Math.max(0.01, Math.min(element.animDuration ?? 0.5, length / 2));
  if (element.in && element.in !== 'none') {
    applyElementPreset(state, element.in, clamp((time - start) / duration, 0, 1));
  }
  if (element.out && element.out !== 'none') {
    applyElementPreset(state, element.out, clamp((end - time) / duration, 0, 1));
  }
  const t = time - start;
  switch (element.loop) {
    case 'pulse':
      state.scale *= 1 + 0.05 * Math.sin(2 * Math.PI * t * 1.3);
      break;
    case 'float':
      state.dy += Math.sin(2 * Math.PI * t * 0.45) * 0.008;
      break;
    case 'spin':
      state.rotation += t * 90;
      break;
    case 'wiggle':
      state.rotation += Math.sin(2 * Math.PI * t * 1.5) * 4;
      break;
    default:
      break;
  }
  return state;
}

/** Counters are written the Chilean way: 12.345,6 */
const NUMBER_LOCALE = 'es-CL';

export function counterText(element: MotionElement, localTime: number) {
  const from = element.from ?? 0;
  const to = element.to ?? 100;
  const duration = Math.max(0.01, element.countDuration ?? 1.5);
  const value = from + (to - from) * easeOutCubic(clamp(localTime / duration, 0, 1));
  const decimals = clamp(Math.round(element.decimals ?? 0), 0, 4);
  const number = new Intl.NumberFormat(NUMBER_LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
  return `${element.prefix ?? ''}${number}${element.suffix ?? ''}`;
}

/** Filled fraction of a progress bar: from `from` to `to` (0..1) while it is on screen. */
export function progressFill(element: MotionElement, localTime: number, length: number) {
  const from = clamp(element.from ?? 0, 0, 1);
  const to = clamp(element.to ?? 1, 0, 1);
  return from + (to - from) * clamp(length > 0 ? localTime / length : 1, 0, 1);
}
