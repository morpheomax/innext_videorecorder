/** Frame-based time helpers. The timeline stores seconds; edits land on frame boundaries. */

export const PROJECT_FPS_OPTIONS = [24, 25, 30, 60] as const;
export type ProjectFps = (typeof PROJECT_FPS_OPTIONS)[number];
export const DEFAULT_FPS: ProjectFps = 30;

export function normalizeFps(value: unknown): ProjectFps {
  return PROJECT_FPS_OPTIONS.includes(value as ProjectFps) ? (value as ProjectFps) : DEFAULT_FPS;
}

export function frameDuration(fps: number) {
  return 1 / fps;
}

/** Nearest frame index (tolerates float noise such as 0.1 + 0.2). */
export function frameOf(seconds: number, fps: number) {
  return Math.round(seconds * fps + 1e-6);
}

export function snapToFrame(seconds: number, fps: number) {
  return frameOf(seconds, fps) / fps;
}

function pad(value: number, length = 2) {
  return String(Math.max(0, Math.floor(value))).padStart(length, '0');
}

/** `HH:MM:SS:FF` */
export function formatTimecode(seconds: number, fps: number) {
  const total = Math.max(0, frameOf(seconds, fps));
  const frames = total % fps;
  const totalSeconds = Math.floor(total / fps);
  return `${pad(totalSeconds / 3600)}:${pad((totalSeconds % 3600) / 60)}:${pad(totalSeconds % 60)}:${pad(frames)}`;
}

/** Short label for clip lengths: `4s 12f` or `1:02 05f`. */
export function formatDurationFrames(seconds: number, fps: number) {
  const total = Math.max(0, frameOf(seconds, fps));
  const frames = total % fps;
  const totalSeconds = Math.floor(total / fps);
  const minutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const head = minutes > 0 ? `${minutes}:${pad(secs)}` : `${secs}s`;
  return frames > 0 ? `${head} ${pad(frames)}f` : head;
}

/**
 * Parses what a user may type into a time field:
 * - `120f` frames
 * - `hh:mm:ss:ff` timecode
 * - `hh:mm:ss(.ms)`, `mm:ss(.ms)`
 * - plain seconds (`12.5`, `12,5`)
 * Returns seconds snapped to a frame, or null if invalid.
 */
export function parseTimecode(input: string, fps: number): number | null {
  const value = input.trim().replace(',', '.');
  if (!value) {
    return null;
  }

  const framesOnly = /^(\d+)\s*f$/i.exec(value);
  if (framesOnly) {
    return Number(framesOnly[1]) / fps;
  }

  const parts = value.split(':');
  if (parts.some((part) => part === '' || !/^\d+(\.\d+)?$/.test(part))) {
    return null;
  }
  const numbers = parts.map(Number);

  let seconds: number;
  if (numbers.length === 4) {
    const [hours, minutes, secs, frames] = numbers;
    if (minutes >= 60 || secs >= 60 || frames >= fps || !Number.isInteger(frames)) {
      return null;
    }
    seconds = hours * 3600 + minutes * 60 + secs + frames / fps;
  } else if (numbers.length === 3) {
    const [hours, minutes, secs] = numbers;
    if (minutes >= 60 || secs >= 60) {
      return null;
    }
    seconds = hours * 3600 + minutes * 60 + secs;
  } else if (numbers.length === 2) {
    const [minutes, secs] = numbers;
    if (secs >= 60) {
      return null;
    }
    seconds = minutes * 60 + secs;
  } else {
    seconds = numbers[0];
  }

  return Number.isFinite(seconds) ? snapToFrame(seconds, fps) : null;
}
