import { describe, expect, it } from 'vitest';
import {
  closeGapAt,
  createTransitionAtCut,
  isValidTrackLayout,
  listOverlapTransitions,
  moveClipsBy,
  placeClipFree,
  placeClipRipple,
  removeTransition,
  rippleDelete,
  rollEdit,
  slideEdit,
  slipEdit,
  trimClipEdge,
} from './edit-ops';
import { snapRange } from './snap';
import { formatTimecode, parseTimecode, snapToFrame } from './time';
import { clipDuration, clipEnd } from './timeline-utils';
import type { EditorClip } from '../../types';

const FPS = 30;

function clip(id: string, startTime: number, length: number, extra: Partial<EditorClip> = {}): EditorClip {
  return { id, name: id, kind: 'video', trackId: 'v1', startTime, trimStart: 0, trimEnd: length, duration: length, volume: 1, muted: false, ...extra };
}

const byId = (clips: EditorClip[], id: string) => clips.find((entry) => entry.id === id)!;
const starts = (clips: EditorClip[]) => Object.fromEntries(clips.map((entry) => [entry.id, +entry.startTime.toFixed(4)]));

describe('time', () => {
  it('formats and parses timecode', () => {
    expect(formatTimecode(65.5, 30)).toBe('00:01:05:15');
    expect(parseTimecode('00:01:05:15', 30)).toBeCloseTo(65.5);
    expect(parseTimecode('45f', 30)).toBeCloseTo(1.5);
    expect(parseTimecode('1:02.5', 30)).toBeCloseTo(62.5);
    expect(parseTimecode('3,25', 30)).toBeCloseTo(snapToFrame(3.25, 30));
    expect(parseTimecode('00:00:01:30', 30)).toBeNull();
    expect(parseTimecode('abc', 30)).toBeNull();
  });
});

describe('track rule', () => {
  it('accepts partial overlaps up to half of the shorter clip', () => {
    expect(isValidTrackLayout([clip('a', 0, 4), clip('b', 3, 4)])).toBe(true);
    expect(isValidTrackLayout([clip('a', 0, 4), clip('b', 1, 4)])).toBe(false);
  });

  it('rejects contained clips and triple overlaps', () => {
    expect(isValidTrackLayout([clip('a', 0, 10), clip('b', 2, 2)])).toBe(false);
    expect(isValidTrackLayout([clip('a', 0, 4), clip('b', 3, 2), clip('c', 3.5, 4)])).toBe(false);
  });
});

describe('placeClipFree', () => {
  it('drops the clip on the exact frame without moving others', () => {
    const result = placeClipFree([clip('a', 0, 4), clip('b', 10, 2)], 'b', 'v1', 6.01, FPS);
    expect(starts(result.clips)).toEqual({ a: 0, b: 6 });
    expect(result.adjusted).toBe(false);
  });

  it('creates a transition when overlapping a neighbor', () => {
    const result = placeClipFree([clip('a', 0, 4), clip('b', 10, 4)], 'b', 'v1', 3, FPS);
    expect(byId(result.clips, 'b').startTime).toBe(3);
    const [transition] = listOverlapTransitions(result.clips);
    expect(transition.outgoing.id).toBe('a');
    expect(transition.end - transition.start).toBeCloseTo(1);
  });

  it('falls back to the nearest valid frame when overlapping too much', () => {
    const result = placeClipFree([clip('a', 0, 4), clip('b', 10, 4)], 'b', 'v1', 1, FPS);
    expect(result.adjusted).toBe(true);
    expect(isValidTrackLayout(result.clips)).toBe(true);
  });

  it('moves to another track', () => {
    const result = placeClipFree([clip('a', 0, 4), clip('b', 4, 2)], 'b', 'v2', 1, FPS);
    expect(byId(result.clips, 'b')).toMatchObject({ trackId: 'v2', startTime: 1 });
  });
});

describe('placeClipRipple', () => {
  it('lifts the clip and pushes the target track', () => {
    const result = placeClipRipple([clip('a', 0, 2), clip('b', 2, 2), clip('c', 4, 2)], 'a', 'v1', 4, FPS);
    expect(starts(result.clips)).toEqual({ b: 0, a: 2, c: 4 });
  });
});

describe('ripple delete and gaps', () => {
  it('closes the gap of deleted clips', () => {
    const result = rippleDelete([clip('a', 0, 2), clip('b', 2, 3), clip('c', 5, 2), clip('d', 0, 9, { trackId: 'v2' })], ['b'], FPS);
    expect(starts(result)).toEqual({ a: 0, c: 2, d: 0 });
  });

  it('closes an empty gap', () => {
    const result = closeGapAt([clip('a', 0, 2), clip('b', 5, 2)], 'v1', 3, FPS);
    expect(starts(result!)).toEqual({ a: 0, b: 2 });
    expect(closeGapAt([clip('a', 0, 2)], 'v1', 1, FPS)).toBeNull();
  });

  it('moves several clips by the same offset', () => {
    const result = moveClipsBy([clip('a', 1, 2), clip('b', 4, 2), clip('c', 10, 2)], new Set(['a', 'b']), 1 / 30, FPS);
    expect(starts(result!)).toEqual({ a: 1.0333, b: 4.0333, c: 10 });
  });
});

describe('trimClipEdge', () => {
  it('never trims before the media start', () => {
    const result = trimClipEdge([clip('a', 5, 4, { trimStart: 1, trimEnd: 5, duration: 10 })], 'a', 'start', 0, FPS);
    expect(byId(result, 'a')).toMatchObject({ startTime: 4, trimStart: 0 });
  });

  it('never trims past the media end', () => {
    const result = trimClipEdge([clip('a', 0, 4, { duration: 5 })], 'a', 'end', 9, FPS);
    expect(byId(result, 'a').trimEnd).toBe(5);
  });

  it('may extend into a neighbor up to the transition limit', () => {
    const result = trimClipEdge([clip('a', 0, 4, { duration: 10 }), clip('b', 4, 4)], 'a', 'end', 7, FPS);
    expect(clipEnd(byId(result, 'a'))).toBeCloseTo(6);
    expect(isValidTrackLayout(result)).toBe(true);
  });

  it('trims reversed clips from the other side of the media', () => {
    const result = trimClipEdge([clip('a', 0, 4, { trimStart: 2, trimEnd: 6, duration: 10, reversed: true })], 'a', 'start', 1, FPS);
    expect(byId(result, 'a')).toMatchObject({ startTime: 1, trimStart: 2, trimEnd: 5 });
  });

  it('respects speed', () => {
    const result = trimClipEdge([clip('a', 0, 2, { trimEnd: 4, duration: 8, speed: 2 })], 'a', 'end', 3, FPS);
    expect(byId(result, 'a').trimEnd).toBe(6);
  });

  it('extends text without media limits', () => {
    const result = trimClipEdge([clip('t', 2, 3, { kind: 'text' })], 't', 'start', 0, FPS);
    expect(byId(result, 't').startTime).toBe(0);
    expect(clipDuration(byId(result, 't'))).toBe(5);
  });
});

describe('two-clip edits', () => {
  it('rolls a cut', () => {
    const clips = [clip('a', 0, 4, { duration: 10 }), clip('b', 4, 4, { trimStart: 2, trimEnd: 6, duration: 10 })];
    const result = rollEdit(clips, 'a', 'b', 1, FPS);
    expect(clipEnd(byId(result, 'a'))).toBe(5);
    expect(byId(result, 'b')).toMatchObject({ startTime: 5, trimStart: 3 });
  });

  it('slips media inside a clip', () => {
    const result = slipEdit([clip('a', 0, 4, { trimStart: 1, trimEnd: 5, duration: 10 })], 'a', 2, FPS);
    expect(byId(result, 'a')).toMatchObject({ startTime: 0, trimStart: 3, trimEnd: 7 });
  });

  it('slides a clip between its neighbors', () => {
    const clips = [clip('a', 0, 4, { duration: 10 }), clip('b', 4, 2), clip('c', 6, 4, { trimStart: 2, trimEnd: 6, duration: 10 })];
    const result = slideEdit(clips, 'b', 1, FPS);
    expect(starts(result)).toEqual({ a: 0, b: 5, c: 7 });
    expect(clipEnd(byId(result, 'a'))).toBe(5);
    expect(byId(result, 'c').trimStart).toBe(3);
  });
});

describe('transitions at cuts', () => {
  it('uses spare media on both sides', () => {
    const clips = [clip('a', 0, 4, { duration: 10 }), clip('b', 4, 4, { trimStart: 2, trimEnd: 6, duration: 10 })];
    const result = createTransitionAtCut(clips, 'a', 'b', 1, 'dissolve', FPS)!;
    expect(clipEnd(byId(result, 'a'))).toBeCloseTo(4.5);
    expect(byId(result, 'b').startTime).toBeCloseTo(3.5);
    expect(byId(result, 'b').transitionIn?.type).toBe('dissolve');
  });

  it('pulls the rest of the track when there is no spare media', () => {
    const clips = [clip('a', 0, 4), clip('b', 4, 4), clip('c', 8, 2)];
    const result = createTransitionAtCut(clips, 'a', 'b', 1, 'dissolve', FPS)!;
    expect(starts(result)).toEqual({ a: 0, b: 3, c: 7 });
  });

  it('removes a transition at the middle', () => {
    const clips = [clip('a', 0, 4, { duration: 10 }), clip('b', 3, 4, { transitionIn: { type: 'dissolve', duration: 1 } })];
    const result = removeTransition(clips, 'b', FPS);
    expect(clipEnd(byId(result, 'a'))).toBe(3.5);
    expect(byId(result, 'b').startTime).toBe(3.5);
    expect(byId(result, 'b').transitionIn).toBeUndefined();
  });
});

describe('snapRange', () => {
  it('snaps the closest edge', () => {
    expect(snapRange(4.9, 2, [5, 7.05], 0.2)).toEqual({ value: 5, guide: 5 });
    expect(snapRange(5.1, 2, [5, 7.05], 0.2)).toEqual({ value: 5.05, guide: 7.05 });
    expect(snapRange(3, 1, [10], 0.2)).toEqual({ value: 3, guide: null });
  });
});
