/**
 * Animated stickers: Lottie animations as motion elements. Sizes are in pixels at the
 * project's base width, like font sizes; the element box keeps the animation's proportions.
 */
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import type { MotionElement, MotionElementAnimation, MotionElementLoop } from '../../types';
import { formatDimensions } from '../timeline/format';

export interface StickerOptions {
  id: string;
  format: StudioFormat;
  /** Lottie JSON text. */
  data: string;
  emoji?: string;
  credit?: string;
  x?: number;
  y?: number;
  /** Width in pixels at the base width. Default a quarter of the short side. */
  size?: number;
  start?: number;
  end?: number;
  in?: MotionElementAnimation;
  out?: MotionElementAnimation;
  loop?: MotionElementLoop;
  speed?: number;
  repeat?: boolean;
}

/** Width over height of a Lottie animation (1 when the JSON has no size). */
export function lottieAspect(data: string) {
  try {
    const { w, h } = JSON.parse(data) as { w?: number; h?: number };
    return w && h && w > 0 && h > 0 ? w / h : 1;
  } catch {
    return 1;
  }
}

export function stickerElement(options: StickerOptions): MotionElement {
  const frame = formatDimensions(options.format);
  const size = options.size ?? Math.round(Math.min(frame.width, frame.height) * 0.28);
  const aspect = lottieAspect(options.data);
  return {
    id: options.id,
    type: 'lottie',
    x: options.x ?? 0.5,
    y: options.y ?? 0.5,
    width: size / frame.width,
    height: size / aspect / frame.height,
    lottie: { data: options.data, ...(options.emoji ? { emoji: options.emoji } : {}), ...(options.credit ? { credit: options.credit } : {}) },
    in: options.in ?? 'pop',
    out: options.out ?? 'fade',
    animDuration: 0.3,
    ...(options.loop && options.loop !== 'none' ? { loop: options.loop } : {}),
    ...(options.start !== undefined ? { start: options.start } : {}),
    ...(options.end !== undefined ? { end: options.end } : {}),
    ...(options.speed !== undefined && options.speed !== 1 ? { speed: options.speed } : {}),
    ...(options.repeat === false ? { repeat: false } : {}),
  };
}

/** Credit lines of the stickers in a set of clips (for get_credits and the export notes). */
export function stickerCredits(elements: MotionElement[]) {
  return [...new Set(elements.flatMap((element) => (element.type === 'lottie' && element.lottie?.credit ? [element.lottie.credit] : [])))];
}
