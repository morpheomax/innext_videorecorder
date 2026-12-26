import { describe, expect, it } from 'vitest';
import { cameraAt, characterAt, flashAt, normalizeScene3D, pixelBlock, sampleScene3D, sceneWorldKey, seededRandom, type Scene3D } from './scene3d';

const scene = (patch: Partial<Scene3D> = {}): Scene3D => ({
  world: 'empty',
  light: 'day',
  characters: [],
  camera: [
    { t: 0, position: [0, 2, 10], target: [0, 1, 0] },
    { t: 2, position: [4, 2, 6], target: [0, 1, 0], fov: 30 },
    { t: 3, position: [-4, 1.5, 3], target: [0, 1.2, 0], cut: true, roll: 5 },
  ],
  ...patch,
});

describe('cameraAt', () => {
  it('glides between keys with an eased curve', () => {
    const start = cameraAt(scene(), 0);
    const middle = cameraAt(scene(), 1);
    const end = cameraAt(scene(), 1.999);
    expect(start.position).toEqual([0, 2, 10]);
    expect(middle.position[0]).toBeCloseTo(2, 5);
    expect(middle.fov).toBeCloseTo(37.5, 5);
    // Eased: almost no movement near the ends.
    expect(cameraAt(scene(), 0.1).position[0]).toBeLessThan(0.05);
    expect(end.position[0]).toBeGreaterThan(3.99);
  });

  it('jumps on a cut and keeps creeping toward the target while it holds', () => {
    const atCut = cameraAt(scene(), 3);
    expect(atCut.position).toEqual([-4, 1.5, 3]);
    expect(atCut.roll).toBe(5);
    const later = cameraAt(scene(), 5);
    const distance = (c: ReturnType<typeof cameraAt>) => Math.hypot(c.position[0] - c.target[0], c.position[2] - c.target[2]);
    expect(distance(later)).toBeLessThan(distance(atCut));
    // The push-in is capped: it never reaches the target.
    expect(distance(cameraAt(scene(), 999))).toBeGreaterThan(distance(atCut) * 0.7);
  });

  it('just before a cut, the camera still holds the previous shot', () => {
    const before = cameraAt(scene(), 2.99);
    expect(before.position[0]).toBeGreaterThan(3);
  });

  it('shakes briefly on impacts and then settles', () => {
    const calm = cameraAt(scene(), 1.05);
    const shaken = cameraAt(scene({ shakes: [1] }), 1.05);
    expect(shaken.position).not.toEqual(calm.position);
    expect(cameraAt(scene({ shakes: [1] }), 1.5)).toEqual(cameraAt(scene(), 1.5));
  });

  it('gives a default view without keys', () => {
    expect(cameraAt(scene({ camera: [] }), 1).fov).toBe(45);
  });
});

describe('characterAt', () => {
  const walker = { id: 'a', x: -4, z: 0, moves: [{ t: 2, x: 0, z: 0 }], faces: [{ t: 1, face: 'talking' as const }], start: 0.5, end: 4 };

  it('walks in a straight line and stops on arrival', () => {
    expect(characterAt(walker, 1).x).toBeCloseTo(-2, 5);
    expect(characterAt(walker, 1).walking).toBe(true);
    expect(characterAt(walker, 1).heading).toBe(1);
    expect(characterAt(walker, 3)).toMatchObject({ x: 0, walking: false });
  });

  it('changes expression over time and hides outside its range', () => {
    expect(characterAt(walker, 0.6).face).toBe('neutral');
    expect(characterAt(walker, 1.2).face).toBe('talking');
    expect(characterAt(walker, 0.2).visible).toBe(false);
    expect(characterAt(walker, 4).visible).toBe(false);
  });
});

describe('scene helpers', () => {
  it('flashes fade out fast', () => {
    const s = scene({ flashes: [2] });
    expect(flashAt(s, 2)).toBe(1);
    expect(flashAt(s, 2.07)).toBeCloseTo(0.5, 1);
    expect(flashAt(s, 2.2)).toBe(0);
    expect(flashAt(s, 1.9)).toBe(0);
  });

  it('seeded random repeats and the world key ignores characters and camera', () => {
    const a = seededRandom(5);
    const b = seededRandom(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(sceneWorldKey(scene())).toBe(sceneWorldKey(scene({ characters: [{ id: 'x', x: 0, z: 0 }], camera: [] })));
    expect(sceneWorldKey(scene())).not.toBe(sceneWorldKey(scene({ light: 'night' })));
  });

  it('the sample scene is already valid', () => {
    for (const portrait of [true, false]) {
      const sample = sampleScene3D(portrait);
      expect(normalizeScene3D(sample)).toEqual(sample);
    }
  });
});

describe('normalizeScene3D', () => {
  it('cleans untrusted data', () => {
    const clean = normalizeScene3D({
      world: 'mars',
      light: 'night',
      props: [{ type: 'house', x: 1e9, z: 0 }, { type: 'rocket', x: 0, z: 0 }, { type: 'sign', x: 0, z: 0, text: 'A very long sign text', color: 'url(javascript:1)' }],
      characters: [{ id: 'a', x: 0, z: 0, face: 'evil', hat: 'crown', faces: [{ t: 1, face: 'happy' }, { t: 2, face: 'nope' }] }, { id: 'a', x: 1, z: 0 }, {}],
      camera: [{ t: -3, position: [0, 'x', 5], target: 'center', fov: 500 }],
      flashes: [1, -2, 'x'],
    });
    expect(clean.world).toBe('town');
    expect(clean.light).toBe('night');
    expect(clean.props).toHaveLength(2);
    expect(clean.props![0].x).toBe(200);
    expect(clean.props![1]).toEqual({ type: 'sign', x: 0, z: 0, text: 'A very long ' });
    expect(clean.characters.map((c) => c.id)).toEqual(['a', 'a-2', 'p3']);
    expect(clean.characters[0]).toMatchObject({ face: 'neutral', hat: 'none', faces: [{ t: 1, face: 'happy' }] });
    expect(clean.camera[0]).toEqual({ t: 0, position: [0, 5, 5], target: [0, 1, 0], fov: 100 });
    expect(clean.flashes).toEqual([1]);
  });

  it('caps the lists and always has a camera', () => {
    const clean = normalizeScene3D({ props: Array.from({ length: 500 }, () => ({ type: 'tree', x: 0, z: 0 })), characters: Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, x: 0, z: 0 })) });
    expect(clean.props).toHaveLength(80);
    expect(clean.characters).toHaveLength(8);
    expect(clean.camera).toHaveLength(1);
    expect(normalizeScene3D(null).world).toBe('town');
  });
});

describe('scene styles', () => {
  it('keeps known styles, drops the default and unknown ones', () => {
    expect(normalizeScene3D({ style: 'pixel' }).style).toBe('pixel');
    expect(normalizeScene3D({ style: 'toon' }).style).toBeUndefined();
    expect(normalizeScene3D({ style: 'vaporwave' }).style).toBeUndefined();
  });

  it('8-bit blocks scale with the frame', () => {
    expect(pixelBlock(1280)).toBe(6);
    expect(pixelBlock(720)).toBe(4);
    expect(pixelBlock(100)).toBe(2);
  });
});
