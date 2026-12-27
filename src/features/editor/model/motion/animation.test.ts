import { describe, expect, it } from 'vitest';
import { applyAnimationPreset, presetsFor, presetWindow, ANIMATION_PRESETS } from './animation-presets';
import { baseValue, cubicBezier, moveKeyframe, moveKeyframesAt, setKeyframeEasing, valueAt, withBaseValue } from './keyframes';
import { getLayerBounds, resolveVisualLayers, revealLines, type Canvas2D } from '../../../../core/engine/composition';
import type { EditorClip } from '../../types';

function clip(extra: Partial<EditorClip> = {}): EditorClip {
  return { id: 'a', name: 'a', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 4, duration: 4, volume: 1, muted: false, ...extra };
}

const frame = { width: 1000, height: 500, baseWidth: 1000 };
const source = { image: {} as CanvasImageSource, width: 1000, height: 500 };
const ctx = {} as Canvas2D;

describe('bezier easing', () => {
  it('matches the end points and the linear curve', () => {
    expect(cubicBezier([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 4);
    expect(cubicBezier([0.42, 0, 0.58, 1], 0)).toBeCloseTo(0);
    expect(cubicBezier([0.42, 0, 0.58, 1], 1)).toBeCloseTo(1);
    expect(cubicBezier([0.42, 0, 0.58, 1], 0.5)).toBeCloseTo(0.5, 3);
  });

  it('allows overshoot', () => {
    const values = Array.from({ length: 21 }, (_, index) => cubicBezier([0.34, 1.56, 0.64, 1], index / 20));
    expect(Math.max(...values)).toBeGreaterThan(1.05);
  });

  it('interpolates keyframes with custom handles', () => {
    let target = clip({ keyframes: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 1, easing: 'linear' }] } });
    target = { ...target, keyframes: setKeyframeEasing(target, 'x', 0, 'bezier', [0.9, 0, 1, 0.1]) };
    expect(target.keyframes?.x?.[0]).toMatchObject({ easing: 'bezier', bezier: [0.9, 0, 1, 0.1] });
    expect(valueAt(target, 'x', 1)).toBeLessThan(0.1);
    target = { ...target, keyframes: setKeyframeEasing(target, 'x', 0, 'linear') };
    expect(target.keyframes?.x?.[0].bezier).toBeUndefined();
  });
});

describe('keyframe editing', () => {
  it('moves one key between its neighbors', () => {
    const target = clip({ keyframes: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 0.5, easing: 'linear' }, { time: 2, value: 1, easing: 'linear' }] } });
    const moved = moveKeyframe(target, 'x', 1, 5, 0.7, 4)!;
    expect(moved.x![1].time).toBeLessThan(2);
    expect(moved.x![1].value).toBe(0.7);
  });

  it('moves all keys at one time, replacing keys at the target', () => {
    const keys = moveKeyframesAt({ x: [{ time: 1, value: 1, easing: 'linear' }, { time: 2, value: 2, easing: 'linear' }], scale: [{ time: 1, value: 3, easing: 'linear' }] }, 1, 2, 4)!;
    expect(keys.x).toEqual([{ time: 2, value: 1, easing: 'linear' }]);
    expect(keys.scale).toEqual([{ time: 2, value: 3, easing: 'linear' }]);
  });

  it('stores static values where each property lives', () => {
    const target = clip();
    expect(withBaseValue(target, 'blur', 4)).toEqual({ adjustments: { blur: 4 } });
    expect(withBaseValue(target, 'maskWidth', 0.3).mask).toMatchObject({ width: 0.3, shape: 'rectangle' });
    expect(baseValue(clip({ adjustments: { blur: 2 } }), 'blur')).toBe(2);
    expect(baseValue(target, 'textReveal')).toBe(1);
  });
});

describe('animation presets', () => {
  it('builds an entrance that settles on the current value', () => {
    const target = clip({ x: 0.3 });
    const keys = applyAnimationPreset(target, 'slide-in-left', 0.5)!;
    expect(keys.x?.map((key) => [key.time, +key.value.toFixed(3)])).toEqual([[0, -0.3], [0.5, 0.3]]);
    expect(keys.x?.[0].easing).toBe('bezier');
    expect(valueAt({ ...target, keyframes: keys }, 'opacity', 3)).toBe(1);
  });

  it('places exits at the end and keeps other keys', () => {
    const target = clip({ keyframes: { opacity: [{ time: 1, value: 0.5, easing: 'linear' }] } });
    const keys = applyAnimationPreset(target, 'fade-out', 1)!;
    expect(keys.opacity?.map((key) => key.time)).toEqual([1, 3, 4]);
    expect(keys.opacity?.at(-1)?.value).toBe(0);
  });

  it('only offers presets that fit the clip', () => {
    expect(presetsFor(clip(), 'in').some((preset) => preset.id === 'typewriter')).toBe(false);
    expect(presetsFor(clip({ kind: 'text' }), 'in').some((preset) => preset.id === 'typewriter')).toBe(true);
    const kenBurns = ANIMATION_PRESETS.find((preset) => preset.id === 'ken-burns')!;
    expect(presetWindow(clip(), kenBurns, 1)).toEqual({ start: 0, end: 4 });
  });
});

describe('render layers', () => {
  it('anchors and crops the visible box', () => {
    const [layer] = resolveVisualLayers([clip({ anchorX: 0.5, cropLeft: 0.5, fit: 'contain' })], 1, () => 0);
    const bounds = getLayerBounds(ctx, layer, source, frame)!;
    // Anchor on the right edge: the box ends at the position (x = 500).
    expect(bounds.boxX + bounds.boxWidth).toBeCloseTo(500);
    expect(bounds.boxWidth).toBeCloseTo(500);
  });

  it('reveals text character by character', () => {
    expect(revealLines(['abcd', 'ef'], 0.5)).toEqual(['abc', '']);
    expect(revealLines(['abcd', 'ef'], 1)).toEqual(['abcd', 'ef']);
  });

  it('resolves animated masks and motion blur samples', () => {
    const moving = clip({
      motionBlur: true,
      mask: { shape: 'ellipse', x: 0.5, y: 0.5, width: 0.4, height: 0.4, feather: 10 },
      keyframes: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 1, value: 1, easing: 'linear' }], maskWidth: [{ time: 0, value: 0.2, easing: 'linear' }, { time: 1, value: 0.6, easing: 'linear' }] },
    });
    const [layer] = resolveVisualLayers([moving], 0.5, () => 0);
    expect(layer.mask?.width).toBeCloseTo(0.4);
    expect(layer.ghosts?.length).toBe(5);
    expect(layer.ghosts?.[0].x).toBeLessThan(layer.x);
    const [still] = resolveVisualLayers([{ ...moving, keyframes: undefined }], 0.5, () => 0);
    expect(still.ghosts).toBeNull();
  });
});
