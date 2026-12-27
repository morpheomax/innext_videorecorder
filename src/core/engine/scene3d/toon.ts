/**
 * Flat cartoon characters drawn with Canvas2D: bean head, stick limbs, plum outline and a face
 * library. Each pose is drawn once into a texture and reused (see renderer.ts).
 */
import type { Scene3DCharacter, Scene3DFace } from '../../../features/editor/model/motion/scene3d';

/** Design canvas: the feet touch the bottom edge at FEET. */
export const TOON_WIDTH = 360;
export const TOON_HEIGHT = 600;
const FEET = 588;
const INK = '#241726';

export interface ToonPose {
  face: Scene3DFace;
  /** Walk frame 0..3 (0 = standing). */
  step: number;
  /** Mouth open (talking). */
  open: boolean;
  /** Eyes closed (blink). */
  blink: boolean;
  /** Arm angles in radians, 0 = hanging down, positive = away from the body (presenter poses). */
  arms?: { left: number; right: number };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function limb(ctx: Ctx, x0: number, y0: number, length: number, angle: number, width: number, color: string) {
  const x1 = x0 + Math.sin(angle) * length;
  const y1 = y0 + Math.cos(angle) * length;
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 10;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  return [x1, y1] as const;
}

function eye(ctx: Ctx, x: number, y: number, rx: number, ry: number, pupil = 0.55, lookX = 0, lookY = 0) {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(x + lookX * rx * 0.35, y + lookY * ry * 0.35, rx * pupil, ry * pupil, 0, 0, Math.PI * 2);
  ctx.fill();
}

function closedEye(ctx: Ctx, x: number, y: number, width: number, curve: number) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - width, y);
  ctx.quadraticCurveTo(x, y + curve, x + width, y);
  ctx.stroke();
}

function brow(ctx: Ctx, x: number, y: number, width: number, tilt: number) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - width, y + tilt);
  ctx.lineTo(x + width, y - tilt);
  ctx.stroke();
}

function mouthPath(ctx: Ctx, draw: () => void, fill?: string) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  draw();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.stroke();
}

/** The face, centered on (cx, cy) of the head. */
function drawFace(ctx: Ctx, cx: number, cy: number, pose: ToonPose) {
  const dx = 40;
  const ey = cy - 6;
  const mouthY = cy + 52;
  const { face } = pose;
  if (pose.blink && face !== 'laugh' && face !== 'sleepy') {
    closedEye(ctx, cx - dx, ey, 14, 0);
    closedEye(ctx, cx + dx, ey, 14, 0);
  } else if (face === 'laugh') {
    closedEye(ctx, cx - dx, ey, 16, -14);
    closedEye(ctx, cx + dx, ey, 16, -14);
  } else if (face === 'sleepy') {
    closedEye(ctx, cx - dx, ey + 4, 15, 6);
    closedEye(ctx, cx + dx, ey + 4, 15, 6);
  } else if (face === 'surprised' || face === 'scared') {
    eye(ctx, cx - dx, ey, 19, 24, face === 'scared' ? 0.3 : 0.45);
    eye(ctx, cx + dx, ey, 19, 24, face === 'scared' ? 0.3 : 0.45);
  } else if (face === 'smug') {
    eye(ctx, cx - dx, ey, 14, 14, 0.6, 0.6, 0.3);
    eye(ctx, cx + dx, ey, 14, 14, 0.6, 0.6, 0.3);
    ctx.fillStyle = INK;
    ctx.fillRect(cx - dx - 18, ey - 16, 36, 12);
    ctx.fillRect(cx + dx - 18, ey - 16, 36, 12);
  } else {
    const look = face === 'thinking' ? -0.8 : 0;
    eye(ctx, cx - dx, ey, 14, 17, 0.6, look * 0.6, look);
    eye(ctx, cx + dx, ey, 14, 17, 0.6, look * 0.6, look);
  }
  // Brows
  const by = ey - 34;
  if (face === 'angry') {
    brow(ctx, cx - dx, by + 6, 18, -8);
    brow(ctx, cx + dx, by + 6, 18, 8);
  } else if (face === 'worried' || face === 'sad' || face === 'scared') {
    brow(ctx, cx - dx, by, 16, 7);
    brow(ctx, cx + dx, by, 16, -7);
  } else if (face === 'surprised') {
    brow(ctx, cx - dx, by - 10, 16, 0);
    brow(ctx, cx + dx, by - 10, 16, 0);
  } else if (face === 'thinking' || face === 'smug') {
    brow(ctx, cx + dx, by - 6, 16, 4);
  }
  // Mouth
  switch (face) {
    case 'happy':
      mouthPath(ctx, () => {
        ctx.moveTo(cx - 26, mouthY - 6);
        ctx.quadraticCurveTo(cx, mouthY + 20, cx + 26, mouthY - 6);
      });
      break;
    case 'laugh':
      mouthPath(
        ctx,
        () => {
          ctx.moveTo(cx - 32, mouthY - 10);
          ctx.quadraticCurveTo(cx, mouthY + 44, cx + 32, mouthY - 10);
          ctx.closePath();
        },
        '#9b2c3f',
      );
      break;
    case 'surprised':
      mouthPath(ctx, () => ctx.ellipse(cx, mouthY + 4, 12, 17, 0, 0, Math.PI * 2), '#5b1d2b');
      break;
    case 'scared':
      mouthPath(ctx, () => {
        ctx.moveTo(cx - 28, mouthY + 8);
        for (let i = 0; i <= 4; i += 1) {
          ctx.lineTo(cx - 28 + i * 14, mouthY + (i % 2 === 0 ? 8 : -2));
        }
      });
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.ellipse(cx + 92, cy - 48, 9, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'angry':
    case 'sad':
      mouthPath(ctx, () => {
        ctx.moveTo(cx - 24, mouthY + 10);
        ctx.quadraticCurveTo(cx, mouthY - 10, cx + 24, mouthY + 10);
      });
      break;
    case 'worried':
      mouthPath(ctx, () => {
        ctx.moveTo(cx - 24, mouthY + 4);
        ctx.bezierCurveTo(cx - 8, mouthY - 8, cx + 8, mouthY + 14, cx + 24, mouthY);
      });
      break;
    case 'smug':
    case 'thinking':
      mouthPath(ctx, () => {
        ctx.moveTo(cx - 14, mouthY + 4);
        ctx.quadraticCurveTo(cx + 10, mouthY + 8, cx + 24, mouthY - 6);
      });
      break;
    case 'sleepy':
      mouthPath(ctx, () => ctx.ellipse(cx, mouthY + 4, 7, 8, 0, 0, Math.PI * 2), '#5b1d2b');
      break;
    case 'talking':
      if (pose.open) {
        mouthPath(ctx, () => ctx.ellipse(cx, mouthY + 2, 16, 13, 0, 0, Math.PI * 2), '#7a2236');
      } else {
        mouthPath(ctx, () => {
          ctx.moveTo(cx - 18, mouthY);
          ctx.quadraticCurveTo(cx, mouthY + 8, cx + 18, mouthY);
        });
      }
      break;
    default:
      mouthPath(ctx, () => {
        ctx.moveTo(cx - 16, mouthY);
        ctx.lineTo(cx + 16, mouthY);
      });
  }
}

/** Draws one pose of a character on a TOON_WIDTH x TOON_HEIGHT canvas (transparent background). */
export function drawToon(ctx: Ctx, character: Scene3DCharacter, pose: ToonPose) {
  const skin = character.skin ?? '#f2c9a0';
  const shirt = character.color ?? '#3b82f6';
  const pants = '#2b3445';
  const hair = character.hair ?? '#3b2416';
  const cx = TOON_WIDTH / 2;
  ctx.clearRect(0, 0, TOON_WIDTH, TOON_HEIGHT);

  const swing = [0, 0.38, 0, -0.38][pose.step % 4];
  const bob = pose.step % 2 === 1 ? -6 : 0;
  const hipY = 420 + bob;
  const legLength = FEET - 420 - 8;

  // Legs and shoes
  for (const side of [-1, 1]) {
    const [fx, fy] = limb(ctx, cx + side * 26, hipY, legLength, side * swing, 26, pants);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(fx + 10, fy, 26, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Arms (behind the body edge, swing opposite to the legs)
  for (const side of [-1, 1]) {
    const raised = pose.arms ? (side === 1 ? pose.arms.right : pose.arms.left) : null;
    limb(ctx, cx + side * 62, 300 + bob, 120, raised === null ? side * 0.18 - side * swing * 0.8 : side * raised, 22, skin);
  }
  // Body
  ctx.fillStyle = shirt;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 66, 290 + bob);
  ctx.quadraticCurveTo(cx, 270 + bob, cx + 66, 290 + bob);
  ctx.lineTo(cx + 74, hipY + 6);
  ctx.quadraticCurveTo(cx, hipY + 22, cx - 74, hipY + 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head (bean): slightly wider than tall at the top
  const headY = 172 + bob;
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(cx, headY, 112, 120, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Hair cap
  if (character.hat !== 'helmet') {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.ellipse(cx, headY - 62, 108, 62, 0, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(cx + 40, headY - 70, cx - 108, headY - 62);
    ctx.fill();
    ctx.stroke();
  }
  switch (character.hat) {
    case 'top':
      ctx.fillStyle = '#1f1a24';
      ctx.fillRect(cx - 66, headY - 210, 132, 120);
      ctx.strokeRect(cx - 66, headY - 210, 132, 120);
      ctx.fillRect(cx - 104, headY - 98, 208, 20);
      ctx.strokeRect(cx - 104, headY - 98, 208, 20);
      break;
    case 'cap':
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.ellipse(cx, headY - 78, 104, 54, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx + 74, headY - 80, 62, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'helmet':
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.ellipse(cx, headY - 56, 118, 76, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'bun':
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.arc(cx, headY - 132, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    default:
  }
  drawFace(ctx, cx, headY + 14, pose);
}
