/**
 * Fits a motion graphic inside the part of the frame the social apps leave free. Works on the
 * clip transform (position and scale), so every element keeps its own layout and stays editable.
 * A motion clip maps a frame fraction f to `position + (f - 0.5) * scale`.
 */
import type { MotionElement } from '../../types';
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import { safeArea, socialSafeZones, type FrameRect } from '../timeline/format';

export interface ClipPlacement {
  x: number;
  y: number;
  scale: number;
}

/** Elements that fill the frame (backgrounds, washes) are not content to fit. */
function isBackdrop(element: MotionElement) {
  return (element.width ?? 0) >= 0.98 && (element.height ?? 0) >= 0.98;
}

/** Box of an element in frame fractions (rotation ignored: a rough, safe estimate). */
export function elementBox(element: MotionElement): FrameRect {
  const w = element.width ?? 0;
  const h = element.height ?? 0;
  return { x0: element.x - w / 2, y0: element.y - h / 2, x1: element.x + w / 2, y1: element.y + h / 2 };
}

/** Box of an element after the clip transform. */
export function placedBox(box: FrameRect, placement: ClipPlacement): FrameRect {
  const map = (value: number, center: number) => center + (value - 0.5) * placement.scale;
  return { x0: map(box.x0, placement.x), x1: map(box.x1, placement.x), y0: map(box.y0, placement.y), y1: map(box.y1, placement.y) };
}

/** Union of the content boxes, or null when there is no content. */
export function contentBox(elements: MotionElement[]): FrameRect | null {
  const boxes = elements.filter((element) => !isBackdrop(element)).map(elementBox);
  if (boxes.length === 0) {
    return null;
  }
  return {
    x0: Math.min(...boxes.map((box) => box.x0)),
    y0: Math.min(...boxes.map((box) => box.y0)),
    x1: Math.max(...boxes.map((box) => box.x1)),
    y1: Math.max(...boxes.map((box) => box.y1)),
  };
}

const clampValue = (value: number, min: number, max: number) => (min > max ? (min + max) / 2 : Math.min(max, Math.max(min, value)));

/**
 * Position and scale that keep the content inside `area` and, for elements at the height of a
 * side zone (the app buttons), clear of that zone. Unchanged (0.5, 0.5, 1) when it already fits.
 */
export function fitToArea(elements: MotionElement[], format: StudioFormat, area: FrameRect = safeArea(format)): ClipPlacement {
  const identity = { x: 0.5, y: 0.5, scale: 1 };
  const content = elements.filter((element) => !isBackdrop(element));
  const all = contentBox(content);
  if (!all) {
    return identity;
  }
  const side = socialSafeZones(format).filter((zone) => zone.x0 > 0 && zone.y0 > 0 && zone.y1 < 1);
  const boxes = content.map(elementBox);
  const width = all.x1 - all.x0;
  const height = all.y1 - all.y0;
  let scale = Math.min(1, (area.y1 - area.y0) / Math.max(height, 1e-6), ((side.length ? 1 - area.x0 : area.x1) - area.x0) / Math.max(width, 1e-6));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const y = clampValue(0.5, area.y0 - (all.y0 - 0.5) * scale, area.y1 - (all.y1 - 0.5) * scale);
    // Right limit per element: the area edge, or the side zone's left edge where they share height.
    let low = area.x0 - (all.x0 - 0.5) * scale;
    let high = Infinity;
    boxes.forEach((box) => {
      const top = y + (box.y0 - 0.5) * scale;
      const bottom = y + (box.y1 - 0.5) * scale;
      const blocked = side.some((zone) => top < zone.y1 && bottom > zone.y0);
      const right = blocked ? area.x1 : Math.max(area.x1, 1 - area.x0);
      high = Math.min(high, right - (box.x1 - 0.5) * scale);
      low = Math.max(low, area.x0 - (box.x0 - 0.5) * scale);
    });
    if (low <= high + 1e-6) {
      const x = clampValue(0.5, low, high);
      const unchanged = Math.abs(x - 0.5) < 1e-4 && Math.abs(y - 0.5) < 1e-4 && scale > 0.9999;
      return unchanged ? identity : { x: round(x), y: round(y), scale: round(scale) };
    }
    scale *= 0.97;
  }
  return { x: 0.5, y: 0.5, scale: round(scale) };
}

const round = (value: number) => Math.round(value * 10000) / 10000;
