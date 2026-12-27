import { t } from '../../../../i18n';
/**
 * 3D story scenes ("2D characters in a 3D world"): a scene is plain data an AI can write (world,
 * light, props, characters with moves and faces, camera keys). The engine draws it with three.js
 * the same way in preview and export. Everything here is pure: positions, faces and camera at a
 * time, so it can be tested without WebGL. Units are meters; y is up, the ground is y = 0.
 */

export type Scene3DWorld = 'town' | 'park' | 'room' | 'empty';
export type Scene3DLight = 'day' | 'golden' | 'night';
/** How the rendered world looks: cartoon (default), 8-bit pixels or black-and-white noir. */
export type Scene3DStyle = 'toon' | 'pixel' | 'noir';
export type Scene3DFace =
  | 'neutral'
  | 'happy'
  | 'laugh'
  | 'surprised'
  | 'worried'
  | 'angry'
  | 'sad'
  | 'thinking'
  | 'smug'
  | 'scared'
  | 'talking'
  | 'sleepy';
export type Scene3DHat = 'none' | 'top' | 'cap' | 'helmet' | 'bun';
export type Scene3DPropType =
  | 'house'
  | 'tree'
  | 'lamp'
  | 'crate'
  | 'rock'
  | 'bench'
  | 'fence'
  | 'tower'
  | 'table'
  | 'sign'
  | 'bridge'
  | 'boat'
  | 'car';
export type Vec3 = [number, number, number];

export interface Scene3DMove {
  /** Seconds from the scene start when the character arrives here. */
  t: number;
  x: number;
  z: number;
}

export interface Scene3DFaceKey {
  t: number;
  face: Scene3DFace;
}

export interface Scene3DCharacter {
  id: string;
  x: number;
  z: number;
  /** Shirt color. */
  color?: string;
  skin?: string;
  hair?: string;
  hat?: Scene3DHat;
  /** Meters (default 1.7; a child ~1.2). */
  height?: number;
  face?: Scene3DFace;
  /** Walks: the character moves in a straight line between keys (from x/z at t = 0). */
  moves?: Scene3DMove[];
  /** Expression changes over time. */
  faces?: Scene3DFaceKey[];
  /** Appears at / leaves at, seconds. */
  start?: number;
  end?: number;
}

export interface Scene3DProp {
  type: Scene3DPropType;
  x: number;
  z: number;
  /** Degrees around the vertical axis. */
  rotation?: number;
  color?: string;
  scale?: number;
  /** Signs: the text painted on them. */
  text?: string;
}

export interface Scene3DCameraKey {
  t: number;
  position: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees (default 45). */
  fov?: number;
  /** Tilt in degrees (dutch angle). */
  roll?: number;
  /** Jump here instead of gliding from the previous key. */
  cut?: boolean;
}

export interface Scene3D {
  world: Scene3DWorld;
  light: Scene3DLight;
  style?: Scene3DStyle;
  /** Varies the generated layout (houses, trees). */
  seed?: number;
  props?: Scene3DProp[];
  characters: Scene3DCharacter[];
  camera: Scene3DCameraKey[];
  /** White flashes (seconds), e.g. right after the hook. */
  flashes?: number[];
  /** Impact shakes (seconds). */
  shakes?: number[];
}

export const SCENE3D_WORLDS: Array<{ value: Scene3DWorld; label: string }> = [
  { value: 'town', label: t('Pueblo') },
  { value: 'park', label: t('Parque') },
  { value: 'room', label: t('Habitacion') },
  { value: 'empty', label: t('Vacio') },
];
export const SCENE3D_LIGHTS: Scene3DLight[] = ['day', 'golden', 'night'];
export const SCENE3D_STYLES: Array<{ value: Scene3DStyle; label: string }> = [
  { value: 'toon', label: t('Caricatura') },
  { value: 'pixel', label: '8-bit' },
  { value: 'noir', label: t('Noir (blanco y negro)') },
];
export const SCENE3D_LIGHT_LABELS: Record<Scene3DLight, string> = { day: 'Dia', golden: 'Atardecer', night: 'Noche' };

/** Pixels per block of the 8-bit look, for a frame of `width` pixels (about 200 blocks across). */
export function pixelBlock(width: number) {
  return Math.max(2, Math.round(width / 200));
}
export const SCENE3D_FACES: Scene3DFace[] = [
  'neutral',
  'happy',
  'laugh',
  'surprised',
  'worried',
  'angry',
  'sad',
  'thinking',
  'smug',
  'scared',
  'talking',
  'sleepy',
];
export const SCENE3D_HATS: Scene3DHat[] = ['none', 'top', 'cap', 'helmet', 'bun'];
export const SCENE3D_PROPS: Scene3DPropType[] = [
  'house',
  'tree',
  'lamp',
  'crate',
  'rock',
  'bench',
  'fence',
  'tower',
  'table',
  'sign',
  'bridge',
  'boat',
  'car',
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** Ease with zero speed at both ends (camera glides). */
export const smootherstep = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixVec = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Seeded random numbers (same scene, same layout). */
export function seededRandom(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CameraState {
  position: Vec3;
  target: Vec3;
  fov: number;
  roll: number;
}

/** Seconds a hold keeps creeping in (push-in) after the camera stops. */
const CREEP_PER_SECOND = 0.06;
const SHAKE_SECONDS = 0.25;

/**
 * Camera at a time: glides between keys with smootherstep (or jumps on `cut`), keeps creeping
 * towards the target while it holds, and shakes briefly on impacts.
 */
export function cameraAt(scene: Scene3D, time: number): CameraState {
  const keys = [...scene.camera].sort((a, b) => a.t - b.t);
  if (keys.length === 0) {
    return { position: [0, 1.6, 8], target: [0, 1.2, 0], fov: 45, roll: 0 };
  }
  let index = keys.findIndex((key) => key.t > time);
  if (index === -1) {
    index = keys.length;
  }
  const previous = keys[Math.max(0, index - 1)];
  const next = keys[index];
  let position = previous.position;
  let target = previous.target;
  let fov = previous.fov ?? 45;
  let roll = previous.roll ?? 0;
  let holdSince = previous.t;
  if (next && index > 0 && !next.cut) {
    const span = Math.max(0.001, next.t - previous.t);
    const k = smootherstep((time - previous.t) / span);
    position = mixVec(previous.position, next.position, k);
    target = mixVec(previous.target, next.target, k);
    fov = mix(previous.fov ?? 45, next.fov ?? 45, k);
    roll = mix(previous.roll ?? 0, next.roll ?? 0, k);
    holdSince = Number.POSITIVE_INFINITY;
  } else if (index === 0) {
    holdSince = 0;
  }
  // Holds never freeze: a slow push-in toward the target.
  if (Number.isFinite(holdSince)) {
    const creep = Math.min(0.25, Math.max(0, time - holdSince) * CREEP_PER_SECOND);
    position = mixVec(position, target, creep);
  }
  const shake = (scene.shakes ?? []).reduce((sum, at) => {
    const local = time - at;
    if (local < 0 || local > SHAKE_SECONDS) {
      return sum;
    }
    return sum + Math.sin(local * 70) * (1 - local / SHAKE_SECONDS);
  }, 0);
  if (shake !== 0) {
    position = [position[0] + shake * 0.06, position[1] + shake * 0.04, position[2]];
    roll += shake * 2.5;
  }
  return { position, target, fov: clamp(fov, 10, 100), roll };
}

export interface CharacterState {
  visible: boolean;
  x: number;
  z: number;
  face: Scene3DFace;
  walking: boolean;
  /** Walk cycle 0..1 while walking. */
  phase: number;
  /** -1 (going left on screen) .. 1; 0 when standing. */
  heading: number;
}

/** Position, face and walk state of a character at a time. */
export function characterAt(character: Scene3DCharacter, time: number): CharacterState {
  const visible = time >= (character.start ?? 0) && time < (character.end ?? Number.POSITIVE_INFINITY);
  const path: Scene3DMove[] = [
    { t: 0, x: character.x, z: character.z },
    ...[...(character.moves ?? [])].sort((a, b) => a.t - b.t),
  ];
  let x = path[0].x;
  let z = path[0].z;
  let walking = false;
  let heading = 0;
  for (let i = 1; i < path.length; i += 1) {
    const from = path[i - 1];
    const to = path[i];
    if (time >= to.t) {
      x = to.x;
      z = to.z;
      continue;
    }
    // Walking leaves when the previous key is reached and arrives at `to.t`.
    const span = Math.max(0.001, to.t - from.t);
    const k = clamp((time - from.t) / span, 0, 1);
    x = mix(from.x, to.x, k);
    z = mix(from.z, to.z, k);
    walking = k > 0 && k < 1 && Math.hypot(to.x - from.x, to.z - from.z) > 0.05;
    heading = Math.sign(to.x - from.x);
    break;
  }
  const faces = [...(character.faces ?? [])].sort((a, b) => a.t - b.t);
  const face = faces.filter((key) => key.t <= time).at(-1)?.face ?? character.face ?? 'neutral';
  // About 1.8 steps per second.
  const phase = walking ? (time * 0.9) % 1 : 0;
  return { visible, x, z, face, walking, phase, heading };
}

/** White flash strength (0..1): 4 frames at 30 fps, fading out. */
export function flashAt(scene: Scene3D, time: number) {
  return (scene.flashes ?? []).reduce((max, at) => {
    const local = time - at;
    return local >= 0 && local < 0.14 ? Math.max(max, 1 - local / 0.14) : max;
  }, 0);
}

/** A stable cache key for a scene (the world is rebuilt only when it changes). */
export function sceneWorldKey(scene: Scene3D) {
  return JSON.stringify([scene.world, scene.light, scene.seed ?? 1, scene.props ?? []]);
}

/** A small ready-made scene: two characters meet in a town, the camera glides and pushes in. */
export function sampleScene3D(portrait: boolean): Scene3D {
  const back = portrait ? 11.5 : 7;
  const close = portrait ? 5.6 : 3.9;
  return {
    world: 'town',
    light: 'day',
    seed: 7,
    props: [
      { type: 'lamp', x: -2.2, z: 1 },
      { type: 'bench', x: 2.4, z: 0.6, rotation: -10 },
      { type: 'crate', x: -3, z: -0.8, color: '#b7793f' },
      { type: 'sign', x: 3.4, z: -1.2, text: 'PLAZA' },
    ],
    characters: [
      {
        id: 'ana',
        x: -4,
        z: 0.4,
        color: '#e85d75',
        hair: '#3b2416',
        hat: 'bun',
        face: 'happy',
        moves: [{ t: 2.2, x: -0.8, z: 0.4 }],
        faces: [
          { t: 2.3, face: 'talking' },
          { t: 3.6, face: 'surprised' },
        ],
      },
      {
        id: 'leo',
        x: 1.2,
        z: 0.2,
        color: '#3b82f6',
        hair: '#1f2937',
        hat: 'cap',
        face: 'thinking',
        faces: [
          { t: 2.4, face: 'surprised' },
          { t: 3.4, face: 'laugh' },
        ],
      },
    ],
    camera: [
      { t: 0, position: [0, 4, back + 9], target: [0, 2.8, 0], fov: 44 },
      { t: 2.2, position: [0.2, 1.7, back], target: [0.1, 1.15, 0.3], fov: 40 },
      { t: 3.4, position: [0.5, 1.45, close], target: [0.1, 1.2, 0.3], fov: 36, roll: 4, cut: true },
    ],
    flashes: [3.38],
  };
}

const num = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, parsed));
};
const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;
const color = (value: unknown) =>
  typeof value === 'string' && /^#[0-9a-f]{3,8}$|^[a-z]+$|^(rgb|hsl)a?\([^)]*\)$/i.test(value.trim())
    ? value.trim()
    : undefined;
const vec = (value: unknown, fallback: Vec3): Vec3 =>
  Array.isArray(value) && value.length === 3
    ? [
        num(value[0], fallback[0], -500, 500),
        num(value[1], fallback[1], -50, 300),
        num(value[2], fallback[2], -500, 500),
      ]
    : fallback;
const times = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0).slice(0, 40)
    : undefined;

const LIMIT = { props: 80, characters: 8, keys: 40 };

/**
 * A safe scene from untrusted data (AI tools, pasted JSON): unknown values fall back to defaults,
 * numbers are clamped, lists are capped; a scene without camera keys gets a default wide shot.
 */
export function normalizeScene3D(raw: unknown): Scene3D {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const props = (Array.isArray(input.props) ? input.props : [])
    .slice(0, LIMIT.props)
    .flatMap((entry): Scene3DProp[] => {
      const prop = (entry ?? {}) as Record<string, unknown>;
      if (!SCENE3D_PROPS.includes(prop.type as Scene3DPropType)) {
        return [];
      }
      return [
        {
          type: prop.type as Scene3DPropType,
          x: num(prop.x, 0, -200, 200),
          z: num(prop.z, 0, -200, 200),
          ...(prop.rotation !== undefined && { rotation: num(prop.rotation, 0, -360, 360) }),
          ...(color(prop.color) && { color: color(prop.color) }),
          ...(prop.scale !== undefined && { scale: num(prop.scale, 1, 0.1, 10) }),
          ...(typeof prop.text === 'string' && { text: prop.text.slice(0, 12) }),
        },
      ];
    });
  const seen = new Set<string>();
  const characters = (Array.isArray(input.characters) ? input.characters : [])
    .slice(0, LIMIT.characters)
    .map((entry, index): Scene3DCharacter => {
      const character = (entry ?? {}) as Record<string, unknown>;
      let id =
        typeof character.id === 'string' && character.id.trim() ? character.id.trim().slice(0, 24) : `p${index + 1}`;
      while (seen.has(id)) {
        id = `${id}-${index + 1}`;
      }
      seen.add(id);
      const moves = (Array.isArray(character.moves) ? character.moves : []).slice(0, LIMIT.keys).map((move) => {
        const m = (move ?? {}) as Record<string, unknown>;
        return { t: num(m.t, 0, 0, 3600), x: num(m.x, 0, -200, 200), z: num(m.z, 0, -200, 200) };
      });
      const faces = (Array.isArray(character.faces) ? character.faces : []).slice(0, LIMIT.keys).flatMap((key) => {
        const k = (key ?? {}) as Record<string, unknown>;
        return SCENE3D_FACES.includes(k.face as Scene3DFace)
          ? [{ t: num(k.t, 0, 0, 3600), face: k.face as Scene3DFace }]
          : [];
      });
      return {
        id,
        x: num(character.x, 0, -200, 200),
        z: num(character.z, 0, -200, 200),
        ...(color(character.color) && { color: color(character.color) }),
        ...(color(character.skin) && { skin: color(character.skin) }),
        ...(color(character.hair) && { hair: color(character.hair) }),
        ...(character.hat !== undefined && { hat: pick(character.hat, SCENE3D_HATS, 'none') }),
        ...(character.height !== undefined && { height: num(character.height, 1.7, 0.5, 4) }),
        ...(character.face !== undefined && { face: pick(character.face, SCENE3D_FACES, 'neutral') }),
        ...(moves.length > 0 && { moves }),
        ...(faces.length > 0 && { faces }),
        ...(character.start !== undefined && { start: num(character.start, 0, 0, 3600) }),
        ...(character.end !== undefined && { end: num(character.end, 3600, 0, 3600) }),
      };
    });
  const camera = (Array.isArray(input.camera) ? input.camera : [])
    .slice(0, LIMIT.keys)
    .map((entry): Scene3DCameraKey => {
      const key = (entry ?? {}) as Record<string, unknown>;
      return {
        t: num(key.t, 0, 0, 3600),
        position: vec(key.position, [0, 5, 12]),
        target: vec(key.target, [0, 1, 0]),
        ...(key.fov !== undefined && { fov: num(key.fov, 45, 10, 100) }),
        ...(key.roll !== undefined && { roll: num(key.roll, 0, -45, 45) }),
        ...(key.cut === true && { cut: true }),
      };
    });
  if (camera.length === 0) {
    camera.push({ t: 0, position: [0, 5, 12], target: [0, 1, 0] });
  }
  const flashes = times(input.flashes);
  const shakes = times(input.shakes);
  return {
    world: pick(
      input.world,
      SCENE3D_WORLDS.map((world) => world.value),
      'town',
    ),
    light: pick(input.light, SCENE3D_LIGHTS, 'day'),
    ...(SCENE3D_STYLES.some((style) => style.value === input.style && style.value !== 'toon') && { style: input.style as Scene3DStyle }),
    ...(input.seed !== undefined && { seed: Math.round(num(input.seed, 1, 1, 1_000_000)) }),
    props,
    characters,
    camera,
    ...(flashes?.length && { flashes }),
    ...(shakes?.length && { shakes }),
  };
}
