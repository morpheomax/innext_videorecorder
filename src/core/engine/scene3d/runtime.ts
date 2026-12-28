/**
 * Light entry point for 3D scenes: three.js (~700 KB) is loaded only when a project uses a 3D scene.
 * Until it is loaded, renderScene3D returns null and the caller draws nothing for the world;
 * onScene3DReady lets the preview draw again once it arrives. The export waits for ensureScene3D.
 */
import type { Scene3D } from '../../../features/editor/model/motion/scene3d';
import type { Explainer3D } from '../../../features/editor/model/motion/explainer3d';

type RendererModule = typeof import('./renderer');

let loaded: RendererModule | null = null;
let loading: Promise<RendererModule | null> | null = null;
const listeners = new Set<() => void>();

export function ensureScene3D(): Promise<RendererModule | null> {
  if (loaded) {
    return Promise.resolve(loaded);
  }
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (!loading) {
    loading = import('./renderer')
      .then((module) => {
        loaded = module;
        listeners.forEach((listener) => listener());
        return module;
      })
      .catch(() => {
        loading = null;
        return null;
      });
  }
  return loading;
}

/** Calls `listener` once the renderer has loaded. Returns an unsubscribe function. */
export function onScene3DReady(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isScene3DReady() {
  return loaded !== null;
}

/** The rendered frame, or null while three.js is loading (and starts loading it). */
export function renderScene3D(spec: Scene3D, time: number, width: number, height: number) {
  if (!loaded) {
    void ensureScene3D();
    return null;
  }
  return loaded.renderScene3D(spec, time, width, height);
}

/** A frame of a 3D explainer scene, or null while three.js is loading (and starts loading it). */
export function renderExplainer3D(spec: Explainer3D, time: number, length: number, width: number, height: number) {
  if (!loaded) {
    void ensureScene3D();
    return null;
  }
  return loaded.renderExplainer3D(spec, time, length, width, height);
}

/** Whether a clip needs the 3D engine (story scenes and explainer scenes). */
export function needs3D(clip: { motion?: { scene3d?: unknown; explainer3d?: unknown } }) {
  return Boolean(clip.motion?.scene3d || clip.motion?.explainer3d);
}
