import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { TIMELINE_LABEL_WIDTH } from '../timeline/timeline-types';
import { insertTrack } from '../../../features/editor/model/timeline/tracks';
import type { EditorClip, EditorTrackDefinition, EditorTrackId } from '../../../features/editor/types';
import { type PlaceMode } from '../../../features/editor/model/timeline/edit-ops';
import { clamp } from '../../../features/editor/model/timeline/timeline-utils';
import { MIN_ZOOM, MAX_ZOOM } from '../editor-helpers';

export interface CreateTrackActionsDeps {
  clips: EditorClip[];
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  setCollapsedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setEditMode: Dispatch<SetStateAction<PlaceMode>>;
  setLockedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setMutedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setSnapEnabled: Dispatch<SetStateAction<boolean>>;
  setSoloTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setTrackDucking: Dispatch<SetStateAction<Record<string, number>>>;
  setTrackPans: Dispatch<SetStateAction<Record<string, number>>>;
  setTrackVolumes: Dispatch<SetStateAction<Record<string, number>>>;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  setZoom: Dispatch<SetStateAction<number>>;
  timelineScrollRef: RefObject<HTMLDivElement | null>;
  totalDuration: number;
  tracks: EditorTrackDefinition[];
}

export function createTrackActions(deps: CreateTrackActionsDeps) {
  const {
    clips,
    endHistoryTransaction,
    ensureToast,
    pushHistorySnapshot,
    setCollapsedTrackIds,
    setEditMode,
    setLockedTrackIds,
    setMutedTrackIds,
    setSnapEnabled,
    setSoloTrackIds,
    setTrackDucking,
    setTrackPans,
    setTrackVolumes,
    setTracks,
    setZoom,
    timelineScrollRef,
    totalDuration,
    tracks,
  } = deps;

  function addTrack(kind: EditorTrackDefinition['kind'], position: 'top' | 'bottom' | 'lowest' = 'top') {
    const prefix = kind === 'audio' ? 'audio' : kind === 'overlay' ? 'overlay' : 'video';
    const count = tracks.filter((track) => track.kind === kind).length + 1;
    const id = `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const label = kind === 'audio' ? `A${count} Audio` : kind === 'overlay' ? `T${count} Texto` : `V${count} Video`;

    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setTracks((current) => insertTrack(current, { id, label, kind }, position));
    ensureToast(t('Canal agregado: {label}.', { label }));
    return id;
  }

  function removeTrack(trackId: EditorTrackId) {
    const track = tracks.find((entry) => entry.id === trackId);
    if (!track) {
      return;
    }

    if (clips.some((clip) => clip.trackId === trackId)) {
      ensureToast(t('No se puede quitar un canal con clips. Mueve o elimina sus clips primero.'));
      return;
    }

    if (tracks.filter((entry) => entry.kind === track.kind).length <= 1) {
      ensureToast(t('Debe quedar al menos un canal de ese tipo.'));
      return;
    }

    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setTracks((current) => current.filter((entry) => entry.id !== trackId));
    setCollapsedTrackIds((current) => {
      const next = new Set(current);
      next.delete(trackId);
      return next;
    });
    ensureToast(t('Canal quitado: {label}.', { label: track.label }));
  }

  function toggleTrackCollapsed(trackId: EditorTrackId) {
    setCollapsedTrackIds((current) => {
      const next = new Set(current);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  }

  function updateTrackVolume(trackId: EditorTrackId, value: number) {
    setTrackVolumes((current) => ({ ...current, [trackId]: value }));
  }

  function updateTrackPan(trackId: EditorTrackId, value: number) {
    setTrackPans((current) => ({ ...current, [trackId]: value }));
  }

  /** Track ducking depth in dB, or null to turn it off. */
  function updateTrackDucking(trackId: EditorTrackId, value: number | null) {
    setTrackDucking((current) => {
      const next = { ...current };
      if (value === null) {
        delete next[trackId];
      } else {
        next[trackId] = value;
      }
      return next;
    });
  }

  function toggleTrackMuted(trackId: EditorTrackId) {
    setMutedTrackIds((current) => {
      const next = new Set(current);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  }

  function toggleTrackSolo(trackId: EditorTrackId) {
    setSoloTrackIds((current) => {
      const next = new Set(current);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  }

  function toggleTrackLocked(trackId: EditorTrackId) {
    setLockedTrackIds((current) => {
      const next = new Set(current);
      if (next.has(trackId)) {
        next.delete(trackId);
        ensureToast(t('Pista desbloqueada.'));
      } else {
        next.add(trackId);
        ensureToast(t('Pista bloqueada para evitar cambios accidentales.'));
      }
      return next;
    });
  }

  function formatPan(value: number) {
    if (Math.abs(value) < 0.01) {
      return 'Centro';
    }

    return value < 0 ? `Izq ${Math.round(Math.abs(value) * 100)}%` : `Der ${Math.round(value * 100)}%`;
  }

  function changeEditMode(mode: PlaceMode) {
    setEditMode(mode);
    window.localStorage.setItem('studio-recorder-edit-mode', mode);
    ensureToast(
      mode === 'free'
        ? t('Modo libre: los clips quedan donde los sueltas.')
        : t('Modo ripple: insertar empuja y mover no deja huecos.'),
    );
  }

  function fitTimelineToWindow() {
    const scroller = timelineScrollRef.current;
    if (!scroller || totalDuration <= 0) {
      return;
    }
    const available = scroller.clientWidth - TIMELINE_LABEL_WIDTH - 48;
    setZoom(clamp(available / totalDuration, MIN_ZOOM, MAX_ZOOM));
    scroller.scrollLeft = 0;
  }

  function toggleSnap() {
    setSnapEnabled((current) => {
      const next = !current;
      window.localStorage.setItem('studio-recorder-snap-enabled', String(next));
      ensureToast(next ? t('Snap activado.') : t('Snap desactivado.'));
      return next;
    });
  }

  /** Proxies are shared by every clip cut from the same media. */

  return {
    addTrack,
    removeTrack,
    toggleTrackCollapsed,
    updateTrackVolume,
    updateTrackPan,
    updateTrackDucking,
    toggleTrackMuted,
    toggleTrackSolo,
    toggleTrackLocked,
    formatPan,
    changeEditMode,
    fitTimelineToWindow,
    toggleSnap,
  };
}
