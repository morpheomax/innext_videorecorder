import { describe, expect, it } from 'vitest';
import { clamp, clipDuration, clipEnd, isMediaClip, isVisualClip, sortClips } from './timeline-utils';
import type { EditorClip } from '../../types';

function clip(overrides: Partial<EditorClip> = {}): EditorClip {
  return {
    id: 'clip-1',
    name: 'Clip',
    kind: 'video',
    trackId: 'video-1',
    startTime: 2,
    trimStart: 1,
    trimEnd: 5,
    duration: 6,
    volume: 1,
    muted: false,
    ...overrides,
  };
}

describe('timeline utilities', () => {
  it('calculates duration and end from trims', () => {
    const value = clip();
    expect(clipDuration(value)).toBe(4);
    expect(clipEnd(value)).toBe(6);
  });

  it('sorts by timeline position and then name', () => {
    expect([clip({ id: 'b', name: 'B', startTime: 1 }), clip({ id: 'a', name: 'A', startTime: 1 })].sort(sortClips).map((item) => item.name)).toEqual(['A', 'B']);
  });

  it('identifies media and visual clip types', () => {
    expect(isMediaClip(clip())).toBe(true);
    expect(isVisualClip(clip())).toBe(true);
    expect(isMediaClip(clip({ kind: 'text' }))).toBe(false);
    expect(isVisualClip(clip({ kind: 'text' }))).toBe(true);
  });

  it('clamps values to timeline limits', () => {
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(12, 0, 10)).toBe(10);
    expect(clamp(4, 0, 10)).toBe(4);
  });
});
