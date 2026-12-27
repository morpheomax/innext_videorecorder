import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { flushSync } from 'react-dom';
import type { EditorClip, EditorTrackId } from '../../../features/editor/types';
import { splitClipAt } from '../../../features/editor/model/timeline/timeline-ops';
import {
  MIN_CLIP_LENGTH,
  isValidTrackLayout,
  placeClipFree,
  rippleDelete,
} from '../../../features/editor/model/timeline/edit-ops';
import { snapToFrame, type ProjectFps } from '../../../features/editor/model/timeline/time';
import {
  FREEZE_DEFAULT_SECONDS,
  freezeTarget,
  insertFreezeFrame,
} from '../../../features/editor/model/timeline/freeze';
import { grabVideoFrame } from '../../../core/engine/frame-grab';
import {
  clamp,
  clipEnd,
  clipSpeed,
  isMediaClip,
  sortClips,
} from '../../../features/editor/model/timeline/timeline-utils';
import { mediaTimeAt } from '../../../core/engine/composition';
import { createClipId } from '../editor-helpers';

export interface CreateClipEditActionsDeps {
  clips: EditorClip[];
  clipsRef: RefObject<EditorClip[]>;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  getCompatibleTrackIds: (kind: EditorClip['kind']) => string[];
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  lockedTrackIds: Set<string>;
  playhead: PlayheadStore;
  projectFps: ProjectFps;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  registerAsset: (blob: Blob, name: string, knownAssetId?: string) => Promise<string | undefined>;
  revokeClipResources: (targetClips: EditorClip[], remainingClips?: EditorClip[]) => void;
  selectedClipId: string | null;
  selectedClipIds: Set<string>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSelectedClipIds: Dispatch<SetStateAction<Set<string>>>;
}

export function createClipEditActions(deps: CreateClipEditActionsDeps) {
  const {
    clips,
    clipsRef,
    endHistoryTransaction,
    ensureToast,
    getCompatibleTrackIds,
    isTrackLocked,
    lockedTrackIds,
    playhead,
    projectFps,
    pushHistorySnapshot,
    registerAsset,
    revokeClipResources,
    selectedClipId,
    selectedClipIds,
    setClips,
    setSelectedClipId,
    setSelectedClipIds,
  } = deps;

  function toggleClipReverse(target: EditorClip) {
    if (!isMediaClip(target)) {
      ensureToast(t('La reversa esta disponible para clips de video y audio.'));
      return;
    }

    updateClip(target.id, { reversed: !target.reversed });
    ensureToast(
      !target.reversed ? t('Clip en reversa. El audio se silencia para evitar desincronizacion.') : t('Reversa desactivada.'),
    );
  }

  /** Media trims from the inspector: kept inside the source and the minimum length. */
  function clampClipTrims(clip: EditorClip): EditorClip {
    const speed = clipSpeed(clip);
    const maxEnd = isMediaClip(clip) ? clip.duration : Number.POSITIVE_INFINITY;
    const trimStart = clamp(clip.trimStart, 0, Math.max(0, maxEnd - MIN_CLIP_LENGTH * speed));
    const trimEnd = clamp(clip.trimEnd, trimStart + MIN_CLIP_LENGTH * speed, maxEnd);
    return {
      ...clip,
      trimStart,
      trimEnd,
      duration: isMediaClip(clip) ? clip.duration : Math.max(clip.duration, trimEnd),
    };
  }

  function updateClip(clipId: string, patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) {
    setClips((current) => {
      const target = current.find((clip) => clip.id === clipId);
      if (!target) {
        return current;
      }
      const moves =
        patch.trackId !== undefined ||
        patch.startTime !== undefined ||
        patch.trimStart !== undefined ||
        patch.trimEnd !== undefined ||
        patch.speed !== undefined;
      if (moves && (isTrackLocked(target.trackId) || (patch.trackId !== undefined && isTrackLocked(patch.trackId)))) {
        ensureToast(t('La pista esta bloqueada. Desbloqueala para editar el clip.'));
        return current;
      }
      if (patch.trackId !== undefined && !getCompatibleTrackIds(target.kind).includes(patch.trackId)) {
        ensureToast(t('Ese clip no puede ir en esa pista.'));
        return current;
      }

      let nextClip: EditorClip = { ...target, ...patch };
      if (patch.trimStart !== undefined || patch.trimEnd !== undefined) {
        nextClip = clampClipTrims(nextClip);
      }

      let next: EditorClip[];
      if (patch.trackId !== undefined || patch.startTime !== undefined) {
        const staged = current.map((clip) =>
          clip.id === clipId ? { ...nextClip, trackId: target.trackId, startTime: target.startTime } : clip,
        );
        next = placeClipFree(staged, clipId, nextClip.trackId, nextClip.startTime, projectFps).clips;
      } else {
        next = current.map((clip) => (clip.id === clipId ? nextClip : clip));
        if (patch.speed !== undefined) {
          // A slower clip gets longer: push the later clips of its track (ripple).
          const delta = clipEnd(nextClip) - clipEnd(target);
          if (delta > 0) {
            next = next.map((clip) =>
              clip.id !== clipId && clip.trackId === target.trackId && clip.startTime > target.startTime + 1e-6
                ? { ...clip, startTime: snapToFrame(clip.startTime + delta, projectFps) }
                : clip,
            );
          }
        }
        if (!isValidTrackLayout(next.filter((clip) => clip.trackId === nextClip.trackId))) {
          ensureToast(t('No cabe: se superpondria demasiado con otro clip de la pista.'));
          return current;
        }
      }

      if (options?.commitHistory !== false) {
        endHistoryTransaction();
        pushHistorySnapshot(current);
      }
      return next.sort(sortClips);
    });
  }

  function deleteClip(clipId: string) {
    setClips((current) => {
      const target = current.find((clip) => clip.id === clipId);
      if (target && isTrackLocked(target.trackId)) {
        ensureToast(t('La pista esta bloqueada. Desbloqueala para eliminar el clip.'));
        return current;
      }

      endHistoryTransaction();
      pushHistorySnapshot(current);
      if (target) {
        revokeClipResources(
          [target],
          current.filter((clip) => clip.id !== clipId),
        );
      }
      return current.filter((clip) => clip.id !== clipId);
    });
    setSelectedClipId((current) => (current === clipId ? null : current));
  }

  function deleteSelectedClips(ripple = false) {
    const ids =
      selectedClipIds.size > 0 ? selectedClipIds : selectedClipId ? new Set([selectedClipId]) : new Set<string>();
    const deletableIds = new Set(
      [...ids].filter((id) => {
        const clip = clips.find((entry) => entry.id === id);
        return clip && !isTrackLocked(clip.trackId);
      }),
    );

    if (deletableIds.size === 0) {
      ensureToast(t('No hay clips desbloqueados seleccionados.'));
      return;
    }

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      const removed = current.filter((clip) => deletableIds.has(clip.id));
      revokeClipResources(
        removed,
        current.filter((clip) => !deletableIds.has(clip.id)),
      );
      return ripple
        ? rippleDelete(current, deletableIds, projectFps)
        : current.filter((clip) => !deletableIds.has(clip.id));
    });
    setSelectedClipIds((current) => new Set([...current].filter((id) => !deletableIds.has(id))));
    setSelectedClipId((current) => (current && deletableIds.has(current) ? null : current));
    const plural = deletableIds.size === 1 ? '' : 's';
    ensureToast(`${deletableIds.size} clip${plural} eliminado${plural}${ripple ? ' y hueco cerrado' : ''}.`);
  }

  function splitClip(clipId: string) {
    const source = clips.find((clip) => clip.id === clipId);
    if (!source) {
      return;
    }

    if (isTrackLocked(source.trackId)) {
      ensureToast(t('La pista esta bloqueada. Desbloqueala para cortar.'));
      return;
    }

    const pieces = splitClipAt(source, snapToFrame(playhead.get(), projectFps), createClipId());
    if (!pieces) {
      ensureToast(t('Mueve el cabezal dentro del clip para poder cortarlo.'));
      return;
    }

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return current.flatMap((clip) => (clip.id === clipId ? pieces : clip)).sort(sortClips);
    });
    setSelectedClipId(pieces[1].id);
    ensureToast(t('Clip dividido en el cabezal actual.'));
  }

  /**
   * Freeze frame: holds the video frame under the playhead (or `time`) for `length` seconds
   * and pushes what follows, so captions and music cues stay in sync. One undo step.
   */
  async function freezeFrame(clipId: string, length = FREEZE_DEFAULT_SECONDS, time = playhead.get()) {
    const fail = (message: string) => {
      ensureToast(message);
      return { ok: false as const, message };
    };
    const at = snapToFrame(time, projectFps);
    const source = freezeTarget(clipsRef.current, clipId, at);
    if (!source?.blob) {
      return fail(
        t('Selecciona un clip de video y pon el cabezal dentro de el (fuera de una transicion) para congelar el cuadro.'),
      );
    }
    if (isTrackLocked(source.trackId)) {
      return fail(t('La pista esta bloqueada. Desbloqueala para congelar el cuadro.'));
    }
    let still: { blob: Blob; url: string; assetId?: string };
    try {
      const png = await grabVideoFrame(source.blob, mediaTimeAt(source, at - source.startTime));
      still = {
        blob: png,
        url: URL.createObjectURL(png),
        assetId: await registerAsset(png, `congelado-${Math.round(at * 1000)}.png`),
      };
    } catch {
      return fail(t('No fue posible leer ese cuadro del video.'));
    }
    const current = clipsRef.current;
    const result = insertFreezeFrame(current, clipId, at, length, still, createClipId, projectFps, lockedTrackIds);
    if (!result) {
      return fail(t('No se pudo congelar aqui: una pista bloqueada o una transicion choca con el tiempo agregado.'));
    }
    endHistoryTransaction();
    pushHistorySnapshot(current);
    flushSync(() => {
      setClips(result.clips);
      setSelectedClipId(result.frameId);
    });
    const message = t('Cuadro congelado {seconds} s. Lo que sigue se movio para mantener la sincronia.', { seconds: result.length.toFixed(1) });
    ensureToast(message);
    return { ok: true as const, message, frameId: result.frameId, length: result.length };
  }

  /** Auto zoom on a screen recording (or removes it), through the same tool the AI uses. */
  /** Voice-over status line while a voice is being generated (null when idle). */

  return { toggleClipReverse, clampClipTrims, updateClip, deleteClip, deleteSelectedClips, splitClip, freezeFrame };
}
