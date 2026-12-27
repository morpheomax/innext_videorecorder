import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { TIMELINE_LABEL_WIDTH, TIMELINE_TOOLS, type TimelineTool } from '../timeline/timeline-types';
import { updateMarker, type TimelineMarker } from '../../../features/editor/model/timeline/markers';
import { volumeFromY } from '../../../features/editor/model/audio/audio';
import type { EditorClip, EditorTrackDefinition, EditorTrackId } from '../../../features/editor/types';
import { splitClipAt } from '../../../features/editor/model/timeline/timeline-ops';
import { moveClipsBy } from '../../../features/editor/model/timeline/edit-ops';
import { collectSnapTargets, snapRange } from '../../../features/editor/model/timeline/snap';
import { snapToFrame, type ProjectFps } from '../../../features/editor/model/timeline/time';
import {
  clamp,
  clipDuration,
  clipEnd,
  isMediaClip,
  sortClips,
} from '../../../features/editor/model/timeline/timeline-utils';
import { hasKeyframes, setKeyframe } from '../../../features/editor/model/motion/keyframes';
import { type DragMode, type PointerGesture, SNAP_PIXELS, createClipId } from '../editor-helpers';
import { type ClipPlacement } from './preview-engine';

export interface createTimelinePointerDeps {
  beginHistoryTransaction: (source: EditorClip[]) => void;
  clips: EditorClip[];
  clipsRef: RefObject<EditorClip[]>;
  computeClipPlacement: (
    source: EditorClip[],
    clip: EditorClip,
    trackId: EditorTrackId,
    rawStart: number,
  ) => ClipPlacement;
  dragRef: RefObject<DragMode | null>;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  formatTime: (seconds: number) => string;
  gestureRef: RefObject<PointerGesture | null>;
  getCompatibleTrackIds: (kind: EditorClip['kind']) => string[];
  getTrackOrder: (trackId: EditorTrackId) => number;
  inPoint: number | null;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  laneRefs: RefObject<Partial<Record<string, HTMLDivElement | null>>>;
  markers: TimelineMarker[];
  outPoint: number | null;
  playhead: PlayheadStore;
  projectFps: ProjectFps;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  seekTo: (time: number) => void;
  selectedClipIds: Set<string>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setMarkers: Dispatch<SetStateAction<TimelineMarker[]>>;
  setMarqueeBox: Dispatch<SetStateAction<{ left: number; top: number; width: number; height: number } | null>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSelectedClipIds: Dispatch<SetStateAction<Set<string>>>;
  setSnapGuideTime: Dispatch<SetStateAction<number | null>>;
  setTimelineTool: Dispatch<SetStateAction<TimelineTool>>;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  snapEnabled: boolean;
  timelineContentRef: RefObject<HTMLDivElement | null>;
  timelineScrollRef: RefObject<HTMLDivElement | null>;
  timelineTool: TimelineTool;
  tracks: EditorTrackDefinition[];
  zoom: number;
}

export function createTimelinePointer(deps: createTimelinePointerDeps) {
  const {
    beginHistoryTransaction,
    clips,
    clipsRef,
    computeClipPlacement,
    dragRef,
    endHistoryTransaction,
    ensureToast,
    formatTime,
    gestureRef,
    getCompatibleTrackIds,
    getTrackOrder,
    inPoint,
    isTrackLocked,
    laneRefs,
    markers,
    outPoint,
    playhead,
    projectFps,
    pushHistorySnapshot,
    seekTo,
    selectedClipIds,
    setClips,
    setMarkers,
    setMarqueeBox,
    setSelectedClipId,
    setSelectedClipIds,
    setSnapGuideTime,
    setTimelineTool,
    setTracks,
    snapEnabled,
    timelineContentRef,
    timelineScrollRef,
    timelineTool,
    tracks,
    zoom,
  } = deps;

  function reorderTrack(activeTrackId: EditorTrackId, overTrackId: EditorTrackId) {
    if (activeTrackId === overTrackId) {
      return;
    }

    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setTracks((current) => {
      const activeIndex = current.findIndex((track) => track.id === activeTrackId);
      const overIndex = current.findIndex((track) => track.id === overTrackId);
      if (activeIndex === -1 || overIndex === -1) {
        return current;
      }

      const next = [...current];
      const [moved] = next.splice(activeIndex, 1);
      next.splice(overIndex, 0, moved);
      return next;
    });
    ensureToast(t('Orden de canales actualizado.'));
  }

  /** The selected clips that move together with `clipId`, when it is part of a multi-selection. */
  function dragGroupFor(clipId: string, source: EditorClip[]) {
    const group = source.filter((clip) => selectedClipIds.has(clip.id) && !isTrackLocked(clip.trackId));
    return group.length > 1 && group.some((clip) => clip.id === clipId) ? group : null;
  }

  /**
   * Moving a multi-selection: every clip shifts by the same time and the same number of tracks
   * (each must land on a compatible, unlocked track).
   */
  function computeGroupMove(
    source: EditorClip[],
    group: EditorClip[],
    active: EditorClip,
    trackId: EditorTrackId,
    rawStart: number,
  ): ClipPlacement {
    const ids = new Set(group.map((clip) => clip.id));
    const snap = snapEnabled
      ? snapRange(
          Math.max(0, rawStart),
          clipDuration(active),
          collectSnapTargets(source, { excludeIds: ids, playhead: playhead.get(), markers: markerTimes() }),
          SNAP_PIXELS / zoom,
        )
      : { value: Math.max(0, rawStart), guide: null };
    const trackShift = getTrackOrder(trackId) - getTrackOrder(active.trackId);
    const trackFor =
      trackShift === 0
        ? undefined
        : (clip: EditorClip) => {
            const target = tracks[getTrackOrder(clip.trackId) + trackShift];
            return target && getCompatibleTrackIds(clip.kind).includes(target.id) && !isTrackLocked(target.id)
              ? target.id
              : null;
          };
    const next = moveClipsBy(source, ids, snap.value - active.startTime, projectFps, trackFor);
    const moved = next?.find((clip) => clip.id === active.id);
    return {
      clips: next,
      startTime: moved?.startTime ?? snap.value,
      guide: snap.guide,
      reason: next ? `Mover ${group.length} clips` : t('La seleccion no cabe ahi'),
    };
  }

  /** Computes the timeline after dropping `clipId` (and the rest of the selection). Null when rejected. */
  function applyDraggedClipMove(clipId: string, trackId: EditorTrackId, rawStart: number): EditorClip[] | null {
    const source = clipsRef.current;
    const active = source.find((clip) => clip.id === clipId);
    if (!active) {
      return null;
    }
    const group = dragGroupFor(clipId, source);
    const placement = group
      ? computeGroupMove(source, group, active, trackId, rawStart)
      : computeClipPlacement(source, active, trackId, rawStart);
    if (!placement.clips) {
      ensureToast(group ? t('No hay espacio para mover la seleccion sin tapar otros clips.') : placement.reason);
      return null;
    }
    return placement.clips;
  }

  /** Snap targets besides clip edges: markers and in/out points. */
  function markerTimes() {
    return [
      ...markers.map((marker) => marker.time),
      ...(inPoint !== null ? [inPoint] : []),
      ...(outPoint !== null ? [outPoint] : []),
    ];
  }

  /** Neighbor that shares the cut at `edge` of `clip` (touching within a frame, or overlapping). */
  function findCutPartner(clip: EditorClip, edge: 'start' | 'end') {
    const tolerance = 1 / projectFps / 2;
    const others = clips.filter((entry) => entry.trackId === clip.trackId && entry.id !== clip.id);
    return edge === 'end'
      ? (others.find((entry) => entry.startTime > clip.startTime && entry.startTime <= clipEnd(clip) + tolerance) ??
          null)
      : (others.find((entry) => entry.startTime < clip.startTime && clipEnd(entry) >= clip.startTime - tolerance) ??
          null);
  }

  function beginEdgeDrag(event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip, edge: 'start' | 'end') {
    event.stopPropagation();
    if (isTrackLocked(clip.trackId)) {
      ensureToast(t('La pista esta bloqueada. Desbloqueala para editarla.'));
      return;
    }
    if (timelineTool === 'roll') {
      const partner = findCutPartner(clip, edge);
      if (!partner) {
        ensureToast(t('Rodar corte necesita un clip pegado en ese borde.'));
        return;
      }
      beginHistoryTransaction(clips);
      const [leftId, rightId] = edge === 'end' ? [clip.id, partner.id] : [partner.id, clip.id];
      dragRef.current = { type: 'roll', leftId, rightId, startX: event.clientX, baseClips: clips };
      return;
    }
    beginHistoryTransaction(clips);
    dragRef.current = {
      type: edge === 'start' ? 'trim-start' : 'trim-end',
      clipId: clip.id,
      startX: event.clientX,
      baseClips: clips,
    };
  }

  function beginKeyframeDrag(event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip, time: number) {
    if (event.button !== 0) {
      return;
    }
    if (isTrackLocked(clip.trackId)) {
      ensureToast(t('La pista esta bloqueada. Desbloqueala para editarla.'));
      return;
    }
    setSelectedClipId(clip.id);
    beginHistoryTransaction(clips);
    dragRef.current = {
      type: 'keyframe',
      clipId: clip.id,
      time,
      startX: event.clientX,
      baseClips: clips,
      moved: false,
    };
  }

  function beginVolumeDrag(event: React.PointerEvent<Element>, clip: EditorClip, keyIndex: number | null) {
    if (event.button !== 0) {
      return;
    }
    if (isTrackLocked(clip.trackId)) {
      ensureToast(t('La pista esta bloqueada. Desbloqueala para editarla.'));
      return;
    }
    const box = (event.currentTarget.closest('[data-volume-line]') ?? event.currentTarget).getBoundingClientRect();
    beginHistoryTransaction(clips);
    let baseClips = clips;
    let index = keyIndex;
    if (index === null && event.altKey) {
      // Alt + click on the line adds a volume keyframe there and drags it.
      const time = snapToFrame(clamp((event.clientX - box.left) / zoom, 0, clipDuration(clip)), projectFps);
      const value = volumeFromY(event.clientY - box.top, box.height);
      let shaped = clip;
      if (!hasKeyframes(clip, 'volume')) {
        // First point: pin both ends at the current level so only the new point bends the line.
        const length = clipDuration(clip);
        shaped = { ...shaped, keyframes: setKeyframe(shaped, 'volume', 0, clip.volume, 'linear') };
        shaped = { ...shaped, keyframes: setKeyframe(shaped, 'volume', length, clip.volume, 'linear') };
      }
      const keyframes = setKeyframe(shaped, 'volume', time, value, 'linear');
      baseClips = clips.map((entry) => (entry.id === clip.id ? { ...entry, keyframes } : entry));
      index = (keyframes?.volume ?? []).findIndex((key) => Math.abs(key.time - time) < 0.001);
      setClips(baseClips);
    }
    setSelectedClipId(clip.id);
    dragRef.current = {
      type: 'volume',
      clipId: clip.id,
      keyIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      height: box.height,
      baseClips,
    };
  }

  function beginTrimStart(event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip) {
    beginEdgeDrag(event, clip, 'start');
  }

  function beginTrimEnd(event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip) {
    beginEdgeDrag(event, clip, 'end');
  }

  function selectTool(tool: TimelineTool) {
    setTimelineTool(tool);
    const definition = TIMELINE_TOOLS.find((entry) => entry.id === tool);
    if (definition && tool !== 'select') {
      ensureToast(`${definition.label} (${definition.key}): ${definition.hint}`);
    }
  }

  function timeFromLaneClientX(clientX: number) {
    const content = timelineContentRef.current;
    if (!content) {
      return 0;
    }
    return Math.max(0, (clientX - content.getBoundingClientRect().left - TIMELINE_LABEL_WIDTH) / zoom);
  }

  function beginPan(event: React.PointerEvent) {
    const scroller = timelineScrollRef.current;
    if (!scroller) {
      return;
    }
    event.preventDefault();
    gestureRef.current = {
      type: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
    };
  }

  /** Cuts `targets` at `time` (blade tool). */
  function bladeAt(time: number, targets: EditorClip[]) {
    const cut = snapToFrame(time, projectFps);
    let next = clipsRef.current;
    let pieces = 0;
    for (const target of targets) {
      const source = next.find((entry) => entry.id === target.id);
      const split = source ? splitClipAt(source, cut, createClipId()) : null;
      if (split) {
        next = next.flatMap((entry) => (entry.id === target.id ? split : [entry]));
        pieces += 1;
      }
    }
    if (pieces === 0) {
      ensureToast(t('No se puede cortar tan cerca del borde de un clip.'));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clipsRef.current);
    setClips(next.sort(sortClips));
    ensureToast(pieces > 1 ? t('{pieces} clips cortados en {v1}.', { pieces, v1: formatTime(cut) }) : t('Clip cortado en {v0}.', { v0: formatTime(cut) }));
  }

  function handleToolPointerDown(event: React.PointerEvent<HTMLDivElement>, clip: EditorClip) {
    if (timelineTool === 'hand') {
      beginPan(event);
      return;
    }
    event.stopPropagation();
    if (isTrackLocked(clip.trackId)) {
      ensureToast(t('La pista esta bloqueada. Desbloqueala para editarla.'));
      return;
    }
    if (timelineTool === 'blade') {
      const raw = timeFromLaneClientX(event.clientX);
      const snap = snapEnabled
        ? snapRange(raw, 0, [playhead.get(), ...markerTimes()], SNAP_PIXELS / zoom)
        : { value: raw, guide: null };
      const targets = event.shiftKey
        ? clips.filter(
            (entry) => !isTrackLocked(entry.trackId) && entry.startTime < snap.value && clipEnd(entry) > snap.value,
          )
        : [clip];
      bladeAt(snap.value, targets);
      return;
    }
    if (timelineTool === 'slip' || timelineTool === 'slide') {
      if (timelineTool === 'slip' && !isMediaClip(clip)) {
        ensureToast(t('Deslizar contenido solo funciona con video o audio.'));
        return;
      }
      setSelectedClipId(clip.id);
      setSelectedClipIds(new Set([clip.id]));
      beginHistoryTransaction(clips);
      dragRef.current = { type: timelineTool, clipId: clip.id, startX: event.clientX, baseClips: clips };
    }
  }

  function handleLanePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    if (timelineTool === 'hand') {
      beginPan(event);
      return;
    }
    const time = timeFromLaneClientX(event.clientX);
    if (timelineTool !== 'select') {
      seekTo(time);
      return;
    }
    const content = timelineContentRef.current;
    if (!content) {
      seekTo(time);
      return;
    }
    const rect = content.getBoundingClientRect();
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    gestureRef.current = {
      type: 'marquee',
      startX: event.clientX - rect.left,
      startY: event.clientY - rect.top,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      additive,
      base: additive ? new Set(selectedClipIds) : new Set(),
      moved: false,
      clickTime: time,
    };
  }

  function handleGestureMove(gesture: PointerGesture, event: PointerEvent) {
    if (gesture.type === 'pan') {
      const scroller = timelineScrollRef.current;
      if (scroller) {
        scroller.scrollLeft = gesture.scrollLeft - (event.clientX - gesture.startX);
        scroller.scrollTop = gesture.scrollTop - (event.clientY - gesture.startY);
      }
      return;
    }

    if (gesture.type === 'marker') {
      const deltaSeconds = (event.clientX - gesture.startX) / zoom;
      if (!gesture.moved && Math.abs(event.clientX - gesture.startX) < 3) {
        return;
      }
      gesture.moved = true;
      const raw = Math.max(0, gesture.baseTime + deltaSeconds);
      const snap = snapEnabled
        ? snapRange(raw, 0, collectSnapTargets(clips, { playhead: playhead.get() }), SNAP_PIXELS / zoom)
        : { value: raw, guide: null };
      setSnapGuideTime(snap.guide);
      setMarkers((current) => updateMarker(current, gesture.id, { time: snap.value }, projectFps));
      return;
    }

    const content = timelineContentRef.current;
    if (!content) {
      return;
    }
    const rect = content.getBoundingClientRect();
    gesture.x = event.clientX - rect.left;
    gesture.y = event.clientY - rect.top;
    if (!gesture.moved && Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) < 4) {
      return;
    }
    gesture.moved = true;
    const left = Math.min(gesture.startX, gesture.x);
    const top = Math.min(gesture.startY, gesture.y);
    const width = Math.abs(gesture.x - gesture.startX);
    const height = Math.abs(gesture.y - gesture.startY);
    setMarqueeBox({ left, top, width, height });

    // Clips on the lanes the box crosses whose time range intersects it.
    const startTime = Math.max(0, (left - TIMELINE_LABEL_WIDTH) / zoom);
    const endTime = Math.max(0, (left + width - TIMELINE_LABEL_WIDTH) / zoom);
    const boxTop = rect.top + top;
    const boxBottom = boxTop + height;
    const laneIds = tracks
      .filter((track) => {
        const lane = laneRefs.current[track.id]?.getBoundingClientRect();
        return lane && lane.bottom > boxTop && lane.top < boxBottom;
      })
      .map((track) => track.id);
    const hit = clips
      .filter((clip) => laneIds.includes(clip.trackId) && clip.startTime < endTime && clipEnd(clip) > startTime)
      .map((clip) => clip.id);
    const next = new Set([...gesture.base, ...hit]);
    setSelectedClipIds(next);
    setSelectedClipId(hit[0] ?? [...next][0] ?? null);
  }

  // ----- Markers -----

  return {
    reorderTrack,
    dragGroupFor,
    computeGroupMove,
    applyDraggedClipMove,
    markerTimes,
    findCutPartner,
    beginEdgeDrag,
    beginKeyframeDrag,
    beginVolumeDrag,
    beginTrimStart,
    beginTrimEnd,
    selectTool,
    timeFromLaneClientX,
    beginPan,
    bladeAt,
    handleToolPointerDown,
    handleLanePointerDown,
    handleGestureMove,
  };
}
