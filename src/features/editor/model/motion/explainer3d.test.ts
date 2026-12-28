import { describe, expect, it } from 'vitest';
import {
  actorAt,
  activeEvents,
  appearScale,
  continueExplainer,
  explainerFractionsToSeconds,
  EXPLAINER_WORLDS,
  growLevel,
  sceneObjects,
  standPoint,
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
    const spec = sampleExplainer3D();
    const detail = shotCamera(spec, { t: 0, shot: 'detail', target: 'rack-5' }, 0, 9 / 16);
    const wide = shotCamera(spec, { t: 0, shot: 'establish' }, 0, 9 / 16);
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

  it('gives every world named objects and people, with ids an AI can use', () => {
    EXPLAINER_WORLDS.forEach(({ value }) => {
      const ids = explainerObjects(value).map((object) => object.id);
      expect(new Set(ids).size, value).toBe(ids.length);
      expect(ids, value).toContain('person-1');
      const sample = sampleExplainer3D(value);
      expect(sample.world).toBe(value);
      [...sample.shots, ...sample.events].forEach((key) => {
        if (key.target) {
          expect(ids, `${value}: ${key.target}`).toContain(key.target);
        }
      });
    });
  });

  it('walks a person to an object and turns them to face it', () => {
    const spec = { world: 'office' as const, shots: [], events: [{ t: 1, event: 'walk' as const, target: 'person-2', to: 'whiteboard' }] };
    const start = actorAt(spec, 'person-2', 0.5);
    const middle = actorAt(spec, 'person-2', 1.8);
    const end = actorAt(spec, 'person-2', 30);
    const goal = standPoint(explainerObject('office', 'whiteboard')!, start.position);
    expect(start.walking).toBe(false);
    expect(middle.walking).toBe(true);
    expect(end.walking).toBe(false);
    expect(distance(end.position, goal)).toBeLessThan(0.01);
    expect(Math.cos(end.heading)).toBeLessThan(-0.5);
    // The camera follows the person who walks.
    const follow = { ...spec, shots: [{ t: 0, shot: 'wide' as const, target: 'person-2' }] };
    expect(distance(explainerCameraAt(follow, 30, 9 / 16).target, [end.position[0], 1.05, end.position[2]])).toBeLessThan(0.01);
  });

  it('shows on the stage only the props and people a scene mentions, the first on the pedestal', () => {
    const spec = normalizeExplainer3D({ world: 'stage', shots: [{ t: 0, shot: 'detail', target: 'globe' }], events: [{ t: 1, event: 'appear', target: 'coins' }, { t: 1, event: 'wave', target: 'person-2' }] });
    const objects = sceneObjects(spec);
    expect(objects.map((object) => object.id)).toEqual(['globe', 'coins', 'person-2']);
    expect(objects[0].position[1]).toBeGreaterThan(0.5);
    expect(objects[1].position[1]).toBe(0);
  });

  it('pops objects in and grows them', () => {
    const spec = { world: 'stage' as const, shots: [], events: [{ t: 2, event: 'appear' as const, target: 'coins' }, { t: 1, event: 'grow' as const, target: 'chart', end: 3 }] };
    expect(appearScale(spec, 'coins', 1.9)).toBe(0);
    expect(appearScale(spec, 'coins', 2.4)).toBeGreaterThan(1);
    expect(appearScale(spec, 'coins', 5)).toBe(1);
    expect(appearScale(spec, 'chart', 0)).toBe(1);
    expect(growLevel(spec, 'chart', 1)).toBe(0);
    expect(growLevel(spec, 'chart', 2)).toBeCloseTo(0.5);
    expect(growLevel(spec, 'chart', 4)).toBe(1);
  });

  it('keeps walk targets and label texts, and drops gestures of things that are not people', () => {
    const scene = normalizeExplainer3D({
      world: 'office',
      shots: [],
      events: [
        { t: 1, event: 'walk', target: 'person-1', to: 'desk-2' },
        { t: 1, event: 'wave', target: 'desk-1' },
        { t: 2, event: 'label', target: 'whiteboard', text: '  Plan  ' },
        { t: 2, event: 'label', target: 'whiteboard' },
      ],
    });
    expect(scene.events).toEqual([{ t: 1, event: 'walk', target: 'person-1', to: 'desk-2' }, { t: 2, event: 'label', target: 'whiteboard', text: 'Plan' }]);
  });

  it('makes consecutive beats of a world one film', () => {
    const first = normalizeExplainer3D({
      world: 'datacenter',
      shots: [{ t: 0, shot: 'establish' }, { t: 2, shot: 'detail', target: 'rack-5' }],
      events: [{ t: 1, event: 'smoke', target: 'rack-5' }, { t: 0.5, event: 'walk', target: 'person-1', to: 'panel' }, { t: 1, event: 'label', target: 'rack-5', text: 'Humo' }],
    });
    const second = normalizeExplainer3D({ world: 'datacenter', shots: [{ t: 0, shot: 'wide', target: 'detector-1' }], events: [{ t: 0, event: 'smoke', target: 'rack-5' }, { t: 1, event: 'alarm' }] });
    const film = continueExplainer(first, 4, second);
    // The camera starts where the first beat ended and glides on.
    expect(distance(explainerCameraAt(film, 0, 9 / 16).position, explainerCameraAt(first, 4, 9 / 16).position)).toBeLessThan(0.01);
    // The smoke goes on at full strength; the person stays where they walked; the label does not carry.
    expect(activeEvents(film, 'smoke', 0.05, 5)[0].strength).toBe(1);
    expect(distance(actorAt(film, 'person-1', 0).position, actorAt(first, 'person-1', 4).position)).toBeLessThan(0.01);
    expect(film.events.some((key) => key.event === 'label')).toBe(false);
    // Another world starts fresh.
    expect(continueExplainer(first, 4, { ...second, world: 'office' })).toEqual({ ...second, world: 'office' });
  });

  it('scales beat fractions to seconds', () => {
    const scene = explainerFractionsToSeconds({ world: 'lab', shots: [{ t: 0.5, shot: 'wide' }], events: [{ t: 0.25, event: 'highlight', target: 'flask-1', end: 2 }] }, 8);
    expect(scene.shots).toEqual([{ t: 4, shot: 'wide' }]);
    expect(scene.events).toEqual([{ t: 2, event: 'highlight', target: 'flask-1', end: 8 }]);
  });
});
