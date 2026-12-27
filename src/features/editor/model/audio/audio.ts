import { t } from '../../../../i18n';
import { clamp, clipEnd, clipSpeed, isMediaClip } from '../timeline/timeline-utils';
import type { AudioFadeCurve, ClipAudio, EditorClip } from '../../types';

/** Resolution of the per-asset peak arrays (see waveform-peaks). */
export const AUDIO_PEAKS_PER_SECOND = 50;

export const AUDIO_DEFAULTS = {
  gainDb: 0,
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
  highpass: 0,
  compThreshold: -24,
  compRatio: 4,
  duckAmount: -12,
} as const;

export const FADE_CURVES: Array<{ value: AudioFadeCurve; label: string; hint: string }> = [
  { value: 'linear', label: t('Lineal'), hint: t('Cambio de volumen constante') },
  { value: 'smooth', label: t('Suave'), hint: t('Potencia constante: sin bajon en el medio') },
  { value: 'exponential', label: t('Exponencial'), hint: t('Natural para el oido: rapido al final de la subida') },
];

/** Peak target used by Normalizar, in dBFS. */
export const NORMALIZE_TARGET_DB = -1;
/** Level (0..1 peak) above which a clip counts as having sound, for ducking. */
export const DUCK_THRESHOLD = 0.04;
/** Ducking look-around in seconds: starts slightly before speech and releases after it. */
const DUCK_ATTACK = 0.1;
const DUCK_RELEASE = 0.35;
const DUCK_SAMPLES = 10;

export function dbToGain(db: number) {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number) {
  return gain <= 0 ? Number.NEGATIVE_INFINITY : 20 * Math.log10(gain);
}

export function audioValue<K extends keyof typeof AUDIO_DEFAULTS>(audio: ClipAudio | undefined, key: K): number {
  const value = audio?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : AUDIO_DEFAULTS[key];
}

/** Shapes a linear fade position (0..1) with the clip's audio fade curve. */
export function fadeShape(curve: AudioFadeCurve | undefined, position: number) {
  const t = clamp(position, 0, 1);
  switch (curve) {
    case 'smooth':
      return Math.sin((t * Math.PI) / 2);
    case 'exponential':
      return t * t;
    default:
      return t;
  }
}

/** True when the clip's audio differs from a plain pass-through. */
export function hasAudioProcessing(audio: ClipAudio | undefined) {
  if (!audio) {
    return false;
  }
  return Boolean(audio.compressor || audio.duck || audioValue(audio, 'gainDb') !== 0 || audioValue(audio, 'eqLow') !== 0 || audioValue(audio, 'eqMid') !== 0 || audioValue(audio, 'eqHigh') !== 0 || audioValue(audio, 'highpass') > 0);
}

function mediaTime(clip: EditorClip, time: number) {
  const offset = (time - clip.startTime) * clipSpeed(clip);
  return clip.reversed ? clip.trimEnd - offset : clip.trimStart + offset;
}

/** Peak level (0..1) of a clip at a timeline time, from its asset's peak array. */
export function levelAt(peaks: Float32Array, clip: EditorClip, time: number, peaksPerSecond = AUDIO_PEAKS_PER_SECOND) {
  const index = Math.floor(mediaTime(clip, time) * peaksPerSecond);
  let level = 0;
  for (let at = index - 1; at <= index + 1; at += 1) {
    if (at >= 0 && at < peaks.length) {
      level = Math.max(level, peaks[at]);
    }
  }
  return level;
}

/**
 * Gain (dB) that brings the loudest peak inside the clip's trim range to `target`.
 * Null when the range is silent or there are no peaks.
 */
export function normalizeGainDb(peaks: Float32Array, clip: EditorClip, target = NORMALIZE_TARGET_DB, peaksPerSecond = AUDIO_PEAKS_PER_SECOND) {
  const from = Math.max(0, Math.floor(clip.trimStart * peaksPerSecond));
  const to = Math.min(peaks.length, Math.ceil(clip.trimEnd * peaksPerSecond));
  let peak = 0;
  for (let index = from; index < to; index += 1) {
    peak = Math.max(peak, peaks[index]);
  }
  if (peak < 1e-4) {
    return null;
  }
  return Math.round(clamp(target - gainToDb(peak), -24, 24) * 10) / 10;
}

export interface DuckOptions {
  /** Asset peaks of a clip, when decoded. Without them an active clip counts as sound. */
  peaksFor?: (clip: EditorClip) => Float32Array | null | undefined;
  /** Whether the clip's track is heard (mute/solo). Defaults to true. */
  audible?: (clip: EditorClip) => boolean;
  /** Ducking depth (dB) set on the clip's track, or null when the track does not duck. */
  trackDuck?: (clip: EditorClip) => number | null | undefined;
}

/** Ducking depth for a clip: its own setting first, then its track's. Null = not ducked. */
export function duckAmountFor(clip: EditorClip, options: DuckOptions = {}) {
  if (clip.audio?.duck) {
    return audioValue(clip.audio, 'duckAmount');
  }
  return options.trackDuck?.(clip) ?? null;
}

function hasSound(other: EditorClip, time: number, options: DuckOptions) {
  if (time < other.startTime || time >= clipEnd(other)) {
    return false;
  }
  const peaks = options.peaksFor?.(other);
  if (!peaks || peaks.length === 0) {
    return true;
  }
  return levelAt(peaks, other, time) * Math.max(0, other.volume ?? 1) > DUCK_THRESHOLD;
}

/**
 * Ducking multiplier for a clip marked `audio.duck`: lowered by `duckAmount` dB while any
 * other non-ducked clip has sound, ramping in and out over a short window.
 */
export function duckGain(clip: EditorClip, time: number, clips: EditorClip[], options: DuckOptions = {}) {
  const amount = duckAmountFor(clip, options);
  if (amount === null) {
    return 1;
  }
  const voices = clips.filter((other) => other.id !== clip.id && isMediaClip(other) && !other.muted && !other.reversed && duckAmountFor(other, options) === null && (options.audible?.(other) ?? true));
  if (voices.length === 0) {
    return 1;
  }
  let hits = 0;
  for (let index = 0; index < DUCK_SAMPLES; index += 1) {
    const at = time - DUCK_RELEASE + ((DUCK_RELEASE + DUCK_ATTACK) * index) / (DUCK_SAMPLES - 1);
    if (voices.some((other) => hasSound(other, at, options))) {
      hits += 1;
    }
  }
  return dbToGain(amount * (hits / DUCK_SAMPLES));
}

/** Volume (0..2) for a point on the clip's volume line, from its height in pixels. */
export function volumeFromY(y: number, height: number) {
  return Math.round(clamp((1 - y / Math.max(1, height)) * 2, 0, 2) * 100) / 100;
}

export function volumeToY(volume: number, height: number) {
  return (1 - clamp(volume, 0, 2) / 2) * height;
}
