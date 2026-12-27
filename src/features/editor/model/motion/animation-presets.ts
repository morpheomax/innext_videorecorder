import { t } from '../../../../i18n';
/**
 * Animation presets (entrance, exit, emphasis). Each one writes ordinary keyframes, so the
 * result can be edited afterwards like any other animation.
 */
import { setKeyframe, valueAt } from './keyframes';
import { clipDuration } from '../timeline/timeline-utils';
import type { BezierHandles, ClipKeyframes, EditorClip, KeyframeEasing, KeyframeProperty } from '../../types';

export type AnimationPresetKind = 'in' | 'out' | 'emphasis';

interface PresetTrack {
  property: KeyframeProperty;
  /** Points along the window (0..1) and the value there, from the resting value. */
  points: Array<[number, (rest: number) => number]>;
  easing?: KeyframeEasing;
  bezier?: BezierHandles;
}

export interface AnimationPreset {
  id: string;
  label: string;
  kind: AnimationPresetKind;
  /** Default length in seconds; `whole` presets span the entire clip. */
  duration: number | 'whole';
  only?: 'text' | 'media';
  tracks: PresetTrack[];
}

const OUT: BezierHandles = [0.15, 0.65, 0.45, 0.95];
const IN: BezierHandles = [0.55, 0.05, 0.85, 0.35];
const BACK: BezierHandles = [0.34, 1.56, 0.64, 1];

const enter = (property: KeyframeProperty, from: (rest: number) => number, bezier: BezierHandles = OUT): PresetTrack => ({ property, points: [[0, from], [1, (rest) => rest]], easing: 'bezier', bezier });
const leave = (property: KeyframeProperty, to: (rest: number) => number, bezier: BezierHandles = IN): PresetTrack => ({ property, points: [[0, (rest) => rest], [1, to]], easing: 'bezier', bezier });

export const ANIMATION_PRESETS: AnimationPreset[] = [
  { id: 'fade-in', label: t('Aparecer'), kind: 'in', duration: 0.5, tracks: [enter('opacity', () => 0)] },
  { id: 'slide-in-left', label: t('Desde la izquierda'), kind: 'in', duration: 0.6, tracks: [enter('x', (rest) => rest - 0.6), enter('opacity', () => 0)] },
  { id: 'slide-in-right', label: t('Desde la derecha'), kind: 'in', duration: 0.6, tracks: [enter('x', (rest) => rest + 0.6), enter('opacity', () => 0)] },
  { id: 'slide-in-up', label: t('Desde abajo'), kind: 'in', duration: 0.6, tracks: [enter('y', (rest) => rest + 0.5), enter('opacity', () => 0)] },
  { id: 'slide-in-down', label: t('Desde arriba'), kind: 'in', duration: 0.6, tracks: [enter('y', (rest) => rest - 0.5), enter('opacity', () => 0)] },
  { id: 'zoom-in', label: t('Zoom'), kind: 'in', duration: 0.5, tracks: [enter('scale', (rest) => rest * 0.3), enter('opacity', () => 0)] },
  { id: 'pop-in', label: t('Rebote'), kind: 'in', duration: 0.55, tracks: [enter('scale', () => 0.05, BACK), enter('opacity', () => 0)] },
  { id: 'spin-in', label: t('Girar'), kind: 'in', duration: 0.7, tracks: [enter('rotation', (rest) => rest - 180), enter('scale', (rest) => rest * 0.4), enter('opacity', () => 0)] },
  { id: 'blur-in', label: t('Enfocar'), kind: 'in', duration: 0.6, tracks: [enter('blur', () => 30), enter('opacity', () => 0)] },
  { id: 'wipe-in', label: t('Revelar (recorte)'), kind: 'in', duration: 0.6, only: 'media', tracks: [enter('cropRight', () => 0.9)] },
  { id: 'typewriter', label: t('Maquina de escribir'), kind: 'in', duration: 1.2, only: 'text', tracks: [{ property: 'textReveal', points: [[0, () => 0], [1, () => 1]], easing: 'linear' }] },

  { id: 'fade-out', label: t('Desvanecer'), kind: 'out', duration: 0.5, tracks: [leave('opacity', () => 0)] },
  { id: 'slide-out-left', label: t('Hacia la izquierda'), kind: 'out', duration: 0.6, tracks: [leave('x', (rest) => rest - 0.6), leave('opacity', () => 0)] },
  { id: 'slide-out-right', label: t('Hacia la derecha'), kind: 'out', duration: 0.6, tracks: [leave('x', (rest) => rest + 0.6), leave('opacity', () => 0)] },
  { id: 'slide-out-down', label: t('Hacia abajo'), kind: 'out', duration: 0.6, tracks: [leave('y', (rest) => rest + 0.5), leave('opacity', () => 0)] },
  { id: 'zoom-out', label: t('Alejar'), kind: 'out', duration: 0.5, tracks: [leave('scale', (rest) => rest * 0.3), leave('opacity', () => 0)] },
  { id: 'spin-out', label: t('Girar'), kind: 'out', duration: 0.7, tracks: [leave('rotation', (rest) => rest + 180), leave('scale', (rest) => rest * 0.4), leave('opacity', () => 0)] },
  { id: 'blur-out', label: t('Desenfocar'), kind: 'out', duration: 0.6, tracks: [leave('blur', () => 30), leave('opacity', () => 0)] },

  {
    id: 'pulse',
    label: t('Pulso'),
    kind: 'emphasis',
    duration: 0.6,
    tracks: [{ property: 'scale', points: [[0, (rest) => rest], [0.4, (rest) => rest * 1.15], [1, (rest) => rest]], easing: 'ease-in-out' }],
  },
  {
    id: 'shake',
    label: t('Sacudida'),
    kind: 'emphasis',
    duration: 0.5,
    tracks: [
      {
        property: 'x',
        points: [[0, (rest) => rest], [0.15, (rest) => rest + 0.02], [0.35, (rest) => rest - 0.02], [0.55, (rest) => rest + 0.014], [0.75, (rest) => rest - 0.008], [1, (rest) => rest]],
        easing: 'ease-in-out',
      },
    ],
  },
  {
    id: 'wiggle',
    label: t('Balanceo'),
    kind: 'emphasis',
    duration: 0.8,
    tracks: [{ property: 'rotation', points: [[0, (rest) => rest], [0.25, (rest) => rest + 8], [0.5, (rest) => rest - 6], [0.75, (rest) => rest + 3], [1, (rest) => rest]], easing: 'ease-in-out' }],
  },
  {
    id: 'ken-burns',
    label: t('Ken Burns'),
    kind: 'emphasis',
    duration: 'whole',
    only: 'media',
    tracks: [
      { property: 'scale', points: [[0, (rest) => rest], [1, (rest) => rest * 1.2]], easing: 'linear' },
      { property: 'x', points: [[0, (rest) => rest], [1, (rest) => rest + 0.04]], easing: 'linear' },
    ],
  },
];

export function presetsFor(clip: EditorClip, kind: AnimationPresetKind) {
  return ANIMATION_PRESETS.filter((preset) => preset.kind === kind && presetFits(preset, clip));
}

/** Text presets need a text clip; media presets (crop, Ken Burns) need a video or an image. */
export function presetFits(preset: AnimationPreset, clip: Pick<EditorClip, 'kind'>) {
  if (preset.only === 'text') {
    return clip.kind === 'text';
  }
  if (preset.only === 'media') {
    return clip.kind === 'video' || clip.kind === 'image';
  }
  return true;
}

/** Window (clip-local seconds) a preset covers. Emphasis presets start at `at`. */
export function presetWindow(clip: EditorClip, preset: AnimationPreset, duration: number, at = 0) {
  const length = clipDuration(clip);
  if (preset.duration === 'whole') {
    return { start: 0, end: length };
  }
  const span = Math.min(Math.max(0.05, duration), length);
  if (preset.kind === 'in') {
    return { start: 0, end: span };
  }
  if (preset.kind === 'out') {
    return { start: length - span, end: length };
  }
  const start = Math.min(Math.max(0, at), length - span);
  return { start, end: start + span };
}

/**
 * Keyframes after applying a preset. Keys of the same properties inside the window are
 * replaced; the rest of the animation is kept.
 */
export function applyAnimationPreset(clip: EditorClip, presetId: string, duration: number, at = 0): ClipKeyframes | undefined {
  const preset = ANIMATION_PRESETS.find((entry) => entry.id === presetId);
  if (!preset) {
    return clip.keyframes;
  }
  const window = presetWindow(clip, preset, duration, at);
  const span = window.end - window.start;
  let working: EditorClip = clip;

  for (const track of preset.tracks) {
    // Resting value: where the animation settles (end of an entrance, start of an exit).
    const rest = valueAt(clip, track.property, preset.kind === 'in' ? window.end : window.start);
    const kept = (working.keyframes?.[track.property] ?? []).filter((key) => key.time < window.start - 1e-3 || key.time > window.end + 1e-3);
    working = { ...working, keyframes: { ...working.keyframes, [track.property]: kept } };
    track.points.forEach(([fraction, value], index) => {
      const time = window.start + fraction * span;
      const isLast = index === track.points.length - 1;
      working = { ...working, keyframes: setKeyframe(working, track.property, time, value(rest), track.easing ?? 'ease-in-out') };
      if (track.easing === 'bezier' && !isLast) {
        const keys = working.keyframes?.[track.property]?.map((key) => (Math.abs(key.time - time) < 1e-3 ? { ...key, easing: 'bezier' as const, bezier: track.bezier } : key));
        working = { ...working, keyframes: { ...working.keyframes, [track.property]: keys } };
      }
    });
  }
  return working.keyframes;
}
