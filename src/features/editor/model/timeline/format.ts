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
