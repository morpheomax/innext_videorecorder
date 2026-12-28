import { t } from '../../../../i18n';
/**
 * 3D explainer scenes in the "studio" look: an isometric diorama (a room cut open, lit like a
 * product render) with named objects, so an AI directs it with words instead of coordinates:
 * shots ("detail of rack-3") and events ("smoke at rack-3", "alarm", "discharge"). Everything here
 * is pure data and math (camera, event strength at a time), testable without WebGL; the engine in
 * core/engine/scene3d/studio.ts draws it. Units are meters, y is up, the floor is y = 0.
 */
import { smootherstep, type Vec3 } from './scene3d';

export type ExplainerWorld = 'datacenter';
export type ExplainerShot = 'establish' | 'wide' | 'detail' | 'orbit' | 'top';
export type ExplainerEvent = 'smoke' | 'alarm' | 'discharge' | 'highlight' | 'fire';
export type ExplainerObjectKind = 'rack' | 'cylinder' | 'nozzle' | 'detector' | 'panel' | 'strobe' | 'door';

export interface ExplainerShotKey {
  /** Seconds from the scene start when the camera starts moving to this shot. */
  t: number;
  shot: ExplainerShot;
  /** Object id the shot frames (detail, orbit); the whole room when missing. */
  target?: string;
  /** Jump instead of gliding. */
  cut?: boolean;
}

export interface ExplainerEventKey {
  t: number;
  event: ExplainerEvent;
  /** Object id (smoke, fire, highlight; discharge: all nozzles when missing). */
  target?: string;
  /** Seconds when it stops (default: the end of the scene). */
  end?: number;
}

export interface Explainer3D {
  world: ExplainerWorld;
  /** Accent color for highlights. */
  accent?: string;
  shots: ExplainerShotKey[];
  events: ExplainerEventKey[];
}

export interface ExplainerObject {
  id: string;
  kind: ExplainerObjectKind;
  /** Center of its base on the floor (or its mount point). */
  position: Vec3;
  /** Width, height, depth. */
  size: Vec3;
  /** Degrees around the vertical axis. */
  rotation?: number;
  label: string;
}

export const EXPLAINER_WORLDS: Array<{ value: ExplainerWorld; label: string }> = [{ value: 'datacenter', label: t('Sala de servidores') }];
export const EXPLAINER_SHOTS: ExplainerShot[] = ['establish', 'wide', 'detail', 'orbit', 'top'];
export const EXPLAINER_EVENTS: ExplainerEvent[] = ['smoke', 'alarm', 'discharge', 'highlight', 'fire'];

/** Room bounds of a world (x0, x1, z0, z1) and wall height. */
export const ROOM = { x0: -8, x1: 8, z0: -6, z1: 6, height: 4 };
const PIPE_Y = 3.55;

function datacenterObjects(): ExplainerObject[] {
  const objects: ExplainerObject[] = [];
  const columns = [-4.6, -3.7, -2.8, -1.9, -1.0, -0.1, 0.8, 1.7];
  columns.forEach((x, index) => {
    objects.push({ id: `rack-${index + 1}`, kind: 'rack', position: [x, 0, -2.1], size: [0.8, 2.1, 1.1], label: t('Rack {n}', { n: index + 1 }) });
  });
  columns.forEach((x, index) => {
    objects.push({ id: `rack-${columns.length + index + 1}`, kind: 'rack', position: [x, 0, 1.7], size: [0.8, 2.1, 1.1], rotation: 180, label: t('Rack {n}', { n: columns.length + index + 1 }) });
  });
  [-4.6, -3.8, -3.0].forEach((z, index) => {
    objects.push({ id: `cylinder-${index + 1}`, kind: 'cylinder', position: [-7.2, 0, z], size: [0.62, 1.75, 0.62], label: t('Cilindro {n}', { n: index + 1 }) });
  });
  [-3.6, -0.6, 2.4].forEach((x, index) => {
    objects.push({ id: `nozzle-${index + 1}`, kind: 'nozzle', position: [x, PIPE_Y - 0.35, -0.2], size: [0.18, 0.3, 0.18], label: t('Boquilla {n}', { n: index + 1 }) });
  });
  [-2.1, 0.9].forEach((x, index) => {
    objects.push({ id: `detector-${index + 1}`, kind: 'detector', position: [x, 3.85, -0.2], size: [0.32, 0.12, 0.32], label: t('Detector {n}', { n: index + 1 }) });
  });
  objects.push({ id: 'panel', kind: 'panel', position: [5.6, 1.1, ROOM.z0 + 0.15], size: [1, 1.2, 0.22], label: t('Panel de control') });
  objects.push({ id: 'door', kind: 'door', position: [3.4, 0, ROOM.z0 + 0.06], size: [1.2, 2.3, 0.12], label: t('Salida de emergencia') });
  objects.push({ id: 'strobe', kind: 'strobe', position: [3.4, 2.9, ROOM.z0 + 0.12], size: [0.3, 0.3, 0.2], label: t('Alarma') });
  return objects;
}

const WORLD_OBJECTS: Record<ExplainerWorld, () => ExplainerObject[]> = { datacenter: datacenterObjects };

/** The named objects of a world (ids an AI can use for shots and events). */
export function explainerObjects(world: ExplainerWorld): ExplainerObject[] {
  return (WORLD_OBJECTS[world] ?? datacenterObjects)();
}

export function explainerObject(world: ExplainerWorld, id: string | undefined) {
  return id ? explainerObjects(world).find((object) => object.id === id) ?? null : null;
}

/** Center of an object (for the camera to look at). */
export function objectCenter(object: ExplainerObject): Vec3 {
  const [x, y, z] = object.position;
  const base = object.kind === 'nozzle' || object.kind === 'detector' || object.kind === 'strobe' || object.kind === 'panel' ? y : y + object.size[1] / 2;
  return [x, base, z];
}

export interface ExplainerCamera {
  position: Vec3;
  target: Vec3;
  fov: number;
}

/** The isometric direction the camera looks from (front-right, above). */
const ISO: Vec3 = [0.62, 0.55, 0.78];
const norm = (v: Vec3): Vec3 => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixVec = (a: Vec3, b: Vec3, k: number): Vec3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

/** Distance that fits a sphere of `radius` in a view of `fov` degrees at `aspect` (width/height). */
export function fitDistance(radius: number, fov: number, aspect: number) {
  const vertical = (fov * Math.PI) / 360;
  const horizontal = Math.atan(Math.tan(vertical) * aspect);
  return radius / Math.sin(Math.min(vertical, horizontal));
}

/** Distance that fits a box `width` × `height` (meters, with margin) in the view. */
export function fitBox(width: number, height: number, fov: number, aspect: number) {
  const vertical = Math.tan((fov * Math.PI) / 360);
  return Math.max(height / 2 / vertical, width / 2 / (vertical * aspect));
}

/** Camera of one shot, `local` seconds after it started (orbits turn, holds creep in). */
export function shotCamera(world: ExplainerWorld, key: ExplainerShotKey, local: number, aspect: number): ExplainerCamera {
  const object = explainerObject(world, key.target);
  const roomCenter: Vec3 = [-0.4, 0.6, -0.2];
  const creep = 1 - Math.min(0.08, Math.max(0, local) * 0.012);
  if (key.shot === 'top') {
    const target = object ? objectCenter(object) : roomCenter;
    const fov = 30;
    const distance = fitDistance(object ? Math.max(1.6, object.size[0] * 2.4) : 8.2, fov, aspect) * creep;
    return { position: add(target, norm([0.12, 1, 0.35]), distance), target, fov };
  }
  if (!object || key.shot === 'establish' || key.shot === 'wide') {
    const fov = key.shot === 'wide' ? 28 : 24;
    const radius = key.shot === 'wide' ? 5.2 : 7.4;
    const target = object ? objectCenter(object) : roomCenter;
    const distance = fitDistance(radius, fov, aspect) * creep;
    return { position: add(target, norm(ISO), distance), target, fov };
  }
  const target = objectCenter(object);
  const fov = 30;
  // Look at the object's front (where it faces), from above enough to clear what stands before it.
  const facing = ((object.rotation ?? 0) * Math.PI) / 180;
  const front: Vec3 = object.kind === 'rack' ? [Math.sin(facing) + 0.55, 0, Math.cos(facing)] : [ISO[0], 0, ISO[2]];
  const lift = object.kind === 'rack' || object.kind === 'cylinder' ? 0.62 : 0.4;
  let direction = norm([front[0], lift, front[2]]);
  if (key.shot === 'orbit') {
    const angle = Math.atan2(direction[0], direction[2]) + local * 0.18;
    direction = norm([Math.sin(angle), lift, Math.cos(angle)]);
  }
  const extent = Math.max(object.size[0], object.size[2]);
  const spread = object.kind === 'cylinder' ? 4.2 : 2.6;
  const distance = fitBox(Math.max(1.4, extent * spread), Math.max(1.3, object.size[1] * 1.7), fov, aspect);
  return { position: add(target, direction, distance * creep), target, fov };
}

/** Seconds a camera move between shots takes. */
export const SHOT_GLIDE = 1.1;

/** Camera at a time: glides from shot to shot (smootherstep), cuts when asked. */
export function explainerCameraAt(spec: Explainer3D, time: number, aspect: number): ExplainerCamera {
  const keys = [...spec.shots].sort((a, b) => a.t - b.t);
  if (keys.length === 0) {
    return shotCamera(spec.world, { t: 0, shot: 'establish' }, time, aspect);
  }
  let index = keys.findIndex((key) => key.t > time) - 1;
  if (index < -1) {
    index = keys.length - 1;
  }
  if (index < 0) {
    return shotCamera(spec.world, keys[0], 0, aspect);
  }
  const current = keys[index];
  const camera = shotCamera(spec.world, current, time - current.t, aspect);
  const previous = keys[index - 1];
  const progress = (time - current.t) / SHOT_GLIDE;
  if (!previous || current.cut || progress >= 1) {
    return camera;
  }
  const from = shotCamera(spec.world, previous, current.t - previous.t, aspect);
  const k = smootherstep(progress);
  return { position: mixVec(from.position, camera.position, k), target: mixVec(from.target, camera.target, k), fov: mix(from.fov, camera.fov, k) };
}

/** How strong an event is at a time (0..1): ramps in and out over `ramp` seconds. */
export function eventStrength(key: ExplainerEventKey, time: number, sceneLength: number, ramp = 0.6) {
  const end = key.end ?? sceneLength + ramp;
  if (time < key.t || time > end + ramp) {
    return 0;
  }
  return Math.min(1, (time - key.t) / ramp, (end + ramp - time) / ramp);
}

/** The events of a kind (optionally on one target) and their strength at a time. */
export function activeEvents(spec: Explainer3D, kind: ExplainerEvent, time: number, sceneLength: number) {
  return spec.events
    .filter((key) => key.event === kind)
    .map((key) => ({ key, strength: eventStrength(key, time, sceneLength), age: time - key.t }))
    .filter((entry) => entry.strength > 0);
}

/** Room filled with agent (0..1): grows for a few seconds after each discharge starts. */
export function gasLevel(spec: Explainer3D, time: number) {
  return spec.events
    .filter((key) => key.event === 'discharge' && time >= key.t)
    .reduce((level, key) => Math.max(level, smootherstep((time - key.t) / 6) * (key.end !== undefined && time > key.end ? Math.max(0, 1 - (time - key.end) / 4) : 1)), 0);
}

/** A sample scene: smoke in a rack, detection, alarm, discharge, the fire goes out. */
export function sampleExplainer3D(): Explainer3D {
  return {
    world: 'datacenter',
    accent: '#fbbf24',
    shots: [
      { t: 0, shot: 'establish' },
      { t: 2, shot: 'detail', target: 'rack-5' },
      { t: 4.4, shot: 'detail', target: 'detector-1' },
      { t: 6.4, shot: 'detail', target: 'panel' },
      { t: 8.4, shot: 'wide', target: 'rack-5' },
      { t: 12, shot: 'orbit', target: 'cylinder-2' },
      { t: 14.5, shot: 'establish' },
    ],
    events: [
      { t: 1.6, event: 'smoke', target: 'rack-5', end: 11.5 },
      { t: 2.6, event: 'fire', target: 'rack-5', end: 10.4 },
      { t: 4.6, event: 'highlight', target: 'detector-1', end: 6.2 },
      { t: 5, event: 'alarm', end: 13 },
      { t: 6.6, event: 'highlight', target: 'panel', end: 8.2 },
      { t: 8.6, event: 'discharge', end: 12.5 },
      { t: 12.2, event: 'highlight', target: 'cylinder-2', end: 14.2 },
    ],
  };
}

const clampTime = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0);

/** Cleans an explainer scene written by an AI: known shots/events and object ids only. */
export function normalizeExplainer3D(input: Partial<Explainer3D> | undefined): Explainer3D {
  const world: ExplainerWorld = EXPLAINER_WORLDS.some((entry) => entry.value === input?.world) ? (input!.world as ExplainerWorld) : 'datacenter';
  const ids = new Set(explainerObjects(world).map((object) => object.id));
  const target = (id: unknown) => (typeof id === 'string' && ids.has(id) ? id : undefined);
  const shots = (Array.isArray(input?.shots) ? input!.shots : [])
    .filter((key) => EXPLAINER_SHOTS.includes(key?.shot))
    .map((key) => ({ t: clampTime(key.t), shot: key.shot, ...(target(key.target) ? { target: key.target } : {}), ...(key.cut ? { cut: true } : {}) }));
  const events = (Array.isArray(input?.events) ? input!.events : [])
    .filter((key) => EXPLAINER_EVENTS.includes(key?.event))
    .map((key) => ({ t: clampTime(key.t), event: key.event, ...(target(key.target) ? { target: key.target } : {}), ...(typeof key.end === 'number' ? { end: Math.max(clampTime(key.t), key.end) } : {}) }));
  return { world, ...(typeof input?.accent === 'string' ? { accent: input.accent } : {}), shots: shots.length ? shots : [{ t: 0, shot: 'establish' }], events };
}
