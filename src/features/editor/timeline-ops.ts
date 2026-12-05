import { MIN_CLIP_LENGTH } from './model/edit-ops';
import { splitKeyframes } from './model/keyframes';
import { splitEffects } from './model/effects';
import { clipDuration, clipEnd, clipSpeed, sortClips } from './timeline-utils';
import type { EditorClip } from './types';

/** Shortest piece a split may leave (seconds). */
export const MIN_CLIP_DURATION = MIN_CLIP_LENGTH;

/** Inserts a clip at its start time, pushing overlapping clips on the same track to the right. */
export function insertClipWithRipple(source: EditorClip[], insertedClip: EditorClip) {
  const insertionStart = Math.max(0, insertedClip.startTime);
  let cursorEnd = insertionStart + clipDuration(insertedClip);

  const shiftedClips = [...source].sort(sortClips).map((clip) => {
    if (clip.trackId !== insertedClip.trackId) {
      return clip;
    }

    if (clip.startTime < cursorEnd && clipEnd(clip) > insertionStart) {
      const shifted = { ...clip, startTime: cursorEnd };
      cursorEnd = clipEnd(shifted);
      return shifted;
    }

    cursorEnd = Math.max(cursorEnd, clipEnd(clip));
    return clip;
  });

  return [...shiftedClips, { ...insertedClip, startTime: insertionStart }];
}

/** Inserts several clips in order without leaving overlaps; result is sorted. */
export function insertClipsWithoutOverlap(source: EditorClip[], insertedClips: EditorClip[]) {
  return insertedClips.reduce((next, clip) => insertClipWithRipple(next, clip), source).sort(sortClips);
}

/**
 * Splits a clip at timeline time `time`. Returns null when the cut would leave a piece
 * shorter than MIN_CLIP_DURATION. Reversed clips keep playing the right media ranges.
 */
export function splitClipAt(source: EditorClip, time: number, rightId: string): [EditorClip, EditorClip] | null {
  if (time <= source.startTime + MIN_CLIP_DURATION || time >= clipEnd(source) - MIN_CLIP_DURATION) {
    return null;
  }

  const offset = time - source.startTime;
  const mediaOffset = offset * clipSpeed(source);
  const [leftKeys, rightKeys] = splitKeyframes(source.keyframes, offset);
  const [leftEffects, rightEffects] = splitEffects(source.effects, offset);
  // Entry effects stay on the left piece, exit effects on the right one.
  const left: EditorClip = { ...source, keyframes: leftKeys, effects: leftEffects, fadeOut: 0, transitionOut: undefined };
  const right: EditorClip = { ...source, id: rightId, name: `${source.name} B`, startTime: time, keyframes: rightKeys, effects: rightEffects, fadeIn: 0, transitionIn: undefined };
  if (source.reversed) {
    const splitTrim = source.trimEnd - mediaOffset;
    return [
      { ...left, trimStart: splitTrim },
      { ...right, trimEnd: splitTrim },
    ];
  }

  const splitTrim = source.trimStart + mediaOffset;
  return [
    { ...left, trimEnd: splitTrim },
    { ...right, trimStart: splitTrim },
  ];
}
