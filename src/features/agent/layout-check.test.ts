import { describe, expect, it } from 'vitest';
import { checkLayout, checkVariety, textClipBox } from './layout-check';
import { buildCaptionClips, captionLookPatch } from '../editor/model/captions/transcript';
import { createMotionClip, MOTION_TEMPLATES } from '../editor/model/motion/motion-templates';
import { contentBox, fitToArea, placedBox } from '../editor/model/motion/fit-area';
import { safeArea, socialSafeZones, zoneHit } from '../editor/model/timeline/format';
import type { EditorClip } from '../editor/types';

const caption = (text: string, start: number, end: number) => ({ text, start, end, words: [{ text, start, end, clipId: 'v', index: 0 }] });

function captions(position: 'top' | 'bottom' | undefined, texts = ['extinción mediante', 'agente limpio para tu', 'oficina o data center']) {
  return buildCaptionClips(
    texts.map((text, index) => caption(text, index, index + 1)),
    'word-pop',
    '9:16',
    'subs',
    (() => {
      let n = 0;
      return () => `cap-${(n += 1)}`;
    })(),
    30,
    position,
  );
}

describe('safe area', () => {
  it('keeps vertical graphics off the account row, the buttons and the description', () => {
    const area = safeArea('9:16');
    expect(area.y0).toBeGreaterThan(0.1);
    expect(area.y1).toBeLessThan(0.8);
    expect(area.x1).toBeLessThan(0.86);
    expect(safeArea('9:16', { captions: true }).y0).toBeGreaterThan(area.y0 + 0.08);
    expect(socialSafeZones('16:9')).toEqual([]);
  });

  it('anchors vertical captions by their edge, so two lines grow away from the zones', () => {
    expect(captionLookPatch('word-pop', '9:16', 'top')).toMatchObject({ anchorY: -0.5 });
    expect(captionLookPatch('word-pop', '9:16', 'bottom')).toMatchObject({ anchorY: 0.5 });
    for (const position of ['top', 'bottom', undefined] as const) {
      const long = captions(position, ['una frase bastante larga que ocupa dos lineas enteras']);
      for (const clip of [...captions(position), ...long]) {
        expect(zoneHit('9:16', textClipBox(clip, '9:16'))).toBeNull();
      }
    }
  });
});

describe('templates fit the free area', () => {
  it('places every template clear of the app zones in 9:16', () => {
    for (const template of MOTION_TEMPLATES.filter((entry) => entry.id !== 'progress')) {
      const clip = createMotionClip(template.id, { title: 'FK-5-1-12 sistema de extinción', subtitle: 'Agente limpio', items: ['Oficinas', 'Data centers', 'Salas eléctricas'] }, '9:16', { id: 'm', trackId: 'o', startTime: 0 })!;
      const box = contentBox(clip.motion!.elements)!;
      const placed = placedBox(box, { x: clip.x ?? 0.5, y: clip.y ?? 0.5, scale: clip.scale ?? 1 });
      expect(placed.y0, template.id).toBeGreaterThanOrEqual(0.1);
      expect(placed.y1, template.id).toBeLessThanOrEqual(0.8 + 1e-6);
    }
  });

  it('leaves graphics that already fit untouched', () => {
    expect(fitToArea([{ id: 'a', type: 'text', x: 0.5, y: 0.5, width: 0.4, height: 0.05, text: 'Hola' }], '9:16')).toEqual({ x: 0.5, y: 0.5, scale: 1 });
    expect(fitToArea([{ id: 'a', type: 'text', x: 0.5, y: 0.5, width: 0.9, height: 0.05, text: 'Hola' }], '16:9')).toEqual({ x: 0.5, y: 0.5, scale: 1 });
  });

  it('moves what sits at the height of the buttons to their left', () => {
    const placement = fitToArea([{ id: 'a', type: 'rect', x: 0.5, y: 0.6, width: 0.84, height: 0.1 }], '9:16');
    const box = placedBox({ x0: 0.08, x1: 0.92, y0: 0.55, y1: 0.65 }, placement);
    expect(box.x1).toBeLessThanOrEqual(0.86);
    expect(box.x0).toBeGreaterThanOrEqual(0.04);
  });
});

describe('checkLayout', () => {
  it('finds nothing in a clean explainer reel (presenter scene + top captions)', () => {
    const scene = createMotionClip('presenter', { title: 'FK-5-1-12', subtitle: 'Agente limpio', items: ['Oficinas', 'Data centers'] }, '9:16', { id: 'scene', trackId: 'o2', startTime: 0, duration: 3 })!;
    const report = checkLayout([scene, ...captions('top')], '9:16');
    expect(report.issues).toEqual([]);
  });

  it('moves captions out of the account row and refits a graphic under the buttons', () => {
    const stuck: EditorClip = { ...captions('top')[0], y: 0.08, anchorY: 0 };
    const graphic = createMotionClip('lower-third', { title: 'Nombre', subtitle: 'Cargo' }, '9:16', { id: 'lt', trackId: 'o', startTime: 5, duration: 2 })!;
    const low: EditorClip = { ...graphic, y: 0.62 };
    const report = checkLayout([stuck, low], '9:16');
    expect(report.issues.map((issue) => issue.kind).sort()).toEqual(['zone', 'zone']);
    expect(report.issues.every((issue) => issue.fixed)).toBe(true);
    expect(checkLayout(report.clips, '9:16').issues).toEqual([]);
  });

  it('moves a caption that covers a headline to the other band', () => {
    const hook = createMotionClip('hook', { title: 'EXTINCIÓN SIN AGUA' }, '9:16', { id: 'hook', trackId: 'o', startTime: 0, duration: 3 })!;
    const report = checkLayout([hook, ...captions('top')], '9:16');
    const overlap = report.issues.filter((issue) => issue.kind === 'overlap');
    expect(overlap.length).toBeGreaterThan(0);
    expect(overlap.every((issue) => issue.fixed)).toBe(true);
    const moved = report.clips.find((clip) => clip.id === overlap[0].clipId)!;
    expect(moved.anchorY).toBe(0.5);
    expect(checkLayout(report.clips, '9:16').issues).toEqual([]);
  });

  it('without fix only reports', () => {
    const stuck: EditorClip = { ...captions('top')[0], y: 0.05, anchorY: 0 };
    const report = checkLayout([stuck], '9:16', false);
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0].fixed).toBe(false);
    expect(report.clips[0]).toBe(stuck);
  });
});

describe('scene variety', () => {
  const scene = (template: string, start: number) => createMotionClip(template, { title: 'Hola', items: ['Uno', 'Dos'] }, '9:16', { id: `${template}-${start}`, trackId: 'overlay-1', startTime: start, duration: 3 })!;
  it('warns when the same scene template repeats 3 times in a row, and suggests others', () => {
    const issues = checkVariety([scene('icon-cards', 0), scene('icon-cards', 3), scene('icon-cards', 6), scene('stat', 9)]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'variety', fixed: false, time: 6 });
    expect(issues[0].message).toContain('stat');
    expect(issues[0].message).not.toContain('"icon-cards": change one to icon-cards');
  });
  it('accepts a varied video', () => {
    expect(checkVariety([scene('icon-cards', 0), scene('stat', 3), scene('icon-cards', 6), scene('timeline', 9)])).toEqual([]);
  });
});
