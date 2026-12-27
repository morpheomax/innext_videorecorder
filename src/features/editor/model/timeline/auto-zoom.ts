/**
 * Auto zoom for screen recordings: zooms in where the screen changes (a click that opens a menu,
 * typing in a field) and back out when the change is spread over the whole screen (scrolling,
 * switching windows). The browser cannot see clicks in other apps, so activity comes from the
 * pixels. The result is ordinary scale/x/y keyframes the user can edit.
 */
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import { formatDimensions } from './format';
import { setKeyframe } from '../motion/keyframes';
import type { EditorClip, KeyframeProperty } from '../../types';

/** Change between two analysed frames. Coordinates are fractions of the source frame. */
export interface ActivitySample {
  /** Media time of the later frame, seconds. */
  t: number;
  /** Fraction of pixels that changed (0..1). */
  changed: number;
  /** Box around the changed pixels. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ZoomSegment {
  /** Media seconds the zoom is fully in. */
  start: number;
  end: number;
  /** Zoom target, fraction of the source frame. */
  cx: number;
  cy: number;
  scale: number;
}

export interface AutoZoomOptions {
  /** Strongest zoom (1.2..3). */
  maxScale?: number;
  /** Less than this fraction of changed pixels is noise (the cursor). */
  minChange?: number;
  /** Changes covering more of the screen than this are not a point of interest. */
  maxArea?: number;
  /** Seconds a zoom stays after the last activity. */
  hold?: number;
  /** Seconds to zoom in or out. */
  ramp?: number;
}

const DEFAULTS: Required<AutoZoomOptions> = { maxScale: 1.8, minChange: 0.0015, maxArea: 0.3, hold: 1.6, ramp: 0.6 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Zoom segments from frame activity. Pure, so it is easy to test and tune. */
export function planAutoZoom(samples: ActivitySample[], options: AutoZoomOptions = {}): ZoomSegment[] {
  const o = { ...DEFAULTS, ...options };
  const segments: Array<ZoomSegment & { x0: number; y0: number; x1: number; y1: number; weight: number; last: number }> = [];
  for (const sample of samples) {
    const area = (sample.x1 - sample.x0) * (sample.y1 - sample.y0);
    const wide = area > o.maxArea;
    const current = segments.at(-1);
    if (wide && sample.changed >= o.minChange) {
      // Scrolling or a new window: the zoom ends here.
      if (current && current.end > sample.t) {
        current.end = Math.max(current.start + 0.4, sample.t - o.ramp);
      }
      continue;
    }
    if (sample.changed < o.minChange) {
      continue;
    }
    const cx = (sample.x0 + sample.x1) / 2;
    const cy = (sample.y0 + sample.y1) / 2;
    const near = current && sample.t - current.last <= o.hold && Math.hypot(cx - current.cx, cy - current.cy) < 0.22;
    if (current && near) {
      const weight = current.weight + sample.changed;
      current.cx = (current.cx * current.weight + cx * sample.changed) / weight;
      current.cy = (current.cy * current.weight + cy * sample.changed) / weight;
      current.weight = weight;
      current.x0 = Math.min(current.x0, sample.x0);
      current.y0 = Math.min(current.y0, sample.y0);
      current.x1 = Math.max(current.x1, sample.x1);
      current.y1 = Math.max(current.y1, sample.y1);
      current.last = sample.t;
      current.end = sample.t + o.hold;
      continue;
    }
    segments.push({ start: Math.max(0, sample.t - 0.25), end: sample.t + o.hold, cx, cy, scale: 1, x0: sample.x0, y0: sample.y0, x1: sample.x1, y1: sample.y1, weight: sample.changed, last: sample.t });
  }
  return segments
    .map(({ start, end, cx, cy, x0, y0, x1, y1 }) => {
      // Fit the whole active area with some margin, never closer than maxScale.
      const span = Math.max(x1 - x0, y1 - y0, 0.05);
      return { start, end, cx, cy, scale: Number(clamp(0.7 / span, 1.25, o.maxScale).toFixed(3)) };
    })
    .filter((segment) => segment.end - segment.start >= 0.6);
}

/** Size of the clip's picture relative to the frame before scaling (cover or contain fit). */
export function pictureBox(sourceAspect: number, frameAspect: number, fit: 'cover' | 'contain') {
  const wider = sourceAspect > frameAspect;
  if (fit === 'cover') {
    return wider ? { width: sourceAspect / frameAspect, height: 1 } : { width: 1, height: frameAspect / sourceAspect };
  }
  return wider ? { width: 1, height: frameAspect / sourceAspect } : { width: sourceAspect / frameAspect, height: 1 };
}

/** Layer position that brings `target` (fraction of the picture) to the frame center without showing edges. */
function positionFor(target: number, size: number, base: number) {
  const ideal = base - (target - 0.5) * size;
  if (size < 1) {
    return base;
  }
  return clamp(ideal, 1 - size / 2, size / 2);
}

const ZOOM_PROPERTIES: KeyframeProperty[] = ['scale', 'x', 'y'];

/** Clip without its scale/x/y animation (remove auto zoom). */
export function clearZoomKeyframes(clip: EditorClip): Partial<EditorClip> {
  const keyframes = { ...(clip.keyframes ?? {}) };
  ZOOM_PROPERTIES.forEach((property) => delete keyframes[property]);
  return { keyframes: Object.keys(keyframes).length > 0 ? keyframes : undefined };
}

/**
 * Scale/x/y keyframes for the segments (media seconds) on a clip. Replaces earlier scale/x/y
 * animation. Segments outside the clip's media range are skipped.
 */
export function zoomKeyframes(clip: EditorClip, segments: ZoomSegment[], picture: { width: number; height: number }, ramp = DEFAULTS.ramp): Partial<EditorClip> {
  const speed = clip.speed ?? 1;
  const length = (clip.trimEnd - clip.trimStart) / speed;
  const local = (media: number) => (media - clip.trimStart) / speed;
  const baseScale = clip.scale ?? 1;
  const baseX = clip.x ?? 0.5;
  const baseY = clip.y ?? 0.5;
  let draft: EditorClip = { ...clip, ...clearZoomKeyframes(clip) };
  const put = (time: number, scale: number, x: number, y: number) => {
    if (time < 0 || time > length) {
      return;
    }
    draft = { ...draft, keyframes: setKeyframe(draft, 'scale', time, scale) };
    draft = { ...draft, keyframes: setKeyframe(draft, 'x', time, x) };
    draft = { ...draft, keyframes: setKeyframe(draft, 'y', time, y) };
  };
  const inside = segments
    .map((segment) => ({ ...segment, start: clamp(local(segment.start), 0, length), end: clamp(local(segment.end), 0, length) }))
    .filter((segment) => segment.end - segment.start >= 0.3);
  // A zoom that runs into the next one hands over with a pan of `ramp` seconds.
  for (let index = 1; index < inside.length; index += 1) {
    const previous = inside[index - 1];
    if (inside[index].start < previous.end + ramp) {
      previous.end = Math.max(previous.start, inside[index].start - ramp);
    }
  }
  inside.forEach((segment, index) => {
    const scale = baseScale * segment.scale;
    const x = positionFor(segment.cx, picture.width * scale, baseX);
    const y = positionFor(segment.cy, picture.height * scale, baseY);
    const previous = inside[index - 1];
    const next = inside[index + 1];
    // Zoom in from the full view unless the previous zoom is still on (then pan across).
    if (!previous || segment.start - previous.end > ramp * 2) {
      put(Math.max(0, segment.start - ramp), baseScale, baseX, baseY);
    }
    put(segment.start, scale, x, y);
    put(segment.end, scale, x, y);
    if (!next || next.start - segment.end > ramp * 2) {
      put(Math.min(length, segment.end + ramp), baseScale, baseX, baseY);
    }
  });
  return { keyframes: draft.keyframes };
}

/**
 * Everything auto zoom needs for a clip: plans the zooms from activity (media seconds) and turns
 * them into keyframes for the project format. `samples` outside the clip's media range are ignored.
 */
export function autoZoomPatch(clip: EditorClip, samples: ActivitySample[], sourceAspect: number, format: StudioFormat, maxScale = DEFAULTS.maxScale) {
  const inRange = samples.filter((sample) => sample.t >= clip.trimStart && sample.t <= clip.trimEnd);
  const segments = planAutoZoom(inRange, { maxScale });
  const frame = formatDimensions(format);
  const fit = clip.fit ?? (clip.trackId === 'video-1' ? 'cover' : 'contain');
  const picture = pictureBox(sourceAspect, frame.width / frame.height, fit);
  return { segments, patch: segments.length > 0 ? zoomKeyframes(clip, segments, picture) : {} };
}
