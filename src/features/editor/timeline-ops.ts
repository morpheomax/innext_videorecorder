import { splitKeyframes } from './model/keyframes';
import { clipDuration, clipEnd, clipSpeed, sortClips } from './timeline-utils';
import type { EditorClip, EditorTrackId } from './types';

/** Shortest clip the editor allows after trims and splits (seconds). */
export const MIN_CLIP_DURATION = 0.25;

/** Other clips on `trackId`, ordered by start time. */
export function getNeighborClips(source: EditorClip[], clipId: string, trackId: EditorTrackId) {
  return source.filter((clip) => clip.trackId === trackId && clip.id !== clipId).sort((a, b) => a.startTime - b.startTime);
}

export interface SnapOptions {
  clipId: string;
  trackId: EditorTrackId;
  proposedStart: number;
  duration: number;
  /** Max distance in seconds to snap. */
  threshold: number;
  /** Extra snap targets, e.g. 0 and the playhead. */
  extraTargets?: number[];
}

/** Snaps a clip's start or end to the edges of its track neighbors (or extra targets). */
export function snapClipStart(source: EditorClip[], { clipId, trackId, proposedStart, duration, threshold, extraTargets = [] }: SnapOptions) {
  const candidates = new Set<number>(extraTargets);
  getNeighborClips(source, clipId, trackId).forEach((clip) => {
    candidates.add(clip.startTime);
    candidates.add(clipEnd(clip));
  });

  let snappedStart = proposedStart;
  let closestDistance = threshold + 1;
  let guideTime: number | null = null;

  candidates.forEach((candidate) => {
    const startDistance = Math.abs(proposedStart - candidate);
    if (startDistance <= threshold && startDistance < closestDistance) {
      snappedStart = candidate;
      closestDistance = startDistance;
      guideTime = candidate;
    }

    const endDistance = Math.abs(proposedStart + duration - candidate);
    if (endDistance <= threshold && endDistance < closestDistance) {
      snappedStart = candidate - duration;
      closestDistance = endDistance;
      guideTime = candidate;
    }
  });

  return { startTime: Math.max(0, snappedStart), guideTime };
}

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
 * Moves a clip: closes its gap on the source track, then ripple-inserts it on the target track.
 * `snap` may adjust the start time against the remaining clips.
 */
export function moveClipWithRipple(
  source: EditorClip[],
  clipId: string,
  trackId: EditorTrackId,
  proposedStart: number,
  snap: (remaining: EditorClip[], start: number, duration: number) => number = (_remaining, start) => start,
) {
  const target = source.find((clip) => clip.id === clipId);
  if (!target) {
    return source;
  }

  const duration = clipDuration(target);
  const sourceStart = target.startTime;
  const sourceEnd = clipEnd(target);
  const sameTrack = target.trackId === trackId;
  let remaining = source.filter((clip) => clip.id !== clipId).map((clip) => ({ ...clip }));

  if (sameTrack) {
    remaining = remaining.map((clip) =>
      clip.trackId === target.trackId && clip.startTime >= sourceEnd ? { ...clip, startTime: Math.max(sourceStart, clip.startTime - duration) } : clip,
    );
  }

  const adjustedStart = sameTrack && proposedStart > sourceStart ? Math.max(0, proposedStart - duration) : Math.max(0, proposedStart);
  const movedClip: EditorClip = { ...target, trackId, startTime: Math.max(0, snap(remaining, adjustedStart, duration)) };
  return insertClipWithRipple(remaining, movedClip);
}

/** First start time at or after `proposedStart` where the clip fits without overlapping neighbors. */
export function constrainMoveWithinTrack(source: EditorClip[], clipId: string, trackId: EditorTrackId, proposedStart: number, duration: number) {
  let nextStart = Math.max(0, proposedStart);

  for (const neighbor of getNeighborClips(source, clipId, trackId)) {
    if (nextStart + duration <= neighbor.startTime) {
      break;
    }
    if (nextStart >= clipEnd(neighbor)) {
      continue;
    }
    nextStart = clipEnd(neighbor);
  }

  return nextStart;
}

/** Left trim: the clip may not extend over the previous clip on its track. */
export function constrainTrimStartWithinTrack(source: EditorClip[], clip: EditorClip, proposedStartTime: number, nextTrimStart: number) {
  const previous = getNeighborClips(source, clip.id, clip.trackId).filter((candidate) => clipEnd(candidate) <= clip.startTime).at(-1) ?? null;
  const safeStartTime = Math.max(previous ? clipEnd(previous) : 0, proposedStartTime);
  return {
    startTime: safeStartTime,
    trimStart: nextTrimStart + (safeStartTime - clip.startTime) * clipSpeed(clip),
  };
}

/** Right trim: the clip may not extend over the next clip on its track. */
export function constrainTrimEndWithinTrack(source: EditorClip[], clip: EditorClip, proposedTrimEnd: number) {
  const next = getNeighborClips(source, clip.id, clip.trackId).find((candidate) => candidate.startTime >= clip.startTime) ?? null;
  if (!next) {
    return proposedTrimEnd;
  }

  const speed = clipSpeed(clip);
  const maxTrimEnd = clip.trimStart + Math.max(MIN_CLIP_DURATION, next.startTime - clip.startTime) * speed;
  return Math.max(clip.trimStart + MIN_CLIP_DURATION * speed, Math.min(proposedTrimEnd, maxTrimEnd));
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
  // Entry effects stay on the left piece, exit effects on the right one.
  const left: EditorClip = { ...source, keyframes: leftKeys, fadeOut: 0, transitionOut: undefined };
  const right: EditorClip = { ...source, id: rightId, name: `${source.name} B`, startTime: time, keyframes: rightKeys, fadeIn: 0, transitionIn: undefined };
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
