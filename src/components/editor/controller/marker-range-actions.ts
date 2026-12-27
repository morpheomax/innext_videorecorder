import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import {
  addMarker,
  adjacentMarkerTime,
  removeMarker,
  updateMarker,
  type MarkerColor,
  type TimelineMarker,
} from '../../../features/editor/model/timeline/markers';
import { extractRange, liftRange, resolveRange } from '../../../features/editor/model/timeline/range';
import type { EditorClip, EditorTrackDefinition, EditorTrackId } from '../../../features/editor/types';
import { slipEdit } from '../../../features/editor/model/timeline/edit-ops';
import { snapToFrame, type ProjectFps } from '../../../features/editor/model/timeline/time';
import { type PointerGesture, createClipId } from '../editor-helpers';

export interface createMarkerRangeActionsDeps {
  beginHistoryTransaction: (source: EditorClip[]) => void;
  clips: EditorClip[];
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  formatTime: (seconds: number) => string;
  gestureRef: RefObject<PointerGesture | null>;
  inPoint: number | null;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  markers: TimelineMarker[];
  outPoint: number | null;
  playhead: PlayheadStore;
  projectFps: ProjectFps;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  seekTo: (time: number) => void;
  selectedClip: EditorClip | null;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setExportRangeOnly: Dispatch<SetStateAction<boolean>>;
  setInPoint: Dispatch<SetStateAction<number | null>>;
  setMarkerPopover: Dispatch<SetStateAction<{ id: string; left: number; top: number } | null>>;
  setMarkers: Dispatch<SetStateAction<TimelineMarker[]>>;
  setOutPoint: Dispatch<SetStateAction<number | null>>;
  totalDuration: number;
  tracks: EditorTrackDefinition[];
}

export function createMarkerRangeActions(deps: createMarkerRangeActionsDeps) {
  const {
    beginHistoryTransaction,
    clips,
    endHistoryTransaction,
    ensureToast,
    formatTime,
    gestureRef,
    inPoint,
    isTrackLocked,
    markers,
    outPoint,
    playhead,
    projectFps,
    pushHistorySnapshot,
    seekTo,
    selectedClip,
    setClips,
    setExportRangeOnly,
    setInPoint,
    setMarkerPopover,
    setMarkers,
    setOutPoint,
    totalDuration,
    tracks,
  } = deps;

  function addMarkerAtPlayhead() {
    const result = addMarker(
      markers,
      playhead.get(),
      projectFps,
      `marker-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    );
    if (!result.created) {
      ensureToast(t('Ya hay un marcador en {v0}. Doble clic para editarlo.', { v0: formatTime(result.marker.time) }));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setMarkers(result.markers);
    ensureToast(t('{label} en {v1}.', { label: result.marker.label, v1: formatTime(result.marker.time) }));
  }

  function changeMarker(id: string, patch: { label?: string; color?: MarkerColor }) {
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setMarkers((current) => updateMarker(current, id, patch, projectFps));
  }

  function deleteMarker(id: string) {
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setMarkers((current) => removeMarker(current, id));
    setMarkerPopover(null);
  }

  function jumpToMarker(direction: 1 | -1) {
    const target = adjacentMarkerTime(markers, playhead.get(), direction, projectFps);
    if (target === null) {
      ensureToast(
        markers.length === 0
          ? t('No hay marcadores. Pulsa M para agregar uno.')
          : t('No hay mas marcadores en esa direccion.'),
      );
      return;
    }
    seekTo(target);
  }

  function beginMarkerDrag(event: React.PointerEvent<HTMLButtonElement>, marker: TimelineMarker) {
    event.stopPropagation();
    if (event.button !== 0) {
      return;
    }
    beginHistoryTransaction(clips);
    gestureRef.current = { type: 'marker', id: marker.id, startX: event.clientX, baseTime: marker.time, moved: false };
  }

  // ----- In/out range -----

  function setRangePoint(which: 'in' | 'out', time: number | null) {
    const value = time === null ? null : snapToFrame(Math.max(0, time), projectFps);
    if (which === 'in') {
      setInPoint(value);
      if (value !== null && outPoint !== null && outPoint <= value) {
        setOutPoint(null);
      }
    } else {
      setOutPoint(value);
      if (value !== null && inPoint !== null && inPoint >= value) {
        setInPoint(null);
      }
    }
    if (value === null) {
      ensureToast(which === 'in' ? t('Entrada quitada.') : t('Salida quitada.'));
    } else {
      ensureToast(t('{v0} en {v1}.', { v0: which === 'in' ? 'Entrada' : 'Salida', v1: formatTime(value) }));
    }
  }

  function clearRange() {
    setInPoint(null);
    setOutPoint(null);
    setExportRangeOnly(false);
    ensureToast(t('Rango de entrada y salida quitado.'));
  }

  /** Lift (leave a gap) or extract (close it) the in/out range on unlocked tracks. */
  function removeRange(ripple: boolean) {
    if (inPoint === null && outPoint === null) {
      ensureToast(t('Marca primero una entrada (I) y una salida (O).'));
      return;
    }
    const range = resolveRange(inPoint, outPoint, totalDuration, projectFps);
    if (!range) {
      ensureToast(t('El rango esta vacio.'));
      return;
    }
    const trackIds = new Set(tracks.filter((track) => !isTrackLocked(track.id)).map((track) => track.id));
    const next = ripple
      ? extractRange(clips, range, trackIds, createClipId, projectFps)
      : liftRange(clips, range, trackIds, createClipId);
    if (!next) {
      ensureToast(t('El rango corta una transicion por la mitad. Ajusta la entrada o la salida.'));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
    if (ripple) {
      setOutPoint(null);
    }
    ensureToast(
      ripple ? t('Rango extraido ({v0}).', { v0: formatTime(range.end - range.start) }) : t('Rango levantado: queda un hueco.'),
    );
  }

  function slipSelected(frames: number) {
    if (!selectedClip || isTrackLocked(selectedClip.trackId)) {
      return;
    }
    const next = slipEdit(clips, selectedClip.id, frames / projectFps, projectFps);
    if (next === clips) {
      ensureToast(t('No hay mas material de la fuente en esa direccion.'));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
  }

  return {
    addMarkerAtPlayhead,
    changeMarker,
    deleteMarker,
    jumpToMarker,
    beginMarkerDrag,
    setRangePoint,
    clearRange,
    removeRange,
    slipSelected,
  };
}
