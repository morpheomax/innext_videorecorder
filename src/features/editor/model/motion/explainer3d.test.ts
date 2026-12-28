import { describe, expect, it } from 'vitest';
import {
  activeEvents,
  eventStrength,
  explainerCameraAt,
  explainerObject,
  explainerObjects,
  fitDistance,
  gasLevel,
  normalizeExplainer3D,
  sampleExplainer3D,
  SHOT_GLIDE,
  shotCamera,
} from './explainer3d';

const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('explainer 3D scenes', () => {
  it('names every object of the data center once', () => {
    const objects = explainerObjects('datacenter');
    const ids = objects.map((object) => object.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['rack-1', 'rack-16', 'cylinder-1', 'nozzle-1', 'detector-1', 'panel', 'strobe', 'door']));
  });

  it('fits a wider view in portrait than in landscape', () => {
    expect(fitDistance(5, 24, 9 / 16)).toBeGreaterThan(fitDistance(5, 24, 16 / 9));
  });

  it('frames a target closer in a detail shot than in the establishing shot', () => {
    const rack = explainerObject('datacenter', 'rack-5')!;
    const detail = shotCamera('datacenter', { t: 0, shot: 'detail', target: 'rack-5' }, 0, 9 / 16);
    const wide = shotCamera('datacenter', { t: 0, shot: 'establish' }, 0, 9 / 16);
    expect(distance(detail.position, detail.target)).toBeLessThan(distance(wide.position, wide.target));
    expect(detail.target[0]).toBeCloseTo(rack.position[0]);
  });

  it('glides between shots and cuts when asked', () => {
    const spec = { world: 'datacenter' as const, shots: [{ t: 0, shot: 'establish' as const }, { t: 2, shot: 'detail' as const, target: 'panel' }], events: [] };
    const start = explainerCameraAt(spec, 2, 1);
    const middle = explainerCameraAt(spec, 2 + SHOT_GLIDE / 2, 1);
    const end = explainerCameraAt(spec, 2 + SHOT_GLIDE, 1);
    expect(distance(start.position, explainerCameraAt(spec, 1.99, 1).position)).toBeLessThan(0.05);
    expect(distance(middle.position, start.position)).toBeGreaterThan(0.1);
    expect(distance(middle.position, end.position)).toBeGreaterThan(0.1);
    const cut = { ...spec, shots: [spec.shots[0], { ...spec.shots[1], cut: true }] };
    expect(distance(explainerCameraAt(cut, 2.01, 1).position, end.position)).toBeLessThan(0.1);
  });

  it('ramps events in and out', () => {
    const key = { t: 2, event: 'smoke' as const, target: 'rack-1', end: 6 };
    expect(eventStrength(key, 1, 10)).toBe(0);
    expect(eventStrength(key, 2.3, 10)).toBeCloseTo(0.5);
    expect(eventStrength(key, 4, 10)).toBe(1);
    expect(eventStrength(key, 7, 10)).toBe(0);
    expect(activeEvents(sampleExplainer3D(), 'alarm', 8, 16)).toHaveLength(1);
  });

  it('fills the room with agent after the discharge and clears it after', () => {
    const spec = sampleExplainer3D();
    expect(gasLevel(spec, 8)).toBe(0);
    expect(gasLevel(spec, 12)).toBeGreaterThan(0.4);
    expect(gasLevel(spec, 16.6)).toBe(0);
  });

  it('cleans an AI scene: unknown shots, events and targets are dropped', () => {
    const scene = normalizeExplainer3D({
      world: 'nowhere' as never,
      shots: [{ t: -1, shot: 'detail', target: 'rack-99' }, { t: 1, shot: 'flyby' as never }],
      events: [{ t: 2, event: 'smoke', target: 'rack-3', end: 1 }, { t: 3, event: 'explode' as never }],
    });
    expect(scene.world).toBe('datacenter');
    expect(scene.shots).toEqual([{ t: 0, shot: 'detail' }]);
    expect(scene.events).toEqual([{ t: 2, event: 'smoke', target: 'rack-3', end: 2 }]);
    expect(normalizeExplainer3D({ world: 'datacenter', shots: [], events: [] }).shots).toEqual([{ t: 0, shot: 'establish' }]);
  });
});
