/**
 * Shared pieces of the 3D explainer studio: materials, canvas textures (floors, screens, signs,
 * puffs) and small geometry helpers. Textures are drawn once with a 2D canvas, so the worlds need
 * no image downloads.
 */
import * as THREE from 'three';
import type { FloorKind } from '../../../features/editor/model/motion/explainer-worlds';

export const standard = (color: string, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

/** A material that glows (screens, LEDs, lamps): bloom picks it up. */
export const glowing = (color: string, intensity = 1.6, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color: '#111111', emissive: color, emissiveIntensity: intensity, roughness: 0.35, ...extra });

export function canvasTexture(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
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

export function shadowed<T extends THREE.Object3D>(object: T, cast = true) {
  object.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = true;
    }
  });
  return object;
}

/** A mesh placed at x, y, z inside a group. */
export function put<T extends THREE.Object3D>(group: THREE.Object3D, object: T, x = 0, y = 0, z = 0) {
  object.position.set(x, y, z);
  group.add(object);
  return object;
}

export function pipe(from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material) {
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  mesh.castShadow = true;
  return mesh;
}

/** Studio backdrop: a vertical gradient (deep blue by default, warm for homes and stages). */
export function backdrop(top: string, middle: string, bottom: string) {
  return canvasTexture(64, 512, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 512);
    gradient.addColorStop(0, top);
    gradient.addColorStop(0.55, middle);
    gradient.addColorStop(1, bottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 512);
  });
}

function tiles(ctx: CanvasRenderingContext2D) {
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
  [0, 128].forEach((x) => [0, 128].forEach((y) => ctx.strokeRect(x, y, 128, 128)));
}

function wood(ctx: CanvasRenderingContext2D) {
  const tones = ['#c89f74', '#bf9468', '#d1a97e', '#b88c61'];
  for (let row = 0; row < 8; row += 1) {
    const offset = (row % 2) * 96;
    for (let x = -offset; x < 256; x += 192) {
      ctx.fillStyle = tones[(row + Math.abs(x)) % tones.length];
      ctx.fillRect(x, row * 32, 192, 32);
      ctx.fillStyle = 'rgba(90, 60, 30, 0.12)';
      for (let grain = 0; grain < 4; grain += 1) {
        ctx.fillRect(x + 10 + grain * 44, row * 32 + 8 + (grain % 3) * 6, 30, 1.5);
      }
    }
    ctx.fillStyle = 'rgba(70, 45, 20, 0.35)';
    ctx.fillRect(0, row * 32, 256, 2);
  }
}

function concrete(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#a9adb3';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i += 1) {
    const value = Math.sin(i * 12.9898) * 43758.5453;
    const n = value - Math.floor(value);
    ctx.fillStyle = n > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect((i * 37) % 256, (i * 91) % 256, 3, 3);
  }
  ctx.strokeStyle = 'rgba(60, 64, 70, 0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 256, 256);
  // A yellow safety lane.
  ctx.fillStyle = '#e5b30f';
  ctx.fillRect(0, 118, 256, 8);
}

function labTiles(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#eef2f5';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#cfd8df';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
}

function polished(ctx: CanvasRenderingContext2D) {
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      ctx.fillStyle = (x + y) % 2 ? '#e9e4da' : '#d8d1c4';
      ctx.fillRect(x * 64, y * 64, 64, 64);
    }
  }
}

/** City ground: grass blocks, a main avenue along x and a cross street along z, with sidewalks. */
function cityGround(ctx: CanvasRenderingContext2D) {
  // 1024 × 853 px over 24 × 20 m: 42.7 px per meter.
  const px = 1024 / 24;
  const X = (x: number) => (x + 12) * px;
  const Z = (z: number) => (z + 10) * px;
  ctx.fillStyle = '#8fc77a';
  ctx.fillRect(0, 0, 1024, 853);
  ctx.fillStyle = '#cfd4d9';
  ctx.fillRect(0, Z(-1.4), 1024, Z(2.6) - Z(-1.4));
  ctx.fillRect(X(-0.9), 0, X(0.9) - X(-0.9) + px * 1.6, 853);
  ctx.fillStyle = '#4b5361';
  ctx.fillRect(0, Z(-0.9), 1024, Z(2.1) - Z(-0.9));
  ctx.fillRect(X(-0.4), 0, px * 2.4, 853);
  ctx.fillStyle = '#f8fafc';
  for (let x = 0; x < 1024; x += px * 2) {
    ctx.fillRect(x, Z(0.56), px * 1.1, 3);
  }
  // Zebra crossing.
  for (let i = 0; i < 6; i += 1) {
    ctx.fillRect(X(-0.3) + i * px * 0.4, Z(-0.9) - px * 0.9, px * 0.22, px * 0.8);
  }
}

export function floorTexture(kind: FloorKind, repeat: [number, number]) {
  if (kind === 'city') {
    return canvasTexture(1024, 853, cityGround);
  }
  const paint = kind === 'wood' ? wood : kind === 'concrete' ? concrete : kind === 'lab' ? labTiles : kind === 'polished' ? polished : tiles;
  return canvasTexture(256, 256, paint, repeat);
}

/** Rack front: server units with vents. */
export function rackFront() {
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
export function panelScreen(alarm: boolean) {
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

/** A computer screen with an app: a sidebar, a chart and lines (tinted by variant). */
export function appScreen(variant: number) {
  const accents = ['#60a5fa', '#34d399', '#f472b6', '#fbbf24', '#a78bfa'];
  const accent = accents[variant % accents.length];
  return canvasTexture(256, 160, (ctx) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 56, 160);
    ctx.fillStyle = accent;
    for (let i = 0; i < 5; i += 1) {
      ctx.globalAlpha = i === 1 ? 1 : 0.35;
      ctx.fillRect(10, 16 + i * 22, 36, 8);
    }
    ctx.globalAlpha = 1;
    [40, 64, 52, 88, 76, 110].forEach((h, i) => {
      ctx.fillStyle = i === 5 ? accent : 'rgba(148, 163, 184, 0.55)';
      ctx.fillRect(74 + i * 28, 140 - h, 18, h);
    });
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillRect(74, 14, 110, 9);
  });
}

/** A whiteboard with a hand-drawn plan (boxes and arrows). */
export function whiteboardTexture() {
  return canvasTexture(256, 140, (ctx) => {
    ctx.fillStyle = '#fbfcfd';
    ctx.fillRect(0, 0, 256, 140);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#2563eb';
    ctx.strokeRect(20, 30, 54, 34);
    ctx.strokeStyle = '#16a34a';
    ctx.strokeRect(102, 30, 54, 34);
    ctx.strokeStyle = '#dc2626';
    ctx.strokeRect(184, 30, 54, 34);
    ctx.strokeStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(76, 47);
    ctx.lineTo(98, 47);
    ctx.moveTo(158, 47);
    ctx.lineTo(180, 47);
    ctx.stroke();
    ctx.strokeStyle = '#94a3b8';
    [88, 100, 112].forEach((y, i) => {
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(150 - i * 30, y);
      ctx.stroke();
    });
  });
}

/** Products on a shelf: rows of colorful packs. */
export function productsTexture(variant: number) {
  const palettes = [
    ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6'],
    ['#f97316', '#facc15', '#22c55e', '#06b6d4', '#ec4899'],
    ['#dc2626', '#2563eb', '#16a34a', '#eab308', '#9333ea'],
  ];
  const colors = palettes[variant % palettes.length];
  return canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = '#f5f5f4';
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 16; i += 1) {
      ctx.fillStyle = colors[(i * 7 + variant) % colors.length];
      const h = 70 + ((i * 13) % 4) * 12;
      ctx.fillRect(4 + i * 16, 124 - h, 13, h);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(6 + i * 16, 124 - h + 10, 9, 6);
    }
  });
}

/** Soft round puff for smoke, fire and gas. */
export function puffTexture() {
  return canvasTexture(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
}

/** A tight bright dot for sparks. */
export function sparkTexture() {
  return canvasTexture(64, 64, (ctx) => {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.18, 'rgba(255,240,200,1)');
    gradient.addColorStop(0.4, 'rgba(255,190,90,0.35)');
    gradient.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  });
}

/** A sign with white text on a color (exit signs, shop signs). */
export function signTexture(text: string, color: string, width = 128) {
  return canvasTexture(width, 48, (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, width / 2, 33);
  });
}

/** Window glass: a bright sky with soft clouds (seen from inside). */
export function skyTexture() {
  return canvasTexture(128, 96, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 96);
    gradient.addColorStop(0, '#7cc4ff');
    gradient.addColorStop(1, '#d8efff');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 96);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    [[30, 34, 16], [44, 30, 12], [92, 56, 14], [104, 52, 10]].forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

/** Building facade: rows of windows (some lit). */
export function facadeTexture(variant: number, floors: number) {
  const walls = ['#e2e8f0', '#cbd5e1', '#f1e7d8', '#dbe4ee'];
  return canvasTexture(128, 256, (ctx) => {
    ctx.fillStyle = walls[variant % walls.length];
    ctx.fillRect(0, 0, 128, 256);
    const rows = Math.max(3, floors);
    const h = 256 / rows;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const lit = Math.sin((row * 7 + col * 3 + variant) * 12.3) > 0.55;
        ctx.fillStyle = lit ? '#fde68a' : '#5b7aa6';
        ctx.fillRect(10 + col * 29, row * h + h * 0.22, 20, h * 0.56);
      }
    }
  }, [1, 1]);
}
