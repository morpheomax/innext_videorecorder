import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ensureScene3D, onScene3DReady } from '../../core/engine/scene3d/runtime';
import { onLottieReady, parseLottie, prepareLottie } from '../../core/engine/lottie-runtime';
import { StickersPanel } from './StickersPanel';
import { NOTO_EMOJI_CREDIT, notoEmojiList } from '../../features/editor/model/noto-emoji';
import { stickerElement } from '../../features/editor/model/stickers';
import { fetchNotoSticker } from '../../core/media/sticker-fetch';
import { SpeakCancelled, synthesizeSpeech, type SpeakProgress } from '../../core/speech/text-to-speech';
import { denoiseMedia } from '../../core/audio/denoise';
import { SFX_SOUNDS, sfxWav, type SfxSound } from '../../core/audio/sfx-synth';
import { downloadStockFile, searchStockVideos, STOCK_LIBRARY_NAMES, stockCredit } from '../../core/stock/stock';
import { StockPanel } from './StockPanel';
import { SequenceTabs, type NewSequenceMode } from './SequenceTabs';
import {
  createSequenceId,
  duplicateSequenceData,
  emptySequenceData,
  findSequence,
  hydrateSequences,
  initialSequences,
  MAX_SEQUENCES,
  sequenceEnd,
  serializeSequences,
  stashedSequenceUrls,
  uniqueSequenceName,
  type EditorSequence,
  type SequenceData,
} from '../../features/editor/model/sequences';
import { VoiceoverPanel } from './VoiceoverPanel';
import { SfxPanel } from './SfxPanel';
import { renderCover } from '../../features/publish/cover';
import { installAgentBridge } from '../../features/agent/bridge';
import { runTool, type AgentEnv } from '../../features/agent/tools';
import { analyzeActivity } from '../../core/engine/activity';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SidebarSectionIcon, ToolbarIcon, type SidebarSection } from './EditorIcons';
import { EditorTopBar } from './EditorTopBar';
import { ExportDialog, type ExportSettings } from './ExportDialog';
import { ScopesPanel } from './ScopesPanel';
import { StylesPanel } from './StylesPanel';
import { ClipInspector } from './ClipInspector';
import { AiPanel, type AiPointer } from './AiPanel';
import { RegionPicker } from './RegionPicker';
import type { FrameRegion } from '../../features/agent/llm';
import { AudioOutputSelect } from './AudioOutputSelect';
import { TimelineTrackRow } from './timeline/TimelineTrackRow';
import { TIMELINE_LABEL_WIDTH, TIMELINE_TOOLS, type DropIndicator, type TimelineTool } from './timeline/timeline-types';
import { MarkerPopover, PlayheadLine, PlayheadTimecode, TimelineRuler, usePlayheadAutoScroll } from './timeline/TimelineRuler';
import { addMarker, adjacentMarkerTime, normalizeMarkers, removeMarker, updateMarker, type MarkerColor, type TimelineMarker } from '../../features/editor/model/markers';
import { clipsInRange, extractRange, liftRange, resolveRange } from '../../features/editor/model/range';
import { CaptionsPanel, EffectsPanel, TextPanel, TransitionsPanel, MotionPanel } from './SidebarPanels';
import { parseSubtitles, toSrt, toVtt } from '../../features/editor/model/subtitles';
import { CAPTION_STYLE } from '../../features/editor/model/presets';
import { cleanupStaleExports, exportTimeline as runWebCodecsExport, supportsWebCodecsExport } from '../../core/engine/exporter';
import { getAssetPeaks, waveformKeyFor } from '../../core/audio/waveform-generator';
import { createClipAudioChain, type ClipAudioChain } from '../../core/audio/clip-audio-chain';
import { normalizeGainDb, volumeFromY, type DuckOptions } from '../../features/editor/model/audio';
import { loudnessGainDb, type LoudnessTarget } from '../../features/editor/model/loudness';
import { slicePeaks } from '../../core/audio/waveform-peaks';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import type { ExportQuality } from '../../core/export/mp4-transcoder';
import { RecorderPipeline } from '../../core/recorder/recorder-pipeline';
import { studioStorage, type PoolAssetRecord, type ProjectRecord } from '../../core/storage/studio-storage';
import { describeStorageError, mediaStore } from '../../core/storage/media-store';
import { createProxy, needsProxy, probeVideo } from '../../core/media/proxy';
import { draftIdFor, isDraftProject } from '../../features/editor/project-drafts';
import { Icon } from '../ui/Icon';
import { EDITOR_TRACKS, insertTrack, overlayTracksOnTop } from '../../features/editor/tracks';
import type { ClipTransition, EditorAsset, EditorClip, EditorTrackDefinition, EditorTrackId, EffectType, KeyframeProperty, TransitionType } from '../../features/editor/types';
import { createEffect, effectDefinition, moveEffectKeysAt } from '../../features/editor/model/effects';
import { useEditorSelection } from '../../features/editor/use-editor-selection';
import { useEditorProjects } from '../../features/editor/use-editor-projects';
import { useEditorHistory } from '../../features/editor/use-editor-history';
import { useEditorPlayback } from '../../features/editor/use-editor-playback';
import { insertClipsWithoutOverlap, splitClipAt } from '../../features/editor/timeline-ops';
import {
  createTransitionAtCut,
  insertClipPushing,
  MIN_CLIP_LENGTH,
  isValidTrackLayout,
  listCuts,
  moveClipsBy,
  overlapAfter,
  overlapBefore,
  placeClip,
  placeClipFree,
  removeTransition,
  rippleDelete,
  rollEdit,
  slideEdit,
  slipEdit,
  trimClipEdge,
  type PlaceMode,
  type PlaceResult,
} from '../../features/editor/model/edit-ops';
import { collectSnapTargets, snapRange } from '../../features/editor/model/snap';
import { DEFAULT_FPS, formatTimecode, frameOf, normalizeFps, parseTimecode, PROJECT_FPS_OPTIONS, snapToFrame, type ProjectFps } from '../../features/editor/model/time';
import { useEditorProjectStorage } from '../../features/editor/use-editor-project-storage';
import { buildReelKit, createMotionClip, createScene3DClip } from '../../features/editor/model/motion-templates';
import { formatDimensions, socialSafeZones } from '../../features/editor/model/format';
import { buildCaptionClips, captionGroupsFor, findFillers, freeCaptionTrack, isAutoCaption, timelineWords, transcriptForClip, wordRanges, type CaptionLook, type TimelineWord } from '../../features/editor/model/transcript';
import { removeRanges } from '../../features/editor/model/range';
import { FREEZE_DEFAULT_SECONDS, freezeTarget, insertFreezeFrame } from '../../features/editor/model/freeze';
import { grabVideoFrame } from '../../core/engine/frame-grab';
import type { SpeechQuality } from '../../core/speech/models';
import type { TranscribeProgress } from '../../core/speech/transcriber';
import { AutoCaptionsBox, TranscriptPanel } from './TranscriptPanel';
import { EDITOR_SHORTCUTS } from '../../features/shortcuts';
import { ShortcutsDialog } from '../ui/ShortcutsDialog';
import { clamp, clipDuration, clipEnd, clipSpeed, isGeneratedClip, isMediaClip, isOverlayClip, isVisualClip, sortClips } from '../../features/editor/timeline-utils';
import { hasKeyframes, moveKeyframe, moveKeyframesAt, setKeyframe } from '../../features/editor/model/keyframes';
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
} from '../../core/engine/composition';

interface StudioEditorProps {
  initialAsset: EditorAsset | null;
  sessionKey: number;
  onBackToStudio: () => void;
}

/** Pointer edit in progress; `baseClips` is the timeline when the drag started. */
type DragMode =
  | { type: 'trim-start' | 'trim-end' | 'slip' | 'slide'; clipId: string; startX: number; baseClips: EditorClip[] }
  | { type: 'roll'; leftId: string; rightId: string; startX: number; baseClips: EditorClip[] }
  | { type: 'keyframe'; clipId: string; time: number; startX: number; baseClips: EditorClip[]; moved: boolean }
  /** Volume line: keyIndex null drags the whole line, otherwise one volume keyframe. */
  | { type: 'volume'; clipId: string; keyIndex: number | null; startX: number; startY: number; height: number; baseClips: EditorClip[] };

/** Rectangle selection, timeline pan (hand tool) or marker drag in progress. */
type PointerGesture =
  | { type: 'marquee'; startX: number; startY: number; x: number; y: number; additive: boolean; base: Set<string>; moved: boolean; clickTime: number }
  | { type: 'pan'; startX: number; startY: number; scrollLeft: number; scrollTop: number }
  | { type: 'marker'; id: string; startX: number; baseTime: number; moved: boolean };

type ActiveTimelineDrag =
  | { type: 'clip'; clipId: string }
  | { type: 'track'; trackId: EditorTrackId }
  | null;

type ClipDragMetrics = {
  clipId: string;
  initialClientX: number;
  pointerOffsetPx: number;
};

const POOL_PREFIX = 'pool:';

interface MediaPoolEntry {
  /** Asset id, or a per-session id for media not yet in the store. */
  key: string;
  /** Full-length clip used as the source when inserting. Not on the timeline. */
  template: EditorClip;
}

const blobKeys = new WeakMap<Blob, string>();
let blobKeyCounter = 0;

function poolKeyFor(clip: EditorClip) {
  if (isGeneratedClip(clip) || !clip.blob) {
    return null;
  }
  // Keyed by the Blob object so a clip that gets its asset id later keeps the same entry.
  let key = blobKeys.get(clip.blob);
  if (!key) {
    key = clip.assetId ?? `blob-${(blobKeyCounter += 1)}`;
    blobKeys.set(clip.blob, key);
  }
  return key;
}

/** Full-length source clip for a media pool entry. */
function poolTemplate(key: string, blob: Blob, source: { name: string; kind: EditorClip['kind']; duration: number; assetId?: string; trackId?: EditorTrackId }): EditorClip {
  const media = source.kind === 'video' || source.kind === 'audio';
  return {
    id: `${POOL_PREFIX}${key}`,
    name: source.name.replace(/( copia| B)+$/g, ''),
    kind: source.kind,
    trackId: source.trackId ?? (source.kind === 'audio' ? 'audio-1' : 'video-1'),
    startTime: 0,
    trimStart: 0,
    trimEnd: media ? source.duration : Math.max(5, source.duration),
    duration: source.duration,
    volume: 1,
    muted: false,
    blob,
    assetId: source.assetId,
    url: URL.createObjectURL(blob),
  };
}

const DEFAULT_ZOOM = 84;
const MIN_ZOOM = 20;
/** At 600 px/s one frame at 30 fps is 20 px wide. */
const MAX_ZOOM = 600;
const SNAP_PIXELS = 10;

/** Slider position (0..100) <-> zoom in px/s, logarithmic so both ends are usable. */
function zoomFromSlider(value: number) {
  return Math.round(MIN_ZOOM * (MAX_ZOOM / MIN_ZOOM) ** (value / 100));
}

function sliderFromZoom(zoom: number) {
  return (Math.log(zoom / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)) * 100;
}

const getFormatDimensions = formatDimensions;

const EDITOR_FORMAT_OPTIONS: Array<{ value: StudioFormat; label: string; hint: string }> = [
  { value: '16:9', label: '16:9', hint: 'Horizontal 16:9 (YouTube, presentaciones)' },
  { value: '9:16', label: '9:16', hint: 'Vertical 9:16 (Reels, TikTok, Shorts)' },
  { value: '1:1', label: '1:1', hint: 'Cuadrado 1:1 (publicaciones de feed)' },
  { value: '4:5', label: '4:5', hint: 'Vertical 4:5 (feed de Instagram y Facebook)' },
];

type ExportFormat = 'webm' | 'mp4';

function formatSeconds(seconds: number) {
  const total = Math.max(0, seconds);
  const hrs = Math.floor(total / 3600)
    .toString()
    .padStart(2, '0');
  const mins = Math.floor((total % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const secs = Math.floor(total % 60)
    .toString()
    .padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function formatTimelineTime(seconds: number, totalDuration: number) {
  const total = Math.max(0, seconds);

  if (totalDuration >= 3600) {
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60)
      .toString()
      .padStart(2, '0');
    return `${hrs}:${mins}`;
  }

  if (totalDuration >= 300) {
    const mins = Math.floor(total / 60);
    const secs = Math.floor(total % 60)
      .toString()
      .padStart(2, '0');
    return `${mins}:${secs}`;
  }

  return `${Math.floor(total)}s`;
}

function createClipId() {
  return `clip-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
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
    Map<
      string,
      {
        element: HTMLVideoElement | HTMLAudioElement;
        source: MediaElementAudioSourceNode;
        chain: ClipAudioChain;
        panner: StereoPannerNode;
        gain: GainNode;
      }
    >
  >(new Map());
  const imageNodesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  /** Set while the AI tools capture a frame: the preview draws content only, no editor guides. */
  const cleanFrameRef = useRef(false);
  const noCaptionsRef = useRef(false);
  const agentEnvRef = useRef<AgentEnv | null>(null);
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
  const [projectName, setProjectName] = useState(initialAsset?.name.replace(/\.[^.]+$/, '') ?? 'Proyecto sin titulo');
  const [activeSidebarSection, setActiveSidebarSection] = useState<SidebarSection>('media');
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [projectFormat, setProjectFormat] = useState<StudioFormat>(initialAsset?.format ?? '16:9');
  const [textDraft, setTextDraft] = useState('Nuevo texto');
  const [captionDraft, setCaptionDraft] = useState('Escribe un subtitulo');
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
    syncMediaPlayback,
    renderPreview,
    pauseMedia: pauseAllMedia,
    resumeAudio: () => void audioContextRef.current?.resume(),
    onEnd: handlePlaybackEnd,
    onTick: (time) => {
      if (exportRecorderRef.current && totalDuration > 0) {
        setExportProgress(Math.min(0.9, time / totalDuration));
      }
    },
    notifyEmpty: () => ensureToast('Importa o graba primero un clip para reproducir.'),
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
    pauseMedia: pauseAllMedia,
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
    setProjectName(initialAsset.name.replace(/\.[^.]+$/, '') || 'Proyecto sin titulo');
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
  renderPreviewRef.current = renderPreview;
  // three.js loads on demand: draw again when a 3D scene's renderer arrives.
  useEffect(() => onScene3DReady(() => renderPreviewRef.current()), []);
  useEffect(() => onLottieReady(() => renderPreviewRef.current()), []);
  useEffect(() => {
    syncMediaPlayback();
    renderPreview();
  });
  // Heavy videos get a preview proxy in the background while proxies are on.
  ensureProxyRef.current = ensureProxy;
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
    ensureToast(`Clip agregado a ${getTrackDefinition(trackId).label}.`);
  }

  function findLibraryClip(id: string) {
    return mediaPool.find((entry) => entry.template.id === id)?.template ?? clips.find((clip) => clip.id === id) ?? null;
  }

  function insertPoolEntryAtPlayhead(entry: MediaPoolEntry) {
    const trackId = getDefaultTrackId(entry.template.kind);
    if (isTrackLocked(trackId)) {
      ensureToast('La pista de destino esta bloqueada.');
      return;
    }
    insertLibraryClipIntoTrack(entry.template.id, trackId, playhead.get());
  }

  function removePoolEntry(entry: MediaPoolEntry) {
    if (clips.some((clip) => poolKeyFor(clip) === entry.key)) {
      ensureToast('Este medio se usa en la timeline. Elimina sus clips primero.');
      return;
    }
    removedPoolKeysRef.current.add(entry.key);
    if (entry.template.url) {
      URL.revokeObjectURL(entry.template.url);
    }
    setMediaPool((current) => current.filter((candidate) => candidate.key !== entry.key));
  }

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
    ensureToast('Orden de canales actualizado.');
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
  function computeGroupMove(source: EditorClip[], group: EditorClip[], active: EditorClip, trackId: EditorTrackId, rawStart: number): ClipPlacement {
    const ids = new Set(group.map((clip) => clip.id));
    const snap = snapEnabled
      ? snapRange(Math.max(0, rawStart), clipDuration(active), collectSnapTargets(source, { excludeIds: ids, playhead: playhead.get(), markers: markerTimes() }), SNAP_PIXELS / zoom)
      : { value: Math.max(0, rawStart), guide: null };
    const trackShift = getTrackOrder(trackId) - getTrackOrder(active.trackId);
    const trackFor = trackShift === 0
      ? undefined
      : (clip: EditorClip) => {
          const target = tracks[getTrackOrder(clip.trackId) + trackShift];
          return target && getCompatibleTrackIds(clip.kind).includes(target.id) && !isTrackLocked(target.id) ? target.id : null;
        };
    const next = moveClipsBy(source, ids, snap.value - active.startTime, projectFps, trackFor);
    const moved = next?.find((clip) => clip.id === active.id);
    return {
      clips: next,
      startTime: moved?.startTime ?? snap.value,
      guide: snap.guide,
      reason: next ? `Mover ${group.length} clips` : 'La seleccion no cabe ahi',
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
    const placement = group ? computeGroupMove(source, group, active, trackId, rawStart) : computeClipPlacement(source, active, trackId, rawStart);
    if (!placement.clips) {
      ensureToast(group ? 'No hay espacio para mover la seleccion sin tapar otros clips.' : placement.reason);
      return null;
    }
    return placement.clips;
  }

  /** Snap targets besides clip edges: markers and in/out points. */
  function markerTimes() {
    return [...markers.map((marker) => marker.time), ...(inPoint !== null ? [inPoint] : []), ...(outPoint !== null ? [outPoint] : [])];
  }

  /** Neighbor that shares the cut at `edge` of `clip` (touching within a frame, or overlapping). */
  function findCutPartner(clip: EditorClip, edge: 'start' | 'end') {
    const tolerance = 1 / projectFps / 2;
    const others = clips.filter((entry) => entry.trackId === clip.trackId && entry.id !== clip.id);
    return edge === 'end'
      ? others.find((entry) => entry.startTime > clip.startTime && entry.startTime <= clipEnd(clip) + tolerance) ?? null
      : others.find((entry) => entry.startTime < clip.startTime && clipEnd(entry) >= clip.startTime - tolerance) ?? null;
  }

  function beginEdgeDrag(event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip, edge: 'start' | 'end') {
    event.stopPropagation();
    if (isTrackLocked(clip.trackId)) {
      ensureToast('La pista esta bloqueada. Desbloqueala para editarla.');
      return;
    }
    if (timelineTool === 'roll') {
      const partner = findCutPartner(clip, edge);
      if (!partner) {
        ensureToast('Rodar corte necesita un clip pegado en ese borde.');
        return;
      }
      beginHistoryTransaction(clips);
      const [leftId, rightId] = edge === 'end' ? [clip.id, partner.id] : [partner.id, clip.id];
      dragRef.current = { type: 'roll', leftId, rightId, startX: event.clientX, baseClips: clips };
      return;
    }
    beginHistoryTransaction(clips);
    dragRef.current = { type: edge === 'start' ? 'trim-start' : 'trim-end', clipId: clip.id, startX: event.clientX, baseClips: clips };
  }

  function beginKeyframeDrag(event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip, time: number) {
    if (event.button !== 0) {
      return;
    }
    if (isTrackLocked(clip.trackId)) {
      ensureToast('La pista esta bloqueada. Desbloqueala para editarla.');
      return;
    }
    setSelectedClipId(clip.id);
    beginHistoryTransaction(clips);
    dragRef.current = { type: 'keyframe', clipId: clip.id, time, startX: event.clientX, baseClips: clips, moved: false };
  }

  function beginVolumeDrag(event: React.PointerEvent<Element>, clip: EditorClip, keyIndex: number | null) {
    if (event.button !== 0) {
      return;
    }
    if (isTrackLocked(clip.trackId)) {
      ensureToast('La pista esta bloqueada. Desbloqueala para editarla.');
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
    dragRef.current = { type: 'volume', clipId: clip.id, keyIndex: index, startX: event.clientX, startY: event.clientY, height: box.height, baseClips };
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
    gestureRef.current = { type: 'pan', startX: event.clientX, startY: event.clientY, scrollLeft: scroller.scrollLeft, scrollTop: scroller.scrollTop };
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
      ensureToast('No se puede cortar tan cerca del borde de un clip.');
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clipsRef.current);
    setClips(next.sort(sortClips));
    ensureToast(pieces > 1 ? `${pieces} clips cortados en ${formatTime(cut)}.` : `Clip cortado en ${formatTime(cut)}.`);
  }

  function handleToolPointerDown(event: React.PointerEvent<HTMLDivElement>, clip: EditorClip) {
    if (timelineTool === 'hand') {
      beginPan(event);
      return;
    }
    event.stopPropagation();
    if (isTrackLocked(clip.trackId)) {
      ensureToast('La pista esta bloqueada. Desbloqueala para editarla.');
      return;
    }
    if (timelineTool === 'blade') {
      const raw = timeFromLaneClientX(event.clientX);
      const snap = snapEnabled
        ? snapRange(raw, 0, [playhead.get(), ...markerTimes()], SNAP_PIXELS / zoom)
        : { value: raw, guide: null };
      const targets = event.shiftKey
        ? clips.filter((entry) => !isTrackLocked(entry.trackId) && entry.startTime < snap.value && clipEnd(entry) > snap.value)
        : [clip];
      bladeAt(snap.value, targets);
      return;
    }
    if (timelineTool === 'slip' || timelineTool === 'slide') {
      if (timelineTool === 'slip' && !isMediaClip(clip)) {
        ensureToast('Deslizar contenido solo funciona con video o audio.');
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
    const hit = clips.filter((clip) => laneIds.includes(clip.trackId) && clip.startTime < endTime && clipEnd(clip) > startTime).map((clip) => clip.id);
    const next = new Set([...gesture.base, ...hit]);
    setSelectedClipIds(next);
    setSelectedClipId(hit[0] ?? [...next][0] ?? null);
  }

  // ----- Markers -----

  function addMarkerAtPlayhead() {
    const result = addMarker(markers, playhead.get(), projectFps, `marker-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`);
    if (!result.created) {
      ensureToast(`Ya hay un marcador en ${formatTime(result.marker.time)}. Doble clic para editarlo.`);
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setMarkers(result.markers);
    ensureToast(`${result.marker.label} en ${formatTime(result.marker.time)}.`);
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
      ensureToast(markers.length === 0 ? 'No hay marcadores. Pulsa M para agregar uno.' : 'No hay mas marcadores en esa direccion.');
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
      ensureToast(which === 'in' ? 'Entrada quitada.' : 'Salida quitada.');
    } else {
      ensureToast(`${which === 'in' ? 'Entrada' : 'Salida'} en ${formatTime(value)}.`);
    }
  }

  function clearRange() {
    setInPoint(null);
    setOutPoint(null);
    setExportRangeOnly(false);
    ensureToast('Rango de entrada y salida quitado.');
  }

  /** Lift (leave a gap) or extract (close it) the in/out range on unlocked tracks. */
  function removeRange(ripple: boolean) {
    if (inPoint === null && outPoint === null) {
      ensureToast('Marca primero una entrada (I) y una salida (O).');
      return;
    }
    const range = resolveRange(inPoint, outPoint, totalDuration, projectFps);
    if (!range) {
      ensureToast('El rango esta vacio.');
      return;
    }
    const trackIds = new Set(tracks.filter((track) => !isTrackLocked(track.id)).map((track) => track.id));
    const next = ripple ? extractRange(clips, range, trackIds, createClipId, projectFps) : liftRange(clips, range, trackIds, createClipId);
    if (!next) {
      ensureToast('El rango corta una transicion por la mitad. Ajusta la entrada o la salida.');
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
    if (ripple) {
      setOutPoint(null);
    }
    ensureToast(ripple ? `Rango extraido (${formatTime(range.end - range.start)}).` : 'Rango levantado: queda un hueco.');
  }

  function slipSelected(frames: number) {
    if (!selectedClip || isTrackLocked(selectedClip.trackId)) {
      return;
    }
    const next = slipEdit(clips, selectedClip.id, frames / projectFps, projectFps);
    if (next === clips) {
      ensureToast('No hay mas material de la fuente en esa direccion.');
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
  }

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
        ensureToast('La pista esta bloqueada. Desbloqueala para mover el clip.');
        return;
      }
      const lane = clip ? laneRefs.current[clip.trackId] : null;
      const activator = event.activatorEvent;
      if (clip && lane && 'clientX' in activator && typeof activator.clientX === 'number') {
        const laneRect = lane.getBoundingClientRect();
        const pointerOffsetPx = clamp(activator.clientX - (laneRect.left + clip.startTime * zoom), 0, Math.max(clipDuration(clip) * zoom, 28));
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
        ensureToast('La pista esta bloqueada. Desbloqueala para reordenarla.');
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
      const placement = group ? computeGroupMove(clips, group, clip, overTrackId, rawStart) : computeClipPlacement(clips, clip, overTrackId, rawStart);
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
      const overTrackId = event.over?.data.current?.type === 'track-drop' ? String(event.over.data.current.trackId) : null;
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
      const overTrackId = event.over?.data.current?.type === 'lane'
        ? String(event.over.data.current.trackId)
        : dropIndicator?.trackId ?? null;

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
      const overTrackId = event.over?.data.current?.type === 'track-drop' ? String(event.over.data.current.trackId) : null;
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
    return resolveVisualLayers(noCaptionsRef.current ? clips.filter((clip) => !clip.caption) : clips, time, getTrackOrder);
  }

  function getPreviewSource(layer: RenderLayer): MediaSource2D | null {
    if (layer.clip.kind === 'video') {
      const video = getMediaNode(layer.clip)?.element as HTMLVideoElement | undefined;
      return video && video.readyState >= 2 && video.videoWidth ? { image: video, width: video.videoWidth, height: video.videoHeight } : null;
    }
    if (layer.clip.kind === 'image') {
      const image = getImageNode(layer.clip);
      return image?.complete && image.naturalWidth ? { image, width: image.naturalWidth, height: image.naturalHeight } : null;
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
    const layers = getPreviewLayers().filter((layer) => !layer.tail).reverse();
    const hit = layers.find((layer) => {
      const bounds = getLayerBounds(ctx, layer, getPreviewSource(layer), getPreviewFrame());
      return bounds && point.x >= bounds.boxX && point.x <= bounds.boxX + bounds.boxWidth && point.y >= bounds.boxY && point.y <= bounds.boxY + bounds.boxHeight;
    });
    return hit?.clip ?? null;
  }

  interface ClipPlacement {
    /** Resulting timeline, or null when the drop is not allowed. */
    clips: EditorClip[] | null;
    startTime: number;
    guide: number | null;
    reason: string;
  }

  /**
   * Where a clip lands when dropped at `rawStart` on `trackId`: snapping, frame alignment,
   * edit mode (free / ripple) and the track rules. Works for timeline and library clips.
   */
  function computeClipPlacement(source: EditorClip[], clip: EditorClip, trackId: EditorTrackId, rawStart: number): ClipPlacement {
    const wanted = Math.max(0, rawStart);
    if (!getCompatibleTrackIds(clip.kind).includes(trackId)) {
      return { clips: null, startTime: wanted, guide: null, reason: 'Este tipo de clip no va en esta pista' };
    }
    if (isTrackLocked(trackId)) {
      return { clips: null, startTime: wanted, guide: null, reason: 'Pista bloqueada' };
    }

    const duration = clipDuration(clip);
    const snap = snapEnabled
      ? snapRange(wanted, duration, collectSnapTargets(source, { excludeIds: new Set([clip.id]), playhead: playhead.get(), markers: markerTimes() }), SNAP_PIXELS / zoom)
      : { value: wanted, guide: null };
    const onTimeline = source.some((entry) => entry.id === clip.id);
    let result: PlaceResult;
    if (onTimeline) {
      result = placeClip(source, clip.id, trackId, snap.value, editMode, projectFps);
    } else if (editMode === 'ripple') {
      const inserted = insertClipPushing(source, { ...clip, trackId, startTime: snap.value }, projectFps);
      result = { clips: inserted, startTime: inserted.find((entry) => entry.id === clip.id)?.startTime ?? snap.value, adjusted: false };
    } else {
      result = placeClipFree([...source, clip], clip.id, trackId, snap.value, projectFps);
    }

    const placed = result.clips.find((entry) => entry.id === clip.id);
    const makesTransition = placed ? Boolean(overlapBefore(result.clips, placed) || overlapAfter(result.clips, placed)) : false;
    const reason = result.adjusted
      ? 'Ajustado al espacio libre'
      : makesTransition
        ? 'Crea transicion'
        : editMode === 'ripple'
          ? 'Insertar y empujar'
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

  function updateLibraryDropIndicator(sourceClipId: string, trackId: EditorTrackId, clientX: number, laneElement: HTMLDivElement) {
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
      throw new Error('AudioContext no disponible.');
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
    const proxyUrl = clip.kind === 'video' && useProxiesRef.current ? proxiesRef.current.get(proxyKey(clip)) : undefined;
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
      const trackAudible = !backwards && !mutedTrackIds.has(clip.trackId) && (!hasSoloTracks || soloTrackIds.has(clip.trackId));
      node.chain.update(clip.audio);
      node.gain.gain.value = trackAudible ? clipAudioGain(clip, time, clips, duckOptions) * getTrackVolume(clip.trackId) : 0;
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
      ctx.fillText('Importa medios o graba para comenzar la edicion', previewWidth / 2, previewHeight / 2 - 10);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 20px Inter, sans-serif';
      ctx.fillText('Arrastra archivos aqui o usa el panel de medios.', previewWidth / 2, previewHeight / 2 + 26);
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
      ensureToast('Previsualizador externo cerrado.');
      return;
    }

    const popup = window.open('', 'studio-recorder-preview', 'popup=yes,width=1280,height=720,left=80,top=80');
    if (!popup) {
      ensureToast('El navegador bloqueo la ventana externa. Permite popups para usar segundo monitor.');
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
    ensureToast('Preview externo abierto. Mueve esa ventana a la segunda pantalla.');
  }

  function handlePlaybackEnd() {
    setIsPlaying(false);
    if (exportRecorderRef.current) {
      const recorder = exportRecorderRef.current;
      exportRecorderRef.current = null;
      void recorder.stop().catch(() => null).then(async (result) => {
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
            setExportStage('Convirtiendo a MP4 en este navegador...');
            setExportProgress(0.92);
            // ffmpeg.wasm (~30 MB) only loads in this fallback path.
            const { transcodeWebmToMp4 } = await import('../../core/export/mp4-transcoder');
            const mp4Blob = await transcodeWebmToMp4(blob, (progress) => {
              setExportProgress(0.92 + progress * 0.08);
            }, exportQuality, exportAbortControllerRef.current?.signal);

            deliverExport(mp4Blob, `studio-recorder-edit-${timestamp}.mp4`);
          } else {
            deliverExport(blob, `studio-recorder-edit-${timestamp}.webm`);
          }
        } catch {
          ensureToast('No fue posible completar la exportacion MP4 local. Intenta con WebM.');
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

  /** Copies imported media into the local media store so projects and drafts can reference it. */
  async function registerAsset(blob: Blob, name: string, knownAssetId?: string) {
    if (knownAssetId) {
      return knownAssetId;
    }

    try {
      return (await mediaStore.putBlob(blob, { name })).id;
    } catch (error) {
      ensureToast(`El clip se usara, pero no se pudo guardar localmente: ${describeStorageError(error)}`);
      return undefined;
    }
  }

  async function createClipFromBlob(blob: Blob, name: string, kind: 'video' | 'audio' | 'image', insertAtStart = false, knownDuration?: number, knownAssetId?: string) {
    const assetId = await registerAsset(blob, name, knownAssetId);
    const url = URL.createObjectURL(blob);

    if (kind === 'image') {
      const imageTrackId = getTopCompatibleTrackId('image');
      return {
        id: createClipId(),
        name,
        kind,
        trackId: imageTrackId,
        startTime: insertAtStart ? 0 : getTrackEnd(imageTrackId),
        trimStart: 0,
        trimEnd: 5,
        duration: 5,
        volume: 1,
        muted: false,
        fontSize: undefined,
        blob,
        assetId,
        url,
        x: 0.5,
        y: 0.5,
        scale: 1,
        opacity: 1,
        rotation: 0,
      } satisfies EditorClip;
    }

    let duration = knownDuration && Number.isFinite(knownDuration) && knownDuration > 0 ? knownDuration : 0;

    if (duration <= 0) {
      const element = document.createElement(kind === 'video' ? 'video' : 'audio');
      element.preload = 'metadata';
      element.src = url;

      duration = await new Promise<number>((resolve, reject) => {
        element.onloadedmetadata = () => {
          if (Number.isFinite(element.duration) && element.duration > 0) {
            resolve(element.duration);
            return;
          }

          element.currentTime = 24 * 60 * 60;
        };
        element.ondurationchange = () => {
          if (Number.isFinite(element.duration) && element.duration > 0) {
            resolve(element.duration);
          }
        };
        element.onseeked = () => resolve(Number.isFinite(element.duration) && element.duration > 0 ? element.duration : element.currentTime || 5);
        element.onerror = () => reject(new Error('No fue posible leer la metadata del archivo.'));
      });
    }

    const trackId = getDefaultTrackId(kind);
    return {
      id: createClipId(),
      name,
      kind,
      trackId,
      startTime: insertAtStart ? 0 : getTrackEnd(trackId),
      trimStart: 0,
      trimEnd: duration,
      duration,
      volume: 1,
      muted: false,
      fontSize: undefined,
      blob,
      assetId,
      url,
      x: kind === 'video' ? 0.5 : undefined,
      y: kind === 'video' ? 0.5 : undefined,
      scale: kind === 'video' ? 1 : undefined,
      opacity: kind === 'video' ? 1 : undefined,
        rotation: kind === 'video' ? 0 : undefined,
        reversed: false,
      } satisfies EditorClip;
  }

  async function importBlobAsClip(blob: Blob, name: string, kind: 'video' | 'audio' | 'image', insertAtStart = false, knownDuration?: number, knownAssetId?: string) {
    try {
      const clip = await createClipFromBlob(blob, name, kind, insertAtStart, knownDuration, knownAssetId);
      setClips((current) => {
        endHistoryTransaction();
        pushHistorySnapshot(current);
        return [...current, clip].sort(sortClips);
      });
      setSelectedClipId(clip.id);
      ensureToast(`Clip agregado a ${getTrackDefinition(clip.trackId).label}.`);
    } catch {
      ensureToast('No fue posible importar ese archivo.');
    }
  }

  async function handleImportFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    await importFiles(files);

    event.target.value = '';
  }

  async function importFiles(files: File[]) {
    for (const file of files) {
      if (file.type.startsWith('video/')) {
        await importBlobAsClip(file, file.name, 'video');
      } else if (file.type.startsWith('audio/')) {
        await importBlobAsClip(file, file.name, 'audio');
      } else if (file.type.startsWith('image/')) {
        await importBlobAsClip(file, file.name, 'image');
      }
    }

    if (files.length > 0) {
      setActiveSidebarSection('media');
      ensureToast(`${files.length} archivo${files.length === 1 ? '' : 's'} cargado${files.length === 1 ? '' : 's'} al proyecto.`);
    }
  }

  function handleEditorDrop(event: React.DragEvent<HTMLElement>) {
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) {
      return;
    }

    event.preventDefault();
    void importFiles(files);
  }

  /**
   * Overlay track where a new graphic stays visible over [start, start + length]: a free track
   * above whatever already shows then, or a new track on top. Returns the next track list too.
   */
  function overlayTrackOnTop(start: number, length: number, exclude: string[] = [], current = tracks) {
    const found = overlayTracksOnTop(current, clipsRef.current, start, start + Math.max(length, 1e-3), [...lockedTrackIds, ...exclude])[0];
    if (found) {
      return { trackId: found, tracks: current };
    }
    const id = `overlay-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const label = `T${current.filter((track) => track.kind === 'overlay').length + 1} Texto`;
    return { trackId: id, tracks: insertTrack(current, { id, label, kind: 'overlay' }) };
  }

  /** Adds overlay clips (one undo step), creating the track they need. */
  function commitOverlayClips(added: EditorClip[], nextTracks: EditorTrackDefinition[]) {
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    if (nextTracks !== tracks) {
      setTracks(nextTracks);
    }
    setClips((current) => [...current, ...added].sort(sortClips));
    setSelectedClipId(added[0].id);
  }

  function addTextClip(templatePatch?: Partial<EditorClip>, sample?: string) {
    const cleanText = sample ?? (sanitizeText(textDraft) || 'Nuevo texto');
    const startTime = playhead.get();
    const length = templatePatch?.duration ?? 4;
    const placement = overlayTrackOnTop(startTime, length);
    const clip: EditorClip = {
      id: createClipId(),
      name: cleanText.split('\n')[0].slice(0, 24) || 'Texto',
      kind: 'text',
      startTime,
      trimStart: 0,
      trimEnd: 4,
      duration: 4,
      volume: 1,
      muted: false,
      text: cleanText,
      fontSize: 42,
      color: '#ffffff',
      background: 'rgba(2, 6, 23, 0.55)',
      x: 0.5,
      y: 0.82,
      scale: 1,
      opacity: 1,
      rotation: 0,
      ...templatePatch,
      trackId: placement.trackId,
    };
    commitOverlayClips([clip], placement.tracks);
    ensureToast('Texto agregado en el playhead.');
  }

  /**
   * Clip gain for a target: peak at -1 dB (from the asset peaks) or integrated loudness in
   * LUFS (BS.1770, decoded in chunks), never above a -1 dB peak.
   */
  async function normalizeClip(clip: EditorClip, target: LoudnessTarget) {
    if (!clip.blob) {
      ensureToast('Este clip no tiene medio para analizar.');
      return;
    }
    let gainDb: number | null = null;
    let detail = '';
    if (target === 'peak') {
      const peaks = await getAssetPeaks(waveformKeyFor(clip.blob, clip.assetId), clip.blob);
      gainDb = peaks ? normalizeGainDb(peaks, clip) : null;
    } else {
      ensureToast('Midiendo la sonoridad del clip...');
      const { measureLoudness } = await import('../../core/audio/loudness-measure');
      const measured = await measureLoudness(clip.blob, clip.trimStart, clip.trimEnd).catch(() => null);
      if (measured) {
        gainDb = loudnessGainDb(measured.lufs, measured.peak, Number(target));
        detail = Number.isFinite(measured.lufs) ? ` (medido ${measured.lufs.toFixed(1)} LUFS)` : '';
      }
    }
    if (gainDb === null) {
      ensureToast('No se encontro audio para normalizar en este clip.');
      return;
    }
    const current = clipsRef.current.find((entry) => entry.id === clip.id);
    if (current) {
      updateClip(clip.id, { audio: { ...current.audio, gainDb } });
      ensureToast(`Normalizado: ganancia ${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)} dB${detail}.`);
    }
  }

  /** Adjustment layer: applies its effects to everything below it while it lasts. */
  function addAdjustmentLayer() {
    const startTime = playhead.get();
    const placement = overlayTrackOnTop(startTime, 5);
    const clip: EditorClip = {
      id: createClipId(),
      name: 'Capa de ajuste',
      kind: 'adjustment',
      trackId: placement.trackId,
      startTime,
      trimStart: 0,
      trimEnd: 5,
      duration: 5,
      volume: 1,
      muted: false,
      opacity: 1,
    };
    commitOverlayClips([clip], placement.tracks);
    ensureToast('Capa de ajuste agregada en el playhead. Agrega efectos desde el inspector.');
  }

  /** Motion graphics template at the playhead, on the top free overlay track. */
  function addMotionClip(templateId: string) {
    const startTime = playhead.get();
    const draft = createMotionClip(templateId, {}, projectFormat, { id: createClipId(), trackId: '', startTime });
    if (!draft) {
      return;
    }
    const placement = overlayTrackOnTop(startTime, clipDuration(draft));
    const clip = { ...draft, trackId: placement.trackId };
    commitOverlayClips([clip], placement.tracks);
    ensureToast(`${clip.name} agregado en el playhead. Edita textos y colores en el inspector.`);
  }

  /** A motion clip holding one Lottie sticker, at the playhead on a free overlay track. */
  function addStickerClip(data: string, name: string, extra: { emoji?: string; credit?: string } = {}) {
    const startTime = playhead.get();
    const length = 2.5;
    const draft: EditorClip = {
      id: createClipId(),
      name,
      kind: 'motion',
      trackId: '',
      startTime,
      trimStart: 0,
      trimEnd: length,
      duration: length,
      volume: 1,
      muted: false,
      x: 0.5,
      y: 0.5,
      scale: 1,
      opacity: 1,
      rotation: 0,
      motion: { elements: [stickerElement({ id: 'sticker-1', format: projectFormat, data, ...extra })] },
    };
    const placement = overlayTrackOnTop(startTime, length);
    commitOverlayClips([{ ...draft, trackId: placement.trackId }], placement.tracks);
  }

  async function addNotoSticker(code: string) {
    const emoji = notoEmojiList().find((entry) => entry.code === code);
    setStickerBusy(true);
    try {
      const data = await fetchNotoSticker(code);
      addStickerClip(data, `Sticker ${emoji?.char ?? ''}`.trim(), { emoji: code, credit: NOTO_EMOJI_CREDIT });
      ensureToast('Sticker agregado en el playhead. Arrastralo en la vista previa para moverlo.');
    } catch {
      ensureToast('No se pudo descargar el sticker. Revisa tu conexion e intenta de nuevo.');
    } finally {
      setStickerBusy(false);
    }
  }

  async function importLottieFile(file: File) {
    const data = file.size <= 8 * 1024 * 1024 ? await file.text().catch(() => '') : '';
    if (!parseLottie(data)) {
      ensureToast('Ese archivo no es una animacion Lottie (.json) valida, o pesa mas de 8 MB.');
      return;
    }
    addStickerClip(data, file.name.replace(/\.json$/i, ''));
    ensureToast('Animacion Lottie agregada en el playhead. Recuerda respetar su licencia.');
  }

  function addScene3DClip() {
    const startTime = playhead.get();
    const draft = createScene3DClip(projectFormat, { id: createClipId(), trackId: '', startTime });
    const placement = overlayTrackOnTop(startTime, clipDuration(draft));
    const clip = { ...draft, trackId: placement.trackId };
    commitOverlayClips([clip], placement.tracks);
    ensureToast('Escena 3D agregada en el playhead. Pidele cambios a la IA: mundo, luz, personajes y camara.');
  }

  /** Hook at the start, call to action at the end and a progress bar over the whole video. */
  function addReelKit() {
    const length = clips.filter((clip) => !isOverlayClip(clip)).reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
    if (length < 2) {
      ensureToast('Agrega primero tu video a la timeline: la estructura se ajusta a su duracion.');
      return;
    }
    const kit = buildReelKit(projectFormat, length, {}, createClipId);
    const span = (ranges: EditorClip[]) => {
      const start = Math.min(...ranges.map((clip) => clip.startTime));
      return [start, Math.max(...ranges.map(clipEnd)) - start] as const;
    };
    const titles = overlayTrackOnTop(...span(kit.titles));
    const progress = overlayTrackOnTop(...span([kit.progress]), [titles.trackId], titles.tracks);
    const added = [...kit.titles.map((clip) => ({ ...clip, trackId: titles.trackId })), { ...kit.progress, trackId: progress.trackId }];
    commitOverlayClips(added, progress.tracks);
    ensureToast(`Estructura de reel agregada: gancho${kit.titles.length > 1 ? ', llamada a la accion' : ''} y barra de progreso. Cambia los textos en el inspector.`);
  }

  function addEffectToSelected(type: EffectType) {
    if (!selectedClip || !isVisualClip(selectedClip)) {
      return;
    }
    const effect = createEffect(type, `fx-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`);
    updateClip(selectedClip.id, { effects: [...(selectedClip.effects ?? []), effect] });
    ensureToast(`${effectDefinition(type).label} agregado. Ajustalo en el inspector, seccion Efectos.`);
  }

  /** Overlay track for subtitles: an existing empty "Subtitulos" track or a new one on top. */
  function ensureSubtitleTrack(rangeStart: number, rangeEnd: number) {
    const free = tracks.find(
      (track) =>
        track.kind === 'overlay' &&
        track.label.startsWith('Subtitulos') &&
        !clips.some((clip) => clip.trackId === track.id && clip.startTime < rangeEnd && clipEnd(clip) > rangeStart),
    );
    if (free) {
      return free.id;
    }
    const count = tracks.filter((track) => track.label.startsWith('Subtitulos')).length;
    const track: EditorTrackDefinition = { id: `overlay-sub-${Date.now()}`, label: count ? `Subtitulos ${count + 1}` : 'Subtitulos', kind: 'overlay' };
    setTracks((current) => [track, ...current]);
    return track.id;
  }

  async function importSubtitles(file: File) {
    const cues = parseSubtitles(await file.text());
    if (cues.length === 0) {
      ensureToast('No se encontraron subtitulos validos en el archivo.');
      return;
    }
    const trackId = ensureSubtitleTrack(cues[0].start, cues[cues.length - 1].end);
    const imported = cues.map<EditorClip>((cue, index) => {
      // Overlapping cues would stack on one track: cut each at the next cue.
      const end = Math.min(cue.end, cues[index + 1]?.start ?? cue.end);
      const length = Math.max(MIN_CLIP_LENGTH, end - cue.start);
      return {
        ...(CAPTION_STYLE as EditorClip),
        id: createClipId() + index,
        name: cue.text.split('\n')[0].slice(0, 24),
        kind: 'text',
        trackId,
        startTime: cue.start,
        trimStart: 0,
        trimEnd: length,
        duration: length,
        volume: 1,
        muted: false,
        text: cue.text,
        scale: 1,
        opacity: 1,
        rotation: 0,
      };
    });
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips((current) => [...current, ...imported].sort(sortClips));
    setActiveSidebarSection('captions');
    ensureToast(`${imported.length} subtitulos importados de ${file.name}.`);
  }

  /**
   * Transcribes speech locally (Whisper in a worker): the selected media clip's source, or the
   * source with the most time on the timeline. The transcript is stored on every clip that uses
   * that source, as one undo step. Returns the number of words, or null when it did not run.
   */
  async function transcribeSpeech(target?: EditorClip | null, options = speechOptions): Promise<{ words: number; clipIds: string[] } | null> {
    if (speechJob) {
      ensureToast('Ya hay una transcripcion en curso.');
      return null;
    }
    const withAudio = clipsRef.current.filter((clip) => (clip.kind === 'video' || clip.kind === 'audio') && clip.blob && !clip.reversed);
    let source = target && withAudio.some((clip) => clip.id === target.id) ? target.blob : null;
    if (!source) {
      const totals = new Map<Blob, number>();
      withAudio.filter((clip) => !clip.muted).forEach((clip) => clip.blob && totals.set(clip.blob, (totals.get(clip.blob) ?? 0) + clipDuration(clip)));
      source = [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    }
    if (!source) {
      ensureToast('No hay video ni audio con voz para transcribir.');
      return null;
    }
    const users = withAudio.filter((clip) => clip.blob === source);
    const from = Math.min(...users.map((clip) => clip.trimStart));
    const to = Math.max(...users.map((clip) => clip.trimEnd));
    const controller = new AbortController();
    const label = (progress: TranscribeProgress) =>
      progress.phase === 'decoding'
        ? 'Extrayendo el audio...'
        : progress.phase === 'download'
          ? `Descargando el modelo (solo la primera vez): ${Math.round(progress.loaded / 1e6)} de ${Math.round(progress.total / 1e6)} MB`
          : progress.phase === 'loading'
            ? 'Preparando el modelo...'
            : `Transcribiendo con ${progress.device === 'webgpu' ? 'la GPU' : 'el procesador'}...`;
    setSpeechJob({ label: 'Extrayendo el audio...', progress: null, controller });
    try {
      const { transcribeMedia, SPEECH_MODELS } = await import('../../core/speech/transcriber');
      const result = await transcribeMedia(source, from, to, options, (progress) => {
        setSpeechJob((current) => current && { ...current, label: label(progress), progress: progress.phase === 'download' && progress.total > 0 ? progress.loaded / progress.total : null });
      }, controller.signal);
      if (!result) {
        ensureToast('Este medio no tiene audio que se pueda leer.');
        return null;
      }
      if (result.words.length === 0) {
        ensureToast('No se reconocio voz en el audio.');
        return { words: 0, clipIds: [] };
      }
      const transcript = { model: SPEECH_MODELS[options.quality].name, language: options.language === 'auto' ? undefined : options.language, words: result.words };
      const ids = new Set(users.map((clip) => clip.id));
      endHistoryTransaction();
      pushHistorySnapshot(clipsRef.current);
      const next = clipsRef.current.map((clip) => (ids.has(clip.id) ? { ...clip, transcript: transcriptForClip(clip, transcript) } : clip));
      clipsRef.current = next;
      setClips(next);
      ensureToast(`Transcripcion lista: ${result.words.length} palabras.`);
      return { words: result.words.length, clipIds: [...ids] };
    } catch (error) {
      if (controller.signal.aborted) {
        ensureToast('Transcripcion cancelada.');
        return null;
      }
      ensureToast(`No se pudo transcribir: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      setSpeechJob(null);
    }
  }

  /** Captions from the transcript (transcribing first if needed). Replaces earlier auto captions. */
  async function addAutoCaptions(look: CaptionLook = speechOptions.look) {
    if (timelineWords(clipsRef.current).length === 0) {
      const done = await transcribeSpeech(selectedClip).catch(() => null);
      if (!done?.words) {
        return 0;
      }
    }
    const current = clipsRef.current;
    const groups = captionGroupsFor(current, look, projectFormat);
    if (groups.length === 0) {
      ensureToast('La transcripcion no tiene palabras dentro de los clips.');
      return 0;
    }
    const kept = current.filter((clip) => !isAutoCaption(clip) || isTrackLocked(clip.trackId));
    const start = groups[0].start;
    const end = groups[groups.length - 1].end;
    let trackId = freeCaptionTrack(tracks, kept, start, end, Array.from(lockedTrackIds), current.find(isAutoCaption)?.trackId);
    if (!trackId) {
      const count = tracks.filter((track) => track.label.startsWith('Subtitulos')).length;
      const track: EditorTrackDefinition = { id: `overlay-sub-${Date.now()}`, label: count ? `Subtitulos ${count + 1}` : 'Subtitulos', kind: 'overlay' };
      setTracks((list) => [track, ...list]);
      trackId = track.id;
    }
    const captions = buildCaptionClips(groups, look, projectFormat, trackId, createClipId, projectFps, undefined, speechOptions.keywords ? { auto: true } : undefined);
    endHistoryTransaction();
    pushHistorySnapshot(current);
    const next = [...kept, ...captions].sort(sortClips);
    clipsRef.current = next;
    setClips(next);
    setActiveSidebarSection('captions');
    ensureToast(`${captions.length} subtitulos creados desde la voz.`);
    return captions.length;
  }

  /** Cuts the time of these transcript words on all unlocked tracks and closes the gaps. */
  function removeTranscriptWords(words: TimelineWord[], message?: string) {
    if (words.length === 0) {
      return false;
    }
    const all = timelineWords(clipsRef.current);
    const trackIds = new Set(tracks.filter((track) => !isTrackLocked(track.id)).map((track) => track.id));
    const result = removeRanges(clipsRef.current, wordRanges(words, all), trackIds, createClipId, projectFps);
    if (!result) {
      ensureToast('Uno de los cortes pasa por una transicion. Quitala o ajusta la seleccion.');
      return false;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clipsRef.current);
    clipsRef.current = result.clips;
    setClips(result.clips);
    ensureToast(message ?? `${words.length} palabra(s) quitadas (${result.removed.toFixed(1)} s).`);
    return true;
  }

  function removeFillerWords() {
    const fillers = findFillers(timelineWords(clipsRef.current));
    if (fillers.length === 0) {
      ensureToast('No se encontraron muletillas.');
      return;
    }
    removeTranscriptWords(fillers, `${fillers.length} muletilla(s) quitadas.`);
  }

  function exportSubtitles(format: 'srt' | 'vtt') {
    const cues = clips
      .filter((clip) => clip.kind === 'text' && clip.caption && clip.text)
      .sort(sortClips)
      .map((clip) => ({ start: clip.startTime, end: clipEnd(clip), text: clip.text ?? '' }));
    if (cues.length === 0) {
      ensureToast('No hay subtitulos para exportar.');
      return;
    }
    const content = format === 'srt' ? toSrt(cues) : toVtt(cues);
    const url = URL.createObjectURL(new Blob([content], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName(format);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function applyCaptionStyleToAll(source: EditorClip) {
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips((current) =>
      current.map((clip) =>
        clip.kind === 'text' && clip.caption && clip.id !== source.id
          ? { ...clip, fontSize: source.fontSize, color: source.color, background: source.background, x: source.x, y: source.y, scale: source.scale, textStyle: source.textStyle ? { ...source.textStyle } : undefined }
          : clip,
      ),
    );
    ensureToast('Estilo aplicado a todos los subtitulos.');
  }

  /** Turns every cut of the track into a transition (overlap) of `duration` seconds. */
  function applyDissolveToTrack(source: EditorClip, duration: number, type: TransitionType = 'dissolve') {
    if (isTrackLocked(source.trackId)) {
      ensureToast('La pista esta bloqueada.');
      return;
    }
    const pairs = listCuts(clips, source.trackId).map((cut) => [cut.left.id, cut.right.id] as const);
    if (pairs.length === 0) {
      ensureToast('No hay cortes en esta pista. Junta dos clips (o superponlos) para crear una transicion.');
      return;
    }
    let next = clips;
    let count = 0;
    for (const [leftId, rightId] of pairs) {
      const result = createTransitionAtCut(next, leftId, rightId, duration, type, projectFps);
      if (result) {
        next = result;
        count += 1;
      }
    }
    if (count === 0) {
      ensureToast('Los clips son demasiado cortos para una transicion de esa duracion.');
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
    ensureToast(`Transicion aplicada en ${count} corte${count === 1 ? '' : 's'}.`);
  }

  /**
   * Transition from the panel or the inspector. Next to a cut it becomes an overlap with the
   * neighbor clip; on a free edge it animates the clip in or out (e.g. from black).
   */
  function applyClipTransition(clip: EditorClip, side: 'transitionIn' | 'transitionOut', value: ClipTransition | undefined) {
    if (isTrackLocked(clip.trackId)) {
      ensureToast('La pista esta bloqueada.');
      return;
    }
    const current = clipsRef.current;
    const live = current.find((entry) => entry.id === clip.id) ?? clip;

    if (side === 'transitionIn') {
      const outgoing = overlapBefore(current, live);
      if (outgoing) {
        if (!value) {
          endHistoryTransaction();
          pushHistorySnapshot(current);
          setClips(removeTransition(current, live.id, projectFps));
          return;
        }
        updateClip(live.id, { transitionIn: { type: value.type, duration: clipEnd(outgoing) - live.startTime } });
        return;
      }
      const cut = value ? listCuts(current, live.trackId).find((entry) => entry.right.id === live.id) : null;
      if (cut && value && isVisualClip(cut.left) && isVisualClip(live)) {
        const next = createTransitionAtCut(current, cut.left.id, live.id, value.duration, value.type, projectFps);
        if (next) {
          endHistoryTransaction();
          pushHistorySnapshot(current);
          setClips(next);
          ensureToast('Transicion creada: los clips ahora se superponen.');
          return;
        }
      }
    } else {
      const incoming = overlapAfter(current, live);
      if (incoming) {
        applyClipTransition(incoming, 'transitionIn', value);
        return;
      }
      const cut = value ? listCuts(current, live.trackId).find((entry) => entry.left.id === live.id) : null;
      if (cut && value && isVisualClip(cut.right) && isVisualClip(live)) {
        applyClipTransition(cut.right, 'transitionIn', value);
        return;
      }
    }
    updateClip(live.id, { [side]: value });
  }

  function addCaptionClip() {
    const cleanText = sanitizeText(captionDraft) || 'Nuevo subtitulo';
    const trackId = tracks.find((track) => track.kind === 'overlay')?.id ?? getDefaultTrackId('text');
    const clip: EditorClip = {
      id: createClipId(),
      name: `Sub: ${cleanText.slice(0, 18)}`,
      kind: 'text',
      trackId,
      startTime: playhead.get(),
      trimStart: 0,
      trimEnd: 3.5,
      duration: 3.5,
      volume: 1,
      muted: false,
      text: cleanText,
      fontSize: 34,
      color: '#ffffff',
      background: 'rgba(2, 6, 23, 0.74)',
      x: 0.5,
      y: 0.88,
      scale: 1,
      opacity: 1,
      rotation: 0,
      fadeIn: 0.12,
      fadeOut: 0.18,
      filter: 'none',
      ...CAPTION_STYLE,
    };

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return insertClipsWithoutOverlap(current, [clip]);
    });
    setSelectedClipId(clip.id);
    setActiveSidebarSection('captions');
    ensureToast('Subtitulo agregado en el playhead.');
  }

  function toggleClipReverse(target: EditorClip) {
    if (!isMediaClip(target)) {
      ensureToast('La reversa esta disponible para clips de video y audio.');
      return;
    }

    updateClip(target.id, { reversed: !target.reversed });
    ensureToast(!target.reversed ? 'Clip en reversa. El audio se silencia para evitar desincronizacion.' : 'Reversa desactivada.');
  }

  /** Media trims from the inspector: kept inside the source and the minimum length. */
  function clampClipTrims(clip: EditorClip): EditorClip {
    const speed = clipSpeed(clip);
    const maxEnd = isMediaClip(clip) ? clip.duration : Number.POSITIVE_INFINITY;
    const trimStart = clamp(clip.trimStart, 0, Math.max(0, maxEnd - MIN_CLIP_LENGTH * speed));
    const trimEnd = clamp(clip.trimEnd, trimStart + MIN_CLIP_LENGTH * speed, maxEnd);
    return { ...clip, trimStart, trimEnd, duration: isMediaClip(clip) ? clip.duration : Math.max(clip.duration, trimEnd) };
  }

  function updateClip(clipId: string, patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) {
    setClips((current) => {
      const target = current.find((clip) => clip.id === clipId);
      if (!target) {
        return current;
      }
      const moves = patch.trackId !== undefined || patch.startTime !== undefined || patch.trimStart !== undefined || patch.trimEnd !== undefined || patch.speed !== undefined;
      if (moves && (isTrackLocked(target.trackId) || (patch.trackId !== undefined && isTrackLocked(patch.trackId)))) {
        ensureToast('La pista esta bloqueada. Desbloqueala para editar el clip.');
        return current;
      }
      if (patch.trackId !== undefined && !getCompatibleTrackIds(target.kind).includes(patch.trackId)) {
        ensureToast('Ese clip no puede ir en esa pista.');
        return current;
      }

      let nextClip: EditorClip = { ...target, ...patch };
      if (patch.trimStart !== undefined || patch.trimEnd !== undefined) {
        nextClip = clampClipTrims(nextClip);
      }

      let next: EditorClip[];
      if (patch.trackId !== undefined || patch.startTime !== undefined) {
        const staged = current.map((clip) => (clip.id === clipId ? { ...nextClip, trackId: target.trackId, startTime: target.startTime } : clip));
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
          ensureToast('No cabe: se superpondria demasiado con otro clip de la pista.');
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
        ensureToast('La pista esta bloqueada. Desbloqueala para eliminar el clip.');
        return current;
      }

      endHistoryTransaction();
      pushHistorySnapshot(current);
      if (target) {
        revokeClipResources([target], current.filter((clip) => clip.id !== clipId));
      }
      return current.filter((clip) => clip.id !== clipId);
    });
    setSelectedClipId((current) => (current === clipId ? null : current));
  }

  function deleteSelectedClips(ripple = false) {
    const ids = selectedClipIds.size > 0 ? selectedClipIds : selectedClipId ? new Set([selectedClipId]) : new Set<string>();
    const deletableIds = new Set([...ids].filter((id) => {
      const clip = clips.find((entry) => entry.id === id);
      return clip && !isTrackLocked(clip.trackId);
    }));

    if (deletableIds.size === 0) {
      ensureToast('No hay clips desbloqueados seleccionados.');
      return;
    }

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      const removed = current.filter((clip) => deletableIds.has(clip.id));
      revokeClipResources(removed, current.filter((clip) => !deletableIds.has(clip.id)));
      return ripple ? rippleDelete(current, deletableIds, projectFps) : current.filter((clip) => !deletableIds.has(clip.id));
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
      ensureToast('La pista esta bloqueada. Desbloqueala para cortar.');
      return;
    }

    const pieces = splitClipAt(source, snapToFrame(playhead.get(), projectFps), createClipId());
    if (!pieces) {
      ensureToast('Mueve el cabezal dentro del clip para poder cortarlo.');
      return;
    }

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return current.flatMap((clip) => (clip.id === clipId ? pieces : clip)).sort(sortClips);
    });
    setSelectedClipId(pieces[1].id);
    ensureToast('Clip dividido en el cabezal actual.');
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
      return fail('Selecciona un clip de video y pon el cabezal dentro de el (fuera de una transicion) para congelar el cuadro.');
    }
    if (isTrackLocked(source.trackId)) {
      return fail('La pista esta bloqueada. Desbloqueala para congelar el cuadro.');
    }
    let still: { blob: Blob; url: string; assetId?: string };
    try {
      const png = await grabVideoFrame(source.blob, mediaTimeAt(source, at - source.startTime));
      still = { blob: png, url: URL.createObjectURL(png), assetId: await registerAsset(png, `congelado-${Math.round(at * 1000)}.png`) };
    } catch {
      return fail('No fue posible leer ese cuadro del video.');
    }
    const current = clipsRef.current;
    const result = insertFreezeFrame(current, clipId, at, length, still, createClipId, projectFps, lockedTrackIds);
    if (!result) {
      return fail('No se pudo congelar aqui: una pista bloqueada o una transicion choca con el tiempo agregado.');
    }
    endHistoryTransaction();
    pushHistorySnapshot(current);
    flushSync(() => {
      setClips(result.clips);
      setSelectedClipId(result.frameId);
    });
    const message = `Cuadro congelado ${result.length.toFixed(1)} s. Lo que sigue se movio para mantener la sincronia.`;
    ensureToast(message);
    return { ok: true as const, message, frameId: result.frameId, length: result.length };
  }

  /** Auto zoom on a screen recording (or removes it), through the same tool the AI uses. */
  /** Voice-over status line while a voice is being generated (null when idle). */
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);

  function describeVoiceProgress(progress: SpeakProgress) {
    if (progress.phase === 'download') {
      return `Descargando la voz (solo la primera vez): ${Math.round((progress.loaded / Math.max(1, progress.total)) * 100)}%`;
    }
    if (progress.phase === 'loading') {
      return 'Preparando la voz...';
    }
    return `Generando la voz: frase ${progress.done + 1} de ${progress.total}`;
  }

  /** Spoken audio as a new clip (not placed). Used by the add_voiceover tool. */
  async function speakToClip(text: string, speed?: number, voice?: string) {
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    setVoiceStatus('Preparando la voz...');
    try {
      const { blob, duration } = await synthesizeSpeech(text, { speed, voice }, (progress) => setVoiceStatus(describeVoiceProgress(progress)), controller.signal);
      const name = `Voz: ${text.replace(/\s+/g, ' ').trim().slice(0, 28)}`;
      return await createClipFromBlob(new File([blob], `${name}.wav`, { type: 'audio/wav' }), name, 'audio', false, duration);
    } finally {
      voiceAbortRef.current = null;
      setVoiceStatus(null);
    }
  }

  async function generateVoiceover(text: string, speed: number, voice: string) {
    const env = agentEnvRef.current;
    if (!env || !text.trim()) {
      return;
    }
    const result = await runTool('add_voiceover', { text, speed, voice }, env);
    if (result.ok) {
      const duration = (result.data as { duration?: number } | undefined)?.duration ?? 0;
      ensureToast(`Voz agregada (${duration.toFixed(1)} s). Para subtitularla usa Subtitulos automaticos.`);
    } else if (!/cancel/i.test(result.message)) {
      ensureToast(`No fue posible generar la voz: ${result.message}`);
    }
  }

  async function denoiseClip(clipId: string) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    ensureToast('Limpiando la voz...');
    const result = await runTool('denoise_voice', { clipId }, env);
    ensureToast(result.ok ? 'Voz limpia: el audio nuevo quedo en su lugar y el original en silencio. Deshaz con Ctrl/Cmd + Z.' : `No fue posible limpiar la voz: ${result.message}`);
  }

  /** Cover image of the frame at the playhead (Export dialog). */
  async function downloadCover(title: string) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const result = await runTool('export_cover', { time: playhead, ...(title.trim() ? { title } : {}) }, env);
    ensureToast(result.ok ? 'Portada descargada.' : `No se pudo crear la portada: ${result.message}`);
  }

  /** A sound effect at the playhead (Audio panel). */
  async function addSoundEffect(sound: SfxSound) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    setSfxBusy(true);
    const result = await runTool('add_sfx', { sound, times: [playhead] }, env).finally(() => setSfxBusy(false));
    if (!result.ok) {
      ensureToast(`No se pudo agregar el efecto: ${result.message}`);
    }
  }

  /** Sound effects on every cut and animated graphic, or none (Audio panel). */
  async function autoSoundEffects(density: 'light' | 'normal' | 'none') {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    setSfxBusy(true);
    const result = await runTool('auto_sfx', { density }, env).finally(() => setSfxBusy(false));
    ensureToast(result.ok ? (density === 'none' ? 'Efectos automaticos quitados.' : `Listo: ${(result.data as { clipIds: string[] }).clipIds.length} efectos de sonido. Deshaz con Ctrl/Cmd + Z.`) : 'Agrega primero los videos o graficos: los efectos marcan sus cortes y apariciones.');
  }

  /** One visual style for the whole video (Motion panel). */
  async function applyVideoStyle(styleId: string) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const result = await runTool('apply_video_style', { style: styleId }, env);
    ensureToast(result.ok ? `Estilo aplicado. Deshaz con Ctrl/Cmd + Z.` : `No fue posible aplicar el estilo: ${result.message}`);
  }

  /** FCPXML or EDL for DaVinci, Final Cut or Premiere (export dialog). */
  async function exportInterchange(format: 'fcpxml' | 'edl', media: boolean) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const result = await runTool('export_timeline', { format, media }, env);
    if (!result.ok) {
      ensureToast(`No fue posible exportar la timeline: ${result.message}`);
      return;
    }
    const { skipped } = result.data as { skipped: { generated: number; reversed: number; offMainTrack: number } };
    const notes = [
      skipped.generated ? `${skipped.generated} motion graphics o capas de ajuste no se incluyen` : '',
      skipped.reversed ? `${skipped.reversed} clip(s) en reversa no se incluyen` : '',
      skipped.offMainTrack ? `${skipped.offMainTrack} clip(s) fuera de la pista principal no van en el EDL` : '',
    ].filter(Boolean);
    ensureToast(`${format.toUpperCase()} descargado. Abrelo en tu otro editor y vuelve a vincular los medios.${notes.length ? ` ${notes.join('; ')}.` : ''}`);
  }

  async function autoZoom(clipId: string, strength: number | null) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    if (strength !== null) {
      ensureToast('Buscando donde cambia la pantalla...');
    }
    const result = await runTool('auto_zoom', strength === null ? { clipId, remove: true } : { clipId, strength }, env);
    const zooms = (result.data as { zooms?: unknown[] | number } | undefined)?.zooms;
    ensureToast(
      !result.ok
        ? 'No fue posible analizar este video.'
        : strength === null
          ? 'Zoom automatico quitado.'
          : Array.isArray(zooms)
            ? `${zooms.length} zoom${zooms.length === 1 ? '' : 's'} agregado${zooms.length === 1 ? '' : 's'}. Ajustalos con los keyframes de escala y posicion.`
            : 'No hubo zonas de actividad para hacer zoom (la pantalla casi no cambia o solo hay desplazamiento).',
    );
  }

  /** Moves the selected clips (or `clipId`) by a number of frames. */
  function nudgeClips(frames: number, clipId?: string) {
    const ids = clipId ? new Set([clipId]) : selectedClipIds.size > 0 ? new Set(selectedClipIds) : selectedClipId ? new Set([selectedClipId]) : new Set<string>();
    const movable = new Set([...ids].filter((id) => {
      const clip = clips.find((entry) => entry.id === id);
      return clip && !isTrackLocked(clip.trackId);
    }));
    if (movable.size === 0) {
      return;
    }
    const next = moveClipsBy(clips, movable, frames / projectFps, projectFps);
    if (!next) {
      ensureToast('No hay espacio: el clip chocaria con otro.');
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
      ensureToast('Ese largo no es posible: limite del medio o de la pista.');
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
    const target = direction > 0 ? points.find((point) => point > here + 1e-6) : [...points].reverse().find((point) => point < here - 1e-6);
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
    ensureToast('Clip copiado.');
  }

  function pasteClip() {
    const source = clipboardRef.current;
    if (!source) {
      ensureToast('No hay clip copiado.');
      return;
    }

    const trackId = resolveInsertTrackId(source.kind, source.trackId);
    if (isTrackLocked(trackId)) {
      ensureToast('El track de destino esta bloqueado.');
      return;
    }

    const clone = { ...cloneClipForInsertion(source, Math.max(0, playhead.get())), trackId };
    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return insertClipsWithoutOverlap(current, [clone]);
    });
    setSelectedClipId(clone.id);
    ensureToast('Clip pegado en el playhead.');
  }

  function commitTimelineTimeInput() {
    const parsed = parseTimecode(timelineTimeInput, projectFps);
    if (parsed === null) {
      setTimelineTimeInput(formatTimecode(currentTime, projectFps));
      ensureToast('Usa un tiempo valido: 00:00:12:15, 12.5, 1:02 o 45f.');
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

  function addTrack(kind: EditorTrackDefinition['kind'], position: 'top' | 'bottom' | 'lowest' = 'top') {
    const prefix = kind === 'audio' ? 'audio' : kind === 'overlay' ? 'overlay' : 'video';
    const count = tracks.filter((track) => track.kind === kind).length + 1;
    const id = `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const label = kind === 'audio' ? `A${count} Audio` : kind === 'overlay' ? `T${count} Texto` : `V${count} Video`;

    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setTracks((current) => insertTrack(current, { id, label, kind }, position));
    ensureToast(`Canal agregado: ${label}.`);
    return id;
  }

  function removeTrack(trackId: EditorTrackId) {
    const track = tracks.find((entry) => entry.id === trackId);
    if (!track) {
      return;
    }

    if (clips.some((clip) => clip.trackId === trackId)) {
      ensureToast('No se puede quitar un canal con clips. Mueve o elimina sus clips primero.');
      return;
    }

    if (tracks.filter((entry) => entry.kind === track.kind).length <= 1) {
      ensureToast('Debe quedar al menos un canal de ese tipo.');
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
    ensureToast(`Canal quitado: ${track.label}.`);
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
        ensureToast('Pista desbloqueada.');
      } else {
        next.add(trackId);
        ensureToast('Pista bloqueada para evitar cambios accidentales.');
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
    ensureToast(mode === 'free' ? 'Modo libre: los clips quedan donde los sueltas.' : 'Modo ripple: insertar empuja y mover no deja huecos.');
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
      ensureToast(next ? 'Snap activado.' : 'Snap desactivado.');
      return next;
    });
  }

  /** Proxies are shared by every clip cut from the same media. */
  function proxyKey(clip: EditorClip) {
    return clip.assetId ?? clip.url ?? clip.id;
  }

  /** Swaps the preview element of the clips that use `key`, keeping the playhead. */
  function refreshProxyNodes(key?: string) {
    // The next render's sync effect recreates the elements and seeks them to the playhead.
    releaseClipNodes(clipsRef.current.filter((clip) => clip.kind === 'video' && (!key || proxyKey(clip) === key)));
  }

  /** Makes (or loads the saved) preview proxy of a heavy video; runs one at a time. */
  function ensureProxy(clip: EditorClip) {
    const key = proxyKey(clip);
    const blob = clip.blob;
    if (clip.kind !== 'video' || !blob || proxyStartedRef.current.has(key)) {
      return;
    }
    proxyStartedRef.current.add(key);
    setProxyStatus((current) => ({ ...current, [key]: 0 }));
    proxyQueueRef.current = proxyQueueRef.current.then(async () => {
      try {
        const info = await probeVideo(blob);
        if (!info || !needsProxy(info)) {
          setProxyStatus((current) => ({ ...current, [key]: 'none' }));
          return;
        }
        let proxy: Blob | null = null;
        if (clip.assetId) {
          const saved = (await mediaStore.listAssets().catch(() => [])).find((asset) => asset.status === 'ready' && asset.extra?.proxyOf === clip.assetId);
          proxy = saved ? await mediaStore.getFile(saved.id) : null;
        }
        if (!proxy) {
          proxy = await createProxy(blob, info, { onProgress: (progress) => setProxyStatus((current) => ({ ...current, [key]: Math.min(0.99, progress) })) });
          if (proxy && clip.assetId) {
            await mediaStore.putBlob(proxy, { name: `proxy-${clip.name}`, extra: { proxyOf: clip.assetId } }).catch(() => undefined);
          }
        }
        if (!proxy) {
          setProxyStatus((current) => ({ ...current, [key]: 'failed' }));
          return;
        }
        proxiesRef.current.set(key, URL.createObjectURL(proxy));
        setProxyStatus((current) => ({ ...current, [key]: 'ready' }));
        if (useProxiesRef.current) {
          refreshProxyNodes(key);
        }
      } catch {
        setProxyStatus((current) => ({ ...current, [key]: 'failed' }));
      }
    });
  }

  function setProxiesEnabled(next: boolean) {
    if (next === useProxiesRef.current) {
      return;
    }
    setUseProxies(next);
    useProxiesRef.current = next;
    window.localStorage.setItem('studio-recorder-proxies', String(next));
    refreshProxyNodes();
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

    await shell.requestFullscreen().catch(() => ensureToast('No fue posible abrir pantalla completa.'));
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

    await shell.requestFullscreen().catch(() => ensureToast('No fue posible abrir el editor en pantalla completa.'));
  }

  function openSidebarSection(sectionId: SidebarSection) {
    setActiveSidebarSection(sectionId);
    setSidebarExpanded(true);
  }

  function cleanClipForStorage(clip: EditorClip) {
    return { ...clip, url: undefined, blob: undefined, text: clip.text ? sanitizeText(clip.text) : clip.text };
  }

  /** The open timeline as sequence data (to stash it when another sequence opens). */
  function captureSequenceData(): SequenceData {
    return {
      format: projectFormat,
      fps: projectFps,
      markers: markersRef.current,
      inPoint,
      outPoint,
      tracks: tracksRef.current,
      trackVolumes,
      trackPans,
      trackDucking,
      mutedTrackIds: Array.from(mutedTrackIds),
      soloTrackIds: Array.from(soloTrackIds),
      lockedTrackIds: Array.from(lockedTrackIds),
      collapsedTrackIds: Array.from(collapsedTrackIds),
      clips: clipsRef.current,
    };
  }

  function applySequenceData(data: SequenceData) {
    const nextTracks = data.tracks.length ? data.tracks : [...EDITOR_TRACKS];
    setProjectFormat(data.format);
    projectFormatRef.current = data.format;
    setProjectFps(normalizeFps(data.fps));
    setMarkers(data.markers);
    markersRef.current = data.markers;
    setInPoint(data.inPoint);
    setOutPoint(data.outPoint);
    setMarkerPopover(null);
    setTracks(nextTracks);
    tracksRef.current = nextTracks;
    setTrackVolumes(data.trackVolumes);
    setTrackPans(data.trackPans);
    setTrackDucking(data.trackDucking);
    setMutedTrackIds(new Set(data.mutedTrackIds));
    setSoloTrackIds(new Set(data.soloTrackIds));
    setLockedTrackIds(new Set(data.lockedTrackIds));
    setCollapsedTrackIds(new Set(data.collapsedTrackIds));
    setClips(data.clips);
    clipsRef.current = data.clips;
    setSelectedClipIds(new Set());
    setSelectedClipId(data.clips[0]?.id ?? null);
  }

  /**
   * Opens `targetId` from `list` (the current list, maybe with a new sequence): the open
   * timeline and its undo history are stashed, the target's come back.
   */
  function openSequenceFrom(list: EditorSequence[], targetId: string, message?: string) {
    const target = list.find((sequence) => sequence.id === targetId);
    if (!target?.data) {
      return false;
    }
    endHistoryTransaction();
    pauseAllMedia();
    const current = captureSequenceData();
    const history = takeHistory();
    releaseClipNodes(clipsRef.current);
    const next: EditorSequence[] = list.map((sequence) =>
      sequence.id === targetId ? { id: sequence.id, name: sequence.name, data: null } : !sequence.data ? { ...sequence, data: current, history } : sequence,
    );
    // The ref first: URL guards must already see the stashed timeline.
    sequencesRef.current = next;
    flushSync(() => {
      setIsPlaying(false);
      setSequences(next);
      applySequenceData(target.data!);
    });
    putHistory(target.history);
    flushSync(() => seekTo(Math.min(playhead.get(), sequenceEnd(target.data!.clips))));
    ensureToast(message ?? `Secuencia "${target.name}" abierta.`);
    return true;
  }

  function openSequence(ref: string) {
    const target = findSequence(sequencesRef.current, ref);
    if (!target) {
      return null;
    }
    if (target.data) {
      openSequenceFrom(sequencesRef.current, target.id);
    }
    return target;
  }

  /** A new sequence (a copy of the open one, maybe in another format, or empty), opened at once. */
  function createSequence(mode: NewSequenceMode, name?: string) {
    const list = sequencesRef.current;
    if (list.length >= MAX_SEQUENCES) {
      ensureToast(`Maximo ${MAX_SEQUENCES} secuencias por proyecto.`);
      return null;
    }
    const current = captureSequenceData();
    const activeName = list.find((sequence) => !sequence.data)?.name ?? 'Secuencia';
    const data = mode.kind === 'duplicate' ? duplicateSequenceData(current, mode.format) : emptySequenceData(current, mode.format);
    const fallback = mode.kind === 'duplicate' ? (mode.format && mode.format !== current.format ? `${activeName} ${mode.format}` : `${activeName} (copia)`) : undefined;
    const entry: EditorSequence = { id: createSequenceId(), name: uniqueSequenceName(list, name ?? fallback), data };
    openSequenceFrom([...list, entry], entry.id, `Secuencia "${entry.name}" creada${data.format !== current.format ? ` en ${data.format}` : ''}.`);
    return entry;
  }

  function renameSequence(id: string, name: string) {
    const list = sequencesRef.current;
    const target = list.find((sequence) => sequence.id === id);
    const others = list.filter((sequence) => sequence.id !== id);
    if (!target || !name.trim()) {
      return null;
    }
    const finalName = uniqueSequenceName(others, name);
    const next = list.map((sequence) => (sequence.id === id ? { ...sequence, name: finalName } : sequence));
    sequencesRef.current = next;
    flushSync(() => setSequences(next));
    return finalName;
  }

  /** Removes a sequence (opening a neighbour first if it is the open one). Not undoable. */
  function deleteSequence(id: string) {
    const list = sequencesRef.current;
    const index = list.findIndex((sequence) => sequence.id === id);
    if (index === -1 || list.length <= 1) {
      return false;
    }
    if (!list[index].data) {
      openSequenceFrom(list, (list[index + 1] ?? list[index - 1]).id);
    }
    const name = list[index].name;
    // Object URLs of the removed timeline are left alone: the media pool may still show them.
    const next = sequencesRef.current.filter((sequence) => sequence.id !== id);
    sequencesRef.current = next;
    flushSync(() => setSequences(next));
    ensureToast(`Secuencia "${name}" eliminada.`);
    return true;
  }

  /** The sequence list for the AI tools (the open one from the live refs). */
  function describeSequences() {
    return sequencesRef.current.map((sequence) => {
      const sequenceClips = sequence.data?.clips ?? clipsRef.current;
      return {
        id: sequence.id,
        name: sequence.name,
        active: !sequence.data,
        format: sequence.data?.format ?? projectFormatRef.current,
        duration: sequenceEnd(sequenceClips),
        clips: sequenceClips.length,
      };
    });
  }

  /** Clips of the sequences that are not open (for saving and .srproj files). */
  function stashedSequenceClips() {
    return sequencesRef.current.flatMap((sequence) => sequence.data?.clips ?? []);
  }

  /** Stores media of stashed sequences that is not in the media store yet. */
  async function persistStashedSequences() {
    const list = sequencesRef.current;
    let changed = false;
    const next: EditorSequence[] = [];
    for (const sequence of list) {
      if (!sequence.data || sequence.data.clips.every((clip) => clip.assetId || !clip.blob)) {
        next.push(sequence);
        continue;
      }
      next.push({ ...sequence, data: { ...sequence.data, clips: await ensureClipAssets(sequence.data.clips) } });
      changed = true;
    }
    if (changed) {
      sequencesRef.current = next;
      setSequences(next);
    }
  }

  function restoreSequences(project: ProjectRecord, files: Map<string, Blob>) {
    const urls = new Map<Blob, string>();
    const restored = hydrateSequences(project.sequences, files, (blob) => {
      let url = urls.get(blob);
      if (!url) {
        url = URL.createObjectURL(blob);
        urls.set(blob, url);
      }
      return url;
    });
    const next = restored ?? initialSequences();
    sequencesRef.current = next;
    setSequences(next);
  }

  function createProjectRecord(id: string, name: string, createdAt = new Date().toISOString()): ProjectRecord {
    return {
      id,
      name,
      createdAt,
      updatedAt: new Date().toISOString(),
      duration: totalDuration,
      format: projectFormat,
      fps: projectFps,
      markers,
      inPoint,
      outPoint,
      tracks,
      trackVolumes,
      trackPans,
      trackDucking,
      mutedTrackIds: Array.from(mutedTrackIds),
      soloTrackIds: Array.from(soloTrackIds),
      lockedTrackIds: Array.from(lockedTrackIds),
      snapEnabled,
      collapsedTrackIds: Array.from(collapsedTrackIds),
      clips: clips.map(cleanClipForStorage),
      sequences: sequencesRef.current.length > 1 ? serializeSequences(sequencesRef.current, cleanClipForStorage) : undefined,
      poolAssets: mediaPool.flatMap((entry) => (entry.template.assetId ? [poolAssetRecord(entry, entry.template.assetId)] : [])),
    };
  }

  function poolAssetRecord(entry: MediaPoolEntry, assetId: string): PoolAssetRecord {
    return { assetId, name: entry.template.name, kind: entry.template.kind, duration: entry.template.duration };
  }

  /**
   * Pool media for a save or .srproj: copies media that is not yet in the local store and
   * returns every entry (used on the timeline or not) with its blob.
   */
  async function collectPoolAssets(persistedClips: EditorClip[]) {
    const assetByBlob = new Map<Blob, string>();
    persistedClips.forEach((clip) => clip.blob && clip.assetId && assetByBlob.set(clip.blob, clip.assetId));
    const result: Array<{ record: PoolAssetRecord; blob: Blob }> = [];
    const assigned = new Map<string, string>();
    for (const entry of mediaPoolRef.current) {
      const blob = entry.template.blob;
      if (!blob) {
        continue;
      }
      let assetId = entry.template.assetId ?? assetByBlob.get(blob);
      if (!assetId) {
        assetId = (await mediaStore.putBlob(blob, { name: entry.template.name })).id;
        assetByBlob.set(blob, assetId);
      }
      if (assetId !== entry.template.assetId) {
        assigned.set(entry.key, assetId);
      }
      result.push({ record: poolAssetRecord(entry, assetId), blob });
    }
    if (assigned.size > 0) {
      setMediaPool((current) => current.map((entry) => (assigned.has(entry.key) ? { ...entry, template: { ...entry.template, assetId: assigned.get(entry.key) } } : entry)));
    }
    return result;
  }

  /** Replaces the pool with a loaded project's media (clips add their own entries after). */
  function restorePool(records: PoolAssetRecord[], files: Map<string, Blob>) {
    mediaPoolRef.current.forEach((entry) => entry.template.url && URL.revokeObjectURL(entry.template.url));
    removedPoolKeysRef.current.clear();
    const entries: MediaPoolEntry[] = [];
    for (const record of records) {
      const blob = files.get(record.assetId);
      if (!blob || entries.some((entry) => entry.key === record.assetId)) {
        continue;
      }
      // Same key as the clips that share this Blob (see poolKeyFor).
      blobKeys.set(blob, record.assetId);
      entries.push({ key: record.assetId, template: poolTemplate(record.assetId, blob, record) });
    }
    setMediaPool(entries);
  }

  /** Copies media of clips that are not yet in the local media store (e.g. after a failed import copy). */
  async function ensureClipAssets(currentClips: EditorClip[]) {
    const assetIdByBlob = new Map<Blob, string>();
    let changed = false;
    const next: EditorClip[] = [];

    for (const clip of currentClips) {
      if (clip.assetId || !clip.blob) {
        next.push(clip);
        continue;
      }

      let assetId = assetIdByBlob.get(clip.blob);
      if (!assetId) {
        assetId = (await mediaStore.putBlob(clip.blob, { name: clip.name })).id;
        assetIdByBlob.set(clip.blob, assetId);
      }
      next.push({ ...clip, assetId });
      changed = true;
    }

    if (changed) {
      const byClipId = new Map(next.map((clip) => [clip.id, clip.assetId]));
      skipHistoryRef.current = true;
      setClips((current) => current.map((clip) => (clip.assetId ? clip : { ...clip, assetId: byClipId.get(clip.id) })));
      skipHistoryRef.current = false;
    }

    return next;
  }

  async function autoSaveProject() {
    if ((clips.length === 0 && stashedSequenceClips().length === 0) || savingProject) {
      return;
    }

    // Autosave writes a separate draft: it never overwrites the saved project.
    const draftId = draftIdFor(currentProjectId);
    const existingDraft = projects.find((project) => project.id === draftId);
    const record: ProjectRecord = {
      ...createProjectRecord(draftId, projectName || 'Proyecto sin titulo', existingDraft?.createdAt),
      draftOf: currentProjectId,
    };

    try {
      // Only the project document is written; media already lives in the media store.
      await studioStorage.saveProject(record);
      setProjects((current) => [record, ...current.filter((project) => project.id !== record.id)].sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)));
    } catch {
      // Auto-save must not interrupt the editing workflow.
    }
  }

  function deliverExport(blob: Blob, fileName: string) {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    setExportUrl(url);
    const result = { url, fileName, sizeBytes: blob.size, seconds: (performance.now() - exportStartedAtRef.current) / 1000 };
    setExportResult(result);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    ensureToast('Exportacion lista. Descarga iniciada.');
    return result;
  }

  function exportFileName(extension: string) {
    const safeName = projectName.trim().replace(/[^a-z0-9-_ ]/gi, '').replace(/\s+/g, '-').toLowerCase() || 'studio-recorder';
    return `${safeName}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${extension}`;
  }

  /**
   * Renders the timeline to a file. Without `request` it uses the export dialog settings; the AI
   * tools pass their own settings and range, and get the result (or an error) back.
   */
  async function exportTimeline(request?: { settings: ExportSettings; range: { start: number; end: number } | null }) {
    if (totalDuration === 0) {
      ensureToast('No hay contenido en la timeline para exportar.');
      if (request) {
        throw new Error('The timeline is empty.');
      }
      return null;
    }
    if (exporting) {
      if (request) {
        throw new Error('An export is already running.');
      }
      return null;
    }

    exportStartedAtRef.current = performance.now();
    setExportResult(null);

    const settings = request?.settings ?? exportSettings;
    const range = request ? request.range : exportRangeOnly ? resolveRange(inPoint, outPoint, totalDuration, projectFps) : null;
    if (!supportsWebCodecsExport()) {
      if (request) {
        throw new Error('This browser cannot export in the background (needs WebCodecs: Chrome, Edge or Safari 17+). Export from the editor instead.');
      }
      if (range) {
        ensureToast('Este navegador exporta la timeline completa: el rango I/O necesita WebCodecs.');
      }
      exportTimelineRealtime();
      return;
    }

    pauseAllMedia();
    setIsPlaying(false);
    // The previous export file is no longer offered for download.
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
    await cleanupStaleExports();
    const controller = new AbortController();
    exportAbortControllerRef.current = controller;
    setExporting(true);
    setExportProgress(0);
    setExportStage('Preparando');

    const hasSolo = soloTrackIds.size > 0;
    try {
      const result = await runWebCodecsExport({
        clips: range ? clipsInRange(clips, range, createClipId) : clips,
        duration: range ? range.end - range.start : totalDuration,
        format: projectFormat,
        baseWidth: previewSize.width,
        resolution: settings.resolution,
        fps: settings.fps,
        container: settings.container,
        quality: settings.quality,
        getBlob: (clip) => clip.blob ?? null,
        trackOrder: getTrackOrder,
        trackMix: (trackId) => ({
          gain: getTrackVolume(trackId),
          pan: getTrackPan(trackId),
          audible: !mutedTrackIds.has(trackId) && (!hasSolo || soloTrackIds.has(trackId)),
          duck: trackDucking[trackId] ?? null,
        }),
        signal: controller.signal,
        onProgress: (progress, stage) => {
          setExportProgress(progress);
          setExportStage(stage);
        },
      });
      if (!controller.signal.aborted) {
        return deliverExport(result.blob, exportFileName(result.extension));
      }
      if (request) {
        throw new Error('The export was cancelled.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error);
        ensureToast(`No se pudo exportar: ${message}`);
      }
      if (request) {
        throw error;
      }
    } finally {
      if (exportAbortControllerRef.current === controller) {
        exportAbortControllerRef.current = null;
      }
      setExporting(false);
      setExportStage(null);
      setExportProgress(0);
    }
  }

  /** Fallback without WebCodecs: plays the timeline and records the preview canvas. */
  function exportTimelineRealtime() {
    const canvas = canvasRef.current;
    const destination = audioDestinationRef.current;
    if (!canvas) {
      return;
    }

    const recorder = new RecorderPipeline();
    exportRecorderRef.current = recorder;
    exportAbortControllerRef.current = new AbortController();
    exportFormatRef.current = exportFormat;
    recorder.start(canvas.captureStream(30), destination?.stream.getAudioTracks()[0] ?? null);
    setCurrentTime(0);
    setExporting(true);
    setExportProgress(0.1);
    setExportStage(exportFormat === 'mp4' ? 'Grabando la timeline (luego se convierte a MP4)' : 'Grabando la timeline en tiempo real');
    setIsPlaying(true);
  }

  function cancelExport() {
    exportAbortControllerRef.current?.abort();
    exportAbortControllerRef.current = null;
    exportRecorderRef.current?.dispose();
    exportRecorderRef.current = null;
    pauseAllMedia();
    setIsPlaying(false);
    setExporting(false);
    setExportStage(null);
    setExportProgress(0);
    ensureToast('Exportacion cancelada.');
  }

  // ----- AI agent tools (window.studioRecorder and WebMCP; see src/features/agent) -----
  async function waitForPreviewFrame(time: number) {
    const deadline = performance.now() + 3000;
    for (;;) {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      await new Promise((resolve) => setTimeout(resolve, 60));
      const pending = getPreviewLayers(time).some((layer) => {
        if (layer.clip.kind !== 'video') {
          return false;
        }
        const video = getMediaNode(layer.clip)?.element as HTMLVideoElement | undefined;
        return !video || video.seeking || video.readyState < 2;
      });
      if (!pending || performance.now() > deadline) {
        return;
      }
    }
  }

  agentEnvRef.current = {
    getState: () => {
      const current = clipsRef.current;
      return {
        name: projectName,
        format: projectFormat,
        fps: projectFps,
        playhead: playhead.get(),
        duration: current.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0),
        isPlaying,
        clips: current,
        tracks: tracksRef.current,
        lockedTrackIds: Array.from(lockedTrackIds),
        markers: markersRef.current,
        inPoint,
        outPoint,
        media: mediaPoolRef.current.flatMap((entry) =>
          entry.template.kind === 'video' || entry.template.kind === 'audio' || entry.template.kind === 'image'
            ? [{ id: entry.template.id, name: entry.template.name, kind: entry.template.kind, duration: Math.round(entry.template.duration * 1000) / 1000 }]
            : [],
        ),
        selectedClipIds: selectedClipIds.size > 0 ? Array.from(selectedClipIds) : selectedClipId ? [selectedClipId] : [],
        sequences: describeSequences(),
      };
    },
    commit: (changes) => {
      // flushSync: the next tool call must see this change in clipsRef.
      flushSync(() => {
        const current = clipsRef.current;
        endHistoryTransaction();
        pushHistorySnapshot(current);
        if (changes.clips) {
          const next = changes.clips;
          const kept = new Set(next.map((clip) => clip.id));
          revokeClipResources(current.filter((clip) => !kept.has(clip.id)), next);
          setClips(next);
          clipsRef.current = next;
        }
        if (changes.markers) {
          setMarkers(changes.markers);
          markersRef.current = changes.markers;
        }
        if (changes.inPoint !== undefined) {
          setInPoint(changes.inPoint);
        }
        if (changes.outPoint !== undefined) {
          setOutPoint(changes.outPoint);
        }
        if (changes.select) {
          setSelectedClipIds(new Set(changes.select));
          setSelectedClipId(changes.select[0] ?? null);
        }
      });
    },
    makeId: (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    mediaTemplate: (mediaId) => {
      const template = mediaPoolRef.current.find((entry) => entry.template.id === mediaId)?.template;
      if (!template) {
        return null;
      }
      return { ...template, url: template.blob ? URL.createObjectURL(template.blob) : template.url };
    },
    seek: (time) => flushSync(() => seekTo(time)),
    play: () => {
      if (!isPlaying) {
        togglePlayback();
      }
    },
    pause: () => pausePlayback(),
    undo: () => {
      let done = false;
      flushSync(() => {
        done = undoLastChange();
      });
      return done;
    },
    redo: () => {
      let done = false;
      flushSync(() => {
        done = redoLastChange();
      });
      return done;
    },
    normalize: async (clipId, target) => {
      const clip = clipsRef.current.find((entry) => entry.id === clipId);
      if (!clip) {
        throw new Error(`No clip "${clipId}".`);
      }
      await normalizeClip(clip, target as LoudnessTarget);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const gainDb = clipsRef.current.find((entry) => entry.id === clipId)?.audio?.gainDb;
      if (gainDb === undefined) {
        throw new Error('No audio found to normalize in this clip.');
      }
      return `Gain set to ${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)} dB (target ${target}).`;
    },
    exportVideo: async (options) => {
      const range = options.start !== undefined || options.end !== undefined ? { start: options.start ?? 0, end: options.end ?? totalDuration } : null;
      if (range && range.end - range.start < 0.1) {
        throw new Error('end must be after start.');
      }
      const result = await exportTimeline({ settings: { container: options.format, resolution: options.resolution, fps: options.fps, quality: 'standard' }, range });
      if (!result) {
        throw new Error('The export did not finish.');
      }
      return { fileName: result.fileName, sizeBytes: result.sizeBytes, seconds: Math.round(result.seconds * 10) / 10 };
    },
    download: (fileName, content, type) => {
      const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type: type ?? 'text/plain' }) : content);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    },
    saveProject: async (name) => {
      const finalName = (name ?? projectName).trim() || 'Proyecto sin titulo';
      if (!(await saveProject(finalName))) {
        throw new Error('The project could not be saved (is the timeline empty?).');
      }
      return `Project saved as "${finalName}" in this browser.`;
    },
    sequences: {
      create: ({ name, from, format }) => {
        const created = createSequence(from === 'empty' ? { kind: 'empty', format } : { kind: 'duplicate', format }, name);
        return created ? (describeSequences().find((sequence) => sequence.id === created.id) ?? null) : null;
      },
      open: (ref) => {
        const target = openSequence(ref);
        return target ? (describeSequences().find((sequence) => sequence.id === target.id) ?? null) : null;
      },
      rename: (ref, name) => {
        const target = findSequence(sequencesRef.current, ref);
        if (!target || !renameSequence(target.id, name)) {
          return null;
        }
        return describeSequences().find((sequence) => sequence.id === target.id) ?? null;
      },
      remove: (ref) => {
        const target = findSequence(sequencesRef.current, ref);
        return target ? deleteSequence(target.id) : false;
      },
    },
    setProject: (patch) => {
      flushSync(() => {
        if (patch.name !== undefined) {
          setProjectName(patch.name.trim() || projectName);
        }
        if (patch.format) {
          setProjectFormat(patch.format);
        }
        if (patch.fps !== undefined) {
          setProjectFps(normalizeFps(patch.fps));
        }
      });
    },
    captureFrame: async (time, maxWidth) => {
      flushSync(() => seekTo(time));
      await waitForPreviewFrame(time);
      if (clipsRef.current.some((clip) => clip.motion?.scene3d)) {
        await ensureScene3D();
      }
      const stickers = clipsRef.current.flatMap((clip) => clip.motion?.elements ?? []).flatMap((element) => (element.type === 'lottie' && element.lottie ? [element.lottie.data] : []));
      if (stickers.length) {
        await prepareLottie(stickers);
      }
      const canvas = canvasRef.current;
      if (!canvas) {
        throw new Error('The preview is not available.');
      }
      cleanFrameRef.current = true;
      try {
        renderPreview();
      } finally {
        cleanFrameRef.current = false;
      }
      const width = Math.min(maxWidth, canvas.width);
      const height = Math.round((canvas.height * width) / canvas.width);
      const output = document.createElement('canvas');
      output.width = width;
      output.height = height;
      output.getContext('2d')?.drawImage(canvas, 0, 0, width, height);
      renderPreview();
      return output.toDataURL('image/jpeg', 0.82);
    },
    getPeaks: async (clipId) => {
      const clip = clipsRef.current.find((entry) => entry.id === clipId);
      return clip?.blob ? getAssetPeaks(waveformKeyFor(clip.blob, clip.assetId), clip.blob) : null;
    },
    loadSticker: (code) => fetchNotoSticker(code),
    setProxies: (enabled) => {
      flushSync(() => setProxiesEnabled(enabled));
      const values = Object.values(proxyStatus);
      return {
        enabled,
        ready: values.filter((value) => value === 'ready').length,
        pending: values.filter((value) => typeof value === 'number').length,
        failed: values.filter((value) => value === 'failed').length,
      };
    },
    addTrack: (kind, position) => {
      let id = '';
      flushSync(() => {
        id = addTrack(kind, position);
      });
      return id;
    },
    analyzeActivity: async (clipId) => {
      const clip = clipsRef.current.find((entry) => entry.id === clipId);
      return clip?.blob ? analyzeActivity(clip.blob, clip.trimStart, clip.trimEnd) : null;
    },
    grabFrame: async (clipId, mediaTime) => {
      const clip = clipsRef.current.find((entry) => entry.id === clipId);
      if (!clip?.blob) {
        throw new Error('That clip has no media.');
      }
      const png = await grabVideoFrame(clip.blob, mediaTime);
      return { blob: png, url: URL.createObjectURL(png), assetId: await registerAsset(png, `congelado-${Math.round(mediaTime * 1000)}.png`) };
    },
    searchStock: (search) => searchStockVideos(search),
    importStock: async (video) => {
      const blob = await downloadStockFile(video);
      const extension = /webm/.test(blob.type || video.fileUrl) ? 'webm' : 'mp4';
      const name = `${STOCK_LIBRARY_NAMES[video.provider].split(' ')[0]}: ${video.title}`.slice(0, 48);
      const clip = await createClipFromBlob(new File([blob], `${name}.${extension}`, { type: blob.type || `video/${extension}` }), name, 'video', false, video.duration || undefined);
      return { ...clip, credit: stockCredit(video) };
    },
    denoise: async (clipId, strength) => {
      const clip = clipsRef.current.find((entry) => entry.id === clipId);
      if (!clip?.blob) {
        throw new Error('That clip has no media.');
      }
      const result = await denoiseMedia(clip.blob, clip.trimStart, clip.trimEnd, strength);
      if (!result) {
        throw new Error('That clip has no audio.');
      }
      const name = `Voz limpia: ${clip.name}`.slice(0, 40);
      return createClipFromBlob(new File([result.blob], `${name}.wav`, { type: 'audio/wav' }), name, 'audio', false, result.duration);
    },
    renderCover: async (time, options) => {
      noCaptionsRef.current = true;
      try {
        return await renderCover(await agentEnvRef.current!.captureFrame(time, 1080), options);
      } finally {
        noCaptionsRef.current = false;
        renderPreview();
      }
    },
    makeSfx: async (sound) => {
      const info = SFX_SOUNDS.find((entry) => entry.id === sound)!;
      const blob = sfxWav(sound);
      // Stored once per sound: every use shares the same media.
      const known = sfxAssetsRef.current.get(sound);
      const clip = await createClipFromBlob(new File([blob], `sfx-${sound}.wav`, { type: 'audio/wav' }), `SFX: ${info.label}`, 'audio', false, info.duration, known);
      if (clip.assetId) {
        sfxAssetsRef.current.set(sound, clip.assetId);
      }
      return clip;
    },
    speak: async (text, options) => {
      try {
        return await speakToClip(text, options.speed, options.voice);
      } catch (error) {
        throw error instanceof SpeakCancelled ? new Error('Voz cancelada.') : error;
      }
    },
    transcribe: async ({ clipId, language, quality }) => {
      const target = clipId ? clipsRef.current.find((clip) => clip.id === clipId) ?? null : null;
      const result = await transcribeSpeech(target, { ...speechOptions, language: language ?? speechOptions.language, quality: quality ?? speechOptions.quality });
      await new Promise((resolve) => setTimeout(resolve, 0));
      return result;
    },
  };

  useEffect(() => installAgentBridge(() => agentEnvRef.current), []);

  const sidebarSections: Array<{ id: SidebarSection; label: string; shortLabel: string; hint: string }> = [
    { id: 'media', label: 'Medios', shortLabel: 'M', hint: 'Videos, imagenes y audio del proyecto' },
    { id: 'audio', label: 'Audio', shortLabel: 'A', hint: 'Musica, locucion y efectos de sonido' },
    { id: 'text', label: 'Texto', shortLabel: 'T', hint: 'Plantillas de titulos y textos libres' },
    { id: 'motion', label: 'Motion', shortLabel: 'Mo', hint: 'Graficos animados: titulos, tercios inferiores, contadores, llamadas a la accion' },
    { id: 'captions', label: 'Subtitulos', shortLabel: 'CC', hint: 'Subtitulos automaticos desde la voz, o escribe, importa y exporta SRT y VTT' },
    { id: 'transcript', label: 'Transcripcion', shortLabel: 'Tx', hint: 'Edita el video como un texto: quita palabras y muletillas' },
    { id: 'transitions', label: 'Transiciones', shortLabel: 'Tr', hint: 'Entradas, salidas y disolvencias' },
    { id: 'effects', label: 'Efectos', shortLabel: 'Fx', hint: 'Looks, efectos y capas de ajuste' },
    { id: 'ai', label: 'IA', shortLabel: 'IA', hint: 'Crea o edita videos con Claude, Gemini o ChatGPT: gratis con tu chat, u opcional con tu API key' },
    { id: 'projects', label: 'Proyectos', shortLabel: 'P', hint: 'Guardados en este navegador' },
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
        El editor esta pensado para pantallas de escritorio. En el telefono puedes revisar y exportar, pero editar es mas comodo con mouse y una pantalla grande.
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
        <ShortcutsDialog open={shortcutsOpen} title="Atajos del editor" groups={EDITOR_SHORTCUTS} onClose={closeShortcuts} />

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
                  aria-label={sidebarExpanded ? 'Ocultar panel lateral' : 'Mostrar panel lateral'}
                  title={sidebarExpanded ? 'Ocultar panel lateral' : 'Mostrar panel lateral'}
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
                    <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => setSidebarExpanded(false)} aria-label="Ocultar panel" title="Ocultar panel">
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
                    title="Agrega videos, audios o imagenes de tu equipo al proyecto. Tambien puedes soltarlos aqui o en la timeline."
                  >
                    <Icon name="download" className="h-5 w-5 rotate-180 text-zinc-400" />
                    <span className="text-[13px] font-medium text-zinc-200">Importar medios</span>
                    <span className="text-[11px] text-zinc-500">Video, audio o imagen · o suelta archivos aqui</span>
                  </button>

                  {mediaPool.length === 0 ? (
                    <p className="px-1 text-xs leading-5 text-zinc-500">Aun no hay medios. Importa archivos para comenzar.</p>
                  ) : (
                    <div className="space-y-2">
                      <p className="px-1 text-[11px] text-zinc-500">Arrastra a la timeline o usa + para insertar en el playhead</p>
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
                          aria-label={`${template.name}, ${usage.length} usos en la timeline`}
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
                              <button type="button" className="flex h-6 w-6 items-center justify-center rounded bg-black/75 text-sm text-white hover:bg-emerald-500 hover:text-black" title="Insertar en el playhead" aria-label={`Insertar ${template.name} en el playhead`} onClick={(event) => { event.stopPropagation(); insertPoolEntryAtPlayhead(entry); }}>+</button>
                              {usage.length === 0 ? (
                                <button type="button" className="flex h-6 w-6 items-center justify-center rounded bg-black/75 text-white hover:bg-rose-500" title="Quitar del proyecto" aria-label={`Quitar ${template.name} del proyecto`} onClick={(event) => { event.stopPropagation(); removePoolEntry(entry); }}><Icon name="x" className="h-3 w-3" /></button>
                              ) : null}
                            </div>
                          </div>
                          <div className="min-w-0 px-2 py-1.5">
                            <strong className="block truncate text-xs font-medium text-zinc-100" title={template.name}>{template.name}</strong>
                            <span className="block truncate text-[11px] text-zinc-500">{usage.length === 0 ? 'Sin usar' : usage.length === 1 ? '1 clip en timeline' : `${usage.length} clips en timeline`}</span>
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
                    <p className="text-sm font-semibold text-white">Audio del proyecto</p>
                    <p className="mt-1 text-xs text-slate-500">Importa musica, fx o voz y ubicalos en A1, A2 o A3.</p>
                    <button type="button" className="mt-4 rounded-md border border-white/10 px-3 py-1.5 text-[13px] text-slate-200" onClick={() => fileInputRef.current?.click()} title="Agrega musica, locucion o efectos de sonido">Importar audio</button>
                  </div>
                  <VoiceoverPanel status={voiceStatus} onGenerate={(text, speed, voice) => void generateVoiceover(text, speed, voice)} onCancel={() => voiceAbortRef.current?.abort()} />
                  <SfxPanel busy={sfxBusy} onAdd={(sound) => void addSoundEffect(sound)} onAuto={(density) => void autoSoundEffects(density)} />
                  <div className="grid gap-3">
                    {clips.filter((clip) => clip.kind === 'audio').map((clip) => (
                      <button key={clip.id} type="button" className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4 text-left text-sm text-slate-300" onClick={() => setSelectedClipId(clip.id)} title="Seleccionar este clip de audio en la timeline">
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
                    <p className="text-sm font-semibold text-white">Proyectos locales</p>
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
                    <button type="button" className="ui-btn" onClick={() => void exportProjectFile()} disabled={savingProject || clips.length === 0} title="Descarga el proyecto con todos sus medios para abrirlo en otro equipo">
                      <Icon name="download" />
                      Exportar .srproj
                    </button>
                    <button type="button" className="ui-btn" onClick={() => projectFileInputRef.current?.click()} disabled={savingProject} title="Abre un proyecto exportado desde otro navegador o equipo">
                      <Icon name="upload" />
                      Importar
                    </button>
                  </div>
                  <p className="ui-hint">Todo se guarda en este navegador. Exporta un archivo .srproj como respaldo o para moverlo a otro equipo. El borrador se guarda solo mientras trabajas.</p>
                  {projects.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-white/10 bg-slate-950/25 px-4 py-8 text-sm text-slate-400">Aun no hay proyectos guardados en este navegador.</div>
                  ) : (
                    projects.map((project) => (
                      <article key={project.id} className={[ 'rounded-lg border bg-white/[0.02] p-4 text-sm text-slate-300', isDraftProject(project) ? 'border-sky-300/35' : 'border-white/[0.07]' ].join(' ')}>
                        <strong className="block text-white">{project.name}</strong>
                        {isDraftProject(project) ? <span className="mt-1 inline-block rounded-full border border-sky-300/25 bg-sky-400/10 px-2 py-1 text-[10px] uppercase tracking-[0.08em] text-sky-100">Borrador recuperable</span> : null}
                        <p className="mt-2 text-xs text-slate-500">{new Date(project.updatedAt).toLocaleString()}</p>
                        <p className="mt-1 text-xs text-slate-500">{formatSeconds(project.duration)} · {project.format ?? '16:9'}</p>
                        <div className="mt-4 flex gap-2">
                          <button type="button" className="rounded-md border border-emerald-300/20 bg-emerald-400/10 px-2.5 py-1.5 text-xs text-emerald-100" onClick={() => void loadProject(project.id)} title="Abre este proyecto y reemplaza la timeline actual">Cargar</button>
                          <button type="button" className="rounded-md border border-orange-300/20 px-2.5 py-1.5 text-xs text-orange-200" onClick={() => void deleteProject(project.id)} title="Borra este proyecto del navegador">Eliminar</button>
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
                  onCopied={() => ensureToast('Texto de la transcripcion copiado.')}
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
                    <button type="button" className="ui-btn w-full justify-between" aria-expanded={scopesOpen} onClick={() => setScopesOpen((open) => !open)} title="Forma de onda, vectorscopio e histograma del cuadro actual, para corregir color con precision">
                      Scopes de color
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
                    <button type="button" title="Ir al inicio (Home)" aria-label="Ir al inicio" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => seekTo(0)}><ToolbarIcon name="rewind" /></button>
                    <button type="button" title="Fotograma anterior (←)" aria-label="Fotograma anterior" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => stepFrames(-1)}><ToolbarIcon name="rewind-small" /></button>
                    <button type="button" title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'} aria-label={isPlaying ? 'Pausar' : 'Reproducir'} className="ui-btn ui-icon-btn ui-btn-primary mx-0.5" onClick={togglePlayback}><ToolbarIcon name={isPlaying ? 'pause' : 'play'} /></button>
                    <button type="button" title="Fotograma siguiente (→)" aria-label="Fotograma siguiente" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => stepFrames(1)}><ToolbarIcon name="forward-small" /></button>
                    <span className="ml-2 font-mono text-xs tabular-nums text-zinc-300" data-testid="transport-timecode"><PlayheadTimecode playhead={playhead} format={formatTime} /><span className="text-zinc-600"> / {formatTime(totalDuration)}</span></span>
                    {isPlaying && playbackRate !== 1 ? (
                      <span className="ui-badge ml-2 bg-sky-400/15 font-mono text-sky-100" title="J/K/L: atras, pausa, adelante. Pulsa J o L de nuevo para ir mas rapido." data-testid="shuttle-rate">
                        {playbackRate < 0 ? '◀ ' : ''}{Math.abs(playbackRate)}x{playbackRate > 0 ? ' ▶' : ''}
                      </span>
                    ) : null}
                  </div>

                  <div className="ml-auto flex items-center gap-2">
                    <div className="ui-segmented" role="radiogroup" aria-label="Formato del proyecto">
                      {EDITOR_FORMAT_OPTIONS.map((option) => (
                        <button key={option.value} type="button" role="radio" aria-checked={projectFormat === option.value} className="ui-segment" data-active={projectFormat === option.value} onClick={() => setProjectFormat(option.value)} title={option.hint}>{option.label}</button>
                      ))}
                    </div>
                    <div className="ui-divider" />
                    <button
                      type="button"
                      title={`Proxies: la vista previa usa copias livianas de los videos 4K, 1440p y 60 fps para moverse fluida. La exportacion siempre usa el original.${proxySummary.ready ? ` ${proxySummary.ready} listo(s).` : ''}${proxySummary.failed ? ' Este navegador no pudo crear algunos.' : ''}`}
                      aria-pressed={useProxies}
                      data-testid="proxy-toggle"
                      className="ui-btn ui-btn-ghost px-2 text-[11px] font-semibold tracking-wide"
                      data-active={useProxies}
                      onClick={() => setProxiesEnabled(!useProxies)}
                    >
                      {proxySummary.progress !== null ? `Proxy ${Math.round(proxySummary.progress * 100)}%` : 'Proxy'}
                    </button>
                    <button type="button" title="Guias y zonas seguras" aria-pressed={showSafeAreas} className="ui-btn ui-btn-ghost ui-icon-btn" data-active={showSafeAreas} onClick={toggleSafeAreas}><Icon name="grid" /></button>
                    <button type="button" title="Monitor en segunda pantalla" aria-pressed={externalPreviewOpen} className="ui-btn ui-btn-ghost ui-icon-btn" data-active={externalPreviewOpen} onClick={toggleExternalPreview}><Icon name="external" /></button>
                    <button type="button" title={previewFullscreen ? 'Salir de pantalla completa' : 'Preview a pantalla completa'} className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => void togglePreviewFullscreen()}><Icon name="maximize" /></button>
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
                  ensureToast('Zona marcada. Escribe tu pedido en el panel de IA.');
                }}
                onCancel={() => setPickingRegion(false)}
              />
              <canvas
                ref={canvasRef}
                aria-label="Previsualizacion del proyecto de video"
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
                     ensureToast('La pista esta bloqueada. Desbloqueala para editar el preview.');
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
                        <h3 className="truncate text-[13px] font-semibold text-white">Inspector</h3>
                        <p className="truncate text-[11px] text-zinc-500">{selectedClip ? 'Propiedades del clip' : 'Sin seleccion'}</p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button type="button" title="Cerrar inspector" className="rounded-md border border-white/10 p-1.5 text-xs text-slate-200" onClick={() => setInspectorOpen(false)}><ToolbarIcon name="close" /></button>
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
                        Selecciona un clip en la timeline para editar su pista, trim, volumen, mute o texto.
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex h-full flex-col items-center gap-3">
                    <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => setInspectorOpen(true)} title="Mostrar inspector" aria-label="Mostrar inspector">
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
          title="Arrastra para cambiar la altura de la timeline"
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
            <h3 className="mr-1 shrink-0 text-[13px] font-semibold text-white">Timeline</h3>
            <label className="sr-only" htmlFor="timeline-time-input">Ir a tiempo</label>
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
              title="Ir a: 00:00:12:15, 12.5 s, 1:02 o 45f. Enter para saltar."
              className="ui-input h-7 w-28 shrink-0 font-mono text-xs"
            />
            {selectedClipIds.size > 1 ? <span className="ui-badge shrink-0 bg-emerald-400/10 text-emerald-200">{selectedClipIds.size} seleccionados</span> : null}
            <div className="ui-divider" />
            <div className="ui-segmented shrink-0" role="radiogroup" aria-label="Herramienta de la timeline">
              {TIMELINE_TOOLS.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  role="radio"
                  aria-checked={timelineTool === tool.id}
                  title={`${tool.label} (${tool.key}): ${tool.hint}`}
                  aria-label={`Herramienta ${tool.label.toLowerCase()}`}
                  className="ui-segment px-1.5"
                  data-active={timelineTool === tool.id}
                  onClick={() => selectTool(tool.id)}
                >
                  {tool.id === 'select' || tool.id === 'hand' ? <ToolbarIcon name={tool.id} /> : tool.id === 'blade' ? <ToolbarIcon name="cut" /> : <span className="font-mono text-[10px] font-semibold">{tool.key}</span>}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button type="button" title="Cortar en playhead (S)" aria-label="Cortar" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && splitClip(selectedClip.id)} disabled={!selectedClip}><ToolbarIcon name="cut" /></button>
              <button type="button" title="Copiar (Ctrl/Cmd + C)" aria-label="Copiar" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && copyClip(selectedClip.id)} disabled={!selectedClip}><ToolbarIcon name="copy" /></button>
              <button type="button" title="Pegar (Ctrl/Cmd + V)" aria-label="Pegar" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={pasteClip}><ToolbarIcon name="paste" /></button>
              <button type="button" title="Duplicar seleccion" aria-label="Duplicar" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={duplicateSelectedClips} disabled={!selectedClip}><ToolbarIcon name="duplicate" /></button>
              <button type="button" title="Congelar el cuadro del playhead 2 s (Shift + F)" aria-label="Congelar cuadro" className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" onClick={() => selectedClip && void freezeFrame(selectedClip.id)} disabled={!selectedClip || selectedClip.kind !== 'video'}>FRZ</button>
              <button type="button" title="Reversa del clip" aria-label="Reversa" aria-pressed={Boolean(selectedClip?.reversed)} className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" data-active={Boolean(selectedClip?.reversed)} onClick={() => selectedClip && toggleClipReverse(selectedClip)} disabled={!selectedClip || !isMediaClip(selectedClip)}>REV</button>
              <button type="button" title="Mover a pista superior" aria-label="Mover a pista superior" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && moveClipToAdjacentTrack(selectedClip.id, -1)} disabled={!selectedClip}><ToolbarIcon name="up" /></button>
              <button type="button" title="Mover a pista inferior" aria-label="Mover a pista inferior" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => selectedClip && moveClipToAdjacentTrack(selectedClip.id, 1)} disabled={!selectedClip}><ToolbarIcon name="down" /></button>
            </div>
            <div className="ui-divider" />
            <div className="ui-segmented shrink-0" role="radiogroup" aria-label="Modo de edicion">
              <button type="button" role="radio" aria-checked={editMode === 'free'} className="ui-segment px-2 text-[11px]" data-active={editMode === 'free'} onClick={() => changeEditMode('free')} title="Libre: el clip queda donde lo sueltas. Superponer en la misma pista crea una transicion.">Libre</button>
              <button type="button" role="radio" aria-checked={editMode === 'ripple'} className="ui-segment px-2 text-[11px]" data-active={editMode === 'ripple'} onClick={() => changeEditMode('ripple')} title="Ripple: insertar empuja a los demas y mover no deja huecos.">Ripple</button>
            </div>
            <button type="button" title={snapEnabled ? 'Iman activado (N)' : 'Iman desactivado (N)'} aria-label="Alternar iman" aria-pressed={snapEnabled} className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" data-active={snapEnabled} onClick={toggleSnap}><ToolbarIcon name="snap" /></button>
            <button type="button" title="Borrar y cerrar hueco (Shift + Supr)" aria-label="Borrar y cerrar hueco" className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" onClick={() => deleteSelectedClips(true)} disabled={!selectedClip}>Ripple ⌫</button>
            <div className="ui-divider" />
            <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Entrada, salida y marcadores">
              <button type="button" title="Marcar entrada en el playhead (I). Alt + I la quita." aria-label="Marcar entrada" className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 font-mono text-[11px]" data-active={inPoint !== null} onClick={() => setRangePoint('in', playhead.get())}>I</button>
              <button type="button" title="Marcar salida en el playhead (O). Alt + O la quita." aria-label="Marcar salida" className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 font-mono text-[11px]" data-active={outPoint !== null} onClick={() => setRangePoint('out', playhead.get())}>O</button>
              {inPoint !== null || outPoint !== null ? (
                <>
                  <button type="button" title="Levantar el rango: borra lo que hay entre I y O y deja el hueco (;)" aria-label="Levantar rango" className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={() => removeRange(false)}>Levantar</button>
                  <button type="button" title="Extraer el rango: borra lo que hay entre I y O y cierra el hueco (')" aria-label="Extraer rango" className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={() => removeRange(true)}>Extraer</button>
                  <button type="button" title="Quitar entrada y salida (Alt + X)" aria-label="Quitar rango" className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={clearRange}>×</button>
                </>
              ) : null}
              <button type="button" title="Agregar marcador en el playhead (M). Shift + ↑/↓ salta entre marcadores." aria-label="Agregar marcador" className="ui-btn ui-btn-ghost ui-btn-sm px-1.5 text-[11px]" onClick={addMarkerAtPlayhead}>◆ M</button>
            </div>
            <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-500" htmlFor="editor-fps" title="Fotogramas por segundo del proyecto: los clips se alinean a estos fotogramas">
              <select id="editor-fps" title="Fotogramas por segundo del proyecto" className="ui-select h-7 px-1.5 text-[11px]" value={projectFps} onChange={(event) => setProjectFps(normalizeFps(Number(event.target.value)))}>
                {PROJECT_FPS_OPTIONS.map((fps) => (
                  <option key={fps} value={fps}>{fps} fps</option>
                ))}
              </select>
            </label>
            <AudioOutputSelect getContext={() => audioContextRef.current} notify={ensureToast} />
            <label className="flex shrink-0 items-center gap-2 text-[11px] text-zinc-500" htmlFor="editor-zoom">
              Zoom
              <input id="editor-zoom" type="range" min="0" max="100" step="0.5" value={sliderFromZoom(zoom)} onChange={(event) => setZoomAroundPlayhead(zoomFromSlider(Number(event.target.value)))} className="ui-range w-24" title="Zoom de la timeline (Ctrl/Cmd + + / -)" />
            </label>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" title="Ajustar la timeline a la ventana" onClick={fitTimelineToWindow}>Ajustar</button>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <span className="mr-1 text-[11px] text-zinc-500">Pista</span>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => addTrack('video')} title="Agrega una pista de video">+ Video</button>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => addTrack('audio')} title="Agrega una pista de audio">+ Audio</button>
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => addTrack('overlay')} title="Agrega una pista superior para textos, logos, imagenes o capas de ajuste">+ Overlay</button>
              <div className="ui-divider mx-1" />
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => setTimelineCollapsed(true)} title="Colapsar timeline">Colapsar</button>
            </div>
          </div> : <div className="flex h-11 items-center justify-between border-b border-white/[0.07] px-3"><h3 className="text-[13px] font-semibold text-white">Timeline</h3><button type="button" className="ui-btn ui-btn-sm" onClick={() => setTimelineCollapsed(false)} title="Muestra la timeline completa">Expandir</button></div>}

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
                    Snap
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
          <strong id="recovery-title" className="block">Hay un borrador recuperable</strong>
          <p className="mt-2 text-xs leading-5 text-slate-300">Encontramos una sesion guardada automaticamente en este navegador.</p>
          <div className="mt-3 flex gap-2"><button type="button" className="ui-btn ui-btn-sm ui-btn-primary" onClick={() => { setRecoveryPromptVisible(false); if (latestDraft) void loadProject(latestDraft.id); }} title="Abre la sesion guardada automaticamente">Recuperar</button><button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() => setRecoveryPromptVisible(false)} title="Cierra este aviso sin abrir el borrador">Ahora no</button></div>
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
