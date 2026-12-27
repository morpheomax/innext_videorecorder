import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import type { EditorClip, EditorTrackId } from '../../../features/editor/types';
import { insertClipsWithoutOverlap } from '../../../features/editor/model/timeline/timeline-ops';
import { moveClipsBy, trimClipEdge } from '../../../features/editor/model/timeline/edit-ops';
import { frameOf, snapToFrame, type ProjectFps } from '../../../features/editor/model/timeline/time';
import { clipEnd, sortClips } from '../../../features/editor/model/timeline/timeline-utils';

export interface CreateEditNavigationDeps {
  clipboardRef: RefObject<EditorClip | null>;
  clips: EditorClip[];
  cloneClipForInsertion: (source: EditorClip, startTime: number) => EditorClip;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  playhead: PlayheadStore;
  projectFps: ProjectFps;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  resolveInsertTrackId: (kind: EditorClip['kind'], preferred?: EditorTrackId) => string;
  seekTo: (time: number) => void;
  selectedClipId: string | null;
  selectedClipIds: Set<string>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSelectedClipIds: Dispatch<SetStateAction<Set<string>>>;
}

export function createEditNavigation(deps: CreateEditNavigationDeps) {
  const {
    clipboardRef,
    clips,
    cloneClipForInsertion,
    endHistoryTransaction,
    ensureToast,
    isTrackLocked,
    playhead,
    projectFps,
    pushHistorySnapshot,
    resolveInsertTrackId,
    seekTo,
    selectedClipId,
    selectedClipIds,
    setClips,
    setSelectedClipId,
    setSelectedClipIds,
  } = deps;

  function nudgeClips(frames: number, clipId?: string) {
    const ids = clipId
      ? new Set([clipId])
      : selectedClipIds.size > 0
        ? new Set(selectedClipIds)
        : selectedClipId
          ? new Set([selectedClipId])
          : new Set<string>();
    const movable = new Set(
      [...ids].filter((id) => {
        const clip = clips.find((entry) => entry.id === id);
        return clip && !isTrackLocked(clip.trackId);
      }),
    );
    if (movable.size === 0) {
      return;
    }
    const next = moveClipsBy(clips, movable, frames / projectFps, projectFps);
    if (!next) {
      ensureToast(t('No hay espacio: el clip chocaria con otro.'));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
  }

  /** Inspector timecode fields: sets an edge like a trim drag would. */
  function trimSelectedEdge(clipId: string, edge: 'start' | 'end', time: number) {
    const clip = clips.find((entry) => entry.id === clipId);
    if (!clip || isTrackLocked(clip.trackId)) {
      return;
    }
    const next = trimClipEdge(clips, clipId, edge, time, projectFps);
    if (next === clips) {
      ensureToast(t('Ese largo no es posible: limite del medio o de la pista.'));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
  }

  /** Clip edges across all tracks, for jumping between edit points. */
  function editPoints() {
    const points = new Set<number>([0]);
    clips.forEach((clip) => {
      points.add(snapToFrame(clip.startTime, projectFps));
      points.add(snapToFrame(clipEnd(clip), projectFps));
    });
    return [...points].sort((a, b) => a - b);
  }

  function jumpToEditPoint(direction: 1 | -1) {
    const points = editPoints();
    const here = snapToFrame(playhead.get(), projectFps);
    const target =
      direction > 0
        ? points.find((point) => point > here + 1e-6)
        : [...points].reverse().find((point) => point < here - 1e-6);
    if (target !== undefined) {
      seekTo(target);
    }
  }

  function stepFrames(frames: number) {
    seekTo(Math.max(0, (frameOf(playhead.get(), projectFps) + frames) / projectFps));
  }

  function duplicateClip(clipId: string) {
    const source = clips.find((clip) => clip.id === clipId);
    if (!source || isTrackLocked(source.trackId)) {
      return;
    }

    const clone = cloneClipForInsertion(source, clipEnd(source));
    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return insertClipsWithoutOverlap(current, [clone]);
    });
    setSelectedClipId(clone.id);
  }

  function duplicateSelectedClips() {
    const selected = clips
      .filter((clip) => selectedClipIds.has(clip.id))
      .filter((clip) => !isTrackLocked(clip.trackId))
      .sort(sortClips);

    if (selected.length <= 1) {
      if (selectedClipId) {
        duplicateClip(selectedClipId);
      }
      return;
    }

    const start = Math.min(...selected.map((clip) => clip.startTime));
    const end = Math.max(...selected.map(clipEnd));
    const offset = Math.max(0.2, end - start + 0.2);
    const clones = selected.map((clip) => cloneClipForInsertion(clip, clip.startTime + offset));
    const nextSelection = new Set(clones.map((clip) => clip.id));

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return insertClipsWithoutOverlap(current, clones);
    });
    setSelectedClipIds(nextSelection);
    setSelectedClipId(clones[0]?.id ?? null);
    ensureToast(`${clones.length} clips duplicados.`);
  }

  function copyClip(clipId: string) {
    const source = clips.find((clip) => clip.id === clipId);
    if (!source) {
      return;
    }

    clipboardRef.current = { ...source };
    ensureToast(t('Clip copiado.'));
  }

  function pasteClip() {
    const source = clipboardRef.current;
    if (!source) {
      ensureToast(t('No hay clip copiado.'));
      return;
    }

    const trackId = resolveInsertTrackId(source.kind, source.trackId);
    if (isTrackLocked(trackId)) {
      ensureToast(t('El track de destino esta bloqueado.'));
      return;
    }

    const clone = { ...cloneClipForInsertion(source, Math.max(0, playhead.get())), trackId };
    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return insertClipsWithoutOverlap(current, [clone]);
    });
    setSelectedClipId(clone.id);
    ensureToast(t('Clip pegado en el playhead.'));
  }

  return {
    nudgeClips,
    trimSelectedEdge,
    editPoints,
    jumpToEditPoint,
    stepFrames,
    duplicateClip,
    duplicateSelectedClips,
    copyClip,
    pasteClip,
  };
}
