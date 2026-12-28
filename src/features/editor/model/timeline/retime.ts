/**
 * Stretches or shrinks one span of the timeline (a reel beat) to a new length, moving everything
 * after it: used when the user records their own voice over a beat made with a guide voice.
 * Time maps like this: before the span nothing moves, inside it times scale, after it they shift.
 * Footage keeps its speed while the source has enough left (else it slows, never below half
 * speed); graphics, texts and stills simply get the new length; music and other audio keep their
 * speed and stop where their file ends.
 */
import type { EditorClip } from '../../types';
import { clipEnd, clipSpeed } from './timeline-utils';

const EPS = 1e-6;

export function retimeSpan(clips: EditorClip[], span: { start: number; end: number }, newLength: number): EditorClip[] {
  const oldLength = span.end - span.start;
  if (oldLength <= EPS || newLength <= EPS) {
    return clips;
  }
  const ratio = newLength / oldLength;
  const delta = newLength - oldLength;
  const map = (time: number) => (time <= span.start + EPS ? time : time < span.end - EPS ? span.start + (time - span.start) * ratio : time + delta);
  return clips.map((clip) => {
    const start = clip.startTime;
    const end = clipEnd(clip);
    const nextStart = map(start);
    const nextLength = Math.max(0.04, map(end) - nextStart);
    if (Math.abs(nextStart - start) < EPS && Math.abs(nextLength - (end - start)) < EPS) {
      return clip;
    }
    const speed = clipSpeed(clip);
    const next: EditorClip = { ...clip, startTime: nextStart };
    if (clip.kind === 'video' || clip.kind === 'audio') {
      const available = Math.max(0, (clip.duration || clip.trimEnd) - clip.trimStart);
      if (nextLength * speed <= available + EPS) {
        next.trimEnd = clip.trimStart + nextLength * speed;
      } else if (clip.kind === 'video' && available / nextLength >= 0.5) {
        // Footage too short for the longer beat: it plays a little slower to cover it.
        next.speed = available / nextLength;
        next.trimEnd = clip.trimStart + available;
      } else {
        next.trimEnd = clip.trimStart + available;
        if (clip.kind === 'video') {
          next.speed = Math.max(0.5, available / nextLength);
        }
      }
      if (next.speed !== undefined && Math.abs(next.speed - 1) < 1e-3) {
        delete next.speed;
      }
    } else {
      next.trimEnd = clip.trimStart + nextLength * speed;
      next.duration = Math.max(clip.duration, next.trimEnd);
    }
    return next;
  });
}
