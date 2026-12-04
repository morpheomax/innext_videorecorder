import { useRef, type Dispatch, type SetStateAction } from 'react';
import type { EditorClip } from './types';

interface UseEditorHistoryOptions {
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  /** Latest committed clips (used to detect empty steps and reachable resources). */
  getCurrentClips: () => EditorClip[];
  /** Clips left the timeline: release playback nodes only (the clip may come back via undo/redo). */
  onClipsDetached: (clips: EditorClip[]) => void;
  /** No snapshot can restore this object URL anymore: it is safe to revoke. */
  onUrlReleased: (url: string) => void;
  onSelectionRestore: (clips: EditorClip[]) => void;
  notify: (message: string) => void;
  limit?: number;
}

function cloneClipState(source: EditorClip[]) {
  return source.map((clip) => ({ ...clip }));
}

function sameClip(a: EditorClip, b: EditorClip) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof EditorClip>;
  for (const key of keys) {
    if (a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

export function sameClipState(a: EditorClip[], b: EditorClip[]) {
  return a.length === b.length && a.every((clip, index) => sameClip(clip, b[index]));
}

export function useEditorHistory({
  setClips,
  getCurrentClips,
  onClipsDetached,
  onUrlReleased,
  onSelectionRestore,
  notify,
  limit = 40,
}: UseEditorHistoryOptions) {
  const undoHistoryRef = useRef<EditorClip[][]>([]);
  const redoHistoryRef = useRef<EditorClip[][]>([]);
  const historyTransactionRef = useRef(false);
  const skipHistoryRef = useRef(false);

  function collectReachableUrls(liveClips: EditorClip[]) {
    const urls = new Set<string>();
    const add = (clips: EditorClip[]) => clips.forEach((clip) => clip.url && urls.add(clip.url));
    add(liveClips);
    undoHistoryRef.current.forEach(add);
    redoHistoryRef.current.forEach(add);
    return urls;
  }

  /** Revokes URLs of dropped snapshots that nothing else references. */
  function releaseDropped(dropped: EditorClip[][], liveClips: EditorClip[] = getCurrentClips()) {
    if (dropped.length === 0) {
      return;
    }

    const reachable = collectReachableUrls(liveClips);
    for (const snapshot of dropped) {
      for (const clip of snapshot) {
        if (clip.url && !reachable.has(clip.url)) {
          reachable.add(clip.url);
          onUrlReleased(clip.url);
        }
      }
    }
  }

  /** True when any history snapshot can still restore this URL. */
  function isUrlInHistory(url: string) {
    const has = (clips: EditorClip[]) => clips.some((clip) => clip.url === url);
    return undoHistoryRef.current.some(has) || redoHistoryRef.current.some(has);
  }

  function beginHistoryTransaction(source: EditorClip[]) {
    if (skipHistoryRef.current || historyTransactionRef.current) {
      return;
    }

    historyTransactionRef.current = true;
    pushHistorySnapshot(source);
  }

  function endHistoryTransaction() {
    if (!historyTransactionRef.current) {
      return;
    }

    historyTransactionRef.current = false;
    // A click or slider touch that changed nothing must not leave an empty undo step.
    const last = undoHistoryRef.current[undoHistoryRef.current.length - 1];
    if (last && sameClipState(last, getCurrentClips())) {
      undoHistoryRef.current.pop();
    }
  }

  function pushHistorySnapshot(source: EditorClip[]) {
    if (skipHistoryRef.current) {
      return;
    }

    undoHistoryRef.current.push(cloneClipState(source));
    const droppedRedo = redoHistoryRef.current;
    redoHistoryRef.current = [];
    const droppedUndo = undoHistoryRef.current.length > limit ? [undoHistoryRef.current.shift()!] : [];
    releaseDropped([...droppedRedo, ...droppedUndo]);
  }

  function restore(target: EditorClip[], pushTo: EditorClip[][]) {
    setClips((current) => {
      pushTo.push(cloneClipState(current));
      const targetIds = new Set(target.map((clip) => clip.id));
      onClipsDetached(current.filter((clip) => !targetIds.has(clip.id)));
      return cloneClipState(target);
    });
    onSelectionRestore(target);
  }

  function undoLastChange() {
    historyTransactionRef.current = false;
    const previous = undoHistoryRef.current.pop();
    if (!previous) {
      notify('No hay acciones para deshacer.');
      return;
    }

    restore(previous, redoHistoryRef.current);
    notify('Accion deshecha.');
  }

  function redoLastChange() {
    historyTransactionRef.current = false;
    const next = redoHistoryRef.current.pop();
    if (!next) {
      notify('No hay acciones para rehacer.');
      return;
    }

    restore(next, undoHistoryRef.current);
    notify('Accion rehecha.');
  }

  /**
   * Drops all history. When the timeline is being replaced (e.g. loading a project),
   * pass the clips that will be shown next: everything else becomes releasable.
   */
  function clearHistory(nextClips?: EditorClip[]) {
    const dropped = [...undoHistoryRef.current, ...redoHistoryRef.current];
    undoHistoryRef.current = [];
    redoHistoryRef.current = [];
    historyTransactionRef.current = false;
    releaseDropped(dropped, nextClips ?? getCurrentClips());
  }

  return {
    beginHistoryTransaction,
    endHistoryTransaction,
    pushHistorySnapshot,
    undoLastChange,
    redoLastChange,
    clearHistory,
    isUrlInHistory,
    skipHistoryRef,
  };
}
