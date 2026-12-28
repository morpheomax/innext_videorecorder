/**
 * "Studio" renderer for 3D explainer scenes: an isometric diorama lit like a product render.
 * Physically based materials with a soft studio environment for reflections, three lights with
 * soft shadows, bloom on lights and LEDs, ACES tone mapping and particle effects (smoke, fire, a
 * gas discharge that fills the room, a strobe alarm). Every frame is a pure function of the scene
 * and the time, so preview and export match. Loaded on demand with three.js (see runtime.ts).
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
  explainerCameraAt,
  explainerObjects,
  gasLevel,
  objectCenter,
  ROOM,
  type Explainer3D,
  type ExplainerObject,
} from '../../../features/editor/model/motion/explainer3d';

// ----- shared renderer, composer and environment -----

let renderer: THREE.WebGLRenderer | null = null;
let composer: EffectComposer | null = null;
let bloom: UnrealBloomPass | null = null;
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
    bloom = new UnrealBloomPass(new THREE.Vector2(16, 16), 0.4, 0.35, 1.6);
    composer.addPass(renderPass);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  return renderer;
}

// ----- materials and textures -----

const standard = (color: string, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function canvasTexture(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  return texture;
}

/** Studio backdrop: a deep blue gradient with a soft light behind the diorama. */
function backdrop() {
  return canvasTexture(64, 512, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 512);
    gradient.addColorStop(0, '#0b1120');
    gradient.addColorStop(0.55, '#16223a');
    gradient.addColorStop(1, '#0a0f1c');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 512);
  });
}

/** Raised floor tiles: light panels with thin seams and a few perforated tiles. */
function floorTexture() {
  return canvasTexture(
    256,
    256,
    (ctx) => {
      ctx.fillStyle = '#d7dce4';
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#c3c9d3';
      ctx.fillRect(128, 0, 128, 128);
      ctx.fillRect(0, 128, 128, 128);
      ctx.fillStyle = 'rgba(80, 90, 110, 0.35)';
      for (let y = 10; y < 118; y += 9) {
        for (let x = 138; x < 246; x += 9) {
          ctx.beginPath();
          ctx.arc(x, y, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.strokeStyle = '#9aa3b1';
      ctx.lineWidth = 3;
      ctx.strokeRect(0, 0, 128, 128);
      ctx.strokeRect(128, 0, 128, 128);
      ctx.strokeRect(0, 128, 128, 128);
      ctx.strokeRect(128, 128, 128, 128);
    },
    [8, 6],
  );
}

/** Rack front: server units with vents, drawn once. */
function rackFront() {
  return canvasTexture(128, 336, (ctx) => {
    ctx.fillStyle = '#1b2029';
    ctx.fillRect(0, 0, 128, 336);
    for (let unit = 0; unit < 14; unit += 1) {
      const y = 10 + unit * 22.5;
      ctx.fillStyle = unit % 4 === 3 ? '#262d39' : '#2c3442';
      ctx.fillRect(8, y, 112, 19);
      ctx.fillStyle = '#151a22';
      for (let x = 14; x < 92; x += 5) {
        ctx.fillRect(x, y + 5, 2.5, 9);
      }
      ctx.fillStyle = '#3a4456';
      ctx.fillRect(100, y + 4, 14, 11);
    }
  });
}

/** Control panel screen: normal or in alarm. */
function panelScreen(alarm: boolean) {
  return canvasTexture(256, 160, (ctx) => {
    ctx.fillStyle = alarm ? '#3b0a0a' : '#06221a';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = alarm ? '#ff4d4d' : '#34d399';
    ctx.font = 'bold 34px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(alarm ? 'ALARMA' : 'NORMAL', 128, 72);
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    ctx.fillStyle = alarm ? '#ffb3b3' : '#a7f3d0';
    ctx.fillText(alarm ? 'ZONA 1 · DESCARGA' : 'SISTEMA ARMADO', 128, 112);
  });
}

/** Soft round puff for smoke, fire and gas. */
function puffTexture() {
  return canvasTexture(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
}

function exitSign() {
  return canvasTexture(128, 48, (ctx) => {
    ctx.fillStyle = '#0f9d58';
    ctx.fillRect(0, 0, 128, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SALIDA', 64, 33);
  });
}

// ----- objects -----

interface ObjectEntry {
  spec: ExplainerObject;
  group: THREE.Group;
  /** Accent halo shown when highlighted. */
  halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  leds: Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>;
}

function shadowed<T extends THREE.Object3D>(object: T) {
  object.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return object;
}

function buildRack(front: THREE.Texture, index: number) {
  const group = new THREE.Group();
  const leds: ObjectEntry['leds'] = [];
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.8, 2.1, 1.1, 3, 0.035), standard('#2a313d', 0.42, 0.55));
  body.position.y = 1.05;
  group.add(body);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.96), standard('#ffffff', 0.5, 0.3, { map: front }));
  face.position.set(0, 1.05, 0.552);
  group.add(face);
  // The back: the same units, darker (cable side), seen on the row that faces away.
  const rear = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.96), standard('#8a93a3', 0.6, 0.3, { map: front }));
  rear.position.set(0, 1.05, -0.552);
  rear.rotation.y = Math.PI;
  group.add(rear);
  for (let unit = 0; unit < 9; unit += 1) {
    const color = (unit + index) % 5 === 0 ? '#f59e0b' : unit % 3 === 0 ? '#22d3ee' : '#34d399';
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.02, 0.01), standard('#111111', 0.3, 0, { emissive: color, emissiveIntensity: 2.2 }));
    led.position.set(0.25, 0.22 + unit * 0.2, 0.56);
    leds.push(led);
    group.add(led);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.02, 0.9), standard('#151a22', 0.8));
  top.position.y = 2.11;
  group.add(top);
  return { group: shadowed(group), leds };
}

function buildCylinder() {
  const group = new THREE.Group();
  const red = standard('#c81e1e', 0.28, 0.15, { envMapIntensity: 1.2 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.45, 40), red);
  body.position.y = 0.72;
  group.add(body);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.3, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), red);
  dome.position.y = 1.44;
  group.add(dome);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.28, 40, 1, true), standard('#f8fafc', 0.5));
  band.position.y = 0.95;
  group.add(band);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.22, 20), standard('#b8c0cc', 0.25, 1));
  valve.position.y = 1.84;
  group.add(valve);
  const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 24), standard('#f1f5f9', 0.3, 0.2));
  gauge.rotation.x = Math.PI / 2;
  gauge.position.set(0.12, 1.8, 0.05);
  group.add(gauge);
  return shadowed(group);
}

function pipe(from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material) {
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  mesh.castShadow = true;
  return mesh;
}

function buildDetector() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.09, 32), standard('#f4f6f9', 0.45));
  group.add(base);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), standard('#220000', 0.3, 0, { emissive: '#ef4444', emissiveIntensity: 0.4 }));
  led.position.set(0.09, -0.05, 0.05);
  group.add(led);
  return { group: shadowed(group), leds: [led] };
}

function buildPanel(screenNormal: THREE.Texture) {
  const group = new THREE.Group();
  const box = new THREE.Mesh(new RoundedBoxGeometry(1, 1.2, 0.22, 3, 0.03), standard('#e7e2d6', 0.55));
  group.add(box);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.42), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveMap: screenNormal, emissiveIntensity: 1.1, map: screenNormal, roughness: 0.3 }));
  screen.position.set(0, 0.2, 0.115);
  screen.name = 'screen';
  group.add(screen);
  const leds: ObjectEntry['leds'] = [];
  ['#22c55e', '#f59e0b', '#ef4444'].forEach((color, index) => {
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), standard('#111111', 0.3, 0, { emissive: color, emissiveIntensity: index === 0 ? 2 : 0.15 }));
    led.position.set(-0.22 + index * 0.22, -0.28, 0.12);
    leds.push(led);
    group.add(led);
  });
  return { group: shadowed(group), leds };
}

function buildDoor(sign: THREE.Texture) {
  const group = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.4, 0.1), standard('#94a3b8', 0.4, 0.6));
  frame.position.y = 1.2;
  group.add(frame);
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.25, 0.12), standard('#cbd5e1', 0.5, 0.2));
  leaf.position.y = 1.13;
  group.add(leaf);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.08), standard('#e2e8f0', 0.25, 1));
  bar.position.set(0, 1.05, 0.09);
  group.add(bar);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.23), new THREE.MeshStandardMaterial({ map: sign, emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: 1.6 }));
  label.position.set(0, 2.62, 0.04);
  group.add(label);
  return shadowed(group);
}

function buildStrobe() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.14), standard('#e5e7eb', 0.5));
  group.add(base);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), standard('#3f0a0a', 0.2, 0, { emissive: '#ff2a2a', emissiveIntensity: 0.1, transparent: true, opacity: 0.92 }));
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.07;
  group.add(lens);
  return { group: shadowed(group), leds: [lens] };
}

function halo(object: ExplainerObject, color: string) {
  const radius = Math.max(object.size[0], object.size[2]) * 0.85 + 0.12;
  const onFloor = object.position[1] < 0.5;
  const geometry = onFloor ? new THREE.RingGeometry(radius, radius + 0.07, 64) : new THREE.TorusGeometry(radius * 0.9, 0.025, 12, 64);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  if (onFloor) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(object.position[0], 0.012, object.position[2]);
  } else {
    const center = objectCenter(object);
    mesh.position.set(center[0], center[1], center[2] + (object.kind === 'panel' || object.kind === 'strobe' || object.kind === 'door' ? 0.16 : 0));
    if (object.kind === 'detector' || object.kind === 'nozzle') {
      mesh.rotation.x = Math.PI / 2;
    }
  }
  return mesh;
}

// ----- world -----

interface Puff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
}

interface StudioWorld {
  scene: THREE.Scene;
  objects: Map<string, ObjectEntry>;
  smoke: Puff[];
  fire: Puff[];
  jets: Puff[];
  gas: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  strobeLight: THREE.PointLight;
  fireLight: THREE.PointLight;
  screens: { normal: THREE.Texture; alarm: THREE.Texture };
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

function buildWorld(spec: Explainer3D): StudioWorld {
  const scene = new THREE.Scene();
  scene.background = backdrop();
  scene.environment = environment;
  scene.environmentIntensity = 0.35;

  // Lights: a warm key with soft shadows, a cool fill and a rim from behind.
  scene.add(new THREE.HemisphereLight('#dbe7ff', '#3b3328', 0.35));
  const key = new THREE.DirectionalLight('#fff4e6', 1.7);
  key.position.set(9, 14, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -12;
  key.shadow.camera.right = 12;
  key.shadow.camera.top = 12;
  key.shadow.camera.bottom = -12;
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

  // The diorama: a floor slab with a visible edge, and two cut walls.
  const width = ROOM.x1 - ROOM.x0;
  const depth = ROOM.z1 - ROOM.z0;
  const slab = new THREE.Mesh(new RoundedBoxGeometry(width + 0.4, 0.5, depth + 0.4, 2, 0.08), [
    standard('#2b3445', 0.7),
    standard('#2b3445', 0.7),
    standard('#ffffff', 0.62, 0, { map: floorTexture() }),
    standard('#1d2431', 0.8),
    standard('#2b3445', 0.7),
    standard('#2b3445', 0.7),
  ]);
  slab.position.set((ROOM.x0 + ROOM.x1) / 2, -0.25, (ROOM.z0 + ROOM.z1) / 2);
  slab.receiveShadow = true;
  scene.add(slab);
  const wall = standard('#d9dfe8', 0.85);
  const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, ROOM.height, 0.25), wall);
  back.position.set((ROOM.x0 + ROOM.x1) / 2, ROOM.height / 2, ROOM.z0 - 0.08);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.25, ROOM.height, depth + 0.4), wall);
  left.position.set(ROOM.x0 - 0.08, ROOM.height / 2, (ROOM.z0 + ROOM.z1) / 2);
  [back, left].forEach((mesh) => {
    mesh.receiveShadow = true;
    scene.add(mesh);
  });
  const trim = standard('#c7ced9', 0.6);
  const capBack = new THREE.Mesh(new THREE.BoxGeometry(width + 0.45, 0.08, 0.3), trim);
  capBack.position.set(back.position.x, ROOM.height, back.position.z);
  const capLeft = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, depth + 0.45), trim);
  capLeft.position.set(left.position.x, ROOM.height, left.position.z);
  scene.add(capBack, capLeft);

  // Pipe network: cylinders → riser on the left wall → main along the aisle → nozzles.
  const red = standard('#c81e1e', 0.35, 0.2);
  const steel = standard('#b8c0cc', 0.25, 1);
  const pipeY = 3.55;
  const aisleZ = -0.2;
  scene.add(pipe(new THREE.Vector3(-7.2, 1.98, -4.9), new THREE.Vector3(-7.2, 1.98, -2.7), 0.05, red));
  scene.add(pipe(new THREE.Vector3(-7.2, 1.98, -2.7), new THREE.Vector3(-7.2, pipeY, -2.7), 0.06, red));
  scene.add(pipe(new THREE.Vector3(-7.2, pipeY, -2.7), new THREE.Vector3(-7.2, pipeY, aisleZ), 0.06, red));
  scene.add(pipe(new THREE.Vector3(-7.2, pipeY, aisleZ), new THREE.Vector3(3.2, pipeY, aisleZ), 0.06, red));
  scene.add(pipe(new THREE.Vector3(-7.9, 3.95, aisleZ), new THREE.Vector3(4, 3.95, aisleZ), 0.03, standard('#cbd2dc', 0.5, 0.4)));
  for (let x = -6; x <= 3; x += 3) {
    scene.add(pipe(new THREE.Vector3(x, pipeY, aisleZ), new THREE.Vector3(x, 3.95, aisleZ), 0.012, steel));
  }

  const accent = spec.accent ?? '#fbbf24';
  const objects = new Map<string, ObjectEntry>();
  const front = rackFront();
  const sign = exitSign();
  const screens = { normal: panelScreen(false), alarm: panelScreen(true) };
  explainerObjects(spec.world).forEach((object, index) => {
    let built: { group: THREE.Group; leds: ObjectEntry['leds'] };
    switch (object.kind) {
      case 'rack':
        built = buildRack(front, index);
        break;
      case 'cylinder':
        built = { group: buildCylinder(), leds: [] };
        break;
      case 'nozzle': {
        const group = new THREE.Group();
        group.add(pipe(new THREE.Vector3(0, 0.35, 0), new THREE.Vector3(0, 0.05, 0), 0.03, red));
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.1, 20), steel);
        group.add(tip);
        built = { group: shadowed(group), leds: [] };
        break;
      }
      case 'detector':
        built = buildDetector();
        break;
      case 'panel':
        built = buildPanel(screens.normal);
        break;
      case 'door':
        built = { group: buildDoor(sign), leds: [] };
        break;
      case 'strobe':
      default:
        built = buildStrobe();
        break;
    }
    built.group.position.set(...object.position);
    built.group.rotation.y = ((object.rotation ?? 0) * Math.PI) / 180;
    scene.add(built.group);
    const ring = halo(object, accent);
    scene.add(ring);
    objects.set(object.id, { spec: object, group: built.group, halo: ring, leds: built.leds });
  });

  const puff = puffTexture();
  const gas = new THREE.Mesh(new THREE.BoxGeometry(width - 0.2, 1, depth - 0.2), new THREE.MeshBasicMaterial({ color: '#e6eef8', transparent: true, opacity: 0, depthWrite: false }));
  gas.position.set((ROOM.x0 + ROOM.x1) / 2 + 0.05, 0.5, (ROOM.z0 + ROOM.z1) / 2 + 0.05);
  gas.visible = false;
  scene.add(gas);
  const strobeLight = new THREE.PointLight('#ff2a2a', 0, 9, 1.6);
  const strobe = objects.get('strobe');
  if (strobe) {
    strobeLight.position.set(strobe.spec.position[0], strobe.spec.position[1], strobe.spec.position[2] + 0.5);
  }
  scene.add(strobeLight);
  const fireLight = new THREE.PointLight('#ff7a1a', 0, 6, 1.4);
  scene.add(fireLight);

  return {
    scene,
    objects,
    smoke: puffs(scene, puff, 90, '#3c424c', false),
    fire: puffs(scene, puff, 36, '#ff8a2a', true),
    jets: puffs(scene, puff, 120, '#eef4fb', false),
    gas,
    strobeLight,
    fireLight,
    screens,
  };
}

const worlds = new Map<string, StudioWorld>();

function worldFor(spec: Explainer3D) {
  const key = JSON.stringify([spec.world, spec.accent ?? '']);
  let world = worlds.get(key);
  if (!world) {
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

/** Rising smoke from the top and front of an object. */
function animateSmoke(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const events = activeEvents(spec, 'smoke', time, length);
  let used = 0;
  const life = 4.2;
  events.forEach(({ key, strength, age }) => {
    const object = world.objects.get(key.target ?? '');
    if (!object) {
      return;
    }
    const [x, , z] = object.spec.position;
    const top = object.spec.size[1];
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

/** Flickering flames at the base of an object and their light. */
function animateFire(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const events = activeEvents(spec, 'fire', time, length);
  let used = 0;
  let light = 0;
  events.forEach(({ key, strength }) => {
    const object = world.objects.get(key.target ?? '');
    if (!object) {
      return;
    }
    const [x, , z] = object.spec.position;
    const facing = Math.cos(((object.spec.rotation ?? 0) * Math.PI) / 180);
    world.fireLight.position.set(x, 0.9, z + 1.1 * facing);
    light = Math.max(light, strength);
    const life = 0.9;
    for (let i = 0; i < world.fire.length && used < world.fire.length; i += 1, used += 1) {
      const local = (time + (i / world.fire.length) * life) % life;
      const k = local / life;
      const { sprite, material } = world.fire[used];
      sprite.position.set(x + (noise(i, 4) - 0.5) * 0.4, 0.45 + local * 1.2, z + 0.95 * facing + (noise(i, 5) - 0.5) * 0.12);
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
  const level = gasLevel(spec, time);
  world.gas.visible = level > 0.01;
  world.gas.scale.y = 0.2 + level * 3.3;
  world.gas.position.y = world.gas.scale.y / 2;
  world.gas.material.opacity = level * 0.13;
}

function animateObjects(world: StudioWorld, spec: Explainer3D, time: number, length: number) {
  const alarm = activeEvents(spec, 'alarm', time, length).reduce((max, entry) => Math.max(max, entry.strength), 0);
  const flash = alarm > 0 && time * 2.5 - Math.floor(time * 2.5) < 0.22 ? alarm : 0;
  const highlights = new Map(activeEvents(spec, 'highlight', time, length).map((entry) => [entry.key.target ?? '', entry.strength]));
  const smoking = new Set(activeEvents(spec, 'smoke', time, length).map((entry) => entry.key.target ?? ''));
  world.objects.forEach((entry, id) => {
    const lit = highlights.get(id) ?? 0;
    entry.halo.material.opacity = lit * (0.65 + Math.sin(time * 6) * 0.25);
    entry.halo.scale.setScalar(1 + Math.sin(time * 3) * 0.04);
    if (entry.spec.kind === 'rack') {
      entry.leds.forEach((led, index) => {
        const blink = noise(index, id.length) > 0.5 ? (Math.sin(time * (3 + index) + index) > -0.2 ? 1 : 0.25) : 1;
        led.material.emissiveIntensity = (smoking.has(id) ? (Math.sin(time * 14 + index) > 0 ? 3 : 0.3) : 2.2) * blink;
        if (smoking.has(id)) {
          led.material.emissive.set('#ef4444');
        }
      });
    } else if (entry.spec.kind === 'detector') {
      entry.leds[0].material.emissiveIntensity = alarm > 0 || lit > 0 ? (Math.sin(time * 12) > 0 ? 4 : 0.3) : time % 2 < 0.1 ? 1.5 : 0.3;
    } else if (entry.spec.kind === 'panel') {
      const screen = entry.group.getObjectByName('screen') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
      const texture = alarm > 0.5 ? world.screens.alarm : world.screens.normal;
      if (screen && screen.material.map !== texture) {
        screen.material.map = texture;
        screen.material.emissiveMap = texture;
        screen.material.needsUpdate = true;
      }
      entry.leds[1].material.emissiveIntensity = alarm > 0 ? 2.5 : 0.15;
      entry.leds[2].material.emissiveIntensity = flash > 0 ? 3 : 0.15;
    } else if (entry.spec.kind === 'strobe') {
      entry.leds[0].material.emissiveIntensity = 0.1 + flash * 6;
    }
  });
  world.strobeLight.intensity = flash * 14;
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
  animateDischarge(world, spec, time, length);

  const view = explainerCameraAt(spec, time, w / h);
  camera.fov = view.fov;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.position.set(...view.position);
  camera.lookAt(...view.target);

  renderPass!.scene = world.scene;
  renderPass!.camera = camera;
  composer!.render();
  return gl.domElement;
}
