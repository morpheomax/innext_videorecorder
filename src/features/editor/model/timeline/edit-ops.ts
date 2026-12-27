/**
 * Pure timeline edits. Every function takes the clip list and returns a new one; positions
 * land on frame boundaries of the project frame rate.
 *
 * Track rule: on one track two clips may overlap only partially, by at most half of the
 * shorter clip, and never three at once. The overlapping region is a transition between
 * them (see `findOverlapPartner` in the composition engine).
 */
import { shiftKeyframes } from '../motion/keyframes';
import { shiftEffects } from '../look/effects';
import { snapToFrame } from './time';
import { clipDuration, clipEnd, clipSpeed, isMediaClip, sortClips } from './timeline-utils';
import type { EditorClip, EditorTrackId, TransitionType } from '../../types';

/** Shortest clip after trims and splits (seconds). */
export const MIN_CLIP_LENGTH = 0.1;
const EPS = 1e-6;

export type PlaceMode = 'free' | 'ripple';

export function overlapLimit(a: EditorClip, b: EditorClip) {
  return Math.min(clipDuration(a), clipDuration(b)) / 2;
}

/** True when the clips of one track respect the overlap rule. */
export function isValidTrackLayout(trackClips: EditorClip[]) {
  const sorted = [...trackClips].sort((a, b) => a.startTime - b.startTime);
  for (let index = 0; index < sorted.length; index += 1) {
    const a = sorted[index];
    const b = sorted[index + 1];
    if (a.startTime < -EPS || clipDuration(a) < MIN_CLIP_LENGTH - EPS) {
      return false;
    }
    if (b && b.startTime < clipEnd(a) - EPS) {
      // Same start or one inside the other: not a transition.
      if (b.startTime <= a.startTime + EPS || clipEnd(b) <= clipEnd(a) + EPS) {
        return false;
      }
      if (clipEnd(a) - b.startTime > overlapLimit(a, b) + EPS) {
        return false;
      }
    }
    const c = sorted[index + 2];
    if (c && c.startTime < clipEnd(a) - EPS) {
      return false;
    }
  }
  return true;
}

function trackOf(clips: EditorClip[], trackId: EditorTrackId) {
  return clips.filter((clip) => clip.trackId === trackId);
}

function isValidOn(clips: EditorClip[], trackId: EditorTrackId) {
  return isValidTrackLayout(trackOf(clips, trackId));
}

function replaceClip(clips: EditorClip[], next: EditorClip) {
  return clips.map((clip) => (clip.id === next.id ? next : clip));
}

/** Clip on the same track that overlaps the start of `clip` (the outgoing side of a transition). */
export function overlapBefore(clips: EditorClip[], clip: EditorClip) {
  return (
    clips.find(
      (candidate) =>
        candidate.id !== clip.id && candidate.trackId === clip.trackId && candidate.startTime < clip.startTime - EPS && clipEnd(candidate) > clip.startTime + EPS,
    ) ?? null
  );
}

/** Clip on the same track whose start overlaps the end of `clip` (the incoming side). */
export function overlapAfter(clips: EditorClip[], clip: EditorClip) {
  return (
    clips.find(
      (candidate) =>
        candidate.id !== clip.id && candidate.trackId === clip.trackId && candidate.startTime > clip.startTime + EPS && candidate.startTime < clipEnd(clip) - EPS,
    ) ?? null
  );
}

export interface OverlapTransition {
  outgoing: EditorClip;
  incoming: EditorClip;
  start: number;
  end: number;
  type: TransitionType;
}

/** Every transition region (overlap between two clips of the same track). */
export function listOverlapTransitions(clips: EditorClip[]): OverlapTransition[] {
  const result: OverlapTransition[] = [];
  for (const incoming of clips) {
    const outgoing = overlapBefore(clips, incoming);
    if (outgoing) {
      result.push({ outgoing, incoming, start: incoming.startTime, end: Math.min(clipEnd(outgoing), clipEnd(incoming)), type: incoming.transitionIn?.type ?? 'dissolve' });
    }
  }
  return result;
}

// ----- Placement -----

export interface PlaceResult {
  clips: EditorClip[];
  /** Where the clip landed. */
  startTime: number;
  /** The requested position was not allowed and the nearest valid one was used. */
  adjusted: boolean;
}

/**
 * Free move: the clip lands exactly on the requested frame without moving other clips.
 * Partial overlaps become transitions; positions that break the track rule fall back
 * to the nearest valid frame.
 */
export function placeClipFree(clips: EditorClip[], clipId: string, trackId: EditorTrackId, proposedStart: number, fps: number): PlaceResult {
  const target = clips.find((clip) => clip.id === clipId);
  if (!target) {
    return { clips, startTime: proposedStart, adjusted: false };
  }

  const others = clips.filter((clip) => clip.id !== clipId);
  const duration = clipDuration(target);
  const attempt = (start: number) => [...others, { ...target, trackId, startTime: start }];
  const wanted = Math.max(0, snapToFrame(proposedStart, fps));
  if (isValidOn(attempt(wanted), trackId)) {
    return { clips: attempt(wanted).sort(sortClips), startTime: wanted, adjusted: false };
  }

  const frame = 1 / fps;
  const candidates = new Set<number>([0]);
  for (const other of trackOf(others, trackId)) {
    const limit = overlapLimit(other, target);
    for (const value of [other.startTime - duration, clipEnd(other), clipEnd(other) - limit, other.startTime - duration + limit]) {
      candidates.add(Math.floor(value * fps + EPS) / fps);
      candidates.add(Math.ceil(value * fps - EPS) / fps);
      candidates.add(Math.ceil(value * fps - EPS) / fps + frame);
      candidates.add(Math.floor(value * fps + EPS) / fps - frame);
    }
  }

  let best: number | null = null;
  for (const candidate of candidates) {
    if (candidate < 0 || !isValidOn(attempt(candidate), trackId)) {
      continue;
    }
    if (best === null || Math.abs(candidate - wanted) < Math.abs(best - wanted)) {
      best = candidate;
    }
  }

  const start = best ?? snapToFrame(Math.max(0, ...trackOf(others, trackId).map(clipEnd)), fps);
  return { clips: attempt(start).sort(sortClips), startTime: start, adjusted: true };
}

/** Inserts at `start`, pushing every clip of the track that starts at or after the insert point. */
export function insertClipPushing(clips: EditorClip[], inserted: EditorClip, fps: number) {
  const start = Math.max(0, snapToFrame(inserted.startTime, fps));
  const duration = clipDuration(inserted);
  // A clip cut by the insert point is pushed whole so nothing is split implicitly.
  const cut = clips.find((clip) => clip.trackId === inserted.trackId && clip.startTime < start - EPS && clipEnd(clip) > start + EPS);
  const pushFrom = cut ? cut.startTime : start;
  const shift = cut ? start + duration - cut.startTime : duration;
  const shifted = clips.map((clip) =>
    clip.trackId === inserted.trackId && clip.startTime >= pushFrom - EPS ? { ...clip, startTime: snapToFrame(clip.startTime + shift, fps) } : clip,
  );
  return [...shifted, { ...inserted, startTime: start }].sort(sortClips);
}

/**
 * Ripple move: the clip is lifted (the gap it leaves closes) and inserted at the target,
 * pushing later clips. `proposedStart` refers to the layout before the lift.
 */
export function placeClipRipple(clips: EditorClip[], clipId: string, trackId: EditorTrackId, proposedStart: number, fps: number): PlaceResult {
  const target = clips.find((clip) => clip.id === clipId);
  if (!target) {
    return { clips, startTime: proposedStart, adjusted: false };
  }
  const duration = clipDuration(target);
  const lifted = rippleDelete(clips, [clipId], fps);
  let start = Math.max(0, proposedStart);
  if (trackId === target.trackId && start >= clipEnd(target) - EPS) {
    start -= duration;
  } else if (trackId === target.trackId && start > target.startTime) {
    start = target.startTime;
  }
  const result = insertClipPushing(lifted, { ...target, trackId, startTime: start }, fps);
  const placed = result.find((clip) => clip.id === clipId);
  return { clips: result, startTime: placed?.startTime ?? start, adjusted: false };
}

export function placeClip(clips: EditorClip[], clipId: string, trackId: EditorTrackId, proposedStart: number, mode: PlaceMode, fps: number) {
  return mode === 'ripple' ? placeClipRipple(clips, clipId, trackId, proposedStart, fps) : placeClipFree(clips, clipId, trackId, proposedStart, fps);
}

/**
 * Moves several clips together by the same offset (free mode). `trackFor` may send each clip to
 * another track (multi-track moves keep their relative layout). Rejected moves return null.
 */
export function moveClipsBy(clips: EditorClip[], ids: Set<string>, delta: number, fps: number, trackFor?: (clip: EditorClip) => EditorTrackId | null) {
  const moving = clips.filter((clip) => ids.has(clip.id));
  if (moving.length === 0) {
    return null;
  }
  const minStart = Math.min(...moving.map((clip) => clip.startTime));
  const offset = snapToFrame(Math.max(-minStart, delta), fps);
  const tracks = new Set(moving.map((clip) => clip.trackId));
  let rejected = false;
  const next = clips.map((clip) => {
    if (!ids.has(clip.id)) {
      return clip;
    }
    const trackId = trackFor ? trackFor(clip) : clip.trackId;
    if (!trackId) {
      rejected = true;
      return clip;
    }
    tracks.add(trackId);
    return { ...clip, trackId, startTime: snapToFrame(clip.startTime + offset, fps) };
  });
  return !rejected && [...tracks].every((trackId) => isValidOn(next, trackId)) ? next.sort(sortClips) : null;
}

/** Removes clips and closes the gaps they leave on their tracks. */
export function rippleDelete(clips: EditorClip[], ids: string[] | Set<string>, fps: number) {
  const removedIds = new Set(ids);
  const removed = clips.filter((clip) => removedIds.has(clip.id));
  const kept = clips.filter((clip) => !removedIds.has(clip.id));

  return kept
    .map((clip) => {
      // Only time that no other kept clip covers is closed.
      const intervals = removed.filter((gone) => gone.trackId === clip.trackId && clipEnd(gone) <= clip.startTime + EPS);
      const shift = intervals.reduce((sum, gone) => {
        const covered = kept
          .filter((other) => other.trackId === clip.trackId && other.id !== clip.id)
          .reduce((max, other) => Math.max(max, Math.max(0, Math.min(clipEnd(other), clipEnd(gone)) - Math.max(other.startTime, gone.startTime))), 0);
        return sum + Math.max(0, clipDuration(gone) - covered);
      }, 0);
      return shift > 0 ? { ...clip, startTime: snapToFrame(Math.max(0, clip.startTime - shift), fps) } : clip;
    })
    .sort(sortClips);
}

/** Closes the empty gap on `trackId` that contains `time` by moving later clips left. */
export function closeGapAt(clips: EditorClip[], trackId: EditorTrackId, time: number, fps: number) {
  const trackClips = trackOf(clips, trackId).sort(sortClips);
  if (trackClips.some((clip) => time >= clip.startTime - EPS && time < clipEnd(clip) - EPS)) {
    return null;
  }
  const gapStart = Math.max(0, ...trackClips.filter((clip) => clipEnd(clip) <= time + EPS).map(clipEnd));
  const after = trackClips.filter((clip) => clip.startTime >= time - EPS);
  if (after.length === 0) {
    return null;
  }
  const shift = after[0].startTime - gapStart;
  if (shift <= EPS) {
    return null;
  }
  const ids = new Set(after.map((clip) => clip.id));
  return clips.map((clip) => (ids.has(clip.id) ? { ...clip, startTime: snapToFrame(clip.startTime - shift, fps) } : clip)).sort(sortClips);
}

// ----- Trims -----

/** Seconds of source media available before the first shown frame (Infinity for text/images). */
export function headroomBefore(clip: EditorClip) {
  if (!isMediaClip(clip)) {
    return Number.POSITIVE_INFINITY;
  }
  return (clip.reversed ? clip.duration - clip.trimEnd : clip.trimStart) / clipSpeed(clip);
}

/** Seconds of source media available after the last shown frame. */
export function headroomAfter(clip: EditorClip) {
  if (!isMediaClip(clip)) {
    return Number.POSITIVE_INFINITY;
  }
  return (clip.reversed ? clip.trimStart : clip.duration - clip.trimEnd) / clipSpeed(clip);
}

/** Moves the clip's left edge by `delta` timeline seconds (negative = earlier, longer clip). */
export function withStartEdge(clip: EditorClip, delta: number): EditorClip {
  const media = delta * clipSpeed(clip);
  const next: EditorClip = { ...clip, startTime: clip.startTime + delta, keyframes: shiftKeyframes(clip.keyframes, delta), effects: shiftEffects(clip.effects, delta) };
  if (!isMediaClip(clip)) {
    // Text and images have no source position: only the length changes.
    next.trimEnd = clip.trimEnd - media;
    next.duration = Math.max(clip.duration, next.trimEnd);
  } else if (clip.reversed) {
    next.trimEnd = clip.trimEnd - media;
  } else {
    next.trimStart = clip.trimStart + media;
  }
  return next;
}

/** Moves the clip's right edge by `delta` timeline seconds (positive = later, longer clip). */
export function withEndEdge(clip: EditorClip, delta: number): EditorClip {
  const media = delta * clipSpeed(clip);
  if (!isMediaClip(clip)) {
    const trimEnd = clip.trimEnd + media;
    return { ...clip, trimEnd, duration: Math.max(clip.duration, trimEnd) };
  }
  return clip.reversed ? { ...clip, trimStart: clip.trimStart - media } : { ...clip, trimEnd: clip.trimEnd + media };
}

function edgeDeltaRange(clip: EditorClip, edge: 'start' | 'end') {
  const minLength = MIN_CLIP_LENGTH;
  if (edge === 'start') {
    // Earlier: limited by media and time 0. Later: keep a minimum length.
    return { min: -Math.min(headroomBefore(clip), clip.startTime), max: clipDuration(clip) - minLength };
  }
  return { min: -(clipDuration(clip) - minLength), max: headroomAfter(clip) };
}

/**
 * Largest frame-aligned value between `from` (valid) and `to` for which `isValid` holds.
 * Used to stop a drag at the first position that would break the track rule.
 */
function clampTowards(from: number, to: number, isValid: (value: number) => boolean, fps: number) {
  if (isValid(to)) {
    return to;
  }
  let good = from;
  let bad = to;
  for (let step = 0; step < 32; step += 1) {
    const mid = (good + bad) / 2;
    if (isValid(mid)) {
      good = mid;
    } else {
      bad = mid;
    }
  }
  const direction = Math.sign(to - from);
  let value = direction > 0 ? Math.floor(good * fps + EPS) / fps : Math.ceil(good * fps - EPS) / fps;
  for (let guard = 0; guard < 4 && !isValid(value); guard += 1) {
    value -= direction / fps;
  }
  return isValid(value) ? value : from;
}

/**
 * Trims a clip edge to timeline time `proposed` (frame-aligned), respecting the media,
 * the minimum length and the track rule (it may overlap a neighbor to form a transition).
 */
export function trimClipEdge(clips: EditorClip[], clipId: string, edge: 'start' | 'end', proposed: number, fps: number) {
  const clip = clips.find((entry) => entry.id === clipId);
  if (!clip) {
    return clips;
  }
  const current = edge === 'start' ? clip.startTime : clipEnd(clip);
  const range = edgeDeltaRange(clip, edge);
  const wanted = Math.min(range.max, Math.max(range.min, snapToFrame(proposed, fps) - current));
  const apply = (delta: number) => (edge === 'start' ? withStartEdge(clip, delta) : withEndEdge(clip, delta));
  const delta = clampTowards(0, wanted, (value) => value >= range.min - EPS && value <= range.max + EPS && isValidOn(replaceClip(clips, apply(value)), clip.trackId), fps);
  return delta === 0 ? clips : replaceClip(clips, apply(delta)).sort(sortClips);
}

// ----- Two-clip edits -----

/** Moves the cut between two touching (or overlapping) clips: one gets longer, the other shorter. */
export function rollEdit(clips: EditorClip[], leftId: string, rightId: string, delta: number, fps: number) {
  const left = clips.find((clip) => clip.id === leftId);
  const right = clips.find((clip) => clip.id === rightId);
  if (!left || !right || left.trackId !== right.trackId) {
    return clips;
  }
  const leftRange = edgeDeltaRange(left, 'end');
  const rightRange = edgeDeltaRange(right, 'start');
  const min = Math.max(leftRange.min, rightRange.min);
  const max = Math.min(leftRange.max, rightRange.max);
  const value = snapToFrame(Math.min(max, Math.max(min, delta)), fps);
  if (Math.abs(value) < EPS) {
    return clips;
  }
  const next = replaceClip(replaceClip(clips, withEndEdge(left, value)), withStartEdge(right, value));
  return isValidOn(next, left.trackId) ? next.sort(sortClips) : clips;
}

/** Shifts the media inside a clip without moving or resizing it. `delta` is in timeline seconds. */
export function slipEdit(clips: EditorClip[], clipId: string, delta: number, fps: number) {
  const clip = clips.find((entry) => entry.id === clipId);
  if (!clip || !isMediaClip(clip)) {
    return clips;
  }
  const speed = clipSpeed(clip);
  const sign = clip.reversed ? -1 : 1;
  const media = snapToFrame(delta, fps) * speed * sign;
  const limited = Math.min(clip.duration - clip.trimEnd, Math.max(-clip.trimStart, media));
  if (Math.abs(limited) < EPS) {
    return clips;
  }
  return replaceClip(clips, { ...clip, trimStart: clip.trimStart + limited, trimEnd: clip.trimEnd + limited });
}

/** Moves a clip between its neighbors: the previous one grows/shrinks, the next one adapts. */
export function slideEdit(clips: EditorClip[], clipId: string, delta: number, fps: number) {
  const clip = clips.find((entry) => entry.id === clipId);
  if (!clip) {
    return clips;
  }
  const trackClips = trackOf(clips, clip.trackId).sort(sortClips);
  const index = trackClips.findIndex((entry) => entry.id === clipId);
  const previous = trackClips[index - 1];
  const next = trackClips[index + 1];
  let min = -clip.startTime;
  let max = Number.POSITIVE_INFINITY;
  if (previous) {
    const range = edgeDeltaRange(previous, 'end');
    min = Math.max(min, range.min);
    max = Math.min(max, range.max);
  }
  if (next) {
    const range = edgeDeltaRange(next, 'start');
    min = Math.max(min, range.min);
    max = Math.min(max, range.max);
  }
  const value = snapToFrame(Math.min(max, Math.max(min, delta)), fps);
  if (Math.abs(value) < EPS) {
    return clips;
  }
  let result = replaceClip(clips, { ...clip, startTime: clip.startTime + value });
  if (previous) {
    result = replaceClip(result, withEndEdge(previous, value));
  }
  if (next) {
    result = replaceClip(result, withStartEdge(next, value));
  }
  return isValidOn(result, clip.trackId) ? result.sort(sortClips) : clips;
}

// ----- Transitions -----

/**
 * Turns the cut between two clips of a track into a transition of `duration` seconds.
 * Uses spare media on both sides first; if there is not enough, the incoming clip and the
 * rest of the track move earlier to create the overlap.
 */
export function createTransitionAtCut(clips: EditorClip[], leftId: string, rightId: string, duration: number, type: TransitionType, fps: number) {
  const left = clips.find((clip) => clip.id === leftId);
  const right = clips.find((clip) => clip.id === rightId);
  if (!left || !right || left.trackId !== right.trackId) {
    return null;
  }
  const existing = Math.max(0, clipEnd(left) - right.startTime);
  const target = snapToFrame(Math.min(duration, overlapLimit(left, right)), fps);
  if (target <= existing + EPS) {
    // Already overlapping enough: only the type changes.
    return replaceClip(clips, { ...right, transitionIn: { type, duration: existing } });
  }
  const gap = right.startTime - clipEnd(left);
  if (gap > 0.05) {
    return null;
  }

  let missing = target - existing;
  const half = snapToFrame(missing / 2, fps);
  const fromLeft = Math.min(headroomAfter(left), Math.max(half, missing - headroomBefore(right)));
  const leftExtend = snapToFrame(Math.max(0, fromLeft), fps);
  missing -= leftExtend;
  const rightExtend = snapToFrame(Math.max(0, Math.min(headroomBefore(right), missing)), fps);
  missing = Math.max(0, snapToFrame(missing - rightExtend, fps));

  let next = replaceClip(clips, withEndEdge(left, leftExtend));
  next = replaceClip(next, { ...withStartEdge(right, -rightExtend), transitionIn: { type, duration: target } });
  if (missing > EPS) {
    // Not enough spare media: slide the incoming clip and everything after it earlier.
    const pivot = right.startTime;
    next = next.map((clip) => (clip.trackId === right.trackId && clip.id !== left.id && clip.startTime >= pivot - rightExtend - EPS ? { ...clip, startTime: snapToFrame(clip.startTime - missing, fps) } : clip));
  }
  return isValidOn(next, left.trackId) ? next.sort(sortClips) : null;
}

/** Removes a transition: both clips meet at the middle of the overlap. */
export function removeTransition(clips: EditorClip[], incomingId: string, fps: number) {
  const incoming = clips.find((clip) => clip.id === incomingId);
  const outgoing = incoming ? overlapBefore(clips, incoming) : null;
  if (!incoming || !outgoing) {
    return incoming ? replaceClip(clips, { ...incoming, transitionIn: undefined }) : clips;
  }
  const middle = snapToFrame((incoming.startTime + clipEnd(outgoing)) / 2, fps);
  let next = replaceClip(clips, withEndEdge(outgoing, middle - clipEnd(outgoing)));
  next = replaceClip(next, { ...withStartEdge(incoming, middle - incoming.startTime), transitionIn: undefined });
  return next.sort(sortClips);
}

/** Pairs of clips that touch on a track (cut points). */
export function listCuts(clips: EditorClip[], trackId?: EditorTrackId) {
  const cuts: Array<{ left: EditorClip; right: EditorClip; time: number }> = [];
  const byTrack = new Map<string, EditorClip[]>();
  clips.forEach((clip) => {
    if (!trackId || clip.trackId === trackId) {
      byTrack.set(clip.trackId, [...(byTrack.get(clip.trackId) ?? []), clip]);
    }
  });
  byTrack.forEach((list) => {
    const sorted = list.sort(sortClips);
    for (let index = 1; index < sorted.length; index += 1) {
      const left = sorted[index - 1];
      const right = sorted[index];
      if (Math.abs(clipEnd(left) - right.startTime) <= 0.05) {
        cuts.push({ left, right, time: right.startTime });
      }
    }
  });
  return cuts;
}
