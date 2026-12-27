import { t } from '../../../i18n';
import { useRef, type Dispatch, type SetStateAction } from 'react';
import type { TimelineMarker } from '../model/timeline/markers';
import type { EditorClip, EditorTrackDefinition } from '../types';

/** One undo step: the clips, the track layout and the markers. */
export interface HistorySnapshot {
  clips: EditorClip[];
  tracks: EditorTrackDefinition[];
  markers: TimelineMarker[];
}

interface UseEditorHistoryOptions {
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  setMarkers: Dispatch<SetStateAction<TimelineMarker[]>>;
  /** Latest committed clips (used to detect empty steps and reachable resources). */
  getCurrentClips: () => EditorClip[];
  getCurrentTracks: () => EditorTrackDefinition[];
  getCurrentMarkers: () => TimelineMarker[];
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

function sameTracks(a: EditorTrackDefinition[], b: EditorTrackDefinition[]) {
  return a.length === b.length && a.every((track, index) => track.id === b[index].id && track.label === b[index].label && track.kind === b[index].kind);
}

function sameMarkers(a: TimelineMarker[], b: TimelineMarker[]) {
  return a.length === b.length && a.every((marker, index) => {
    const other = b[index];
    return marker.id === other.id && marker.time === other.time && marker.label === other.label && marker.color === other.color;
  });
}

export function useEditorHistory({
  setClips,
  setTracks,
  setMarkers,
  getCurrentClips,
  getCurrentTracks,
  getCurrentMarkers,
  onClipsDetached,
  onUrlReleased,
  onSelectionRestore,
  notify,
  limit = 40,
}: UseEditorHistoryOptions) {
  const undoHistoryRef = useRef<HistorySnapshot[]>([]);
  const redoHistoryRef = useRef<HistorySnapshot[]>([]);
  const historyTransactionRef = useRef(false);
  const skipHistoryRef = useRef(false);

  function collectReachableUrls(liveClips: EditorClip[]) {
    const urls = new Set<string>();
    const add = (clips: EditorClip[]) => clips.forEach((clip) => clip.url && urls.add(clip.url));
    add(liveClips);
    undoHistoryRef.current.forEach((snapshot) => add(snapshot.clips));
    redoHistoryRef.current.forEach((snapshot) => add(snapshot.clips));
    return urls;
  }

  /** Revokes URLs of dropped snapshots that nothing else references. */
  function releaseDropped(dropped: HistorySnapshot[], liveClips: EditorClip[] = getCurrentClips()) {
    if (dropped.length === 0) {
      return;
    }

    const reachable = collectReachableUrls(liveClips);
    for (const snapshot of dropped) {
      for (const clip of snapshot.clips) {
        if (clip.url && !reachable.has(clip.url)) {
          reachable.add(clip.url);
          onUrlReleased(clip.url);
        }
      }
    }
  }

  /** True when any history snapshot can still restore this URL. */
  function isUrlInHistory(url: string) {
    const has = (snapshot: HistorySnapshot) => snapshot.clips.some((clip) => clip.url === url);
    return undoHistoryRef.current.some(has) || redoHistoryRef.current.some(has);
  }

  function beginHistoryTransaction(source: EditorClip[]) {
    if (skipHistoryRef.current || historyTransactionRef.current) {
      return;
    }

    historyTransactionRef.current = true;
    pushHistorySnapshot(source);
  }

  /**
   * Closes the open transaction. Pass the clips just set when the state has not been
   * committed yet (the ref only updates on render).
   */
  function endHistoryTransaction(latestClips?: EditorClip[]) {
    if (!historyTransactionRef.current) {
      return;
    }

    historyTransactionRef.current = false;
    // A click or slider touch that changed nothing must not leave an empty undo step.
    const last = undoHistoryRef.current[undoHistoryRef.current.length - 1];
    if (last && sameClipState(last.clips, latestClips ?? getCurrentClips()) && sameTracks(last.tracks, getCurrentTracks()) && sameMarkers(last.markers, getCurrentMarkers())) {
      undoHistoryRef.current.pop();
    }
  }

  function pushHistorySnapshot(source: EditorClip[]) {
    if (skipHistoryRef.current) {
      return;
    }

    undoHistoryRef.current.push({ clips: cloneClipState(source), tracks: [...getCurrentTracks()], markers: [...getCurrentMarkers()] });
    const droppedRedo = redoHistoryRef.current;
    redoHistoryRef.current = [];
    const droppedUndo = undoHistoryRef.current.length > limit ? [undoHistoryRef.current.shift()!] : [];
    releaseDropped([...droppedRedo, ...droppedUndo]);
  }

  function restore(target: HistorySnapshot, pushTo: HistorySnapshot[]) {
    const current = getCurrentClips();
    pushTo.push({ clips: cloneClipState(current), tracks: [...getCurrentTracks()], markers: [...getCurrentMarkers()] });
    const targetIds = new Set(target.clips.map((clip) => clip.id));
    onClipsDetached(current.filter((clip) => !targetIds.has(clip.id)));
    setClips(cloneClipState(target.clips));
    setTracks([...target.tracks]);
    setMarkers([...target.markers]);
    onSelectionRestore(target.clips);
  }

  function undoLastChange() {
    historyTransactionRef.current = false;
    const previous = undoHistoryRef.current.pop();
    if (!previous) {
      notify(t('No hay acciones para deshacer.'));
      return false;
    }

    restore(previous, redoHistoryRef.current);
    notify(t('Accion deshecha.'));
    return true;
  }

  function redoLastChange() {
    historyTransactionRef.current = false;
    const next = redoHistoryRef.current.pop();
    if (!next) {
      notify(t('No hay acciones para rehacer.'));
      return false;
    }

    restore(next, undoHistoryRef.current);
    notify(t('Accion rehecha.'));
    return true;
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

  /** Hands over the undo/redo stacks (switching sequences) and leaves this history empty. */
  function takeHistory() {
    const taken = { undo: undoHistoryRef.current, redo: redoHistoryRef.current };
    undoHistoryRef.current = [];
    redoHistoryRef.current = [];
    historyTransactionRef.current = false;
    return taken;
  }

  /** Restores stacks taken with `takeHistory` (the current ones must be empty or already taken). */
  function putHistory(history: { undo: HistorySnapshot[]; redo: HistorySnapshot[] } | undefined) {
    undoHistoryRef.current = history ? [...history.undo] : [];
    redoHistoryRef.current = history ? [...history.redo] : [];
    historyTransactionRef.current = false;
  }

  return {
    takeHistory,
    putHistory,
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
