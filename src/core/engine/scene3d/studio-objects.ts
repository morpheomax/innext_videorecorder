/**
 * Objects of the 3D explainer studio, one builder per kind, all made of primitives in one
 * consistent look (rounded edges, matte colors, glowing screens and lights). Each builder puts the
 * object's base center (or, for wall and ceiling objects, its center) at the origin, facing +z,
 * and returns the parts the renderer animates (LEDs, a screen, a rotor, a robot's joints…).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ExplainerObject } from '../../../features/editor/model/motion/explainer-worlds';
import { appScreen, canvasTexture, facadeTexture, glowing, pipe, productsTexture, put, shadowed, standard, whiteboardTexture } from './studio-kit';
import { buildPerson, type PersonRig } from './studio-people';

export type GlowMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

export interface Built {
  group: THREE.Group;
  leds: GlowMesh[];
  /** Named moving parts: screen, rotor, items, turret, shoulder, elbow, bars, spin. */
  parts: Record<string, THREE.Object3D>;
  rig?: PersonRig;
}

/** Textures shared by every object of a world. */
export interface Kit {
  rackFront: THREE.Texture;
  screens: { normal: THREE.Texture; alarm: THREE.Texture };
  exitSign: THREE.Texture;
  sky: THREE.Texture;
  accent: string;
}

const rounded = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, segments = 28) => new THREE.CylinderGeometry(top, bottom, h, segments);
const sphere = (r: number, w = 24, h = 16) => new THREE.SphereGeometry(r, w, h);

const steel = () => standard('#b8c0cc', 0.25, 1);
const red = () => standard('#c81e1e', 0.3, 0.15, { envMapIntensity: 1.2 });

// ----- data center and fire safety -----

function rack(kit: Kit, index: number): Built {
  const group = new THREE.Group();
  const leds: GlowMesh[] = [];
  put(group, new THREE.Mesh(rounded(0.8, 2.1, 1.1, 0.035), standard('#2a313d', 0.42, 0.55)), 0, 1.05, 0);
  put(group, new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.96), standard('#ffffff', 0.5, 0.3, { map: kit.rackFront })), 0, 1.05, 0.552);
  const rear = put(group, new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.96), standard('#8a93a3', 0.6, 0.3, { map: kit.rackFront })), 0, 1.05, -0.552);
  rear.rotation.y = Math.PI;
  for (let unit = 0; unit < 9; unit += 1) {
    const color = (unit + index) % 5 === 0 ? '#f59e0b' : unit % 3 === 0 ? '#22d3ee' : '#34d399';
    leds.push(put(group, new THREE.Mesh(box(0.035, 0.02, 0.01), glowing(color, 2.2)), 0.25, 0.22 + unit * 0.2, 0.56));
  }
  put(group, new THREE.Mesh(box(0.62, 0.02, 0.9), standard('#151a22', 0.8)), 0, 2.11, 0);
  return { group, leds, parts: {} };
}

function gasCylinder(): Built {
  const group = new THREE.Group();
  const paint = red();
  put(group, new THREE.Mesh(cylinder(0.3, 0.3, 1.45, 40), paint), 0, 0.72, 0);
  put(group, new THREE.Mesh(new THREE.SphereGeometry(0.3, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), paint), 0, 1.44, 0);
  put(group, new THREE.Mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.28, 40, 1, true), standard('#f8fafc', 0.5)), 0, 0.95, 0);
  put(group, new THREE.Mesh(cylinder(0.07, 0.09, 0.22, 20), steel()), 0, 1.84, 0);
  const gauge = put(group, new THREE.Mesh(cylinder(0.07, 0.07, 0.03, 24), standard('#f1f5f9', 0.3, 0.2)), 0.12, 1.8, 0.05);
  gauge.rotation.x = Math.PI / 2;
  return { group, leds: [], parts: {} };
}

function nozzle(): Built {
  const group = new THREE.Group();
  group.add(pipe(new THREE.Vector3(0, 0.35, 0), new THREE.Vector3(0, 0.05, 0), 0.03, red()));
  put(group, new THREE.Mesh(cylinder(0.06, 0.08, 0.1, 20), steel()));
  return { group, leds: [], parts: {} };
}

function detector(): Built {
  const group = new THREE.Group();
  put(group, new THREE.Mesh(cylinder(0.16, 0.18, 0.09, 32), standard('#f4f6f9', 0.45)));
  const led = put(group, new THREE.Mesh(sphere(0.022, 12, 8), glowing('#ef4444', 0.4)), 0.09, -0.05, 0.05);
  return { group, leds: [led], parts: {} };
}

function panel(kit: Kit): Built {
  const group = new THREE.Group();
  put(group, new THREE.Mesh(rounded(1, 1.2, 0.22, 0.03), standard('#e7e2d6', 0.55)));
  const screen = put(
    group,
    new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.42), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveMap: kit.screens.normal, emissiveIntensity: 1.1, map: kit.screens.normal, roughness: 0.3 })),
    0,
    0.2,
    0.115,
  );
  screen.name = 'screen';
  const leds = ['#22c55e', '#f59e0b', '#ef4444'].map((color, index) => put(group, new THREE.Mesh(sphere(0.03, 12, 8), glowing(color, index === 0 ? 2 : 0.15)), -0.22 + index * 0.22, -0.28, 0.12));
  return { group, leds, parts: { screen } };
}

function door(kit: Kit): Built {
  const group = new THREE.Group();
  put(group, new THREE.Mesh(box(1.3, 2.4, 0.1), standard('#94a3b8', 0.4, 0.6)), 0, 1.2, 0);
  put(group, new THREE.Mesh(box(1.1, 2.25, 0.12), standard('#cbd5e1', 0.5, 0.2)), 0, 1.13, 0);
  put(group, new THREE.Mesh(box(0.7, 0.05, 0.08), standard('#e2e8f0', 0.25, 1)), 0, 1.05, 0.09);
  put(group, new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.23), new THREE.MeshStandardMaterial({ map: kit.exitSign, emissive: '#ffffff', emissiveMap: kit.exitSign, emissiveIntensity: 1.6 })), 0, 2.62, 0.04);
  return { group, leds: [], parts: {} };
}

function strobe(): Built {
  const group = new THREE.Group();
  put(group, new THREE.Mesh(box(0.3, 0.12, 0.14), standard('#e5e7eb', 0.5)));
  const lens = put(group, new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), glowing('#ff2a2a', 0.1, { color: '#3f0a0a', transparent: true, opacity: 0.92 })), 0, 0, 0.07);
  lens.rotation.x = Math.PI / 2;
  return { group, leds: [lens], parts: {} };
}

// ----- office and home -----

function screenMesh(w: number, h: number, texture: THREE.Texture) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: '#ffffff', map: texture, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: 0.9, roughness: 0.3 }));
}

function tableTop(group: THREE.Group, w: number, h: number, d: number, top: THREE.Material, legs: THREE.Material) {
  put(group, new THREE.Mesh(rounded(w, 0.05, d, 0.02), top), 0, h - 0.025, 0);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => put(group, new THREE.Mesh(box(0.05, h - 0.05, 0.05), legs), sx * (w / 2 - 0.08), (h - 0.05) / 2, sz * (d / 2 - 0.08))));
}

function desk(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  tableTop(group, w, h, d, standard('#f3efe8', 0.5), standard('#475569', 0.4, 0.6));
  put(group, new THREE.Mesh(box(0.08, 0.28, 0.08), standard('#334155', 0.4, 0.5)), 0, h + 0.14, -d / 2 + 0.2);
  put(group, new THREE.Mesh(rounded(0.7, 0.44, 0.04, 0.015), standard('#111827', 0.4, 0.3)), 0, h + 0.42, -d / 2 + 0.2);
  const screen = put(group, screenMesh(0.64, 0.38, appScreen(object.variant ?? 0)), 0, h + 0.42, -d / 2 + 0.222);
  put(group, new THREE.Mesh(rounded(0.46, 0.02, 0.16, 0.008), standard('#e5e7eb', 0.5)), 0, h + 0.012, 0.08);
  put(group, new THREE.Mesh(rounded(0.07, 0.02, 0.11, 0.008), standard('#e5e7eb', 0.5)), 0.34, h + 0.012, 0.1);
  put(group, new THREE.Mesh(cylinder(0.04, 0.035, 0.1, 16), standard(['#f97316', '#0ea5e9', '#22c55e', '#e11d48'][(object.variant ?? 0) % 4], 0.5)), -0.55, h + 0.05, 0.12);
  return { group, leds: [], parts: { screen } };
}

function chair(): Built {
  const group = new THREE.Group();
  const fabric = standard('#1f2937', 0.8);
  put(group, new THREE.Mesh(rounded(0.5, 0.08, 0.48, 0.03), fabric), 0, 0.48, 0);
  put(group, new THREE.Mesh(rounded(0.48, 0.5, 0.06, 0.03), fabric), 0, 0.8, -0.23);
  put(group, new THREE.Mesh(cylinder(0.03, 0.03, 0.38, 12), steel()), 0, 0.26, 0);
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2;
    const spoke = put(group, new THREE.Mesh(box(0.04, 0.03, 0.28), standard('#334155', 0.4, 0.5)), Math.sin(angle) * 0.13, 0.05, Math.cos(angle) * 0.13);
    spoke.rotation.y = angle;
  }
  return { group, leds: [], parts: {} };
}

function table(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const woods = ['#f1f5f9', '#b07d52', '#c99a6b'];
  tableTop(group, w, h, d, standard(woods[(object.variant ?? 0) % woods.length], 0.5), standard('#64748b', 0.4, 0.5));
  if ((object.variant ?? 0) === 0) {
    put(group, new THREE.Mesh(rounded(0.4, 0.02, 0.3, 0.008), standard('#334155', 0.4, 0.3)), 0.3, h + 0.01, 0);
  }
  if ((object.variant ?? 0) === 1) {
    put(group, new THREE.Mesh(cylinder(0.06, 0.05, 0.12, 16), standard('#f8fafc', 0.4)), -0.3, h + 0.06, 0);
  }
  return { group, leds: [], parts: {} };
}

function plant(object: ExplainerObject): Built {
  const group = new THREE.Group();
  put(group, new THREE.Mesh(cylinder(0.2, 0.15, 0.36, 24), standard('#c2703d', 0.7)), 0, 0.18, 0);
  put(group, new THREE.Mesh(cylinder(0.18, 0.18, 0.03, 24), standard('#3f2a1d', 0.9)), 0, 0.35, 0);
  const greens = ['#2f855a', '#38a169', '#276749', '#48bb78'];
  const leaves: Array<[number, number, number, number]> = [[0, 0.75, 0, 0.26], [0.14, 0.62, 0.06, 0.2], [-0.12, 0.66, -0.04, 0.21], [0.03, 1.0, 0.04, 0.19], [-0.06, 0.88, 0.1, 0.16]];
  leaves.forEach(([x, y, z, r], index) => put(group, new THREE.Mesh(sphere(r, 18, 12), standard(greens[(index + (object.variant ?? 0)) % greens.length], 0.75)), x, y * (object.size[1] / 1.3), z));
  return { group, leds: [], parts: {} };
}

function shelf(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const variant = object.variant ?? 0;
  if (variant === 1) {
    // Pallet racking: orange uprights, blue beams, boxes on pallets.
    const upright = standard('#f97316', 0.5, 0.3);
    const beam = standard('#1d4ed8', 0.45, 0.4);
    [-w / 2, 0, w / 2].forEach((x) => [-d / 2, d / 2].forEach((z) => put(group, new THREE.Mesh(box(0.08, h, 0.08), upright), x, h / 2, z)));
    [0.15, h / 2, h - 0.1].forEach((y, level) => {
      [-d / 2, d / 2].forEach((z) => put(group, new THREE.Mesh(box(w, 0.1, 0.06), beam), 0, y, z));
      if (level < 2) {
        [-w / 4, w / 4].forEach((x, i) => {
          put(group, new THREE.Mesh(box(w / 2 - 0.25, 0.1, d - 0.1), standard('#b7894d', 0.8)), x, y + 0.1, 0);
          put(group, new THREE.Mesh(rounded(w / 2 - 0.35, h / 2 - 0.45, d - 0.2, 0.02), standard(i % 2 ? '#c8a27a' : '#d4b48c', 0.85)), x, y + 0.15 + (h / 2 - 0.45) / 2, 0);
        });
      }
    });
    return { group, leds: [], parts: {} };
  }
  if (variant >= 3) {
    // Store gondola: a white unit with products on both faces.
    put(group, new THREE.Mesh(rounded(w, h, 0.12, 0.02), standard('#f8fafc', 0.5)), 0, h / 2, 0);
    put(group, new THREE.Mesh(rounded(w, 0.12, d, 0.02), standard('#e2e8f0', 0.5)), 0, 0.06, 0);
    const products = productsTexture(variant - 3);
    [0.42, 0.9, 1.38].forEach((y) => {
      put(group, new THREE.Mesh(box(w - 0.04, 0.03, d), standard('#e2e8f0', 0.4, 0.2)), 0, y, 0);
      [1, -1].forEach((side) => {
        const face = put(group, new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, 0.4), standard('#ffffff', 0.6, 0, { map: products })), 0, y + 0.22, side * (d / 2 - 0.08));
        face.rotation.y = side > 0 ? 0 : Math.PI;
      });
    });
    put(group, new THREE.Mesh(box(w, 0.22, 0.02), glowing(kitColor(variant), 0.5, { color: kitColor(variant) })), 0, h - 0.1, d / 2 - 0.4);
    return { group, leds: [], parts: {} };
  }
  // Bookshelf (office) or a lab cabinet with bottles.
  const frame = standard(variant === 2 ? '#f1f5f9' : '#e9dcc9', 0.6);
  put(group, new THREE.Mesh(box(w, h, 0.04), frame), 0, h / 2, -d / 2 + 0.02);
  [-w / 2, w / 2].forEach((x) => put(group, new THREE.Mesh(box(0.04, h, d), frame), x, h / 2, 0));
  const books = ['#2563eb', '#dc2626', '#f59e0b', '#059669', '#7c3aed', '#0891b2', '#e11d48'];
  [0.04, h * 0.34, h * 0.67, h - 0.02].forEach((y, level) => {
    put(group, new THREE.Mesh(box(w, 0.04, d), frame), 0, y, 0);
    if (level < 3) {
      for (let i = 0; i < 9; i += 1) {
        const tall = 0.26 + ((i * 5 + level) % 3) * 0.04;
        const material = variant === 2 ? standard(['#bfdbfe', '#bbf7d0', '#fde68a'][i % 3], 0.2, 0, { transparent: true, opacity: 0.85 }) : standard(books[(i + level * 3) % books.length], 0.7);
        const geometry = variant === 2 ? cylinder(0.05, 0.05, tall * 0.8, 14) : box(0.1, tall, d * 0.7);
        put(group, new THREE.Mesh(geometry, material), -w / 2 + 0.16 + i * ((w - 0.3) / 8), y + 0.02 + (variant === 2 ? tall * 0.4 : tall / 2), 0);
      }
    }
  });
  return { group, leds: [], parts: {} };
}

const kitColor = (variant: number) => ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'][variant % 6];

function windowFrame(object: ExplainerObject, kit: Kit): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const frame = standard('#f8fafc', 0.45);
  put(group, new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, h - 0.1), new THREE.MeshStandardMaterial({ map: kit.sky, emissive: '#ffffff', emissiveMap: kit.sky, emissiveIntensity: 0.75, roughness: 0.1 })), 0, 0, 0.01);
  [[w, 0.07, 0, h / 2], [w, 0.07, 0, -h / 2], [0.07, h, -w / 2, 0], [0.07, h, w / 2, 0], [0.05, h, 0, 0]].forEach(([bw, bh, x, y]) => put(group, new THREE.Mesh(box(bw, bh, 0.08), frame), x, y, 0.03));
  put(group, new THREE.Mesh(box(w + 0.1, 0.06, 0.18), frame), 0, -h / 2 - 0.02, 0.08);
  return { group, leds: [], parts: {} };
}

function whiteboard(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  put(group, new THREE.Mesh(rounded(w + 0.08, h + 0.08, 0.05, 0.02), standard('#cbd5e1', 0.35, 0.6)));
  put(group, new THREE.Mesh(new THREE.PlaneGeometry(w, h), standard('#ffffff', 0.25, 0, { map: whiteboardTexture() })), 0, 0, 0.03);
  put(group, new THREE.Mesh(box(w * 0.6, 0.03, 0.08), standard('#cbd5e1', 0.35, 0.6)), 0, -h / 2 - 0.04, 0.05);
  return { group, leds: [], parts: {} };
}

function sofa(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, , d] = object.size;
  const fabric = standard('#4f6d8f', 0.9);
  const cushion = standard('#5b7ba0', 0.9);
  put(group, new THREE.Mesh(rounded(w, 0.32, d, 0.06), fabric), 0, 0.26, 0);
  put(group, new THREE.Mesh(rounded(w, 0.5, 0.22, 0.08), fabric), 0, 0.62, -d / 2 + 0.11);
  [-1, 1].forEach((side) => put(group, new THREE.Mesh(rounded(0.2, 0.36, d, 0.06), fabric), side * (w / 2 - 0.1), 0.56, 0));
  [-0.5, 0.5].forEach((x) => put(group, new THREE.Mesh(rounded(w / 2 - 0.22, 0.12, d - 0.3, 0.05), cushion), x * (w / 2 - 0.15), 0.48, 0.08));
  put(group, new THREE.Mesh(rounded(0.36, 0.3, 0.12, 0.05), standard('#f59e0b', 0.9)), -w / 2 + 0.45, 0.68, -d / 2 + 0.3);
  return { group, leds: [], parts: {} };
}

function tv(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  put(group, new THREE.Mesh(rounded(w, h, 0.05, 0.015), standard('#0b0f17', 0.3, 0.3)));
  const screen = put(group, screenMesh(w - 0.06, h - 0.06, appScreen(2)), 0, 0, 0.027);
  put(group, new THREE.Mesh(rounded(w * 0.9, 0.36, 0.42, 0.03), standard('#e9dcc9', 0.6)), 0, -1.22, 0.2);
  return { group, leds: [], parts: { screen } };
}

function kitchen(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  put(group, new THREE.Mesh(rounded(w, h - 0.05, d, 0.02), standard('#f8fafc', 0.5)), 0, (h - 0.05) / 2, 0);
  put(group, new THREE.Mesh(box(w + 0.04, 0.05, d + 0.04), standard('#334155', 0.3, 0.2)), 0, h - 0.025, 0);
  for (let i = 0; i < 4; i += 1) {
    put(group, new THREE.Mesh(box(0.02, h - 0.2, 0.01), standard('#cbd5e1', 0.5)), -w / 2 + (i + 1) * (w / 5), h / 2 - 0.05, d / 2 + 0.005);
  }
  // Stove with two burners (the usual source of kitchen smoke).
  put(group, new THREE.Mesh(box(0.7, 0.02, 0.5), standard('#111827', 0.3, 0.4)), 0.5, h + 0.01, 0);
  [-0.15, 0.15].forEach((x) => put(group, new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 8, 24), glowing('#f97316', 0.3)), 0.5 + x, h + 0.025, 0).rotation.set(Math.PI / 2, 0, 0));
  put(group, new THREE.Mesh(cylinder(0.13, 0.12, 0.12, 20), standard('#94a3b8', 0.3, 0.8)), 0.35, h + 0.08, 0);
  put(group, new THREE.Mesh(rounded(w, 0.6, 0.36, 0.02), standard('#e2e8f0', 0.5)), 0, 2.15, -d / 2 + 0.18);
  put(group, new THREE.Mesh(cylinder(0.04, 0.04, 0.3, 12), steel()), -0.8, h + 0.15, -0.2);
  return { group, leds: [], parts: {} };
}

function lamp(): Built {
  const group = new THREE.Group();
  put(group, new THREE.Mesh(cylinder(0.2, 0.22, 0.04, 24), standard('#1f2937', 0.4, 0.5)), 0, 0.02, 0);
  put(group, new THREE.Mesh(cylinder(0.02, 0.02, 1.4, 12), standard('#1f2937', 0.4, 0.5)), 0, 0.72, 0);
  put(group, new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 0.3, 24, 1, true), glowing('#ffd59a', 1.1, { color: '#fff1d6', side: THREE.DoubleSide })), 0, 1.5, 0);
  return { group, leds: [], parts: {} };
}

// ----- lab -----

function bench(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  put(group, new THREE.Mesh(rounded(w, h - 0.06, d - 0.06, 0.02), standard('#e2e8f0', 0.5)), 0, (h - 0.06) / 2, 0);
  put(group, new THREE.Mesh(box(w + 0.04, 0.06, d), standard('#1f2937', 0.25, 0.1)), 0, h - 0.03, 0);
  for (let i = 0; i < 4; i += 1) {
    put(group, new THREE.Mesh(box(0.15, 0.02, 0.01), standard('#94a3b8', 0.3, 0.8)), -w / 2 + (i + 0.5) * (w / 4), h - 0.2, d / 2 - 0.025);
  }
  put(group, new THREE.Mesh(box(w, 0.5, 0.06), standard('#e2e8f0', 0.5)), 0, h + 0.25, -d / 2 + 0.05);
  put(group, new THREE.Mesh(box(w, 0.03, 0.26), standard('#e2e8f0', 0.5)), 0, h + 0.5, -d / 2 + 0.15);
  return { group, leds: [], parts: {} };
}

function flask(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const colors = ['#22d3ee', '#a3e635', '#f472b6', '#fbbf24'];
  const glass = new THREE.MeshStandardMaterial({ color: '#e0f2fe', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
  put(group, new THREE.Mesh(cylinder(0.035, 0.12, 0.2, 28), glass), 0, 0.1, 0);
  put(group, new THREE.Mesh(cylinder(0.035, 0.035, 0.12, 20), glass), 0, 0.26, 0);
  const liquid = put(group, new THREE.Mesh(cylinder(0.072, 0.112, 0.11, 28), glowing(colors[(object.variant ?? 0) % colors.length], 0.8, { color: colors[(object.variant ?? 0) % colors.length] })), 0, 0.058, 0);
  liquid.renderOrder = -1;
  return { group, leds: [liquid], parts: {} };
}

function microscope(): Built {
  const group = new THREE.Group();
  const body = standard('#f1f5f9', 0.4);
  const dark = standard('#1f2937', 0.4, 0.4);
  put(group, new THREE.Mesh(rounded(0.3, 0.05, 0.34, 0.02), body), 0, 0.025, 0);
  put(group, new THREE.Mesh(rounded(0.07, 0.36, 0.08, 0.02), body), 0, 0.22, -0.1);
  put(group, new THREE.Mesh(box(0.2, 0.02, 0.16), dark), 0, 0.17, 0.04);
  const tube = put(group, new THREE.Mesh(cylinder(0.035, 0.03, 0.26, 18), dark), 0, 0.36, 0);
  tube.rotation.x = -0.45;
  put(group, new THREE.Mesh(cylinder(0.022, 0.022, 0.08, 14), steel()), 0, 0.22, 0.04);
  return { group, leds: [], parts: {} };
}

function hood(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const white = standard('#f1f5f9', 0.5);
  put(group, new THREE.Mesh(rounded(w, 0.9, d, 0.02), white), 0, 0.45, 0);
  put(group, new THREE.Mesh(box(w, 0.05, d), standard('#1f2937', 0.25)), 0, 0.92, 0);
  [-w / 2 + 0.05, w / 2 - 0.05].forEach((x) => put(group, new THREE.Mesh(box(0.1, h - 0.9, d), white), x, 0.9 + (h - 0.9) / 2, 0));
  put(group, new THREE.Mesh(box(w, 0.4, d), white), 0, h - 0.2, 0);
  put(group, new THREE.Mesh(box(w - 0.2, h - 1.3, 0.02), new THREE.MeshPhysicalMaterial({ color: '#dbeafe', roughness: 0.05, transparent: true, opacity: 0.35 })), 0, 0.95 + (h - 1.3) / 2, d / 2 - 0.05);
  put(group, new THREE.Mesh(box(w - 0.3, 0.04, 0.3), glowing('#e0f2fe', 1.3)), 0, h - 0.42, 0);
  put(group, new THREE.Mesh(cylinder(0.18, 0.18, 0.8, 20), steel()), 0, h + 0.4, -0.1);
  return { group, leds: [], parts: {} };
}

// ----- factory -----

function machine(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const colors = ['#3b6ea5', '#2f855a'];
  const paint = standard(colors[(object.variant ?? 0) % colors.length], 0.45, 0.3);
  put(group, new THREE.Mesh(rounded(w, h, d, 0.08), paint), 0, h / 2, 0);
  put(group, new THREE.Mesh(rounded(w * 0.6, h * 0.4, 0.06, 0.02), standard('#e2e8f0', 0.4)), 0, h * 0.62, d / 2 + 0.01);
  const screen = put(group, screenMesh(w * 0.34, h * 0.2, appScreen((object.variant ?? 0) + 1)), -w * 0.1, h * 0.66, d / 2 + 0.045);
  const leds = ['#22c55e', '#f59e0b', '#ef4444'].map((color, index) => put(group, new THREE.Mesh(cylinder(0.07, 0.07, 0.12, 16), glowing(color, index === 0 ? 2 : 0.15)), w / 2 - 0.25, h + 0.08 + index * 0.13, d / 2 - 0.25));
  put(group, new THREE.Mesh(box(0.18, 0.18, 0.04), glowing('#ef4444', 0.6)), w * 0.22, h * 0.62, d / 2 + 0.05);
  put(group, new THREE.Mesh(box(0.06, h * 0.4, 0.06), standard('#1f2937', 0.5)), w * 0.36, h * 0.6, d / 2 + 0.03);
  put(group, new THREE.Mesh(box(w + 0.02, 0.7, 1.2), standard('#111827', 0.8)), 0, 0.62, 0);
  return { group, leds, parts: { screen } };
}

function conveyor(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const frame = standard('#64748b', 0.4, 0.6);
  put(group, new THREE.Mesh(box(w, 0.08, d), standard('#1f2937', 0.85)), 0, h, 0);
  [-d / 2, d / 2].forEach((z) => put(group, new THREE.Mesh(box(w, 0.14, 0.06), standard('#facc15', 0.5)), 0, h + 0.04, z));
  for (let x = -w / 2 + 0.3; x <= w / 2; x += 1.6) {
    [-d / 2 + 0.05, d / 2 - 0.05].forEach((z) => put(group, new THREE.Mesh(box(0.08, h, 0.08), frame), x, h / 2, z));
  }
  [-w / 2, w / 2].forEach((x) => {
    const roller = put(group, new THREE.Mesh(cylinder(0.08, 0.08, d, 18), steel()), x, h, 0);
    roller.rotation.x = Math.PI / 2;
  });
  const items = put(group, new THREE.Group());
  for (let i = 0; i < 6; i += 1) {
    put(items, new THREE.Mesh(rounded(0.5, 0.36, 0.5, 0.02), standard(i % 2 ? '#c8a27a' : '#d4b48c', 0.85)), 0, h + 0.22, 0);
  }
  return { group, leds: [], parts: { items } };
}

function robot(kit: Kit): Built {
  const group = new THREE.Group();
  const orange = standard('#f97316', 0.4, 0.2);
  const dark = standard('#1f2937', 0.4, 0.5);
  put(group, new THREE.Mesh(cylinder(0.36, 0.42, 0.3, 32), dark), 0, 0.15, 0);
  const turret = put(group, new THREE.Group(), 0, 0.3, 0);
  put(turret, new THREE.Mesh(rounded(0.5, 0.35, 0.5, 0.06), orange), 0, 0.17, 0);
  const shoulder = put(turret, new THREE.Group(), 0, 0.38, 0);
  put(shoulder, new THREE.Mesh(cylinder(0.13, 0.13, 0.5, 24), dark), 0, 0, 0).rotation.z = Math.PI / 2;
  put(shoulder, new THREE.Mesh(rounded(0.2, 0.8, 0.22, 0.06), orange), 0, 0.4, 0);
  const elbow = put(shoulder, new THREE.Group(), 0, 0.8, 0);
  put(elbow, new THREE.Mesh(cylinder(0.1, 0.1, 0.32, 20), dark), 0, 0, 0).rotation.z = Math.PI / 2;
  put(elbow, new THREE.Mesh(rounded(0.16, 0.62, 0.16, 0.05), orange), 0, 0.31, 0);
  put(elbow, new THREE.Mesh(cylinder(0.07, 0.07, 0.12, 16), dark), 0, 0.66, 0);
  [-0.06, 0.06].forEach((x) => put(elbow, new THREE.Mesh(box(0.03, 0.14, 0.06), steel()), x, 0.78, 0));
  const led = put(turret, new THREE.Mesh(sphere(0.035, 12, 8), glowing(kit.accent, 1.8)), 0.2, 0.25, 0.2);
  return { group, leds: [led], parts: { turret, shoulder, elbow } };
}

function tank(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const r = w / 2;
  const metal = standard('#cfd6df', 0.3, 0.8);
  put(group, new THREE.Mesh(cylinder(r, r, h - r * 0.6, 40), metal), 0, 0.4 + (h - r * 0.6) / 2, 0);
  put(group, new THREE.Mesh(new THREE.SphereGeometry(r, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2), metal), 0, 0.4 + h - r * 0.6, 0).scale.y = 0.6;
  put(group, new THREE.Mesh(new THREE.CylinderGeometry(r + 0.01, r + 0.01, 0.4, 40, 1, true), standard('#1d4ed8', 0.5)), 0, h * 0.55, 0);
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    put(group, new THREE.Mesh(box(0.08, 0.5, 0.08), standard('#475569', 0.4, 0.6)), Math.sin(angle) * r * 0.8, 0.25, Math.cos(angle) * r * 0.8);
  }
  [-0.15, 0.15].forEach((x) => put(group, new THREE.Mesh(box(0.03, h - 0.6, 0.03), standard('#facc15', 0.5)), x, 0.4 + (h - 0.6) / 2, r + 0.08));
  return { group, leds: [], parts: {} };
}

function pallet(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  put(group, new THREE.Mesh(box(w, 0.14, d), standard('#b7894d', 0.8)), 0, 0.07, 0);
  const tones = ['#c8a27a', '#d4b48c', '#bf9a70'];
  [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]].forEach(([x, z], i) => put(group, new THREE.Mesh(rounded(w / 2 - 0.06, (h - 0.14) / 2 - 0.02, d / 2 - 0.06, 0.02), standard(tones[i % 3], 0.85)), x * w, 0.14 + (h - 0.14) / 4, z * d));
  put(group, new THREE.Mesh(rounded(w / 2 - 0.06, (h - 0.14) / 2 - 0.02, d / 2 - 0.06, 0.02), standard(tones[1], 0.85)), -0.25 * w, 0.14 + ((h - 0.14) * 3) / 4, 0.25 * d);
  return { group, leds: [], parts: {} };
}

// ----- store -----

function counter(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  put(group, new THREE.Mesh(rounded(w, h - 0.05, d, 0.03), standard('#334155', 0.5)), 0, (h - 0.05) / 2, 0);
  put(group, new THREE.Mesh(box(w + 0.06, 0.05, d + 0.06), standard('#f8fafc', 0.35)), 0, h - 0.025, 0);
  put(group, new THREE.Mesh(box(w * 0.5, 0.02, d * 0.6), standard('#111827', 0.8)), -w * 0.2, h + 0.01, 0);
  put(group, new THREE.Mesh(box(0.08, 0.3, 0.08), standard('#1f2937', 0.4)), w * 0.3, h + 0.15, -0.1);
  put(group, new THREE.Mesh(rounded(0.42, 0.3, 0.04, 0.01), standard('#111827', 0.4)), w * 0.3, h + 0.42, -0.1).rotation.x = -0.25;
  const screen = put(group, screenMesh(0.36, 0.24, appScreen(3)), w * 0.3, h + 0.425, -0.075);
  screen.rotation.x = -0.25;
  put(group, new THREE.Mesh(box(w, 0.1, 0.02), glowing('#22c55e', 0.4, { color: '#22c55e' })), 0, h - 0.2, d / 2 + 0.01);
  return { group, leds: [], parts: { screen } };
}

function fridge(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  put(group, new THREE.Mesh(rounded(w, h, d, 0.03), standard('#e2e8f0', 0.4, 0.4)), 0, h / 2, 0);
  const products = productsTexture(1);
  [0.45, 0.95, 1.45].forEach((y) => put(group, new THREE.Mesh(new THREE.PlaneGeometry(w - 0.2, 0.42), new THREE.MeshStandardMaterial({ map: products, emissive: '#ffffff', emissiveMap: products, emissiveIntensity: 0.55 })), 0, y + 0.2, d / 2 + 0.005));
  put(group, new THREE.Mesh(box(w - 0.1, h - 0.25, 0.02), new THREE.MeshPhysicalMaterial({ color: '#dbeafe', roughness: 0.05, transparent: true, opacity: 0.25 })), 0, h / 2, d / 2 + 0.02);
  [-w / 6, w / 6].forEach((x) => put(group, new THREE.Mesh(box(0.04, h - 0.2, 0.06), standard('#94a3b8', 0.3, 0.8)), x, h / 2, d / 2 + 0.03));
  put(group, new THREE.Mesh(box(w, 0.2, 0.04), glowing('#38bdf8', 1.2, { color: '#38bdf8' })), 0, h - 0.12, d / 2 + 0.03);
  return { group, leds: [], parts: {} };
}

function cart(): Built {
  const group = new THREE.Group();
  const wire = standard('#cbd5e1', 0.3, 0.9);
  put(group, new THREE.Mesh(box(0.56, 0.4, 0.8), new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.3, metalness: 0.9, wireframe: true })), 0, 0.72, 0);
  put(group, new THREE.Mesh(box(0.56, 0.02, 0.8), wire), 0, 0.52, 0);
  put(group, new THREE.Mesh(cylinder(0.02, 0.02, 0.56, 10), standard('#ef4444', 0.5)), 0, 1.0, -0.45).rotation.z = Math.PI / 2;
  [[-0.24, -0.34], [0.24, -0.34], [-0.24, 0.34], [0.24, 0.34]].forEach(([x, z]) => {
    put(group, new THREE.Mesh(box(0.02, 0.5, 0.02), wire), x, 0.27, z);
    put(group, new THREE.Mesh(cylinder(0.05, 0.05, 0.03, 14), standard('#1f2937', 0.6)), x, 0.05, z).rotation.z = Math.PI / 2;
  });
  put(group, new THREE.Mesh(rounded(0.2, 0.18, 0.2, 0.02), standard('#f59e0b', 0.7)), 0.1, 0.62, 0.15);
  return { group, leds: [], parts: {} };
}

// ----- city -----

function building(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const facade = facadeTexture(object.variant ?? 0, Math.round(h / 1.1));
  const side = new THREE.MeshStandardMaterial({ map: facade, roughness: 0.55, emissive: '#ffffff', emissiveMap: facade, emissiveIntensity: 0.08 });
  put(group, new THREE.Mesh(rounded(w, h, d, 0.06), [side, side, standard('#94a3b8', 0.6), side, side, side]), 0, h / 2, 0);
  put(group, new THREE.Mesh(box(w + 0.1, 0.15, d + 0.1), standard('#64748b', 0.5)), 0, h + 0.07, 0);
  put(group, new THREE.Mesh(rounded(w * 0.35, 0.5, d * 0.35, 0.04), standard('#cbd5e1', 0.5, 0.4)), w * 0.18, h + 0.4, -d * 0.15);
  put(group, new THREE.Mesh(box(w * 0.5, 0.6, 0.05), standard('#334155', 0.3, 0.3)), 0, 0.3, d / 2 + 0.01);
  return { group, leds: [], parts: {} };
}

function house(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const walls = ['#f8e7cf', '#dbeafe', '#fce7f3'][(object.variant ?? 0) % 3];
  const wallHeight = h * 0.6;
  put(group, new THREE.Mesh(rounded(w, wallHeight, d, 0.04), standard(walls, 0.7)), 0, wallHeight / 2, 0);
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.2, 0);
  shape.lineTo(0, h - wallHeight);
  shape.lineTo(w / 2 + 0.2, 0);
  shape.closePath();
  const roof = put(group, new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: d + 0.3, bevelEnabled: false }), standard(['#b45309', '#475569', '#9f1239'][(object.variant ?? 0) % 3], 0.6)), 0, wallHeight, -(d + 0.3) / 2);
  roof.castShadow = true;
  put(group, new THREE.Mesh(box(0.55, 1, 0.05), standard('#7c4a24', 0.6)), -w * 0.18, 0.5, d / 2 + 0.01);
  [w * 0.22].forEach((x) => put(group, new THREE.Mesh(box(0.6, 0.5, 0.05), glowing('#fde68a', 0.5, { color: '#bfdbfe' })), x, wallHeight * 0.55, d / 2 + 0.01));
  put(group, new THREE.Mesh(box(0.3, 0.7, 0.3), standard('#78716c', 0.7)), w * 0.25, h - 0.3, -d * 0.15);
  return { group, leds: [], parts: {} };
}

function tree(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [, h] = object.size;
  const variant = object.variant ?? 0;
  put(group, new THREE.Mesh(cylinder(0.08, 0.12, h * 0.45, 12), standard('#7c4a24', 0.8)), 0, h * 0.22, 0);
  const greens = ['#3f9a52', '#2f855a', '#4caf50', '#3a8d47'];
  if (variant % 3 === 2) {
    [0, 1, 2].forEach((i) => put(group, new THREE.Mesh(new THREE.ConeGeometry(0.62 - i * 0.14, h * 0.32, 16), standard(greens[i % 4], 0.8)), 0, h * (0.42 + i * 0.18), 0));
  } else {
    [[0, 0.68, 0, 0.55], [0.25, 0.55, 0.1, 0.38], [-0.22, 0.58, -0.08, 0.4], [0.05, 0.86, 0.05, 0.36]].forEach(([x, y, z, r], i) => put(group, new THREE.Mesh(sphere(r, 16, 12), standard(greens[(i + variant) % 4], 0.8)), x, y * h, z));
  }
  return { group, leds: [], parts: {} };
}

function car(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const colors = ['#ef4444', '#2563eb', '#f8fafc', '#facc15'];
  const paint = standard(colors[(object.variant ?? 0) % colors.length], 0.25, 0.4, { envMapIntensity: 1.3 });
  // Built facing +z: length along z.
  put(group, new THREE.Mesh(rounded(0.95, 0.42, 1.9, 0.12), paint), 0, 0.38, 0);
  put(group, new THREE.Mesh(rounded(0.85, 0.36, 1.05, 0.1), paint), 0, 0.74, -0.1);
  put(group, new THREE.Mesh(rounded(0.87, 0.26, 0.95, 0.08), standard('#1e293b', 0.1, 0.5)), 0, 0.76, -0.1);
  [[-0.46, 0.6], [0.46, 0.6], [-0.46, -0.6], [0.46, -0.6]].forEach(([x, z]) => put(group, new THREE.Mesh(cylinder(0.19, 0.19, 0.14, 20), standard('#111827', 0.7)), x, 0.19, z).rotation.set(0, 0, Math.PI / 2));
  [-0.3, 0.3].forEach((x) => {
    put(group, new THREE.Mesh(box(0.18, 0.08, 0.02), glowing('#fff7d6', 1.5)), x, 0.46, 0.95);
    put(group, new THREE.Mesh(box(0.18, 0.08, 0.02), glowing('#ef4444', 1)), x, 0.46, -0.95);
  });
  return { group, leds: [], parts: {} };
}

function solar(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, , d] = object.size;
  const cells = canvasTexture(128, 64, (ctx) => {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= 128; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 64);
      ctx.stroke();
    }
    for (let y = 0; y <= 64; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y);
      ctx.stroke();
    }
  });
  const face = standard('#ffffff', 0.15, 0.4, { map: cells, envMapIntensity: 1.5 });
  [-1, 1].forEach((row) => [-1, 0, 1].forEach((col) => {
    const panelGroup = put(group, new THREE.Group(), col * (w / 3), 0, row * (d / 4));
    put(panelGroup, new THREE.Mesh(box(0.04, 0.5, 0.04), standard('#64748b', 0.4, 0.6)), 0, 0.25, 0);
    const tile = put(panelGroup, new THREE.Mesh(box(w / 3 - 0.1, 0.04, d / 2 - 0.15), [standard('#cbd5e1'), standard('#cbd5e1'), face, standard('#cbd5e1'), standard('#cbd5e1'), standard('#cbd5e1')]), 0, 0.55, 0);
    tile.rotation.x = 0.45;
  }));
  return { group, leds: [], parts: {} };
}

function turbine(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [, h] = object.size;
  const white = standard('#f8fafc', 0.35, 0.1);
  put(group, new THREE.Mesh(cylinder(0.12, 0.25, h, 24), white), 0, h / 2, 0);
  put(group, new THREE.Mesh(rounded(0.4, 0.4, 0.9, 0.12), white), 0, h + 0.1, -0.1);
  const rotor = put(group, new THREE.Group(), 0, h + 0.1, 0.4);
  put(rotor, new THREE.Mesh(sphere(0.17, 16, 12), white));
  for (let i = 0; i < 3; i += 1) {
    const blade = put(rotor, new THREE.Group());
    blade.rotation.z = (i / 3) * Math.PI * 2;
    put(blade, new THREE.Mesh(rounded(0.2, h * 0.42, 0.05, 0.02), white), 0, h * 0.22, 0);
  }
  return { group, leds: [], parts: { rotor } };
}

// ----- stage props -----

function chart(object: ExplainerObject, kit: Kit): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  put(group, new THREE.Mesh(rounded(w, 0.06, d, 0.03), standard('#e2e8f0', 0.4)), 0, 0.03, 0);
  const bars = put(group, new THREE.Group(), 0, 0.06, 0);
  const heights = [0.35, 0.55, 0.75, 1];
  const colors = ['#94a3b8', '#94a3b8', '#64748b', kit.accent];
  heights.forEach((k, i) => {
    const bar = put(bars, new THREE.Group(), -w / 2 + 0.22 + i * ((w - 0.44) / 3), 0, 0);
    const mesh = put(bar, new THREE.Mesh(rounded(0.24, (h - 0.1) * k, 0.24, 0.04), i === 3 ? glowing(kit.accent, 0.35, { color: kit.accent }) : standard(colors[i], 0.4)), 0, ((h - 0.1) * k) / 2, 0);
    mesh.castShadow = true;
  });
  return { group, leds: [], parts: { bars } };
}

function coins(): Built {
  const group = new THREE.Group();
  const gold = standard('#f5b301', 0.25, 0.9, { envMapIntensity: 1.5 });
  for (let i = 0; i < 6; i += 1) {
    put(group, new THREE.Mesh(cylinder(0.2, 0.2, 0.06, 36), gold), -0.25 + (i % 2) * 0.02, 0.03 + i * 0.065, 0.1);
  }
  const spin = put(group, new THREE.Group(), 0.18, 0.36, -0.05);
  const coin = put(spin, new THREE.Mesh(cylinder(0.32, 0.32, 0.07, 48), gold));
  coin.rotation.x = Math.PI / 2;
  const mark = put(spin, new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 36), standard('#d99a00', 0.3, 0.9)), 0, 0, 0.04);
  mark.rotation.z = 0;
  return { group, leds: [], parts: { spin } };
}

function phone(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const spin = put(group, new THREE.Group(), 0, h / 2 + 0.05, 0);
  spin.rotation.x = -0.12;
  put(spin, new THREE.Mesh(rounded(w, h, 0.08, 0.08), standard('#0f172a', 0.25, 0.5)));
  put(spin, screenMesh(w - 0.08, h - 0.12, appScreen(0)), 0, 0, 0.041);
  put(group, new THREE.Mesh(rounded(w * 0.7, 0.05, 0.3, 0.02), standard('#cbd5e1', 0.4)), 0, 0.025, 0.05);
  return { group, leds: [], parts: { spin } };
}

function globe(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const r = w / 2.4;
  const map = canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#4ade80';
    [[40, 40, 26, 18], [62, 80, 14, 24], [128, 36, 30, 16], [140, 74, 16, 22], [196, 44, 34, 20], [214, 90, 16, 10]].forEach(([x, y, rx, ry]) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0.3, 0, Math.PI * 2);
      ctx.fill();
    });
  });
  put(group, new THREE.Mesh(cylinder(0.25, 0.3, 0.06, 28), standard('#334155', 0.4, 0.5)), 0, 0.03, 0);
  put(group, new THREE.Mesh(cylinder(0.03, 0.03, h - 2 * r, 12), standard('#334155', 0.4, 0.5)), 0, (h - 2 * r) / 2, 0);
  const spin = put(group, new THREE.Group(), 0, h - r, 0);
  spin.rotation.z = 0.4;
  put(spin, new THREE.Mesh(sphere(r, 40, 28), standard('#ffffff', 0.45, 0, { map })));
  put(group, new THREE.Mesh(new THREE.TorusGeometry(r + 0.04, 0.015, 8, 48, Math.PI), standard('#94a3b8', 0.3, 0.8)), 0, h - r, 0).rotation.set(0, Math.PI / 2, 0.4);
  return { group, leds: [], parts: { spin } };
}

function battery(object: ExplainerObject, kit: Kit): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const r = w / 2;
  put(group, new THREE.Mesh(cylinder(r, r, h - 0.1, 36), new THREE.MeshPhysicalMaterial({ color: '#e2e8f0', roughness: 0.1, transparent: true, opacity: 0.35 })), 0, (h - 0.1) / 2, 0);
  put(group, new THREE.Mesh(cylinder(r * 0.4, r * 0.4, 0.1, 24), steel()), 0, h - 0.05, 0);
  const leds: GlowMesh[] = [];
  for (let i = 0; i < 4; i += 1) {
    leds.push(put(group, new THREE.Mesh(cylinder(r * 0.82, r * 0.82, (h - 0.3) / 4 - 0.05, 32), glowing(kit.accent === '#fbbf24' ? '#22c55e' : kit.accent, 1.1, { color: '#22c55e' })), 0, 0.12 + i * ((h - 0.3) / 4) + ((h - 0.3) / 4) / 2, 0));
  }
  return { group, leds, parts: {} };
}

function laptop(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, , d] = object.size;
  const shell = standard('#cbd5e1', 0.3, 0.7);
  put(group, new THREE.Mesh(rounded(w, 0.04, d * 0.7, 0.02), shell), 0, 0.02, 0.1);
  put(group, new THREE.Mesh(box(w * 0.86, 0.005, d * 0.35), standard('#334155', 0.6)), 0, 0.043, 0.05);
  const lid = put(group, new THREE.Group(), 0, 0.04, -d * 0.25);
  lid.rotation.x = -0.25;
  put(lid, new THREE.Mesh(rounded(w, d * 0.62, 0.03, 0.02), shell), 0, d * 0.31, 0);
  put(lid, screenMesh(w * 0.9, d * 0.54, appScreen(4)), 0, d * 0.31, 0.017);
  return { group, leds: [], parts: {} };
}

function bulb(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const r = w / 2.2;
  put(group, new THREE.Mesh(cylinder(r * 0.5, r * 0.55, h * 0.22, 24), steel()), 0, h * 0.11, 0);
  const glass = put(group, new THREE.Mesh(sphere(r, 32, 24), glowing('#ffd166', 2.4, { color: '#fff3c4', transparent: true, opacity: 0.95 })), 0, h * 0.22 + r * 0.95, 0);
  return { group, leds: [glass], parts: {} };
}

function extruded(shape: THREE.Shape, depth: number, material: THREE.Material) {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 24 });
  geometry.center();
  return new THREE.Mesh(geometry, material);
}

function gear(object: ExplainerObject): Built {
  const group = new THREE.Group();
  const [w, h, d] = object.size;
  const r = w / 2;
  const shape = new THREE.Shape();
  const teeth = 10;
  for (let i = 0; i < teeth * 2; i += 1) {
    const angle = (i / (teeth * 2)) * Math.PI * 2;
    const radius = i % 2 ? r * 0.82 : r;
    const a = angle - Math.PI / (teeth * 2) / 1.6;
    const b = angle + Math.PI / (teeth * 2) / 1.6;
    if (i === 0) {
      shape.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
    } else {
      shape.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    shape.lineTo(Math.cos(b) * radius, Math.sin(b) * radius);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, r * 0.3, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const spin = put(group, new THREE.Group(), 0, h / 2, 0);
  put(spin, extruded(shape, d * 0.5, standard('#94a3b8', 0.3, 0.9, { envMapIntensity: 1.4 })));
  return { group, leds: [], parts: { spin } };
}

function shieldProp(object: ExplainerObject, kit: Kit): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const shape = new THREE.Shape();
  shape.moveTo(0, h / 2);
  shape.quadraticCurveTo(w * 0.3, h * 0.42, w / 2, h * 0.38);
  shape.quadraticCurveTo(w / 2, -h * 0.1, 0, -h / 2);
  shape.quadraticCurveTo(-w / 2, -h * 0.1, -w / 2, h * 0.38);
  shape.quadraticCurveTo(-w * 0.3, h * 0.42, 0, h / 2);
  const spin = put(group, new THREE.Group(), 0, h / 2 + 0.05, 0);
  put(spin, extruded(shape, 0.16, standard('#2563eb', 0.3, 0.3)));
  const check = new THREE.Shape();
  check.moveTo(-w * 0.2, 0);
  check.lineTo(-w * 0.06, -h * 0.14);
  check.lineTo(w * 0.22, h * 0.14);
  check.lineTo(w * 0.16, h * 0.2);
  check.lineTo(-w * 0.06, -h * 0.02);
  check.lineTo(-w * 0.14, h * 0.06);
  check.closePath();
  put(spin, extruded(check, 0.06, glowing(kit.accent, 0.8, { color: kit.accent })), 0, 0, 0.12);
  return { group, leds: [], parts: { spin } };
}

function rocket(object: ExplainerObject, kit: Kit): Built {
  const group = new THREE.Group();
  const [w, h] = object.size;
  const r = w / 3;
  const white = standard('#f8fafc', 0.35, 0.2);
  const profile = [new THREE.Vector2(0.001, 0), new THREE.Vector2(r, 0.05), new THREE.Vector2(r * 1.05, h * 0.5), new THREE.Vector2(r * 0.7, h * 0.78), new THREE.Vector2(0.001, h)];
  put(group, new THREE.Mesh(new THREE.LatheGeometry(profile, 40), white), 0, 0.2, 0);
  put(group, new THREE.Mesh(new THREE.ConeGeometry(r * 0.72, h * 0.22, 40), standard('#ef4444', 0.4)), 0, 0.2 + h * 0.89, 0);
  put(group, new THREE.Mesh(cylinder(r * 0.42, r * 0.42, 0.04, 28), glowing('#7dd3fc', 0.9, { color: '#7dd3fc' })), 0, 0.2 + h * 0.56, r * 0.92).rotation.x = Math.PI / 2;
  for (let i = 0; i < 3; i += 1) {
    const fin = put(group, new THREE.Group(), 0, 0.2, 0);
    fin.rotation.y = (i / 3) * Math.PI * 2;
    put(fin, new THREE.Mesh(box(0.04, h * 0.25, r * 1.1), standard('#ef4444', 0.4)), 0, h * 0.12, r * 1.15);
  }
  const flame = put(group, new THREE.Mesh(new THREE.ConeGeometry(r * 0.6, 0.35, 24), glowing('#fb923c', 2.5, { color: kit.accent, transparent: true, opacity: 0.9 })), 0, 0.08, 0);
  flame.rotation.x = Math.PI;
  return { group, leds: [flame], parts: {} };
}

/** Builds any object of a world. */
export function buildObject(object: ExplainerObject, kit: Kit, index: number): Built {
  let built: Built;
  switch (object.kind) {
    case 'rack': built = rack(kit, index); break;
    case 'cylinder': built = gasCylinder(); break;
    case 'nozzle': built = nozzle(); break;
    case 'detector': built = detector(); break;
    case 'panel': built = panel(kit); break;
    case 'door': built = door(kit); break;
    case 'strobe': built = strobe(); break;
    case 'person': {
      const rig = buildPerson(object.variant ?? index, object.role ?? 'casual');
      built = { group: rig.group, leds: [], parts: {}, rig };
      break;
    }
    case 'desk': built = desk(object); break;
    case 'chair': built = chair(); break;
    case 'table': built = table(object); break;
    case 'plant': built = plant(object); break;
    case 'shelf': built = shelf(object); break;
    case 'window': built = windowFrame(object, kit); break;
    case 'whiteboard': built = whiteboard(object); break;
    case 'sofa': built = sofa(object); break;
    case 'tv': built = tv(object); break;
    case 'kitchen': built = kitchen(object); break;
    case 'lamp': built = lamp(); break;
    case 'bench': built = bench(object); break;
    case 'flask': built = flask(object); break;
    case 'microscope': built = microscope(); break;
    case 'hood': built = hood(object); break;
    case 'machine': built = machine(object); break;
    case 'conveyor': built = conveyor(object); break;
    case 'robot': built = robot(kit); break;
    case 'tank': built = tank(object); break;
    case 'box': built = pallet(object); break;
    case 'counter': built = counter(object); break;
    case 'fridge': built = fridge(object); break;
    case 'cart': built = cart(); break;
    case 'building': built = building(object); break;
    case 'house': built = house(object); break;
    case 'tree': built = tree(object); break;
    case 'car': built = car(object); break;
    case 'solar': built = solar(object); break;
    case 'turbine': built = turbine(object); break;
    case 'chart': built = chart(object, kit); break;
    case 'coins': built = coins(); break;
    case 'phone': built = phone(object); break;
    case 'globe': built = globe(object); break;
    case 'battery': built = battery(object, kit); break;
    case 'laptop': built = laptop(object); break;
    case 'bulb': built = bulb(object); break;
    case 'gear': built = gear(object); break;
    case 'shield': built = shieldProp(object, kit); break;
    case 'rocket': built = rocket(object, kit); break;
    default: built = { group: new THREE.Group(), leds: [], parts: {} };
  }
  if (object.kind !== 'person') {
    shadowed(built.group, !['window', 'whiteboard', 'tv', 'detector', 'nozzle', 'strobe'].includes(object.kind));
  }
  return built;
}
