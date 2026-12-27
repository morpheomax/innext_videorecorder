/**
 * Lottie stickers for motion scenes. lottie-web's light canvas player (MIT, ~260 KB) loads only
 * when a project has a sticker. The light build has no expression engine, so an imported .json
 * cannot run code. Each animation renders the exact frame for a time (goToAndStop), so preview
 * and export match. Until the player and an animation are ready, lottieFrame returns null and
 * onLottieReady lets the preview draw again; the export waits for prepareLottie.
 */
import type { AnimationConfigWithData, AnimationItem, LottiePlayer } from 'lottie-web';

/** Longest side of the canvas each animation renders into. */
const RENDER_SIDE = 768;
const MAX_INSTANCES = 24;

let player: LottiePlayer | null = null;
let loading: Promise<LottiePlayer | null> | null = null;
const listeners = new Set<() => void>();

interface Instance {
  anim: AnimationItem;
  canvas: HTMLCanvasElement;
  ready: Promise<boolean>;
  loaded: boolean;
  failed: boolean;
}

/** Keyed by the animation JSON text; the oldest are dropped past MAX_INSTANCES. */
const instances = new Map<string, Instance>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function ensureLottie(): Promise<LottiePlayer | null> {
  if (player) {
    return Promise.resolve(player);
  }
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  loading ??= import('lottie-web/build/player/lottie_light_canvas')
    .then((module) => {
      player = (module.default ?? module) as LottiePlayer;
      notify();
      return player;
    })
    .catch(() => {
      loading = null;
      return null;
    });
  return loading;
}

export function onLottieReady(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Checks that text is a Lottie animation: version, frame rate, frames and size. */
export function parseLottie(text: string): { width: number; height: number; fps: number; frames: number } | null {
  try {
    const data = JSON.parse(text) as { v?: unknown; fr?: unknown; ip?: unknown; op?: unknown; w?: unknown; h?: unknown; layers?: unknown };
    const fps = Number(data.fr);
    const frames = Number(data.op) - Number(data.ip ?? 0);
    const width = Number(data.w);
    const height = Number(data.h);
    if (!Array.isArray(data.layers) || !(fps > 0) || !(frames > 0) || !(width > 0) || !(height > 0)) {
      return null;
    }
    return { width, height, fps, frames };
  } catch {
    return null;
  }
}

function instanceFor(data: string): Instance | null {
  const existing = instances.get(data);
  if (existing) {
    return existing;
  }
  if (!player) {
    void ensureLottie();
    return null;
  }
  const info = parseLottie(data);
  if (!info) {
    return null;
  }
  const scale = RENDER_SIDE / Math.max(info.width, info.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(info.width * scale));
  canvas.height = Math.max(1, Math.round(info.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  // With its own 2D context the canvas renderer needs no DOM container (the typings require one).
  const anim = player.loadAnimation({
    renderer: 'canvas',
    loop: false,
    autoplay: false,
    animationData: JSON.parse(data),
    rendererSettings: { context, clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' },
  } as unknown as AnimationConfigWithData<'canvas'>);
  const instance: Instance = { anim, canvas, loaded: anim.isLoaded, failed: false, ready: Promise.resolve(true) };
  if (!instance.loaded) {
    instance.ready = new Promise<boolean>((resolve) => {
      anim.addEventListener('DOMLoaded', () => {
        instance.loaded = true;
        notify();
        resolve(true);
      });
      anim.addEventListener('data_failed', () => {
        instance.failed = true;
        resolve(false);
      });
    });
  }
  // No anim.resize(): without a DOM container it measures zero and blanks the canvas.
  instances.set(data, instance);
  if (instances.size > MAX_INSTANCES) {
    const [oldest] = instances.keys();
    instances.get(oldest)?.anim.destroy();
    instances.delete(oldest);
  }
  return instance;
}

/** The frame of the animation at `time` seconds, or null while it loads. */
export function lottieFrame(data: string, time: number, speed = 1, repeat = true): { image: HTMLCanvasElement; width: number; height: number } | null {
  const instance = instanceFor(data);
  if (!instance?.loaded || instance.failed) {
    return null;
  }
  const { anim } = instance;
  const total = Math.max(1, anim.totalFrames);
  const raw = Math.max(0, time) * anim.frameRate * Math.max(0.05, speed);
  const frame = repeat ? raw % total : Math.min(raw, total - 1);
  anim.goToAndStop(frame, true);
  return { image: instance.canvas, width: instance.canvas.width, height: instance.canvas.height };
}

/** Loads the player and every animation; resolves false if any could not be loaded. */
export async function prepareLottie(datas: string[]) {
  if (!(await ensureLottie())) {
    return false;
  }
  const results = await Promise.all([...new Set(datas)].map((data) => instanceFor(data)?.ready ?? Promise.resolve(false)));
  return results.every(Boolean);
}
