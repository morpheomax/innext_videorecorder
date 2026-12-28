/**
 * three.js renderer for 3D story scenes: a toon world with ink outlines (inverted hulls), painted
 * Canvas2D textures, a gradient sky with fog, and 2D cartoon characters on camera-facing cards.
 * Everything is generated from the scene data (seeded), so a frame looks the same every time it is
 * drawn: preview and export match. Loaded on demand (see runtime.ts).
 */
import * as THREE from 'three';
import {
  cameraAt,
  characterAt,
  seededRandom,
  sceneWorldKey,
  type Scene3D,
  type Scene3DCharacter,
  type Scene3DLight,
  type Scene3DProp,
} from '../../../features/editor/model/motion/scene3d';
import { drawToon, TOON_HEIGHT, TOON_WIDTH, type ToonPose } from './toon';

const INK = 0x0b0a0c;

interface LightPreset {
  skyTop: string;
  horizon: string;
  sun: string;
  sunIntensity: number;
  azimuth: number;
  elevation: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** Multiplies the character cards (they are not lit by three.js). */
  cardTint: string;
  fogNear: number;
  fogFar: number;
}

const LIGHTS: Record<Scene3DLight, LightPreset> = {
  day: {
    skyTop: '#3e7fd2',
    horizon: '#b8d0ec',
    sun: '#fff1d6',
    sunIntensity: 2.4,
    azimuth: 75,
    elevation: 48,
    hemiSky: '#c7dcff',
    hemiGround: '#6b5a4a',
    hemiIntensity: 1.1,
    cardTint: '#ffffff',
    fogNear: 25,
    fogFar: 300,
  },
  golden: {
    skyTop: '#7d6a9c',
    horizon: '#ffc47c',
    sun: '#ffb36b',
    sunIntensity: 2.6,
    azimuth: 20,
    elevation: 12,
    hemiSky: '#ffd9ae',
    hemiGround: '#4b3f6b',
    hemiIntensity: 0.9,
    cardTint: '#ffe0bd',
    fogNear: 30,
    fogFar: 260,
  },
  night: {
    skyTop: '#07112b',
    horizon: '#253a66',
    sun: '#9db4ff',
    sunIntensity: 0.9,
    azimuth: 120,
    elevation: 40,
    hemiSky: '#43578f',
    hemiGround: '#141826',
    hemiIntensity: 0.7,
    cardTint: '#9fb0dc',
    fogNear: 15,
    fogFar: 160,
  },
};

let renderer: THREE.WebGLRenderer | null = null;
let gradientMap: THREE.DataTexture | null = null;

function getRenderer() {
  if (!renderer) {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  return renderer;
}

/** Three light steps: the flat cartoon shading. */
function toonGradient() {
  if (!gradientMap) {
    gradientMap = new THREE.DataTexture(new Uint8Array([90, 175, 255]), 3, 1, THREE.RedFormat);
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

function toon(color: string | number, map?: THREE.Texture) {
  return new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), map: map ?? null });
}

function canvasTexture(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
  repeat?: [number, number],
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  return texture;
}

/** A mesh with a black ink outline (slightly bigger copy drawn from the back). */
function inked(geometry: THREE.BufferGeometry, material: THREE.Material, thickness = 0.05) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  geometry.computeBoundingBox();
  const size = new THREE.Vector3();
  geometry.boundingBox!.getSize(size);
  const hull = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }));
  hull.scale.set(
    1 + (2 * thickness) / Math.max(size.x, 0.01),
    1 + (2 * thickness) / Math.max(size.y, 0.01),
    1 + (2 * thickness) / Math.max(size.z, 0.01),
  );
  group.add(hull);
  return group;
}

function place<T extends THREE.Object3D>(object: T, x: number, y: number, z: number) {
  object.position.set(x, y, z);
  return object;
}

const HOUSE_COLORS = ['#b5654a', '#e8d9b5', '#d9a441', '#c96f4a', '#9fb7a0', '#d8b4a0'];
const ROOF_COLORS = ['#8a3b2a', '#5a4a6a', '#6b3a2a', '#3f4f6b'];

function wallTexture(color: string, floors: number, columns: number, night: boolean) {
  return canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 256);
    // Painted wear
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    for (let i = 0; i < 40; i += 1) {
      ctx.fillRect((i * 53) % 256, (i * 97) % 256, 18, 6);
    }
    const cellW = 256 / columns;
    const cellH = 256 / floors;
    for (let f = 0; f < floors; f += 1) {
      for (let c = 0; c < columns; c += 1) {
        const x = c * cellW + cellW * 0.28;
        const y = f * cellH + cellH * 0.25;
        const w = cellW * 0.44;
        const h = cellH * 0.5;
        ctx.fillStyle = '#2a2230';
        ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
        ctx.fillStyle = night && (f + c) % 3 !== 0 ? '#ffd27a' : '#7fa7d6';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(x + 3, y + 3, w * 0.3, h * 0.3);
        ctx.fillStyle = '#3a2a2a';
        ctx.fillRect(x - 6, y + h + 2, w + 12, 5);
      }
    }
  });
}

function buildHouse(color: string, roof: string, width: number, height: number, depth: number, night: boolean) {
  const group = new THREE.Group();
  const floors = Math.max(2, Math.round(height / 3));
  const body = inked(
    new THREE.BoxGeometry(width, height, depth),
    toon('#ffffff', wallTexture(color, floors, Math.max(2, Math.round(width / 1.6)), night)),
  );
  body.position.y = height / 2;
  group.add(body);
  const roofGeometry = new THREE.CylinderGeometry(depth * 0.62, depth * 0.62, width * 1.04, 3, 1);
  roofGeometry.rotateZ(Math.PI / 2);
  roofGeometry.rotateX(Math.PI / 6);
  const roofMesh = inked(roofGeometry, toon(roof));
  roofMesh.position.y = height + depth * 0.3;
  group.add(roofMesh);
  const chimney = inked(new THREE.BoxGeometry(0.6, 1.4, 0.6), toon('#8a4a3a'));
  chimney.position.set(width * 0.28, height + depth * 0.45, -depth * 0.1);
  group.add(chimney);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.9), toon('#5a3624'));
  door.position.set(0, 0.95, depth / 2 + 0.01);
  group.add(door);
  return group;
}

function buildTree(random: () => number, scale = 1) {
  const group = new THREE.Group();
  const trunk = inked(new THREE.CylinderGeometry(0.18, 0.26, 2.2, 7), toon('#7a5334'));
  trunk.position.y = 1.1;
  group.add(trunk);
  const greens = ['#4f9a4a', '#5fae52', '#3f8a46'];
  for (let i = 0; i < 3; i += 1) {
    const leaf = inked(new THREE.IcosahedronGeometry(1.1 - i * 0.18, 0), toon(greens[i % greens.length]));
    leaf.position.set((random() - 0.5) * 0.6, 2.6 + i * 0.75, (random() - 0.5) * 0.6);
    leaf.rotation.set(random() * 3, random() * 3, 0);
    group.add(leaf);
  }
  group.scale.setScalar(scale);
  return group;
}

function buildLamp(night: boolean) {
  const group = new THREE.Group();
  const post = inked(new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8), toon('#2b2f3a'));
  post.position.y = 1.7;
  group.add(post);
  const head = inked(
    new THREE.BoxGeometry(0.42, 0.5, 0.42),
    new THREE.MeshBasicMaterial({ color: night ? '#ffd27a' : '#fff4cf' }),
  );
  head.position.y = 3.55;
  group.add(head);
  if (night) {
    const light = new THREE.PointLight('#ffcf7a', 6, 9, 1.6);
    light.position.y = 3.3;
    group.add(light);
  }
  return group;
}

function signTexture(text: string) {
  return canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = '#f4e6c4';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#3a2a2a';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = '#2a1e2e';
    ctx.font = '800 46px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 12), 128, 66);
  });
}

function buildProp(prop: Scene3DProp, random: () => number, night: boolean): THREE.Object3D {
  const color = prop.color;
  switch (prop.type) {
    case 'house':
      return buildHouse(
        color ?? HOUSE_COLORS[Math.floor(random() * HOUSE_COLORS.length)],
        ROOF_COLORS[Math.floor(random() * ROOF_COLORS.length)],
        4.5,
        7,
        5,
        night,
      );
    case 'tree':
      return buildTree(random);
    case 'lamp':
      return buildLamp(night);
    case 'crate':
      return place(inked(new THREE.BoxGeometry(0.9, 0.9, 0.9), toon(color ?? '#b7793f')), 0, 0.45, 0);
    case 'rock':
      return place(inked(new THREE.DodecahedronGeometry(0.6, 0), toon(color ?? '#8d8a86')), 0, 0.35, 0);
    case 'bench': {
      const group = new THREE.Group();
      group.add(place(inked(new THREE.BoxGeometry(1.8, 0.12, 0.5), toon(color ?? '#a0673a')), 0, 0.5, 0));
      group.add(place(inked(new THREE.BoxGeometry(1.8, 0.45, 0.1), toon(color ?? '#a0673a')), 0, 0.85, -0.22));
      for (const x of [-0.75, 0.75]) {
        group.add(place(inked(new THREE.BoxGeometry(0.1, 0.5, 0.45), toon('#2b2f3a')), x, 0.25, 0));
      }
      return group;
    }
    case 'fence': {
      const group = new THREE.Group();
      group.add(place(inked(new THREE.BoxGeometry(4, 0.12, 0.08), toon(color ?? '#e9e2d0')), 0, 0.7, 0));
      for (let i = 0; i < 5; i += 1) {
        group.add(
          place(inked(new THREE.BoxGeometry(0.14, 1.1, 0.1), toon(color ?? '#e9e2d0')), -1.8 + i * 0.9, 0.55, 0),
        );
      }
      return group;
    }
    case 'tower': {
      const group = new THREE.Group();
      group.add(
        place(
          inked(new THREE.BoxGeometry(3, 14, 3), toon('#ffffff', wallTexture(color ?? '#cbb894', 5, 2, night))),
          0,
          7,
          0,
        ),
      );
      const cap = new THREE.ConeGeometry(2.4, 3.4, 4);
      cap.rotateY(Math.PI / 4);
      group.add(place(inked(cap, toon('#5a4a6a')), 0, 15.7, 0));
      return group;
    }
    case 'table': {
      const group = new THREE.Group();
      group.add(place(inked(new THREE.BoxGeometry(1.6, 0.1, 0.9), toon(color ?? '#a0673a')), 0, 0.78, 0));
      for (const [x, z] of [
        [-0.7, -0.35],
        [0.7, -0.35],
        [-0.7, 0.35],
        [0.7, 0.35],
      ]) {
        group.add(place(inked(new THREE.BoxGeometry(0.08, 0.75, 0.08), toon('#5a3624')), x, 0.37, z));
      }
      return group;
    }
    case 'sign': {
      const group = new THREE.Group();
      group.add(place(inked(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), toon('#5a3624')), 0, 1.1, 0));
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.08), [
        toon('#c9a77a'),
        toon('#c9a77a'),
        toon('#c9a77a'),
        toon('#c9a77a'),
        toon('#ffffff', signTexture(prop.text ?? '')),
        toon('#c9a77a'),
      ]);
      board.position.y = 2.1;
      board.castShadow = true;
      group.add(board);
      return group;
    }
    case 'bridge': {
      const group = new THREE.Group();
      group.add(place(inked(new THREE.BoxGeometry(12, 0.3, 2.6), toon(color ?? '#b08452')), 0, 1.6, 0));
      for (const z of [-1.25, 1.25]) {
        group.add(place(inked(new THREE.BoxGeometry(12, 0.1, 0.1), toon('#3a3a44')), 0, 2.5, z));
        for (let i = 0; i < 7; i += 1) {
          group.add(place(inked(new THREE.BoxGeometry(0.1, 0.9, 0.1), toon('#3a3a44')), -6 + i * 2, 2.05, z));
        }
      }
      for (const x of [-5, 5]) {
        group.add(place(inked(new THREE.BoxGeometry(0.8, 1.6, 2.8), toon('#8d8a86')), x, 0.8, 0));
      }
      return group;
    }
    case 'boat': {
      const group = new THREE.Group();
      const hull = new THREE.CylinderGeometry(0.9, 0.5, 3.4, 4, 1);
      hull.rotateZ(Math.PI / 2);
      hull.rotateX(Math.PI / 4);
      group.add(place(inked(hull, toon(color ?? '#a2492f')), 0, 0.45, 0));
      group.add(place(inked(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), toon('#5a3624')), 0, 1.9, 0));
      return group;
    }
    case 'car': {
      const group = new THREE.Group();
      group.add(place(inked(new THREE.BoxGeometry(3.6, 0.8, 1.7), toon(color ?? '#e04f4f')), 0, 0.7, 0));
      group.add(place(inked(new THREE.BoxGeometry(2, 0.7, 1.5), toon('#9fc4e8')), -0.2, 1.45, 0));
      for (const [x, z] of [
        [-1.2, 0.85],
        [1.2, 0.85],
        [-1.2, -0.85],
        [1.2, -0.85],
      ]) {
        const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14);
        wheel.rotateX(Math.PI / 2);
        group.add(place(inked(wheel, toon('#1f1f24')), x, 0.36, z));
      }
      return group;
    }
    default:
      return new THREE.Group();
  }
}

function groundTexture(base: string, speck: string, seed: number, repeat: number) {
  const random = seededRandom(seed);
  return canvasTexture(
    256,
    256,
    (ctx) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = speck;
      for (let i = 0; i < 260; i += 1) {
        ctx.globalAlpha = 0.25 + random() * 0.3;
        ctx.fillRect(random() * 256, random() * 256, 2 + random() * 4, 2 + random() * 3);
      }
      ctx.globalAlpha = 1;
    },
    [repeat, repeat],
  );
}

function cobbleTexture() {
  return canvasTexture(
    256,
    256,
    (ctx) => {
      ctx.fillStyle = '#9a8f84';
      ctx.fillRect(0, 0, 256, 256);
      for (let row = 0; row < 8; row += 1) {
        for (let col = 0; col < 8; col += 1) {
          const x = col * 32 + (row % 2) * 16;
          ctx.fillStyle = (row + col) % 3 === 0 ? '#b3a798' : '#a69a8c';
          ctx.fillRect(x + 2, row * 32 + 2, 28, 28);
        }
      }
    },
    [30, 2],
  );
}

function skyDome(preset: LightPreset) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color(preset.skyTop) }, horizon: { value: new THREE.Color(preset.horizon) } },
    vertexShader:
      'varying vec3 vPos; void main() { vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform vec3 top; uniform vec3 horizon; varying vec3 vPos; void main() { float h = clamp(vPos.y * 1.6, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.8)), 1.0); }',
  });
  return new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), material);
}

interface WorldEntry {
  scene: THREE.Scene;
  preset: LightPreset;
  charactersKey: string;
  characters: Map<string, CharacterEntry>;
}

interface CharacterEntry {
  spec: Scene3DCharacter;
  card: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  shadow: THREE.Mesh;
  textures: Map<string, THREE.CanvasTexture>;
  seed: number;
}

function buildWorld(spec: Scene3D): WorldEntry {
  const preset = LIGHTS[spec.light] ?? LIGHTS.day;
  const night = spec.light === 'night';
  const random = seededRandom(spec.seed ?? 1);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(preset.horizon, preset.fogNear, preset.fogFar);
  scene.add(skyDome(preset));

  const hemi = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(preset.sun, preset.sunIntensity);
  const az = (preset.azimuth * Math.PI) / 180;
  const el = (preset.elevation * Math.PI) / 180;
  sun.position.set(Math.cos(el) * Math.sin(az) * 40, Math.sin(el) * 40, Math.cos(el) * Math.cos(az) * 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const world = spec.world;
  if (world === 'room') {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 12),
      toon('#ffffff', groundTexture('#a8743f', '#7a5230', 3, 6)),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const wallMaterial = toon(night ? '#4a5170' : '#e9d8b8');
    const back = place(new THREE.Mesh(new THREE.BoxGeometry(14, 6, 0.2), wallMaterial), 0, 3, -5);
    const left = place(new THREE.Mesh(new THREE.BoxGeometry(0.2, 6, 12), wallMaterial), -7, 3, 1);
    const right = place(new THREE.Mesh(new THREE.BoxGeometry(0.2, 6, 12), wallMaterial), 7, 3, 1);
    [back, left, right].forEach((wall) => {
      wall.receiveShadow = true;
      scene.add(wall);
    });
    const windowPane = place(
      new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 1.8),
        new THREE.MeshBasicMaterial({ color: night ? '#1d2b55' : '#bfe0ff' }),
      ),
      2.4,
      3.2,
      -4.88,
    );
    scene.add(windowPane);
    scene.add(place(inked(new THREE.BoxGeometry(2.8, 0.12, 2), toon('#3a2a2a')), 2.4, 2.25, -4.8));
  } else {
    const grass = world === 'empty' ? '#9bbf7a' : '#7fb35e';
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(800, 800),
      toon('#ffffff', groundTexture(grass, '#5d8f46', 11, 160)),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
  }

  if (world === 'town') {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(120, 7), toon('#ffffff', cobbleTexture()));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.01, 0);
    road.receiveShadow = true;
    scene.add(road);
    // Two rows of houses: behind the street and, further away, a second row seen in wide shots.
    for (const [rowZ, count] of [
      [-8.5, 12],
      [-20, 14],
    ] as const) {
      let x = -32;
      for (let i = 0; i < count; i += 1) {
        const width = 4 + random() * 1.4;
        const height = [7, 8.4, 9.8][Math.floor(random() * 3)];
        const house = buildHouse(
          HOUSE_COLORS[Math.floor(random() * HOUSE_COLORS.length)],
          ROOF_COLORS[Math.floor(random() * ROOF_COLORS.length)],
          width,
          height,
          5,
          night,
        );
        house.position.set(x + width / 2, 0, rowZ - random() * 0.8);
        scene.add(house);
        x += width + 0.3 + random() * 0.8;
      }
    }
    for (let i = 0; i < 10; i += 1) {
      scene.add(place(buildTree(random, 0.9 + random() * 0.5), -40 + i * 9 + random() * 3, 0, -13.5));
    }
  } else if (world === 'park') {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(120, 3), toon('#d9c49a'));
    path.rotation.x = -Math.PI / 2;
    path.position.y = 0.01;
    scene.add(path);
    const pond = new THREE.Mesh(
      new THREE.CircleGeometry(5, 40),
      new THREE.MeshToonMaterial({ color: '#4f8fd0', gradientMap: toonGradient() }),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(9, 0.02, -9);
    scene.add(pond);
    for (let i = 0; i < 28; i += 1) {
      const x = -40 + random() * 80;
      const z = -6 - random() * 30;
      if (Math.hypot(x - 9, z + 9) > 6) {
        scene.add(place(buildTree(random, 0.8 + random() * 0.7), x, 0, z));
      }
    }
  }

  for (const prop of spec.props ?? []) {
    const object = buildProp(prop, random, night);
    object.position.set(prop.x, 0, prop.z);
    object.rotation.y = ((prop.rotation ?? 0) * Math.PI) / 180;
    object.scale.multiplyScalar(prop.scale ?? 1);
    scene.add(object);
  }

  return { scene, preset, charactersKey: '', characters: new Map() };
}

function hash(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  }
  return (value >>> 0) / 4294967296;
}

function syncCharacters(entry: WorldEntry, spec: Scene3D) {
  const key = JSON.stringify(spec.characters);
  if (entry.charactersKey === key) {
    return;
  }
  entry.characters.forEach((character) => {
    entry.scene.remove(character.card, character.shadow);
    character.textures.forEach((texture) => texture.dispose());
    character.card.material.dispose();
  });
  entry.characters.clear();
  for (const character of spec.characters) {
    const height = character.height ?? 1.7;
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(height * (TOON_WIDTH / TOON_HEIGHT), height),
      new THREE.MeshBasicMaterial({
        transparent: true,
        alphaTest: 0.4,
        color: entry.preset.cardTint,
        side: THREE.DoubleSide,
      }),
    );
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(height * 0.24, 24),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.32, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.2, 0.6, 1);
    entry.scene.add(card, shadow);
    entry.characters.set(character.id, {
      spec: character,
      card,
      shadow,
      textures: new Map(),
      seed: hash(character.id),
    });
  }
  entry.charactersKey = key;
}

function poseTexture(character: CharacterEntry, pose: ToonPose) {
  const key = `${pose.face}|${pose.step}|${pose.open ? 1 : 0}|${pose.blink ? 1 : 0}`;
  let texture = character.textures.get(key);
  if (!texture) {
    texture = canvasTexture(TOON_WIDTH, TOON_HEIGHT, (ctx) => drawToon(ctx, character.spec, pose));
    texture.anisotropy = 1;
    character.textures.set(key, texture);
  }
  return texture;
}

const worlds = new Map<string, WorldEntry>();
const MAX_WORLDS = 4;

function worldFor(spec: Scene3D) {
  const key = sceneWorldKey(spec);
  let entry = worlds.get(key);
  if (!entry) {
    entry = buildWorld(spec);
    worlds.set(key, entry);
    while (worlds.size > MAX_WORLDS) {
      const [oldKey, old] = worlds.entries().next().value as [string, WorldEntry];
      disposeWorld(old);
      worlds.delete(oldKey);
    }
  } else {
    // Most recently used goes last.
    worlds.delete(key);
    worlds.set(key, entry);
  }
  return entry;
}

function disposeWorld(entry: WorldEntry) {
  entry.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    materials.forEach((material) => {
      (material as THREE.MeshToonMaterial).map?.dispose();
      material.dispose();
    });
  });
  entry.characters.forEach((character) => character.textures.forEach((texture) => texture.dispose()));
}

const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1200);

/** Renders the scene at `time` and returns the WebGL canvas (width x height), or null without WebGL. */
export function renderScene3D(spec: Scene3D, time: number, width: number, height: number): HTMLCanvasElement | null {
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
  }
  const entry = worldFor(spec);
  syncCharacters(entry, spec);

  const view = cameraAt(spec, time);
  camera.fov = view.fov;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.position.set(...view.position);
  camera.up.set(0, 1, 0);
  camera.lookAt(...view.target);
  camera.rotateZ((view.roll * Math.PI) / 180);

  entry.characters.forEach((character) => {
    const state = characterAt(character.spec, time);
    character.card.visible = state.visible;
    character.shadow.visible = state.visible;
    if (!state.visible) {
      return;
    }
    const height = character.spec.height ?? 1.7;
    const step = state.walking ? Math.floor(state.phase * 4) % 4 : 0;
    const blink = (time + character.seed * 3.1) % 3.1 < 0.12;
    const open = state.face === 'talking' && Math.floor(time * 8) % 2 === 0;
    const material = character.card.material;
    const texture = poseTexture(character, { face: state.face, step, open, blink });
    if (material.map !== texture) {
      material.map = texture;
      material.needsUpdate = true;
    }
    character.card.position.set(state.x, height / 2, state.z);
    // Cards always face the camera (around the vertical axis) and turn to where they walk.
    character.card.rotation.set(0, Math.atan2(camera.position.x - state.x, camera.position.z - state.z), 0);
    character.card.scale.x = state.heading < 0 ? -1 : 1;
    character.shadow.position.set(state.x, 0.02, state.z);
  });

  gl.render(entry.scene, camera);
  return gl.domElement;
}

export { renderExplainer3D } from './studio';
