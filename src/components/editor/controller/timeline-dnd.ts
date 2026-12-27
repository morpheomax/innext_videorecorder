import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { type DragEndEvent, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import { type DropIndicator } from '../timeline/timeline-types';
import type { EditorClip, EditorTrackId } from '../../../features/editor/types';
import { clamp, clipDuration } from '../../../features/editor/model/timeline/timeline-utils';
import { type ActiveTimelineDrag, type ClipDragMetrics } from '../editor-helpers';
import { type ClipPlacement } from './preview-engine';

export interface createTimelineDndDeps {
  applyDraggedClipMove: (clipId: string, trackId: EditorTrackId, rawStart: number) => EditorClip[] | null;
  beginHistoryTransaction: (source: EditorClip[]) => void;
  clipDragMetricsRef: RefObject<ClipDragMetrics | null>;
  clips: EditorClip[];
  computeClipPlacement: (
    source: EditorClip[],
    clip: EditorClip,
    trackId: EditorTrackId,
    rawStart: number,
  ) => ClipPlacement;
  computeGroupMove: (
    source: EditorClip[],
    group: EditorClip[],
    active: EditorClip,
    trackId: EditorTrackId,
    rawStart: number,
  ) => ClipPlacement;
  dragGroupFor: (clipId: string, source: EditorClip[]) => EditorClip[] | null;
  dropIndicator: DropIndicator | null;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  getCompatibleTrackIds: (kind: EditorClip['kind']) => string[];
  getDragStartTimeFromEvent: (event: DragMoveEvent | DragEndEvent, clip: EditorClip, trackId: EditorTrackId) => number;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  laneRefs: RefObject<Partial<Record<string, HTMLDivElement | null>>>;
  reorderTrack: (activeTrackId: EditorTrackId, overTrackId: EditorTrackId) => void;
  setActiveTimelineDrag: Dispatch<SetStateAction<ActiveTimelineDrag>>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setDropIndicator: Dispatch<SetStateAction<DropIndicator | null>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSnapGuideTime: Dispatch<SetStateAction<number | null>>;
  setTrackDropTargetId: Dispatch<SetStateAction<string | null>>;
  updateClip: (clipId: string, patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) => void;
  zoom: number;
}

export function createTimelineDnd(deps: createTimelineDndDeps) {
  const {
    applyDraggedClipMove,
    beginHistoryTransaction,
    clipDragMetricsRef,
    clips,
    computeClipPlacement,
    computeGroupMove,
    dragGroupFor,
    dropIndicator,
    endHistoryTransaction,
    ensureToast,
    getCompatibleTrackIds,
    getDragStartTimeFromEvent,
    isTrackLocked,
    laneRefs,
    reorderTrack,
    setActiveTimelineDrag,
    setClips,
    setDropIndicator,
    setSelectedClipId,
    setSnapGuideTime,
    setTrackDropTargetId,
    updateClip,
    zoom,
  } = deps;

  function handleTimelineDragStart(event: DragStartEvent) {
    const dragType = event.active.data.current?.type;

    if (dragType === 'clip') {
      const clipId = String(event.active.data.current?.clipId ?? '');
      if (!clipId) {
        return;
      }

      beginHistoryTransaction(clips);
      setSelectedClipId(clipId);
      const clip = clips.find((entry) => entry.id === clipId);
      if (clip && isTrackLocked(clip.trackId)) {
        ensureToast(t('La pista esta bloqueada. Desbloqueala para mover el clip.'));
        return;
      }
      const lane = clip ? laneRefs.current[clip.trackId] : null;
      const activator = event.activatorEvent;
      if (clip && lane && 'clientX' in activator && typeof activator.clientX === 'number') {
        const laneRect = lane.getBoundingClientRect();
        const pointerOffsetPx = clamp(
          activator.clientX - (laneRect.left + clip.startTime * zoom),
          0,
          Math.max(clipDuration(clip) * zoom, 28),
        );
        clipDragMetricsRef.current = { clipId, initialClientX: activator.clientX, pointerOffsetPx };
      } else {
        clipDragMetricsRef.current = null;
      }
      setActiveTimelineDrag({ type: 'clip', clipId });
      return;
    }

    if (dragType === 'track') {
      const trackId = String(event.active.data.current?.trackId ?? '');
      if (!trackId) {
        return;
      }

      if (isTrackLocked(trackId)) {
        ensureToast(t('La pista esta bloqueada. Desbloqueala para reordenarla.'));
        return;
      }

      setActiveTimelineDrag({ type: 'track', trackId });
    }
  }

  function handleTimelineDragMove(event: DragMoveEvent) {
    const dragType = event.active.data.current?.type;

    if (dragType === 'clip') {
      const clipId = String(event.active.data.current?.clipId ?? '');
      const clip = clips.find((entry) => entry.id === clipId);
      const overTrackId = event.over?.data.current?.type === 'lane' ? String(event.over.data.current.trackId) : null;
      if (!clip) {
        setDropIndicator(null);
        setSnapGuideTime(null);
        return;
      }

      if (!overTrackId) {
        return;
      }

      const duration = clipDuration(clip);
      const rawStart = getDragStartTimeFromEvent(event, clip, overTrackId);
      const group = dragGroupFor(clip.id, clips);
      const placement = group
        ? computeGroupMove(clips, group, clip, overTrackId, rawStart)
        : computeClipPlacement(clips, clip, overTrackId, rawStart);
      setSnapGuideTime(placement.guide);
      setDropIndicator({
        trackId: overTrackId,
        startTime: placement.startTime,
        endTime: placement.startTime + duration,
        duration,
        deltaSeconds: placement.startTime - clip.startTime,
        snapped: placement.guide !== null,
        valid: placement.clips !== null,
        reason: placement.reason,
      });
      return;
    }

    if (dragType === 'track') {
      const overTrackId =
        event.over?.data.current?.type === 'track-drop' ? String(event.over.data.current.trackId) : null;
      setTrackDropTargetId(overTrackId);
    }
  }

  function clearTimelineDragState() {
    setActiveTimelineDrag(null);
    setTrackDropTargetId(null);
    setDropIndicator(null);
    setSnapGuideTime(null);
  }

  function handleTimelineDragEnd(event: DragEndEvent) {
    const dragType = event.active.data.current?.type;

    if (dragType === 'clip') {
      const clipId = String(event.active.data.current?.clipId ?? '');
      const clip = clips.find((entry) => entry.id === clipId);
      const overTrackId =
        event.over?.data.current?.type === 'lane'
          ? String(event.over.data.current.trackId)
          : (dropIndicator?.trackId ?? null);

      let next: EditorClip[] | null = null;
      if (clip && overTrackId) {
        next = applyDraggedClipMove(clip.id, overTrackId, getDragStartTimeFromEvent(event, clip, overTrackId));
        if (next) {
          setClips(next);
        }
      }

      endHistoryTransaction(next ?? undefined);
      clearTimelineDragState();
      clipDragMetricsRef.current = null;
      return;
    }

    if (dragType === 'track') {
      const activeTrackId = String(event.active.data.current?.trackId ?? '');
      const overTrackId =
        event.over?.data.current?.type === 'track-drop' ? String(event.over.data.current.trackId) : null;
      if (activeTrackId && overTrackId) {
        reorderTrack(activeTrackId, overTrackId);
      }
    }

    clearTimelineDragState();
    clipDragMetricsRef.current = null;
  }

  function handleTimelineDragCancel() {
    endHistoryTransaction();
    clearTimelineDragState();
    clipDragMetricsRef.current = null;
  }

  function moveClipToAdjacentTrack(clipId: string, direction: -1 | 1) {
    const clip = clips.find((entry) => entry.id === clipId);
    if (!clip) {
      return;
    }

    const compatibleTracks = getCompatibleTrackIds(clip.kind);
    const currentIndex = compatibleTracks.indexOf(clip.trackId);
    if (currentIndex === -1) {
      return;
    }

    const nextTrackId = compatibleTracks[currentIndex + direction];
    if (!nextTrackId) {
      return;
    }

    updateClip(clipId, { trackId: nextTrackId });
  }

  return {
    handleTimelineDragStart,
    handleTimelineDragMove,
    clearTimelineDragState,
    handleTimelineDragEnd,
    handleTimelineDragCancel,
    moveClipToAdjacentTrack,
  };
}
