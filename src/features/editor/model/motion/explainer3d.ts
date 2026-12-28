/**
 * 3D explainer scenes in the "studio" look: an isometric diorama (a room cut open, lit like a
 * product render) with named objects and people, so an AI directs it with words instead of
 * coordinates: shots ("detail of rack-3"), events ("smoke at rack-3", "alarm", "discharge") and
 * actions of people ("person-1 walks to the whiteboard and points at it"). Everything here is
 * pure data and math (camera, where a person is, event strength at a time), testable without
 * WebGL; the engine in core/engine/scene3d/studio.ts draws it. Units are meters, y is up.
 */
import { smootherstep, type Vec3 } from './scene3d';
import { EXPLAINER_WORLDS, MOUNTED_KINDS, STAGE_SLOTS, worldLayout, type ExplainerObject, type ExplainerWorld } from './explainer-worlds';

export { EXPLAINER_WORLDS, worldLayout, type ExplainerObject, type ExplainerObjectKind, type ExplainerWorld, type PersonRole, type WorldLayout } from './explainer-worlds';

export type ExplainerShot = 'establish' | 'wide' | 'detail' | 'orbit' | 'top';
export type ExplainerEvent =
  | 'smoke' | 'fire' | 'spark' | 'alarm' | 'discharge' | 'flow'
  | 'highlight' | 'label' | 'appear' | 'grow' | 'spin'
  | 'walk' | 'point' | 'wave' | 'talk' | 'celebrate';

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
  /** Object id the event happens at, or the person who acts (walk, point, wave, talk, celebrate). */
  target?: string;
  /** Where a person walks to or points at (an object id). */
  to?: string;
  /** Text of a label (a callout anchored to the target). */
  text?: string;
  /** Seconds when it stops (default: the end of the scene). */
  end?: number;
}

export interface Explainer3D {
  world: ExplainerWorld;
  /** Accent color for highlights and labels. */
  accent?: string;
  shots: ExplainerShotKey[];
  events: ExplainerEventKey[];
}

export const EXPLAINER_SHOTS: ExplainerShot[] = ['establish', 'wide', 'detail', 'orbit', 'top'];
export const EXPLAINER_EVENTS: ExplainerEvent[] = ['smoke', 'fire', 'spark', 'alarm', 'discharge', 'flow', 'highlight', 'label', 'appear', 'grow', 'spin', 'walk', 'point', 'wave', 'talk', 'celebrate'];
/** Events a person does (target = the person). */
export const PERSON_EVENTS: ReadonlySet<ExplainerEvent> = new Set(['walk', 'point', 'wave', 'talk', 'celebrate']);

/** What each event does, for the AI (list_capabilities, tool descriptions). */
export const EXPLAINER_EVENT_HELP: Record<ExplainerEvent, string> = {
  smoke: 'smoke rising from target',
  fire: 'flames at target',
  spark: 'electric sparks at target',
  alarm: 'strobe flashing and control panel in alarm (no target)',
  discharge: 'agent sprays from the nozzles (or one nozzle as target) and fills the room',
  flow: 'pulses of light run along the pipes (agent on its way); with target conveyor, the boxes run faster',
  highlight: 'an accent ring on target',
  label: 'a callout with text (2–4 words) pointing at target',
  appear: 'target pops in at t (hidden before)',
  grow: 'target grows from nothing (a chart: its bars rise)',
  spin: 'target turns around (globe, coins, gear…)',
  walk: 'person (target) walks to the object in to',
  point: 'person (target) points at the object in to',
  wave: 'person (target) waves',
  talk: 'person (target) talks with gestures',
  celebrate: 'person (target) cheers with both arms up',
};

// ----- objects of a scene -----

/** Ids a scene mentions, in order of first mention. */
function mentioned(spec: Explainer3D) {
  const ids: string[] = [];
  const add = (id: string | undefined) => {
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  };
  [...spec.shots, ...spec.events].sort((a, b) => a.t - b.t).forEach((key) => {
    add(key.target);
    add((key as ExplainerEventKey).to);
  });
  return ids;
}

const sceneCache = new WeakMap<Explainer3D, ExplainerObject[]>();

/**
 * The objects a scene shows. Rooms show all of theirs; the neutral stage shows only the props and
 * people the scene mentions (the first prop on the pedestal, the next ones around it).
 */
export function sceneObjects(spec: Explainer3D): ExplainerObject[] {
  const cached = sceneCache.get(spec);
  if (cached) {
    return cached;
  }
  const layout = worldLayout(spec.world);
  let objects = layout.objects;
  if (spec.world === 'stage') {
    const ids = mentioned(spec);
    const props = ids.map((id) => layout.objects.find((object) => object.id === id && object.kind !== 'person')).filter((object): object is ExplainerObject => Boolean(object));
    const placed = (props.length ? props : layout.objects.filter((object) => object.id === 'chart')).slice(0, STAGE_SLOTS.length);
    objects = [
      ...placed.map((object, index) => ({ ...object, position: STAGE_SLOTS[index] })),
      ...layout.objects.filter((object) => object.kind === 'person' && ids.includes(object.id)),
    ];
  }
  sceneCache.set(spec, objects);
  return objects;
}

/** The named objects of a world (ids an AI can use for shots and events). */
export function explainerObjects(world: ExplainerWorld): ExplainerObject[] {
  return worldLayout(world).objects;
}

export function explainerObject(world: ExplainerWorld, id: string | undefined) {
  return id ? explainerObjects(world).find((object) => object.id === id) ?? null : null;
}

export function sceneObject(spec: Explainer3D, id: string | undefined) {
  return id ? sceneObjects(spec).find((object) => object.id === id) ?? null : null;
}

// ----- people -----

export const WALK_SPEED = 1.3;

export interface ActorState {
  position: Vec3;
  /** Radians around y (0 = facing +z). */
  heading: number;
  walking: boolean;
  /** Meters walked so far (drives the steps). */
  stride: number;
}

/** Where a person stands to reach an object: in front of it, an arm's length away. */
export function standPoint(object: ExplainerObject, from: Vec3): Vec3 {
  const [x, , z] = object.position;
  if (object.kind === 'person') {
    const dx = from[0] - x;
    const dz = from[2] - z;
    const length = Math.hypot(dx, dz) || 1;
    return [x + (dx / length) * 0.9, 0, z + (dz / length) * 0.9];
  }
  const facing = ((object.rotation ?? 0) * Math.PI) / 180;
  const reach = object.size[2] / 2 + 0.55;
  return [x + Math.sin(facing) * reach, 0, z + Math.cos(facing) * reach];
}

const headingTo = (from: Vec3, to: Vec3) => Math.atan2(to[0] - from[0], to[2] - from[2]);

/** Where a person is and where they face at a time, after the walks that started before it. */
export function actorAt(spec: Explainer3D, id: string, time: number): ActorState {
  const self = sceneObject(spec, id);
  const state: ActorState = { position: self ? [...self.position] : [0, 0, 0], heading: ((self?.rotation ?? 0) * Math.PI) / 180, walking: false, stride: 0 };
  const walks = spec.events.filter((key) => key.event === 'walk' && key.target === id && key.to).sort((a, b) => a.t - b.t);
  for (const walk of walks) {
    if (time < walk.t) {
      break;
    }
    const goal = sceneObject(spec, walk.to);
    if (!goal) {
      continue;
    }
    const from = state.position;
    const to = standPoint(goal, from);
    const distance = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const duration = Math.max(0.6, distance / WALK_SPEED);
    if (time >= walk.t + duration) {
      state.position = to;
      state.heading = headingTo(to, goal.position);
      state.stride += distance;
      continue;
    }
    const k = (time - walk.t) / duration;
    state.position = [from[0] + (to[0] - from[0]) * k, 0, from[2] + (to[2] - from[2]) * k];
    state.heading = distance > 0.01 ? headingTo(from, to) : state.heading;
    state.walking = true;
    state.stride += distance * k;
    break;
  }
  return state;
}

/** Where an object is at a time (people move; everything else stays). */
export function positionAt(spec: Explainer3D, object: ExplainerObject, time: number): Vec3 {
  return object.kind === 'person' ? actorAt(spec, object.id, time).position : object.position;
}

/** Center of an object (for the camera to look at). */
export function objectCenter(object: ExplainerObject, position: Vec3 = object.position): Vec3 {
  const [x, y, z] = position;
  if (object.kind === 'person') {
    return [x, 1.05, z];
  }
  return MOUNTED_KINDS.has(object.kind) ? [x, y, z] : [x, y + object.size[1] / 2, z];
}

// ----- camera -----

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

/** Camera of one shot at a time (orbits turn, holds creep in, people are followed). */
export function shotCamera(spec: Explainer3D, key: ExplainerShotKey, time: number, aspect: number): ExplainerCamera {
  const layout = worldLayout(spec.world);
  const object = sceneObject(spec, key.target);
  const local = time - key.t;
  const creep = 1 - Math.min(0.08, Math.max(0, local) * 0.012);
  const center = object ? objectCenter(object, positionAt(spec, object, time)) : layout.center;
  if (key.shot === 'top') {
    const fov = 30;
    const distance = fitDistance(object ? Math.max(1.6, Math.max(object.size[0], object.size[2]) * 2.4) : layout.radius * 1.1, fov, aspect) * creep;
    return { position: add(center, norm([0.12, 1, 0.35]), distance), target: center, fov };
  }
  if (!object || key.shot === 'establish' || key.shot === 'wide') {
    const fov = key.shot === 'wide' ? 28 : 24;
    const radius = key.shot === 'wide' ? layout.radius * 0.7 : layout.radius;
    const distance = fitDistance(radius, fov, aspect) * creep;
    return { position: add(center, norm(ISO), distance), target: center, fov };
  }
  const fov = 30;
  // Look at the object's front (where it faces), from above enough to clear what stands before it.
  const facing = object.kind === 'person' ? actorAt(spec, object.id, time).heading : ((object.rotation ?? 0) * Math.PI) / 180;
  const front: Vec3 = [Math.sin(facing) + 0.55, 0, Math.cos(facing)];
  const lift = object.kind === 'person' ? 0.3 : object.size[1] > 1.4 ? 0.62 : 0.45;
  let direction = norm([front[0], lift, front[2]]);
  if (key.shot === 'orbit') {
    const angle = Math.atan2(direction[0], direction[2]) + local * 0.18;
    direction = norm([Math.sin(angle), lift, Math.cos(angle)]);
  }
  const extent = Math.max(object.size[0], object.size[2]);
  const spread = object.kind === 'cylinder' ? 4.2 : object.kind === 'person' ? 3.4 : spec.world === 'stage' ? 1.9 : 2.6;
  const distance = fitBox(Math.max(1.4, extent * spread), Math.max(1.3, object.size[1] * 1.7), fov, aspect);
  return { position: add(center, direction, distance * creep), target: center, fov };
}

/** Seconds a camera move between shots takes. */
export const SHOT_GLIDE = 1.1;

/** Camera at a time: glides from shot to shot (smootherstep), cuts when asked. */
export function explainerCameraAt(spec: Explainer3D, time: number, aspect: number): ExplainerCamera {
  const keys = [...spec.shots].sort((a, b) => a.t - b.t);
  if (keys.length === 0) {
    return shotCamera(spec, { t: 0, shot: 'establish' }, time, aspect);
  }
  let index = keys.findIndex((key) => key.t > time) - 1;
  if (index < -1) {
    index = keys.length - 1;
  }
  if (index < 0) {
    return shotCamera(spec, keys[0], keys[0].t, aspect);
  }
  const current = keys[index];
  const camera = shotCamera(spec, current, time, aspect);
  const previous = keys[index - 1];
  const progress = (time - current.t) / SHOT_GLIDE;
  if (!previous || current.cut || progress >= 1) {
    return camera;
  }
  const from = shotCamera(spec, previous, current.t, aspect);
  const k = smootherstep(progress);
  return { position: mixVec(from.position, camera.position, k), target: mixVec(from.target, camera.target, k), fov: mix(from.fov, camera.fov, k) };
}

// ----- events -----

/** How strong an event is at a time (0..1): ramps in and out over `ramp` seconds. */
export function eventStrength(key: ExplainerEventKey, time: number, sceneLength: number, ramp = 0.6) {
  const end = key.end ?? sceneLength + ramp;
  if (time < key.t || time > end + ramp) {
    return 0;
  }
  return Math.min(1, (time - key.t) / ramp, (end + ramp - time) / ramp);
}

/** The events of a kind and their strength at a time. */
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

/** Size of an object at a time: 0 before it appears, a pop with a little overshoot, then 1. */
export function appearScale(spec: Explainer3D, id: string, time: number) {
  const key = spec.events.find((entry) => entry.event === 'appear' && entry.target === id);
  if (!key) {
    return 1;
  }
  const k = Math.min(1, (time - key.t) / 0.55);
  if (k <= 0) {
    return 0;
  }
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (k - 1) ** 3 + c1 * (k - 1) ** 2;
}

/** How far an object has grown (a chart's bars): 1 unless a grow event is on its way. */
export function growLevel(spec: Explainer3D, id: string, time: number) {
  const key = spec.events.find((entry) => entry.event === 'grow' && entry.target === id);
  if (!key) {
    return 1;
  }
  const span = Math.max(0.6, Math.min(2.4, (key.end ?? key.t + 1.8) - key.t));
  return smootherstep(Math.max(0, Math.min(1, (time - key.t) / span)));
}

// ----- sample scenes -----

const DATACENTER_SAMPLE: Explainer3D = {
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
    { t: 2.2, event: 'spark', target: 'rack-5', end: 4 },
    { t: 2.6, event: 'fire', target: 'rack-5', end: 10.4 },
    { t: 4.6, event: 'highlight', target: 'detector-1', end: 6.2 },
    { t: 4.8, event: 'label', target: 'detector-1', text: 'Detección', end: 6.2 },
    { t: 5, event: 'alarm', end: 13 },
    { t: 6.6, event: 'highlight', target: 'panel', end: 8.2 },
    { t: 7.4, event: 'flow', end: 9 },
    { t: 8.6, event: 'discharge', end: 12.5 },
    { t: 12.2, event: 'highlight', target: 'cylinder-2', end: 14.2 },
    { t: 12.4, event: 'label', target: 'cylinder-2', text: 'Agente limpio', end: 14.2 },
    { t: 14.6, event: 'celebrate', target: 'person-1' },
  ],
};

const SAMPLES: Record<ExplainerWorld, Explainer3D> = {
  datacenter: DATACENTER_SAMPLE,
  office: {
    world: 'office',
    shots: [{ t: 0, shot: 'establish' }, { t: 2.2, shot: 'wide', target: 'person-2' }, { t: 5.4, shot: 'detail', target: 'whiteboard' }, { t: 7.4, shot: 'establish' }],
    events: [
      { t: 1.2, event: 'walk', target: 'person-2', to: 'whiteboard' },
      { t: 4.6, event: 'point', target: 'person-2', to: 'whiteboard', end: 7.6 },
      { t: 5.6, event: 'label', target: 'whiteboard', text: 'Plan del equipo', end: 7.8 },
      { t: 3, event: 'talk', target: 'person-1', end: 6 },
      { t: 7.6, event: 'celebrate', target: 'person-3' },
    ],
  },
  factory: {
    world: 'factory',
    shots: [{ t: 0, shot: 'establish' }, { t: 2, shot: 'detail', target: 'robot' }, { t: 4.4, shot: 'wide', target: 'machine-2' }, { t: 7, shot: 'establish' }],
    events: [
      { t: 0, event: 'flow', target: 'conveyor' },
      { t: 2.4, event: 'highlight', target: 'robot', end: 4.2 },
      { t: 2.6, event: 'label', target: 'robot', text: 'Automatización', end: 4.4 },
      { t: 4.6, event: 'point', target: 'person-1', to: 'machine-2', end: 7 },
    ],
  },
  lab: {
    world: 'lab',
    shots: [{ t: 0, shot: 'establish' }, { t: 2, shot: 'detail', target: 'flask-2' }, { t: 4.6, shot: 'detail', target: 'microscope' }, { t: 7, shot: 'establish' }],
    events: [
      { t: 2.2, event: 'highlight', target: 'flask-2', end: 4.4 },
      { t: 2.4, event: 'label', target: 'flask-2', text: 'Muestra', end: 4.4 },
      { t: 1, event: 'walk', target: 'person-2', to: 'microscope' },
      { t: 5, event: 'talk', target: 'person-2', end: 7.4 },
    ],
  },
  home: {
    world: 'home',
    shots: [{ t: 0, shot: 'establish' }, { t: 2, shot: 'detail', target: 'kitchen' }, { t: 4.6, shot: 'detail', target: 'detector-1' }, { t: 6.6, shot: 'establish' }],
    events: [
      { t: 2.4, event: 'smoke', target: 'kitchen', end: 6.4 },
      { t: 4.8, event: 'highlight', target: 'detector-1', end: 6.4 },
      { t: 5, event: 'alarm', end: 7 },
      { t: 6.8, event: 'walk', target: 'person-1', to: 'kitchen' },
    ],
  },
  store: {
    world: 'store',
    shots: [{ t: 0, shot: 'establish' }, { t: 2.2, shot: 'wide', target: 'person-2' }, { t: 5.2, shot: 'detail', target: 'counter' }, { t: 7.4, shot: 'establish' }],
    events: [
      { t: 1, event: 'walk', target: 'person-2', to: 'shelf-2' },
      { t: 4.2, event: 'walk', target: 'person-2', to: 'counter' },
      { t: 5.6, event: 'label', target: 'counter', text: 'Pago rápido', end: 7.6 },
      { t: 6.4, event: 'wave', target: 'person-1', end: 8 },
    ],
  },
  city: {
    world: 'city',
    shots: [{ t: 0, shot: 'establish' }, { t: 2.4, shot: 'detail', target: 'solar' }, { t: 4.8, shot: 'wide', target: 'turbine-1' }, { t: 7.2, shot: 'establish' }],
    events: [
      { t: 2.6, event: 'highlight', target: 'solar', end: 4.6 },
      { t: 2.8, event: 'label', target: 'solar', text: 'Energía limpia', end: 4.6 },
      { t: 5, event: 'label', target: 'turbine-1', text: 'Viento', end: 7 },
    ],
  },
  stage: {
    world: 'stage',
    shots: [{ t: 0, shot: 'establish' }, { t: 2.6, shot: 'orbit', target: 'chart' }, { t: 6, shot: 'establish' }],
    events: [
      { t: 0.4, event: 'grow', target: 'chart', end: 2.4 },
      { t: 2.8, event: 'label', target: 'chart', text: '+40% en ventas', end: 5.8 },
      { t: 1.6, event: 'appear', target: 'coins' },
      { t: 1.8, event: 'spin', target: 'coins' },
      { t: 3.2, event: 'point', target: 'person-1', to: 'chart', end: 6 },
      { t: 6.2, event: 'celebrate', target: 'person-1' },
    ],
  },
};

/** A sample scene for a world (the fire-suppression story in the data center, 16 s; 8 s elsewhere). */
export function sampleExplainer3D(world: ExplainerWorld = 'datacenter'): Explainer3D {
  const sample = SAMPLES[world] ?? DATACENTER_SAMPLE;
  return { ...sample, shots: sample.shots.map((key) => ({ ...key })), events: sample.events.map((key) => ({ ...key })) };
}

/** Seconds a world's sample lasts. */
export const sampleLength = (world: ExplainerWorld) => (world === 'datacenter' ? 16 : 8.5);

// ----- beats of one film -----

/** What stays after a beat ends: where people walked, what appeared or grew. */
const CARRIED: ReadonlySet<ExplainerEvent> = new Set(['walk', 'appear', 'grow']);
/** What keeps going when the next beat says it again from its start (no fade at the cut). */
const CONTINUOUS: ReadonlySet<ExplainerEvent> = new Set(['smoke', 'fire', 'spark', 'alarm', 'discharge', 'flow', 'spin']);

/** Converts a beat scene written with times as fractions (0–1) of the beat to seconds. */
export function explainerFractionsToSeconds(input: Partial<Explainer3D>, length: number): Partial<Explainer3D> {
  const at = (value: unknown) => Math.round(Math.min(1, Math.max(0, Number(value) || 0)) * length * 1000) / 1000;
  return {
    ...input,
    shots: (Array.isArray(input.shots) ? input.shots : []).map((key) => ({ ...key, t: at(key.t) })),
    events: (Array.isArray(input.events) ? input.events : []).map((key) => ({ ...key, t: at(key.t), ...(key.end !== undefined ? { end: at(key.end) } : {}) })),
  };
}

/**
 * The next beat of the same world as one film: the camera travels from where the previous beat
 * left it, what people walked to and what appeared stays, and what the new beat says again from
 * its start (smoke, fire, alarm, the discharge) goes on without starting over.
 */
export function continueExplainer(previous: Explainer3D, previousLength: number, next: Explainer3D): Explainer3D {
  if (previous.world !== next.world) {
    return next;
  }
  const shift = (key: ExplainerEventKey): ExplainerEventKey => ({ ...key, t: key.t - previousLength, ...(key.end !== undefined ? { end: key.end - previousLength } : {}) });
  const carried = previous.events.filter((key) => CARRIED.has(key.event)).map(shift);
  const events = next.events.map((key) => {
    if (!CONTINUOUS.has(key.event) || key.t > 0.5) {
      return key;
    }
    const running = previous.events.find((entry) => entry.event === key.event && entry.target === key.target && (entry.end === undefined || entry.end >= previousLength - 0.05));
    return running ? { ...key, t: running.t - previousLength } : key;
  });
  const last = [...previous.shots].sort((a, b) => a.t - b.t).at(-1);
  const first = [...next.shots].sort((a, b) => a.t - b.t)[0];
  const shots = last && !first?.cut ? [{ ...last, t: last.t - previousLength }, ...next.shots] : next.shots;
  return { ...next, ...(previous.accent && !next.accent ? { accent: previous.accent } : {}), shots, events: [...carried, ...events] };
}

// ----- cleaning what an AI wrote -----

const clampTime = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0);

/** Cleans an explainer scene written by an AI: known worlds, shots, events and object ids only. */
export function normalizeExplainer3D(input: Partial<Explainer3D> | undefined): Explainer3D {
  const world: ExplainerWorld = EXPLAINER_WORLDS.some((entry) => entry.value === input?.world) ? (input!.world as ExplainerWorld) : 'datacenter';
  const ids = new Set(explainerObjects(world).map((object) => object.id));
  const known = (id: unknown): id is string => typeof id === 'string' && ids.has(id);
  const shots = (Array.isArray(input?.shots) ? input!.shots : [])
    .filter((key) => EXPLAINER_SHOTS.includes(key?.shot))
    .map((key) => ({ t: clampTime(key.t), shot: key.shot, ...(known(key.target) ? { target: key.target } : {}), ...(key.cut ? { cut: true } : {}) }));
  const events = (Array.isArray(input?.events) ? input!.events : [])
    .filter((key) => EXPLAINER_EVENTS.includes(key?.event))
    .map((key) => ({
      t: clampTime(key.t),
      event: key.event,
      ...(known(key.target) ? { target: key.target } : {}),
      ...(known(key.to) ? { to: key.to } : {}),
      ...(typeof key.text === 'string' && key.text.trim() ? { text: key.text.trim().slice(0, 48) } : {}),
      ...(typeof key.end === 'number' ? { end: Math.max(clampTime(key.t), key.end) } : {}),
    }))
    .filter((key) => (PERSON_EVENTS.has(key.event) ? explainerObject(world, key.target)?.kind === 'person' : true))
    .filter((key) => (key.event === 'label' ? Boolean(key.text && key.target) : true));
  return { world, ...(typeof input?.accent === 'string' ? { accent: input.accent } : {}), shots: shots.length ? shots : [{ t: 0, shot: 'establish' }], events };
}
