import { t } from '../../i18n';
import type { ClipAudioChain } from '../../core/audio/clip-audio-chain';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import type { EditorClip, EditorTrackId } from '../../features/editor/types';
import { formatDimensions } from '../../features/editor/model/timeline/format';
import { isGeneratedClip } from '../../features/editor/model/timeline/timeline-utils';

/** Pointer edit in progress; `baseClips` is the timeline when the drag started. */
export type DragMode =
  | { type: 'trim-start' | 'trim-end' | 'slip' | 'slide'; clipId: string; startX: number; baseClips: EditorClip[] }
  | { type: 'roll'; leftId: string; rightId: string; startX: number; baseClips: EditorClip[] }
  | { type: 'keyframe'; clipId: string; time: number; startX: number; baseClips: EditorClip[]; moved: boolean }
  /** Volume line: keyIndex null drags the whole line, otherwise one volume keyframe. */
  | {
      type: 'volume';
      clipId: string;
      keyIndex: number | null;
      startX: number;
      startY: number;
      height: number;
      baseClips: EditorClip[];
    };

/** Rectangle selection, timeline pan (hand tool) or marker drag in progress. */
export type PointerGesture =
  | {
      type: 'marquee';
      startX: number;
      startY: number;
      x: number;
      y: number;
      additive: boolean;
      base: Set<string>;
      moved: boolean;
      clickTime: number;
    }
  | { type: 'pan'; startX: number; startY: number; scrollLeft: number; scrollTop: number }
  | { type: 'marker'; id: string; startX: number; baseTime: number; moved: boolean };

export type ActiveTimelineDrag = { type: 'clip'; clipId: string } | { type: 'track'; trackId: EditorTrackId } | null;

export type ClipDragMetrics = {
  clipId: string;
  initialClientX: number;
  pointerOffsetPx: number;
};

/** Media element of a clip wired into the preview audio graph. */
export interface MediaNodeEntry {
  element: HTMLVideoElement | HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  chain: ClipAudioChain;
  panner: StereoPannerNode;
  gain: GainNode;
}

export const POOL_PREFIX = 'pool:';

export interface MediaPoolEntry {
  /** Asset id, or a per-session id for media not yet in the store. */
  key: string;
  /** Full-length clip used as the source when inserting. Not on the timeline. */
  template: EditorClip;
}

export const blobKeys = new WeakMap<Blob, string>();
export let blobKeyCounter = 0;

export function poolKeyFor(clip: EditorClip) {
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
export function poolTemplate(
  key: string,
  blob: Blob,
  source: { name: string; kind: EditorClip['kind']; duration: number; assetId?: string; trackId?: EditorTrackId },
): EditorClip {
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

export const DEFAULT_ZOOM = 84;
export const MIN_ZOOM = 20;
/** At 600 px/s one frame at 30 fps is 20 px wide. */
export const MAX_ZOOM = 600;
export const SNAP_PIXELS = 10;

/** Slider position (0..100) <-> zoom in px/s, logarithmic so both ends are usable. */
export function zoomFromSlider(value: number) {
  return Math.round(MIN_ZOOM * (MAX_ZOOM / MIN_ZOOM) ** (value / 100));
}

export function sliderFromZoom(zoom: number) {
  return (Math.log(zoom / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)) * 100;
}

export const getFormatDimensions = formatDimensions;

export const EDITOR_FORMAT_OPTIONS: Array<{ value: StudioFormat; label: string; hint: string }> = [
  { value: '16:9', label: '16:9', hint: t('Horizontal 16:9 (YouTube, presentaciones)') },
  { value: '9:16', label: '9:16', hint: t('Vertical 9:16 (Reels, TikTok, Shorts)') },
  { value: '1:1', label: '1:1', hint: t('Cuadrado 1:1 (publicaciones de feed)') },
  { value: '4:5', label: '4:5', hint: t('Vertical 4:5 (feed de Instagram y Facebook)') },
];

export type ExportFormat = 'webm' | 'mp4';

export function formatSeconds(seconds: number) {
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

export function formatTimelineTime(seconds: number, totalDuration: number) {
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

export function createClipId() {
  return `clip-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}
