import type { EditorClip } from '../../types';

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;

export function clipSpeed(clip: Pick<EditorClip, 'speed'>) {
  const speed = clip.speed ?? 1;
  return Number.isFinite(speed) && speed > 0 ? clamp(speed, MIN_SPEED, MAX_SPEED) : 1;
}

/** Length on the timeline, in seconds (media range divided by speed). */
export function clipDuration(clip: EditorClip) {
  return Math.max(0, clip.trimEnd - clip.trimStart) / clipSpeed(clip);
}

export function clipEnd(clip: EditorClip) {
  return clip.startTime + clipDuration(clip);
}

export function sortClips(a: EditorClip, b: EditorClip) {
  return a.startTime - b.startTime || a.name.localeCompare(b.name);
}

export function isVisualClip(clip: EditorClip) {
  return clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'text' || clip.kind === 'adjustment' || clip.kind === 'motion';
}

/** Clips that live on overlay tracks (titles, motion graphics and adjustment layers). */
export function isOverlayClip(clip: Pick<EditorClip, 'kind'>) {
  return clip.kind === 'text' || clip.kind === 'adjustment' || clip.kind === 'motion';
}

/** Clips drawn by the editor itself, with no media file behind them. */
export function isGeneratedClip(clip: Pick<EditorClip, 'kind'>) {
  return isOverlayClip(clip);
}

export function isMediaClip(clip: EditorClip) {
  return clip.kind === 'video' || clip.kind === 'audio';
}

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
