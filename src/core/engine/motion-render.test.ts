import { describe, expect, it } from 'vitest';
import { createMotionClip, MOTION_TEMPLATES } from '../../features/editor/model/motion/motion-templates';
import { formatDimensions } from '../../features/editor/model/timeline/format';
import type { EditorClip } from '../../features/editor/types';
import { drawLayer, getLayerBounds, resolveVisualLayers, type Canvas2D, type FrameSize } from './composition';
import { layoutKineticText } from './motion-render';

/** Canvas 2D stand-in: records the text drawn, measures 0.5 em per character. */
function fakeContext() {
  const texts: string[] = [];
  let fontSize = 10;
  const target: Record<string, unknown> = {
    canvas: { width: 1280, height: 720 },
    filter: 'none',
    globalAlpha: 1,
    measureText: (text: string) => ({ width: Array.from(text).length * fontSize * 0.5 }),
    fillText: (text: string) => texts.push(text),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(target, {
    get: (object, key: string) => (key in object ? object[key] : () => undefined),
    set: (object, key: string, value) => {
      if (key === 'font') {
        fontSize = Number(/(\d+(?:\.\d+)?)px/.exec(String(value))?.[1] ?? 10);
      }
      object[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as Canvas2D, texts };
}

const FORMATS = ['16:9', '9:16', '1:1', '4:5'] as const;

describe('motion rendering', () => {
  it('draws every template in every format at any time', () => {
    for (const format of FORMATS) {
      const base = formatDimensions(format);
      const frame: FrameSize = { ...base, baseWidth: base.width };
      for (const template of MOTION_TEMPLATES) {
        const clip = createMotionClip(template.id, {}, format, { id: template.id, trackId: 'overlay-1', startTime: 0 })!;
        for (const time of [0, 0.3, template.duration / 2, template.duration - 0.01]) {
          const { ctx } = fakeContext();
          const [layer] = resolveVisualLayers([clip], time, () => 0);
          expect(() => drawLayer(ctx, layer, null, frame)).not.toThrow();
        }
      }
    }
  });

  it('draws a counter with its final number', () => {
    const clip = createMotionClip('counter', { value: 2500, prefix: '+' }, '16:9', { id: 'c', trackId: 'overlay-1', startTime: 0 })!;
    const { ctx, texts } = fakeContext();
    const [layer] = resolveVisualLayers([clip], 2.5, () => 0);
    drawLayer(ctx, layer, null, { width: 1280, height: 720, baseWidth: 1280 });
    expect(texts).toContain('+2.500');
  });

  it('draws kinetic text clips word by word', () => {
    const clip: EditorClip = { id: 't', name: 't', kind: 'text', trackId: 'overlay-1', startTime: 0, trimStart: 0, trimEnd: 4, duration: 4, volume: 1, muted: false, text: 'uno dos tres', textAnimation: { in: 'fade', unit: 'word', stagger: 1, duration: 0.1 } };
    const frame = { width: 1280, height: 720, baseWidth: 1280 };
    const early = fakeContext();
    drawLayer(early.ctx, resolveVisualLayers([clip], 0.5, () => 0)[0], null, frame);
    expect(early.texts).toEqual(['uno']);
    const late = fakeContext();
    drawLayer(late.ctx, resolveVisualLayers([clip], 2.5, () => 0)[0], null, frame);
    expect(late.texts).toEqual(['uno', 'dos', 'tres']);
  });

  it('splits letters and keeps word positions', () => {
    const { ctx } = fakeContext();
    const layout = layoutKineticText(ctx, { text: 'ab cd', fontSize: 20, fontWeight: 700, fontFamily: 'Inter', color: '#fff', align: 'center', maxWidth: 1000, box: null, animation: { unit: 'letter', in: 'fade' }, time: 0, length: 1 });
    expect(layout.lines[0].units.map((unit) => unit.text)).toEqual(['a', 'b', 'c', 'd']);
    expect(layout.lines[0].units[2].x).toBe(30);
    expect(layout.words).toEqual(['ab', 'cd']);
  });

  it('gives motion clips a selection box around their elements', () => {
    const clip = createMotionClip('cta', {}, '16:9', { id: 'c', trackId: 'overlay-1', startTime: 0 })!;
    const { ctx } = fakeContext();
    const [layer] = resolveVisualLayers([clip], 1, () => 0);
    const bounds = getLayerBounds(ctx, layer, null, { width: 1280, height: 720, baseWidth: 1280 })!;
    expect(bounds.boxY).toBeGreaterThan(720 * 0.6);
    expect(bounds.boxX + bounds.boxWidth / 2).toBeCloseTo(640, 0);
  });
});
