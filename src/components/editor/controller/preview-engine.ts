import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { type DragEndEvent, type DragMoveEvent } from '@dnd-kit/core';
import { type DropIndicator } from '../timeline/timeline-types';
import { waveformKeyFor } from '../../../core/audio/waveform-generator';
import { createClipAudioChain } from '../../../core/audio/clip-audio-chain';
import { type DuckOptions } from '../../../features/editor/model/audio/audio';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import type { ExportQuality } from '../../../core/export/mp4-transcoder';
import { RecorderPipeline } from '../../../core/recorder/recorder-pipeline';
import type { EditorClip, EditorTrackId, KeyframeProperty } from '../../../features/editor/types';
import {
  insertClipPushing,
  overlapAfter,
  overlapBefore,
  placeClip,
  placeClipFree,
  type PlaceMode,
  type PlaceResult,
} from '../../../features/editor/model/timeline/edit-ops';
import { collectSnapTargets, snapRange } from '../../../features/editor/model/timeline/snap';
import { type ProjectFps } from '../../../features/editor/model/timeline/time';
import { socialSafeZones } from '../../../features/editor/model/timeline/format';
import {
  clamp,
  clipDuration,
  clipSpeed,
  isMediaClip,
  isVisualClip,
} from '../../../features/editor/model/timeline/timeline-utils';
import { hasKeyframes, setKeyframe } from '../../../features/editor/model/motion/keyframes';
import {
  clipAudioGain,
  drawFrame,
  getLayerBounds,
  isClipActive,
  mediaTimeAt,
  resolveVisualLayers,
  type FrameSize,
  type MediaSource2D,
  type RenderLayer,
} from '../../../core/engine/composition';
import { type MediaNodeEntry, type ClipDragMetrics, SNAP_PIXELS, type ExportFormat } from '../editor-helpers';

export interface ClipPlacement {
  /** Resulting timeline, or null when the drop is not allowed. */
  clips: EditorClip[] | null;
  startTime: number;
  guide: number | null;
  reason: string;
}

export interface CreatePreviewEngineDeps {
  assetPeaks: Map<string, Float32Array<ArrayBufferLike> | null>;
  audioContextRef: RefObject<AudioContext | null>;
  audioDestinationRef: RefObject<MediaStreamAudioDestinationNode | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cleanFrameRef: RefObject<boolean>;
  clearDropIndicator: () => void;
  clipDragMetricsRef: RefObject<ClipDragMetrics | null>;
  clips: EditorClip[];
  deliverExport: (
    blob: Blob,
    fileName: string,
  ) => { url: string; fileName: string; sizeBytes: number; seconds: number };
  editMode: PlaceMode;
  ensureToast: (message: string) => void;
  exportAbortControllerRef: RefObject<AbortController | null>;
  exportFormatRef: RefObject<ExportFormat>;
  exportQuality: ExportQuality;
  exportRecorderRef: RefObject<RecorderPipeline | null>;
  externalPreviewCanvasRef: RefObject<HTMLCanvasElement | null>;
  externalPreviewOpen: boolean;
  externalPreviewWindowRef: RefObject<Window | null>;
  findLibraryClip: (id: string) => EditorClip | null;
  getCompatibleTrackIds: (kind: EditorClip['kind']) => string[];
  getDefaultTrackId: (kind: EditorClip['kind']) => string;
  getTrackOrder: (trackId: EditorTrackId) => number;
  getTrackPan: (trackId: EditorTrackId) => number;
  getTrackVolume: (trackId: EditorTrackId) => number;
  imageNodesRef: RefObject<Map<string, HTMLImageElement>>;
  isPlaying: boolean;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  laneRefs: RefObject<Partial<Record<string, HTMLDivElement | null>>>;
  markerTimes: () => number[];
  mediaNodesRef: RefObject<Map<string, MediaNodeEntry>>;
  mutedTrackIds: Set<string>;
  noCaptionsRef: RefObject<boolean>;
  playbackRate: number;
  playhead: PlayheadStore;
  previewSize: { width: number; height: number };
  projectFormat: StudioFormat;
  projectFps: ProjectFps;
  proxiesRef: RefObject<Map<string, string>>;
  proxyKey: (clip: EditorClip) => string;
  renderPreviewRef: RefObject<() => void>;
  selectedClip: EditorClip | null;
  setDropIndicator: Dispatch<SetStateAction<DropIndicator | null>>;
  setExportProgress: Dispatch<SetStateAction<number>>;
  setExportStage: Dispatch<SetStateAction<string | null>>;
  setExporting: Dispatch<SetStateAction<boolean>>;
  setExternalPreviewOpen: Dispatch<SetStateAction<boolean>>;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setSnapGuideTime: Dispatch<SetStateAction<number | null>>;
  showSafeAreas: boolean;
  snapEnabled: boolean;
  soloTrackIds: Set<string>;
  trackDucking: Record<string, number>;
  useProxiesRef: RefObject<boolean>;
  zoom: number;
}

export function createPreviewEngine(deps: CreatePreviewEngineDeps) {
  const {
    assetPeaks,
    audioContextRef,
    audioDestinationRef,
    canvasRef,
    cleanFrameRef,
    clearDropIndicator,
    clipDragMetricsRef,
    clips,
    deliverExport,
    editMode,
    ensureToast,
    exportAbortControllerRef,
    exportFormatRef,
    exportQuality,
    exportRecorderRef,
    externalPreviewCanvasRef,
    externalPreviewOpen,
    externalPreviewWindowRef,
    findLibraryClip,
    getCompatibleTrackIds,
    getDefaultTrackId,
    getTrackOrder,
    getTrackPan,
    getTrackVolume,
    imageNodesRef,
    isPlaying,
    isTrackLocked,
    laneRefs,
    markerTimes,
    mediaNodesRef,
    mutedTrackIds,
    noCaptionsRef,
    playbackRate,
    playhead,
    previewSize,
    projectFormat,
    projectFps,
    proxiesRef,
    proxyKey,
    renderPreviewRef,
    selectedClip,
    setDropIndicator,
    setExportProgress,
    setExportStage,
    setExporting,
    setExternalPreviewOpen,
    setIsPlaying,
    setSnapGuideTime,
    showSafeAreas,
    snapEnabled,
    soloTrackIds,
    trackDucking,
    useProxiesRef,
    zoom,
  } = deps;

  function getCanvasPoint(event: PointerEvent | React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) {
      return null;
    }

    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * previewSize.width,
      y: ((event.clientY - rect.top) / rect.height) * previewSize.height,
    };
  }

  function getPreviewFrame(): FrameSize {
    return { width: previewSize.width, height: previewSize.height, baseWidth: previewSize.width };
  }

  function getPreviewLayers(time = playhead.get()) {
    // Covers leave captions out: the picture and its title speak for themselves.
    return resolveVisualLayers(
      noCaptionsRef.current ? clips.filter((clip) => !clip.caption) : clips,
      time,
      getTrackOrder,
    );
  }

  function getPreviewSource(layer: RenderLayer): MediaSource2D | null {
    if (layer.clip.kind === 'video') {
      const video = getMediaNode(layer.clip)?.element as HTMLVideoElement | undefined;
      return video && video.readyState >= 2 && video.videoWidth
        ? { image: video, width: video.videoWidth, height: video.videoHeight }
        : null;
    }
    if (layer.clip.kind === 'image') {
      const image = getImageNode(layer.clip);
      return image?.complete && image.naturalWidth
        ? { image, width: image.naturalWidth, height: image.naturalHeight }
        : null;
    }
    return null;
  }

  function getVisualClipBounds(clip: EditorClip) {
    const layer = getPreviewLayers().find((candidate) => candidate.clip.id === clip.id && !candidate.tail);
    const ctx = canvasRef.current?.getContext('2d');
    if (!layer || !ctx) {
      return null;
    }
    return getLayerBounds(ctx, layer, getPreviewSource(layer), getPreviewFrame());
  }

  /** Sets transform values; animated properties get a keyframe at the playhead instead. */
  function applyAnimatedPatch(clip: EditorClip, patch: Partial<Record<KeyframeProperty, number>>) {
    const localTime = clamp(playhead.get() - clip.startTime, 0, clipDuration(clip));
    let next: EditorClip = { ...clip };
    (Object.keys(patch) as KeyframeProperty[]).forEach((property) => {
      const value = patch[property];
      if (value === undefined) {
        return;
      }
      if (hasKeyframes(next, property)) {
        next = { ...next, keyframes: setKeyframe(next, property, localTime, value) };
      } else {
        next = { ...next, [property]: value };
      }
    });
    return next;
  }

  function getBoundsCenter(bounds: { boxX: number; boxY: number; boxWidth: number; boxHeight: number }) {
    return {
      x: bounds.boxX + bounds.boxWidth / 2,
      y: bounds.boxY + bounds.boxHeight / 2,
    };
  }

  function pickVisualClipAtPoint(point: { x: number; y: number }) {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) {
      return null;
    }
    // Topmost first.
    const layers = getPreviewLayers()
      .filter((layer) => !layer.tail)
      .reverse();
    const hit = layers.find((layer) => {
      const bounds = getLayerBounds(ctx, layer, getPreviewSource(layer), getPreviewFrame());
      return (
        bounds &&
        point.x >= bounds.boxX &&
        point.x <= bounds.boxX + bounds.boxWidth &&
        point.y >= bounds.boxY &&
        point.y <= bounds.boxY + bounds.boxHeight
      );
    });
    return hit?.clip ?? null;
  }

  /**
   * Where a clip lands when dropped at `rawStart` on `trackId`: snapping, frame alignment,
   * edit mode (free / ripple) and the track rules. Works for timeline and library clips.
   */
  function computeClipPlacement(
    source: EditorClip[],
    clip: EditorClip,
    trackId: EditorTrackId,
    rawStart: number,
  ): ClipPlacement {
    const wanted = Math.max(0, rawStart);
    if (!getCompatibleTrackIds(clip.kind).includes(trackId)) {
      return { clips: null, startTime: wanted, guide: null, reason: t('Este tipo de clip no va en esta pista') };
    }
    if (isTrackLocked(trackId)) {
      return { clips: null, startTime: wanted, guide: null, reason: 'Pista bloqueada' };
    }

    const duration = clipDuration(clip);
    const snap = snapEnabled
      ? snapRange(
          wanted,
          duration,
          collectSnapTargets(source, {
            excludeIds: new Set([clip.id]),
            playhead: playhead.get(),
            markers: markerTimes(),
          }),
          SNAP_PIXELS / zoom,
        )
      : { value: wanted, guide: null };
    const onTimeline = source.some((entry) => entry.id === clip.id);
    let result: PlaceResult;
    if (onTimeline) {
      result = placeClip(source, clip.id, trackId, snap.value, editMode, projectFps);
    } else if (editMode === 'ripple') {
      const inserted = insertClipPushing(source, { ...clip, trackId, startTime: snap.value }, projectFps);
      result = {
        clips: inserted,
        startTime: inserted.find((entry) => entry.id === clip.id)?.startTime ?? snap.value,
        adjusted: false,
      };
    } else {
      result = placeClipFree([...source, clip], clip.id, trackId, snap.value, projectFps);
    }

    const placed = result.clips.find((entry) => entry.id === clip.id);
    const makesTransition = placed
      ? Boolean(overlapBefore(result.clips, placed) || overlapAfter(result.clips, placed))
      : false;
    const reason = result.adjusted
      ? t('Ajustado al espacio libre')
      : makesTransition
        ? 'Crea transicion'
        : editMode === 'ripple'
          ? t('Insertar y empujar')
          : 'Posicion libre';
    return { clips: result.clips, startTime: result.startTime, guide: result.adjusted ? null : snap.guide, reason };
  }

  function resolveInsertTrackId(kind: EditorClip['kind'], preferred?: EditorTrackId) {
    const compatible = getCompatibleTrackIds(kind);
    if (preferred && compatible.includes(preferred)) {
      return preferred;
    }
    return getDefaultTrackId(kind);
  }

  function getDragStartTimeFromEvent(event: DragMoveEvent | DragEndEvent, clip: EditorClip, trackId: EditorTrackId) {
    const lane = laneRefs.current[trackId];
    const metrics = clipDragMetricsRef.current;
    if (!lane || !metrics || metrics.clipId !== clip.id) {
      return Math.max(0, clip.startTime + event.delta.x / zoom);
    }

    const laneRect = lane.getBoundingClientRect();
    const clientX = metrics.initialClientX + event.delta.x;
    return Math.max(0, (clientX - laneRect.left - metrics.pointerOffsetPx) / zoom);
  }

  function updateLibraryDropIndicator(
    sourceClipId: string,
    trackId: EditorTrackId,
    clientX: number,
    laneElement: HTMLDivElement,
  ) {
    const sourceClip = findLibraryClip(sourceClipId);
    if (!sourceClip) {
      clearDropIndicator();
      return;
    }

    const rect = laneElement.getBoundingClientRect();
    const proposedStart = Math.max(0, (clientX - rect.left) / zoom);
    const placement = computeClipPlacement(clips, sourceClip, trackId, proposedStart);
    const duration = clipDuration(sourceClip);
    setSnapGuideTime(placement.guide);
    setDropIndicator({
      trackId,
      startTime: placement.startTime,
      endTime: placement.startTime + duration,
      duration,
      deltaSeconds: 0,
      snapped: placement.guide !== null,
      valid: placement.clips !== null,
      reason: placement.reason,
    });
  }

  function getAudioContext() {
    const context = audioContextRef.current;
    if (!context) {
      throw new Error(t('AudioContext no disponible.'));
    }

    if (context.state === 'suspended') {
      void context.resume();
    }

    return context;
  }

  function getMediaNode(clip: EditorClip) {
    if (!isMediaClip(clip) || !clip.url) {
      return null;
    }

    const existing = mediaNodesRef.current.get(clip.id);
    if (existing) {
      return existing;
    }

    const context = getAudioContext();
    const destination = audioDestinationRef.current;
    if (!destination) {
      return null;
    }

    const element = document.createElement(clip.kind === 'video' ? 'video' : 'audio');
    const proxyUrl =
      clip.kind === 'video' && useProxiesRef.current ? proxiesRef.current.get(proxyKey(clip)) : undefined;
    element.src = proxyUrl ?? clip.url;
    if (proxyUrl) {
      element.dataset.proxy = 'true';
    }
    element.preload = 'auto';
    element.crossOrigin = 'anonymous';
    element.muted = false;
    if (clip.kind === 'video') {
      (element as HTMLVideoElement).playsInline = true;
    }

    const source = context.createMediaElementSource(element);
    const chain = createClipAudioChain(context, clip.audio);
    const panner = context.createStereoPanner();
    const gain = context.createGain();
    source.connect(chain.input);
    chain.output.connect(panner);
    panner.connect(gain);
    gain.connect(context.destination);
    gain.connect(destination);

    if (clip.kind === 'video') {
      const refreshPreview = () => {
        renderPreviewRef.current();
      };
      element.addEventListener('loadedmetadata', refreshPreview);
      element.addEventListener('loadeddata', refreshPreview);
      element.addEventListener('canplay', refreshPreview);
      element.addEventListener('seeked', refreshPreview);
      element.load();
    }

    const node = { element, source, chain, panner, gain };
    mediaNodesRef.current.set(clip.id, node);
    return node;
  }

  function getImageNode(clip: EditorClip) {
    if (clip.kind !== 'image' || !clip.url) {
      return null;
    }

    const existing = imageNodesRef.current.get(clip.id);
    if (existing) {
      return existing;
    }

    const image = new Image();
    image.src = clip.url;
    imageNodesRef.current.set(clip.id, image);
    return image;
  }

  function syncMediaPlayback() {
    const time = playhead.get();
    // J (backwards) cannot play media elements in reverse: frames are seeked and audio muted.
    const backwards = isPlaying && playbackRate < 0;
    const hasSoloTracks = soloTrackIds.size > 0;
    const duckOptions: DuckOptions = {
      peaksFor: (other) => (other.blob ? assetPeaks.get(waveformKeyFor(other.blob, other.assetId)) : null),
      audible: (other) => !mutedTrackIds.has(other.trackId) && (!hasSoloTracks || soloTrackIds.has(other.trackId)),
      trackDuck: (other) => trackDucking[other.trackId] ?? null,
    };
    // Video clips still on screen as the outgoing side of a dissolve.
    const tailTimes = new Map(
      getPreviewLayers()
        .filter((layer) => layer.tail)
        .map((layer) => [layer.clip.id, layer.mediaTime]),
    );

    clips.forEach((clip) => {
      const node = getMediaNode(clip);
      if (!node) {
        return;
      }

      const active = isClipActive(clip, time);
      const tailTime = tailTimes.get(clip.id);
      const trackAudible =
        !backwards && !mutedTrackIds.has(clip.trackId) && (!hasSoloTracks || soloTrackIds.has(clip.trackId));
      node.chain.update(clip.audio);
      node.gain.gain.value = trackAudible
        ? clipAudioGain(clip, time, clips, duckOptions) * getTrackVolume(clip.trackId)
        : 0;
      node.panner.pan.value = getTrackPan(clip.trackId);

      if (!active && tailTime === undefined) {
        if (!node.element.paused) {
          node.element.pause();
        }
        return;
      }

      const speed = clipSpeed(clip) * (isPlaying ? Math.abs(playbackRate) : 1);
      if (node.element.playbackRate !== speed) {
        node.element.playbackRate = speed;
      }
      const targetTime = tailTime ?? mediaTimeAt(clip, time - clip.startTime);
      const seekThreshold = clip.reversed || backwards ? 0.04 : 0.18 * speed;
      if (Math.abs(node.element.currentTime - targetTime) > seekThreshold) {
        node.element.currentTime = targetTime;
      }

      if (clip.reversed || backwards) {
        if (!node.element.paused) {
          node.element.pause();
        }
      } else if (isPlaying) {
        void node.element.play().catch(() => undefined);
      } else if (!node.element.paused) {
        node.element.pause();
      }
    });
  }

  function renderPreview() {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const { width: previewWidth, height: previewHeight } = previewSize;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    // While exporting, the canvas is the final video: draw only content, never editor UI.
    const isExporting = exportRecorderRef.current !== null || cleanFrameRef.current;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, previewWidth, previewHeight);

    const frame = getPreviewFrame();
    const layers = getPreviewLayers();

    if (layers.length === 0) {
      if (isExporting || clips.length > 0) {
        syncExternalPreview();
        return;
      }
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 34px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('Importa medios o graba para comenzar la edicion'), previewWidth / 2, previewHeight / 2 - 10);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 20px Inter, sans-serif';
      ctx.fillText(t('Arrastra archivos aqui o usa el panel de medios.'), previewWidth / 2, previewHeight / 2 + 26);
      syncExternalPreview();
      return;
    }

    let waitingForVideo = false;
    drawFrame(ctx, layers, frame, (layer) => {
      const source = getPreviewSource(layer);
      if (!source && layer.clip.kind === 'video') {
        waitingForVideo = true;
      }
      return source;
    });

    if (waitingForVideo && !isExporting) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.6)';
      ctx.fillRect(0, previewHeight - 44, previewWidth, 44);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '500 18px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Cargando video...', previewWidth / 2, previewHeight - 22);
      ctx.restore();
    }

    if (!isExporting && selectedClip && isVisualClip(selectedClip) && isClipActive(selectedClip, playhead.get())) {
      const bounds = getVisualClipBounds(selectedClip);
      if (bounds) {
        ctx.save();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.strokeRect(bounds.boxX, bounds.boxY, bounds.boxWidth, bounds.boxHeight);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.95)';
        ctx.fillRect(bounds.boxX + bounds.boxWidth - 12, bounds.boxY + bounds.boxHeight - 12, 12, 12);
        ctx.beginPath();
        ctx.moveTo(bounds.boxX + bounds.boxWidth / 2, bounds.boxY);
        ctx.lineTo(bounds.boxX + bounds.boxWidth / 2, bounds.boxY - 28);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.78)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bounds.boxX + bounds.boxWidth / 2, bounds.boxY - 28, 9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(52, 211, 153, 0.95)';
        ctx.fill();
        ctx.restore();
      }
    }

    if (!isExporting && showSafeAreas) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([8, 8]);
      ctx.strokeRect(previewWidth * 0.08, previewHeight * 0.08, previewWidth * 0.84, previewHeight * 0.84);
      ctx.strokeRect(previewWidth * 0.16, previewHeight * 0.16, previewWidth * 0.68, previewHeight * 0.68);
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.moveTo(previewWidth / 2, 28);
      ctx.lineTo(previewWidth / 2, previewHeight - 28);
      ctx.moveTo(28, previewHeight / 2);
      ctx.lineTo(previewWidth - 28, previewHeight / 2);
      ctx.stroke();
      // Vertical video: what Reels, TikTok and Shorts cover with their own interface.
      ctx.font = `600 ${Math.round(previewWidth * 0.04)}px Inter, sans-serif`;
      ctx.textBaseline = 'top';
      for (const zone of socialSafeZones(projectFormat)) {
        const x = zone.x0 * previewWidth;
        const y = zone.y0 * previewHeight;
        const width = (zone.x1 - zone.x0) * previewWidth;
        const height = (zone.y1 - zone.y0) * previewHeight;
        ctx.fillStyle = 'rgba(244, 63, 94, 0.12)';
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.35)';
        ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
        ctx.fillStyle = 'rgba(254, 205, 211, 0.75)';
        ctx.textAlign = width < previewWidth * 0.3 ? 'right' : 'left';
        ctx.fillText(zone.label, width < previewWidth * 0.3 ? x + width - 6 : x + 8, y + 6);
      }
      ctx.restore();
    }

    syncExternalPreview();
  }

  function syncExternalPreview() {
    const sourceCanvas = canvasRef.current;
    const targetCanvas = externalPreviewCanvasRef.current;
    const targetWindow = externalPreviewWindowRef.current;
    if (!sourceCanvas || !targetCanvas || !targetWindow || targetWindow.closed) {
      if (externalPreviewOpen && targetWindow?.closed) {
        externalPreviewWindowRef.current = null;
        externalPreviewCanvasRef.current = null;
        setExternalPreviewOpen(false);
      }
      return;
    }

    targetCanvas.width = sourceCanvas.width;
    targetCanvas.height = sourceCanvas.height;
    const targetContext = targetCanvas.getContext('2d');
    targetContext?.drawImage(sourceCanvas, 0, 0, targetCanvas.width, targetCanvas.height);
  }

  function toggleExternalPreview() {
    const existingWindow = externalPreviewWindowRef.current;
    if (existingWindow && !existingWindow.closed) {
      existingWindow.close();
      externalPreviewWindowRef.current = null;
      externalPreviewCanvasRef.current = null;
      setExternalPreviewOpen(false);
      ensureToast(t('Previsualizador externo cerrado.'));
      return;
    }

    const popup = window.open('', 'studio-recorder-preview', 'popup=yes,width=1280,height=720,left=80,top=80');
    if (!popup) {
      ensureToast(t('El navegador bloqueo la ventana externa. Permite popups para usar segundo monitor.'));
      return;
    }

    popup.document.title = 'Studio Recorder Preview';
    popup.document.body.innerHTML = `
      <style>
        html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #020617; color: #e2e8f0; font-family: Inter, system-ui, sans-serif; }
        .shell { display: grid; grid-template-rows: auto 1fr; width: 100%; height: 100%; }
        header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,.09); background: #0f172a; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; }
        button { border: 1px solid rgba(255,255,255,.14); border-radius: 999px; background: rgba(255,255,255,.06); color: #e2e8f0; padding: 7px 10px; cursor: pointer; }
        .stage { display: flex; align-items: center; justify-content: center; min-height: 0; padding: 12px; }
        canvas { max-width: 100%; max-height: 100%; background: #020617; border-radius: 18px; box-shadow: 0 24px 90px rgba(0,0,0,.45); }
      </style>
      <div class="shell">
        <header><span>Preview externo</span><button id="fullscreen-preview">Pantalla completa</button></header>
        <main class="stage"><canvas id="external-preview-canvas"></canvas></main>
      </div>
    `;

    const canvas = popup.document.getElementById('external-preview-canvas') as HTMLCanvasElement | null;
    const fullscreenButton = popup.document.getElementById('fullscreen-preview') as HTMLButtonElement | null;
    fullscreenButton?.addEventListener('click', () => {
      if (popup.document.fullscreenElement) {
        void popup.document.exitFullscreen();
      } else {
        void popup.document.documentElement.requestFullscreen();
      }
    });
    popup.addEventListener('beforeunload', () => {
      externalPreviewWindowRef.current = null;
      externalPreviewCanvasRef.current = null;
      setExternalPreviewOpen(false);
    });

    externalPreviewWindowRef.current = popup;
    externalPreviewCanvasRef.current = canvas;
    setExternalPreviewOpen(true);
    syncExternalPreview();
    ensureToast(t('Preview externo abierto. Mueve esa ventana a la segunda pantalla.'));
  }

  function handlePlaybackEnd() {
    setIsPlaying(false);
    if (exportRecorderRef.current) {
      const recorder = exportRecorderRef.current;
      exportRecorderRef.current = null;
      void recorder
        .stop()
        .catch(() => null)
        .then(async (result) => {
          const blob = result?.blob ?? null;
          if (!blob) {
            exportAbortControllerRef.current = null;
            setExporting(false);
            setExportStage(null);
            setExportProgress(0);
            return;
          }

          const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

          try {
            if (exportFormatRef.current === 'mp4') {
              setExportStage(t('Convirtiendo a MP4 en este navegador...'));
              setExportProgress(0.92);
              // ffmpeg.wasm (~30 MB) only loads in this fallback path.
              const { transcodeWebmToMp4 } = await import('../../../core/export/mp4-transcoder');
              const mp4Blob = await transcodeWebmToMp4(
                blob,
                (progress) => {
                  setExportProgress(0.92 + progress * 0.08);
                },
                exportQuality,
                exportAbortControllerRef.current?.signal,
              );

              deliverExport(mp4Blob, `studio-recorder-edit-${timestamp}.mp4`);
            } else {
              deliverExport(blob, `studio-recorder-edit-${timestamp}.webm`);
            }
          } catch {
            ensureToast(t('No fue posible completar la exportacion MP4 local. Intenta con WebM.'));
          } finally {
            exportAbortControllerRef.current = null;
            setExporting(false);
            setExportStage(null);
            setExportProgress(0);
          }
        });
    }
  }

  function pauseAllMedia() {
    mediaNodesRef.current.forEach((node) => {
      node.element.pause();
    });
  }

  return {
    getCanvasPoint,
    getPreviewFrame,
    getPreviewLayers,
    getPreviewSource,
    getVisualClipBounds,
    applyAnimatedPatch,
    getBoundsCenter,
    pickVisualClipAtPoint,
    computeClipPlacement,
    resolveInsertTrackId,
    getDragStartTimeFromEvent,
    updateLibraryDropIndicator,
    getAudioContext,
    getMediaNode,
    getImageNode,
    syncMediaPlayback,
    renderPreview,
    syncExternalPreview,
    toggleExternalPreview,
    handlePlaybackEnd,
    pauseAllMedia,
  };
}
