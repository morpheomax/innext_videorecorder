/** Magnetic snapping against edges on every track, the playhead, markers and in/out points. */
import { keyframeTimes } from '../motion/keyframes';
import { clipEnd } from './timeline-utils';
import type { EditorClip } from '../../types';

export interface SnapTargetsOptions {
  /** Clips being moved: their own edges are not targets. */
  excludeIds?: Set<string>;
  playhead?: number;
  markers?: number[];
  extra?: number[];
}

export function collectSnapTargets(clips: EditorClip[], { excludeIds, playhead, markers = [], extra = [] }: SnapTargetsOptions) {
  const targets = new Set<number>([0, ...markers, ...extra]);
  if (playhead !== undefined) {
    targets.add(playhead);
  }
  for (const clip of clips) {
    if (excludeIds?.has(clip.id)) {
      // Keyframes of the moving clip are not useful targets for itself.
      continue;
    }
    targets.add(clip.startTime);
    targets.add(clipEnd(clip));
  }
  return [...targets];
}

/** Keyframe positions of a clip on the timeline (snap targets for the playhead). */
export function clipKeyframeTargets(clip: EditorClip) {
  return keyframeTimes(clip).map((time) => clip.startTime + time);
}

export interface SnapResult {
  /** Adjusted value (the start of the moved range). */
  value: number;
  /** Time where the guide line is drawn, or null when nothing snapped. */
  guide: number | null;
}

/**
 * Snaps a range [start, start + length] to the closest target within `threshold` seconds.
 * Both edges are tested; the closest wins. Pass length 0 to snap a single point.
 */
export function snapRange(start: number, length: number, targets: number[], threshold: number): SnapResult {
  let best: SnapResult = { value: start, guide: null };
  let bestDistance = threshold;
  for (const target of targets) {
    const startDistance = Math.abs(start - target);
    if (startDistance <= bestDistance) {
      best = { value: target, guide: target };
      bestDistance = startDistance;
    }
    if (length > 0) {
      const endDistance = Math.abs(start + length - target);
      if (endDistance < bestDistance) {
        best = { value: target - length, guide: target };
        bestDistance = endDistance;
      }
    }
  }
  return best;
}
