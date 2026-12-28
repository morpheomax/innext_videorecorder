import { t } from '../../../../i18n';
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';

/** Authoring size of each project format: pixel values (font sizes, radii) are at this width. */
export function formatDimensions(format: StudioFormat) {
  if (format === '9:16') {
    return { width: 720, height: 1280 };
  }
  if (format === '1:1') {
    return { width: 1080, height: 1080 };
  }
  if (format === '4:5') {
    return { width: 1080, height: 1350 };
  }
  return { width: 1280, height: 720 };
}

/** Part of the frame covered by a social app's interface. Fractions of the frame. */
export interface SafeZone {
  label: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Areas that Reels, TikTok and Shorts cover with their own buttons and texts in vertical video
 * (approximate, the apps change them now and then). Keep faces and text out of them.
 */
export function socialSafeZones(format: StudioFormat): SafeZone[] {
  if (format !== '9:16') {
    return [];
  }
  return [
    { label: t('Cuenta y menu'), x0: 0, y0: 0, x1: 1, y1: 0.1 },
    { label: t('Botones'), x0: 0.86, y0: 0.42, x1: 1, y1: 0.8 },
    { label: t('Descripcion y audio'), x0: 0, y0: 0.8, x1: 1, y1: 1 },
  ];
}

/** A rectangle in frame fractions. */
export interface FrameRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Space kept between content and a social zone. */
export const SAFE_MARGIN = 0.015;

/**
 * Captions bands of vertical video: top (under the account row) and bottom (over the description).
 * Captions are anchored by their edge to these lines, so no line of text enters a zone.
 */
export const CAPTION_LINES = { top: 0.1 + SAFE_MARGIN, bottom: 0.8 - SAFE_MARGIN };

/** Room the top captions use in 9:16 (one or two lines of reel captions). */
export const TOP_CAPTION_ROOM = 0.085;

/**
 * Where graphics can go without the app interface covering them. In 9:16 the top band under the
 * account row is kept for captions when `captions` is true (explainer scenes), and the right edge
 * stops before the app buttons. Other formats keep a thin title-safe margin.
 */
export function safeArea(format: StudioFormat, options: { captions?: boolean } = {}): FrameRect {
  if (format === '9:16') {
    const top = CAPTION_LINES.top + (options.captions ? TOP_CAPTION_ROOM + SAFE_MARGIN : 0);
    return { x0: 0.06, y0: top, x1: 0.86 - SAFE_MARGIN, y1: CAPTION_LINES.bottom };
  }
  return { x0: 0.04, y0: 0.05, x1: 0.96, y1: 0.95 };
}

/** Part of a rectangle that falls inside a social zone (null when it is clear of all of them). */
export function zoneHit(format: StudioFormat, box: FrameRect): SafeZone | null {
  return socialSafeZones(format).find((zone) => box.x0 < zone.x1 - 1e-4 && box.x1 > zone.x0 + 1e-4 && box.y0 < zone.y1 - 1e-4 && box.y1 > zone.y0 + 1e-4) ?? null;
}
