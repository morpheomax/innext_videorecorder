import type { StudioFormat } from '../../core/compositor/stream-compositor';

export type EditorTrackId = string;

export type EditorClipKind = 'video' | 'audio' | 'image' | 'text';

/** Clip properties that can be animated with keyframes. */
export type KeyframeProperty = 'x' | 'y' | 'scale' | 'opacity' | 'rotation' | 'volume';
export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold';

export interface Keyframe {
  /** Seconds from the start of the clip on the timeline. */
  time: number;
  value: number;
  /** Interpolation from this keyframe to the next one. */
  easing: KeyframeEasing;
}

export type ClipKeyframes = Partial<Record<KeyframeProperty, Keyframe[]>>;

/** Color and image adjustments. 0 means "no change" for every value. */
export interface ClipAdjustments {
  /** -1..1 */
  brightness?: number;
  /** -1..1 */
  contrast?: number;
  /** -1..1 */
  saturation?: number;
  /** -1..1, negative is cooler (blue), positive warmer (orange). */
  temperature?: number;
  /** Degrees, -180..180 */
  hue?: number;
  /** Pixels at 1080p, 0..40 */
  blur?: number;
  /** 0..1 */
  vignette?: number;
}

export type TransitionType = 'fade' | 'dissolve' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'wipe-left' | 'wipe-right' | 'zoom-in' | 'zoom-out' | 'blur';

export interface ClipTransition {
  type: TransitionType;
  /** Seconds */
  duration: number;
}

export interface TextStyle {
  fontFamily?: string;
  fontWeight?: number;
  align?: 'left' | 'center' | 'right';
  strokeColor?: string;
  /** Stroke width relative to font size (0..0.3). */
  strokeWidth?: number;
  shadow?: boolean;
  /** Max text box width as a fraction of the frame width (0.2..1). */
  maxWidth?: number;
  /** Background box: transparent when false. */
  box?: boolean;
}

export interface EditorClip {
  id: string;
  name: string;
  kind: EditorClipKind;
  trackId: EditorTrackId;
  startTime: number;
  trimStart: number;
  trimEnd: number;
  duration: number;
  volume: number;
  muted: boolean;
  url?: string;
  blob?: Blob;
  /** Media file in the local media store; shared by clips cut from the same source. */
  assetId?: string;
  text?: string;
  fontSize?: number;
  color?: string;
  background?: string;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  rotation?: number;
  fadeIn?: number;
  fadeOut?: number;
  filter?: 'none' | 'warm' | 'cool' | 'mono' | 'dramatic';
  reversed?: boolean;
  /** Playback speed (0.25..4). Timeline length is media length / speed. */
  speed?: number;
  keyframes?: ClipKeyframes;
  adjustments?: ClipAdjustments;
  /** Animation when the clip appears. `dissolve` cross-fades from the previous clip on the same track. */
  transitionIn?: ClipTransition;
  transitionOut?: ClipTransition;
  textStyle?: TextStyle;
  /** How media fills the frame before scaling. Defaults to cover on V1, contain elsewhere. */
  fit?: 'cover' | 'contain';
  /** Marks subtitle clips (imported from or exported to SRT/VTT). */
  caption?: boolean;
}

export interface EditorAsset {
  blob: Blob;
  /** Present when the media is already in the local media store. */
  assetId?: string;
  name: string;
  format: StudioFormat;
  durationSeconds?: number;
}

export interface EditorTrackDefinition {
  id: EditorTrackId;
  label: string;
  kind: 'video' | 'audio' | 'overlay';
}
