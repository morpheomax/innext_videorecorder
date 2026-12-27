import { describe, expect, it } from 'vitest';
import type { EditorClip } from '../../types';
import { planSfx } from './sfx-plan';

const base = { trimStart: 0, volume: 1, muted: false, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0 };
const clip = (extra: Partial<EditorClip> & Pick<EditorClip, 'id' | 'kind' | 'startTime' | 'trimEnd'>): EditorClip => ({ name: extra.id, trackId: 'video-1', duration: extra.trimEnd, ...base, ...extra }) as EditorClip;

describe('sound effect plan', () => {
  it('marks cuts with whooshes, the hook with a hit, the CTA with a chime and scene elements', () => {
    const clips = [
      clip({ id: 'hook', kind: 'motion', startTime: 0, trimEnd: 3, trackId: 'overlay-1', motion: { template: 'hook', elements: [] } }),
      clip({ id: 'b', kind: 'video', startTime: 3, trimEnd: 3 }),
      clip({ id: 'cards', kind: 'motion', startTime: 6, trimEnd: 4, trackId: 'overlay-1', motion: { template: 'icon-cards', elements: [{ id: 'card-1', type: 'rect', x: 0.5, y: 0.5, width: 0.5, height: 0.1, start: 0.3 }, { id: 'card-2', type: 'rect', x: 0.5, y: 0.6, width: 0.5, height: 0.1, start: 0.38 }] } }),
      clip({ id: 'cta', kind: 'motion', startTime: 10, trimEnd: 3, trackId: 'overlay-1', motion: { template: 'cta', elements: [] } }),
      clip({ id: 'cap', kind: 'text', startTime: 4, trimEnd: 1, caption: true, trackId: 'overlay-2' }),
    ];
    const plan = planSfx(clips);
    expect(plan.map((event) => event.sound)).toEqual(['hit', 'whoosh', 'whoosh', 'pop', 'success']);
    expect(plan[1].time).toBeCloseTo(3 - 0.33);
    // card-2 comes 80 ms after card-1: one pop, not two.
    expect(plan.filter((event) => event.sound === 'pop')).toHaveLength(1);
    expect(planSfx(clips, { density: 'light' }).map((event) => event.sound)).toEqual(['hit', 'whoosh', 'whoosh', 'success']);
  });
});
