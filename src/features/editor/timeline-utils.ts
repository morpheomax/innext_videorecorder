import type { EditorClip } from './types';

export function clipDuration(clip: EditorClip) {
  return Math.max(0, clip.trimEnd - clip.trimStart);
}

export function clipEnd(clip: EditorClip) {
  return clip.startTime + clipDuration(clip);
}

export function sortClips(a: EditorClip, b: EditorClip) {
  return a.startTime - b.startTime || a.name.localeCompare(b.name);
}

export function isVisualClip(clip: EditorClip) {
  return clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'text';
}

export function isMediaClip(clip: EditorClip) {
  return clip.kind === 'video' || clip.kind === 'audio';
}

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
