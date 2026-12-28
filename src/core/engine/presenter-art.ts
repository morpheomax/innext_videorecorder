/**
 * The illustrated presenter of explainer scenes: a flat vector person in the style of modern
 * explainer videos (real proportions, soft shading, hands, clothes), drawn with the canvas API so it
 * needs no downloads or licenses. Same box and poses as the cartoon of the 3D stories (toon.ts).
 */
import type { ToonPose } from './scene3d/toon';
import { TOON_HEIGHT, TOON_WIDTH } from './scene3d/toon';
import { shade } from '../../features/editor/model/motion/color';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface PresenterLook {
  color?: string;
  skin?: string;
  hair?: string;
}

const LINE = '#1f2433';
const PANTS = '#273449';
const SHOES = '#151a26';

type Pose = ToonPose & { arms: NonNullable<ToonPose['arms']> };

interface ArmAngles {
  upper: number;
  fore: number;
}

/** Upper arm and forearm angles (radians, 0 = hanging down, π/2 = straight out, π = up) for a pose. */
function armAngles(pose: Pose, side: 'left' | 'right'): ArmAngles {
  const raised = side === 'left' ? pose.arms.left : pose.arms.right;
  if (pose.face === 'thinking' && side === 'right') {
    // Hand to the chin.
    return { upper: 0.32, fore: 2.75 };
  }
  if (raised < 0.4) {
    // Relaxed, slightly bent.
    return { upper: raised * 0.8 + 0.06, fore: raised * 0.8 + 0.2 };
  }
  if (raised > 2.3) {
    // Up (waving, celebrating): the forearm goes a bit further up.
    return { upper: raised - 0.15, fore: Math.min(3.05, raised + 0.15) };
  }
  // Pointing out and slightly up.
  return { upper: raised - 0.35, fore: raised - 0.05 };
}

function limb(from: [number, number], angle: number, length: number, side: 1 | -1) {
  return [from[0] + Math.sin(angle) * length * side, from[1] + Math.cos(angle) * length] as [number, number];
}

function stroke(ctx: Ctx, points: Array<[number, number]>, width: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const point of points.slice(1)) {
    ctx.lineTo(point[0], point[1]);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function arm(ctx: Ctx, pose: Pose, side: 'left' | 'right', shirt: string, skin: string, shoulderY: number, cx: number) {
  const sign = side === 'right' ? 1 : -1;
  const { upper, fore } = armAngles(pose, side);
  const shoulder: [number, number] = [cx + sign * 58, shoulderY + 14];
  const elbow = limb(shoulder, upper, 96, sign);
  const wrist = limb(elbow, fore, 84, sign);
  // Sleeve (shirt) to just past the elbow, then the forearm in skin.
  stroke(ctx, [shoulder, elbow], 40, shade(shirt, -0.12));
  const cuff: [number, number] = [elbow[0] + (wrist[0] - elbow[0]) * 0.35, elbow[1] + (wrist[1] - elbow[1]) * 0.35];
  stroke(ctx, [elbow, cuff], 36, shade(shirt, -0.12));
  stroke(ctx, [cuff, wrist], 26, skin);
  // Hand: a palm with a thumb; pointing adds the index finger.
  const handAngle = Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]);
  ctx.save();
  ctx.translate(wrist[0], wrist[1]);
  ctx.rotate(handAngle);
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(10, 0, 19, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  const pointing = side === 'right' && pose.arms.right > 1.4 && pose.arms.right < 2.3;
  if (pointing) {
    ctx.beginPath();
    ctx.ellipse(34, -4, 17, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(8, -14 * sign, 10, 6, -0.6 * sign, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function face(ctx: Ctx, pose: ToonPose, cx: number, cy: number) {
  ctx.fillStyle = LINE;
  ctx.strokeStyle = LINE;
  ctx.lineCap = 'round';
  // Eyes (a blink is a line).
  for (const side of [-1, 1]) {
    const x = cx + side * 17;
    if (pose.blink) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 6, cy + 2);
      ctx.lineTo(x + 6, cy + 2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(x, cy + 1, 4.6, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Brows: raised when laughing, one up when thinking.
    const lift = pose.face === 'laugh' ? -4 : pose.face === 'thinking' && side === 1 ? -6 : 0;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(x - 8, cy - 14 + lift);
    ctx.quadraticCurveTo(x, cy - 18 + lift, x + 8, cy - 14 + lift);
    ctx.stroke();
  }
  // Cheeks.
  ctx.fillStyle = 'rgba(244, 114, 114, 0.28)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 25, cy + 16, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Nose.
  ctx.strokeStyle = 'rgba(31, 36, 51, 0.45)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx + 1, cy + 6);
  ctx.quadraticCurveTo(cx + 6, cy + 13, cx, cy + 15);
  ctx.stroke();
  // Mouth.
  const mouthY = cy + 26;
  if (pose.face === 'talking' || pose.face === 'laugh' || pose.open) {
    const open = pose.face === 'laugh' ? 11 : 8;
    ctx.fillStyle = '#7a2633';
    ctx.beginPath();
    ctx.moveTo(cx - 11, mouthY - 2);
    ctx.quadraticCurveTo(cx, mouthY - 4, cx + 11, mouthY - 2);
    ctx.quadraticCurveTo(cx, mouthY + open * 1.6, cx - 11, mouthY - 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 7, mouthY - 3, 14, 3);
  } else if (pose.face === 'thinking') {
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - 6, mouthY + 1);
    ctx.lineTo(cx + 9, mouthY - 1);
    ctx.stroke();
  } else {
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(cx - 11, mouthY - 2);
    ctx.quadraticCurveTo(cx, mouthY + 8, cx + 11, mouthY - 2);
    ctx.stroke();
  }
}

/** Draws one pose of the illustrated presenter on a TOON_WIDTH x TOON_HEIGHT canvas (transparent). */
export function drawPresenterArt(ctx: Ctx, look: PresenterLook, toonPose: ToonPose) {
  const pose: Pose = { ...toonPose, arms: toonPose.arms ?? { left: 0.18, right: 0.18 } };
  const skin = look.skin ?? '#e8b98f';
  const shirt = look.color ?? '#3b82f6';
  const hair = look.hair ?? '#2b1d1a';
  const cx = TOON_WIDTH / 2;
  const feet = TOON_HEIGHT - 10;
  const headY = 104;
  const shoulderY = 182;
  const hipY = 352;
  ctx.clearRect(0, 0, TOON_WIDTH, TOON_HEIGHT);

  // Contact shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.beginPath();
  ctx.ellipse(cx, feet + 2, 86, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs and shoes.
  for (const side of [-1, 1]) {
    const x = cx + side * 26;
    stroke(ctx, [[x, hipY - 10], [x + side * 2, feet - 26]], 44, PANTS);
    ctx.fillStyle = SHOES;
    ctx.beginPath();
    ctx.ellipse(x + side * 12, feet - 12, 32, 14, 0, Math.PI, 0);
    ctx.lineTo(x + side * 12 + 32, feet - 4);
    ctx.lineTo(x + side * 12 - 32, feet - 4);
    ctx.closePath();
    ctx.fill();
  }

  // The arm behind the body when it hangs.
  const leftRaised = pose.arms.left > 0.6;
  if (!leftRaised) {
    arm(ctx, pose, 'left', shirt, skin, shoulderY, cx);
  }

  // Torso: a rounded shirt with soft side shading, a V collar and a darker hem.
  const torso = ctx.createLinearGradient(cx - 70, 0, cx + 70, 0);
  torso.addColorStop(0, shade(shirt, -0.16));
  torso.addColorStop(0.45, shirt);
  torso.addColorStop(1, shade(shirt, -0.08));
  ctx.fillStyle = torso;
  ctx.beginPath();
  ctx.moveTo(cx - 52, shoulderY);
  ctx.quadraticCurveTo(cx - 74, shoulderY + 6, cx - 70, shoulderY + 44);
  ctx.lineTo(cx - 56, hipY);
  ctx.quadraticCurveTo(cx, hipY + 12, cx + 56, hipY);
  ctx.lineTo(cx + 70, shoulderY + 44);
  ctx.quadraticCurveTo(cx + 74, shoulderY + 6, cx + 52, shoulderY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(shirt, -0.22);
  ctx.beginPath();
  ctx.moveTo(cx - 56, hipY - 14);
  ctx.quadraticCurveTo(cx, hipY - 2, cx + 56, hipY - 14);
  ctx.lineTo(cx + 56, hipY);
  ctx.quadraticCurveTo(cx, hipY + 12, cx - 56, hipY);
  ctx.closePath();
  ctx.fill();

  // Neck and collar.
  ctx.fillStyle = shade(skin, -0.12);
  ctx.fillRect(cx - 14, headY + 40, 28, shoulderY - headY - 30);
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.moveTo(cx - 22, shoulderY - 2);
  ctx.lineTo(cx, shoulderY + 30);
  ctx.lineTo(cx + 22, shoulderY - 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = shade(shirt, 0.35);
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 26, shoulderY - 4);
  ctx.lineTo(cx, shoulderY + 32);
  ctx.lineTo(cx + 26, shoulderY - 4);
  ctx.stroke();

  // Head: ears, face, hair (a rounded cut with a side fringe).
  ctx.fillStyle = skin;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 43, headY + 6, 9, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(cx, headY + 4, 42, 50, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.06)';
  ctx.beginPath();
  ctx.ellipse(cx - 6, headY + 44, 32, 10, 0, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.moveTo(cx - 46, headY + 8);
  ctx.quadraticCurveTo(cx - 52, headY - 50, cx - 4, headY - 56);
  ctx.quadraticCurveTo(cx + 48, headY - 58, cx + 47, headY + 4);
  ctx.quadraticCurveTo(cx + 40, headY - 22, cx + 22, headY - 26);
  ctx.quadraticCurveTo(cx - 8, headY - 10, cx - 34, headY - 22);
  ctx.quadraticCurveTo(cx - 42, headY - 10, cx - 46, headY + 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(hair, 0.18);
  ctx.beginPath();
  ctx.ellipse(cx + 8, headY - 44, 20, 5, -0.2, 0, Math.PI * 2);
  ctx.fill();

  face(ctx, pose, cx, headY);

  if (leftRaised) {
    arm(ctx, pose, 'left', shirt, skin, shoulderY, cx);
  }
  arm(ctx, pose, 'right', shirt, skin, shoulderY, cx);
}
