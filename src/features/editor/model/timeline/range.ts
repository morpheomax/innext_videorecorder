/** In/out range operations: export a range, lift (leave a gap) and extract (close the gap). */
import { isValidTrackLayout, MIN_CLIP_LENGTH, withEndEdge, withStartEdge } from './edit-ops';
import { snapToFrame } from './time';
import { clipEnd, sortClips } from './timeline-utils';
import type { EditorClip, EditorTrackId } from '../../types';

const EPS = 1e-6;

export interface TimeRange {
  start: number;
  end: number;
}

/** Range from the in/out points; a missing point means the timeline start or end. */
export function resolveRange(inPoint: number | null, outPoint: number | null, total: number, fps: number): TimeRange | null {
  const start = Math.max(0, inPoint ?? 0);
  const end = Math.min(total, outPoint ?? total);
  return end - start >= 1 / fps - EPS ? { start, end } : null;
}

/**
 * Cuts a clip at timeline time `time` with no minimum length. Returns the parts before and
 * after (null when there is none). The right part gets `rightId`.
 */
export function cutClip(clip: EditorClip, time: number, rightId: string): [EditorClip | null, EditorClip | null] {
  if (time <= clip.startTime + EPS) {
    return [null, clip];
  }
  if (time >= clipEnd(clip) - EPS) {
    return [clip, null];
  }
  const left: EditorClip = { ...withEndEdge(clip, time - clipEnd(clip)), fadeOut: 0, transitionOut: undefined };
  const right: EditorClip = { ...withStartEdge(clip, time - clip.startTime), id: rightId, fadeIn: 0, transitionIn: undefined };
  return [left, right];
}

function overlaps(clip: EditorClip, range: TimeRange) {
  return clipEnd(clip) > range.start + EPS && clip.startTime < range.end - EPS;
}

/** The parts of the timeline inside `range`, moved so the range starts at 0 (for exporting a range). */
export function clipsInRange(clips: EditorClip[], range: TimeRange, makeId: () => string) {
  return clips
    .filter((clip) => overlaps(clip, range))
    .flatMap((clip) => {
      const [, fromStart] = cutClip(clip, range.start, makeId());
      const [inside] = fromStart ? cutClip(fromStart, range.end, makeId()) : [null];
      return inside ? [{ ...inside, startTime: Math.max(0, inside.startTime - range.start) }] : [];
    })
    .sort(sortClips);
}

/**
 * Removes everything inside `range` on `trackIds`, leaving a gap. Clips crossing the range are
 * cut. Returns null when the result would break the track rule (e.g. a transition cut in half).
 */
export function liftRange(clips: EditorClip[], range: TimeRange, trackIds: Set<EditorTrackId>, makeId: () => string) {
  const next = clips.flatMap((clip) => {
    if (!trackIds.has(clip.trackId) || !overlaps(clip, range)) {
      return [clip];
    }
    // Slivers shorter than a clip can be (a frame of a caption next to a cut) are dropped.
    const keep = (part: EditorClip | null) => (part && clipEnd(part) - part.startTime >= MIN_CLIP_LENGTH - EPS ? part : null);
    const before = keep(cutClip(clip, range.start, makeId())[0]);
    const after = keep(cutClip(clip, range.end, makeId())[1]);
    // The piece before keeps the clip id; the piece after only gets a new one when both remain.
    return [before, after && !before ? { ...after, id: clip.id } : after].filter((part): part is EditorClip => part !== null);
  });
  return [...trackIds].every((trackId) => isValidTrackLayout(next.filter((clip) => clip.trackId === trackId))) ? next.sort(sortClips) : null;
}

/** Like liftRange, then closes the gap on those tracks (ripple). */
export function extractRange(clips: EditorClip[], range: TimeRange, trackIds: Set<EditorTrackId>, makeId: () => string, fps: number) {
  const lifted = liftRange(clips, range, trackIds, makeId);
  if (!lifted) {
    return null;
  }
  const length = range.end - range.start;
  const next = lifted.map((clip) =>
    trackIds.has(clip.trackId) && clip.startTime >= range.end - EPS ? { ...clip, startTime: snapToFrame(Math.max(0, clip.startTime - length), fps) } : clip,
  );
  return [...trackIds].every((trackId) => isValidTrackLayout(next.filter((clip) => clip.trackId === trackId))) ? next.sort(sortClips) : null;
}

/**
 * Removes several ranges, last to first so earlier times stay valid, closing the gaps (ripple)
 * or leaving them. Overlapping ranges are merged. Null if any cut would split a transition.
 */
export function removeRanges(clips: EditorClip[], ranges: TimeRange[], trackIds: Set<EditorTrackId>, makeId: () => string, fps: number, ripple = true) {
  const merged: TimeRange[] = [];
  for (const range of [...ranges].filter((entry) => entry.end - entry.start > EPS).sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end + EPS) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  let next: EditorClip[] | null = clips;
  for (const raw of [...merged].reverse()) {
    const range = { start: snapToFrame(raw.start, fps), end: snapToFrame(raw.end, fps) };
    if (range.end - range.start < 1 / fps - EPS) {
      continue;
    }
    next = ripple ? extractRange(next, range, trackIds, makeId, fps) : liftRange(next, range, trackIds, makeId);
    if (!next) {
      return null;
    }
  }
  return { clips: next, removed: merged.reduce((total, range) => total + (range.end - range.start), 0), count: merged.length };
}
