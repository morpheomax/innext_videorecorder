import { t } from '../../../../i18n';
/** Timeline markers: named, colored points on the ruler (M adds one at the playhead). */
import { frameOf, snapToFrame } from './time';

export const MARKER_COLORS = ['amber', 'rose', 'sky', 'emerald', 'violet'] as const;
export type MarkerColor = (typeof MARKER_COLORS)[number];

export const MARKER_COLOR_CLASS: Record<MarkerColor, { bg: string; text: string; label: string }> = {
  amber: { bg: 'bg-amber-400', text: 'text-amber-200', label: t('Ambar') },
  rose: { bg: 'bg-rose-400', text: 'text-rose-200', label: t('Rojo') },
  sky: { bg: 'bg-sky-400', text: 'text-sky-200', label: t('Azul') },
  emerald: { bg: 'bg-emerald-400', text: 'text-emerald-200', label: t('Verde') },
  violet: { bg: 'bg-violet-400', text: 'text-violet-200', label: t('Violeta') },
};

export interface TimelineMarker {
  id: string;
  /** Seconds, frame aligned. */
  time: number;
  label: string;
  color: MarkerColor;
}

function sortMarkers(markers: TimelineMarker[]) {
  return [...markers].sort((a, b) => a.time - b.time);
}

export function markerAtFrame(markers: TimelineMarker[], time: number, fps: number) {
  const frame = frameOf(time, fps);
  return markers.find((marker) => frameOf(marker.time, fps) === frame) ?? null;
}

/** Adds a marker at `time`. When one already sits on that frame, it is returned unchanged. */
export function addMarker(markers: TimelineMarker[], time: number, fps: number, id: string, color: MarkerColor = 'amber') {
  const existing = markerAtFrame(markers, time, fps);
  if (existing) {
    return { markers, marker: existing, created: false };
  }
  const marker: TimelineMarker = { id, time: snapToFrame(Math.max(0, time), fps), label: t('Marcador {v0}', { v0: markers.length + 1 }), color };
  return { markers: sortMarkers([...markers, marker]), marker, created: true };
}

export function updateMarker(markers: TimelineMarker[], id: string, patch: Partial<Omit<TimelineMarker, 'id'>>, fps: number) {
  return sortMarkers(
    markers.map((marker) =>
      marker.id === id
        ? { ...marker, ...patch, time: patch.time === undefined ? marker.time : snapToFrame(Math.max(0, patch.time), fps) }
        : marker,
    ),
  );
}

export function removeMarker(markers: TimelineMarker[], id: string) {
  return markers.filter((marker) => marker.id !== id);
}

/** Next (direction 1) or previous (-1) marker time strictly away from `time`, or null. */
export function adjacentMarkerTime(markers: TimelineMarker[], time: number, direction: 1 | -1, fps: number) {
  const here = frameOf(time, fps);
  const frames = markers.map((marker) => frameOf(marker.time, fps));
  const candidates = direction > 0 ? frames.filter((frame) => frame > here) : frames.filter((frame) => frame < here);
  if (candidates.length === 0) {
    return null;
  }
  return (direction > 0 ? Math.min(...candidates) : Math.max(...candidates)) / fps;
}

/** Validates markers read from a saved project. */
export function normalizeMarkers(value: unknown): TimelineMarker[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return sortMarkers(
    value.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') {
        return [];
      }
      const { id, time, label, color } = entry as Partial<TimelineMarker>;
      if (typeof id !== 'string' || typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
        return [];
      }
      return [{
        id,
        time,
        label: typeof label === 'string' ? label.slice(0, 80) : '',
        color: MARKER_COLORS.includes(color as MarkerColor) ? (color as MarkerColor) : 'amber',
      }];
    }),
  );
}
