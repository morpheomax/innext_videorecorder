import { t } from '../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onScene3DReady } from '../../core/engine/scene3d/runtime';
import { onLottieReady } from '../../core/engine/lottie-runtime';
import { StickersPanel } from './panels/StickersPanel';
import { type SfxSound } from '../../core/audio/sfx-synth';
import { StockPanel } from './panels/StockPanel';
import { SequenceTabs } from './chrome/SequenceTabs';
import { initialSequences, sequenceEnd, stashedSequenceUrls, type EditorSequence } from '../../features/editor/model/timeline/sequences';
import { VoiceoverPanel } from './panels/VoiceoverPanel';
import { SfxPanel } from './panels/SfxPanel';
import { installAgentBridge } from '../../features/agent/bridge';
import { type AgentEnv } from '../../features/agent/tools';
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useSensor, useSensors, type CollisionDetection } from '@dnd-kit/core';
import { SidebarSectionIcon, ToolbarIcon, type SidebarSection } from './chrome/EditorIcons';
import { EditorTopBar } from './chrome/EditorTopBar';
import { ExportDialog, type ExportSettings } from './dialogs/ExportDialog';
import { ScopesPanel } from './panels/ScopesPanel';
import { StylesPanel } from './panels/StylesPanel';
import { ClipInspector } from './inspector/ClipInspector';
import { AiPanel, type AiPointer } from './panels/AiPanel';
import { RegionPicker } from './dialogs/RegionPicker';
import type { FrameRegion } from '../../features/agent/llm';
import { AudioOutputSelect } from './chrome/AudioOutputSelect';
import { TimelineTrackRow } from './timeline/TimelineTrackRow';
import { TIMELINE_LABEL_WIDTH, TIMELINE_TOOLS, type DropIndicator, type TimelineTool } from './timeline/timeline-types';
import { MarkerPopover, PlayheadLine, PlayheadTimecode, TimelineRuler, usePlayheadAutoScroll } from './timeline/TimelineRuler';
import { normalizeMarkers, type TimelineMarker } from '../../features/editor/model/timeline/markers';
import { resolveRange } from '../../features/editor/model/timeline/range';
import { CaptionsPanel, EffectsPanel, TextPanel, TransitionsPanel, MotionPanel } from './panels/SidebarPanels';
import { cleanupStaleExports, supportsWebCodecsExport } from '../../core/engine/exporter';
import { getAssetPeaks, waveformKeyFor } from '../../core/audio/waveform-generator';
import { slicePeaks } from '../../core/audio/waveform-peaks';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import type { ExportQuality } from '../../core/export/mp4-transcoder';
import { RecorderPipeline } from '../../core/recorder/recorder-pipeline';
import { isDraftProject } from '../../features/editor/model/timeline/project-drafts';
import { Icon } from '../ui/Icon';
import { EDITOR_TRACKS } from '../../features/editor/model/timeline/tracks';
import type { EditorAsset, EditorClip, EditorTrackDefinition, EditorTrackId } from '../../features/editor/types';
import { moveEffectKeysAt } from '../../features/editor/model/look/effects';
import { useEditorSelection } from '../../features/editor/hooks/use-editor-selection';
import { useEditorProjects } from '../../features/editor/hooks/use-editor-projects';
import { useEditorHistory } from '../../features/editor/hooks/use-editor-history';
import { useEditorPlayback } from '../../features/editor/hooks/use-editor-playback';
import { overlapAfter, overlapBefore, rollEdit, slideEdit, slipEdit, trimClipEdge, type PlaceMode } from '../../features/editor/model/timeline/edit-ops';
import { collectSnapTargets, snapRange } from '../../features/editor/model/timeline/snap';
import { DEFAULT_FPS, formatTimecode, normalizeFps, parseTimecode, PROJECT_FPS_OPTIONS, snapToFrame, type ProjectFps } from '../../features/editor/model/timeline/time';
import { useEditorProjectStorage } from '../../features/editor/hooks/use-editor-project-storage';
import { isAutoCaption, timelineWords, type CaptionLook } from '../../features/editor/model/captions/transcript';
import type { SpeechQuality } from '../../core/speech/models';
import { AutoCaptionsBox, TranscriptPanel } from './panels/TranscriptPanel';
import { EDITOR_SHORTCUTS } from '../../features/shortcuts';
import { ShortcutsDialog } from '../ui/ShortcutsDialog';
import { clamp, clipDuration, clipEnd, isMediaClip, isOverlayClip, sortClips } from '../../features/editor/model/timeline/timeline-utils';
import { moveKeyframe, moveKeyframesAt } from '../../features/editor/model/motion/keyframes';
import { type MediaNodeEntry, type DragMode, type PointerGesture, type ActiveTimelineDrag, type ClipDragMetrics, POOL_PREFIX, type MediaPoolEntry, poolKeyFor, poolTemplate, DEFAULT_ZOOM, MIN_ZOOM, MAX_ZOOM, SNAP_PIXELS, zoomFromSlider, sliderFromZoom, getFormatDimensions, EDITOR_FORMAT_OPTIONS, type ExportFormat, formatSeconds, formatTimelineTime, createClipId } from './editor-helpers';
import { createAgentEnv } from './controller/agent-env';
import { createProjectPersistence } from './controller/project-persistence';
import { createExportActions } from './controller/export-actions';
import { createProxyActions } from './controller/proxies';
import { createTrackActions } from './controller/track-actions';
import { createEditNavigation } from './controller/edit-navigation';
import { createGenerateActions } from './controller/generate-actions';
import { createClipEditActions } from './controller/clip-edit-actions';
import { createCaptionActions } from './controller/caption-actions';
import { createMediaActions } from './controller/media-actions';
import { createPreviewEngine } from './controller/preview-engine';
import { createMarkerRangeActions } from './controller/marker-range-actions';
import { createTimelineDnd } from './controller/timeline-dnd';
import { createTimelinePointer } from './controller/timeline-pointer';

interface StudioEditorProps {
  initialAsset: EditorAsset | null;
  sessionKey: number;
  onBackToStudio: () => void;
}


export default function StudioEditor({ initialAsset, sessionKey, onBackToStudio }: StudioEditorProps) {
  const editorShellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewShellRef = useRef<HTMLDivElement | null>(null);
  const externalPreviewWindowRef = useRef<Window | null>(null);
  const externalPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const projectFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const mediaNodesRef = useRef<
    Map<string, MediaNodeEntry>
  >(new Map());
  const imageNodesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  /** Set while the AI tools capture a frame: the preview draws content only, no editor guides. */
  const cleanFrameRef = useRef(false);
  const noCaptionsRef = useRef(false);
  const agentEnvRef = useRef<AgentEnv | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const laneRefs = useRef<Partial<Record<EditorTrackId, HTMLDivElement | null>>>({});
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const timelineRulerRef = useRef<HTMLDivElement | null>(null);
  const previewDragRef = useRef<
    | { mode: 'move'; clipId: string; offsetX: number; offsetY: number }
    | { mode: 'scale'; clipId: string; startDistance: number; startScale: number }
    | { mode: 'rotate'; clipId: string; startAngle: number; startRotation: number }
    | null
  >(null);
  const draggedLibraryClipIdRef = useRef<string | null>(null);
  const timelineScrubRef = useRef(false);
  const dragRef = useRef<DragMode | null>(null);
  const importedSessionRef = useRef<number | null>(null);
  const exportRecorderRef = useRef<RecorderPipeline | null>(null);
  const exportAbortControllerRef = useRef<AbortController | null>(null);
  const exportFormatRef = useRef<ExportFormat>('webm');
  const clipboardRef = useRef<EditorClip | null>(null);
  const waveformRequestsRef = useRef<Set<string>>(new Set());
  const clipDragMetricsRef = useRef<ClipDragMetrics | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);

  const [clips, setClips] = useState<EditorClip[]>([]);
  // Latest committed clips for callbacks that outlive a render (history, window listeners).
  const clipsRef = useRef<EditorClip[]>(clips);
  const sfxAssetsRef = useRef(new Map<SfxSound, string>());
  const [sfxBusy, setSfxBusy] = useState(false);
  const [mediaPool, setMediaPool] = useState<MediaPoolEntry[]>([]);
  const mediaPoolRef = useRef<MediaPoolEntry[]>([]);
  mediaPoolRef.current = mediaPool;
  /** Entries the user removed: not re-added while their clips are gone. */
  const removedPoolKeysRef = useRef<Set<string>>(new Set());

  // Every media file used on the timeline gets one pool entry; entries outlive their clips.
  useEffect(() => {
    const known = new Set(mediaPool.map((entry) => entry.key));
    const additions: MediaPoolEntry[] = [];
    for (const clip of clips) {
      const key = poolKeyFor(clip);
      if (!key || known.has(key) || !clip.blob) {
        continue;
      }
      known.add(key);
      removedPoolKeysRef.current.delete(key);
      additions.push({
        key,
        template: poolTemplate(key, clip.blob, { name: clip.name, kind: clip.kind, duration: isMediaClip(clip) ? clip.duration : clipDuration(clip), assetId: clip.assetId, trackId: clip.trackId }),
      });
    }
    if (additions.length > 0) {
      setMediaPool((current) => [...current, ...additions]);
    }
  }, [clips, mediaPool]);

  useEffect(
    () => () => {
      mediaPoolRef.current.forEach((entry) => entry.template.url && URL.revokeObjectURL(entry.template.url));
    },
    [],
  );
  const keyDownHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const pointerMoveHandlerRef = useRef<(event: PointerEvent) => void>(() => undefined);
  clipsRef.current = clips;
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [projectFps, setProjectFps] = useState<ProjectFps>(DEFAULT_FPS);
  const formatTime = (seconds: number) => formatTimecode(seconds, projectFps);
  const [editMode, setEditMode] = useState<PlaceMode>(() =>
    typeof window !== 'undefined' && window.localStorage.getItem('studio-recorder-edit-mode') === 'ripple' ? 'ripple' : 'free',
  );
  const [projectName, setProjectName] = useState(initialAsset?.name.replace(/\.[^.]+$/, '') ?? t('Proyecto sin titulo'));
  const [activeSidebarSection, setActiveSidebarSection] = useState<SidebarSection>('media');
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [projectFormat, setProjectFormat] = useState<StudioFormat>(initialAsset?.format ?? '16:9');
  const [textDraft, setTextDraft] = useState('Nuevo texto');
  const [captionDraft, setCaptionDraft] = useState(t('Escribe un subtitulo'));
  const [speechJob, setSpeechJob] = useState<{ label: string; progress: number | null; controller: AbortController } | null>(null);
  const [speechOptions, setSpeechOptions] = useState<{ language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean }>({ language: 'spanish', quality: 'fast', look: 'karaoke', keywords: false });
  const [exportSettings, setExportSettings] = useState<ExportSettings>({ container: 'mp4', resolution: 1080, fps: 30, quality: 'standard' });
  const exportFormat: ExportFormat = exportSettings.container;
  const exportQuality: ExportQuality = exportSettings.quality;
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [scopesOpen, setScopesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const [exportResult, setExportResult] = useState<{ url: string; fileName: string; sizeBytes: number; seconds: number } | null>(null);
  const exportStartedAtRef = useRef(0);
  const [webCodecsExport] = useState(() => typeof window !== 'undefined' && supportsWebCodecsExport());
  useEffect(() => {
    void cleanupStaleExports();
  }, []);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStage, setExportStage] = useState<string | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  exportUrlRef.current = exportUrl;
  const renderPreviewRef = useRef<() => void>(() => undefined);
  const [toast, setToast] = useState<string | null>(null);
  const [recoveryPromptVisible, setRecoveryPromptVisible] = useState(false);
  const [timelineTimeInput, setTimelineTimeInput] = useState('00:00:00:00');
  const [isTimelineScrubbing, setIsTimelineScrubbing] = useState(false);
  const [timelineHoverTime, setTimelineHoverTime] = useState<number | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const [timelineHeight, setTimelineHeight] = useState(() => {
    if (typeof window === 'undefined') {
      return 280;
    }

    // Default: ~40% of the viewport. Note Number(null) === 0, so check the raw value first.
    const raw = window.localStorage.getItem('studio-recorder-timeline-height');
    const saved = raw === null ? Number.NaN : Number(raw);
    const fallback = clamp(Math.round(window.innerHeight * 0.4), 240, 520);
    return Number.isFinite(saved) && saved > 0 ? clamp(saved, 160, Math.max(240, window.innerHeight - 280)) : fallback;
  });
  const [timelineCollapsed, setTimelineCollapsed] = useState(false);
  const [assetPeaks, setAssetPeaks] = useState<Map<string, Float32Array | null>>(new Map());
  const [tracks, setTracks] = useState<EditorTrackDefinition[]>(() => [...EDITOR_TRACKS]);
  const tracksRef = useRef(tracks);
  const [sequences, setSequences] = useState<EditorSequence[]>(initialSequences);
  const sequencesRef = useRef(sequences);
  sequencesRef.current = sequences;
  const projectFormatRef = useRef(projectFormat);
  projectFormatRef.current = projectFormat;
  tracksRef.current = tracks;
  const [collapsedTrackIds, setCollapsedTrackIds] = useState<Set<EditorTrackId>>(() => new Set());
  const [trackVolumes, setTrackVolumes] = useState<Record<string, number>>({});
  const [trackPans, setTrackPans] = useState<Record<string, number>>({});
  const [trackDucking, setTrackDucking] = useState<Record<string, number>>({});
  const [mutedTrackIds, setMutedTrackIds] = useState<Set<EditorTrackId>>(() => new Set());
  const [soloTrackIds, setSoloTrackIds] = useState<Set<EditorTrackId>>(() => new Set());
  const [lockedTrackIds, setLockedTrackIds] = useState<Set<EditorTrackId>>(() => new Set());
  const [snapEnabled, setSnapEnabled] = useState(() => {
    if (typeof window === 'undefined') {
      return true;
    }

    return window.localStorage.getItem('studio-recorder-snap-enabled') !== 'false';
  });
  const [showSafeAreas, setShowSafeAreas] = useState(() => {
    if (typeof window === 'undefined') {
      return true;
    }

    return window.localStorage.getItem('studio-recorder-safe-areas') !== 'false';
  });
  const [useProxies, setUseProxies] = useState(() => typeof window === 'undefined' || window.localStorage.getItem('studio-recorder-proxies') !== 'false');
  /** Preview proxies by media key: ready (url), in progress (0..1), not needed or failed. */
  const [proxyStatus, setProxyStatus] = useState<Record<string, number | 'ready' | 'none' | 'failed'>>({});
  const proxiesRef = useRef<Map<string, string>>(new Map());
  const useProxiesRef = useRef(useProxies);
  useProxiesRef.current = useProxies;
  const proxyQueueRef = useRef<Promise<void>>(Promise.resolve());
  const proxyStartedRef = useRef<Set<string>>(new Set());
  const [stickerBusy, setStickerBusy] = useState(false);
  const ensureProxyRef = useRef<(clip: EditorClip) => void>(() => undefined);
  const proxySummary = useMemo(() => {
    const values = Object.values(proxyStatus);
    const working = values.filter((value): value is number => typeof value === 'number');
    return {
      ready: values.filter((value) => value === 'ready').length,
      failed: values.filter((value) => value === 'failed').length,
      progress: working.length ? working.reduce((sum, value) => sum + value, 0) / working.length : null,
    };
  }, [proxyStatus]);
  const [openTrackControl, setOpenTrackControl] = useState<{ trackId: EditorTrackId; type: 'volume' | 'pan' } | null>(null);

  // The track volume/pan popover closes on Escape or a click outside it.
  useEffect(() => {
    if (!openTrackControl) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-track-control]')) {
        setOpenTrackControl(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenTrackControl(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openTrackControl]);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [editorFullscreen, setEditorFullscreen] = useState(false);
  const [externalPreviewOpen, setExternalPreviewOpen] = useState(false);
  const [timelineTool, setTimelineTool] = useState<TimelineTool>('select');
  const [markers, setMarkers] = useState<TimelineMarker[]>([]);
  const markersRef = useRef(markers);
  markersRef.current = markers;
  const [inPoint, setInPoint] = useState<number | null>(null);
  const [outPoint, setOutPoint] = useState<number | null>(null);
  /** "Point and ask": frame region marked for the AI, and whether it is being drawn. */
  const [aiRegion, setAiRegion] = useState<{ region: FrameRegion; time: number } | null>(null);
  const [pickingRegion, setPickingRegion] = useState(false);
  const [exportRangeOnly, setExportRangeOnly] = useState(false);
  const [markerPopover, setMarkerPopover] = useState<{ id: string; left: number; top: number } | null>(null);
  const gestureRef = useRef<PointerGesture | null>(null);
  const pointerUpHandlerRef = useRef<() => void>(() => undefined);
  const timelineContentRef = useRef<HTMLDivElement | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [activeTimelineDrag, setActiveTimelineDrag] = useState<ActiveTimelineDrag>(null);
  const [trackDropTargetId, setTrackDropTargetId] = useState<EditorTrackId | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const collisionDetection = useMemo<CollisionDetection>(
    () => (args) => {
      const activeType = args.active.data.current?.type;
      const scopedContainers = args.droppableContainers.filter((container) => {
        const type = container.data.current?.type;
        if (activeType === 'clip') {
          return type === 'lane';
        }

        if (activeType === 'track') {
          return type === 'track-drop';
        }

        return false;
      });

      return pointerWithin({ ...args, droppableContainers: scopedContainers });
    },
    [],
  );

  const totalDuration = useMemo(
    () => clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0),
    [clips],
  );

  const {
    selectedClip,
    selectedClipId,
    selectedClipIds,
    selectClip,
    setSelectedClipId,
    setSelectedClipIds,
  } = useEditorSelection(clips);
  const {
    projects,
    setProjects,
    currentProjectId,
    setCurrentProjectId,
    savingProject,
    setSavingProject,
    refreshProjects,
  } = useEditorProjects(ensureToast);
  const {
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
  } = useEditorHistory({
    setClips,
    setTracks,
    setMarkers,
    getCurrentClips: () => clipsRef.current,
    getCurrentTracks: () => tracksRef.current,
    getCurrentMarkers: () => markersRef.current,
    onClipsDetached: releaseClipNodes,
    // Another sequence of the project (or its history) may still show this media.
    onUrlReleased: (url) => !stashedSequenceUrls(sequencesRef.current).has(url) && URL.revokeObjectURL(url),
    onSelectionRestore: (historyClips) => setSelectedClipId((current) => (historyClips.some((clip) => clip.id === current) ? current : historyClips[0]?.id ?? null)),
    notify: ensureToast,
  });
  function getTrackDefinition(trackId: EditorTrackId) {
    return tracks.find((track) => track.id === trackId) ?? tracks[0] ?? EDITOR_TRACKS[0];
  }

  function getTrackOrder(trackId: EditorTrackId) {
    const index = tracks.findIndex((track) => track.id === trackId);
    return index === -1 ? tracks.length : index;
  }

  function getTrackEnd(trackId: EditorTrackId) {
    return clips
      .filter((clip) => clip.trackId === trackId)
      .reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
  }

  function getCompatibleTrackIds(kind: EditorClip['kind']) {
    const targetKind = kind === 'audio' ? 'audio' : isOverlayClip({ kind }) ? 'overlay' : 'video';
    return tracks.filter((track) => track.kind === targetKind).map((track) => track.id);
  }

  function getDefaultTrackId(kind: EditorClip['kind']) {
    if (kind === 'audio') {
      return tracks.find((track) => track.id === 'audio-1')?.id ?? getCompatibleTrackIds(kind)[0] ?? tracks[0]?.id ?? EDITOR_TRACKS[0].id;
    }

    if (isOverlayClip({ kind })) {
      return getCompatibleTrackIds(kind)[0] ?? tracks[0]?.id ?? EDITOR_TRACKS[0].id;
    }

    return tracks.find((track) => track.id === 'video-1')?.id ?? getCompatibleTrackIds(kind).at(-1) ?? tracks[0]?.id ?? EDITOR_TRACKS[0].id;
  }

  function getTopCompatibleTrackId(kind: EditorClip['kind']) {
    return getCompatibleTrackIds(kind)[0] ?? getDefaultTrackId(kind);
  }

  function getTrackVolume(trackId: EditorTrackId) {
    return trackVolumes[trackId] ?? 1;
  }

  function getTrackPan(trackId: EditorTrackId) {
    return trackPans[trackId] ?? 0;
  }

  function isTrackMuted(trackId: EditorTrackId) {
    return mutedTrackIds.has(trackId);
  }

  function isTrackSolo(trackId: EditorTrackId) {
    return soloTrackIds.has(trackId);
  }

  function isTrackLocked(trackId: EditorTrackId) {
    return lockedTrackIds.has(trackId);
  }

  const {
    playhead,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    rate: playbackRate,
    seekTo,
    togglePlayback,
    pausePlayback,
    shuttle,
  } = useEditorPlayback({
    totalDuration,
    syncMediaPlayback: () => syncMediaPlayback(),
    renderPreview: () => renderPreview(),
    pauseMedia: () => pauseAllMedia(),
    resumeAudio: () => void audioContextRef.current?.resume(),
    onEnd: () => handlePlaybackEnd(),
    onTick: (time) => {
      if (exportRecorderRef.current && totalDuration > 0) {
        setExportProgress(Math.min(0.9, time / totalDuration));
      }
    },
    notifyEmpty: () => ensureToast(t('Importa o graba primero un clip para reproducir.')),
  });
  const {
    openSequenceFrom,
    openSequence,
    createSequence,
    renameSequence,
    deleteSequence,
    describeSequences,
    stashedSequenceClips,
    persistStashedSequences,
    restoreSequences,
    createProjectRecord,
    collectPoolAssets,
    restorePool,
    ensureClipAssets,
    autoSaveProject,
  } = createProjectPersistence({
    clips,
    clipsRef,
    collapsedTrackIds,
    currentProjectId,
    endHistoryTransaction,
    ensureToast,
    inPoint,
    lockedTrackIds,
    markers,
    markersRef,
    mediaPool,
    mediaPoolRef,
    mutedTrackIds,
    outPoint,
    pauseAllMedia: () => pauseAllMedia(),
    playhead,
    projectFormat,
    projectFormatRef,
    projectFps,
    projectName,
    projects,
    putHistory,
    releaseClipNodes,
    removedPoolKeysRef,
    sanitizeText,
    savingProject,
    seekTo,
    sequencesRef,
    setClips,
    setCollapsedTrackIds,
    setInPoint,
    setIsPlaying,
    setLockedTrackIds,
    setMarkerPopover,
    setMarkers,
    setMediaPool,
    setMutedTrackIds,
    setOutPoint,
    setProjectFormat,
    setProjectFps,
    setProjects,
    setSelectedClipId,
    setSelectedClipIds,
    setSequences,
    setSoloTrackIds,
    setTrackDucking,
    setTrackPans,
    setTrackVolumes,
    setTracks,
    skipHistoryRef,
    snapEnabled,
    soloTrackIds,
    takeHistory,
    totalDuration,
    trackDucking,
    trackPans,
    trackVolumes,
    tracks,
    tracksRef,
  });
  const { saveProject, loadProject, deleteProject, exportProjectFile, importProjectFile } = useEditorProjectStorage({
    clips,
    projectName,
    currentProjectId,
    projects,
    createRecord: createProjectRecord,
    setProjectName,
    setCurrentProjectId,
    setClips,
    setProjectFormat,
    setProjectFps: (fps) => setProjectFps(normalizeFps(fps)),
    setTimelineMarks: (project) => {
      setMarkers(normalizeMarkers(project.markers));
      setInPoint(typeof project.inPoint === 'number' ? project.inPoint : null);
      setOutPoint(typeof project.outPoint === 'number' ? project.outPoint : null);
      setMarkerPopover(null);
    },
    setTracks,
    setTrackVolumes,
    setTrackPans,
    setTrackDucking,
    setMutedTrackIds,
    setSoloTrackIds,
    setLockedTrackIds,
    setSnapEnabled,
    setCollapsedTrackIds,
    setSelectedClipId,
    setSavingProject,
    pauseMedia: () => pauseAllMedia(),
    setIsPlaying,
    setCurrentTime,
    pushHistorySnapshot,
    clearHistory,
    revokeClipResources,
    skipHistoryRef,
    refreshProjects,
    ensureClipAssets,
    collectPoolAssets,
    restorePool,
    persistSequences: persistStashedSequences,
    stashedClips: stashedSequenceClips,
    restoreSequences,
    notify: ensureToast,
  });

  const previewSize = useMemo(() => getFormatDimensions(projectFormat), [projectFormat]);
  const previewAspectRatio = `${previewSize.width} / ${previewSize.height}`;
  const pointedIds = selectedClipIds.size > 0 ? [...selectedClipIds] : selectedClipId ? [selectedClipId] : [];
  const aiPointer: AiPointer = {
    clips: pointedIds.map((id) => clips.find((clip) => clip.id === id)).filter((clip): clip is EditorClip => clip !== undefined).map((clip) => ({ id: clip.id, name: clip.name })),
    range: inPoint !== null || outPoint !== null ? resolveRange(inPoint, outPoint, totalDuration, projectFps) : null,
    region: aiRegion?.region ?? null,
    regionTime: aiRegion?.time,
    picking: pickingRegion,
  };
  const rulerMinorStep = useMemo(() => {
    if (totalDuration >= 3600) return 300;
    if (totalDuration >= 900) return 60;
    if (totalDuration >= 300) return 30;
    if (zoom * (1 / projectFps) >= 8) return 1 / projectFps;
    if (zoom >= 300) return 0.1;
    if (zoom >= 160) return 0.2;
    if (zoom >= 100) return 0.25;
    if (zoom >= 64) return 0.5;
    return 1;
  }, [totalDuration, zoom, projectFps]);
  const rulerMajorStep = useMemo(() => {
    if (totalDuration >= 3600) return 600;
    if (totalDuration >= 900) return 120;
    if (totalDuration >= 300) return 60;
    return 1;
  }, [totalDuration]);

  useEffect(() => {
    setTimelineTimeInput(formatTimecode(currentTime, projectFps));
  }, [currentTime, projectFps]);

  // Peaks are decoded once per asset (worker + session cache); clips slice their trimmed range.
  useEffect(() => {
    for (const clip of clips) {
      if (!isMediaClip(clip) || !clip.blob) {
        continue;
      }

      const key = waveformKeyFor(clip.blob, clip.assetId);
      if (assetPeaks.has(key) || waveformRequestsRef.current.has(key)) {
        continue;
      }

      waveformRequestsRef.current.add(key);
      void getAssetPeaks(key, clip.blob).then((peaks) => {
        setAssetPeaks((current) => new Map(current).set(key, peaks));
      });
    }
  }, [clips, assetPeaks]);

  const clipWaveforms = useMemo(() => {
    const result = new Map<string, number[]>();
    for (const clip of clips) {
      if (!isMediaClip(clip) || !clip.blob) {
        continue;
      }

      const peaks = assetPeaks.get(waveformKeyFor(clip.blob, clip.assetId));
      if (!peaks || peaks.length === 0) {
        continue;
      }

      const bars = Math.max(24, Math.min(160, Math.floor(Math.max(clipDuration(clip) * zoom, 80) / 5)));
      const values = slicePeaks(peaks, clip.trimStart, clip.trimEnd, bars, { reversed: clip.reversed });
      if (values.length > 0) {
        result.set(clip.id, values);
      }
    }
    return result;
  }, [clips, assetPeaks, zoom]);

  useEffect(() => {
    if (selectedClipId) {
      setInspectorOpen(true);
    }
  }, [selectedClipId]);

  usePlayheadAutoScroll(playhead, timelineScrollRef, zoom);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const ctx = new AudioContext();
    const destination = ctx.createMediaStreamDestination();
    audioContextRef.current = ctx;
    audioDestinationRef.current = destination;

    return () => {
      if (exportUrlRef.current) {
        URL.revokeObjectURL(exportUrlRef.current);
      }

      externalPreviewWindowRef.current?.close();
      externalPreviewWindowRef.current = null;
      externalPreviewCanvasRef.current = null;

      mediaNodesRef.current.forEach((node) => {
        node.element.pause();
        node.element.src = '';
        node.gain.disconnect();
        node.chain.disconnect();
        node.panner.disconnect();
        node.source.disconnect();
      });
      imageNodesRef.current.clear();
      mediaNodesRef.current.clear();
      void ctx.close();
    };
  }, []);

  useEffect(() => {
    void refreshProjects();
  }, []);

  const latestDraft = useMemo(() => projects.find(isDraftProject) ?? null, [projects]);

  useEffect(() => {
    setRecoveryPromptVisible(Boolean(latestDraft && clips.length === 0 && !initialAsset));
  }, [latestDraft, clips.length, initialAsset]);

  useEffect(() => {
    if (clips.length === 0 && sequences.length <= 1) {
      return;
    }

    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = window.setTimeout(() => {
      void autoSaveProject();
    }, 900);

    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [clips, tracks, markers, inPoint, outPoint, projectName, projectFormat, projectFps, trackVolumes, trackPans, trackDucking, mutedTrackIds, soloTrackIds, lockedTrackIds, collapsedTrackIds, snapEnabled, sequences]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setPreviewFullscreen(document.fullscreenElement === previewShellRef.current);
      setEditorFullscreen(document.fullscreenElement === editorShellRef.current);
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Rebuilt every render so shortcuts always see the latest selection, clips and zoom.
  keyDownHandlerRef.current = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;

      if (!isEditable && event.key === 'F11') {
        event.preventDefault();
        void toggleEditorFullscreen();
        return;
      }

      // Inside text fields Ctrl/Cmd+Z must keep the native text undo.
      if (!isEditable && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          redoLastChange();
        } else {
          undoLastChange();
        }
        return;
      }

      if (!isEditable && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c' && selectedClipId) {
        event.preventDefault();
        copyClip(selectedClipId);
        return;
      }

      if (!isEditable && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        pasteClip();
        return;
      }

      if (!isEditable && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd' && selectedClipId) {
        event.preventDefault();
        duplicateSelectedClips();
        return;
      }

      if (!isEditable && (event.metaKey || event.ctrlKey) && (event.key === '+' || event.key === '=')) {
        event.preventDefault();
        setZoomAroundPlayhead(Math.min(MAX_ZOOM, Math.round(zoom * 1.25)));
        return;
      }

      if (!isEditable && (event.metaKey || event.ctrlKey) && event.key === '-') {
        event.preventDefault();
        setZoomAroundPlayhead(Math.max(MIN_ZOOM, Math.round(zoom / 1.25)));
        return;
      }

      if (isEditable) {
        return;
      }

      if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        togglePlayback();
        return;
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedClipId) {
        event.preventDefault();
        deleteSelectedClips(event.shiftKey);
        return;
      }

      if (event.key === 'Escape') {
        setMarkerPopover(null);
        if (timelineTool !== 'select') {
          setTimelineTool('select');
        }
        return;
      }

      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const direction = event.key === 'ArrowLeft' ? -1 : 1;
        const frames = direction * (event.shiftKey ? 10 : 1);
        if (event.altKey && (selectedClipId || selectedClipIds.size > 0)) {
          nudgeClips(frames);
        } else {
          stepFrames(frames);
        }
        return;
      }

      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const direction = event.key === 'ArrowUp' ? -1 : 1;
        if (event.shiftKey) {
          jumpToMarker(direction);
        } else {
          jumpToEditPoint(direction);
        }
        return;
      }

      if (event.key === 'End') {
        event.preventDefault();
        seekTo(totalDuration);
        return;
      }

      if (event.key === 'Home') {
        event.preventDefault();
        seekTo(0);
        return;
      }

      if (event.metaKey || event.ctrlKey) {
        return;
      }

      // Letter shortcuts use the physical key so Alt combinations work on every layout.
      if (event.altKey) {
        if (event.code === 'KeyI') {
          event.preventDefault();
          setRangePoint('in', null);
        } else if (event.code === 'KeyO') {
          event.preventDefault();
          setRangePoint('out', null);
        } else if (event.code === 'KeyX') {
          event.preventDefault();
          clearRange();
        }
        return;
      }

      const tool = TIMELINE_TOOLS.find((entry) => `Key${entry.key}` === event.code);
      if (tool && !event.shiftKey) {
        event.preventDefault();
        selectTool(tool.id);
        return;
      }

      switch (event.code) {
        case 'KeyJ':
          event.preventDefault();
          shuttle(-1);
          return;
        case 'KeyK':
          event.preventDefault();
          pausePlayback();
          return;
        case 'KeyL':
          event.preventDefault();
          shuttle(1);
          return;
        case 'KeyI':
          event.preventDefault();
          setRangePoint('in', playhead.get());
          return;
        case 'KeyO':
          event.preventDefault();
          setRangePoint('out', playhead.get());
          return;
        case 'KeyM':
          event.preventDefault();
          addMarkerAtPlayhead();
          return;
        case 'KeyN':
          event.preventDefault();
          toggleSnap();
          return;
        case 'KeyF':
          if (event.shiftKey && selectedClipId) {
            event.preventDefault();
            void freezeFrame(selectedClipId);
          }
          return;
        case 'KeyS':
          if (selectedClipId) {
            event.preventDefault();
            splitClip(selectedClipId);
          }
          return;
        case 'Semicolon':
          event.preventDefault();
          removeRange(false);
          return;
        case 'Quote':
          event.preventDefault();
          removeRange(true);
          return;
        default:
      }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyDownHandlerRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!initialAsset || importedSessionRef.current === sessionKey) {
      return;
    }

    importedSessionRef.current = sessionKey;
    setCurrentProjectId(null);
    setProjectFormat(initialAsset.format);
    setProjectName(initialAsset.name.replace(/\.[^.]+$/, '') || t('Proyecto sin titulo'));
    void importBlobAsClip(initialAsset.blob, initialAsset.name, 'video', true, initialAsset.durationSeconds, initialAsset.assetId);
  }, [initialAsset, sessionKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    canvas.width = previewSize.width;
    canvas.height = previewSize.height;
    renderPreview();
  }, [previewSize.width, previewSize.height, projectFormat]);

  // While paused there is no animation loop: repaint after every commit (selection, guides,
  // track mute...) and when media frames arrive (see renderPreviewRef in media listeners).
  renderPreviewRef.current = () => renderPreview();
  // three.js loads on demand: draw again when a 3D scene's renderer arrives.
  useEffect(() => onScene3DReady(() => renderPreviewRef.current()), []);
  useEffect(() => onLottieReady(() => renderPreviewRef.current()), []);
  useEffect(() => {
    syncMediaPlayback();
    renderPreview();
  });
  // Heavy videos get a preview proxy in the background while proxies are on.
  ensureProxyRef.current = (clip) => ensureProxy(clip);
  useEffect(() => {
    if (useProxies) {
      clips.forEach((clip) => ensureProxyRef.current(clip));
    }
  }, [clips, useProxies]);

  // Rebuilt every render so drags see the latest zoom, snap settings, playhead and tracks.
  pointerMoveHandlerRef.current = (event: PointerEvent) => {
      if (timelineScrubRef.current) {
        seekFromRulerClientX(event.clientX);
        return;
      }

      if (previewDragRef.current) {
        const point = getCanvasPoint(event);
        if (!point) {
          return;
        }

        setClips((current) =>
          current.map((clip) => {
            if (clip.id !== previewDragRef.current?.clipId) {
              return clip;
            }

            if (previewDragRef.current.mode === 'scale') {
              const bounds = getVisualClipBounds(clip);
              if (!bounds) {
                return clip;
              }

              const center = getBoundsCenter(bounds);
              const currentDistance = Math.hypot(point.x - center.x, point.y - center.y);
              const nextScale = clamp((previewDragRef.current.startScale * currentDistance) / Math.max(1, previewDragRef.current.startDistance), 0.25, 3.2);
              return applyAnimatedPatch(clip, { scale: nextScale });
            }

            if (previewDragRef.current.mode === 'rotate') {
              const bounds = getVisualClipBounds(clip);
              if (!bounds) {
                return clip;
              }

              const center = getBoundsCenter(bounds);
              const angle = Math.atan2(point.y - center.y, point.x - center.x) * (180 / Math.PI);
              const nextRotation = previewDragRef.current.startRotation + angle - previewDragRef.current.startAngle;
              return applyAnimatedPatch(clip, { rotation: Math.round(nextRotation) });
            }

            const nextX = clamp((point.x - previewDragRef.current.offsetX) / previewSize.width, 0.05, 0.95);
            const nextY = clamp((point.y - previewDragRef.current.offsetY) / previewSize.height, 0.05, 0.95);
            return applyAnimatedPatch(clip, { x: nextX, y: nextY });
          }),
        );
        return;
      }

      if (gestureRef.current) {
        handleGestureMove(gestureRef.current, event);
        return;
      }

      if (!dragRef.current) {
        return;
      }

      const drag = dragRef.current;
      const base = drag.baseClips;
      const deltaSeconds = (event.clientX - drag.startX) / zoom;
      const threshold = SNAP_PIXELS / zoom;

      if (drag.type === 'volume') {
        const target = base.find((entry) => entry.id === drag.clipId);
        if (!target) {
          return;
        }
        const deltaVolume = (-(event.clientY - drag.startY) / Math.max(1, drag.height)) * 2;
        const keys = target.keyframes?.volume ?? [];
        const round = (value: number) => Math.round(clamp(value, 0, 2) * 100) / 100;
        let patch: Partial<EditorClip>;
        if (drag.keyIndex !== null && keys[drag.keyIndex]) {
          const key = keys[drag.keyIndex];
          const to = snapToFrame(key.time + deltaSeconds, projectFps);
          patch = { keyframes: moveKeyframe(target, 'volume', key.time, to, round(key.value + deltaVolume), clipDuration(target)) };
        } else if (keys.length > 0) {
          patch = { keyframes: { ...target.keyframes, volume: keys.map((key) => ({ ...key, value: round(key.value + deltaVolume) })) } };
        } else {
          patch = { volume: round(target.volume + deltaVolume) };
        }
        setClips(base.map((entry) => (entry.id === target.id ? { ...entry, ...patch } : entry)));
        return;
      }

      if (drag.type === 'keyframe') {
        const target = base.find((entry) => entry.id === drag.clipId);
        if (!target || (!drag.moved && Math.abs(event.clientX - drag.startX) < 3)) {
          return;
        }
        drag.moved = true;
        const length = clipDuration(target);
        const raw = drag.time + deltaSeconds;
        // Snap to the playhead when it is inside the clip.
        const playheadLocal = playhead.get() - target.startTime;
        const snapped = snapEnabled && Math.abs(raw - playheadLocal) <= threshold ? playheadLocal : raw;
        const to = Math.min(length, Math.max(0, snapToFrame(snapped, projectFps)));
        setSnapGuideTime(snapped === playheadLocal ? playhead.get() : null);
        setClips(base.map((entry) => (entry.id === target.id ? { ...entry, keyframes: moveKeyframesAt(entry.keyframes, drag.time, to, length), effects: moveEffectKeysAt(entry.effects, drag.time, to, length) } : entry)));
        return;
      }

      if (drag.type === 'roll') {
        const left = base.find((entry) => entry.id === drag.leftId);
        const right = base.find((entry) => entry.id === drag.rightId);
        if (!left || !right) {
          return;
        }
        const cut = clipEnd(left) + deltaSeconds;
        const snap = snapEnabled
          ? snapRange(cut, 0, collectSnapTargets(base, { excludeIds: new Set([left.id, right.id]), playhead: playhead.get(), markers: markerTimes() }), threshold)
          : { value: cut, guide: null };
        setSnapGuideTime(snap.guide);
        setClips(rollEdit(base, left.id, right.id, snap.value - clipEnd(left), projectFps));
        return;
      }

      const clip = base.find((entry) => entry.id === drag.clipId);
      if (!clip) {
        return;
      }

      if (drag.type === 'slip') {
        // Dragging right reveals earlier media, like sliding the film strip under a window.
        setClips(slipEdit(base, clip.id, -deltaSeconds, projectFps));
        return;
      }

      if (drag.type === 'slide') {
        const start = clip.startTime + deltaSeconds;
        const snap = snapEnabled
          ? snapRange(start, clipDuration(clip), collectSnapTargets(base, { excludeIds: new Set([clip.id]), playhead: playhead.get(), markers: markerTimes() }), threshold)
          : { value: start, guide: null };
        setSnapGuideTime(snap.guide);
        setClips(slideEdit(base, clip.id, snap.value - clip.startTime, projectFps));
        return;
      }

      const edge = drag.type === 'trim-start' ? 'start' : 'end';
      const proposed = (edge === 'start' ? clip.startTime : clipEnd(clip)) + deltaSeconds;
      const snap = snapEnabled
        ? snapRange(proposed, 0, collectSnapTargets(base, { excludeIds: new Set([clip.id]), playhead: playhead.get(), markers: markerTimes() }), threshold)
        : { value: proposed, guide: null };
      setSnapGuideTime(snap.guide);
      setClips(trimClipEdge(base, clip.id, edge, snap.value, projectFps));
  };

  pointerUpHandlerRef.current = () => {
    const drag = dragRef.current;
    if (drag?.type === 'keyframe' && !drag.moved) {
      const target = clipsRef.current.find((entry) => entry.id === drag.clipId);
      if (target) {
        seekTo(target.startTime + drag.time);
      }
    }
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture?.type === 'marquee') {
      setMarqueeBox(null);
      if (!gesture.moved) {
        // A plain click on an empty lane moves the playhead there.
        seekTo(gesture.clickTime);
      }
    }
    if (gesture?.type === 'marker' && !gesture.moved) {
      const marker = markers.find((entry) => entry.id === gesture.id);
      if (marker) {
        seekTo(marker.time);
      }
    }
  };

  useEffect(() => {
    const onMove = (event: PointerEvent) => pointerMoveHandlerRef.current(event);
    const onUp = () => {
      pointerUpHandlerRef.current();
      dragRef.current = null;
      previewDragRef.current = null;
      timelineScrubRef.current = false;
      setIsTimelineScrubbing(false);
      setSnapGuideTime(null);
      endHistoryTransaction();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    // Listeners are registered once; the handler ref always has the latest state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function ensureToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600);
  }

  function sanitizeText(value: string) {
    return value.replace(/[<>]/g, '').trim();
  }

  /** Stops and disconnects playback nodes; they are recreated on demand if the clip returns. */
  function releaseClipNodes(targetClips: EditorClip[]) {
    targetClips.forEach((clip) => {
      const node = mediaNodesRef.current.get(clip.id);
      node?.element.pause();
      node?.gain.disconnect();
      node?.chain.disconnect();
      node?.panner.disconnect();
      node?.source.disconnect();
      mediaNodesRef.current.delete(clip.id);
      imageNodesRef.current.delete(clip.id);
    });
  }

  /**
   * Releases nodes and revokes object URLs that neither the remaining clips nor the
   * undo/redo history can restore (otherwise redo would bring back dead URLs).
   */
  function revokeClipResources(targetClips: EditorClip[], remainingClips: EditorClip[] = []) {
    releaseClipNodes(targetClips);
    targetClips.forEach((clip) => {
      if (
        clip.url &&
        !remainingClips.some((candidate) => candidate.id !== clip.id && candidate.url === clip.url) &&
        !isUrlInHistory(clip.url) &&
        !stashedSequenceUrls(sequencesRef.current).has(clip.url)
      ) {
        URL.revokeObjectURL(clip.url);
      }
    });
  }

  function cloneClipForInsertion(source: EditorClip, startTime: number) {
    const blob = source.blob;
    return {
      ...source,
      id: createClipId(),
      startTime,
      name: `${source.name} copia`,
      blob,
      url: blob ? URL.createObjectURL(blob) : source.url,
    } satisfies EditorClip;
  }

  function insertLibraryClipIntoTrack(sourceClipId: string, trackId: EditorTrackId, proposedStartTime: number) {
    const source = findLibraryClip(sourceClipId);
    if (!source) {
      return;
    }
    const fromPool = source.id.startsWith(POOL_PREFIX);
    const clone = cloneClipForInsertion(source, Math.max(0, proposedStartTime));
    clone.trackId = trackId;
    if (fromPool) {
      clone.name = source.name;
    }

    const placement = computeClipPlacement(clipsRef.current, clone, trackId, clone.startTime);
    if (!placement.clips) {
      ensureToast(placement.reason);
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clipsRef.current);
    setClips(placement.clips);
    setSelectedClipId(clone.id);
    ensureToast(t('Clip agregado a {v0}.', { v0: getTrackDefinition(trackId).label }));
  }

  function findLibraryClip(id: string) {
    return mediaPool.find((entry) => entry.template.id === id)?.template ?? clips.find((clip) => clip.id === id) ?? null;
  }

  function insertPoolEntryAtPlayhead(entry: MediaPoolEntry) {
    const trackId = getDefaultTrackId(entry.template.kind);
    if (isTrackLocked(trackId)) {
      ensureToast(t('La pista de destino esta bloqueada.'));
      return;
    }
    insertLibraryClipIntoTrack(entry.template.id, trackId, playhead.get());
  }

  function removePoolEntry(entry: MediaPoolEntry) {
    if (clips.some((clip) => poolKeyFor(clip) === entry.key)) {
      ensureToast(t('Este medio se usa en la timeline. Elimina sus clips primero.'));
      return;
    }
    removedPoolKeysRef.current.add(entry.key);
    if (entry.template.url) {
      URL.revokeObjectURL(entry.template.url);
    }
    setMediaPool((current) => current.filter((candidate) => candidate.key !== entry.key));
  }








  function commitTimelineTimeInput() {
    const parsed = parseTimecode(timelineTimeInput, projectFps);
    if (parsed === null) {
      setTimelineTimeInput(formatTimecode(currentTime, projectFps));
      ensureToast(t('Usa un tiempo valido: 00:00:12:15, 12.5, 1:02 o 45f.'));
      return;
    }

    seekTo(parsed);
  }

  function seekFromRulerClientX(clientX: number) {
    const ruler = timelineRulerRef.current;
    if (!ruler) {
      return;
    }

    const rect = ruler.getBoundingClientRect();
    const laneClientX = clientX - rect.left - TIMELINE_LABEL_WIDTH;
    const nextTime = clamp(laneClientX / zoom, 0, totalDuration);
    seekTo(nextTime);
  }

  function getTimeFromRulerClientX(clientX: number) {
    const ruler = timelineRulerRef.current;
    if (!ruler) {
      return null;
    }

    const rect = ruler.getBoundingClientRect();
    const laneClientX = clientX - rect.left - TIMELINE_LABEL_WIDTH;
    return clamp(laneClientX / zoom, 0, totalDuration);
  }

  function setZoomAroundPlayhead(nextZoom: number) {
    const scroller = timelineScrollRef.current;
    if (!scroller) {
      setZoom(nextZoom);
      return;
    }

    const playheadX = playhead.get() * zoom;
    const viewportCenter = scroller.scrollLeft + (scroller.clientWidth - TIMELINE_LABEL_WIDTH) / 2;
    const playheadOffsetFromCenter = playheadX - viewportCenter;
    const nextPlayheadX = playhead.get() * nextZoom;

    setZoom(nextZoom);

    requestAnimationFrame(() => {
      const nextScroller = timelineScrollRef.current;
      if (!nextScroller) {
        return;
      }

      const nextViewportCenter = nextPlayheadX - playheadOffsetFromCenter;
      nextScroller.scrollLeft = Math.max(0, nextViewportCenter - (nextScroller.clientWidth - TIMELINE_LABEL_WIDTH) / 2);
    });
  }

  function startTimelineResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = timelineHeight;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const nextHeight = clamp(startHeight + startY - moveEvent.clientY, 160, Math.max(240, window.innerHeight - 280));
      setTimelineHeight(nextHeight);
      window.localStorage.setItem('studio-recorder-timeline-height', String(Math.round(nextHeight)));
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp, { once: true });
  }

  function clearDropIndicator() {
    setDropIndicator(null);
  }


  function toggleSafeAreas() {
    setShowSafeAreas((current) => {
      const next = !current;
      window.localStorage.setItem('studio-recorder-safe-areas', String(next));
      return next;
    });
  }

  async function togglePreviewFullscreen() {
    const shell = previewShellRef.current;
    if (!shell) {
      return;
    }

    if (document.fullscreenElement === shell) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }

    await shell.requestFullscreen().catch(() => ensureToast(t('No fue posible abrir pantalla completa.')));
  }

  async function toggleEditorFullscreen() {
    const shell = editorShellRef.current;
    if (!shell) {
      return;
    }

    if (document.fullscreenElement === shell) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }

    await shell.requestFullscreen().catch(() => ensureToast(t('No fue posible abrir el editor en pantalla completa.')));
  }

  function openSidebarSection(sectionId: SidebarSection) {
    setActiveSidebarSection(sectionId);
    setSidebarExpanded(true);
  }



  const {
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
  } = createTrackActions({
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
  });
  const { proxyKey, ensureProxy, setProxiesEnabled } = createProxyActions({
    clipsRef,
    proxiesRef,
    proxyQueueRef,
    proxyStartedRef,
    releaseClipNodes,
    setProxyStatus,
    setUseProxies,
    useProxiesRef,
  });
  const { deliverExport, exportFileName, exportTimeline, cancelExport } =
    createExportActions({
      audioDestinationRef,
      canvasRef,
      clips,
      ensureToast,
      exportAbortControllerRef,
      exportFormat,
      exportFormatRef,
      exportRangeOnly,
      exportRecorderRef,
      exportSettings,
      exportStartedAtRef,
      exportUrlRef,
      exporting,
      getTrackOrder,
      getTrackPan,
      getTrackVolume,
      inPoint,
      mutedTrackIds,
      outPoint,
      pauseAllMedia: () => pauseAllMedia(),
      previewSize,
      projectFormat,
      projectFps,
      projectName,
      setCurrentTime,
      setExportProgress,
      setExportResult,
      setExportStage,
      setExportUrl,
      setExporting,
      setIsPlaying,
      soloTrackIds,
      totalDuration,
      trackDucking,
    });
  const {
    getCanvasPoint,
    getPreviewLayers,
    getVisualClipBounds,
    applyAnimatedPatch,
    getBoundsCenter,
    pickVisualClipAtPoint,
    computeClipPlacement,
    resolveInsertTrackId,
    getDragStartTimeFromEvent,
    updateLibraryDropIndicator,
    getMediaNode,
    syncMediaPlayback,
    renderPreview,
    toggleExternalPreview,
    handlePlaybackEnd,
    pauseAllMedia,
  } = createPreviewEngine({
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
    markerTimes: () => markerTimes(),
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
  });
  const {
    toggleClipReverse,
    updateClip,
    deleteClip,
    deleteSelectedClips,
    splitClip,
    freezeFrame,
  } = createClipEditActions({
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
    registerAsset: (blob, name, knownAssetId) =>
      registerAsset(blob, name, knownAssetId),
    revokeClipResources,
    selectedClipId,
    selectedClipIds,
    setClips,
    setSelectedClipId,
    setSelectedClipIds,
  });
  const {
    registerAsset,
    createClipFromBlob,
    importBlobAsClip,
    handleImportFiles,
    handleEditorDrop,
    addTextClip,
    normalizeClip,
    addAdjustmentLayer,
    addMotionClip,
    addNotoSticker,
    importLottieFile,
    addScene3DClip,
    addReelKit,
    addEffectToSelected,
  } = createMediaActions({
    clips,
    clipsRef,
    endHistoryTransaction,
    ensureToast,
    getDefaultTrackId,
    getTopCompatibleTrackId,
    getTrackDefinition,
    getTrackEnd,
    lockedTrackIds,
    playhead,
    projectFormat,
    pushHistorySnapshot,
    sanitizeText,
    selectedClip,
    setActiveSidebarSection,
    setClips,
    setSelectedClipId,
    setStickerBusy,
    setTracks,
    textDraft,
    tracks,
    updateClip,
  });
  const {
    importSubtitles,
    transcribeSpeech,
    addAutoCaptions,
    removeTranscriptWords,
    removeFillerWords,
    exportSubtitles,
    applyCaptionStyleToAll,
    applyDissolveToTrack,
    applyClipTransition,
    addCaptionClip,
  } = createCaptionActions({
    captionDraft,
    clips,
    clipsRef,
    endHistoryTransaction,
    ensureToast,
    exportFileName,
    getDefaultTrackId,
    isTrackLocked,
    lockedTrackIds,
    playhead,
    projectFormat,
    projectFps,
    pushHistorySnapshot,
    sanitizeText,
    selectedClip,
    setActiveSidebarSection,
    setClips,
    setSelectedClipId,
    setSpeechJob,
    setTracks,
    speechJob,
    speechOptions,
    tracks,
    updateClip,
  });
  const {
    speakToClip,
    generateVoiceover,
    denoiseClip,
    downloadCover,
    addSoundEffect,
    autoSoundEffects,
    applyVideoStyle,
    exportInterchange,
    autoZoom,
  } = createGenerateActions({
    agentEnvRef,
    createClipFromBlob,
    ensureToast,
    playhead,
    setSfxBusy,
    setVoiceStatus,
    voiceAbortRef,
  });
  const {
    nudgeClips,
    trimSelectedEdge,
    jumpToEditPoint,
    stepFrames,
    duplicateSelectedClips,
    copyClip,
    pasteClip,
  } = createEditNavigation({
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
  });
  const {
    reorderTrack,
    dragGroupFor,
    computeGroupMove,
    applyDraggedClipMove,
    markerTimes,
    beginKeyframeDrag,
    beginVolumeDrag,
    beginTrimStart,
    beginTrimEnd,
    selectTool,
    handleToolPointerDown,
    handleLanePointerDown,
    handleGestureMove,
  } = createTimelinePointer({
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
  });
  const {
    addMarkerAtPlayhead,
    changeMarker,
    deleteMarker,
    jumpToMarker,
    beginMarkerDrag,
    setRangePoint,
    clearRange,
    removeRange,
    slipSelected,
  } = createMarkerRangeActions({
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
  });
  const {
    handleTimelineDragStart,
    handleTimelineDragMove,
    handleTimelineDragEnd,
    handleTimelineDragCancel,
    moveClipToAdjacentTrack,
  } = createTimelineDnd({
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
  });
  const { buildAgentEnv } = createAgentEnv({
    addTrack,
    agentEnvRef,
    canvasRef,
    cleanFrameRef,
    clipsRef,
    createClipFromBlob,
    createSequence,
    deleteSequence,
    describeSequences,
    endHistoryTransaction,
    exportTimeline,
    getMediaNode,
    getPreviewLayers,
    isPlaying,
    lockedTrackIds,
    markersRef,
    mediaPoolRef,
    noCaptionsRef,
    normalizeClip,
    openSequence,
    pausePlayback,
    playhead,
    projectFormat,
    projectFps,
    projectName,
    proxyStatus,
    pushHistorySnapshot,
    redoLastChange,
    registerAsset,
    renameSequence,
    renderPreview,
    revokeClipResources,
    saveProject,
    seekTo,
    selectedClipId,
    selectedClipIds,
    sequencesRef,
    setClips,
    setInPoint,
    setMarkers,
    setOutPoint,
    setProjectFormat,
    setProjectFps,
    setProjectName,
    setProxiesEnabled,
    setSelectedClipId,
    setSelectedClipIds,
    sfxAssetsRef,
    speakToClip,
    speechOptions,
    togglePlayback,
    totalDuration,
    tracksRef,
    transcribeSpeech,
    undoLastChange,
    inPoint,
    outPoint,
  });
  agentEnvRef.current = buildAgentEnv();

  useEffect(() => installAgentBridge(() => agentEnvRef.current), []);

  const sidebarSections: Array<{ id: SidebarSection; label: string; shortLabel: string; hint: string }> = [
    { id: 'media', label: t('Medios'), shortLabel: 'M', hint: t('Videos, imagenes y audio del proyecto') },
    { id: 'audio', label: t('Audio'), shortLabel: 'A', hint: t('Musica, locucion y efectos de sonido') },
    { id: 'text', label: t('Texto'), shortLabel: 'T', hint: t('Plantillas de titulos y textos libres') },
    { id: 'motion', label: t('Motion'), shortLabel: t('Mo'), hint: t('Graficos animados: titulos, tercios inferiores, contadores, llamadas a la accion') },
    { id: 'captions', label: t('Subtitulos'), shortLabel: 'CC', hint: t('Subtitulos automaticos desde la voz, o escribe, importa y exporta SRT y VTT') },
    { id: 'transcript', label: t('Transcripcion'), shortLabel: t('Tx'), hint: t('Edita el video como un texto: quita palabras y muletillas') },
    { id: 'transitions', label: t('Transiciones'), shortLabel: t('Tr'), hint: t('Entradas, salidas y disolvencias') },
    { id: 'effects', label: t('Efectos'), shortLabel: t('Fx'), hint: t('Looks, efectos y capas de ajuste') },
    { id: 'ai', label: t('IA'), shortLabel: t('IA'), hint: t('Crea o edita videos con Claude, Gemini o ChatGPT: gratis con tu chat, u opcional con tu API key') },
    { id: 'projects', label: t('Proyectos'), shortLabel: 'P', hint: t('Guardados en este navegador') },
  ];
  const transcriptWords = useMemo(() => timelineWords(clips), [clips]);
  const poolUsage = new Map<string, EditorClip[]>();
  clips.forEach((clip) => {
    const key = poolKeyFor(clip);
    if (key) {
      poolUsage.set(key, [...(poolUsage.get(key) ?? []), clip]);
    }
  });
  const timelineContentWidth = Math.max(totalDuration * zoom + 400, 2400 - TIMELINE_LABEL_WIDTH);
  const timelineWidth = TIMELINE_LABEL_WIDTH + timelineContentWidth;

  return (
    <div
      ref={editorShellRef}
      data-editor-shell="true"
      className="fixed inset-0 z-40 bg-[#0b0c0f] text-white"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={handleEditorDrop}
    >
      <input ref={fileInputRef} type="file" accept="video/*,audio/*,image/*" multiple className="hidden" onChange={handleImportFiles} />
      <div role="note" className="fixed inset-x-3 bottom-3 z-[55] rounded-lg border border-amber-300/25 bg-[#1a1710]/95 px-4 py-3 text-xs leading-5 text-amber-100 shadow-xl backdrop-blur md:hidden">
        {t('El editor esta pensado para pantallas de escritorio. En el telefono puedes revisar y exportar, pero editar es mas comodo con mouse y una pantalla grande.')}
      </div>
      <ExportDialog
        open={exportDialogOpen}
        settings={exportSettings}
        onChange={setExportSettings}
        onStart={() => void exportTimeline()}
        onCover={(title) => void downloadCover(title)}
        onCancel={cancelExport}
        onClose={() => setExportDialogOpen(false)}
        projectFormat={projectFormat}
        duration={totalDuration}
        fastEngine={webCodecsExport}
        exporting={exporting}
        progress={exportProgress}
        stage={exportStage}
        result={exportResult}
        range={(() => {
          if (inPoint === null && outPoint === null) {
            return null;
          }
          const range = resolveRange(inPoint, outPoint, totalDuration, projectFps);
          return range ? { label: `${formatTime(range.start)} - ${formatTime(range.end)}`, duration: range.end - range.start } : null;
        })()}
        rangeOnly={exportRangeOnly}
        onRangeOnlyChange={setExportRangeOnly}
        onExportInterchange={(format, media) => void exportInterchange(format, media)}
      />

      <section className="flex h-full min-h-0 flex-col overflow-hidden bg-[#0b0c0f]">
        <EditorTopBar
          onBackToStudio={onBackToStudio}
          projectName={projectName}
          onProjectNameChange={setProjectName}
          projectFormat={projectFormat}
          exporting={exporting}
          savingProject={savingProject}
          onUndo={undoLastChange}
          onRedo={redoLastChange}
          onSaveProject={() => void saveProject()}
          onExport={() => {
            setExportResult(null);
            setExportDialogOpen(true);
          }}
          sidebarExpanded={sidebarExpanded}
          inspectorOpen={inspectorOpen}
          editorFullscreen={editorFullscreen}
          onToggleSidebar={() => setSidebarExpanded((value) => !value)}
          onToggleInspector={() => setInspectorOpen((value) => !value)}
          onToggleEditorFullscreen={() => void toggleEditorFullscreen()}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
        <ShortcutsDialog open={shortcutsOpen} title={t('Atajos del editor')} groups={EDITOR_SHORTCUTS} onClose={closeShortcuts} />

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-0 flex-1 overflow-hidden border-b border-white/[0.07]">
            <aside className="flex min-h-0 shrink-0 border-r border-white/[0.07] bg-[#0e1013]">
              <div className="flex w-12 flex-col items-center gap-1 border-r border-white/[0.07] bg-[#0e1013] py-2">
                {sidebarSections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    title={`${section.label}: ${section.hint}`}
                    aria-label={section.label}
                    aria-pressed={activeSidebarSection === section.id}
                    className={[
                      'flex h-9 w-9 items-center justify-center rounded-md transition-colors [&_svg]:h-[18px] [&_svg]:w-[18px]',
                      activeSidebarSection === section.id && sidebarExpanded
                        ? 'bg-white/[0.08] text-white'
                        : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200',
                    ].join(' ')}
                    onClick={() => openSidebarSection(section.id)}
                  >
                    <SidebarSectionIcon section={section.id} />
                  </button>
                ))}
                <button
                  type="button"
                  aria-label={sidebarExpanded ? t('Ocultar panel lateral') : t('Mostrar panel lateral')}
                  title={sidebarExpanded ? t('Ocultar panel lateral') : t('Mostrar panel lateral')}
                  className="mt-auto flex h-9 w-9 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.05] hover:text-zinc-200"
                  onClick={() => setSidebarExpanded((value) => !value)}
                >
                  <Icon name="panel-left" />
                </button>
              </div>

              {sidebarExpanded ? (
                <div className="flex min-h-0 w-[300px] flex-col bg-[#121418]">
                  <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-4">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] font-semibold text-white">{sidebarSections.find((section) => section.id === activeSidebarSection)?.label}</h3>
                      <p className="truncate text-[11px] text-zinc-500">{sidebarSections.find((section) => section.id === activeSidebarSection)?.hint}</p>
                    </div>
                    <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => setSidebarExpanded(false)} aria-label={t('Ocultar panel')} title={t('Ocultar panel')}>
                      <Icon name="x" className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="ui-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {activeSidebarSection === 'media' ? (
                <div className="space-y-4">
                  <StockPanel credits={[...new Set(clips.flatMap((clip) => (clip.credit ? [clip.credit] : [])))]} onNotify={ensureToast} />
                  <button
                    type="button"
                    className="flex w-full flex-col items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-4 py-5 text-center transition-colors hover:border-emerald-400/50 hover:bg-emerald-400/[0.04]"
                    onClick={() => fileInputRef.current?.click()}
                    title={t('Agrega videos, audios o imagenes de tu equipo al proyecto. Tambien puedes soltarlos aqui o en la timeline.')}
                  >
                    <Icon name="download" className="h-5 w-5 rotate-180 text-zinc-400" />
                    <span className="text-[13px] font-medium text-zinc-200">{t('Importar medios')}</span>
                    <span className="text-[11px] text-zinc-500">{t('Video, audio o imagen · o suelta archivos aqui')}</span>
                  </button>

                  {mediaPool.length === 0 ? (
                    <p className="px-1 text-xs leading-5 text-zinc-500">{t('Aun no hay medios. Importa archivos para comenzar.')}</p>
                  ) : (
                    <div className="space-y-2">
                      <p className="px-1 text-[11px] text-zinc-500">{t('Arrastra a la timeline o usa + para insertar en el playhead')}</p>
                      <div className="grid grid-cols-2 gap-2">
                      {mediaPool.map((entry) => {
                        const template = entry.template;
                        const usage = poolUsage.get(entry.key) ?? [];
                        const selected = usage.some((clip) => selectedClipIds.has(clip.id));
                        return (
                        <div
                          key={entry.key}
                          draggable
                          role="button"
                          tabIndex={0}
                          aria-label={t('{name}, {length} usos en la timeline', { name: template.name, length: usage.length })}
                          className={[
                            'group relative min-w-0 cursor-grab overflow-hidden rounded-lg border bg-[#181b20] text-left transition-colors active:cursor-grabbing',
                            selected ? 'border-emerald-400/50' : 'border-white/[0.07] hover:border-white/20',
                          ].join(' ')}
                          onClick={() => {
                            const first = usage[0];
                            if (first) {
                              setSelectedClipId(first.id);
                              seekTo(first.startTime);
                            }
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              insertPoolEntryAtPlayhead(entry);
                            }
                          }}
                          onDragStart={(event) => {
                            draggedLibraryClipIdRef.current = template.id;
                            event.dataTransfer.effectAllowed = 'copy';
                            event.dataTransfer.setData('text/plain', template.id);
                          }}
                          onDragEnd={() => {
                            draggedLibraryClipIdRef.current = null;
                            clearDropIndicator();
                          }}
                        >
                          <div className="relative aspect-video overflow-hidden bg-black">
                            {template.kind === 'image' && template.url ? (
                              <img src={template.url} alt="" className="h-full w-full object-cover" draggable={false} />
                            ) : template.kind === 'video' && template.url ? (
                              <video src={`${template.url}#t=0.5`} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full items-center justify-center bg-gradient-to-br from-teal-900/40 to-zinc-900 text-zinc-400">
                                <Icon name="volume" className="h-6 w-6" />
                              </div>
                            )}
                            <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10px] text-zinc-200">{clipDuration(template).toFixed(1)}s</span>
                            <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <button type="button" className="flex h-6 w-6 items-center justify-center rounded bg-black/75 text-sm text-white hover:bg-emerald-500 hover:text-black" title={t('Insertar en el playhead')} aria-label={t('Insertar {name} en el playhead', { name: template.name })} onClick={(event) => { event.stopPropagation(); insertPoolEntryAtPlayhead(entry); }}>+</button>
                              {usage.length === 0 ? (
                                <button type="button" className="flex h-6 w-6 items-center justify-center rounded bg-black/75 text-white hover:bg-rose-500" title={t('Quitar del proyecto')} aria-label={t('Quitar {name} del proyecto', { name: template.name })} onClick={(event) => { event.stopPropagation(); removePoolEntry(entry); }}><Icon name="x" className="h-3 w-3" /></button>
                              ) : null}
                            </div>
                          </div>
                          <div className="min-w-0 px-2 py-1.5">
                            <strong className="block truncate text-xs font-medium text-zinc-100" title={template.name}>{template.name}</strong>
                            <span className="block truncate text-[11px] text-zinc-500">{usage.length === 0 ? t('Sin usar') : usage.length === 1 ? t('1 clip en timeline') : t('{length} clips en timeline', { length: usage.length })}</span>
                          </div>
                        </div>
                        );
                      })}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {activeSidebarSection === 'audio' ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
                    <p className="text-sm font-semibold text-white">{t('Audio del proyecto')}</p>
                    <p className="mt-1 text-xs text-slate-500">{t('Importa musica, fx o voz y ubicalos en A1, A2 o A3.')}</p>
                    <button type="button" className="mt-4 rounded-md border border-white/10 px-3 py-1.5 text-[13px] text-slate-200" onClick={() => fileInputRef.current?.click()} title={t('Agrega musica, locucion o efectos de sonido')}>{t('Importar audio')}</button>
                  </div>
                  <VoiceoverPanel status={voiceStatus} onGenerate={(text, speed, voice) => void generateVoiceover(text, speed, voice)} onCancel={() => voiceAbortRef.current?.abort()} />
                  <SfxPanel busy={sfxBusy} onAdd={(sound) => void addSoundEffect(sound)} onAuto={(density) => void autoSoundEffects(density)} />
                  <div className="grid gap-3">
                    {clips.filter((clip) => clip.kind === 'audio').map((clip) => (
                      <button key={clip.id} type="button" className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4 text-left text-sm text-slate-300" onClick={() => setSelectedClipId(clip.id)} title={t('Seleccionar este clip de audio en la timeline')}>
                        <strong className="block text-white">{clip.name}</strong>
                        <span className="mt-1 block text-xs text-slate-500">{getTrackDefinition(clip.trackId).label} · {Math.round(clip.volume * 100)}%</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeSidebarSection === 'text' ? (
                <TextPanel
                  draft={textDraft}
                  onDraftChange={setTextDraft}
                  onAdd={addTextClip}
                  clips={clips.filter((clip) => clip.kind === 'text' && !clip.caption)}
                  selectedId={selectedClipId}
                  onSelect={(clip) => {
                    setSelectedClipId(clip.id);
                    seekTo(clip.startTime);
                  }}
                />
              ) : null}

              {activeSidebarSection === 'motion' ? (
                <div className="mb-4 space-y-4">
                  <StylesPanel onApply={(styleId) => void applyVideoStyle(styleId)} disabled={clips.length === 0} />
                  <StickersPanel onAdd={(code) => void addNotoSticker(code)} onImport={(file) => void importLottieFile(file)} busy={stickerBusy} />
                </div>
              ) : null}
              {activeSidebarSection === 'motion' ? (
                <MotionPanel
                  format={projectFormat}
                  onAdd={addMotionClip}
                  onScene3D={addScene3DClip}
                  onReelKit={addReelKit}
                  clips={clips.filter((clip) => clip.kind === 'motion')}
                  selectedId={selectedClipId}
                  onSelect={(clip) => {
                    setSelectedClipId(clip.id);
                    seekTo(clip.startTime);
                  }}
                />
              ) : null}

              {activeSidebarSection === 'projects' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-white">{t('Proyectos locales')}</p>
                    <span className="rounded-full border border-white/10 bg-white/[0.02] px-3 py-1 text-xs text-slate-400">{projects.length}</span>
                  </div>
                  <input
                    ref={projectFileInputRef}
                    type="file"
                    accept=".srproj,application/x-tar"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        void importProjectFile(file);
                      }
                      event.target.value = '';
                    }}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className="ui-btn" onClick={() => void exportProjectFile()} disabled={savingProject || clips.length === 0} title={t('Descarga el proyecto con todos sus medios para abrirlo en otro equipo')}>
                      <Icon name="download" />
                      {t('Exportar .srproj')}
                    </button>
                    <button type="button" className="ui-btn" onClick={() => projectFileInputRef.current?.click()} disabled={savingProject} title={t('Abre un proyecto exportado desde otro navegador o equipo')}>
                      <Icon name="upload" />
                      {t('Importar')}
                    </button>
                  </div>
                  <p className="ui-hint">{t('Todo se guarda en este navegador. Exporta un archivo .srproj como respaldo o para moverlo a otro equipo. El borrador se guarda solo mientras trabajas.')}</p>
                  {projects.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-white/10 bg-slate-950/25 px-4 py-8 text-sm text-slate-400">{t('Aun no hay proyectos guardados en este navegador.')}</div>
                  ) : (
                    projects.map((project) => (
                      <article key={project.id} className={[ 'rounded-lg border bg-white/[0.02] p-4 text-sm text-slate-300', isDraftProject(project) ? 'border-sky-300/35' : 'border-white/[0.07]' ].join(' ')}>
                        <strong className="block text-white">{project.name}</strong>
                        {isDraftProject(project) ? <span className="mt-1 inline-block rounded-full border border-sky-300/25 bg-sky-400/10 px-2 py-1 text-[10px] uppercase tracking-[0.08em] text-sky-100">{t('Borrador recuperable')}</span> : null}
                        <p className="mt-2 text-xs text-slate-500">{new Date(project.updatedAt).toLocaleString()}</p>
                        <p className="mt-1 text-xs text-slate-500">{formatSeconds(project.duration)} · {project.format ?? '16:9'}</p>
                        <div className="mt-4 flex gap-2">
                          <button type="button" className="rounded-md border border-emerald-300/20 bg-emerald-400/10 px-2.5 py-1.5 text-xs text-emerald-100" onClick={() => void loadProject(project.id)} title={t('Abre este proyecto y reemplaza la timeline actual')}>{t('Cargar')}</button>
                          <button type="button" className="rounded-md border border-orange-300/20 px-2.5 py-1.5 text-xs text-orange-200" onClick={() => void deleteProject(project.id)} title={t('Borra este proyecto del navegador')}>{t('Eliminar')}</button>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              ) : null}

              {activeSidebarSection === 'captions' ? (
                <CaptionsPanel
                  draft={captionDraft}
                  onDraftChange={setCaptionDraft}
                  onAdd={addCaptionClip}
                  captions={clips.filter((clip) => clip.kind === 'text' && clip.caption).sort(sortClips)}
                  selected={selectedClip}
                  onSelect={(clip) => {
                    setSelectedClipId(clip.id);
                    seekTo(clip.startTime);
                  }}
                  onImport={(file) => void importSubtitles(file)}
                  onExport={exportSubtitles}
                  onApplyStyleToAll={applyCaptionStyleToAll}
                  autoCaptions={
                    <AutoCaptionsBox
                      options={speechOptions}
                      onOptionsChange={setSpeechOptions}
                      job={speechJob}
                      hasTranscript={transcriptWords.length > 0}
                      hasAutoCaptions={clips.some(isAutoCaption)}
                      onRun={() => void addAutoCaptions()}
                      onCancel={() => speechJob?.controller.abort()}
                    />
                  }
                />
              ) : null}

              {activeSidebarSection === 'ai' ? (
                <AiPanel
                  getState={() => agentEnvRef.current?.getState() ?? null}
                  notify={ensureToast}
                  pointer={aiPointer}
                  onPickRegion={() => setPickingRegion(true)}
                  onClearRegion={() => setAiRegion(null)}
                />
              ) : null}

              {activeSidebarSection === 'transcript' ? (
                <TranscriptPanel
                  words={transcriptWords}
                  playhead={playhead}
                  options={speechOptions}
                  onOptionsChange={setSpeechOptions}
                  job={speechJob}
                  onTranscribe={() => void transcribeSpeech(selectedClip).catch(() => undefined)}
                  onCancel={() => speechJob?.controller.abort()}
                  onSeek={seekTo}
                  onRemove={(words) => removeTranscriptWords(words)}
                  onRemoveFillers={removeFillerWords}
                  onCopied={() => ensureToast(t('Texto de la transcripcion copiado.'))}
                />
              ) : null}

              {activeSidebarSection === 'transitions' ? (
                <TransitionsPanel
                  selected={selectedClip}
                  onApply={(side, value) => selectedClip && applyClipTransition(selectedClip, side, value)}
                  onDissolveTrack={applyDissolveToTrack}
                />
              ) : null}

              {activeSidebarSection === 'effects' ? (
                <>
                  <EffectsPanel selected={selectedClip} onUpdate={(patch) => selectedClip && updateClip(selectedClip.id, patch)} onToggleReverse={() => selectedClip && toggleClipReverse(selectedClip)} onAddAdjustmentLayer={addAdjustmentLayer} onAddEffect={addEffectToSelected} />
                  <div className="mt-4 border-t border-white/10 pt-3">
                    <button type="button" className="ui-btn w-full justify-between" aria-expanded={scopesOpen} onClick={() => setScopesOpen((open) => !open)} title={t('Forma de onda, vectorscopio e histograma del cuadro actual, para corregir color con precision')}>
                      {t('Scopes de color')}
                      <span aria-hidden="true">{scopesOpen ? '▾' : '▸'}</span>
                    </button>
                    {scopesOpen ? <div className="mt-3"><ScopesPanel source={canvasRef} /></div> : null}
                  </div>
                </>
              ) : null}

                  </div>
                </div>
              ) : null}

            </aside>

            <section className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[#0b0c0f]">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col p-3 xl:p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-0.5">
                    <button type="button" title={t('Ir al inicio (Home)')} aria-label={t('Ir al inicio')} className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => seekTo(0)}><ToolbarIcon name="rewind" /></button>
                    <button type="button" title={t('Fotograma anterior (←)')} aria-label={t('Fotograma anterior')} className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => stepFrames(-1)}><ToolbarIcon name="rewind-small" /></button>
                    <button type="button" title={isPlaying ? t('Pausar (Espacio)') : t('Reproducir (Espacio)')} aria-label={isPlaying ? t('Pausar') : t('Reproducir')} className="ui-btn ui-icon-btn ui-btn-primary mx-0.5" onClick={togglePlayback}><ToolbarIcon name={isPlaying ? 'pause' : 'play'} /></button>
                    <button type="button" title={t('Fotograma siguiente (→)')} aria-label={t('Fotograma siguiente')} className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => stepFrames(1)}><ToolbarIcon name="forward-small" /></button>
                    <span className="ml-2 font-mono text-xs tabular-nums text-zinc-300" data-testid="transport-timecode"><PlayheadTimecode playhead={playhead} format={formatTime} /><span className="text-zinc-600"> / {formatTime(totalDuration)}</span></span>
                    {isPlaying && playbackRate !== 1 ? (
                      <span className="ui-badge ml-2 bg-sky-400/15 font-mono text-sky-100" title={t('J/K/L: atras, pausa, adelante. Pulsa J o L de nuevo para ir mas rapido.')} data-testid="shuttle-rate">
                        {playbackRate < 0 ? '◀ ' : ''}{Math.abs(playbackRate)}x{playbackRate > 0 ? ' ▶' : ''}
                      </span>
                    ) : null}
                  </div>

                  <div className="ml-auto flex items-center gap-2">
                    <div className="ui-segmented" role="radiogroup" aria-label={t('Formato del proyecto')}>
                      {EDITOR_FORMAT_OPTIONS.map((option) => (
                        <button key={option.value} type="button" role="radio" aria-checked={projectFormat === option.value} className="ui-segment" data-active={projectFormat === option.value} onClick={() => setProjectFormat(option.value)} title={option.hint}>{option.label}</button>
                      ))}
                    </div>
                    <div className="ui-divider" />
                    <button
                      type="button"
                      title={t('Proxies: la vista previa usa copias livianas de los videos 4K, 1440p y 60 fps para moverse fluida. La exportacion siempre usa el original.{v0}{v1}', { v0: proxySummary.ready ? ` ${proxySummary.ready} listo(s).` : '', v1: proxySummary.failed ? t(' Este navegador no pudo crear algunos.') : '' })}
                      aria-pressed={useProxies}
                      data-testid="proxy-toggle"
                      className="ui-btn ui-btn-ghost px-2 text-[11px] font-semibold tracking-wide"
                      data-active={useProxies}
                      onClick={() => setProxiesEnabled(!useProxies)}
                    >
                      {proxySummary.progress !== null ? t('Proxy {v0}%', { v0: Math.round(proxySummary.progress * 100) }) : t('Proxy')}
                    </button>
                    <button type="button" title={t('Guias y zonas seguras')} aria-pressed={showSafeAreas} className="ui-btn ui-btn-ghost ui-icon-btn" data-active={showSafeAreas} onClick={toggleSafeAreas}><Icon name="grid" /></button>
                    <button type="button" title={t('Monitor en segunda pantalla')} aria-pressed={externalPreviewOpen} className="ui-btn ui-btn-ghost ui-icon-btn" data-active={externalPreviewOpen} onClick={toggleExternalPreview}><Icon name="external" /></button>
                    <button type="button" title={previewFullscreen ? t('Salir de pantalla completa') : t('Preview a pantalla completa')} className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => void togglePreviewFullscreen()}><Icon name="maximize" /></button>
                  </div>
                </div>

                <div ref={previewShellRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-white/[0.07] bg-black">
                  <div
                    className="relative flex h-full w-full items-center justify-center overflow-hidden"
                  >
              <RegionPicker
                canvasRef={canvasRef}
                region={activeSidebarSection === 'ai' || pickingRegion ? aiRegion?.region ?? null : null}
                picking={pickingRegion}
                onPick={(region) => {
                  setAiRegion({ region, time: playhead.get() });
                  setPickingRegion(false);
                  ensureToast(t('Zona marcada. Escribe tu pedido en el panel de IA.'));
                }}
                onCancel={() => setPickingRegion(false)}
              />
              <canvas
                ref={canvasRef}
                aria-label={t('Previsualizacion del proyecto de video')}
                className="block max-h-full max-w-full cursor-crosshair bg-slate-950 object-contain"
                style={{ aspectRatio: previewAspectRatio }}
                onPointerDown={(event) => {
                  const point = getCanvasPoint(event);
                  if (!point) {
                    return;
                  }

                   const targetClip = pickVisualClipAtPoint(point);
                  if (!targetClip) {
                    setSelectedClipId(null);
                    return;
                  }

                   const bounds = getVisualClipBounds(targetClip);
                   if (!bounds) {
                     return;
                   }

                   if (isTrackLocked(targetClip.trackId)) {
                     ensureToast(t('La pista esta bloqueada. Desbloqueala para editar el preview.'));
                     return;
                   }

                  beginHistoryTransaction(clips);
                  setSelectedClipId(targetClip.id);
                   const handleSize = 18;
                   const center = getBoundsCenter(bounds);
                   const rotationHandle = { x: center.x, y: bounds.boxY - 28 };
                   const inRotationHandle = Math.hypot(point.x - rotationHandle.x, point.y - rotationHandle.y) <= handleSize;
                   const inResizeHandle =
                    point.x >= bounds.boxX + bounds.boxWidth - handleSize &&
                    point.x <= bounds.boxX + bounds.boxWidth + 6 &&
                    point.y >= bounds.boxY + bounds.boxHeight - handleSize &&
                    point.y <= bounds.boxY + bounds.boxHeight + 6;

                   if (inResizeHandle) {
                     previewDragRef.current = {
                      mode: 'scale',
                      clipId: targetClip.id,
                      startDistance: Math.max(1, Math.hypot(point.x - center.x, point.y - center.y)),
                      startScale: targetClip.scale ?? 1,
                    };
                     return;
                   }

                   if (inRotationHandle) {
                     previewDragRef.current = {
                       mode: 'rotate',
                       clipId: targetClip.id,
                       startAngle: Math.atan2(point.y - center.y, point.x - center.x) * (180 / Math.PI),
                       startRotation: targetClip.rotation ?? 0,
                     };
                     return;
                   }

                  previewDragRef.current = {
                    mode: 'move',
                    clipId: targetClip.id,
                    offsetX: point.x - (bounds.boxX + bounds.boxWidth / 2),
                    offsetY: point.y - (bounds.boxY + bounds.boxHeight / 2),
                  };
                }}
              />
                  </div>
                </div>

              </div>

              <aside className={[ 'flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden bg-[#121418] transition-all duration-200', inspectorOpen ? 'w-[300px] border-l border-white/[0.07] p-3 xl:w-[320px] xl:p-4' : 'w-12 border-l border-white/[0.07] px-1.5 py-2' ].join(' ')}>
                {inspectorOpen ? (
                  <>
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-[13px] font-semibold text-white">{t('Inspector')}</h3>
                        <p className="truncate text-[11px] text-zinc-500">{selectedClip ? t('Propiedades del clip') : t('Sin seleccion')}</p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button type="button" title={t('Cerrar inspector')} className="rounded-md border border-white/10 p-1.5 text-xs text-slate-200" onClick={() => setInspectorOpen(false)}><ToolbarIcon name="close" /></button>
                      </div>
                    </div>

                    {selectedClip ? (
                      <div className="ui-scroll mt-3 min-h-0 min-w-0 flex-1 overflow-y-auto pr-1">
                        <ClipInspector
                          key={selectedClip.id}
                          clip={selectedClip}
                          format={projectFormat}
                          tracks={tracks}
                          currentTime={currentTime}
                          onUpdate={(patch, options) => updateClip(selectedClip.id, patch, options)}
                          onBeginEdit={() => beginHistoryTransaction(clips)}
                          onEndEdit={endHistoryTransaction}
                          onSeek={seekTo}
                          onSplit={() => splitClip(selectedClip.id)}
                          onFreeze={(seconds) => void freezeFrame(selectedClip.id, seconds)}
                          onAutoZoom={(strength) => void autoZoom(selectedClip.id, strength)}
                          onCopy={() => copyClip(selectedClip.id)}
                          onDuplicate={duplicateSelectedClips}
                          onDelete={() => deleteClip(selectedClip.id)}
                          onNudge={(frames) => nudgeClips(frames, selectedClip.id)}
                          onTrimEdge={(edge, time) => trimSelectedEdge(selectedClip.id, edge, time)}
                          onSlip={slipSelected}
                          onTransition={(side, value) => applyClipTransition(selectedClip, side, value)}
                          onToggleReverse={() => toggleClipReverse(selectedClip)}
                          fps={projectFps}
                          onNotify={ensureToast}
                          onNormalize={isMediaClip(selectedClip) ? (target) => void normalizeClip(selectedClip, target) : undefined}
                          onDenoise={(selectedClip.kind === 'video' || selectedClip.kind === 'audio') && selectedClip.blob ? () => void denoiseClip(selectedClip.id) : undefined}
                          overlapIn={(() => {
                            const outgoing = overlapBefore(clips, selectedClip);
                            return outgoing ? { type: selectedClip.transitionIn?.type ?? 'dissolve', duration: clipEnd(outgoing) - selectedClip.startTime } : null;
                          })()}
                          overlapOut={(() => {
                            const incoming = overlapAfter(clips, selectedClip);
                            return incoming ? { type: incoming.transitionIn?.type ?? 'dissolve', duration: clipEnd(selectedClip) - incoming.startTime } : null;
                          })()}
                        />
                      </div>
                    ) : (
                      <div className="mt-5 rounded-lg border border-dashed border-white/12 bg-slate-950/20 px-4 py-10 text-sm text-slate-400">
                        {t('Selecciona un clip en la timeline para editar su pista, trim, volumen, mute o texto.')}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex h-full flex-col items-center gap-3">
                    <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => setInspectorOpen(true)} title={t('Mostrar inspector')} aria-label={t('Mostrar inspector')}>
                      <Icon name="panel-right" />
                    </button>
                    {selectedClip ? <span className="-rotate-180 text-[10px] uppercase tracking-[0.08em] text-slate-500 [writing-mode:vertical-rl]">{selectedClip.kind}</span> : null}
                  </div>
                )}
              </aside>
            </section>
          </div>

        <div
          className="group h-2 shrink-0 cursor-ns-resize border-t border-white/[0.07] bg-[#0e1013] hover:bg-sky-400/10"
          onPointerDown={startTimelineResize}
          title={t('Arrastra para cambiar la altura de la timeline')}
        >
          <div className="mx-auto mt-[3px] h-px w-28 rounded-full bg-white/12 group-hover:bg-sky-300/50" />
        </div>

        <section
          className="shrink-0 overflow-hidden border-t border-white/[0.07] bg-[#0e1013] transition-[height] duration-150"
          style={{ height: timelineCollapsed ? 44 : timelineHeight }}
        >
          {!timelineCollapsed ? (
            <SequenceTabs
              sequences={sequences.map((sequence) => ({
                id: sequence.id,
                name: sequence.name,
                active: !sequence.data,
                format: sequence.data?.format ?? projectFormat,
                duration: sequence.data ? sequenceEnd(sequence.data.clips) : totalDuration,
              }))}
              onOpen={(id) => openSequenceFrom(sequencesRef.current, id)}
              onCreate={(mode) => createSequence(mode)}
              onRename={(id, name) => renameSequence(id, name)}
              onDelete={(id) => deleteSequence(id)}
            />
          ) : null}
          {!timelineCollapsed ? <div className="ui-scroll flex h-11 items-center gap-2 overflow-x-auto border-b border-white/[0.07] px-3">
            <h3 className="mr-1 shrink-0 text-[13px] font-semibold text-white">{t('Timeline')}</h3>
            <label className="sr-only" htmlFor="timeline-time-input">{t('Ir a tiempo')}</label>
            <input
              id="timeline-time-input"
              type="text"
              value={timelineTimeInput}
              onChange={(event) => setTimelineTimeInput(event.target.value)}
              onBlur={commitTimelineTimeInput}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  commitTimelineTimeInput();
                }
              }}
              title={t('Ir a: 00:00:12:15, 12.5 s, 1:02 o 45f. Enter para saltar.')}
              className="ui-input h-7 w-28 shrink-0 font-mono text-xs"
            />
            {selectedClipIds.size > 1 ? <span className="ui-badge shrink-0 bg-emerald-400/10 text-emerald-200">{selectedClipIds.size} {t('seleccionados')}</span> : null}
            <div className="ui-divider" />
            <div className="ui-segmented shrink-0" role="radiogroup" aria-label={t('Herramienta de la timeline')}>
              {TIMELINE_TOOLS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  role="radio"
                  aria-checked={timelineTool === tool.id}
                  title={`${tool.label} (${tool.key}): ${tool.hint}`}
                  aria-label={t('Herramienta {v0}', { v0: tool.label.toLowerCase() })}
                  className="ui-segment px-1.5"
                  data-active={timelineTool === tool.id}
                  onClick={() => selectTool(tool.id)}
                >
                  {tool.id === 'select' || tool.id === 'hand' ? <ToolbarIcon name={tool.id} /> : tool.id === 'blade' ? <ToolbarIcon name="cut" /> : <span className="font-mono text-[10px] font-semibold">{tool.key}</span>}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button type="button" title={t('Cortar en playhead (S)')} aria-label={t('Cortar')} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && splitClip(selectedClip.id)} disabled={!selectedClip}><ToolbarIcon name="cut" /></button>
              <button type="button" title={t('Copiar (Ctrl/Cmd + C)')} aria-label={t('Copiar')} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && copyClip(selectedClip.id)} disabled={!selectedClip}><ToolbarIcon name="copy" /></button>
              <button type="button" title={t('Pegar (Ctrl/Cmd + V)')} aria-label={t('Pegar')} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={pasteClip}><ToolbarIcon name="paste" /></button>
              <button type="button" title={t('Duplicar seleccion')} aria-label={t('Duplicar')} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={duplicateSelectedClips} disabled={!selectedClip}><ToolbarIcon name="duplicate" /></button>
              <button type="button" title={t('Congelar el cuadro del playhead 2 s (Shift + F)')} aria-label={t('Congelar cuadro')} className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" onClick={() => selectedClip && void freezeFrame(selectedClip.id)} disabled={!selectedClip || selectedClip.kind !== 'video'}>{t('FRZ')}</button>
              <button type="button" title={t('Reversa del clip')} aria-label={t('Reversa')} aria-pressed={Boolean(selectedClip?.reversed)} className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" data-active={Boolean(selectedClip?.reversed)} onClick={() => selectedClip && toggleClipReverse(selectedClip)} disabled={!selectedClip || !isMediaClip(selectedClip)}>{t('REV')}</button>
              <button type="button" title={t('Mover a pista superior')} aria-label={t('Mover a pista superior')} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && moveClipToAdjacentTrack(selectedClip.id, -1)} disabled={!selectedClip}><ToolbarIcon name="up" /></button>
              <button type="button" title={t('Mover a pista inferior')} aria-label={t('Mover a pista inferior')} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && moveClipToAdjacentTrack(selectedClip.id, 1)} disabled={!selectedClip}><ToolbarIcon name="down" /></button>
            </div>
            <div className="ui-divider" />
            <div className="ui-segmented shrink-0" role="radiogroup" aria-label={t('Modo de edicion')}>
              <button type="button" role="radio" aria-checked={editMode === 'free'} className="ui-segment px-2 text-[11px]" data-active={editMode === 'free'} onClick={() => changeEditMode('free')} title={t('Libre: el clip queda donde lo sueltas. Superponer en la misma pista crea una transicion.')}>{t('Libre')}</button>
              <button type="button" role="radio" aria-checked={editMode === 'ripple'} className="ui-segment px-2 text-[11px]" data-active={editMode === 'ripple'} onClick={() => changeEditMode('ripple')} title={t('Ripple: insertar empuja a los demas y mover no deja huecos.')}>{t('Ripple')}</button>
            </div>
            <button type="button" title={snapEnabled ? t('Iman activado (N)') : t('Iman desactivado (N)')} aria-label={t('Alternar iman')} aria-pressed={snapEnabled} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" data-active={snapEnabled} onClick={toggleSnap}><ToolbarIcon name="snap" /></button>
            <button type="button" title={t('Borrar y cerrar hueco (Shift + Supr)')} aria-label={t('Borrar y cerrar hueco')} className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" onClick={() => deleteSelectedClips(true)} disabled={!selectedClip}>{t('Ripple ⌫')}</button>
            <div className="ui-divider" />
            <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label={t('Entrada, salida y marcadores')}>
              <button type="button" title={t('Marcar entrada en el playhead (I). Alt + I la quita.')} aria-label={t('Marcar entrada')} className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 font-mono text-[11px]" data-active={inPoint !== null} onClick={() => setRangePoint('in', playhead.get())}>I</button>
              <button type="button" title={t('Marcar salida en el playhead (O). Alt + O la quita.')} aria-label={t('Marcar salida')} className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 font-mono text-[11px]" data-active={outPoint !== null} onClick={() => setRangePoint('out', playhead.get())}>O</button>
              {inPoint !== null || outPoint !== null ? (
                <>
                  <button type="button" title={t('Levantar el rango: borra lo que hay entre I y O y deja el hueco (;)')} aria-label={t('Levantar rango')} className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={() => removeRange(false)}>{t('Levantar')}</button>
                  <button type="button" title={t('Extraer el rango: borra lo que hay entre I y O y cierra el hueco (\')')} aria-label={t('Extraer rango')} className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={() => removeRange(true)}>{t('Extraer')}</button>
                  <button type="button" title={t('Quitar entrada y salida (Alt + X)')} aria-label={t('Quitar rango')} className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={clearRange}>×</button>
                </>
              ) : null}
              <button type="button" title={t('Agregar marcador en el playhead (M). Shift + ↑/↓ salta entre marcadores.')} aria-label={t('Agregar marcador')} className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={addMarkerAtPlayhead}>◆ M</button>
            </div>
            <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-500" htmlFor="editor-fps" title={t('Fotogramas por segundo del proyecto: los clips se alinean a estos fotogramas')}>
              <select id="editor-fps" title={t('Fotogramas por segundo del proyecto')} className="ui-select h-7 px-1.5 text-[11px]" value={projectFps} onChange={(event) => setProjectFps(normalizeFps(Number(event.target.value)))}>
                {PROJECT_FPS_OPTIONS.map((fps) => (
                  <option key={fps} value={fps}>{fps} {t('fps')}</option>
                ))}
              </select>
            </label>
            <AudioOutputSelect getContext={() => audioContextRef.current} notify={ensureToast} />
            <label className="flex shrink-0 items-center gap-2 text-[11px] text-zinc-500" htmlFor="editor-zoom">
              {t('Zoom')}
              <input id="editor-zoom" type="range" min="0" max="100" step="0.5" value={sliderFromZoom(zoom)} onChange={(event) => setZoomAroundPlayhead(zoomFromSlider(Number(event.target.value)))} className="ui-range w-24" title={t('Zoom de la timeline (Ctrl/Cmd + + / -)')} />
            </label>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" title={t('Ajustar la timeline a la ventana')} onClick={fitTimelineToWindow}>{t('Ajustar')}</button>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <span className="mr-1 text-[11px] text-zinc-500">{t('Pista')}</span>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => addTrack('video')} title={t('Agrega una pista de video')}>{t('+ Video')}</button>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => addTrack('audio')} title={t('Agrega una pista de audio')}>{t('+ Audio')}</button>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => addTrack('overlay')} title={t('Agrega una pista superior para textos, logos, imagenes o capas de ajuste')}>{t('+ Overlay')}</button>
              <div className="ui-divider mx-1" />
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setTimelineCollapsed(true)} title={t('Colapsar timeline')}>{t('Colapsar')}</button>
            </div>
          </div> : <div className="flex h-11 items-center justify-between border-b border-white/[0.07] px-3"><h3 className="text-[13px] font-semibold text-white">{t('Timeline')}</h3><button type="button" className="ui-btn ui-btn-sm" onClick={() => setTimelineCollapsed(false)} title={t('Muestra la timeline completa')}>{t('Expandir')}</button></div>}

          <div ref={timelineScrollRef} className={['ui-scroll select-none overflow-auto px-3 pb-2', timelineCollapsed ? 'h-[calc(100%-2.75rem)]' : 'h-[calc(100%-4.75rem)]'].join(' ')}>
            <div ref={timelineContentRef} className={['relative', timelineCollapsed ? 'min-h-[48px]' : 'min-h-[420px]'].join(' ')} style={{ width: timelineWidth }}>
              <TimelineRuler
                rulerRef={timelineRulerRef}
                contentWidth={timelineContentWidth}
                zoom={zoom}
                totalDuration={totalDuration}
                minorStep={rulerMinorStep}
                majorStep={rulerMajorStep}
                playhead={playhead}
                isScrubbing={isTimelineScrubbing}
                hoverTime={timelineHoverTime}
                formatTime={formatTime}
                formatTick={(time) => formatTimelineTime(time, totalDuration)}
                markers={markers}
                inPoint={inPoint}
                outPoint={outPoint}
                onPointerDown={(event) => {
                  timelineScrubRef.current = true;
                  setIsTimelineScrubbing(true);
                  seekFromRulerClientX(event.clientX);
                }}
                onPointerMove={(event) => setTimelineHoverTime(getTimeFromRulerClientX(event.clientX))}
                onPointerLeave={() => setTimelineHoverTime(null)}
                onPlayheadPointerDown={(event) => {
                  event.stopPropagation();
                  timelineScrubRef.current = true;
                  setIsTimelineScrubbing(true);
                  seekFromRulerClientX(event.clientX);
                }}
                onMarkerPointerDown={beginMarkerDrag}
                onMarkerEdit={(marker, anchor) => {
                  const top = anchor.bottom + 230 > window.innerHeight ? Math.max(8, anchor.top - 230) : anchor.bottom + 4;
                  setMarkerPopover({ id: marker.id, left: Math.min(Math.max(8, anchor.left - 20), window.innerWidth - 250), top });
                }}
              />

              <PlayheadLine playhead={playhead} zoom={zoom} />
              {inPoint !== null || outPoint !== null ? (
                <div
                  className="pointer-events-none absolute bottom-0 top-10 z-0 border-x border-sky-300/40 bg-sky-400/[0.04]"
                  style={{ left: TIMELINE_LABEL_WIDTH + (inPoint ?? 0) * zoom, width: Math.max(0, (outPoint ?? Math.max(totalDuration, inPoint ?? 0)) - (inPoint ?? 0)) * zoom }}
                />
              ) : null}
              {markers.map((marker) => (
                <div key={`guide-${marker.id}`} className="pointer-events-none absolute bottom-0 top-10 z-0 w-px bg-white/10" style={{ left: TIMELINE_LABEL_WIDTH + marker.time * zoom }} />
              ))}
              {marqueeBox ? (
                <div
                  className="pointer-events-none absolute z-40 rounded-sm border border-sky-300/80 bg-sky-400/10"
                  style={marqueeBox}
                  data-testid="marquee"
                />
              ) : null}
              {snapGuideTime !== null ? (
                <div className="pointer-events-none absolute top-0 z-20 h-full w-px bg-emerald-300 shadow-[0_0_18px_rgba(110,231,183,0.95)]" style={{ left: TIMELINE_LABEL_WIDTH + snapGuideTime * zoom }}>
                  <span className="absolute -left-6 top-2 rounded-full border border-emerald-300/40 bg-emerald-400/20 px-2 py-1 text-[10px] font-medium text-emerald-50 shadow-lg">
                    {t('Snap')}
                  </span>
                </div>
              ) : null}

              {!timelineCollapsed ? <DndContext
                sensors={sensors}
                collisionDetection={collisionDetection}
                onDragStart={handleTimelineDragStart}
                onDragMove={handleTimelineDragMove}
                onDragEnd={handleTimelineDragEnd}
                onDragCancel={handleTimelineDragCancel}
              >
                <div className="space-y-px">
                  {tracks.map((track) => {
                    const laneClips = clips.filter((clip) => clip.trackId === track.id).sort((a, b) => a.startTime - b.startTime);
                    const isTrackCollapsed = collapsedTrackIds.has(track.id);

                    return (
                      <TimelineTrackRow
                        key={track.id}
                        track={track}
                        laneClips={laneClips}
                        isTrackCollapsed={isTrackCollapsed}
                        isTrackReorderTarget={trackDropTargetId === track.id}
                        isLaneDropTarget={dropIndicator?.trackId === track.id}
                        laneRefSetter={(element) => { laneRefs.current[track.id] = element; }}
                        selectedClipIds={selectedClipIds}
                        activeClipDragId={activeTimelineDrag?.type === 'clip' ? activeTimelineDrag.clipId : null}
                        clipWaveforms={clipWaveforms}
                        openTrackControl={openTrackControl}
                        zoom={zoom}
                        getTrackVolume={getTrackVolume}
                        getTrackPan={getTrackPan}
                        formatPan={formatPan}
                        toggleTrackCollapsed={toggleTrackCollapsed}
                        removeTrack={removeTrack}
                        setOpenTrackControl={setOpenTrackControl}
                        updateTrackVolume={updateTrackVolume}
                        updateTrackPan={updateTrackPan}
                        getTrackDucking={(trackId) => trackDucking[trackId] ?? null}
                        updateTrackDucking={updateTrackDucking}
                        toggleTrackMuted={toggleTrackMuted}
                        toggleTrackSolo={toggleTrackSolo}
                        toggleTrackLocked={toggleTrackLocked}
                        isTrackMuted={isTrackMuted}
                        isTrackSolo={isTrackSolo}
                        isTrackLocked={isTrackLocked}
                        seekTo={seekTo}
                        setSelectedClipId={selectClip}
                        onBeginTrimStart={beginTrimStart}
                        onBeginTrimEnd={beginTrimEnd}
                        dropIndicator={dropIndicator}
                        clearDropIndicator={clearDropIndicator}
                        draggedLibraryClipIdRef={draggedLibraryClipIdRef}
                        resolveLibraryClip={findLibraryClip}
                        getCompatibleTrackIds={getCompatibleTrackIds}
                        updateLibraryDropIndicator={updateLibraryDropIndicator}
                        insertLibraryClipIntoTrack={insertLibraryClipIntoTrack}
                        fps={projectFps}
                        onTransitionType={(incomingId, type) => {
                          const incoming = clips.find((clip) => clip.id === incomingId);
                          if (incoming) {
                            applyClipTransition(incoming, 'transitionIn', { type, duration: 0 });
                          }
                        }}
                        onTransitionRemove={(incomingId) => {
                          const incoming = clips.find((clip) => clip.id === incomingId);
                          if (incoming) {
                            applyClipTransition(incoming, 'transitionIn', undefined);
                          }
                        }}
                        tool={timelineTool}
                        onToolPointerDown={handleToolPointerDown}
                        onKeyframePointerDown={beginKeyframeDrag}
                        onVolumePointerDown={beginVolumeDrag}
                        onLanePointerDown={handleLanePointerDown}
                      />
                    );
                  })}
                </div>

                <DragOverlay>
                  {activeTimelineDrag?.type === 'clip' ? (() => {
                    const activeClip = clips.find((clip) => clip.id === activeTimelineDrag.clipId);
                    if (!activeClip) {
                      return null;
                    }

                    return (
                      <div className="min-w-[190px] rounded-lg border border-emerald-300/55 bg-[#07131a]/95 px-3 py-2 text-sm text-white shadow-2xl">
                        <strong className="block truncate">{activeClip.name}</strong>
                        <span className="mt-1 block text-[11px] text-slate-300">{activeClip.kind} · {clipDuration(activeClip).toFixed(1)}s</span>
                        {dropIndicator ? (
                          <span className="mt-1 block text-[11px] text-emerald-100">
                            {formatTime(dropIndicator.startTime)} · {dropIndicator.deltaSeconds >= 0 ? '+' : ''}{dropIndicator.deltaSeconds.toFixed(2)}s
                          </span>
                        ) : null}
                      </div>
                    );
                  })() : activeTimelineDrag?.type === 'track' ? (() => {
                    const activeTrack = tracks.find((track) => track.id === activeTimelineDrag.trackId);
                    if (!activeTrack) {
                      return null;
                    }

                    return <div className="rounded-lg border border-sky-300/55 bg-[#07131a]/95 px-3 py-2 text-sm font-medium text-white shadow-2xl">{activeTrack.label}</div>;
                  })() : null}
                </DragOverlay>
              </DndContext> : null}
            </div>
          </div>
        </section>
        </div>
      </section>

      {recoveryPromptVisible ? (
        <div className="fixed bottom-4 left-4 z-50 max-w-sm rounded-lg border border-white/10 bg-[#181b20]/95 p-4 text-[13px] text-zinc-100 shadow-2xl shadow-black/40 backdrop-blur" role="dialog" aria-labelledby="recovery-title">
          <strong id="recovery-title" className="block">{t('Hay un borrador recuperable')}</strong>
          <p className="mt-2 text-xs leading-5 text-slate-300">{t('Encontramos una sesion guardada automaticamente en este navegador.')}</p>
          <div className="mt-3 flex gap-2"><button type="button" className="ui-btn ui-btn-sm ui-btn-primary" onClick={() => { setRecoveryPromptVisible(false); if (latestDraft) void loadProject(latestDraft.id); }} title={t('Abre la sesion guardada automaticamente')}>{t('Recuperar')}</button><button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() => setRecoveryPromptVisible(false)} title={t('Cierra este aviso sin abrir el borrador')}>{t('Ahora no')}</button></div>
        </div>
      ) : null}
      {markerPopover ? (() => {
        const marker = markers.find((entry) => entry.id === markerPopover.id);
        return marker ? (
          <MarkerPopover
            marker={marker}
            left={markerPopover.left}
            top={markerPopover.top}
            formatTime={formatTime}
            onChange={(patch) => changeMarker(marker.id, patch)}
            onDelete={() => deleteMarker(marker.id)}
            onClose={() => setMarkerPopover(null)}
          />
        ) : null;
      })() : null}
      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg border border-emerald-300/20 bg-emerald-400/14 px-4 py-3 text-sm text-emerald-50 shadow-xl backdrop-blur" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
