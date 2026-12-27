import { describe, expect, it } from 'vitest';
import { insertClipsWithoutOverlap, insertClipWithRipple, splitClipAt } from './timeline-ops';
import type { EditorClip } from '../../types';

function clip(id: string, startTime: number, length: number, extra: Partial<EditorClip> = {}): EditorClip {
  return {
    id,
    name: id,
    kind: 'video',
    trackId: 'v1',
    startTime,
    trimStart: 0,
    trimEnd: length,
    duration: length,
    volume: 1,
    muted: false,
    ...extra,
  } as EditorClip;
}

const starts = (clips: EditorClip[]) => Object.fromEntries(clips.map((c) => [c.id, c.startTime]));

describe('insertClipWithRipple', () => {
  it('pushes overlapping clips on the same track in a chain', () => {
    const result = insertClipWithRipple([clip('a', 0, 4), clip('b', 4, 2), clip('c', 10, 2)], clip('x', 2, 3));
    expect(starts(result)).toEqual({ a: 5, b: 9, c: 11, x: 2 });
  });

  it('leaves other tracks untouched', () => {
    const result = insertClipWithRipple([clip('a', 0, 4, { trackId: 'v2' })], clip('x', 0, 3));
    expect(starts(result)).toEqual({ a: 0, x: 0 });
  });

  it('inserts several clips without overlaps', () => {
    const result = insertClipsWithoutOverlap([clip('a', 0, 2)], [clip('x', 0, 1), clip('y', 0, 1)]);
    const sorted = result.filter((c) => c.trackId === 'v1');
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i].startTime).toBeGreaterThanOrEqual(sorted[i - 1].startTime + (sorted[i - 1].trimEnd - sorted[i - 1].trimStart));
    }
  });
});

describe('splitClipAt', () => {
  it('splits a clip at the playhead', () => {
    const [left, right] = splitClipAt(clip('a', 2, 6, { trimStart: 1, trimEnd: 7 }), 5, 'b')!;
    expect(left).toMatchObject({ id: 'a', startTime: 2, trimStart: 1, trimEnd: 4 });
    expect(right).toMatchObject({ id: 'b', startTime: 5, trimStart: 4, trimEnd: 7 });
  });

  it('keeps reversed media ranges continuous', () => {
    const [left, right] = splitClipAt(clip('a', 0, 6, { reversed: true }), 2, 'b')!;
    expect(left).toMatchObject({ trimStart: 4, trimEnd: 6 });
    expect(right).toMatchObject({ trimStart: 0, trimEnd: 4, startTime: 2 });
  });

  it('refuses cuts too close to an edge', () => {
    expect(splitClipAt(clip('a', 0, 6), 0.1, 'b')).toBeNull();
    expect(splitClipAt(clip('a', 0, 6), 5.9, 'b')).toBeNull();
  });
});

describe('speed-aware ops', () => {
  it('splits a 2x clip at the right media time and hands effects to each side', () => {
    const source = clip('s', 0, 8, { speed: 2, fadeIn: 1, fadeOut: 1 });
    const pieces = splitClipAt(source, 2, 'r');
    expect(pieces).not.toBeNull();
    const [left, right] = pieces!;
    expect(left.trimEnd).toBe(4);
    expect(right.trimStart).toBe(4);
    expect([left.fadeIn, left.fadeOut, right.fadeIn, right.fadeOut]).toEqual([1, 0, 0, 1]);
  });
});
