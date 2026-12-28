import type { Scene3D, Scene3DFace, Scene3DHat } from './model/motion/scene3d';
import type { Explainer3D } from './model/motion/explainer3d';
import type { StudioFormat } from '../../core/compositor/stream-compositor';

export type EditorTrackId = string;

/**
 * `adjustment`: no content of its own, applies its color and effects to the tracks below.
 * `motion`: animated graphics (shapes, kinetic text, counters) drawn by the motion engine.
 */
export type EditorClipKind = 'video' | 'audio' | 'image' | 'text' | 'adjustment' | 'motion';

/** How a clip mixes with what is under it (canvas composite operations). */
export type BlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  | 'lighter';

export type EffectType = 'chromaKey' | 'lut' | 'curves' | 'colorWheels' | 'sharpen' | 'grain' | 'glitch' | 'pixelate' | 'shadow' | 'glow' | 'stroke';
export type EffectParamValue = number | string | boolean | number[];

/** One effect in a clip's stack (applied top to bottom). */
export interface EffectInstance {
  id: string;
  type: EffectType;
  enabled: boolean;
  params: Record<string, EffectParamValue>;
  /** Animated numeric params: param key → keyframes in clip-local seconds. */
  keyframes?: Record<string, Keyframe[]>;
}

/** Clip properties that can be animated with keyframes. */
export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'opacity'
  | 'rotation'
  | 'volume'
  | 'anchorX'
  | 'anchorY'
  | 'cropLeft'
  | 'cropRight'
  | 'cropTop'
  | 'cropBottom'
  | 'blur'
  | 'textReveal'
  | 'maskX'
  | 'maskY'
  | 'maskWidth'
  | 'maskHeight'
  | 'maskFeather';
/** `bezier` uses the keyframe's own handles (like a CSS cubic-bezier). */
export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold' | 'bezier';

/** cubic-bezier(x1, y1, x2, y2); y may leave 0..1 for overshoot. */
export type BezierHandles = [number, number, number, number];

export interface Keyframe {
  /** Seconds from the start of the clip on the timeline. */
  time: number;
  value: number;
  /** Interpolation from this keyframe to the next one. */
  easing: KeyframeEasing;
  /** Handles when `easing` is `bezier`. */
  bezier?: BezierHandles;
}

/** Shape that limits where a clip is visible. Values are fractions of the frame. */
export interface ClipMask {
  shape: 'rectangle' | 'ellipse';
  /** Center. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Soft edge in pixels at the authored width. */
  feather: number;
  /** Show everything except the shape. */
  invert?: boolean;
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

/** How each letter, word or line of a text comes in or goes out. */
export type TextAnimationPreset = 'none' | 'fade' | 'rise' | 'drop' | 'pop' | 'zoom' | 'blur' | 'slide' | 'spin' | 'typewriter';
export type TextAnimationUnit = 'letter' | 'word' | 'line';
/** Movement while the text is on screen. */
export type TextLoopPreset = 'none' | 'wave' | 'float' | 'pulse' | 'shake';
/** Marks the word being spoken (karaoke captions): its color, or a box behind it. */
export type TextHighlightMode = 'none' | 'color' | 'box';

/** Kinetic text: animates the units of a text one after the other. */
export interface TextAnimation {
  in?: TextAnimationPreset;
  out?: TextAnimationPreset;
  unit?: TextAnimationUnit;
  /** Seconds between the start of one unit and the next. */
  stagger?: number;
  /** Seconds each unit takes to come in or go out. */
  duration?: number;
  loop?: TextLoopPreset;
  highlight?: TextHighlightMode;
  highlightColor?: string;
  /** Key words that stay marked in a box the whole time the text is on screen (explainer captions). */
  keywords?: string[];
  /** Box color of the key words. The word is drawn dark or white to read on it. */
  keywordColor?: string;
}

export type MotionElementType = 'rect' | 'ellipse' | 'text' | 'counter' | 'progress' | 'lottie' | 'icon' | 'character';
/** What a cartoon presenter does: stands, talks, points at the content, waves, thinks or celebrates. */
export type PresenterPose = 'idle' | 'talk' | 'point' | 'wave' | 'think' | 'celebrate';
/** How a motion element appears or leaves. */
export type MotionElementAnimation = 'none' | 'fade' | 'rise' | 'drop' | 'pop' | 'spring' | 'zoom' | 'slide-left' | 'slide-right' | 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down';
export type MotionElementLoop = 'none' | 'pulse' | 'float' | 'spin' | 'wiggle';

/**
 * One graphic inside a motion clip. Geometry is in fractions of the frame (center x/y, width,
 * height); sizes in pixels are at the project's base width, like text font sizes.
 */
export interface MotionElement {
  id: string;
  type: MotionElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Fill color (shapes, text). `transparent` for outline-only shapes. */
  color?: string;
  opacity?: number;
  rotation?: number;
  /** Corner radius in pixels (rect, progress). */
  radius?: number;
  strokeColor?: string;
  strokeWidth?: number;
  shadow?: boolean;
  /**
   * Shapes: a gradient fill instead of the flat color. Linear along `angle` (degrees, 90 = top to
   * bottom) or radial from the center out; colors are spread evenly.
   */
  gradient?: { colors: string[]; angle?: number; radial?: boolean };
  /** Seconds from the start of the scene; defaults to the whole clip. */
  start?: number;
  end?: number;
  in?: MotionElementAnimation;
  out?: MotionElementAnimation;
  /** Seconds for the in and out animations. */
  animDuration?: number;
  loop?: MotionElementLoop;
  // Text and counters
  text?: string;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right';
  textAnimation?: TextAnimation;
  // Counters: count from `from` to `to` over `countDuration` seconds after the element starts.
  from?: number;
  to?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  countDuration?: number;
  /** Progress bars: color of the empty part. */
  trackColor?: string;
  /** Lottie stickers: the animation JSON (stored in the project so export works offline). */
  lottie?: {
    data: string;
    /** Noto emoji codepoints when it came from the sticker gallery. */
    emoji?: string;
    /** Credit line when the animation's license asks for one. */
    credit?: string;
  };
  /** Which palette color a video style gives it: ink (text on the background) or accent. Unset: the style decides (templates) or keeps it (illustrated scenes). */
  paint?: 'ink' | 'accent';
  /** Icons: name from the line icon set (model/icons.ts), drawn in `color` with `strokeWidth` (24-unit grid, default 2). */
  icon?: string;
  /** Characters: a flat cartoon presenter (same look as the 3D story characters). */
  character?: { color?: string; skin?: string; hair?: string; hat?: Scene3DHat };
  pose?: PresenterPose;
  face?: Scene3DFace;
  /** Characters: mirror (points and looks to the left). */
  flip?: boolean;
  /** Lottie playback speed (1 = as authored). */
  speed?: number;
  /** Lottie: repeat the animation (default) or hold its last frame. */
  repeat?: boolean;
}

export interface MotionScene {
  /** Template it was made from (for the UI and agents). */
  template?: string;
  elements: MotionElement[];
  /** A 3D world drawn behind the elements (three.js): 2D characters in a 3D world. */
  scene3d?: Scene3D;
  /** A 3D explainer diorama in the studio look (named objects, shots and events). */
  explainer3d?: Explainer3D;
  /** Slow camera push over the scene: how much bigger it is at the end (0.04 = 4 %). */
  drift?: number;
}

/** A spoken word with its times in seconds. */
export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
}

/** Speech recognized in a media clip. Word times are seconds of the source media. */
export interface ClipTranscript {
  language?: string;
  /** Model that made it (whisper-base, whisper-small). */
  model: string;
  words: TranscriptWord[];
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
  /** Kinetic text (text clips): per letter, word or line animation. */
  textAnimation?: TextAnimation;
  /** Motion graphics (motion clips). */
  motion?: MotionScene;
  /** Speech recognized in this media clip (auto captions, edit by text). */
  transcript?: ClipTranscript;
  /** Captions made from speech: when each word is said, seconds from the clip start (karaoke). */
  words?: TranscriptWord[];
  /** How media fills the frame before scaling. Defaults to cover on V1, contain elsewhere. */
  fit?: 'cover' | 'contain';
  /** Marks subtitle clips (imported from or exported to SRT/VTT). */
  caption?: boolean;
  /** Where third-party media comes from and its license (stock video), for the credits. */
  credit?: string;
  /** Anchor point relative to the layer box (-0.5..0.5, 0 = center): rotation and scale pivot. */
  anchorX?: number;
  anchorY?: number;
  /** Fraction of the media cut from each side (0..0.9). */
  cropLeft?: number;
  cropRight?: number;
  cropTop?: number;
  cropBottom?: number;
  /** Fraction of the text shown (0..1, typewriter). */
  textReveal?: number;
  mask?: ClipMask;
  /** Blurs fast transform animation (position, scale, rotation). */
  motionBlur?: boolean;
  /** Effect stack (WebGL color/key/distort, then Canvas2D stylize). */
  effects?: EffectInstance[];
  blendMode?: BlendMode;
  /** Clip audio processing (gain, EQ, compressor, high-pass, ducking, fade curve). */
  audio?: ClipAudio;
}

export type AudioFadeCurve = 'linear' | 'smooth' | 'exponential';

/** Per-clip audio chain, applied the same way in preview (WebAudio) and export (OfflineAudioContext). */
export interface ClipAudio {
  /** Extra gain in dB (normalize writes here). */
  gainDb?: number;
  /** 3-band EQ in dB (-12..12): low shelf 200 Hz, peaking 1.5 kHz, high shelf 5 kHz. */
  eqLow?: number;
  eqMid?: number;
  eqHigh?: number;
  /** High-pass cutoff in Hz (0 = off): removes rumble and hum. */
  highpass?: number;
  compressor?: boolean;
  /** Compressor threshold in dB (-60..0) and ratio (1..20). */
  compThreshold?: number;
  compRatio?: number;
  /** Lower this clip while other (non-ducked) clips have sound. */
  duck?: boolean;
  /** Ducking depth in dB (negative). */
  duckAmount?: number;
  /** Shape of the audio fade in/out. */
  fadeCurve?: AudioFadeCurve;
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
