import { describe, expect, it } from 'vitest';
import { moveClipsBy } from './edit-ops';
import { addMarker, adjacentMarkerTime, normalizeMarkers, removeMarker, updateMarker } from './markers';
import { clipsInRange, cutClip, extractRange, liftRange, resolveRange } from './range';
import { createPlayheadStore } from '../../hooks/playhead-store';
import { clipDuration, clipEnd } from './timeline-utils';
import type { EditorClip } from '../../types';

const FPS = 30;

function clip(id: string, startTime: number, length: number, extra: Partial<EditorClip> = {}): EditorClip {
  return { id, name: id, kind: 'video', trackId: 'v1', startTime, trimStart: 0, trimEnd: length, duration: length, volume: 1, muted: false, ...extra };
}

let counter = 0;
const makeId = () => `n${(counter += 1)}`;
const byId = (clips: EditorClip[], id: string) => clips.find((entry) => entry.id === id)!;
const spans = (clips: EditorClip[]) => clips.map((entry) => [entry.trackId, +entry.startTime.toFixed(4), +clipEnd(entry).toFixed(4)]);

describe('markers', () => {
  it('adds one marker per frame and keeps them sorted', () => {
    let { markers } = addMarker([], 2, FPS, 'a');
    ({ markers } = addMarker(markers, 1.01, FPS, 'b'));
    const again = addMarker(markers, 2.001, FPS, 'c');
    expect(again.created).toBe(false);
    expect(again.marker.id).toBe('a');
    expect(markers.map((marker) => marker.id)).toEqual(['b', 'a']);
    expect(markers[0].time).toBeCloseTo(1);
  });

  it('moves, removes and finds the adjacent marker', () => {
    let { markers } = addMarker([], 2, FPS, 'a');
    ({ markers } = addMarker(markers, 5, FPS, 'b'));
    markers = updateMarker(markers, 'a', { time: 6.01, label: 'Intro' }, FPS);
    expect(markers.map((marker) => marker.id)).toEqual(['b', 'a']);
    expect(adjacentMarkerTime(markers, 5, 1, FPS)).toBeCloseTo(6);
    expect(adjacentMarkerTime(markers, 5, -1, FPS)).toBeNull();
    expect(removeMarker(markers, 'b').map((marker) => marker.id)).toEqual(['a']);
  });

  it('drops invalid saved markers', () => {
    expect(normalizeMarkers([{ id: 'a', time: 1, label: 'x', color: 'nope' }, { id: 2, time: 1 }, null])).toEqual([{ id: 'a', time: 1, label: 'x', color: 'amber' }]);
    expect(normalizeMarkers('bad')).toEqual([]);
  });
});

describe('in/out range', () => {
  it('resolves missing points to the timeline bounds', () => {
    expect(resolveRange(null, null, 10, FPS)).toEqual({ start: 0, end: 10 });
    expect(resolveRange(2, null, 10, FPS)).toEqual({ start: 2, end: 10 });
    expect(resolveRange(5, 5, 10, FPS)).toBeNull();
  });

  it('cuts a clip at any frame', () => {
    const [left, right] = cutClip(clip('a', 0, 4, { trimStart: 1, trimEnd: 5, duration: 10 }), 1, 'b');
    expect(left).toMatchObject({ id: 'a', trimStart: 1, trimEnd: 2 });
    expect(right).toMatchObject({ id: 'b', startTime: 1, trimStart: 2, trimEnd: 5 });
    expect(cutClip(clip('a', 0, 4), 0, 'x')[0]).toBeNull();
  });

  it('takes only the range for export, starting at 0', () => {
    const result = clipsInRange([clip('a', 0, 4), clip('b', 4, 4), clip('c', 9, 2)], { start: 3, end: 6 }, makeId);
    expect(spans(result)).toEqual([['v1', 0, 1], ['v1', 1, 3]]);
    expect(result[0].trimStart).toBeCloseTo(3);
    expect(result[1].trimEnd).toBeCloseTo(2);
  });

  it('lifts a range leaving a gap', () => {
    const result = liftRange([clip('a', 0, 4), clip('b', 4, 4), clip('t', 0, 8, { trackId: 'v2' })], { start: 3, end: 5 }, new Set(['v1']), makeId)!;
    expect(spans(result)).toEqual([['v1', 0, 3], ['v2', 0, 8], ['v1', 5, 8]]);
    expect(byId(result, 'b').trimStart).toBeCloseTo(1);
  });

  it('extracts a range closing the gap on those tracks only', () => {
    const result = extractRange([clip('a', 0, 8), clip('b', 8, 2), clip('t', 0, 10, { trackId: 'v2' })], { start: 2, end: 5 }, new Set(['v1']), makeId, FPS)!;
    const v1 = result.filter((entry) => entry.trackId === 'v1');
    expect(spans(v1)).toEqual([['v1', 0, 2], ['v1', 2, 5], ['v1', 5, 7]]);
    expect(clipDuration(byId(result, 't'))).toBe(10);
  });
});

describe('multi-track move', () => {
  it('moves clips to other tracks keeping their layout', () => {
    const clips = [clip('a', 0, 2), clip('b', 1, 2, { trackId: 'v2' }), clip('c', 0, 3, { trackId: 'v3' })];
    const next = { v1: 'v2', v2: 'v3' } as Record<string, string>;
    const blocked = moveClipsBy(clips, new Set(['a', 'b']), 0, FPS, (entry) => next[entry.trackId]);
    expect(blocked).toBeNull();
    const moved = moveClipsBy(clips, new Set(['a', 'b']), 3, FPS, (entry) => next[entry.trackId])!;
    expect(byId(moved, 'a')).toMatchObject({ trackId: 'v2', startTime: 3 });
    expect(byId(moved, 'b')).toMatchObject({ trackId: 'v3', startTime: 4 });
    expect(moveClipsBy(clips, new Set(['a']), 0, FPS, () => null)).toBeNull();
  });
});

describe('playhead store', () => {
  it('notifies subscribers only on change', () => {
    const store = createPlayheadStore(0);
    let calls = 0;
    const unsubscribe = store.subscribe(() => (calls += 1));
    store.set(1);
    store.set(1);
    unsubscribe();
    store.set(2);
    expect(calls).toBe(1);
    expect(store.get()).toBe(2);
  });
});
