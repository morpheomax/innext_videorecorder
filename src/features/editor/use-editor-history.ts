import { useRef, type Dispatch, type SetStateAction } from 'react';
import type { EditorClip } from './types';

interface UseEditorHistoryOptions {
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  onResourcesRemoved: (clips: EditorClip[], remaining: EditorClip[]) => void;
  onSelectionRestore: (clips: EditorClip[]) => void;
  notify: (message: string) => void;
}

function cloneClipState(source: EditorClip[]) {
  return source.map((clip) => ({ ...clip }));
}

export function useEditorHistory({ setClips, onResourcesRemoved, onSelectionRestore, notify }: UseEditorHistoryOptions) {
  const undoHistoryRef = useRef<EditorClip[][]>([]);
  const redoHistoryRef = useRef<EditorClip[][]>([]);
  const historyTransactionRef = useRef(false);
  const skipHistoryRef = useRef(false);

  function beginHistoryTransaction(source: EditorClip[]) {
    if (skipHistoryRef.current || historyTransactionRef.current) {
      return;
    }

    historyTransactionRef.current = true;
    pushHistorySnapshot(source);
  }

  function endHistoryTransaction() {
    historyTransactionRef.current = false;
  }

  function pushHistorySnapshot(source: EditorClip[]) {
    if (skipHistoryRef.current) {
      return;
    }

    undoHistoryRef.current.push(cloneClipState(source));
    redoHistoryRef.current = [];
    if (undoHistoryRef.current.length > 40) {
      undoHistoryRef.current.shift();
    }
  }

  function undoLastChange() {
    endHistoryTransaction();
    const previous = undoHistoryRef.current.pop();
    if (!previous) {
      notify('No hay acciones para deshacer.');
      return;
    }

    setClips((current) => {
      redoHistoryRef.current.push(cloneClipState(current));
      const previousIds = new Set(previous.map((clip) => clip.id));
      const removed = current.filter((clip) => !previousIds.has(clip.id));
      onResourcesRemoved(removed, previous);
      return cloneClipState(previous);
    });
    onSelectionRestore(previous);
    notify('Accion deshecha.');
  }

  function redoLastChange() {
    endHistoryTransaction();
    const next = redoHistoryRef.current.pop();
    if (!next) {
      notify('No hay acciones para rehacer.');
      return;
    }

    setClips((current) => {
      undoHistoryRef.current.push(cloneClipState(current));
      const nextIds = new Set(next.map((clip) => clip.id));
      const removed = current.filter((clip) => !nextIds.has(clip.id));
      onResourcesRemoved(removed, next);
      return cloneClipState(next);
    });
    onSelectionRestore(next);
    notify('Accion rehecha.');
  }

  function clearHistory() {
    undoHistoryRef.current = [];
    redoHistoryRef.current = [];
    endHistoryTransaction();
  }

  return {
    beginHistoryTransaction,
    endHistoryTransaction,
    pushHistorySnapshot,
    undoLastChange,
    redoLastChange,
    clearHistory,
    skipHistoryRef,
  };
}
