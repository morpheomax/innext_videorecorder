import { describe, expect, it } from 'vitest';
import { clipEnd } from '../timeline/timeline-utils';
import { socialSafeZones } from '../timeline/format';
import { buildMotionElements, buildReelKit, createMotionClip, MOTION_TEMPLATES } from './motion-templates';

describe('motion templates', () => {
  it('builds every template in every format with unique element ids', () => {
    for (const format of ['16:9', '9:16', '1:1'] as const) {
      for (const template of MOTION_TEMPLATES) {
        const elements = buildMotionElements(template.id, {}, format)!;
        expect(elements.length).toBeGreaterThan(0);
        expect(new Set(elements.map((element) => element.id)).size).toBe(elements.length);
        for (const element of elements) {
          expect(element.x).toBeGreaterThanOrEqual(0);
          expect(element.x).toBeLessThanOrEqual(1);
          expect(element.y).toBeGreaterThanOrEqual(0);
          expect(element.y).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('uses the texts and colors given', () => {
    const clip = createMotionClip('lower-third', { title: 'Ana', subtitle: 'CEO', accentColor: '#ff0000' }, '16:9', { id: 'm', trackId: 'overlay-1', startTime: 2 })!;
    expect(clip).toMatchObject({ kind: 'motion', startTime: 2, trimEnd: 5, name: 'Tercio inferior: Ana' });
    const elements = clip.motion!.elements;
    expect(elements.find((element) => element.id === 'title')?.text).toBe('Ana');
    expect(elements.find((element) => element.id === 'accent')?.color).toBe('#ff0000');
  });

  it('keeps vertical templates out of the areas the apps cover', () => {
    const bottom = socialSafeZones('9:16').find((zone) => zone.y1 === 1)!;
    for (const id of ['cta', 'lower-third', 'hook']) {
      for (const element of buildMotionElements(id, {}, '9:16')!) {
        expect(element.y + element.height / 2, `${id}/${element.id}`).toBeLessThanOrEqual(bottom.y0 + 1e-6);
      }
    }
    expect(socialSafeZones('16:9')).toEqual([]);
  });

  it('fits a reel structure to the video length', () => {
    let next = 0;
    const kit = buildReelKit('9:16', 20, { hook: 'Mira esto', cta: 'Sigueme' }, () => `m${++next}`);
    expect(kit.titles.map((clip) => clip.motion?.template)).toEqual(['hook', 'cta']);
    expect(kit.titles[0].startTime).toBe(0);
    expect(clipEnd(kit.titles[1])).toBeCloseTo(20);
    expect(kit.progress.trimEnd).toBe(20);
    expect(kit.titles[0].motion!.elements[0].text).toBe('Mira esto');
    // Too short for both: only the hook.
    expect(buildReelKit('9:16', 3, {}, () => `s${++next}`).titles).toHaveLength(1);
  });
});
