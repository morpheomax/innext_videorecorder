/**
 * "Studio" renderer for 3D explainer scenes: an isometric diorama lit like a product render.
 * Physically based materials with a soft studio environment for reflections, three lights with
 * soft shadows, bloom on lights and screens, ACES tone mapping, particle effects (smoke, fire,
 * sparks, a gas discharge that fills the room), people who walk and gesture, and callout labels
 * drawn on top. Every frame is a pure function of the scene and the time, so preview and export
 * match. Loaded on demand with three.js (see runtime.ts).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  activeEvents,
  actorAt,
  appearScale,
  explainerCameraAt,
  gasLevel,
  growLevel,
  objectCenter,
  sceneObject,
  sceneObjects,
  worldLayout,
  type Explainer3D,
  type ExplainerEventKey,
  type ExplainerObject,
} from '../../../features/editor/model/motion/explainer3d';
import { MOUNTED_KINDS, STAGE_PEDESTAL } from '../../../features/editor/model/motion/explainer-worlds';
import { backdrop, canvasTexture, floorTexture, panelScreen, pipe, puffTexture, rackFront, signTexture, skyTexture, sparkTexture, standard } from './studio-kit';
import { buildObject, type Built, type Kit } from './studio-objects';
import { posePerson } from './studio-people';

// ----- shared renderer, composer and environment -----

let renderer: THREE.WebGLRenderer | null = null;
let composer: EffectComposer | null = null;
let renderPass: RenderPass | null = null;
let environment: THREE.Texture | null = null;
const camera = new THREE.PerspectiveCamera(24, 9 / 16, 0.1, 400);

function getRenderer() {
  if (!renderer) {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, alpha: false });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const target = new THREE.WebGLRenderTarget(16, 16, { samples: 4, type: THREE.HalfFloatType });
    composer = new EffectComposer(renderer, target);
    renderPass = new RenderPass(new THREE.Scene(), camera);
    composer.addPass(renderPass);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(16, 16), 0.4, 0.35, 1.6));
    composer.addPass(new OutputPass());
  }
  return renderer;
}

// ----- world -----

interface ObjectEntry extends Built {
  spec: ExplainerObject;
  /** Accent halo shown when highlighted. */
  halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

interface Puff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
}

interface StudioWorld {
  scene: THREE.Scene;
  objects: Map<string, ObjectEntry>;
  smoke: Puff[];
  fire: Puff[];
  sparks: Puff[];
  jets: Puff[];
  pulses: THREE.Mesh[];
  /** Pipe route from the cylinders to the last nozzle (for flow pulses). */
  route: THREE.Vector3[];
  gas: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial> | null;
  strobeLight: THREE.PointLight;
  fireLight: THREE.PointLight;
  screens: { normal: THREE.Texture; alarm: THREE.Texture };
}

/** Halo ring for highlights: on the floor around floor objects, a ring around mounted ones. */
function halo(object: ExplainerObject, color: string) {
  const radius = Math.max(object.size[0], object.size[2]) * 0.85 + 0.12;
  const onFloor = !MOUNTED_KINDS.has(object.kind);
  const geometry = onFloor ? new THREE.RingGeometry(radius, radius + Math.max(0.07, radius * 0.05), 64) : new THREE.TorusGeometry(radius * 0.9, 0.025, 12, 64);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  if (onFloor) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(object.position[0], object.position[1] + 0.012, object.position[2]);
  } else {
    const center = objectCenter(object);
    mesh.position.set(center[0], center[1], center[2] + (['panel', 'strobe', 'door', 'whiteboard', 'window'].includes(object.kind) ? 0.16 : 0));
    if (object.kind === 'detector' || object.kind === 'nozzle') {
      mesh.rotation.x = Math.PI / 2;
    }
    if (object.rotation === 90) {
      mesh.rotation.y = Math.PI / 2;
      mesh.position.set(center[0] + 0.16, center[1], center[2]);
    }
  }
  return mesh;
}

function puffs(scene: THREE.Scene, texture: THREE.Texture, count: number, color: string, additive: boolean): Puff[] {
  return Array.from({ length: count }, () => {
    const material = new THREE.SpriteMaterial({ map: texture, color, transparent: true, opacity: 0, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !additive });
    const sprite = new THREE.Sprite(material);
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, material };
  });
}

/** Room look per world: backdrop gradient and wall trim. */
const BACKDROPS: Record<string, [string, string, string]> = {
  home: ['#1f1712', '#3a2c22', '#17110d'],
  store: ['#14141f', '#262338', '#0f0e18'],
  city: ['#9fd0f5', '#d4ecfb', '#eef7fd'],
  stage: ['#0f172a', '#1e2a44', '#0b1222'],
};

function buildRoom(scene: THREE.Scene, spec: Explainer3D) {
  const layout = worldLayout(spec.world);
  const { room } = layout;
  const width = room.x1 - room.x0;
  const depth = room.z1 - room.z0;
  if (spec.world === 'stage') {
    // A seamless studio floor with a pedestal in the middle.
    const spot = canvasTexture(256, 256, (ctx) => {
      const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      gradient.addColorStop(0, '#f1f5f9');
      gradient.addColorStop(0.55, '#cbd5e1');
      gradient.addColorStop(1, '#64748b');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
    });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(7, 7.2, 0.4, 96), [standard('#334155', 0.6), standard('#ffffff', 0.5, 0, { map: spot }), standard('#1e293b', 0.8)]);
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    scene.add(floor);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(STAGE_PEDESTAL.radius, STAGE_PEDESTAL.radius + 0.06, STAGE_PEDESTAL.height, 64), standard('#ffffff', 0.35, 0.05));
    pedestal.position.y = STAGE_PEDESTAL.height / 2;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    scene.add(pedestal);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(STAGE_PEDESTAL.radius + 0.04, 0.02, 8, 96), new THREE.MeshBasicMaterial({ color: spec.accent ?? '#fbbf24', toneMapped: false }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = STAGE_PEDESTAL.height;
    scene.add(rim);
    return;
  }
  const top = standard('#ffffff', layout.floor === 'polished' ? 0.25 : 0.62, 0, { map: floorTexture(layout.floor, [width / 2, depth / 2]) });
  const edge = standard(layout.floor === 'city' ? '#6b4f36' : '#2b3445', 0.75);
  const slab = new THREE.Mesh(new RoundedBoxGeometry(width + 0.4, layout.walls ? 0.5 : 0.8, depth + 0.4, 2, 0.08), [edge, edge, top, standard('#1d2431', 0.8), edge, edge]);
  slab.position.set((room.x0 + room.x1) / 2, layout.walls ? -0.25 : -0.4, (room.z0 + room.z1) / 2);
  slab.receiveShadow = true;
  scene.add(slab);
  if (!layout.walls) {
    return;
  }
  const wall = standard(layout.wallColor, 0.85);
  const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, room.height, 0.25), wall);
  back.position.set((room.x0 + room.x1) / 2, room.height / 2, room.z0 - 0.08);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.25, room.height, depth + 0.4), wall);
  left.position.set(room.x0 - 0.08, room.height / 2, (room.z0 + room.z1) / 2);
  [back, left].forEach((mesh) => {
    mesh.receiveShadow = true;
    scene.add(mesh);
  });
  const trim = standard('#c7ced9', 0.6);
  const capBack = new THREE.Mesh(new THREE.BoxGeometry(width + 0.45, 0.08, 0.3), trim);
  capBack.position.set(back.position.x, room.height, back.position.z);
  const capLeft = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, depth + 0.45), trim);
  capLeft.position.set(left.position.x, room.height, left.position.z);
  scene.add(capBack, capLeft);
  const base = standard('#9aa3b1', 0.6);
  const skirtBack = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.1, 0.04), base);
  skirtBack.position.set(back.position.x, 0.05, room.z0 + 0.06);
  const skirtLeft = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, depth + 0.4), base);
  skirtLeft.position.set(room.x0 + 0.06, 0.05, left.position.z);
  scene.add(skirtBack, skirtLeft);
}

/** Pipe network: cylinders → riser → main along the nozzles' aisle. Returns its route. */
function buildPipes(scene: THREE.Scene, spec: Explainer3D, objects: ExplainerObject[]) {
  const nozzles = objects.filter((object) => object.kind === 'nozzle');
  if (nozzles.length === 0) {
    return [];
  }
  const { room } = worldLayout(spec.world);
  const pipeY = room.height - 0.45;
  const aisleZ = nozzles[0].position[2];
  const xs = nozzles.map((object) => object.position[0]);
  const material = standard('#c81e1e', 0.35, 0.2);
  const cylinders = objects.filter((object) => object.kind === 'cylinder');
  const route: THREE.Vector3[] = [];
  if (cylinders.length) {
    const cx = cylinders[0].position[0];
    const zs = cylinders.map((object) => object.position[2]);
    const riserZ = Math.max(...zs) + 0.3;
    scene.add(pipe(new THREE.Vector3(cx, 1.98, Math.min(...zs) - 0.3), new THREE.Vector3(cx, 1.98, riserZ), 0.05, material));
    route.push(new THREE.Vector3(cx, 1.98, riserZ), new THREE.Vector3(cx, pipeY, riserZ), new THREE.Vector3(cx, pipeY, aisleZ));
  } else {
    route.push(new THREE.Vector3(Math.min(...xs) - 1, pipeY, aisleZ));
  }
  route.push(new THREE.Vector3(Math.max(...xs) + 0.8, pipeY, aisleZ));
  for (let i = 0; i < route.length - 1; i += 1) {
    scene.add(pipe(route[i], route[i + 1], 0.06, material));
  }
  const hanger = standard('#b8c0cc', 0.25, 1);
  for (let x = Math.min(...xs) - 0.5; x <= Math.max(...xs) + 0.5; x += 2.5) {
    scene.add(pipe(new THREE.Vector3(x, pipeY, aisleZ), new THREE.Vector3(x, room.height - 0.05, aisleZ), 0.012, hanger));
  }
  if (spec.world === 'datacenter') {
    scene.add(pipe(new THREE.Vector3(room.x0 + 0.1, 3.95, aisleZ), new THREE.Vector3(4, 3.95, aisleZ), 0.03, standard('#cbd2dc', 0.5, 0.4)));
  }
  return route;
}

function buildWorld(spec: Explainer3D): StudioWorld {
  const layout = worldLayout(spec.world);
  const scene = new THREE.Scene();
  scene.background = backdrop(...(BACKDROPS[spec.world] ?? ['#0b1120', '#16223a', '#0a0f1c']));
  scene.environment = environment;
  scene.environmentIntensity = layout.walls ? 0.35 : 0.5;

  // Lights: a warm key with soft shadows, a cool fill and a rim from behind.
  const open = !layout.walls;
  scene.add(new THREE.HemisphereLight('#dbe7ff', '#3b3328', open ? 0.55 : 0.35));
  const key = new THREE.DirectionalLight('#fff4e6', open ? 1.9 : 1.7);
  const span = Math.max(layout.room.x1 - layout.room.x0, layout.room.z1 - layout.room.z0) * 0.75;
  key.position.set(span * 0.75, span * 1.2, span * 0.65);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -span;
  key.shadow.camera.right = span;
  key.shadow.camera.top = span;
  key.shadow.camera.bottom = -span;
  key.shadow.camera.far = span * 4;
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const fill = new THREE.DirectionalLight('#9ec5ff', 0.45);
  fill.position.set(-10, 6, 6);
  scene.add(fill);
  const rim = new THREE.DirectionalLight('#7aa2ff', 0.6);
  rim.position.set(-4, 8, -12);
  scene.add(rim);

  buildRoom(scene, spec);
  const objectsInScene = sceneObjects(spec);
  const route = buildPipes(scene, spec, objectsInScene);

  const accent = spec.accent ?? '#fbbf24';
  const screens = { normal: panelScreen(false), alarm: panelScreen(true) };
  const kit: Kit = { rackFront: rackFront(), screens, exitSign: signTexture(spec.world === 'store' ? 'ENTRADA' : 'SALIDA', '#0f9d58'), sky: skyTexture(), accent };
  const objects = new Map<string, ObjectEntry>();
  objectsInScene.forEach((object, index) => {
    const built = buildObject(object, kit, index);
    built.group.position.set(...object.position);
    built.group.rotation.y = ((object.rotation ?? 0) * Math.PI) / 180;
    scene.add(built.group);
    const ring = halo(object, accent);
    scene.add(ring);
    objects.set(object.id, { ...built, spec: object, halo: ring });
  });

  let gas: StudioWorld['gas'] = null;
  if (layout.walls && objectsInScene.some((object) => object.kind === 'nozzle')) {
    const { room } = layout;
    gas = new THREE.Mesh(new THREE.BoxGeometry(room.x1 - room.x0 - 0.2, 1, room.z1 - room.z0 - 0.2), new THREE.MeshBasicMaterial({ color: '#e6eef8', transparent: true, opacity: 0, depthWrite: false }));
    gas.position.set((room.x0 + room.x1) / 2 + 0.05, 0.5, (room.z0 + room.z1) / 2 + 0.05);
    gas.visible = false;
    scene.add(gas);
  }
  const strobeLight = new THREE.PointLight('#ff2a2a', 0, 9, 1.6);
  const strobe = objects.get('strobe');
  if (strobe) {
    strobeLight.position.set(strobe.spec.position[0], strobe.spec.position[1], strobe.spec.position[2] + 0.5);
  }
  scene.add(strobeLight);
  const fireLight = new THREE.PointLight('#ff7a1a', 0, 6, 1.4);
  scene.add(fireLight);
  const pulseMaterial = new THREE.MeshBasicMaterial({ color: '#7dd3fc', toneMapped: false, transparent: true, opacity: 0 });
  const pulses = Array.from({ length: route.length ? 14 : 0 }, () => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), pulseMaterial.clone());
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });

  const puff = puffTexture();
  return {
    scene,
    objects,
    smoke: puffs(scene, puff, 90, '#3c424c', false),
    fire: puffs(scene, puff, 36, '#ff8a2a', true),
    sparks: puffs(scene, sparkTexture(), 60, '#ffd27a', true),
    jets: puffs(scene, puff, 120, '#eef4fb', false),
    pulses,
    route,
    gas,
    strobeLight,
    fireLight,
    screens,
  };
}

const worlds = new Map<string, StudioWorld>();

function disposeWorld(world: StudioWorld) {
  world.scene.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    materials.forEach((material) => {
      Object.values(material).forEach((value) => (value instanceof THREE.Texture ? value.dispose() : undefined));
      material.dispose();
    });
  });
}

function worldFor(spec: Explainer3D) {
  const key = JSON.stringify([spec.world, spec.accent ?? '', spec.world === 'stage' ? sceneObjects(spec).map((object) => object.id) : []]);
  let world = worlds.get(key);
  if (!world) {
    if (worlds.size >= 4) {
      const [oldest, stale] = worlds.entries().next().value as [string, StudioWorld];
      disposeWorld(stale);
      worlds.delete(oldest);
    }
    world = buildWorld(spec);
    worlds.set(key, world);
  }
  return world;
}

// ----- animation -----

/** Seeded 0..1 for particle i. */
const noise = (i: number, salt: number) => {
  const value = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function hide(pool: Puff[], from = 0) {
  for (let i = from; i < pool.length; i += 1) {
    pool[i].sprite.visible = false;
  }
}

/** Seconds an event of a kind has been running on a target by `time` (for steady motion). */
function runTime(spec: Explainer3D, kind: string, id: string, time: number) {
  return spec.events
    .filter((key) => key.event === kind && key.target === id)
    .reduce((sum, key) => sum + Math.max(0, Math.min(time, key.end ?? Infinity) - key.t), 0);
}

/** Where fire and sparks start on an object: on top of counters, at the front base of the rest. */
function fireAnchor(object: ExplainerObject) {
  const [x, y, z] = object.position;
  const facing = ((object.rotation ?? 0) * Math.PI) / 180;
  if (['kitchen', 'bench', 'desk', 'counter', 'table'].includes(object.kind)) {
    return { x: x + 0.4, y: y + object.size[1], z, facing: { x: 0, z: 0 } };
  }
  const reach = object.size[2] / 2 + 0.4;
  return { x: x + Math.sin(facing) * reach, y: y + 0.45, z: z + Math.cos(facing) * reach, facing: { x: Math.sin(facing), z: Math.cos(facing) } };
}

/** Rising smoke from the top of an object. */
function animateSmoke(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const events = activeEvents(spec, 'smoke', time, length);
  let used = 0;
  const life = 4.2;
  events.forEach(({ key, strength, age }) => {
    const object = world.objects.get(key.target ?? '');
    if (!object) {
      return;
    }
    const [x, y, z] = object.spec.position;
    const top = y + object.spec.size[1];
    const share = Math.floor(world.smoke.length / Math.max(1, events.length));
    for (let i = 0; i < share && used < world.smoke.length; i += 1, used += 1) {
      const born = (i / share) * life;
      if (age < born) {
        world.smoke[used].sprite.visible = false;
        continue;
      }
      const local = (age - born) % life;
      const k = local / life;
      const { sprite, material } = world.smoke[used];
      const swirl = Math.sin(local * 1.7 + i) * 0.18;
      sprite.position.set(x + (noise(i, 1) - 0.5) * 0.5 + swirl, top * 0.75 + local * 0.62, z + 0.35 + (noise(i, 2) - 0.5) * 0.5 + local * 0.08);
      const size = 0.35 + k * 1.5;
      sprite.scale.set(size, size, 1);
      material.opacity = strength * 0.42 * Math.min(1, local * 2.5) * (1 - k);
      material.rotation = noise(i, 3) * 6 + local * 0.3;
      sprite.visible = material.opacity > 0.01;
    }
  });
  hide(world.smoke, used);
}

/** Flickering flames and their light. */
function animateFire(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const events = activeEvents(spec, 'fire', time, length);
  let used = 0;
  let light = 0;
  events.forEach(({ key, strength }) => {
    const object = world.objects.get(key.target ?? '');
    if (!object) {
      return;
    }
    const anchor = fireAnchor(object.spec);
    world.fireLight.position.set(anchor.x + anchor.facing.x * 0.3, anchor.y + 0.5, anchor.z + anchor.facing.z * 0.3);
    light = Math.max(light, strength);
    const life = 0.9;
    const share = Math.floor(world.fire.length / Math.max(1, events.length));
    for (let i = 0; i < share && used < world.fire.length; i += 1, used += 1) {
      const local = (time + (i / share) * life) % life;
      const k = local / life;
      const { sprite, material } = world.fire[used];
      sprite.position.set(anchor.x + (noise(i, 4) - 0.5) * 0.4, anchor.y + local * 1.2, anchor.z + (noise(i, 5) - 0.5) * 0.12);
      const size = (0.42 - k * 0.3) * (0.7 + noise(i, 6) * 0.6);
      sprite.scale.set(size, size * 1.25, 1);
      material.color.set(k < 0.3 ? '#ffb347' : '#e8480c');
      material.opacity = strength * (1 - k) * 0.55;
      sprite.visible = material.opacity > 0.01;
    }
  });
  hide(world.fire, used);
  world.fireLight.intensity = light * (3 + Math.sin(time * 37) * 0.8 + Math.sin(time * 23) * 0.5);
}

/** Electric sparks bursting from an object (short bright streaks that fall). */
function animateSparks(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const events = activeEvents(spec, 'spark', time, length);
  let used = 0;
  events.forEach(({ key, strength }) => {
    const object = world.objects.get(key.target ?? '');
    if (!object) {
      return;
    }
    const anchor = fireAnchor(object.spec);
    const height = anchor.y + object.spec.size[1] * 0.3;
    const share = Math.floor(world.sparks.length / Math.max(1, events.length));
    for (let i = 0; i < share && used < world.sparks.length; i += 1, used += 1) {
      const life = 0.55;
      const burst = Math.floor((time + noise(i, 9) * 0.4) / 0.7);
      const local = (time + noise(i, 9) * 0.4) % 0.7;
      const { sprite, material } = world.sparks[used];
      if (local > life || noise(burst, i) < 0.35) {
        sprite.visible = false;
        continue;
      }
      const angle = noise(i + burst, 10) * Math.PI * 2;
      const speed = 1.2 + noise(i, 11) * 1.6;
      sprite.position.set(anchor.x + Math.cos(angle) * speed * local * 0.6, height + speed * local - 4.9 * local * local, anchor.z + Math.sin(angle) * speed * local * 0.6 + 0.1);
      const size = 0.07 * (1 - local / life) + 0.025;
      sprite.scale.set(size, size, 1);
      material.opacity = strength * (1 - local / life);
      sprite.visible = true;
    }
  });
  hide(world.sparks, used);
}

/** Agent spraying down from the nozzles, and the room filling with it. */
function animateDischarge(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const events = activeEvents(spec, 'discharge', time, length);
  const nozzles = [...world.objects.values()].filter((entry) => entry.spec.kind === 'nozzle');
  let used = 0;
  events.forEach(({ key, strength, age }) => {
    const sources = key.target ? nozzles.filter((entry) => entry.spec.id === key.target) : nozzles;
    const share = Math.floor(world.jets.length / Math.max(1, sources.length));
    const life = 1.5;
    sources.forEach((nozzle) => {
      const [x, y, z] = nozzle.spec.position;
      for (let i = 0; i < share && used < world.jets.length; i += 1, used += 1) {
        const born = (i / share) * life;
        const { sprite, material } = world.jets[used];
        if (age < born * 0.4) {
          sprite.visible = false;
          continue;
        }
        const local = (age + born) % life;
        const k = local / life;
        const angle = noise(i, 7) * Math.PI * 2;
        const spread = 0.4 + k * 2.4;
        sprite.position.set(x + Math.cos(angle) * spread * noise(i, 8), y - 0.1 - local * 2.1, z + Math.sin(angle) * spread * noise(i, 8));
        const size = 0.25 + k * 1.6;
        sprite.scale.set(size, size, 1);
        material.opacity = strength * 0.55 * (1 - k) * Math.min(1, local * 6);
        sprite.visible = material.opacity > 0.01;
      }
    });
  });
  hide(world.jets, used);
  if (world.gas) {
    const level = gasLevel(spec, time);
    world.gas.visible = level > 0.01;
    world.gas.scale.y = 0.2 + level * (worldLayout(spec.world).room.height * 0.82);
    world.gas.position.y = world.gas.scale.y / 2;
    world.gas.material.opacity = level * 0.13;
  }
}

/** Pulses of light running along the pipes while agent flows. */
function animateFlow(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const strength = activeEvents(spec, 'flow', time, length)
    .filter((entry) => !entry.key.target || world.objects.get(entry.key.target)?.spec.kind !== 'conveyor')
    .reduce((max, entry) => Math.max(max, entry.strength), 0);
  if (!world.route.length) {
    return;
  }
  const segments = world.route.slice(1).map((point, index) => ({ from: world.route[index], to: point, length: point.distanceTo(world.route[index]) }));
  const total = segments.reduce((sum, segment) => sum + segment.length, 0);
  world.pulses.forEach((pulse, index) => {
    if (strength <= 0) {
      pulse.visible = false;
      return;
    }
    let distance = (((time * 3.2) / total + index / world.pulses.length) % 1) * total;
    const segment = segments.find((entry) => {
      if (distance <= entry.length) {
        return true;
      }
      distance -= entry.length;
      return false;
    }) ?? segments[segments.length - 1];
    pulse.position.lerpVectors(segment.from, segment.to, Math.min(1, distance / segment.length));
    (pulse.material as THREE.MeshBasicMaterial).opacity = strength * 0.95;
    pulse.visible = true;
  });
}

function animatePerson(entry: ObjectEntry, spec: Explainer3D, time: number, length: number, index: number) {
  if (!entry.rig) {
    return;
  }
  const id = entry.spec.id;
  const state = actorAt(spec, id, time);
  const gesture = (kind: string) => activeEvents(spec, kind as ExplainerEventKey['event'], time, length).filter((event) => event.key.target === id).reduce((max, event) => Math.max(max, event.strength), 0);
  const pointing = activeEvents(spec, 'point', time, length).find((event) => event.key.target === id);
  let heading = state.heading;
  if (pointing?.key.to) {
    const goal = sceneObject(spec, pointing.key.to);
    if (goal) {
      const center = objectCenter(goal);
      const wanted = Math.atan2(center[0] - state.position[0], center[2] - state.position[2]);
      let turn = wanted - heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      heading += turn * pointing.strength;
    }
  }
  entry.group.position.x = state.position[0];
  entry.group.position.z = state.position[2];
  entry.group.rotation.y = heading;
  posePerson(entry.rig, {
    walking: state.walking,
    stride: state.stride,
    point: pointing?.strength ?? 0,
    wave: gesture('wave'),
    talk: gesture('talk'),
    celebrate: gesture('celebrate'),
    turn: 0,
    time,
    seed: index * 1.7,
  });
}

function animateObjects(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const alarm = activeEvents(spec, 'alarm', time, length).reduce((max, entry) => Math.max(max, entry.strength), 0);
  const flash = alarm > 0 && time * 2.5 - Math.floor(time * 2.5) < 0.22 ? alarm : 0;
  const highlights = new Map(activeEvents(spec, 'highlight', time, length).map((entry) => [entry.key.target ?? '', entry.strength]));
  const smoking = new Set(activeEvents(spec, 'smoke', time, length).map((entry) => entry.key.target ?? ''));
  let personIndex = 0;
  world.objects.forEach((entry, id) => {
    const lit = highlights.get(id) ?? 0;
    entry.halo.material.opacity = lit * (0.65 + Math.sin(time * 6) * 0.25);
    entry.halo.scale.setScalar(1 + Math.sin(time * 3) * 0.04);
    if (entry.spec.kind === 'person') {
      const position = actorAt(spec, id, time).position;
      entry.halo.position.set(position[0], 0.012, position[2]);
    }
    const scale = appearScale(spec, id, time) * (entry.spec.kind === 'chart' || entry.spec.kind === 'battery' ? 1 : growLevel(spec, id, time));
    entry.group.visible = scale > 0.001;
    entry.group.scale.setScalar(Math.max(0.001, scale));
    const spin = runTime(spec, 'spin', id, time) * 2.4;
    switch (entry.spec.kind) {
      case 'person':
        animatePerson(entry, spec, time, length, personIndex++);
        break;
      case 'rack':
        entry.leds.forEach((led, index) => {
          const blink = noise(index, id.length) > 0.5 ? (Math.sin(time * (3 + index) + index) > -0.2 ? 1 : 0.25) : 1;
          led.material.emissiveIntensity = (smoking.has(id) ? (Math.sin(time * 14 + index) > 0 ? 3 : 0.3) : 2.2) * blink;
          if (smoking.has(id)) {
            led.material.emissive.set('#ef4444');
          }
        });
        break;
      case 'detector':
        entry.leds[0].material.emissiveIntensity = alarm > 0 || lit > 0 ? (Math.sin(time * 12) > 0 ? 4 : 0.3) : time % 2 < 0.1 ? 1.5 : 0.3;
        break;
      case 'panel': {
        const screen = entry.parts.screen as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
        const texture = alarm > 0.5 ? world.screens.alarm : world.screens.normal;
        if (screen && screen.material.map !== texture) {
          screen.material.map = texture;
          screen.material.emissiveMap = texture;
          screen.material.needsUpdate = true;
        }
        entry.leds[1].material.emissiveIntensity = alarm > 0 ? 2.5 : 0.15;
        entry.leds[2].material.emissiveIntensity = flash > 0 ? 3 : 0.15;
        break;
      }
      case 'machine':
        entry.leds[0].material.emissiveIntensity = alarm > 0 ? 0.15 : 2;
        entry.leds[2].material.emissiveIntensity = flash > 0 ? 3.5 : 0.15;
        break;
      case 'strobe':
        entry.leds[0].material.emissiveIntensity = 0.1 + flash * 6;
        break;
      case 'turbine':
        entry.parts.rotor.rotation.z = -time * 1.3 - Number(id.endsWith('2')) * 0.7;
        break;
      case 'robot':
        entry.parts.turret.rotation.y = Math.sin(time * 0.8) * 0.9;
        entry.parts.shoulder.rotation.x = -0.35 + Math.sin(time * 1.1) * 0.3;
        entry.parts.elbow.rotation.x = 0.9 + Math.sin(time * 1.3 + 1) * 0.35;
        break;
      case 'conveyor': {
        const items = entry.parts.items;
        const hasFlow = spec.events.some((key) => key.event === 'flow' && key.target === id);
        const moved = (hasFlow ? runTime(spec, 'flow', id, time) : time) * 0.07;
        const w = entry.spec.size[0];
        items.children.forEach((child, index) => {
          const u = (moved + index / items.children.length) % 1;
          child.position.x = -w / 2 + 0.4 + u * (w - 0.8);
        });
        break;
      }
      case 'car': {
        const lane = Number(id.slice(-1)) % 2 === 1;
        const travel = (entry.spec.position[0] + 12 + time * (lane ? 2.6 : 2.1)) % 24;
        entry.group.position.x = lane ? travel - 12 : 12 - travel;
        entry.group.position.z = lane ? 0 : 1.2;
        entry.group.rotation.y = lane ? Math.PI / 2 : -Math.PI / 2;
        break;
      }
      case 'chart': {
        const grow = growLevel(spec, id, time);
        entry.parts.bars.children.forEach((bar, index) => {
          const local = Math.max(0, Math.min(1, grow * 1.6 - index * 0.2));
          bar.scale.y = Math.max(0.001, local);
        });
        break;
      }
      case 'globe':
        entry.parts.spin.rotation.y = time * 0.35 + spin;
        break;
      case 'coins':
      case 'gear':
      case 'shield':
      case 'phone':
        if (entry.parts.spin) {
          entry.parts.spin.rotation[entry.spec.kind === 'gear' ? 'z' : 'y'] = spin;
        }
        break;
      case 'bulb':
        entry.leds[0].material.emissiveIntensity = 2.2 + Math.sin(time * 3) * 0.3 + lit;
        break;
      case 'battery':
        entry.leds.forEach((led, index) => (led.material.emissiveIntensity = index / entry.leds.length < growLevel(spec, id, time) ? 1.2 : 0.05));
        break;
      case 'rocket':
        entry.leds[0].scale.y = 0.8 + Math.sin(time * 30) * 0.2;
        break;
      default:
        if (spin) {
          entry.group.rotation.y = ((entry.spec.rotation ?? 0) * Math.PI) / 180 + spin;
        }
    }
  });
  world.strobeLight.intensity = flash * 14;
}

// ----- labels -----

let overlay: HTMLCanvasElement | null = null;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Callouts: a white pill with an accent bar, joined by a line to a dot on the object. */
function drawLabels(source: HTMLCanvasElement, spec: Explainer3D, time: number, length: number, w: number, h: number) {
  const labels = activeEvents(spec, 'label', time, length).filter((entry) => entry.key.text && entry.key.target);
  if (labels.length === 0) {
    return source;
  }
  overlay ??= document.createElement('canvas');
  if (overlay.width !== w || overlay.height !== h) {
    overlay.width = w;
    overlay.height = h;
  }
  const ctx = overlay.getContext('2d')!;
  ctx.drawImage(source, 0, 0, w, h);
  const portrait = h > w;
  const area = portrait ? { x0: 0.07, x1: 0.83, y0: 0.23, y1: 0.76 } : { x0: 0.05, x1: 0.95, y0: 0.08, y1: 0.9 };
  const accent = spec.accent ?? '#fbbf24';
  const size = Math.round(Math.min(w, h) * (portrait ? 0.045 : 0.036));
  labels.forEach(({ key, strength }, index) => {
    const object = sceneObject(spec, key.target);
    if (!object) {
      return;
    }
    const center = objectCenter(object, object.kind === 'person' ? actorAt(spec, object.id, time).position : object.position);
    const lift = object.kind === 'person' ? 0.85 : ['nozzle', 'detector'].includes(object.kind) ? -0.1 : object.size[1] / 2;
    const anchor = new THREE.Vector3(center[0], center[1] + lift, center[2]).project(camera);
    if (anchor.z > 1) {
      return;
    }
    const ax = ((anchor.x + 1) / 2) * w;
    const ay = ((1 - anchor.y) / 2) * h;
    // Keep the pill clear of the object: above its projected top (with its halo).
    const reach = Math.max(object.size[0], object.size[2]) * 0.9 + 0.2;
    const top = new THREE.Vector3(center[0], center[1] + Math.max(lift, 0) + reach * 0.6, center[2]).project(camera);
    const clearY = ((1 - top.y) / 2) * h;
    ctx.save();
    ctx.globalAlpha = Math.min(1, strength * 1.4);
    ctx.font = `800 ${size}px Inter, system-ui, sans-serif`;
    const text = key.text!;
    const textWidth = ctx.measureText(text).width;
    const boxW = textWidth + size * 1.5;
    const boxH = size * 1.75;
    const rise = (1 - Math.min(1, strength)) * size;
    let bx = ax - boxW / 2;
    let by = Math.min(ay - size * 2.2, clearY - size * 0.6) - boxH - index * boxH * 1.25 + rise;
    bx = Math.max(area.x0 * w, Math.min(area.x1 * w - boxW, bx));
    by = Math.max(area.y0 * h, Math.min(area.y1 * h - boxH, by));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, size * 0.09);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(Math.max(bx + size, Math.min(bx + boxW - size, ax)), by + boxH);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(ax, ay, size * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.08);
    ctx.stroke();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
    ctx.shadowBlur = size * 0.6;
    ctx.shadowOffsetY = size * 0.15;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, bx, by, boxW, boxH, boxH / 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = accent;
    roundRect(ctx, bx + size * 0.35, by + boxH * 0.28, size * 0.22, boxH * 0.44, size * 0.11);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + size * 0.9, by + boxH / 2 + size * 0.04);
    ctx.restore();
  });
  return overlay;
}

/** Renders an explainer scene at `time` (seconds from the clip start) to a canvas. */
export function renderExplainer3D(spec: Explainer3D, time: number, length: number, width: number, height: number): HTMLCanvasElement | null {
  let gl: THREE.WebGLRenderer;
  try {
    gl = getRenderer();
  } catch {
    return null;
  }
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const size = gl.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) {
    gl.setSize(w, h, false);
    composer!.setSize(w, h);
  }
  const world = worldFor(spec);
  animateObjects(world, spec, time, length);
  animateSmoke(world, spec, time, length);
  animateFire(world, spec, time, length);
  animateSparks(world, spec, time, length);
  animateDischarge(world, spec, time, length);
  animateFlow(world, spec, time, length);

  const view = explainerCameraAt(spec, time, w / h);
  camera.fov = view.fov;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.position.set(...view.position);
  camera.lookAt(...view.target);
  camera.updateMatrixWorld();

  renderPass!.scene = world.scene;
  renderPass!.camera = camera;
  composer!.render();
  return drawLabels(gl.domElement, spec, time, length, w, h);
}
