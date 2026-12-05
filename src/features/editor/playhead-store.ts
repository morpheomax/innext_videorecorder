/**
 * Playhead time outside React state. During playback it changes every animation frame; only the
 * components that show it (playhead line, timecode) subscribe, so the editor tree does not
 * re-render 60 times per second.
 */
import { useSyncExternalStore } from 'react';

export interface PlayheadStore {
  get: () => number;
  set: (time: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createPlayheadStore(initial = 0): PlayheadStore {
  let time = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => time,
    set: (next) => {
      if (next === time) {
        return;
      }
      time = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Current playhead time; re-renders the caller on every change. */
export function usePlayheadTime(store: PlayheadStore) {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
