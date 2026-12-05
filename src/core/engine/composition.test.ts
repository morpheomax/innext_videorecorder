import { describe, expect, it } from 'vitest';
import type { EditorClip } from '../../features/editor/types';
import { clipAudioGain, clipFilterCss, mediaTimeAt, resolveVisualLayers } from './composition';

function clip(patch: Partial<EditorClip>): EditorClip {
  return { id: 'c', name: 'c', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 10, duration: 20, volume: 1, muted: false, ...patch };
}

const order = (trackId: string) => ['overlay-1', 'video-2', 'video-1'].indexOf(trackId);

describe('composition', () => {
  it('maps timeline time to media time with speed and reverse', () => {
    expect(mediaTimeAt(clip({ trimStart: 2, speed: 2 }), 1)).toBe(4);
    expect(mediaTimeAt(clip({ trimStart: 2, trimEnd: 6, reversed: true }), 1)).toBe(5);
  });

  it('stacks upper tracks on top', () => {
    const layers = resolveVisualLayers(
      [clip({ id: 'base' }), clip({ id: 'title', kind: 'text', trackId: 'overlay-1', text: 'Hola' }), clip({ id: 'pip', trackId: 'video-2' })],
      1,
      order,
    );
    expect(layers.map((layer) => layer.clip.id)).toEqual(['base', 'pip', 'title']);
  });

  it('animates keyframed properties', () => {
    const layers = resolveVisualLayers(
      [clip({ keyframes: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 1, easing: 'linear' }] } })],
      1,
      order,
    );
    expect(layers[0].x).toBeCloseTo(0.5);
  });

  it('keeps the outgoing clip under a dissolve', () => {
    const a = clip({ id: 'a', trimEnd: 5 });
    const b = clip({ id: 'b', startTime: 5, trimEnd: 5, transitionIn: { type: 'dissolve', duration: 1 } });
    const layers = resolveVisualLayers([a, b], 5.5, order);
    expect(layers.map((layer) => [layer.clip.id, layer.tail])).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(layers[0].mediaTime).toBeCloseTo(5.5);
    expect(layers[1].alpha).toBeCloseTo(0.5);
  });

  it('applies slide and wipe transitions', () => {
    const slide = resolveVisualLayers([clip({ transitionIn: { type: 'slide-left', duration: 2 } })], 0, order)[0];
    expect(slide.x).toBeCloseTo(1.5);
    const wipe = resolveVisualLayers([clip({ transitionOut: { type: 'wipe-left', duration: 2 } })], 9, order)[0];
    expect(wipe.reveal?.x0).toBeCloseTo(0.5);
  });

  it('mutes reversed clips and follows fades', () => {
    expect(clipAudioGain(clip({ reversed: true }), 1)).toBe(0);
    expect(clipAudioGain(clip({ fadeIn: 2 }), 1)).toBeCloseTo(0.5);
    expect(clipAudioGain(clip({}), 11)).toBe(0);
  });

  it('builds a css filter from adjustments', () => {
    // Blur is animatable: the layer resolves it (adjustments.blur is its static value) and passes it in.
    expect(clipFilterCss(clip({ adjustments: { brightness: 0.2, blur: 4 } }), 0.5, 4)).toBe('brightness(1.200) blur(2.00px)');
    expect(resolveVisualLayers([clip({ adjustments: { blur: 4 } })], 1, order)[0].blur).toBe(4);
    expect(clipFilterCss(clip({}), 1)).toBe('none');
  });

  it('turns an overlap on the same track into a transition', () => {
    const clips = [clip({ id: 'a', trimEnd: 4, fadeOut: 1 }), clip({ id: 'b', startTime: 3, trimStart: 0, trimEnd: 4 })];
    const layers = resolveVisualLayers(clips, 3.5, order);
    expect(layers.map((layer) => layer.clip.id)).toEqual(['a', 'b']);
    // The outgoing clip stays opaque (its fade-out is replaced by the transition).
    expect(layers[0].alpha).toBe(1);
    expect(layers[1].alpha).toBeCloseTo(0.5);
    // Both clips keep playing: no frozen frame.
    expect(layers[0].mediaTime).toBeCloseTo(3.5);
    expect(layers[1].mediaTime).toBeCloseTo(0.5);
  });

  it('dips to black on fade overlaps and pushes on slides', () => {
    const fade = [clip({ id: 'a', trimEnd: 4 }), clip({ id: 'b', startTime: 3, trimEnd: 4, transitionIn: { type: 'fade', duration: 1 } })];
    const early = resolveVisualLayers(fade, 3.25, order);
    expect(early[0].alpha).toBeCloseTo(0.5);
    expect(early[1].alpha).toBe(0);
    const slide = [clip({ id: 'a', trimEnd: 4 }), clip({ id: 'b', startTime: 3, trimEnd: 4, transitionIn: { type: 'slide-left', duration: 1 } })];
    const mid = resolveVisualLayers(slide, 3.5, order);
    expect(mid[0].x).toBeLessThan(0.5);
    expect(mid[1].x).toBeGreaterThan(0.5);
  });

  it('crossfades audio with equal power on overlaps', () => {
    const clips = [clip({ id: 'a', trimEnd: 4 }), clip({ id: 'b', startTime: 3, trimEnd: 4 })];
    const out = clipAudioGain(clips[0], 3.5, clips);
    const inn = clipAudioGain(clips[1], 3.5, clips);
    expect(out).toBeCloseTo(Math.SQRT1_2);
    expect(inn).toBeCloseTo(Math.SQRT1_2);
    expect(out ** 2 + inn ** 2).toBeCloseTo(1);
  });
});
