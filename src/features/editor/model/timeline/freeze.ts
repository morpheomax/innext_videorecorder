/** Freeze frame: holds one frame of a video clip for a while and pushes what follows. */
import { isValidTrackLayout, MIN_CLIP_LENGTH } from './edit-ops';
import { cutClip } from './range';
import { snapToFrame } from './time';
import { clipEnd, sortClips } from './timeline-utils';
import type { EditorClip, EditorTrackId } from '../../types';

const EPS = 1e-6;

export const FREEZE_DEFAULT_SECONDS = 2;

/** The still image for the frame (from the source media at that instant). */
export interface FreezeStill {
  blob: Blob;
  url?: string;
  assetId?: string;
}

/** Video clip under `time` on a track where a freeze can go: not inside a transition. */
export function freezeTarget(clips: EditorClip[], clipId: string, time: number) {
  const clip = clips.find((entry) => entry.id === clipId);
  if (!clip || clip.kind !== 'video' || time < clip.startTime - EPS || time > clipEnd(clip) - MIN_CLIP_LENGTH) {
    return null;
  }
  const sameTrack = clips.filter((entry) => entry.trackId === clip.trackId && entry.id !== clip.id);
  const insideTransition = sameTrack.some((entry) => entry.startTime < time - EPS && clipEnd(entry) > time + EPS);
  return insideTransition ? null : clip;
}

/**
 * Splits the clip at `time`, puts the still there for `length` seconds (keeping the clip's look:
 * position, color, crop, effects) and moves everything that starts at or after `time` later by
 * `length` on every track not in `locked`, so captions and music cues stay in sync. Returns null
 * when it cannot be done (no video clip there, inside a transition, or a locked track would collide).
 */
export function insertFreezeFrame(
  clips: EditorClip[],
  clipId: string,
  time: number,
  length: number,
  still: FreezeStill,
  makeId: () => string,
  fps: number,
  locked: ReadonlySet<EditorTrackId> = new Set(),
) {
  const at = snapToFrame(time, fps);
  const hold = Math.max(MIN_CLIP_LENGTH, snapToFrame(length, fps));
  const source = freezeTarget(clips, clipId, at);
  if (!source || locked.has(source.trackId)) {
    return null;
  }
  const [left, right] = cutClip(source, at, makeId());
  const frame: EditorClip = {
    ...source,
    id: makeId(),
    name: `Congelado: ${source.name}`.slice(0, 40),
    kind: 'image',
    startTime: at,
    trimStart: 0,
    trimEnd: hold,
    duration: hold,
    blob: still.blob,
    url: still.url,
    assetId: still.assetId,
    muted: true,
    speed: undefined,
    reversed: undefined,
    keyframes: undefined,
    transitionIn: undefined,
    transitionOut: undefined,
    fadeIn: 0,
    fadeOut: 0,
    transcript: undefined,
    audio: undefined,
  };
  const shifted = clips.flatMap((clip) => {
    if (clip.id === source.id) {
      return [left, right ? { ...right, startTime: right.startTime + hold } : null].filter((entry): entry is EditorClip => entry !== null);
    }
    if (clip.startTime >= at - EPS && !locked.has(clip.trackId)) {
      return [{ ...clip, startTime: clip.startTime + hold }];
    }
    return [clip];
  });
  const next = [...shifted, frame].sort(sortClips);
  const trackIds = new Set(next.map((clip) => clip.trackId));
  for (const trackId of trackIds) {
    if (!isValidTrackLayout(next.filter((clip) => clip.trackId === trackId))) {
      return null;
    }
  }
  return { clips: next, frameId: frame.id, length: hold };
}
