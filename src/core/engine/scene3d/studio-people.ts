/**
 * People of the 3D explainer studio: stylized figures in the look of isometric illustrations
 * (rounded limbs, a slightly big head, flat colors with soft light), built from primitives so they
 * need no downloads or model licenses. Each one has a light rig (hips, torso, head, arms, legs on
 * pivots) and poses that are a pure function of the time: idle, walk, point, wave, talk, celebrate.
 */
import * as THREE from 'three';
import type { PersonRole } from '../../../features/editor/model/motion/explainer-worlds';
import { put, shadowed, standard } from './studio-kit';

export interface PersonRig {
  group: THREE.Group;
  body: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

const SKINS = ['#f2c9a8', '#d9a27c', '#a86f4c', '#7a4a2e', '#f5d6bd', '#c68b63'];
const HAIRS = ['#1c1917', '#6b3f1d', '#b7791f', '#2d2a26', '#8b5a2b', '#111827'];
const SHIRTS = ['#2563eb', '#db2777', '#059669', '#f59e0b', '#7c3aed', '#0891b2', '#e11d48'];
const PANTS = ['#1f2937', '#334155', '#1e3a8a', '#3f3f46', '#44403c'];

const capsule = (radius: number, length: number, material: THREE.Material) => new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 16), material);

function limb(radius: number, length: number, material: THREE.Material) {
  const pivot = new THREE.Group();
  put(pivot, capsule(radius, length, material), 0, -length / 2 - radius * 0.4, 0);
  return pivot;
}

/** Builds a person; `variant` picks skin, hair and colors; `role` the outfit. */
export function buildPerson(variant: number, role: PersonRole): PersonRig {
  const pick = <T,>(list: T[], salt: number) => list[(variant * 7 + salt) % list.length];
  const skin = standard(pick(SKINS, 1), 0.7);
  const hair = standard(pick(HAIRS, 2), 0.8);
  const shirtColor = role === 'tech' ? '#1f2937' : role === 'worker' ? '#f97316' : pick(SHIRTS, 3);
  const shirt = standard(shirtColor, 0.75);
  const pants = standard(role === 'worker' ? '#1e3a8a' : pick(PANTS, 4), 0.8);
  const shoes = standard('#1f2937', 0.55);
  const longHair = variant % 2 === 0;

  const group = new THREE.Group();
  const body = put(group, new THREE.Group());

  // Legs and shoes (hips at 0.84 m).
  const legL = put(body, limb(0.078, 0.64, pants), 0.1, 0.84, 0);
  const legR = put(body, limb(0.078, 0.64, pants), -0.1, 0.84, 0);
  [legL, legR].forEach((leg) => {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.24), shoes);
    put(leg, shoe, 0, -0.8, 0.04);
  });

  // Torso (a pivot at the hips), with the outfit.
  const torso = put(body, new THREE.Group(), 0, 0.84, 0);
  const chest = put(torso, capsule(0.17, 0.32, shirt), 0, 0.31, 0);
  chest.scale.set(1.12, 1, 0.78);
  if (role === 'lab' || role === 'office') {
    const coat = standard(role === 'lab' ? '#f8fafc' : pick(['#334155', '#475569', '#1e293b', '#57534e'], 5), 0.8);
    const jacket = put(torso, new THREE.Mesh(new THREE.CylinderGeometry(0.2, role === 'lab' ? 0.25 : 0.21, role === 'lab' ? 0.78 : 0.5, 20, 1, true), coat), 0, role === 'lab' ? 0.16 : 0.3, 0);
    jacket.scale.set(1.1, 1, 0.8);
    const collar = put(torso, new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.02), shirt), 0, 0.46, 0.158);
    collar.rotation.x = -0.08;
  }
  if (role === 'worker') {
    const vest = put(torso, new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.2, 0.42, 20, 1, true), standard('#facc15', 0.6)), 0, 0.3, 0);
    vest.scale.set(1.1, 1, 0.8);
    const stripe = put(torso, new THREE.Mesh(new THREE.CylinderGeometry(0.207, 0.207, 0.04, 20, 1, true), standard('#e5e7eb', 0.3, 0.6)), 0, 0.26, 0);
    stripe.scale.set(1.1, 1, 0.8);
  }
  if (role === 'tech') {
    put(torso, new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.01), standard('#38bdf8', 0.4)), 0.09, 0.42, 0.135);
  }

  // Head with hair, eyes and (for workers) a hard hat.
  const head = put(torso, new THREE.Group(), 0, 0.64, 0);
  put(head, new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.08, 12), skin), 0, 0.02, 0);
  put(head, new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 20), skin), 0, 0.17, 0);
  const eye = standard('#1f2937', 0.4);
  [-0.05, 0.05].forEach((x) => put(head, new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), eye), x, 0.18, 0.138));
  if (role === 'worker') {
    const hat = standard('#facc15', 0.35, 0.1);
    put(head, new THREE.Mesh(new THREE.SphereGeometry(0.168, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hat), 0, 0.2, 0);
    put(head, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 24), hat), 0, 0.2, 0.02);
  } else {
    const cap = put(head, new THREE.Mesh(new THREE.SphereGeometry(0.158, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hair), 0, 0.18, -0.012);
    cap.rotation.x = -0.25;
    if (longHair) {
      const back = put(head, capsule(0.12, 0.14, hair), 0, 0.08, -0.07);
      back.scale.set(1.15, 1, 0.7);
    }
  }

  // Arms on shoulder pivots; the right one has an elbow for pointing and waving.
  const armL = put(torso, limb(0.058, 0.26, shirt), 0.25, 0.52, 0);
  put(armL, capsule(0.052, 0.22, skin), 0, -0.48, 0);
  const armR = put(torso, limb(0.058, 0.26, shirt), -0.25, 0.52, 0);
  const forearmR = put(armR, new THREE.Group(), 0, -0.32, 0);
  put(forearmR, capsule(0.052, 0.22, skin), 0, -0.16, 0);
  if (role === 'lab' || role === 'office') {
    const sleeve = standard(role === 'lab' ? '#f8fafc' : '#334155', 0.8);
    [armL, armR].forEach((arm) => ((arm.children[0] as THREE.Mesh).material = sleeve));
  }

  return { group: shadowed(group), body, torso, head, armL, armR, forearmR, legL, legR };
}

export interface PersonPose {
  walking: boolean;
  stride: number;
  /** 0..1 strength of each gesture now. */
  point: number;
  wave: number;
  talk: number;
  celebrate: number;
  /** Radians the body turns to face what it points at (relative to the heading). */
  turn: number;
  time: number;
  /** Seed so people do not breathe in step. */
  seed: number;
}

/** Puts a person in a pose. Arms hang along -y; rotation.x < 0 raises an arm forward. */
export function posePerson(rig: PersonRig, pose: PersonPose) {
  const { time, seed } = pose;
  const step = pose.walking ? pose.stride * 3.2 : 0;
  const swing = pose.walking ? Math.sin(step) : 0;
  const breathe = Math.sin(time * 1.6 + seed) * 0.015;
  rig.legL.rotation.x = swing * 0.55;
  rig.legR.rotation.x = -swing * 0.55;
  rig.body.position.y = pose.walking ? Math.abs(Math.cos(step)) * 0.035 : 0;
  rig.torso.rotation.x = pose.walking ? 0.06 : 0;
  rig.torso.rotation.y = pose.turn;
  rig.torso.scale.y = 1 + breathe;

  // Left arm: swings when walking, rises when celebrating, gestures when talking.
  const talkSwing = Math.sin(time * 5.2 + seed) * 0.35 * pose.talk;
  rig.armL.rotation.x = -swing * 0.45 - pose.talk * (0.6 + talkSwing);
  rig.armL.rotation.z = 0.1 + pose.celebrate * 2.5;

  // Right arm: points forward, waves overhead, or swings.
  const wave = Math.sin(time * 9) * 0.45;
  rig.armR.rotation.x = swing * 0.45 - pose.point * 1.45 - pose.talk * (0.4 - talkSwing) * (1 - pose.point);
  rig.armR.rotation.z = -0.1 - pose.wave * 2.6 - pose.celebrate * 2.5;
  rig.forearmR.rotation.x = -pose.talk * 0.6 * (1 - pose.point);
  rig.forearmR.rotation.z = pose.wave * wave;

  // Head: nods while talking, looks up when cheering.
  rig.head.rotation.x = Math.sin(time * 4 + seed) * 0.08 * pose.talk - pose.celebrate * 0.2;
  rig.head.rotation.y = Math.sin(time * 0.7 + seed) * 0.12 * (1 - pose.point);
  rig.group.position.y = pose.celebrate * Math.abs(Math.sin(time * 6)) * 0.14;
}
