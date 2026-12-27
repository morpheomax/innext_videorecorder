import { describe, expect, it } from 'vitest';
import { valueAt } from '../motion/keyframes';
import { clearZoomKeyframes, pictureBox, planAutoZoom, zoomKeyframes, type ActivitySample } from './auto-zoom';
import type { EditorClip } from '../../types';

const spot = (t: number, x: number, y: number, size = 0.1, changed = 0.01): ActivitySample => ({ t, changed, x0: x - size / 2, y0: y - size / 2, x1: x + size / 2, y1: y + size / 2 });
const wide = (t: number): ActivitySample => ({ t, changed: 0.4, x0: 0, y0: 0, x1: 1, y1: 1 });

const clip: EditorClip = { id: 'v', name: 'v', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 20, duration: 20, volume: 1, muted: false };

describe('planAutoZoom', () => {
  it('zooms where a local change happens and groups nearby activity', () => {
    const segments = planAutoZoom([spot(2, 0.8, 0.2), spot(2.4, 0.82, 0.22), spot(3, 0.8, 0.2)]);
    expect(segments).toHaveLength(1);
    expect(segments[0].cx).toBeCloseTo(0.807, 2);
    expect(segments[0].start).toBeCloseTo(1.75, 2);
    expect(segments[0].end).toBeCloseTo(4.6, 2);
    expect(segments[0].scale).toBeGreaterThan(1.2);
    expect(segments[0].scale).toBeLessThanOrEqual(1.8);
  });

  it('ignores cursor-size noise and full-screen changes, and a scroll ends the zoom', () => {
    expect(planAutoZoom([spot(1, 0.5, 0.5, 0.02, 0.0005), wide(2)])).toEqual([]);
    const [segment] = planAutoZoom([spot(1, 0.3, 0.3), wide(2.5)]);
    expect(segment.end).toBeLessThan(2.5);
  });

  it('starts a new zoom when activity moves far away', () => {
    expect(planAutoZoom([spot(1, 0.2, 0.2), spot(1.5, 0.8, 0.8)])).toHaveLength(2);
  });

  it('respects the strongest zoom', () => {
    const [segment] = planAutoZoom([spot(1, 0.5, 0.5, 0.05)], { maxScale: 1.4 });
    expect(segment.scale).toBe(1.4);
  });
});

describe('zoomKeyframes', () => {
  it('keeps the picture covering the frame and returns to the full view', () => {
    const picture = pictureBox(16 / 9, 16 / 9, 'cover');
    const patch = zoomKeyframes(clip, [{ start: 2, end: 4, cx: 0.95, cy: 0.05, scale: 2 }], picture);
    const zoomed = { ...clip, ...patch };
    expect(valueAt(zoomed, 'scale', 0)).toBeCloseTo(1);
    expect(valueAt(zoomed, 'scale', 3)).toBeCloseTo(2);
    // Corner target: the layer moves as far as it can without showing an edge (x ≤ 1, y ≥ 0).
    expect(valueAt(zoomed, 'x', 3)).toBeCloseTo(0, 5);
    expect(valueAt(zoomed, 'y', 3)).toBeCloseTo(1, 5);
    expect(valueAt(zoomed, 'scale', 5)).toBeCloseTo(1);
  });

  it('pans between zooms that follow each other, in clip time with trim and speed', () => {
    const fast = { ...clip, trimStart: 4, speed: 2 };
    const patch = zoomKeyframes(fast, [{ start: 6, end: 8, cx: 0.3, cy: 0.5, scale: 1.5 }, { start: 8.5, end: 10, cx: 0.7, cy: 0.5, scale: 1.5 }], pictureBox(1, 1, 'cover'));
    const times = patch.keyframes!.scale!.map((key) => key.time);
    expect(times[0]).toBeCloseTo(0.4, 5);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(patch.keyframes!.scale!.filter((key) => key.value === 1)).toHaveLength(2);
  });

  it('clearZoomKeyframes keeps other animation', () => {
    const animated = { ...clip, keyframes: { scale: [{ time: 0, value: 1, easing: 'linear' as const }], opacity: [{ time: 0, value: 1, easing: 'linear' as const }] } };
    expect(Object.keys(clearZoomKeyframes(animated).keyframes!)).toEqual(['opacity']);
  });
});
