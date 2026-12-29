/**
 * Editing tools for AI agents (LLMs). Each tool has a name, a description written for a model,
 * a JSON Schema for its arguments and a handler. Timeline edits are computed with the same pure
 * operations the editor UI uses and applied through `AgentEnv.commit` as one undo step, so
 * anything an agent does can be undone with Ctrl/Cmd + Z and looks exactly like a manual edit.
 *
 * Published three ways (see bridge.ts): `window.studioRecorder` (for agents that drive the page
 * with a browser tool), WebMCP `navigator.modelContext` (browser-native agent tools) and the
 * "Script de edicion" dialog (paste a JSON list of calls written by any chat assistant).
 */
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { TRANSITION_TYPES } from '../../core/engine/composition';
import { ANIMATION_PRESETS, applyAnimationPreset, presetFits } from '../editor/model/motion/animation-presets';
import { AUDIO_PEAKS_PER_SECOND } from '../editor/model/audio/audio';
import { createTransitionAtCut, isValidTrackLayout, listCuts, overlapBefore, placeClipFree, removeTransition, rippleDelete, trimClipEdge } from '../editor/model/timeline/edit-ops';
import { BLEND_MODES, createEffect, EFFECT_DEFINITIONS, setEffectKeyframe } from '../editor/model/look/effects';
import { KEYFRAME_PROPERTIES, setKeyframe } from '../editor/model/motion/keyframes';
import { LOUDNESS_TARGETS } from '../editor/model/audio/loudness';
import { addMarker, MARKER_COLORS, type TimelineMarker } from '../editor/model/timeline/markers';
import { CAPTION_STYLE, TEXT_TEMPLATES } from '../editor/model/look/presets';
import { ELEMENT_ANIMATIONS, ELEMENT_LOOPS, hasTextAnimation, TEXT_ANIMATION_PRESETS, TEXT_ANIMATION_STYLES, TEXT_HIGHLIGHT_MODES, TEXT_LOOP_PRESETS } from '../editor/model/motion/motion';
import { normalizeScene3D, SCENE3D_FACES, SCENE3D_HATS, SCENE3D_LIGHTS, SCENE3D_PROPS, SCENE3D_STYLES, SCENE3D_WORLDS } from '../editor/model/motion/scene3d';
import { estimateWordTimings } from '../../core/speech/spanish-phonemes';
import { isLocalVoice, VOICES, voiceInfo } from '../../core/speech/voices';
import { EXPLAINER_GUIDE, REEL_GUIDE, STORY_GUIDE } from './story-guide';
import type { StockOrientation, StockSearch, StockVideo } from '../../core/stock/stock';
import { buildReelKit, createExplainer3DClip, createMotionClip, createScene3DClip, MOTION_TEMPLATES, type MotionTemplateParams } from '../editor/model/motion/motion-templates';
import { formatDimensions, safeArea, socialSafeZones } from '../editor/model/timeline/format';
import { checkLayout } from './layout-check';
import {
  continueExplainer,
  EXPLAINER_EVENT_HELP,
  EXPLAINER_EVENTS,
  EXPLAINER_SHOTS,
  EXPLAINER_WORLDS,
  explainerFractionsToSeconds,
  explainerObject,
  explainerObjects,
  normalizeExplainer3D,
  sampleExplainer3D,
  sampleLength,
  type Explainer3D,
} from '../editor/model/motion/explainer3d';
import { toEdl, toFcpxml } from '../publish/interchange';
import { describeStyle, restyleClips, STYLE_BACKGROUND_NAME, STYLE_FINISH_NAME, styleBackgroundElements, VIDEO_STYLES, videoStyle } from '../editor/model/motion/video-styles';
import { extractRange, liftRange, removeRanges } from '../editor/model/timeline/range';
import { buildCaptionClips, withKeywords, CAPTION_LOOKS, type CaptionPosition, captionGroupsFor, findFillers, freeCaptionTrack, isAutoCaption, timelineWords, wordRanges, type CaptionLook, type TimelineWord } from '../editor/model/captions/transcript';
import { SPEECH_LANGUAGES } from '../../core/speech/models';
import { formatTimecode, parseTimecode, PROJECT_FPS_OPTIONS, snapToFrame } from '../editor/model/timeline/time';
import { FREEZE_DEFAULT_SECONDS, freezeTarget, insertFreezeFrame, type FreezeStill } from '../editor/model/timeline/freeze';
import { mediaTimeAt } from '../../core/engine/composition';
import { autoZoomPatch, clearZoomKeyframes, type ActivitySample } from '../editor/model/timeline/auto-zoom';
import { splitClipAt } from '../editor/model/timeline/timeline-ops';
import { findNotoEmoji, NOTO_EMOJI_CREDIT } from '../editor/model/motion/noto-emoji';
import { stickerCredits, stickerElement } from '../editor/model/motion/stickers';
import { ICON_NAMES, isIconName } from '../editor/model/motion/icons';
import { guessIcon, SCENE_TEMPLATES } from '../editor/model/motion/scene-templates';
import { isSfxSound, SFX_SOUNDS, type SfxSound } from '../../core/audio/sfx-synth';
import { postCopyFile, postsFor } from '../publish/post-copy';
import { AUTO_SFX_PREFIX, isAutoSfx, planSfx, SFX_LEAD, SFX_VOLUME, type SfxEvent } from '../editor/model/audio/sfx-plan';
import { overlayTracksOnTop as overlayTracksOnTopOf } from '../editor/model/timeline/tracks';
import { clipDuration, clipEnd, clipSpeed, isGeneratedClip, isMediaClip, isOverlayClip, isVisualClip, sortClips } from '../editor/model/timeline/timeline-utils';
import type { EditorClip, EditorTrackDefinition, EffectType, KeyframeEasing, KeyframeProperty, MotionElement, TextAnimation, TransitionType } from '../editor/types';
import { ArgumentError, validateArgs, type JsonSchema } from './schema';

export const AGENT_API_VERSION = '1.0';

export interface AgentMedia {
  id: string;
  name: string;
  kind: 'video' | 'audio' | 'image';
  duration: number;
}

/** Everything a tool may read. Times are in seconds on the timeline. */
export interface AgentState {
  name: string;
  format: StudioFormat;
  fps: number;
  playhead: number;
  duration: number;
  isPlaying: boolean;
  clips: EditorClip[];
  tracks: EditorTrackDefinition[];
  lockedTrackIds: string[];
  markers: TimelineMarker[];
  inPoint: number | null;
  outPoint: number | null;
  media: AgentMedia[];
  selectedClipIds: string[];
  /** Every sequence (timeline) of the project, in tab order; the open one is `active`. */
  sequences?: AgentSequence[];
}

export interface AgentSequence {
  id: string;
  name: string;
  active: boolean;
  format: StudioFormat;
  duration: number;
  clips: number;
}

export interface AgentChanges {
  clips?: EditorClip[];
  markers?: TimelineMarker[];
  inPoint?: number | null;
  outPoint?: number | null;
  /** Clips to select after the change (shows them in the inspector). */
  select?: string[];
}

export interface ExportOptions {
  format: 'mp4' | 'webm';
  resolution: 720 | 1080 | 2160;
  fps: 24 | 30 | 60;
  start?: number;
  end?: number;
}

/** What the editor provides to the tools. */
export interface AgentEnv {
  getState(): AgentState;
  /** Applies the changes as one undo step. */
  commit(changes: AgentChanges): void;
  makeId(prefix: string): string;
  /** A full-length clip for a media pool entry, with its own object URL; null if unknown. */
  mediaTemplate(mediaId: string): EditorClip | null;
  seek(time: number): void;
  play(): void;
  pause(): void;
  undo(): boolean;
  redo(): boolean;
  normalize(clipId: string, target: string): Promise<string>;
  exportVideo(options: ExportOptions): Promise<{ fileName: string; sizeBytes: number; seconds: number }>;
  saveProject(name?: string): Promise<string>;
  /** Downloads a file the tools made (a timeline XML or EDL, or a clip's media under a given name). */
  download(fileName: string, content: Blob | string, type?: string): void;
  /** Turns preview proxies on or off; returns how many are ready, in progress or failed. */
  setProxies(enabled: boolean): { enabled: boolean; ready: number; pending: number; failed: number };
  /** Lottie JSON of an animated Noto emoji (fetched from Google's font CDN). */
  loadSticker(code: string): Promise<string>;
  setProject(patch: { name?: string; format?: StudioFormat; fps?: number }): void;
  /** Sequence management (not undoable: each sequence keeps its own undo history). */
  sequences: {
    create(options: { name?: string; from: 'current' | 'empty'; format?: StudioFormat }): AgentSequence | null;
    /** Opens a sequence by id or name; null when there is none. */
    open(ref: string): AgentSequence | null;
    rename(ref: string, name: string): AgentSequence | null;
    remove(ref: string): boolean;
  };
  /** JPEG data URL of the composed frame at a timeline time. */
  captureFrame(time: number, maxWidth: number): Promise<string>;
  /** Peak levels (0..1, 50 per second of source media) of a clip's media, or null. */
  getPeaks(clipId: string): Promise<Float32Array | null>;
  /** A new track on top of its group, or at the bottom of it (drawn under the rest). */
  addTrack(kind: 'video' | 'audio' | 'overlay', position?: 'top' | 'bottom' | 'lowest'): string;
  /**
   * Recognizes speech locally (Whisper) in a clip's source, or the main voice source, and stores
   * the transcript on the clips (one undo step). Null when there is no audio.
   */
  transcribe(options: { clipId?: string; language?: string; quality?: 'fast' | 'accurate' }): Promise<{ words: number; clipIds: string[] } | null>;
  /** PNG of a video clip's source at a media time, stored in the media library (freeze frame). */
  grabFrame(clipId: string, mediaTime: number): Promise<FreezeStill>;
  /** Where a video clip's picture changes over its media range (auto zoom). Null without video. */
  analyzeActivity(clipId: string): Promise<{ samples: ActivitySample[]; aspect: number } | null>;
  /** JPEG cover: the composed frame at a time with an optional big title. */
  renderCover(time: number, options: { title?: string; accent?: string; position?: 'top' | 'middle' | 'bottom' }): Promise<Blob>;
  /** A synthesized sound effect: a new audio clip, not placed yet (its media is stored once per sound). */
  makeSfx(sound: SfxSound): Promise<EditorClip>;
  /** Spanish or English text spoken by a local neural voice (Piper): a new audio clip, not placed yet. */
  speak(text: string, options: { speed?: number; voice?: string }): Promise<EditorClip>;
  /** The audio a clip uses (its trimmed range) without background noise: a new audio clip, not placed. */
  denoise(clipId: string, strength: number): Promise<EditorClip>;
  /** Free stock video search (Pixabay or Pexels with the user's own key; Wikimedia Commons and NASA without one). */
  searchStock(search: StockSearch): Promise<StockVideo[]>;
  /** Downloads a stock video into the media library: a new video clip, not placed. */
  importStock(video: StockVideo): Promise<EditorClip>;
}

export interface AgentResult {
  ok: boolean;
  message: string;
  data?: unknown;
  /** JPEG data URL (get_frame). */
  image?: string;
}

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Extract<JsonSchema, { type: 'object' }>;
  /** Does not change the project. */
  readOnly?: boolean;
  run(args: Record<string, unknown>, env: AgentEnv): AgentResult | Promise<AgentResult>;
}

export class ToolError extends Error {}

// ----- helpers -----

const round = (value: number) => Math.round(value * 1000) / 1000;
const time = (description: string): JsonSchema => ({ type: ['number', 'string'], description: `${description} Seconds (12.5) or timecode ("00:00:12:15").` });

function seconds(value: unknown, fps: number, name: string): number {
  if (typeof value === 'number') {
    if (value < 0) {
      throw new ToolError(`${name} cannot be negative.`);
    }
    return value;
  }
  const parsed = parseTimecode(String(value), fps);
  if (parsed === null || parsed < 0) {
    throw new ToolError(`${name} "${String(value)}" is not a valid time. Use seconds (12.5) or hh:mm:ss:ff.`);
  }
  return parsed;
}

function findClip(state: AgentState, clipId: unknown) {
  const clip = state.clips.find((entry) => entry.id === clipId);
  if (!clip) {
    throw new ToolError(`No clip with id "${String(clipId)}". Call get_project to see the clip ids.`);
  }
  return clip;
}

function trackKindFor(kind: EditorClip['kind']) {
  return kind === 'audio' ? 'audio' : isOverlayClip({ kind }) ? 'overlay' : 'video';
}

function compatibleTracks(state: AgentState, kind: EditorClip['kind']) {
  return state.tracks.filter((track) => track.kind === trackKindFor(kind));
}

function assertUnlocked(state: AgentState, trackId: string) {
  if (state.lockedTrackIds.includes(trackId)) {
    throw new ToolError(`Track ${trackId} is locked. Unlock it in the editor first.`);
  }
}

/**
 * Unlocked overlay tracks free between two times that draw above every overlay clip in that
 * time (tracks are listed top first), so a new title is never hidden under a full-frame graphic.
 */
function overlayTracksOnTop(state: AgentState, start: number, end: number, exclude: string[] = []) {
  return overlayTracksOnTopOf(state.tracks, state.clips, start, end, [...state.lockedTrackIds, ...exclude]);
}

/**
 * Track for a new clip: the requested one, or a free compatible one. Overlay clips (text,
 * motion) go on a track above whatever is already showing at that time; `addTrack` creates one
 * on top when there is none.
 */
/**
 * Places sound effects on audio tracks that are free at each time, keeping the voice (A3) and
 * music (A2) tracks clear when another track can take them; adds a track when none is free.
 */
async function placeSfx(state: AgentState, env: AgentEnv, events: SfxEvent[], name: (sound: SfxSound) => string) {
  const made = new Map<SfxSound, EditorClip>();
  let clips = [...state.clips];
  const extraTracks: string[] = [];
  const placed: EditorClip[] = [];
  for (const event of events) {
    if (!made.has(event.sound)) {
      made.set(event.sound, await env.makeSfx(event.sound));
    }
    const base = made.get(event.sound)!;
    const length = clipEnd({ ...base, startTime: 0 });
    const start = snapToFrame(event.time, state.fps);
    const free = (trackId: string) => !clips.some((clip) => clip.trackId === trackId && clip.startTime < start + length - 1e-6 && clipEnd(clip) > start + 1e-6);
    const audio = [...state.tracks.filter((track) => track.kind === 'audio').map((track) => track.id), ...extraTracks].filter((id) => !state.lockedTrackIds.includes(id));
    const rank = (id: string) => (id === 'audio-3' ? 2 : id === 'audio-2' ? 1 : 0);
    let trackId = audio.sort((a, b) => rank(a) - rank(b)).find(free);
    if (!trackId) {
      trackId = env.addTrack('audio', 'bottom');
      extraTracks.push(trackId);
    }
    const clip: EditorClip = { ...base, id: env.makeId('sfx'), name: name(event.sound), trackId, startTime: start, volume: event.volume };
    clips.push(clip);
    placed.push(clip);
  }
  clips = clips.sort(sortClips);
  return { clips, placed };
}

/** The voice argument, as the agent reads it: free local voices first, the user's AI voices only on request. */
const VOICE_ARG_DESCRIPTION = `Voice (pick male or female as the user asked). Free, in the browser: ${VOICES.filter(isLocalVoice)
  .map((voice) => `${voice.id} (${voice.label})`)
  .join(', ')}. Kokoro voices sound the most natural. With the user's own AI key, only if they ask for it: ${VOICES.filter((voice) => !isLocalVoice(voice))
  .map((voice) => voice.id)
  .join(', ')} (":en" = English). Default ${VOICES[0].id}.`;

/**
 * Puts a voice clip (generated or recorded) at `start`, on A3 Voz when it is free there, else on
 * another free audio track. One undo step; the clip is selected.
 */
export function placeVoiceClip(env: AgentEnv, voice: EditorClip, start: number, trackId?: unknown) {
  const state = env.getState();
  const length = clipEnd({ ...voice, startTime: 0 });
  const voiceTrack = state.tracks.find((track) => track.id === 'audio-3');
  const voiceFree = voiceTrack && !state.lockedTrackIds.includes(voiceTrack.id) && !state.clips.some((clip) => clip.trackId === voiceTrack.id && clip.startTime < start + length - 1e-6 && clipEnd(clip) > start + 1e-6);
  const clip: EditorClip = { ...voice, startTime: start, trackId: '' };
  clip.trackId = resolveTrack(state, 'audio', trackId ?? (voiceFree ? 'audio-3' : undefined), start, length);
  const { clips, placed, adjusted } = placeNew(state, clip);
  env.commit({ clips, select: [placed.id] });
  return { placed, adjusted, length, state };
}

function resolveTrack(state: AgentState, kind: EditorClip['kind'], requested: unknown, start: number, length: number, addTrack?: () => string) {
  if (requested === undefined && addTrack && trackKindFor(kind) === 'overlay') {
    return overlayTracksOnTop(state, start, start + Math.max(length, 1e-3))[0] ?? addTrack();
  }
  const tracks = compatibleTracks(state, kind);
  if (tracks.length === 0) {
    throw new ToolError(`There is no ${trackKindFor(kind)} track. Call add_track first.`);
  }
  if (requested !== undefined) {
    const track = tracks.find((entry) => entry.id === requested);
    if (!track) {
      throw new ToolError(`A ${kind} clip cannot go on track "${String(requested)}". Valid tracks: ${tracks.map((entry) => entry.id).join(', ')}.`);
    }
    assertUnlocked(state, track.id);
    return track.id;
  }
  const free = (trackId: string) => !state.clips.some((clip) => clip.trackId === trackId && clip.startTime < start + length - 1e-6 && clipEnd(clip) > start + 1e-6);
  const preferred = kind === 'audio' ? 'audio-1' : kind === 'video' || kind === 'image' ? 'video-1' : undefined;
  const ordered = [...tracks].sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
  const open = ordered.filter((track) => !state.lockedTrackIds.includes(track.id));
  const choice = open.find((track) => free(track.id)) ?? open[0];
  if (!choice) {
    throw new ToolError(`Every ${trackKindFor(kind)} track is locked.`);
  }
  return choice.id;
}

/** Places a new clip and reports where it landed. */
function placeNew(state: AgentState, clip: EditorClip) {
  const result = placeClipFree([...state.clips, clip], clip.id, clip.trackId, clip.startTime, state.fps);
  const placed = result.clips.find((entry) => entry.id === clip.id);
  if (!placed) {
    throw new ToolError('The clip could not be placed.');
  }
  return { clips: result.clips, placed, adjusted: result.adjusted };
}

function describeClip(clip: EditorClip, fps: number) {
  const animated = Object.entries(clip.keyframes ?? {})
    .filter(([, keys]) => keys && keys.length > 0)
    .map(([property]) => property);
  return {
    id: clip.id,
    kind: clip.kind,
    name: clip.name,
    track: clip.trackId,
    start: round(clip.startTime),
    end: round(clipEnd(clip)),
    duration: round(clipDuration(clip)),
    timecode: `${formatTimecode(clip.startTime, fps)} - ${formatTimecode(clipEnd(clip), fps)}`,
    ...(isMediaClip(clip) ? { sourceIn: round(clip.trimStart), sourceOut: round(clip.trimEnd), sourceDuration: round(clip.duration) } : {}),
    ...(clip.text ? { text: clip.text } : {}),
    ...(clip.transcript?.words.length ? { transcribedWords: clip.transcript.words.length } : {}),
    ...(clip.words?.length ? { autoCaption: true } : {}),
    ...(clip.caption ? { caption: true } : {}),
    ...(clipSpeed(clip) !== 1 ? { speed: clipSpeed(clip) } : {}),
    ...(clip.reversed ? { reversed: true } : {}),
    ...(!isGeneratedClip(clip) && clip.kind !== 'image' ? { volume: clip.volume, muted: clip.muted } : {}),
    ...(isVisualClip(clip) ? { x: clip.x ?? 0.5, y: clip.y ?? 0.5, scale: clip.scale ?? 1, opacity: clip.opacity ?? 1, rotation: clip.rotation ?? 0 } : {}),
    ...(clip.effects?.length ? { effects: clip.effects.map((effect) => ({ id: effect.id, type: effect.type, enabled: effect.enabled })) } : {}),
    ...(clip.transitionIn ? { transitionIn: clip.transitionIn } : {}),
    ...(clip.transitionOut ? { transitionOut: clip.transitionOut } : {}),
    ...(clip.fadeIn ? { fadeIn: clip.fadeIn } : {}),
    ...(clip.fadeOut ? { fadeOut: clip.fadeOut } : {}),
    ...(clip.filter && clip.filter !== 'none' ? { filter: clip.filter } : {}),
    ...(clip.blendMode ? { blendMode: clip.blendMode } : {}),
    ...(animated.length > 0 ? { animated } : {}),
    ...(clip.textAnimation ? { textAnimation: clip.textAnimation } : {}),
    ...(clip.credit ? { credit: clip.credit } : {}),
    ...(clip.motion ? { motion: { template: clip.motion.template, elements: clip.motion.elements.map(describeElement), ...(clip.motion.scene3d && { scene3d: clip.motion.scene3d }), ...(clip.motion.explainer3d && { explainer3d: clip.motion.explainer3d }) } } : {}),
  };
}

function describeElement(element: MotionElement) {
  return {
    id: element.id,
    type: element.type,
    ...(element.text !== undefined ? { text: element.text } : {}),
    x: round(element.x),
    y: round(element.y),
    width: round(element.width),
    height: round(element.height),
    ...(element.color ? { color: element.color } : {}),
    ...(element.start !== undefined ? { start: element.start } : {}),
    ...(element.end !== undefined ? { end: element.end } : {}),
    ...(element.in && element.in !== 'none' ? { in: element.in } : {}),
    ...(element.out && element.out !== 'none' ? { out: element.out } : {}),
    ...(element.loop && element.loop !== 'none' ? { loop: element.loop } : {}),
    ...(element.type === 'counter' ? { from: element.from ?? 0, to: element.to ?? 100, prefix: element.prefix ?? '', suffix: element.suffix ?? '' } : {}),
    ...(element.textAnimation ? { textAnimation: element.textAnimation } : {}),
    ...(element.type === 'icon' ? { icon: element.icon } : {}),
    ...(element.type === 'lottie'
      ? { sticker: element.lottie?.emoji ? String.fromCodePoint(...element.lottie.emoji.split('_').map((hex) => parseInt(hex, 16))) : 'lottie file', speed: element.speed ?? 1, repeat: element.repeat !== false }
      : {}),
  };
}

/** Compact project description an LLM can reason about. */
export function describeProject(state: AgentState) {
  return {
    apiVersion: AGENT_API_VERSION,
    name: state.name,
    format: state.format,
    fps: state.fps,
    duration: round(state.duration),
    playhead: round(state.playhead),
    isPlaying: state.isPlaying,
    tracks: state.tracks.map((track) => ({
      id: track.id,
      label: track.label,
      kind: track.kind,
      ...(state.lockedTrackIds.includes(track.id) ? { locked: true } : {}),
      clips: state.clips.filter((clip) => clip.trackId === track.id).length,
    })),
    clips: [...state.clips].sort(sortClips).map((clip) => describeClip(clip, state.fps)),
    markers: state.markers.map((marker) => ({ id: marker.id, time: round(marker.time), label: marker.label, color: marker.color })),
    range: state.inPoint !== null || state.outPoint !== null ? { in: state.inPoint, out: state.outPoint } : null,
    media: state.media,
    selectedClipIds: state.selectedClipIds,
    ...(state.sequences && state.sequences.length > 1 ? { sequences: state.sequences.map((sequence) => ({ ...sequence, duration: round(sequence.duration) })) } : {}),
    notes: 'Tracks are listed top to bottom: upper tracks draw over lower ones. Times are seconds on the timeline. x/y are 0..1 of the frame (0.5 = center).',
  };
}

/** Silent stretches of a clip (timeline seconds) from its peak levels. */
export function findSilentRanges(clip: EditorClip, peaks: Float32Array, thresholdDb: number, minDuration: number, peaksPerSecond = AUDIO_PEAKS_PER_SECOND) {
  const threshold = 10 ** (thresholdDb / 20);
  const speed = clipSpeed(clip);
  const step = 1 / peaksPerSecond;
  const ranges: Array<{ start: number; end: number }> = [];
  let runStart: number | null = null;
  const length = clipDuration(clip);
  for (let local = 0; local <= length + 1e-9; local += step / speed) {
    const media = clip.reversed ? clip.trimEnd - local * speed : clip.trimStart + local * speed;
    const index = Math.floor(media * peaksPerSecond);
    const level = index >= 0 && index < peaks.length ? peaks[index] : 0;
    const silent = level < threshold && local < length;
    if (silent && runStart === null) {
      runStart = local;
    } else if (!silent && runStart !== null) {
      if (local - runStart >= minDuration) {
        ranges.push({ start: round(clip.startTime + runStart), end: round(clip.startTime + local) });
      }
      runStart = null;
    }
  }
  if (runStart !== null && length - runStart >= minDuration) {
    ranges.push({ start: round(clip.startTime + runStart), end: round(clipEnd(clip)) });
  }
  return ranges;
}

/** Clip fields an agent may set with update_clip. */
const CLIP_FIELDS: Record<string, JsonSchema> = {
  name: { type: 'string' },
  text: { type: 'string', description: 'Text clips only. Use \\n for line breaks.' },
  fontSize: { type: 'number', minimum: 8, maximum: 300, description: 'Pixels at 1080p.' },
  color: { type: 'string', description: 'Text color, CSS hex like #ffffff.' },
  background: { type: 'string', description: 'Text box color (CSS color) or "transparent".' },
  x: { type: 'number', minimum: -0.5, maximum: 1.5, description: 'Horizontal center, 0..1 of the frame width.' },
  y: { type: 'number', minimum: -0.5, maximum: 1.5, description: 'Vertical center, 0..1 of the frame height.' },
  scale: { type: 'number', minimum: 0.05, maximum: 4 },
  rotation: { type: 'number', minimum: -360, maximum: 360, description: 'Degrees.' },
  opacity: { type: 'number', minimum: 0, maximum: 1 },
  volume: { type: 'number', minimum: 0, maximum: 2, description: '1 = original level.' },
  muted: { type: 'boolean' },
  speed: { type: 'number', minimum: 0.25, maximum: 4, description: 'Media clips only. 2 = twice as fast (half as long).' },
  reversed: { type: 'boolean', description: 'Media clips only. Plays backwards (audio is muted).' },
  fadeIn: { type: 'number', minimum: 0, maximum: 30, description: 'Seconds of fade from transparent/silent.' },
  fadeOut: { type: 'number', minimum: 0, maximum: 30, description: 'Seconds of fade to transparent/silent.' },
  filter: { type: 'string', enum: ['none', 'warm', 'cool', 'mono', 'dramatic'] },
  blendMode: { type: 'string', enum: BLEND_MODES.map((mode) => mode.value) },
  fit: { type: 'string', enum: ['cover', 'contain'], description: 'cover fills the frame (crops), contain shows it all.' },
  caption: { type: 'boolean', description: 'Text clips: mark as subtitle (exported to SRT/VTT).' },
};

const ADJUSTMENT_FIELDS: Record<string, JsonSchema> = {
  brightness: { type: 'number', minimum: -1, maximum: 1 },
  contrast: { type: 'number', minimum: -1, maximum: 1 },
  saturation: { type: 'number', minimum: -1, maximum: 1 },
  temperature: { type: 'number', minimum: -1, maximum: 1, description: 'Negative = cooler (blue), positive = warmer (orange).' },
  hue: { type: 'number', minimum: -180, maximum: 180 },
  blur: { type: 'number', minimum: 0, maximum: 40 },
  vignette: { type: 'number', minimum: 0, maximum: 1 },
};

const AUDIO_FIELDS: Record<string, JsonSchema> = {
  gainDb: { type: 'number', minimum: -24, maximum: 24 },
  eqLow: { type: 'number', minimum: -12, maximum: 12, description: 'dB at 200 Hz.' },
  eqMid: { type: 'number', minimum: -12, maximum: 12, description: 'dB at 1.5 kHz.' },
  eqHigh: { type: 'number', minimum: -12, maximum: 12, description: 'dB at 5 kHz.' },
  highpass: { type: 'number', minimum: 0, maximum: 400, description: 'Hz, removes rumble below it (0 = off).' },
  compressor: { type: 'boolean' },
  compThreshold: { type: 'number', minimum: -60, maximum: 0 },
  compRatio: { type: 'number', minimum: 1, maximum: 20 },
  duck: { type: 'boolean', description: 'Lower this clip while other tracks have sound (background music).' },
  duckAmount: { type: 'number', minimum: -30, maximum: -3 },
};

const TEXT_ANIMATION_FIELDS: Record<string, JsonSchema> = {
  in: { type: 'string', enum: TEXT_ANIMATION_PRESETS.map((entry) => entry.value), description: 'How each unit comes in.' },
  out: { type: 'string', enum: TEXT_ANIMATION_PRESETS.map((entry) => entry.value), description: 'How each unit leaves at the end.' },
  unit: { type: 'string', enum: ['letter', 'word', 'line'], description: 'What animates on its own. Default word.' },
  stagger: { type: 'number', minimum: 0, maximum: 2, description: 'Seconds between units. Default 0.08.' },
  duration: { type: 'number', minimum: 0.01, maximum: 5, description: 'Seconds per unit. Default 0.4.' },
  loop: { type: 'string', enum: TEXT_LOOP_PRESETS.map((entry) => entry.value), description: 'Movement while on screen.' },
  highlight: { type: 'string', enum: TEXT_HIGHLIGHT_MODES.map((entry) => entry.value), description: 'Marks the word being said (karaoke): color or box. Words are spread over the clip in proportion to their length.' },
  highlightColor: { type: 'string', description: 'CSS color of the highlight.' },
  keywords: { type: 'array', items: { type: 'string' }, description: 'Key words that stay marked in a colored box while the text is on screen (case and accents ignored). [] removes them.' },
  keywordColor: { type: 'string', description: 'Box color of the key words (default yellow #facc15); the word turns dark or white to read on it.' },
};

const ELEMENT_FIELDS: Record<string, JsonSchema> = {
  id: { type: 'string', description: 'Optional; generated when missing.' },
  type: { type: 'string', enum: ['rect', 'ellipse', 'text', 'counter', 'progress', 'icon', 'character'] },
  x: { type: 'number', minimum: -1, maximum: 2, description: 'Center, 0..1 of the frame width.' },
  y: { type: 'number', minimum: -1, maximum: 2, description: 'Center, 0..1 of the frame height.' },
  width: { type: 'number', minimum: 0, maximum: 3, description: 'Fraction of the frame width (text: wrap width).' },
  height: { type: 'number', minimum: 0, maximum: 3, description: 'Fraction of the frame height.' },
  color: { type: 'string', description: 'Fill (shapes, progress) or text color. "transparent" for outline-only shapes.' },
  opacity: { type: 'number', minimum: 0, maximum: 1 },
  rotation: { type: 'number', minimum: -360, maximum: 360 },
  radius: { type: 'number', minimum: 0, maximum: 2000, description: 'Corner radius in pixels at the project base width.' },
  strokeColor: { type: 'string' },
  strokeWidth: { type: 'number', minimum: 0, maximum: 200, description: 'Shapes: pixels. Text: fraction of the font size (0..0.3).' },
  gradient: {
    type: 'object',
    properties: {
      colors: { type: 'array', items: { type: 'string' }, minItems: 2 },
      angle: { type: 'number', description: 'Degrees, 90 = top to bottom (default), 0 = left to right.' },
      radial: { type: 'boolean', description: 'From the center out instead of linear.' },
    },
    required: ['colors'],
    additionalProperties: false,
    description: 'Shapes: gradient fill instead of the flat color (backgrounds, glows, cards with depth).',
  },
  shadow: { type: 'boolean' },
  start: { type: 'number', minimum: 0, description: 'Seconds from the clip start when it appears. Default 0.' },
  end: { type: 'number', minimum: 0, description: 'Seconds from the clip start when it leaves. Default: clip end.' },
  in: { type: 'string', enum: ELEMENT_ANIMATIONS.map((entry) => entry.value) },
  out: { type: 'string', enum: ELEMENT_ANIMATIONS.map((entry) => entry.value) },
  animDuration: { type: 'number', minimum: 0.05, maximum: 10, description: 'Seconds of the in/out animations. Default 0.5.' },
  loop: { type: 'string', enum: ELEMENT_LOOPS.map((entry) => entry.value) },
  text: { type: 'string', description: 'text elements. Use \\n for line breaks.' },
  fontSize: { type: 'number', minimum: 4, maximum: 400, description: 'Pixels at the project base width (1280 for 16:9, 720 for 9:16, 1080 for 1:1).' },
  fontWeight: { type: 'integer', minimum: 100, maximum: 900 },
  fontFamily: { type: 'string', description: 'CSS font family.' },
  align: { type: 'string', enum: ['left', 'center', 'right'] },
  textAnimation: { type: 'object', properties: TEXT_ANIMATION_FIELDS, additionalProperties: false, description: 'Kinetic text for text elements.' },
  from: { type: 'number', description: 'counter: start number; progress: start fill 0..1.' },
  to: { type: 'number', description: 'counter: final number; progress: end fill 0..1.' },
  decimals: { type: 'integer', minimum: 0, maximum: 4 },
  prefix: { type: 'string' },
  suffix: { type: 'string' },
  countDuration: { type: 'number', minimum: 0.1, maximum: 60, description: 'counter: seconds to reach `to`. Default 1.5.' },
  trackColor: { type: 'string', description: 'progress: color of the empty part.' },
  pose: { type: 'string', enum: ['idle', 'talk', 'point', 'wave', 'think', 'celebrate'], description: 'character elements: a flat cartoon presenter that talks (mouth moves), points to the right (flip: true points left), waves, thinks or celebrates. Its box is about 0.6 x its height in pixels; the feet sit on the bottom edge. Default talk.' },
  face: { type: 'string', enum: ['neutral', 'happy', 'laugh', 'surprised', 'worried', 'angry', 'sad', 'thinking', 'smug', 'scared', 'talking', 'sleepy'], description: 'character elements: expression (default from the pose).' },
  flip: { type: 'boolean', description: 'character elements: mirror, to look and point to the left.' },
  character: {
    type: 'object',
    properties: { color: { type: 'string', description: 'Shirt.' }, skin: { type: 'string' }, hair: { type: 'string' }, hat: { type: 'string', enum: ['none', 'top', 'cap', 'helmet', 'bun'] } },
    additionalProperties: false,
    description: 'character elements: look of the presenter.',
  },
  icon: { type: 'string', description: `icon elements: a line icon drawn in color (strokeWidth = line width on a 24-unit grid, default 2; keep width and height square). Names: ${ICON_NAMES.join(', ')}.` },
};

const { id: _elementId, type: _elementType, ...ELEMENT_EDIT_FIELDS } = ELEMENT_FIELDS;

function cleanElement(raw: Record<string, unknown>, id: string): MotionElement {
  const element = { ...raw, id } as unknown as MotionElement;
  if (typeof element.text === 'string') {
    element.text = element.text.replace(/\\n/g, '\n');
  }
  if (element.start !== undefined && element.end !== undefined && element.end <= element.start) {
    throw new ToolError(`Element ${id}: end must be after start.`);
  }
  if (element.type === 'icon' && !isIconName(element.icon)) {
    throw new ToolError(`Element ${id}: unknown icon "${String(element.icon ?? '')}". Use one of the names in the icon field description.`);
  }
  return element;
}

/** Element ids unique inside the scene. */
function elementIds(existing: MotionElement[], raws: Array<Record<string, unknown>>) {
  const used = new Set(existing.map((element) => element.id));
  return raws.map((raw, index) => {
    let id = typeof raw.id === 'string' && raw.id ? raw.id : `${String(raw.type ?? 'el')}-${index + 1}`;
    let suffix = 2;
    while (used.has(id)) {
      id = `${typeof raw.id === 'string' && raw.id ? raw.id : String(raw.type ?? 'el')}-${index + suffix}`;
      suffix += 1;
    }
    used.add(id);
    return id;
  });
}

/** Stock videos seen in this session, by id (search_stock_video -> add_stock_video). */
const stockCache = new Map<string, StockVideo>();

const SCENE3D_FIELDS: Record<string, JsonSchema> = {
  world: { type: 'string', enum: SCENE3D_WORLDS.map((world) => world.value) },
  light: { type: 'string', enum: SCENE3D_LIGHTS },
  style: { type: 'string', enum: SCENE3D_STYLES.map((style) => style.value), description: 'toon (default cartoon), pixel (8-bit), noir (black and white).' },
  seed: { type: 'number', description: 'Varies the generated houses and trees.' },
  props: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: SCENE3D_PROPS },
        x: { type: 'number' },
        z: { type: 'number' },
        rotation: { type: 'number', description: 'Degrees.' },
        color: { type: 'string' },
        scale: { type: 'number' },
        text: { type: 'string', description: 'sign: up to 12 characters.' },
      },
      required: ['type', 'x', 'z'],
    },
  },
  characters: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        x: { type: 'number' },
        z: { type: 'number' },
        color: { type: 'string', description: 'Shirt.' },
        skin: { type: 'string' },
        hair: { type: 'string' },
        hat: { type: 'string', enum: SCENE3D_HATS },
        height: { type: 'number', description: 'Meters, default 1.7.' },
        face: { type: 'string', enum: SCENE3D_FACES },
        moves: {
          type: 'array',
          items: {
            type: 'object',
            properties: { t: { type: 'number' }, x: { type: 'number' }, z: { type: 'number' } },
            required: ['t', 'x', 'z'],
          },
          description: 'Walk to x/z, arriving at t.',
        },
        faces: {
          type: 'array',
          items: {
            type: 'object',
            properties: { t: { type: 'number' }, face: { type: 'string', enum: SCENE3D_FACES } },
            required: ['t', 'face'],
          },
          description: '"talking" moves the mouth.',
        },
        start: { type: 'number' },
        end: { type: 'number' },
      },
      required: ['id', 'x', 'z'],
    },
  },
  camera: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        t: { type: 'number' },
        position: { type: 'array', items: { type: 'number' }, minItems: 3 },
        target: { type: 'array', items: { type: 'number' }, minItems: 3 },
        fov: { type: 'number' },
        roll: { type: 'number' },
        cut: { type: 'boolean' },
      },
      required: ['t', 'position', 'target'],
    },
  },
  flashes: { type: 'array', items: { type: 'number' }, description: 'White flash times (cut transitions).' },
  shakes: { type: 'array', items: { type: 'number' }, description: 'Camera shake times (impacts).' },
};

/**
 * A story beat's scene is written before the voice exists (a chat writes every step at once), so
 * its times are fractions of the beat: they become seconds of the spoken sentence here.
 */
export function storyTimesToSeconds(scene: Record<string, unknown>, length: number) {
  const at = (value: unknown) => Math.round(Math.min(1, Math.max(0, Number(value) || 0)) * length * 1000) / 1000;
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    ...scene,
    characters: list(scene.characters).map((entry) => {
      const character = entry as Record<string, unknown>;
      return {
        ...character,
        moves: list(character.moves).map((move) => ({ ...(move as object), t: at((move as { t?: unknown }).t) })),
        faces: list(character.faces).map((face) => ({ ...(face as object), t: at((face as { t?: unknown }).t) })),
        ...(character.start !== undefined ? { start: at(character.start) } : {}),
        ...(character.end !== undefined ? { end: at(character.end) } : {}),
      };
    }),
    camera: list(scene.camera).map((key) => ({ ...(key as object), t: at((key as { t?: unknown }).t) })),
    flashes: list(scene.flashes).map(at),
    shakes: list(scene.shakes).map(at),
  };
}

function findMotionClip(state: AgentState, clipId: unknown) {
  const clip = findClip(state, clipId);
  if (clip.kind !== 'motion' || !clip.motion) {
    throw new ToolError(`Clip "${clip.id}" is not a motion clip. Use add_motion to create one.`);
  }
  return clip as EditorClip & { motion: NonNullable<EditorClip['motion']> };
}

function findElement(clip: EditorClip & { motion: NonNullable<EditorClip['motion']> }, elementId: unknown) {
  const element = clip.motion.elements.find((entry) => entry.id === elementId);
  if (!element) {
    throw new ToolError(`No element "${String(elementId)}" in clip ${clip.id}. Elements: ${clip.motion.elements.map((entry) => entry.id).join(', ')}.`);
  }
  return element;
}

const EFFECT_TYPES = EFFECT_DEFINITIONS.filter((definition) => !definition.custom || definition.custom === 'curves' || definition.custom === 'wheels').map((definition) => definition.type);
const EASINGS: KeyframeEasing[] = ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'hold'];

// ----- tools -----

/** Most characters of a top caption in 9:16 (one line of reel captions). */
const TOP_CAPTION_CHARS = 20;

/** Illustrated explainer scenes and 3D scenes fill the middle of the frame (captions go on top). */
function isSceneClip(clip: EditorClip) {
  return clip.kind === 'motion' && (Boolean(clip.motion?.scene3d) || Boolean(clip.motion?.explainer3d) || SCENE_TEMPLATES.some((template) => template.id === clip.motion?.template));
}

export const AGENT_TOOLS: AgentTool[] = [
  {
    name: 'get_project',
    title: 'Leer el proyecto',
    description:
      'Returns the whole project: format, fps, duration, playhead, tracks (top to bottom), every clip with id, track, start/end, source in/out, text, transform, effects and transitions, markers, the in/out range and the media pool. Call it first and after edits to get clip ids.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    run: (_args, env) => ({ ok: true, message: 'Project state.', data: describeProject(env.getState()) }),
  },
  {
    name: 'list_capabilities',
    title: 'Ver opciones disponibles',
    description: 'Lists the values other tools accept: effect types with their parameters, transitions, text templates, animation presets, keyframe properties, blend modes, loudness targets, marker colors, motion graphics templates and element options, and kinetic text styles.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    run: () => ({
      ok: true,
      message: 'Available options.',
      data: {
        effects: EFFECT_DEFINITIONS.filter((definition) => EFFECT_TYPES.includes(definition.type)).map((definition) => ({
          type: definition.type,
          label: definition.label,
          hint: definition.hint,
          params: definition.params.filter((param) => param.type === 'range').map((param) => ({ key: param.key, label: param.label, min: param.min, max: param.max, default: param.default })),
        })),
        transitions: TRANSITION_TYPES.map((entry) => entry.value),
        textTemplates: TEXT_TEMPLATES.map((template) => ({ id: template.id, label: template.label, hint: template.hint })),
        animationPresets: ANIMATION_PRESETS.map((preset) => ({ id: preset.id, label: preset.label, kind: preset.kind, ...(preset.only ? { only: preset.only } : {}) })),
        keyframeProperties: KEYFRAME_PROPERTIES.map((property) => ({ id: property.id, min: property.min, max: property.max })),
        blendModes: BLEND_MODES.map((mode) => mode.value),
        loudnessTargets: LOUDNESS_TARGETS.map((target) => target.value),
        markerColors: MARKER_COLORS,
        fps: PROJECT_FPS_OPTIONS,
        formats: ['16:9', '9:16', '1:1', '4:5'],
        explainer3d: {
          worlds: EXPLAINER_WORLDS.map((world) => ({ id: world.value, use: world.use, objects: explainerObjects(world.value).map((object) => `${object.id} (${object.kind})`) })),
          shots: EXPLAINER_SHOTS,
          events: Object.fromEntries(EXPLAINER_EVENTS.map((event) => [event, EXPLAINER_EVENT_HELP[event]])),
        },
        scene3d: { worlds: SCENE3D_WORLDS.map((world) => world.value), lights: SCENE3D_LIGHTS, styles: SCENE3D_STYLES.map((style) => style.value), props: SCENE3D_PROPS, faces: SCENE3D_FACES, hats: SCENE3D_HATS },
        motionTemplates: MOTION_TEMPLATES.map((template) => ({ id: template.id, label: template.label, hint: template.hint, duration: template.duration, defaults: template.defaults })),
        motionElementTypes: ['rect', 'ellipse', 'text', 'counter', 'progress'],
        motionElementAnimations: ELEMENT_ANIMATIONS.map((entry) => entry.value),
        motionElementLoops: ELEMENT_LOOPS.map((entry) => entry.value),
        textAnimationStyles: TEXT_ANIMATION_STYLES.map((style) => ({ id: style.id, label: style.label, hint: style.hint, animation: style.animation })),
        textAnimationPresets: TEXT_ANIMATION_PRESETS.map((entry) => entry.value),
        textLoops: TEXT_LOOP_PRESETS.map((entry) => entry.value),
        textHighlights: TEXT_HIGHLIGHT_MODES.map((entry) => entry.value),
        captionLooks: CAPTION_LOOKS.map((look) => ({ id: look.id, hint: look.hint })),
        speech: { languages: SPEECH_LANGUAGES.map((language) => language.value), note: 'transcribe runs Whisper in the browser: free and private. Then get_transcript, auto_captions, remove_words.' },
        socialSafeZones: { '9:16': socialSafeZones('9:16'), note: 'Frame fractions that Reels, TikTok and Shorts cover with their interface in vertical video. Keep text and faces out of them.' },
      },
    }),
  },
  {
    name: 'get_frame',
    title: 'Ver un fotograma',
    description: 'Renders the composed video frame at a timeline time and returns it as a JPEG image, so you can see what the viewer sees (text placement, colors, framing).',
    inputSchema: { type: 'object', properties: { time: time('Timeline time. Defaults to the playhead.'), maxWidth: { type: 'integer', minimum: 160, maximum: 1920, description: 'Default 960.' } }, additionalProperties: false },
    readOnly: true,
    run: async (args, env) => {
      const state = env.getState();
      const at = args.time === undefined ? state.playhead : seconds(args.time, state.fps, 'time');
      const image = await env.captureFrame(Math.min(at, Math.max(0, state.duration)), Number(args.maxWidth ?? 960));
      return { ok: true, message: `Frame at ${formatTimecode(at, state.fps)}.`, image };
    },
  },
  {
    name: 'find_silences',
    title: 'Detectar silencios',
    description: 'Finds silent stretches in clips with audio (timeline seconds), e.g. to remove pauses with remove_range. Uses the audio level only (it does not understand speech).',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string', description: 'One clip; default: every video/audio clip.' },
        thresholdDb: { type: 'number', minimum: -80, maximum: -10, description: 'Level below which audio counts as silence. Default -40.' },
        minDuration: { type: 'number', minimum: 0.1, maximum: 30, description: 'Shortest silence to report, seconds. Default 0.7.' },
      },
      additionalProperties: false,
    },
    readOnly: true,
    run: async (args, env) => {
      const state = env.getState();
      const targets = args.clipId ? [findClip(state, args.clipId)] : state.clips.filter((clip) => isMediaClip(clip) && clip.kind !== 'image');
      const found: Array<{ clipId: string; start: number; end: number }> = [];
      for (const clip of targets) {
        const peaks = await env.getPeaks(clip.id);
        if (peaks) {
          findSilentRanges(clip, peaks, Number(args.thresholdDb ?? -40), Number(args.minDuration ?? 0.7)).forEach((range) => found.push({ clipId: clip.id, ...range }));
        }
      }
      return { ok: true, message: found.length ? `${found.length} silent range(s).` : 'No silences found.', data: { silences: found } };
    },
  },
  {
    name: 'transcribe',
    title: 'Transcribir la voz',
    description:
      'Recognizes the speech of a video/audio clip with Whisper running locally in the browser (free, private; the first run downloads the model, ~80 MB fast / ~230 MB accurate). Without clipId it uses the source with the most time on the timeline. Then use get_transcript, auto_captions or remove_words. Can take a while on long videos.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string', description: 'A video or audio clip; every clip of the same source gets the transcript.' },
        language: { type: 'string', enum: SPEECH_LANGUAGES.map((language) => language.value), description: 'Spoken language. Default spanish. "auto" detects it (less reliable).' },
        quality: { type: 'string', enum: ['fast', 'accurate'], description: 'fast = whisper-base (default), accurate = whisper-small.' },
      },
      additionalProperties: false,
    },
    run: async (args, env) => {
      if (args.clipId) {
        const clip = findClip(env.getState(), args.clipId);
        if (clip.kind !== 'video' && clip.kind !== 'audio') {
          throw new ToolError(`Clip "${clip.id}" is ${clip.kind}: only video and audio clips have speech.`);
        }
      }
      const result = await env.transcribe({ clipId: args.clipId as string | undefined, language: (args.language as string | undefined) ?? 'spanish', quality: (args.quality as 'fast' | 'accurate' | undefined) ?? 'fast' });
      if (!result) {
        throw new ToolError('Nothing was transcribed: no clip with readable audio (or another transcription is running).');
      }
      return { ok: true, message: result.words ? `Transcribed ${result.words} words; stored on ${result.clipIds.length} clip(s). Read them with get_transcript.` : 'No speech was recognized.', data: result };
    },
  },
  {
    name: 'get_transcript',
    title: 'Leer la transcripcion',
    description:
      'Returns the transcribed words on the timeline (after transcribe): text, start/end in timeline seconds, the clip and word index (to pass to remove_words) and filler=true for hesitations (eh, em, "este" between pauses). Also the plain text. Use it to find where things are said, cut mistakes, or pick highlights for a short.',
    inputSchema: { type: 'object', properties: { start: time('From this timeline time.'), end: time('Up to this timeline time.') }, additionalProperties: false },
    readOnly: true,
    run: (args, env) => {
      const state = env.getState();
      const from = args.start === undefined ? 0 : seconds(args.start, state.fps, 'start');
      const to = args.end === undefined ? Infinity : seconds(args.end, state.fps, 'end');
      const all = timelineWords(state.clips);
      if (all.length === 0) {
        return { ok: true, message: 'There is no transcript yet. Call transcribe first.', data: { words: [], text: '' } };
      }
      const fillers = new Set(findFillers(all).map((word) => `${word.clipId}:${word.index}`));
      const words = all.filter((word) => word.end > from && word.start < to);
      return {
        ok: true,
        message: `${words.length} word(s)${fillers.size ? `, ${fillers.size} filler(s) in the whole transcript` : ''}.`,
        data: {
          text: words.map((word) => word.text).join(' '),
          words: words.map((word) => ({ text: word.text, start: round(word.start), end: round(word.end), clipId: word.clipId, index: word.index, ...(fillers.has(`${word.clipId}:${word.index}`) ? { filler: true } : {}) })),
        },
      };
    },
  },
  {
    name: 'auto_captions',
    title: 'Subtitulos automaticos',
    description:
      'Creates captions from the transcript (call transcribe first), timed word by word. look: plain (sentence on a dark box), karaoke (big text, a colored box follows the spoken word) or word-pop (each word pops in when said, reel style). Replaces earlier auto captions. In 9:16 they sit above the app buttons. Change their style later with update_clip / set_text_animation.',
    inputSchema: {
      type: 'object',
      properties: {
        look: { type: 'string', enum: CAPTION_LOOKS.map((look) => look.id), description: 'Default karaoke.' },
        maxChars: { type: 'integer', minimum: 8, maximum: 90, description: 'Most characters per caption.' },
        position: { type: 'string', enum: ['top', 'middle', 'bottom'], description: 'Default: top when the video has illustrated or 3D scenes (they fill the middle), else the usual place for the format (9:16: middle third). In 9:16 top captions hang just under the account row and bottom ones stand just over the description, never inside the zones the app covers.' },
        keywords: { type: 'array', items: { type: 'string' }, description: 'Key words to mark in a colored box in the captions that contain them, explainer-short style (e.g. the numbers and names that matter).' },
        autoKeywords: { type: 'boolean', description: 'Mark one key word per caption, picked automatically (a number, else its longest meaningful word), where keywords has none.' },
        keywordColor: { type: 'string', description: 'Box color of the key words. Default yellow.' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const look = (args.look as CaptionLook | undefined) ?? 'karaoke';
      if (timelineWords(state.clips).length === 0) {
        throw new ToolError('There is no transcript yet. Call transcribe first.');
      }
      const position = (args.position as CaptionPosition | undefined) ?? (state.clips.some(isSceneClip) ? 'top' : undefined);
      // Top captions of vertical video keep to one line: a second one would cover the scene title.
      const maxChars = position === 'top' && state.format === '9:16' ? Math.min((args.maxChars as number | undefined) ?? TOP_CAPTION_CHARS, TOP_CAPTION_CHARS) : (args.maxChars as number | undefined);
      const groups = captionGroupsFor(state.clips, look, state.format, maxChars);
      if (groups.length === 0) {
        throw new ToolError('The transcript has no words inside the clips on the timeline.');
      }
      const kept = state.clips.filter((clip) => !isAutoCaption(clip) || state.lockedTrackIds.includes(clip.trackId));
      const start = groups[0].start;
      const end = groups[groups.length - 1].end;
      const trackId = freeCaptionTrack(state.tracks, kept, start, end, state.lockedTrackIds, state.clips.find(isAutoCaption)?.trackId) ?? env.addTrack('overlay');
      const keywords = { words: args.keywords as string[] | undefined, auto: args.autoKeywords === true, color: args.keywordColor as string | undefined };
      const captions = buildCaptionClips(groups, look, state.format, trackId, () => env.makeId('cap'), state.fps, position, keywords);
      env.commit({ clips: [...kept, ...captions].sort(sortClips), select: captions.slice(0, 1).map((clip) => clip.id) });
      const marked = captions.filter((clip) => clip.textAnimation?.keywords?.length).length;
      return { ok: true, message: `${captions.length} caption(s) (${look}) on ${trackId}${marked ? `, ${marked} with key words` : ''}.`, data: { clipIds: captions.map((clip) => clip.id), trackId } };
    },
  },
  {
    name: 'check_layout',
    title: 'Revisar zonas seguras y superposiciones',
    description:
      'Reviews the layout of the whole video: text and graphics inside the zones Reels/TikTok/Shorts cover in 9:16 (account row, side buttons, description) and captions covering a graphic\'s text at the same time. With fix (default true) it refits graphics into the free area, moves texts out of the zones and moves covering captions to the other caption band, as one undo step. Call it last, after captions; the editor also runs it after a pasted script.',
    inputSchema: {
      type: 'object',
      properties: {
        fix: { type: 'boolean', description: 'Fix what has an obvious fix. Default true.' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const report = checkLayout(state.clips, state.format, args.fix !== false);
      const fixed = report.issues.filter((issue) => issue.fixed);
      const left = report.issues.filter((issue) => !issue.fixed);
      if (fixed.length > 0) {
        env.commit({ clips: report.clips });
      }
      const message =
        report.issues.length === 0
          ? 'Layout OK: nothing in the app zones, no caption covers a graphic.'
          : `${fixed.length} layout issue(s) fixed${left.length ? `, ${left.length} left: ${left.slice(0, 5).map((issue) => `${issue.time}s ${issue.message}`).join(' ')}` : ''}.`;
      return { ok: true, message, data: { issues: report.issues } };
    },
  },
  {
    name: 'highlight_keywords',
    title: 'Resaltar palabras clave',
    description:
      'Marks key words in a colored box in captions (all captions, or the text clips in clipIds), like explainer shorts. words: the words or phrases to mark where they appear; auto: one key word per caption where words has none. Neither: removes the marks. One undo step.',
    inputSchema: {
      type: 'object',
      properties: {
        words: { type: 'array', items: { type: 'string' } },
        auto: { type: 'boolean' },
        color: { type: 'string', description: 'Box color. Default: the current one, else yellow.' },
        clipIds: { type: 'array', items: { type: 'string' }, description: 'Text clips to change. Default: every caption.' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const ids = args.clipIds as string[] | undefined;
      const targets = ids ? ids.map((id) => findClip(state, id)) : state.clips.filter((clip) => clip.kind === 'text' && clip.caption);
      if (targets.length === 0) {
        throw new ToolError('There are no captions. Make them first with auto_captions or add_captions.');
      }
      for (const clip of targets) {
        if (clip.kind !== 'text') {
          throw new ToolError(`${clip.id} is a ${clip.kind} clip; key words go on text clips (for motion text use set_text_animation with elementId).`);
        }
        assertUnlocked(state, clip.trackId);
      }
      const words = args.words as string[] | undefined;
      const clear = !args.auto && !words?.length;
      let marked = 0;
      const changed = new Map(
        targets.map((clip) => {
          const { keywords: _old, keywordColor, ...rest } = clip.textAnimation ?? {};
          const color = (args.color as string | undefined) ?? keywordColor;
          const base = { ...clip, textAnimation: hasTextAnimation(rest) ? rest : undefined };
          const patch = clear ? {} : withKeywords(base, clip.text ?? '', { words, auto: args.auto === true, color });
          if (patch.textAnimation) {
            marked += 1;
          }
          return [clip.id, { ...base, ...patch }];
        }),
      );
      env.commit({ clips: state.clips.map((clip) => changed.get(clip.id) ?? clip), select: targets.slice(0, 1).map((clip) => clip.id) });
      return { ok: true, message: clear ? `Key words removed from ${targets.length} clip(s).` : `${marked} of ${targets.length} clip(s) with key words.`, data: { clipIds: targets.map((clip) => clip.id) } };
    },
  },
  {
    name: 'remove_words',
    title: 'Quitar palabras',
    description:
      'Edit by text: cuts the time of transcript words from all unlocked tracks and closes the gaps (cuts land in the silence between words). Pass words from get_transcript ({clipId, index}) and/or fillers=true to remove every filler word. One undo step.',
    inputSchema: {
      type: 'object',
      properties: {
        words: { type: 'array', items: { type: 'object', properties: { clipId: { type: 'string' }, index: { type: 'integer', minimum: 0 } }, required: ['clipId', 'index'], additionalProperties: false } },
        fillers: { type: 'boolean', description: 'Also remove every filler word.' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const all = timelineWords(state.clips);
      if (all.length === 0) {
        throw new ToolError('There is no transcript yet. Call transcribe first.');
      }
      const byKey = new Map(all.map((word) => [`${word.clipId}:${word.index}`, word]));
      const chosen = new Map<string, TimelineWord>();
      for (const entry of (args.words as Array<{ clipId: string; index: number }> | undefined) ?? []) {
        const word = byKey.get(`${entry.clipId}:${entry.index}`);
        if (!word) {
          throw new ToolError(`Word ${entry.index} of clip "${entry.clipId}" is not on the timeline. Read get_transcript again (cuts change it).`);
        }
        chosen.set(`${word.clipId}:${word.index}`, word);
      }
      if (args.fillers) {
        findFillers(all).forEach((word) => chosen.set(`${word.clipId}:${word.index}`, word));
      }
      if (chosen.size === 0) {
        return { ok: true, message: args.fillers ? 'No filler words found.' : 'No words given.' };
      }
      const trackIds = new Set(state.tracks.filter((track) => !state.lockedTrackIds.includes(track.id)).map((track) => track.id));
      const result = removeRanges(state.clips, wordRanges([...chosen.values()], all), trackIds, () => env.makeId('clip'), state.fps);
      if (!result) {
        throw new ToolError('A cut would go through a transition. Remove the transition first.');
      }
      env.commit({ clips: result.clips });
      return { ok: true, message: `Removed ${chosen.size} word(s): ${result.count} cut(s), ${round(result.removed)} s shorter.` };
    },
  },
  {
    name: 'remove_ranges',
    title: 'Quitar varios tramos',
    description: 'Like remove_range for several timeline ranges at once (e.g. every pause from find_silences, or sentences found with get_transcript), applied from last to first so the times you pass stay valid. One undo step.',
    inputSchema: {
      type: 'object',
      properties: {
        ranges: { type: 'array', minItems: 1, items: { type: 'object', properties: { start: time('Range start.'), end: time('Range end.') }, required: ['start', 'end'], additionalProperties: false } },
        closeGap: { type: 'boolean', description: 'Default true.' },
      },
      required: ['ranges'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const ranges = (args.ranges as Array<{ start: number | string; end: number | string }>).map((range) => {
        const start = seconds(range.start, state.fps, 'start');
        const end = seconds(range.end, state.fps, 'end');
        if (end <= start) {
          throw new ToolError('Each range must end after it starts.');
        }
        return { start, end };
      });
      const trackIds = new Set(state.tracks.filter((track) => !state.lockedTrackIds.includes(track.id)).map((track) => track.id));
      const result = removeRanges(state.clips, ranges, trackIds, () => env.makeId('clip'), state.fps, args.closeGap !== false);
      if (!result) {
        throw new ToolError('A range cuts through a transition. Move it outside the overlap.');
      }
      env.commit({ clips: result.clips });
      return { ok: true, message: `Removed ${result.count} range(s), ${round(result.removed)} s${args.closeGap === false ? ' (gaps left)' : ''}.` };
    },
  },
  {
    name: 'add_media',
    title: 'Agregar un medio a la timeline',
    description: 'Puts a media pool item (see get_project.media) on the timeline. Without trackId it uses a free compatible track; without start it goes at the playhead. Overlapping the end of another clip on the same track creates a transition.',
    inputSchema: {
      type: 'object',
      properties: { mediaId: { type: 'string' }, start: time('Timeline start.'), trackId: { type: 'string' }, sourceIn: { type: 'number', minimum: 0, description: 'Seconds into the media to start from.' }, sourceOut: { type: 'number', minimum: 0, description: 'Seconds into the media to end at.' } },
      required: ['mediaId'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const template = env.mediaTemplate(String(args.mediaId));
      if (!template) {
        throw new ToolError(`No media with id "${String(args.mediaId)}". See get_project.media.`);
      }
      const trimStart = args.sourceIn === undefined ? template.trimStart : Math.min(Number(args.sourceIn), template.duration - 0.1);
      const trimEnd = args.sourceOut === undefined ? template.trimEnd : Math.min(Number(args.sourceOut), template.duration);
      if (trimEnd - trimStart < 0.05) {
        throw new ToolError('sourceOut must be after sourceIn.');
      }
      const start = args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start');
      const draft: EditorClip = { ...template, id: env.makeId('clip'), startTime: snapToFrame(start, state.fps), trimStart, trimEnd };
      draft.trackId = resolveTrack(state, draft.kind, args.trackId, draft.startTime, clipDuration(draft));
      const { clips, placed, adjusted } = placeNew(state, draft);
      env.commit({ clips, select: [placed.id] });
      return { ok: true, message: `Added "${placed.name}" on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.`, data: { clipId: placed.id, clip: describeClip(placed, state.fps) } };
    },
  },
  {
    name: 'add_text',
    title: 'Agregar texto',
    description: 'Adds a text clip (title, lower third, label...). Use template for a ready style (see list_capabilities.textTemplates). Positions are 0..1 of the frame.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Use \\n for a second line.' },
        start: time('Timeline start. Default: playhead.'),
        duration: { type: 'number', minimum: 0.1, maximum: 3600, description: 'Seconds. Default 4.' },
        template: { type: 'string', enum: TEXT_TEMPLATES.map((template) => template.id) },
        trackId: { type: 'string' },
        x: { type: 'number', minimum: 0, maximum: 1 },
        y: { type: 'number', minimum: 0, maximum: 1 },
        fontSize: { type: 'number', minimum: 8, maximum: 300 },
        color: { type: 'string' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const template = TEXT_TEMPLATES.find((entry) => entry.id === args.template);
      const length = Number(args.duration ?? 4);
      const start = snapToFrame(args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start'), state.fps);
      const text = String(args.text).replace(/\\n/g, '\n').trim();
      if (!text) {
        throw new ToolError('text cannot be empty.');
      }
      const clip: EditorClip = {
        id: env.makeId('text'),
        name: text.split('\n')[0].slice(0, 24),
        kind: 'text',
        trackId: '',
        startTime: start,
        trimStart: 0,
        trimEnd: length,
        duration: length,
        volume: 1,
        muted: false,
        text,
        fontSize: 42,
        color: '#ffffff',
        background: 'rgba(2, 6, 23, 0.55)',
        x: 0.5,
        y: 0.82,
        scale: 1,
        opacity: 1,
        rotation: 0,
        ...template?.patch,
        ...(args.x !== undefined ? { x: Number(args.x) } : {}),
        ...(args.y !== undefined ? { y: Number(args.y) } : {}),
        ...(args.fontSize !== undefined ? { fontSize: Number(args.fontSize) } : {}),
        ...(args.color !== undefined ? { color: String(args.color) } : {}),
      };
      clip.trackId = resolveTrack(state, 'text', args.trackId, start, length, () => env.addTrack('overlay'));
      const { clips, placed, adjusted } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return { ok: true, message: `Text added on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.`, data: { clipId: placed.id } };
    },
  },
  {
    name: 'add_captions',
    title: 'Agregar subtitulos',
    description: 'Adds one or more subtitles in the standard caption style (bottom of the frame, exported with SRT/VTT). Each item has text, start and end in timeline seconds.',
    inputSchema: {
      type: 'object',
      properties: {
        captions: {
          type: 'array',
          minItems: 1,
          items: { type: 'object', properties: { text: { type: 'string' }, start: time('Start.'), end: time('End.') }, required: ['text', 'start', 'end'], additionalProperties: false },
        },
      },
      required: ['captions'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const items = args.captions as Array<{ text: string; start: number | string; end: number | string }>;
      const first = seconds(items[0].start, state.fps, 'start');
      const last = Math.max(...items.map((item) => seconds(item.end, state.fps, 'end')));
      // Captions stay on one track (they must not overlap); the first ones go above what is showing.
      const trackId = state.clips.find((clip) => clip.caption && !state.lockedTrackIds.includes(clip.trackId))?.trackId ?? resolveTrack(state, 'text', undefined, first, Math.max(0.1, last - first), () => env.addTrack('overlay'));
      let clips = state.clips;
      const ids: string[] = [];
      for (const item of items) {
        const start = snapToFrame(seconds(item.start, state.fps, 'start'), state.fps);
        const end = snapToFrame(seconds(item.end, state.fps, 'end'), state.fps);
        if (end - start < 0.1) {
          throw new ToolError(`Caption "${item.text}" ends before it starts.`);
        }
        const clip: EditorClip = { id: env.makeId('cap'), name: `Sub: ${item.text.slice(0, 18)}`, kind: 'text', trackId, startTime: start, trimStart: 0, trimEnd: end - start, duration: end - start, volume: 1, muted: false, text: item.text, ...CAPTION_STYLE, caption: true };
        const sameTrack = clips.filter((entry) => entry.trackId === trackId);
        if (sameTrack.some((entry) => entry.startTime < end - 1e-6 && clipEnd(entry) > start + 1e-6)) {
          throw new ToolError(`Caption "${item.text}" overlaps another clip on ${trackId}. Captions must not overlap.`);
        }
        clips = [...clips, clip].sort(sortClips);
        ids.push(clip.id);
      }
      env.commit({ clips, select: ids.slice(0, 1) });
      return { ok: true, message: `${ids.length} caption(s) added on ${trackId}.`, data: { clipIds: ids } };
    },
  },
  {
    name: 'add_motion',
    title: 'Agregar motion graphics',
    description:
      'Adds a motion graphics clip (animated shapes, kinetic text, counters, progress bars, line icons) on an overlay track. Use a template with its texts, and/or your own elements. Templates: title-card, lower-third, hook, counter, cta, steps, callout, progress, code, browser, and illustrated explainer scenes that need no footage: icon-hero (one big icon in a glowing circle + title/subtitle), icon-cards (one card per item with an icon; start an item with "✓ " to check it or "✗ " to cross it out), chat (a phone where items alternate: the user\'s message typed, then the reply; title = chat name), checklist (items checked one by one; title on the card), flow (icons joined by arrows, max 4 in 9:16), versus (two cards: items[0] crossed in red vs items[1] checked in green), stat (a big number on a card: value, prefix, suffix, title, subtitle), timeline (items "1998: text"), quote (title = the sentence, subtitle = author), split (items[0] problem vs items[1] solution), diagram (title = central idea, items = its parts), map (title + items = up to 4 places, joined by a route in order). Pass icons (one name per item, or one for icon-hero) or they are guessed from the text. Elements use frame fractions (x/y = center, 0..1) and times in seconds from the clip start, so you can design any layout: e.g. a rect that wipes in behind a text that rises word by word. Check the result with get_frame.',
    inputSchema: {
      type: 'object',
      properties: {
        template: { type: 'string', enum: MOTION_TEMPLATES.map((template) => template.id) },
        title: { type: 'string', description: 'Main text of the template.' },
        subtitle: { type: 'string', description: 'Second text (lower-third role, counter label...).' },
        items: { type: 'array', items: { type: 'string' }, description: 'steps template: one entry per step (max 6). code template: the code lines (max 14), with title as the file name. Illustrated scenes: one short label (1-3 words) per card, step or message.' },
        icons: { type: 'array', items: { type: 'string' }, description: 'Illustrated scenes: icon names, one per item (see the icon field of elements for the names). Unknown or missing ones are guessed from the text.' },
        value: { type: 'number', description: 'counter template: number to count up to.' },
        prefix: { type: 'string', description: 'counter template: text before the number, e.g. "$" or "+".' },
        suffix: { type: 'string', description: 'counter template: text after the number, e.g. "%".' },
        accentColor: { type: 'string', description: 'CSS color for bars, buttons and highlights. Default #34d399.' },
        textColor: { type: 'string', description: 'CSS color of the texts. Default white.' },
        elements: { type: 'array', items: { type: 'object', properties: ELEMENT_FIELDS, required: ['type', 'x', 'y', 'width', 'height'], additionalProperties: false }, description: 'Your own elements (added on top of the template ones, if any), drawn in order.' },
        start: time('Timeline start. Default: playhead.'),
        duration: { type: 'number', minimum: 0.2, maximum: 3600, description: 'Seconds. Default: the template length (4 s without template).' },
        trackId: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const raws = (args.elements as Array<Record<string, unknown>> | undefined) ?? [];
      if (!args.template && raws.length === 0) {
        throw new ToolError('Pass a template, elements, or both.');
      }
      const start = snapToFrame(args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start'), state.fps);
      const params: MotionTemplateParams = {
        title: args.title as string | undefined,
        subtitle: args.subtitle as string | undefined,
        items: args.items as string[] | undefined,
        value: args.value as number | undefined,
        prefix: args.prefix as string | undefined,
        suffix: args.suffix as string | undefined,
        accentColor: args.accentColor as string | undefined,
        textColor: args.textColor as string | undefined,
        icons: args.icons as string[] | undefined,
      };
      const length = Number(args.duration ?? (args.template ? MOTION_TEMPLATES.find((template) => template.id === args.template)!.duration : 4));
      const id = env.makeId('motion');
      const clip: EditorClip = args.template
        ? createMotionClip(String(args.template), params, state.format, { id, trackId: '', startTime: start, duration: length })!
        : { id, name: 'Motion graphics', kind: 'motion', trackId: '', startTime: start, trimStart: 0, trimEnd: length, duration: length, volume: 1, muted: false, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0, motion: { elements: [] } };
      const existing = clip.motion!.elements;
      const ids = elementIds(existing, raws);
      clip.motion = { ...clip.motion, elements: [...existing, ...raws.map((raw, index) => cleanElement(raw, ids[index]))] };
      if (typeof args.name === 'string' && args.name.trim()) {
        clip.name = args.name.trim();
      }
      clip.trackId = resolveTrack(state, 'motion', args.trackId, start, length, () => env.addTrack('overlay'));
      const { clips, placed, adjusted } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return {
        ok: true,
        message: `Motion graphics added on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.`,
        data: { clipId: placed.id, elements: placed.motion!.elements.map(describeElement) },
      };
    },
  },
  {
    name: 'get_story_guide',
    title: 'Guia para un short de historia',
    description: 'Recipes for videos made from text. kind "animated" (default): a 55–70 s animated 3D story short (hook, escalation, pivot, payoff) with add_story_scene. kind "footage": a 15–45 s reel from the user\'s idea with voice-over, stock footage, kinetic text and captions (add_reel_beat). kind "explainer": a 30–60 s 3D explainer video in the studio look (isometric dioramas with people, add_reel_beat with explainer). Read it before writing the script.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['animated', 'footage', 'explainer'] } }, additionalProperties: false },
    readOnly: true,
    run: (args) =>
      args.kind === 'footage'
        ? { ok: true, message: 'Reel from text guide.', data: REEL_GUIDE }
        : args.kind === 'explainer'
          ? { ok: true, message: '3D explainer guide.', data: { ...EXPLAINER_GUIDE, worlds: EXPLAINER_WORLDS.map((world) => ({ id: world.value, use: world.use, objects: explainerObjects(world.value).map((object) => object.id) })) } }
          : { ok: true, message: 'Story short guide.', data: STORY_GUIDE },
  },
  {
    name: 'add_explainer_scene',
    title: 'Agregar escena 3D explicativa (estudio)',
    description:
      `Adds a 3D explainer scene in the studio look: an isometric diorama lit like a product render (soft shadows, reflections, glow on lights), with named objects and people, so you direct it with words. Worlds: ${EXPLAINER_WORLDS.map((world) => `${world.value} (${world.use})`).join('; ')}. shots: camera keys {t, shot, target?, cut?} — establish (the whole place), wide (around a target), detail (close on a target), orbit (circles a target), top (from above); the camera glides about 1 s between shots, creeps in on holds and follows a person who walks. events: {t, event, target?, to?, text?, end?} — ${EXPLAINER_EVENTS.map((event) => `${event} (${EXPLAINER_EVENT_HELP[event]})`).join('; ')}. Times are seconds from the clip start. Object ids of each world (person-1, rack-5, whiteboard…): list_capabilities.explainer3d. On the stage only the props and people you mention appear (the first prop on a pedestal). With only a world (or no scene), adds that world's sample scene. Titles and captions go on top as usual.`,
    inputSchema: {
      type: 'object',
      properties: {
        scene: {
          type: 'object',
          properties: {
            world: { type: 'string', enum: EXPLAINER_WORLDS.map((world) => world.value) },
            accent: { type: 'string', description: 'Highlight color. Default amber.' },
            shots: {
              type: 'array',
              items: { type: 'object', properties: { t: { type: 'number', minimum: 0 }, shot: { type: 'string', enum: EXPLAINER_SHOTS }, target: { type: 'string' }, cut: { type: 'boolean' } }, required: ['t', 'shot'], additionalProperties: false },
            },
            events: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  t: { type: 'number', minimum: 0 },
                  event: { type: 'string', enum: EXPLAINER_EVENTS },
                  target: { type: 'string' },
                  to: { type: 'string', description: 'walk / point: the object id to go to or point at.' },
                  text: { type: 'string', description: 'label: 2–4 words (48 characters at most).' },
                  end: { type: 'number', minimum: 0 },
                },
                required: ['t', 'event'],
                additionalProperties: false,
              },
            },
          },
          required: ['world'],
          additionalProperties: false,
        },
        start: time('Timeline start. Default: playhead.'),
        duration: { type: 'number', minimum: 0.5, maximum: 600, description: 'Seconds. Default: the sample length (16 s in the data center, 8.5 s elsewhere), or 6 with your own shots and events.' },
        trackId: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const start = snapToFrame(args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start'), state.fps);
      const input = args.scene as Partial<Explainer3D> | undefined;
      const useSample = !input || (!input.shots?.length && !input.events?.length);
      const scene = useSample ? sampleExplainer3D(normalizeExplainer3D(input).world) : normalizeExplainer3D(input);
      const unknown = [...(input?.shots ?? []), ...(input?.events ?? [])]
        .flatMap((key) => [(key as { target?: string }).target, (key as { to?: string }).to])
        .filter((target): target is string => typeof target === 'string' && !explainerObject(scene.world, target));
      const length = Number(args.duration ?? (useSample ? sampleLength(scene.world) : 6));
      const clip = createExplainer3DClip({ id: env.makeId('motion'), trackId: '', startTime: start, duration: length, name: typeof args.name === 'string' && args.name.trim() ? args.name.trim() : undefined }, scene);
      clip.trackId = resolveTrack(state, 'motion', args.trackId, start, length, () => env.addTrack('overlay'));
      const { clips, placed } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return {
        ok: true,
        message: `3D explainer scene (${scene.world}, ${scene.shots.length} shot(s), ${scene.events.length} event(s)) on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}.${unknown.length ? ` Unknown object id(s) ignored: ${[...new Set(unknown)].join(', ')} (see list_capabilities.explainer3d).` : ''}`,
        data: { clipId: placed.id },
      };
    },
  },
  {
    name: 'add_story_scene',
    title: 'Agregar escena 3D animada',
    description:
      'Adds an animated 3D story scene (toon style with ink outlines): a generated world (town, park, room, empty) with props, 2D cartoon characters that walk and change expression, and a keyframed camera. Units are meters: y is up, the ground is y = 0, the street of "town" runs along x at z = 0 with houses behind (negative z); characters ~1.7 m tall. Times are seconds from the clip start. Camera style that works for shorts: a wide establishing shot, glides (smootherstep) to a close shot at eye level (y ~1.5), cut to another angle with a white flash, slight roll on tension. Holds creep in automatically. Kinetic texts or captions go on top with add_motion_element / add_captions. Without scene, adds a sample scene. Check frames with get_frame.',
    inputSchema: {
      type: 'object',
      properties: {
        scene: { type: 'object', properties: SCENE3D_FIELDS, required: ['world', 'characters', 'camera'] },
        start: time('Timeline start. Default: playhead.'),
        duration: { type: 'number', minimum: 0.5, maximum: 600, description: 'Seconds. Default 5.' },
        trackId: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const start = snapToFrame(
        args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start'),
        state.fps,
      );
      const length = Number(args.duration ?? 5);
      const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : undefined;
      const clip = createScene3DClip(
        state.format,
        { id: env.makeId('motion'), trackId: '', startTime: start, duration: length, name },
        args.scene ? normalizeScene3D(args.scene) : undefined,
      );
      const scene = clip.motion!.scene3d!;
      clip.trackId = resolveTrack(state, 'motion', args.trackId, start, length, () => env.addTrack('overlay'));
      const { clips, placed, adjusted } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return {
        ok: true,
        message: `3D scene added on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.`,
        data: { clipId: placed.id, scene },
      };
    },
  },
  {
    name: 'update_story_scene',
    title: 'Editar una escena 3D',
    description:
      'Replaces parts of the 3D scene of a motion clip: send only the top-level fields that change (world, light, seed, props, characters, camera, flashes, shakes); each one you send replaces the old list. The current scene is in get_project clips[].motion.scene3d.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string' },
        set: { type: 'object', description: 'Same fields as add_story_scene.scene.', properties: SCENE3D_FIELDS },
      },
      required: ['clipId', 'set'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findMotionClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      if (!clip.motion.scene3d) {
        throw new ToolError(`Clip "${clip.id}" has no 3D scene. Use add_story_scene to create one.`);
      }
      const scene = normalizeScene3D({ ...clip.motion.scene3d, ...(args.set as object) });
      const next: EditorClip = { ...clip, motion: { ...clip.motion, scene3d: scene } };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: '3D scene updated.', data: { scene } };
    },
  },
  {
    name: 'update_motion_element',
    title: 'Editar un elemento de motion graphics',
    description: 'Changes one element of a motion clip (text, color, position, size, timing, animations, counter numbers), or removes it with remove: true. Only the fields you send change. Element ids: get_project clips[].motion.elements.',
    inputSchema: {
      type: 'object',
      properties: { clipId: { type: 'string' }, elementId: { type: 'string' }, set: { type: 'object', properties: ELEMENT_EDIT_FIELDS, additionalProperties: false }, remove: { type: 'boolean' } },
      required: ['clipId', 'elementId'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findMotionClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const element = findElement(clip, args.elementId);
      const elements = args.remove
        ? clip.motion.elements.filter((entry) => entry.id !== element.id)
        : clip.motion.elements.map((entry) => (entry.id === element.id ? cleanElement({ ...entry, ...(args.set as object) }, entry.id) : entry));
      const next: EditorClip = { ...clip, motion: { ...clip.motion, elements } };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: args.remove ? `Element ${element.id} removed.` : `Element ${element.id} updated.`, data: { elements: elements.map(describeElement) } };
    },
  },
  {
    name: 'add_motion_element',
    title: 'Agregar un elemento a motion graphics',
    description: 'Adds an element (rect, ellipse, text, counter, progress, icon, character = cartoon presenter) to an existing motion clip, drawn on top of the others.',
    inputSchema: {
      type: 'object',
      properties: { clipId: { type: 'string' }, element: { type: 'object', properties: ELEMENT_FIELDS, required: ['type', 'x', 'y', 'width', 'height'], additionalProperties: false } },
      required: ['clipId', 'element'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findMotionClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const raw = args.element as Record<string, unknown>;
      const [id] = elementIds(clip.motion.elements, [raw]);
      const element = cleanElement(raw, id);
      const next: EditorClip = { ...clip, motion: { ...clip.motion, elements: [...clip.motion.elements, element] } };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: `Element ${id} added.`, data: { elementId: id } };
    },
  },
  {
    name: 'find_stickers',
    title: 'Buscar stickers animados',
    readOnly: true,
    description:
      'Searches the 881 animated Noto emoji (Google, CC BY 4.0: free in videos, credit added automatically) by emoji character or English words, e.g. "fire", "heart", "thumbs up", "rocket", "party", "100". Empty query: the most popular. Then add one with add_sticker.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 60 } }, additionalProperties: false },
    run: (args) => {
      const found = findNotoEmoji(String(args.query ?? ''), Number(args.limit ?? 24));
      return {
        ok: true,
        message: found.length ? `${found.length} sticker(s): ${found.map((emoji) => `${emoji.char} ${emoji.name}`).join(', ')}.` : 'No sticker matches; try a simpler English word.',
        data: { stickers: found.map((emoji) => ({ emoji: emoji.char, code: emoji.code, name: emoji.name })) },
      };
    },
  },
  {
    name: 'add_sticker',
    title: 'Agregar un sticker animado',
    description:
      'Adds an animated emoji sticker (Lottie, from the Noto set; see find_stickers). Without clipId it makes a new motion clip on an overlay track; with clipId it adds the sticker as an element of that motion clip (start/end then count from the clip start). x/y is the center (0..1 of the frame), size its width in pixels at the project base width (default about a quarter of the short side). It pops in and fades out by default; loop adds movement (pulse, float, spin, wiggle). The animation repeats while visible unless repeat is false. Check with get_frame.',
    inputSchema: {
      type: 'object',
      properties: {
        emoji: { type: 'string', description: 'An emoji character, its code or English name, e.g. "🔥", "1f525" or "fire".' },
        clipId: { type: 'string', description: 'Optional motion clip to add it to.' },
        start: time('Timeline start (new clip) or seconds from the clip start (with clipId). Default: the playhead / 0.'),
        duration: { type: 'number', minimum: 0.3, maximum: 60, description: 'Seconds on screen. Default 2.5 for a new clip, the rest of the clip with clipId.' },
        x: { type: 'number', minimum: -0.5, maximum: 1.5 },
        y: { type: 'number', minimum: -0.5, maximum: 1.5 },
        size: { type: 'number', minimum: 16, maximum: 2000 },
        in: { type: 'string', enum: ['none', 'fade', 'rise', 'drop', 'pop', 'spring', 'zoom', 'slide-left', 'slide-right'] },
        out: { type: 'string', enum: ['none', 'fade', 'rise', 'drop', 'pop', 'zoom', 'slide-left', 'slide-right'] },
        loop: { type: 'string', enum: ['none', 'pulse', 'float', 'spin', 'wiggle'] },
        speed: { type: 'number', minimum: 0.1, maximum: 4 },
        repeat: { type: 'boolean' },
      },
      required: ['emoji'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      const [emoji] = findNotoEmoji(String(args.emoji), 1);
      if (!emoji) {
        throw new ToolError(`No animated sticker for "${String(args.emoji)}". Use find_stickers.`);
      }
      const target = args.clipId !== undefined ? findMotionClip(state, args.clipId) : null;
      if (target) {
        assertUnlocked(state, target.trackId);
      }
      let data: string;
      try {
        data = await env.loadSticker(emoji.code);
      } catch {
        throw new ToolError('Could not download the sticker (no connection?). Try again.');
      }
      const length = Number(args.duration ?? 2.5);
      const common = {
        format: state.format,
        data,
        emoji: emoji.code,
        credit: NOTO_EMOJI_CREDIT,
        x: args.x as number | undefined,
        y: args.y as number | undefined,
        size: args.size as number | undefined,
        in: args.in as MotionElement['in'],
        out: args.out as MotionElement['out'],
        loop: args.loop as MotionElement['loop'],
        speed: args.speed as number | undefined,
        repeat: args.repeat as boolean | undefined,
      };
      if (target) {
        const begin = args.start === undefined ? 0 : seconds(args.start, state.fps, 'start');
        const [id] = elementIds(target.motion.elements, [{ type: 'sticker' }]);
        const element = stickerElement({ ...common, id, start: begin, ...(args.duration !== undefined ? { end: begin + length } : {}) });
        const next: EditorClip = { ...target, motion: { ...target.motion, elements: [...target.motion.elements, element] } };
        env.commit({ clips: state.clips.map((entry) => (entry.id === target.id ? next : entry)), select: [target.id] });
        return { ok: true, message: `Sticker ${emoji.char} added to ${target.id} as ${id}.`, data: { clipId: target.id, elementId: id } };
      }
      const start = snapToFrame(args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start'), state.fps);
      const clip: EditorClip = {
        id: env.makeId('motion'),
        name: `Sticker ${emoji.char}`,
        kind: 'motion',
        trackId: '',
        startTime: start,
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
        motion: { elements: [stickerElement({ ...common, id: 'sticker-1' })] },
      };
      clip.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
      const { clips, placed, adjusted } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return {
        ok: true,
        message: `Sticker ${emoji.char} added on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.`,
        data: { clipId: placed.id, elementId: 'sticker-1' },
      };
    },
  },
  {
    name: 'list_video_styles',
    title: 'Ver los estilos de video',
    readOnly: true,
    description:
      'Lists the visual styles for whole videos (collage, futurista, neon, retro-vhs, editorial, comic, vaporwave, minimal and more): palette, fonts, how text and shapes animate, transitions, caption look, 3D scene style and composition guidance. Pick one before building scenes and use its colors, fonts and animations in add_motion; apply_video_style then adds its background and finishing pass and recolors what is already there.',
    inputSchema: { type: 'object', properties: { style: { type: 'string', enum: VIDEO_STYLES.map((style) => style.id), description: 'Only this style.' } }, additionalProperties: false },
    run: (args) => {
      const list = (args.style ? VIDEO_STYLES.filter((style) => style.id === args.style) : VIDEO_STYLES).map(describeStyle);
      return { ok: true, message: `${list.length} style(s): ${list.map((style) => `${style.id} (${style.hint})`).join('; ')}.`, data: { styles: list } };
    },
  },
  {
    name: 'apply_video_style',
    title: 'Aplicar un estilo de video',
    description:
      'Gives the whole video one visual style in one undo step: texts take its font, colors and text animation; shapes and highlights its accents; captions its caption look; transitions its transition list; 3D scenes its scene style; plus an animated background (on a track under everything; by default when video or image footage does not cover the whole video) and a finishing adjustment layer (grade, glow, grain, glitch...). Applying another style replaces the previous background and finish.',
    inputSchema: {
      type: 'object',
      properties: {
        style: { type: 'string', enum: VIDEO_STYLES.map((style) => style.id) },
        background: { type: 'boolean', description: 'Add the animated background. Default: true when footage does not cover the whole timeline.' },
        finish: { type: 'boolean', description: 'Add the finishing layer. Default true.' },
      },
      required: ['style'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const style = videoStyle(String(args.style));
      if (!style) {
        throw new ToolError(`Unknown style. Styles: ${VIDEO_STYLES.map((entry) => entry.id).join(', ')}.`);
      }
      const before = env.getState();
      const isStyleClip = (clip: EditorClip) => clip.name.startsWith(STYLE_BACKGROUND_NAME) || clip.name.startsWith(STYLE_FINISH_NAME);
      const previousBackground = before.clips.find((clip) => clip.kind === 'motion' && clip.name.startsWith(STYLE_BACKGROUND_NAME));
      const rest = before.clips.filter((clip) => !isStyleClip(clip));
      const end = rest.reduce((latest, clip) => Math.max(latest, clipEnd(clip)), 0);
      if (end <= 0) {
        throw new ToolError('The timeline is empty: build the scenes first, then apply the style.');
      }
      // The background goes in when footage does not cover the whole video (it sits under everything).
      const footage = rest.filter((clip) => clip.kind === 'video' || clip.kind === 'image').map((clip) => [clip.startTime, clipEnd(clip)] as const).sort((a, b) => a[0] - b[0]);
      let covered = 0;
      let reach = 0;
      for (const [from, to] of footage) {
        covered += Math.max(0, to - Math.max(from, reach));
        reach = Math.max(reach, to);
      }
      const wantBackground = typeof args.background === 'boolean' ? args.background : covered < end - 0.05;
      const backgroundTrack = wantBackground ? (previousBackground?.trackId ?? env.addTrack('overlay', 'lowest')) : undefined;
      const state = env.getState();
      const clips = restyleClips(rest, style);
      const added: string[] = [];
      if (backgroundTrack) {
        clips.push({
          id: env.makeId('motion'),
          name: `${STYLE_BACKGROUND_NAME}: ${style.label}`,
          kind: 'motion',
          trackId: backgroundTrack,
          startTime: 0,
          trimStart: 0,
          trimEnd: end,
          duration: end,
          volume: 1,
          muted: false,
          x: 0.5,
          y: 0.5,
          scale: 1,
          opacity: 1,
          rotation: 0,
          motion: { elements: styleBackgroundElements(style, state.format, () => env.makeId('el')) },
        });
        added.push('background');
      }
      if (args.finish !== false && (style.finish.color || style.finish.effects?.length)) {
        const effects = (style.finish.effects ?? []).map((entry) => {
          const effect = createEffect(entry.type, env.makeId('fx'));
          Object.assign(effect.params, entry.params ?? {});
          return effect;
        });
        const layer: EditorClip = {
          id: env.makeId('adjust'),
          name: `${STYLE_FINISH_NAME}: ${style.label}`,
          kind: 'adjustment',
          trackId: '',
          startTime: 0,
          trimStart: 0,
          trimEnd: end,
          duration: end,
          volume: 1,
          muted: false,
          opacity: 1,
          ...(style.finish.color ? { adjustments: { ...style.finish.color } } : {}),
          ...(effects.length ? { effects } : {}),
        };
        layer.trackId = resolveTrack({ ...state, clips }, 'adjustment', undefined, 0, end, () => env.addTrack('overlay'));
        clips.push(layer);
        added.push('finishing layer');
      }
      env.commit({ clips });
      const restyled = rest.filter((clip) => clip.kind === 'text' || clip.kind === 'motion').length;
      return {
        ok: true,
        message: `Style "${style.label}" applied: ${restyled} text/motion clip(s) restyled${added.length ? `, ${added.join(' and ')} added` : ''}. Caption look for new captions: ${style.caption.look}. Check frames with get_frame.`,
        data: { style: describeStyle(style) },
      };
    },
  },
  {
    name: 'add_reel_kit',
    title: 'Agregar estructura de reel',
    description: 'Adds the usual short-video structure fitted to the timeline length: a hook (big kinetic text) in the first seconds, a call to action at the end and a progress bar over the whole video. Hook and call to action share one overlay track, the progress bar uses another (created when needed).',
    inputSchema: {
      type: 'object',
      properties: {
        hook: { type: 'string', description: 'Hook text, short and punchy. Default "NADIE TE CUENTA ESTO".' },
        cta: { type: 'string', description: 'Call to action. Default "Siguenos para mas".' },
        accentColor: { type: 'string', description: 'CSS color for highlights, button and bar.' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      let state = env.getState();
      const length = state.clips.filter((clip) => !isOverlayClip(clip)).reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
      if (length < 2) {
        throw new ToolError('Put the video on the timeline first: the structure fits its length.');
      }
      const kit = buildReelKit(state.format, length, { hook: args.hook as string | undefined, cta: args.cta as string | undefined, accentColor: args.accentColor as string | undefined }, () => env.makeId('motion'));
      // Above anything already showing (e.g. a full-frame background), or on new tracks on top.
      const span = (clips: EditorClip[]) => [Math.min(...clips.map((clip) => clip.startTime)), Math.max(...clips.map(clipEnd))] as const;
      const titlesTrack = overlayTracksOnTop(state, ...span(kit.titles))[0] ?? env.addTrack('overlay');
      state = env.getState();
      const progressTrack = overlayTracksOnTop(state, ...span([kit.progress]), [titlesTrack])[0] ?? env.addTrack('overlay');
      state = env.getState();
      const added = [...kit.titles.map((clip) => ({ ...clip, trackId: titlesTrack })), { ...kit.progress, trackId: progressTrack }];
      env.commit({ clips: [...state.clips, ...added].sort(sortClips), select: [added[0].id] });
      return { ok: true, message: `Reel structure added for ${round(length)} s.`, data: { clipIds: added.map((clip) => clip.id), tracks: { titles: titlesTrack, progress: progressTrack } } };
    },
  },
  {
    name: 'set_text_animation',
    title: 'Animar texto (cinetico)',
    description:
      'Kinetic text: animates a text clip (or a text element of a motion clip, with elementId) letter by letter, word by word or line by line, with an optional loop and karaoke-style highlight of the word being said. Start from a style (see list_capabilities.textAnimationStyles: word-pop, karaoke, word-color, letters, lines, typewriter, focus, slam, wave) and override any field. style "none" removes the animation.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string' },
        elementId: { type: 'string', description: 'Motion clips: the text element to animate.' },
        style: { type: 'string', enum: [...TEXT_ANIMATION_STYLES.map((style) => style.id), 'none'] },
        ...TEXT_ANIMATION_FIELDS,
      },
      required: ['clipId'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const { clipId: _clipId, elementId, style, ...fields } = args;
      const preset = TEXT_ANIMATION_STYLES.find((entry) => entry.id === style);
      const merge = (current: TextAnimation | undefined): TextAnimation | undefined => {
        const base = style === 'none' ? {} : preset ? preset.animation : current ?? {};
        const merged = { ...base, ...(fields as TextAnimation) };
        return hasTextAnimation(merged) ? merged : undefined;
      };
      let next: EditorClip;
      if (elementId !== undefined) {
        const motionClip = findMotionClip(state, clip.id);
        const element = findElement(motionClip, elementId);
        if (element.type !== 'text') {
          throw new ToolError(`Element ${element.id} is a ${element.type}; kinetic text applies to text elements.`);
        }
        next = { ...motionClip, motion: { ...motionClip.motion, elements: motionClip.motion.elements.map((entry) => (entry.id === element.id ? { ...entry, textAnimation: merge(entry.textAnimation) } : entry)) } };
      } else {
        if (clip.kind !== 'text') {
          throw new ToolError(clip.kind === 'motion' ? 'For motion clips pass elementId (a text element).' : 'Kinetic text applies to text clips and motion text elements.');
        }
        next = { ...clip, textAnimation: merge(clip.textAnimation) };
      }
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: style === 'none' ? 'Text animation removed.' : 'Text animation set.', data: { clip: describeClip(next, state.fps) } };
    },
  },
  {
    name: 'split_clip',
    title: 'Cortar un clip',
    description: 'Cuts a clip in two at a timeline time. Returns the ids of both pieces.',
    inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, time: time('Where to cut.') }, required: ['clipId', 'time'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const at = snapToFrame(seconds(args.time, state.fps, 'time'), state.fps);
      const pieces = splitClipAt(clip, at, env.makeId('clip'));
      if (!pieces) {
        throw new ToolError(`time must be inside the clip (${round(clip.startTime)}..${round(clipEnd(clip))}) and not at its edges.`);
      }
      env.commit({ clips: state.clips.flatMap((entry) => (entry.id === clip.id ? pieces : entry)).sort(sortClips), select: [pieces[1].id] });
      return { ok: true, message: `Cut at ${formatTimecode(at, state.fps)}.`, data: { leftId: pieces[0].id, rightId: pieces[1].id } };
    },
  },
  {
    name: 'add_sfx',
    title: 'Efecto de sonido',
    description: `Adds a sound effect (synthesized in the browser, free, no credits needed) at one or more timeline times, on a free audio track (not the voice or music track when another is free). The loudest point lands on the time you pass (whooshes start a bit before). Sounds: ${SFX_SOUNDS.map((sound) => `${sound.id} (${sound.hint})`).join('; ')}. For a whole video use auto_sfx. One undo step.`,
    inputSchema: {
      type: 'object',
      properties: {
        sound: { type: 'string', enum: SFX_SOUNDS.map((sound) => sound.id) },
        times: { type: 'array', minItems: 1, items: { type: ['number', 'string'] }, description: 'Timeline moments (seconds or timecode) the sound marks.' },
        volume: { type: 'number', minimum: 0, maximum: 1, description: 'Default: a level that sits under a voice.' },
      },
      required: ['sound', 'times'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      if (!isSfxSound(args.sound)) {
        throw new ToolError(`Unknown sound. Use one of: ${SFX_SOUNDS.map((sound) => sound.id).join(', ')}.`);
      }
      const sound = args.sound;
      const events = (args.times as Array<number | string>).map((time) => ({
        sound,
        time: Math.max(0, seconds(time, state.fps, 'times') - (SFX_LEAD[sound] ?? 0)),
        volume: typeof args.volume === 'number' ? args.volume : SFX_VOLUME[sound],
      }));
      const label = SFX_SOUNDS.find((entry) => entry.id === sound)!.label;
      const { clips, placed } = await placeSfx(state, env, events, () => `SFX: ${label}`);
      env.commit({ clips, select: placed.map((clip) => clip.id) });
      return { ok: true, message: `${placed.length} ${sound} sound(s) on ${[...new Set(placed.map((clip) => clip.trackId))].join(', ')}.`, data: { clipIds: placed.map((clip) => clip.id) } };
    },
  },
  {
    name: 'auto_sfx',
    title: 'Efectos de sonido automaticos',
    description:
      'Puts sound effects on the whole edit, explainer-short style: a whoosh on each cut, a hit on a hook, a chime on a call to action and, with density normal, pops when icons and cards appear, clicks on checks and typing on chats (scene templates). Run it when the visuals are in place (after the beats). Replaces earlier automatic effects; density none removes them. One undo step.',
    inputSchema: {
      type: 'object',
      properties: {
        density: { type: 'string', enum: ['light', 'normal', 'none'], description: 'Default normal. light: only cuts, hook and CTA.' },
      },
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      const kept = state.clips.filter((clip) => !isAutoSfx(clip) || state.lockedTrackIds.includes(clip.trackId));
      const removed = state.clips.length - kept.length;
      const density = (args.density as 'light' | 'normal' | 'none' | undefined) ?? 'normal';
      const events = density === 'none' ? [] : planSfx(kept, { density });
      if (density !== 'none' && events.length === 0) {
        throw new ToolError('There are no cuts or animated graphics to mark yet. Add the visuals first.');
      }
      const label = (sound: SfxSound) => `${AUTO_SFX_PREFIX}: ${SFX_SOUNDS.find((entry) => entry.id === sound)!.label}`;
      const { clips, placed } = await placeSfx({ ...state, clips: kept }, env, events, label);
      env.commit({ clips, select: [] });
      const counts = placed.reduce<Record<string, number>>((all, clip) => ({ ...all, [clip.name.slice(AUTO_SFX_PREFIX.length + 2)]: (all[clip.name.slice(AUTO_SFX_PREFIX.length + 2)] ?? 0) + 1 }), {});
      const summary = Object.entries(counts).map(([name, count]) => `${count} ${name}`).join(', ');
      return { ok: true, message: density === 'none' ? `${removed} automatic sound effect(s) removed.` : `${placed.length} sound effect(s): ${summary}${removed ? ` (replaced ${removed})` : ''}.`, data: { clipIds: placed.map((clip) => clip.id) } };
    },
  },
  {
    name: 'export_cover',
    title: 'Descargar portada',
    description:
      'Downloads a cover image (JPEG thumbnail) for the networks: the frame at time with an optional big title (2–6 words; the last line goes on a colored box). Pick a frame where the main graphic is fully in (check it with get_frame). Does not change the project.',
    inputSchema: {
      type: 'object',
      properties: {
        time: { type: ['number', 'string'], description: 'Frame to use. Default: 1 s in, or the playhead if the video is shorter.' },
        title: { type: 'string', description: 'Big title on the cover. Use \\n to choose line breaks.' },
        accent: { type: 'string', description: 'Box color of the last title line. Default yellow.' },
        position: { type: 'string', enum: ['top', 'middle', 'bottom'], description: 'Where the title goes. Default: top in vertical videos, middle otherwise.' },
      },
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      if (state.duration <= 0) {
        throw new ToolError('The timeline is empty.');
      }
      const time = args.time === undefined ? Math.min(1, state.duration / 2) : seconds(args.time, state.fps, 'time');
      if (time < 0 || time > state.duration) {
        throw new ToolError(`time must be inside the video (0–${state.duration.toFixed(1)} s).`);
      }
      const title = typeof args.title === 'string' ? args.title.replace(/\\n/g, '\n') : undefined;
      const blob = await env.renderCover(time, { title, accent: args.accent as string | undefined, position: args.position as 'top' | 'middle' | 'bottom' | undefined });
      const name = `${(state.name || 'video').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'video'}-portada.jpg`;
      env.download(name, blob, 'image/jpeg');
      return { ok: true, message: `Cover downloaded (${name}, frame at ${formatTimecode(time, state.fps)}).` };
    },
  },
  {
    name: 'export_post_copy',
    title: 'Texto para publicar',
    description:
      'Downloads a text file with the post for YouTube Shorts (title up to 100 characters with #Shorts), TikTok and Instagram Reels (3–5 hashtags), from a title, a description and hashtags you write in the language of the video. Also returns the texts. Does not change the project.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Hook title, under 60 characters.' },
        description: { type: 'string', description: '1–3 sentences: what the viewer learns, and a call to action.' },
        hashtags: { type: 'array', items: { type: 'string' }, description: '5–10 relevant hashtags, the most specific first.' },
      },
      required: ['title', 'description', 'hashtags'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const copy = { title: String(args.title ?? ''), description: String(args.description ?? ''), hashtags: (args.hashtags as string[]) ?? [] };
      if (!copy.title.trim()) {
        throw new ToolError('Pass a title.');
      }
      const name = `${(state.name || 'video').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'video'}-publicacion.txt`;
      env.download(name, postCopyFile(copy), 'text/plain');
      return { ok: true, message: `Post texts downloaded (${name}).`, data: { posts: postsFor(copy) } };
    },
  },
  {
    name: 'add_voiceover',
    title: 'Voz en off desde texto',
    description:
      'Speaks Spanish or English text (pick a voice of that language: the en_* voices speak English) with a natural neural voice that runs in the browser (free, private; each voice model, 63 to 114 MB, downloads once) and adds it as an audio clip, on the voice track A3 when it is free. Numbers and abbreviations are read aloud. Returns the clip id and its duration, so you can time scenes and then run auto_captions on it. One voice-over per paragraph or scene keeps edits easy.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What to say, in the language of the voice (up to 5000 characters).' },
        start: time('Timeline start. Default: playhead.'),
        speed: { type: 'number', minimum: 0.5, maximum: 2, description: 'Speaking speed: 1 normal (sounds most natural, use it by default), 1.05 a touch faster.' },
        voice: { type: 'string', enum: VOICES.map((voice) => voice.id), description: VOICE_ARG_DESCRIPTION },
        trackId: { type: 'string' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const text = String(args.text ?? '').trim();
      if (!text) {
        throw new ToolError('Pass the text to speak.');
      }
      const before = env.getState();
      const start = snapToFrame(args.start === undefined ? before.playhead : seconds(args.start, before.fps, 'start'), before.fps);
      const spoken = await env.speak(text, { speed: typeof args.speed === 'number' ? args.speed : undefined, voice: args.voice as string | undefined });
      // The words are known: captions can be made right away (auto_captions), no transcription needed.
      const transcript: EditorClip['transcript'] = { language: voiceInfo(String(args.voice ?? VOICES[0].id)).language === 'en' ? 'english' : 'spanish', model: 'voice-text', words: estimateWordTimings(text, spoken.duration) };
      const { placed, adjusted, length, state } = placeVoiceClip(env, { ...spoken, transcript }, start, args.trackId);
      return {
        ok: true,
        message: `Voice-over (${length.toFixed(1)} s) added on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.`,
        data: { clipId: placed.id, start: placed.startTime, duration: length },
      };
    },
  },
  {
    name: 'denoise_voice',
    title: 'Reducir ruido de la voz',
    description:
      'Removes background noise (fans, hum, traffic, keyboard) from the voice of a video or audio clip with RNNoise, in the browser. Creates a cleaned audio clip in the same place on a free audio track and mutes the original clip\'s sound (one undo step). Clips at normal speed only.',
    inputSchema: {
      type: 'object',
      properties: { clipId: { type: 'string' }, strength: { type: 'number', minimum: 0.1, maximum: 1, description: 'How much cleaning: 1 full (default), 0.6 gentler and more natural.' } },
      required: ['clipId'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const before = env.getState();
      const source = findClip(before, args.clipId);
      if (source.kind !== 'video' && source.kind !== 'audio') {
        throw new ToolError('Only video and audio clips have a voice to clean.');
      }
      if ((source.speed ?? 1) !== 1 || source.reversed) {
        throw new ToolError('Set the clip to normal speed (not reversed) before cleaning its voice.');
      }
      assertUnlocked(before, source.trackId);
      const cleaned = await env.denoise(source.id, typeof args.strength === 'number' ? args.strength : 1);
      let state = env.getState();
      const original = state.clips.find((clip) => clip.id === source.id) ?? source;
      const length = clipEnd({ ...cleaned, startTime: 0 });
      const start = original.startTime;
      const free = (trackId: string) => !state.lockedTrackIds.includes(trackId) && !state.clips.some((clip) => clip.trackId === trackId && clip.startTime < start + length - 1e-6 && clipEnd(clip) > start + 1e-6);
      const audioTracks = compatibleTracks(state, 'audio').filter((track) => track.id !== original.trackId || original.kind !== 'audio');
      let trackId = (audioTracks.find((track) => track.id === 'audio-3' && free(track.id)) ?? audioTracks.find((track) => free(track.id)))?.id;
      if (!trackId) {
        trackId = env.addTrack('audio');
        state = env.getState();
      }
      const clip: EditorClip = { ...cleaned, startTime: start, trackId, volume: original.volume, ...(original.fadeIn ? { fadeIn: original.fadeIn } : {}), ...(original.fadeOut ? { fadeOut: original.fadeOut } : {}) };
      const withMuted = state.clips.map((entry) => (entry.id === original.id ? { ...entry, muted: true } : entry));
      const { clips, placed } = placeNew({ ...state, clips: withMuted }, clip);
      env.commit({ clips, select: [placed.id] });
      return { ok: true, message: `Voice cleaned: new audio clip on ${placed.trackId}; the original clip is muted.`, data: { clipId: placed.id, mutedClipId: original.id } };
    },
  },
  {
    name: 'search_stock_video',
    title: 'Buscar videos de stock',
    description:
      'Searches free stock footage for reels made from text when the user has no footage: Pixabay or Pexels (if the user added their own free key; free license, no credit needed), Wikimedia Commons (no key; Creative Commons, credit usually required) and the NASA library (no key; space, science and Earth footage; duration 0 means unknown, checked on download). Use short English queries describing the shot ("city street night", "hands typing laptop", "ocean waves aerial"). Returns ids for add_stock_video, with size, duration and license.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        orientation: { type: 'string', enum: ['portrait', 'landscape', 'square'], description: 'Prefer the project format: portrait for 9:16.' },
        minDuration: { type: 'number', minimum: 0, maximum: 120, description: 'Shortest video wanted, seconds.' },
        limit: { type: 'integer', minimum: 1, maximum: 15 },
      },
      required: ['query'],
      additionalProperties: false,
    },
    readOnly: true,
    run: async (args, env) => {
      const found = await env.searchStock({ query: String(args.query), orientation: args.orientation as StockOrientation | undefined, minDuration: args.minDuration as number | undefined, limit: (args.limit as number | undefined) ?? 6 });
      found.forEach((video) => stockCache.set(video.id, video));
      return {
        ok: true,
        message: found.length ? `${found.length} video(s) found.` : 'No videos found: try other words in English.',
        data: { videos: found.map((video) => ({ id: video.id, title: video.title, author: video.author, duration: video.duration, width: video.width, height: video.height, license: video.license, creditRequired: video.creditRequired })) },
      };
    },
  },
  {
    name: 'add_stock_video',
    title: 'Agregar video de stock',
    description:
      'Downloads a stock video (an id from search_stock_video, or a query to take the best match) and places it on a video track, trimmed to the seconds you need, filling the frame (cover) and muted by default. Use one shot per sentence or beat, 2–5 s each, back to back on the same track; the credit is stored on the clip (get_credits).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'From search_stock_video.' },
        query: { type: 'string', description: 'Instead of id: search and take the first match.' },
        orientation: { type: 'string', enum: ['portrait', 'landscape', 'square'] },
        start: time('Timeline start. Default: playhead.'),
        duration: { type: 'number', minimum: 0.3, maximum: 600, description: 'Seconds to use. Default: the whole video (max 6 s).' },
        sourceStart: { type: 'number', minimum: 0, description: 'Second of the stock video where the shot starts. Default 0.' },
        trackId: { type: 'string' },
        muted: { type: 'boolean', description: 'Default true (stock audio usually clashes with the voice-over).' },
      },
      additionalProperties: false,
    },
    run: async (args, env) => {
      let video = typeof args.id === 'string' ? stockCache.get(args.id) : undefined;
      if (!video && typeof args.query === 'string' && args.query.trim()) {
        const state = env.getState();
        const orientation = (args.orientation as StockOrientation | undefined) ?? (state.format === '9:16' || state.format === '4:5' ? 'portrait' : state.format === '1:1' ? 'square' : 'landscape');
        const found = await env.searchStock({ query: args.query.trim(), orientation, minDuration: Math.min(10, Number(args.duration ?? 3)), limit: 3 });
        found.forEach((entry) => stockCache.set(entry.id, entry));
        video = found[0];
      }
      if (!video) {
        throw new ToolError(typeof args.id === 'string' ? `Unknown stock id "${args.id}": call search_stock_video first.` : 'Pass an id from search_stock_video, or a query.');
      }
      const media = await env.importStock(video);
      const state = env.getState();
      const sourceDuration = media.duration;
      const sourceStart = Math.min(Math.max(0, Number(args.sourceStart ?? 0)), Math.max(0, sourceDuration - 0.3));
      const length = Math.min(Number(args.duration ?? Math.min(6, sourceDuration)), sourceDuration - sourceStart);
      const start = snapToFrame(args.start === undefined ? state.playhead : seconds(args.start, state.fps, 'start'), state.fps);
      const clip: EditorClip = { ...media, startTime: start, trimStart: sourceStart, trimEnd: sourceStart + length, fit: 'cover', muted: args.muted !== false, trackId: '' };
      clip.trackId = resolveTrack(state, 'video', args.trackId, start, length);
      const { clips, placed, adjusted } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return {
        ok: true,
        message: `Stock video "${video.title}" (${length.toFixed(1)} s) on ${placed.trackId} at ${formatTimecode(placed.startTime, state.fps)}${adjusted ? ' (moved to the nearest free spot)' : ''}.${video.creditRequired ? ' Its license asks for a credit: see get_credits.' : ''}`,
        data: { clipId: placed.id, start: placed.startTime, duration: length, license: video.license },
      };
    },
  },
  {
    name: 'add_reel_beat',
    title: 'Agregar un tramo de reel (voz + video + titulo)',
    description:
      'Builds one beat of a reel made from text, in sync and as one undo step: speaks the sentence with the natural voice (A3), right after the previous beat unless start is given; finds a stock video for the query and trims it to exactly the voice length (slowed down a little if it is shorter) on V1, filling the frame; with headline, adds big kinetic text at the top; with code, shows those code lines being typed in an editor window over the footage for exactly this beat (for programming topics, where stock footage cannot show the code); with result, a graphic of a browser window showing what that code renders; with scene, an illustrated explainer scene (icons, cards, a phone chat, a checklist, a flow or a before/after) instead of footage, the look of animated explainer shorts; with explainer, a 3D explainer scene (an isometric studio diorama: a data center, office, factory, lab, home, store, city or a stage with props, with people who walk and point) that continues from beat to beat. All are graphics inside the video. Call it once per sentence or idea, in order; then auto_captions (look "word-pop") and a closing call to action. Works in scripts (no ids needed).',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What the voice says in this beat (one or two short sentences, in the language of the voice).' },
        query: { type: 'string', description: 'Stock footage to show, short English words ("woman running beach sunrise"). Not needed with scene; optional with code or result (a backdrop).' },
        scene: {
          type: 'object',
          properties: {
            template: { type: 'string', enum: SCENE_TEMPLATES.map((template) => template.id), description: 'icon-hero: one big icon + title (hook, key idea). icon-cards: cards with icon and label, "✓ "/"✗ " at the start of an item checks/crosses it. chat: a phone, items alternate the user message (typed) and the reply; title = chat name. checklist: items checked one by one. flow: icons joined by arrows (max 4 in 9:16). versus: items[0] crossed vs items[1] checked. presenter: an illustrated presenter talks and points at a card with title, subtitle and up to 4 items (hook, explanation or call to action). stat: a big number that counts up on a card (value, prefix, suffix; title above, subtitle = what it means). timeline: milestones on a line, items "1998: text" (max 5 in 9:16). quote: a highlighted sentence (title) and its author (subtitle). split: two halves, items[0] the problem in grey vs items[1] the solution in the accent. diagram: a central idea (title) joined by lines to its parts (items, max 6). map: a map with a pin on each place (items, max 4) and the route between them, for where, routes, branches or coverage. Vary the templates: never the same one 3 beats in a row.' },
            title: { type: 'string' },
            subtitle: { type: 'string', description: 'icon-hero, presenter, stat (what the number means) and quote (the author).' },
            items: { type: 'array', items: { type: 'string' }, description: 'Short labels (1–3 words), or the chat messages, or timeline milestones ("2020: text").' },
            value: { type: 'number', description: 'stat: the number it counts up to.' },
            prefix: { type: 'string', description: 'stat: text before the number ("$", "+").' },
            suffix: { type: 'string', description: 'stat: text after the number (" %", " s", "x").' },
            icons: { type: 'array', items: { type: 'string' }, description: 'Icon names, one per item (icon-hero: one). Guessed from the text when missing. Names: see add_motion elements.icon.' },
          },
          required: ['template'],
          additionalProperties: false,
          description: 'Optional illustrated scene that replaces the stock footage in this beat: no search, it draws over the style background (apply_video_style adds it).',
        },
        story: {
          type: 'object',
          properties: SCENE3D_FIELDS,
          required: ['world', 'characters', 'camera'],
          description:
            'Optional animated 3D story scene for this beat (the same scene as add_story_scene: world, props, cartoon characters, camera), sized to the voice: no footage, nothing to draw. Every time in it (camera t, moves t, faces t, character start/end, flashes, shakes) is a FRACTION of the beat from 0 to 1, because the voice length is only known when it is spoken. Keep each character the same in every beat (id, colors, hair, hat), change the camera angle from beat to beat and the faces on every new fact.',
        },
        explainer: {
          type: 'object',
          properties: {
            world: { type: 'string', enum: EXPLAINER_WORLDS.map((world) => world.value) },
            shots: {
              type: 'array',
              items: { type: 'object', properties: { t: { type: 'number', minimum: 0, maximum: 1 }, shot: { type: 'string', enum: EXPLAINER_SHOTS }, target: { type: 'string' }, cut: { type: 'boolean' } }, required: ['t', 'shot'], additionalProperties: false },
            },
            events: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  t: { type: 'number', minimum: 0, maximum: 1 },
                  event: { type: 'string', enum: EXPLAINER_EVENTS },
                  target: { type: 'string' },
                  to: { type: 'string' },
                  text: { type: 'string' },
                  end: { type: 'number', minimum: 0, maximum: 1 },
                },
                required: ['t', 'event'],
                additionalProperties: false,
              },
            },
          },
          required: ['world'],
          additionalProperties: false,
          description:
            'Optional 3D explainer scene for this beat (the same scene as add_explainer_scene: an isometric studio diorama with named objects and people), sized to the voice: no footage. Times (t, end) are FRACTIONS of the beat from 0 to 1. Use the same world on consecutive beats to make one film: the camera travels from where the last beat left it, people stay where they walked, what appeared stays, and smoke, fire, alarm or the discharge said again at t 0 go on without starting over. Change the shot on every beat (establish → detail of what the voice names → wide…), use label (2–4 words) for the key name or figure, and highlight what the voice talks about.',
        },
        headline: { type: 'string', description: 'Optional 2–5 word kinetic title for this beat (the hook or a key idea).' },
        accentColor: { type: 'string', description: 'Highlight color of the headline. Default #34d399.' },
        code: { type: 'array', items: { type: 'string' }, description: 'Optional code lines (max 14, short: under ~32 characters in 9:16) typed in an editor window during this beat. Use real, correct code for what the voice explains.' },
        codeTitle: { type: 'string', description: 'File name shown on the code window, e.g. "app.js", "index.html", "styles.css".' },
        cta: { type: 'string', description: 'Last beat only: call-to-action button text (e.g. "Sigueme para mas"), shown while the voice says it.' },
        result: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Page heading.' },
            items: { type: 'array', items: { type: 'string' }, description: 'What the page shows, one row each (max 8).' },
            url: { type: 'string', description: 'Address bar text. Default "localhost".' },
          },
          required: ['items'],
          additionalProperties: false,
          description: 'Optional: an animated graphic of a browser window, drawn inside the video during this beat, showing what the explained code renders (no real page is created).',
        },
        start: time('Default: right after the last voice-over on the voice track (or 0).'),
        speed: { type: 'number', minimum: 0.5, maximum: 2, description: 'Voice speed, default 1 (natural; faster sounds robotic).' },
        voice: { type: 'string', enum: VOICES.map((voice) => voice.id), description: VOICE_ARG_DESCRIPTION },
      },
      required: ['text'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const text = String(args.text ?? '').trim();
      const query = String(args.query ?? '').trim();
      const scene = args.scene as { template: string; title?: string; subtitle?: string; items?: unknown[]; icons?: unknown[]; value?: unknown; prefix?: unknown; suffix?: unknown } | undefined;
      const story = args.story && typeof args.story === 'object' ? (args.story as Record<string, unknown>) : undefined;
      const explainer = args.explainer && typeof args.explainer === 'object' ? (args.explainer as Partial<Explainer3D>) : undefined;
      const onScreen = (Array.isArray(args.code) && args.code.length > 0) || Boolean(args.result) || Boolean(story) || Boolean(explainer);
      // Code, result and story beats carry their own graphic: footage behind them is optional.
      if (!text || (!query && !scene && !onScreen)) {
        throw new ToolError('Pass the text to say and a stock query, an illustrated scene, a 3D explainer or story scene, code or a result.');
      }
      const first = env.getState();
      const voiceEnd = first.clips.filter((clip) => clip.trackId === 'audio-3').reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
      const start = snapToFrame(args.start === undefined ? voiceEnd : seconds(args.start, first.fps, 'start'), first.fps);
      const orientation: StockOrientation = first.format === '9:16' || first.format === '4:5' ? 'portrait' : first.format === '1:1' ? 'square' : 'landscape';
      // Voice and footage are fetched before anything is committed.
      const spoken = await env.speak(text, { speed: typeof args.speed === 'number' ? args.speed : 1, voice: args.voice as string | undefined });
      const length = clipEnd({ ...spoken, startTime: 0 });
      // Short clips only (a 2-minute video is a talk, not a shot); a failed search or download
      // never stops the reel: the next match is tried, and at worst the beat goes without footage.
      let found: StockVideo[] = [];
      let searchError = '';
      if (!scene && query) {
        try {
          found = await env.searchStock({ query, orientation, minDuration: Math.min(8, length), maxDuration: 90, limit: 5 });
        } catch (error) {
          searchError = error instanceof Error ? error.message : String(error);
        }
      }
      found.forEach((entry) => stockCache.set(entry.id, entry));
      // Under a code window or result page the footage is only a backdrop: an unrelated archive clip
      // (Commons, NASA) distracts more than it helps, so only stock libraries count there.
      if (Array.isArray(args.code) || args.result) {
        found = found.filter((entry) => entry.provider === 'pixabay' || entry.provider === 'pexels');
      }
      let media: EditorClip | null = null;
      let footage: StockVideo | null = null;
      const skipped: string[] = [];
      for (const candidate of found) {
        try {
          media = await env.importStock(candidate);
          footage = candidate;
          break;
        } catch (error) {
          skipped.push(error instanceof Error ? error.message : String(error));
        }
      }
      // A beat left without footage gets a big animated icon for what it says, never an empty frame.
      const headlineText = typeof args.headline === 'string' ? args.headline.trim() : '';
      // The headline names the beat best; the sentence is the fallback.
      const fallbackIcon = headlineText && guessIcon(headlineText) !== 'sparkles' ? guessIcon(headlineText) : guessIcon(text);
      const drawn: typeof scene = scene ?? (!media && !onScreen ? { template: 'icon-hero', title: '', icons: [fallbackIcon] } : undefined);
      let state = env.getState();
      const voice: EditorClip = { ...spoken, startTime: start, transcript: { language: voiceInfo(String(args.voice ?? VOICES[0].id)).language === 'en' ? 'english' : 'spanish', model: 'voice-text', words: estimateWordTimings(text, spoken.duration) }, trackId: resolveTrack(state, 'audio', state.tracks.some((track) => track.id === 'audio-3') ? 'audio-3' : undefined, start, length) };
      let clips = state.clips;
      const ids: Record<string, string> = {};
      const parts: Array<['voice' | 'video', EditorClip]> = [['voice', voice]];
      if (media) {
        // Shorter footage plays a bit slower to cover the sentence (never below half speed).
        const speed = media.duration >= length ? 1 : Math.max(0.5, media.duration / length);
        const used = Math.min(media.duration, length * speed);
        parts.push(['video', { ...media, startTime: start, trimStart: 0, trimEnd: used, speed: speed === 1 ? undefined : speed, fit: 'cover', muted: true, trackId: resolveTrack(state, 'video', state.tracks.some((track) => track.id === 'video-1') ? 'video-1' : undefined, start, length) }]);
      }
      for (const [role, clip] of parts) {
        const placed = placeNew({ ...state, clips }, clip);
        clips = placed.clips;
        ids[role] = placed.placed.id;
      }
      // The 3D scene fills the frame: it goes first, so the headline and the rest land on tracks above it.
      if (story) {
        const storyClip = createScene3DClip(state.format, { id: env.makeId('motion'), trackId: '', startTime: start, duration: length, name: 'Historia' }, normalizeScene3D(storyTimesToSeconds(story, length)));
        state = { ...env.getState(), clips };
        storyClip.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, storyClip);
        clips = placed.clips;
        ids.story = placed.placed.id;
      }
      if (explainer) {
        let spec = normalizeExplainer3D(explainerFractionsToSeconds(explainer, length));
        if (args.accentColor && !spec.accent) {
          spec = { ...spec, accent: String(args.accentColor) };
        }
        const previous = clips.find((clip) => clip.motion?.explainer3d && Math.abs(clipEnd(clip) - start) < 0.05);
        if (previous?.motion?.explainer3d) {
          spec = continueExplainer(previous.motion.explainer3d, clipEnd(previous) - previous.startTime, spec);
        }
        const scene3d = createExplainer3DClip({ id: env.makeId('motion'), trackId: '', startTime: start, duration: length, name: `3D: ${spec.world}` }, spec);
        state = { ...env.getState(), clips };
        scene3d.trackId = resolveTrack(state, 'motion', previous?.trackId, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, scene3d);
        clips = placed.clips;
        ids.explainer = placed.placed.id;
      }
      if (typeof args.headline === 'string' && args.headline.trim()) {
        const title = createMotionClip('hook', { title: args.headline.trim().toUpperCase(), accentColor: args.accentColor as string | undefined }, state.format, { id: env.makeId('motion'), trackId: '', startTime: start, duration: length })!;
        state = { ...state, clips };
        title.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, title);
        clips = placed.clips;
        ids.headline = placed.placed.id;
      }
      const codeLines = Array.isArray(args.code) ? (args.code as unknown[]).map((line) => String(line)).slice(0, 14) : [];
      if (codeLines.length > 0) {
        // Lines spread over the beat so the last one is typed before the voice ends.
        const lineDelay = Math.max(0.15, Math.min(0.9, (length - 0.9) / codeLines.length));
        const codeClip = createMotionClip('code', { title: typeof args.codeTitle === 'string' && args.codeTitle.trim() ? args.codeTitle.trim() : 'codigo', items: codeLines, lineDelay, accentColor: args.accentColor as string | undefined }, state.format, { id: env.makeId('motion'), trackId: '', startTime: start, duration: length })!;
        codeClip.name = `Codigo: ${codeClip.motion?.elements.find((element) => element.id === 'file')?.text ?? ''}`.slice(0, 48);
        state = { ...env.getState(), clips };
        codeClip.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, codeClip);
        clips = placed.clips;
        ids.code = placed.placed.id;
      }
      if (typeof args.cta === 'string' && args.cta.trim()) {
        const button = createMotionClip('cta', { title: args.cta.trim(), accentColor: args.accentColor as string | undefined }, state.format, { id: env.makeId('motion'), trackId: '', startTime: start, duration: length })!;
        state = { ...env.getState(), clips };
        button.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, button);
        clips = placed.clips;
        ids.cta = placed.placed.id;
      }
      const result = args.result as { title?: string; items?: unknown[]; url?: string } | undefined;
      if (result && Array.isArray(result.items) && result.items.length > 0) {
        const page = createMotionClip('browser', { title: result.title, subtitle: result.url || 'localhost', items: result.items.map((item) => String(item)).slice(0, 8), accentColor: args.accentColor as string | undefined }, state.format, { id: env.makeId('motion'), trackId: '', startTime: start, duration: length })!;
        state = { ...env.getState(), clips };
        page.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, page);
        clips = placed.clips;
        ids.result = placed.placed.id;
      }
      if (drawn) {
        const illustration = createMotionClip(
          drawn.template,
          {
            title: drawn.title,
            // Template sample texts never leak into a scene the AI wrote: no subtitle unless given.
            subtitle: drawn.subtitle ?? (drawn.title !== undefined ? '' : undefined),
            items: Array.isArray(drawn.items) ? drawn.items.map((item) => String(item)) : undefined,
            icons: Array.isArray(drawn.icons) ? drawn.icons.map((icon) => String(icon)) : undefined,
            value: typeof drawn.value === 'number' ? drawn.value : undefined,
            prefix: typeof drawn.prefix === 'string' ? drawn.prefix : undefined,
            suffix: typeof drawn.suffix === 'string' ? drawn.suffix : undefined,
            accentColor: args.accentColor as string | undefined,
          },
          state.format,
          { id: env.makeId('motion'), trackId: '', startTime: start, duration: length },
          // A fallback icon goes under the headline (top of the frame), not behind it.
          !scene && headlineText ? { area: { ...safeArea(state.format), y0: state.format === '9:16' ? 0.36 : 0.46 } } : {},
        );
        if (!illustration) {
          throw new ToolError(`Unknown scene template "${drawn.template}".`);
        }
        state = { ...env.getState(), clips };
        illustration.trackId = resolveTrack(state, 'motion', undefined, start, length, () => env.addTrack('overlay'));
        state = env.getState();
        const placed = placeNew({ ...state, clips }, illustration);
        clips = placed.clips;
        ids.scene = placed.placed.id;
      }
      env.commit({ clips, select: [ids.video ?? ids.explainer ?? ids.story ?? ids.scene ?? ids.voice] });
      const backdropOnly = Array.isArray(args.code) || Boolean(args.result);
      const noFootage = footage || scene || story || explainer || (backdropOnly && !query) ? '' : backdropOnly ? ' No stock library footage for the backdrop (add a free Pixabay key in Medios → Videos de stock): the window shows over the style background.' : ` No stock footage matched "${query}" (${searchError || (found.length === 0 ? 'no match' : skipped[0])}): a big animated icon shows instead. A free Pixabay key (Medios → Videos de stock) gives much more footage, or try add_stock_video with other English words.`;
      return {
        ok: true,
        message: `Beat at ${formatTimecode(start, state.fps)}: ${length.toFixed(1)} s of voice${footage ? ` over "${footage.title}"` : ''}${ids.headline ? ' with a headline' : ''}${ids.code ? ' and a code window' : ''}${ids.result ? ' and the result page' : ''}${ids.story ? ' and a 3D story scene' : ''}${ids.explainer ? ' and a 3D explainer scene' : ''}${ids.scene ? (scene ? ` and an illustrated ${scene.template} scene` : ' and a big animated icon (no footage matched)') : ''}${ids.cta ? ' and the call to action' : ''}.${footage?.creditRequired ? ' The footage needs a credit (get_credits).' : ''}${noFootage}`,
        data: { start, end: start + length, clipIds: ids, footage: footage ? { title: footage.title, license: footage.license } : null },
      };
    },
  },
  {
    name: 'get_credits',
    title: 'Creditos de medios de terceros',
    description: 'Lists the credits of stock media used in the project (author, library, license, link), ready to paste in the video description. Required for Creative Commons media.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    run: (_args, env) => {
      const clips = env.getState().clips;
      const credits = [...new Set([...clips.flatMap((clip) => (clip.credit ? [clip.credit] : [])), ...stickerCredits(clips.flatMap((clip) => clip.motion?.elements ?? []))])];
      return { ok: true, message: credits.length ? `${credits.length} credit(s).` : 'No stock media in the project.', data: { credits, text: credits.join('\n') } };
    },
  },
  {
    name: 'freeze_frame',
    title: 'Congelar cuadro',
    description:
      'Freeze frame: holds the frame of a video clip at a timeline time for some seconds (a still image with the clip\'s look) and moves everything that starts at or after that time later by the same amount on every unlocked track, so captions and music cues stay in sync. Not inside a transition.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string', description: 'A video clip.' },
        time: time('Timeline time of the frame to hold, inside the clip.'),
        seconds: { type: 'number', minimum: 0.2, maximum: 30, description: `How long the frame is held. Default ${FREEZE_DEFAULT_SECONDS}.` },
      },
      required: ['clipId', 'time'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const at = snapToFrame(seconds(args.time, state.fps, 'time'), state.fps);
      if (!freezeTarget(state.clips, clip.id, at)) {
        throw new ToolError(`freeze_frame needs a video clip and a time inside it (${round(clip.startTime)}..${round(clipEnd(clip))}), not inside a transition.`);
      }
      const still = await env.grabFrame(clip.id, mediaTimeAt(clip, at - clip.startTime));
      const current = env.getState();
      const result = insertFreezeFrame(current.clips, clip.id, at, (args.seconds as number | undefined) ?? FREEZE_DEFAULT_SECONDS, still, () => env.makeId('clip'), current.fps, new Set(current.lockedTrackIds));
      if (!result) {
        throw new ToolError('The freeze would collide with a locked track or a transition after that time.');
      }
      env.commit({ clips: result.clips, select: [result.frameId] });
      return { ok: true, message: `Frame at ${formatTimecode(at, state.fps)} held for ${round(result.length)} s; later clips moved by the same amount.`, data: { frameClipId: result.frameId, seconds: result.length } };
    },
  },
  {
    name: 'auto_zoom',
    title: 'Zoom automatico',
    description:
      'Auto zoom for screen recordings: finds where the screen changes (a click opening a menu, typing in a field) and zooms in there with smooth scale/x/y keyframes, then back out; scrolling or switching windows zooms out. Replaces the clip\'s earlier scale/x/y animation (editable afterwards). remove: true takes the zoom off.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string', description: 'A video clip (a screen recording).' },
        strength: { type: 'number', minimum: 1.2, maximum: 3, description: 'Strongest zoom. Default 1.8.' },
        remove: { type: 'boolean' },
      },
      required: ['clipId'],
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      if (clip.kind !== 'video') {
        throw new ToolError(`Clip "${clip.id}" is ${clip.kind}: auto zoom works on video clips.`);
      }
      if (args.remove) {
        env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? { ...entry, ...clearZoomKeyframes(entry) } : entry)), select: [clip.id] });
        return { ok: true, message: 'Auto zoom removed.' };
      }
      const activity = await env.analyzeActivity(clip.id);
      if (!activity) {
        throw new ToolError('The video of this clip could not be read.');
      }
      const current = env.getState();
      const live = findClip(current, clip.id);
      const { patch, segments } = autoZoomPatch(live, activity.samples, activity.aspect, current.format, (args.strength as number | undefined) ?? 1.8);
      if (segments.length === 0) {
        return { ok: true, message: 'No local activity found to zoom into (the screen barely changes, or only scrolls).', data: { zooms: 0 } };
      }
      env.commit({ clips: current.clips.map((entry) => (entry.id === clip.id ? { ...entry, ...patch } : entry)), select: [clip.id] });
      return { ok: true, message: `${segments.length} zoom(s) added. Edit them as scale/x/y keyframes.`, data: { zooms: segments.map((segment) => ({ start: round(segment.start), end: round(segment.end), x: round(segment.cx), y: round(segment.cy), scale: segment.scale })) } };
    },
  },
  {
    name: 'trim_clip',
    title: 'Recortar un clip',
    description: 'Moves the start or end edge of a clip to a timeline time (like dragging its edge). Media clips cannot extend past their source.',
    inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, edge: { type: 'string', enum: ['start', 'end'] }, time: time('New edge position.') }, required: ['clipId', 'edge', 'time'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const clips = trimClipEdge(state.clips, clip.id, args.edge as 'start' | 'end', seconds(args.time, state.fps, 'time'), state.fps);
      if (clips === state.clips) {
        throw new ToolError('Nothing changed: the edge is already there or cannot move further (source limits or a neighbour clip).');
      }
      const next = clips.find((entry) => entry.id === clip.id)!;
      env.commit({ clips, select: [clip.id] });
      return { ok: true, message: `Clip now ${formatTimecode(next.startTime, state.fps)} - ${formatTimecode(clipEnd(next), state.fps)}.`, data: { clip: describeClip(next, state.fps) } };
    },
  },
  {
    name: 'move_clip',
    title: 'Mover un clip',
    description: 'Moves a clip to a timeline start (and optionally another compatible track) without moving other clips. Overlapping a neighbour on the same track creates a transition; impossible positions snap to the nearest valid one.',
    inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, start: time('New start.'), trackId: { type: 'string' } }, required: ['clipId', 'start'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const trackId = args.trackId === undefined ? clip.trackId : resolveTrack(state, clip.kind, args.trackId, 0, 0);
      const result = placeClipFree(state.clips, clip.id, trackId, seconds(args.start, state.fps, 'start'), state.fps);
      env.commit({ clips: result.clips, select: [clip.id] });
      return { ok: true, message: `Moved to ${trackId} at ${formatTimecode(result.startTime, state.fps)}${result.adjusted ? ' (nearest valid position)' : ''}.`, data: { start: result.startTime, adjusted: result.adjusted } };
    },
  },
  {
    name: 'delete_clips',
    title: 'Eliminar clips',
    description: 'Deletes clips. With closeGap the later clips of each track move back to fill the space (ripple delete).',
    inputSchema: { type: 'object', properties: { clipIds: { type: 'array', items: { type: 'string' }, minItems: 1 }, closeGap: { type: 'boolean' } }, required: ['clipIds'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const ids = new Set((args.clipIds as string[]).map((id) => findClip(state, id).id));
      ids.forEach((id) => assertUnlocked(state, findClip(state, id).trackId));
      const clips = args.closeGap ? rippleDelete(state.clips, ids, state.fps) : state.clips.filter((clip) => !ids.has(clip.id));
      env.commit({ clips, select: [] });
      return { ok: true, message: `${ids.size} clip(s) deleted${args.closeGap ? ' and gaps closed' : ''}.` };
    },
  },
  {
    name: 'remove_range',
    title: 'Quitar un tramo',
    description: 'Removes everything between two timeline times on all unlocked tracks. closeGap=true (default) pulls the rest of the timeline back (extract); false leaves an empty gap (lift). Use it to cut pauses found with find_silences.',
    inputSchema: { type: 'object', properties: { start: time('Range start.'), end: time('Range end.'), closeGap: { type: 'boolean' } }, required: ['start', 'end'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const range = { start: snapToFrame(seconds(args.start, state.fps, 'start'), state.fps), end: snapToFrame(seconds(args.end, state.fps, 'end'), state.fps) };
      if (range.end - range.start < 1 / state.fps) {
        throw new ToolError('end must be after start.');
      }
      const trackIds = new Set(state.tracks.filter((track) => !state.lockedTrackIds.includes(track.id)).map((track) => track.id));
      const makeId = () => env.makeId('clip');
      const clips = args.closeGap === false ? liftRange(state.clips, range, trackIds, makeId) : extractRange(state.clips, range, trackIds, makeId, state.fps);
      if (!clips) {
        throw new ToolError('The range cuts through a transition. Move start or end outside the overlap.');
      }
      env.commit({ clips });
      return { ok: true, message: `Removed ${formatTimecode(range.start, state.fps)} - ${formatTimecode(range.end, state.fps)}${args.closeGap === false ? ' (gap left)' : ' and closed the gap'}.` };
    },
  },
  {
    name: 'update_clip',
    title: 'Cambiar propiedades de un clip',
    description: 'Changes clip properties: text, position (x/y 0..1), scale, rotation, opacity, volume, speed, fades, color filter and blend mode; color adjustments under "color"; audio processing under "audio". Only the fields you send change. Animated properties keep their keyframes: use set_keyframe for those.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string' },
        set: { type: 'object', properties: CLIP_FIELDS, additionalProperties: false },
        color: { type: 'object', properties: ADJUSTMENT_FIELDS, additionalProperties: false, description: 'Color adjustments (-1..1).' },
        audio: { type: 'object', properties: AUDIO_FIELDS, additionalProperties: false },
      },
      required: ['clipId'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const set = { ...(args.set as Partial<EditorClip> | undefined) };
      if ((set.speed !== undefined || set.reversed !== undefined) && !isMediaClip(clip)) {
        throw new ToolError('speed and reversed apply to video and audio clips only.');
      }
      if (set.text !== undefined && clip.kind !== 'text') {
        throw new ToolError('text applies to text clips only.');
      }
      let next: EditorClip = { ...clip, ...set };
      if (set.text !== undefined) {
        next.text = String(set.text).replace(/\\n/g, '\n');
      }
      if (args.color) {
        next.adjustments = { ...clip.adjustments, ...(args.color as object) };
      }
      if (args.audio) {
        next.audio = { ...clip.audio, ...(args.audio as object) };
      }
      if (set.speed !== undefined && clipEnd(next) > clipEnd(clip) + 1e-6) {
        const others = state.clips.filter((entry) => entry.trackId === clip.trackId && entry.id !== clip.id);
        if (!isValidTrackLayout([...others, next])) {
          throw new ToolError('At that speed the clip would run into the next clip. Move or trim the next clip first.');
        }
      }
      next = { ...next };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: 'Clip updated.', data: { clip: describeClip(next, state.fps) } };
    },
  },
  {
    name: 'set_keyframe',
    title: 'Animar con keyframes',
    description: 'Sets a keyframe: the property takes `value` at timeline `time`. Two or more keyframes animate between them. Properties: see list_capabilities.keyframeProperties (x, y, scale, rotation, opacity, volume, blur, crop..., textReveal). For effect parameters pass effectId and param instead of property.',
    inputSchema: {
      type: 'object',
      properties: {
        clipId: { type: 'string' },
        property: { type: 'string', enum: KEYFRAME_PROPERTIES.map((property) => property.id) },
        effectId: { type: 'string' },
        param: { type: 'string' },
        time: time('Timeline time (inside the clip).'),
        value: { type: 'number' },
        easing: { type: 'string', enum: EASINGS },
      },
      required: ['clipId', 'time', 'value'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      const at = seconds(args.time, state.fps, 'time');
      const local = at - clip.startTime;
      if (local < -1e-6 || local > clipDuration(clip) + 1e-6) {
        throw new ToolError(`time must be inside the clip (${round(clip.startTime)}..${round(clipEnd(clip))}).`);
      }
      const easing = (args.easing as KeyframeEasing | undefined) ?? 'ease-in-out';
      let next: EditorClip;
      if (args.effectId !== undefined) {
        const effect = clip.effects?.find((entry) => entry.id === args.effectId);
        if (!effect || typeof args.param !== 'string') {
          throw new ToolError('Unknown effectId, or param missing. See get_project clips[].effects.');
        }
        next = { ...clip, effects: clip.effects!.map((entry) => (entry.id === effect.id ? setEffectKeyframe(entry, String(args.param), local, Number(args.value), easing) : entry)) };
      } else {
        if (typeof args.property !== 'string') {
          throw new ToolError('Pass property (or effectId + param).');
        }
        const info = KEYFRAME_PROPERTIES.find((property) => property.id === args.property)!;
        const value = Math.min(info.max, Math.max(info.min, Number(args.value)));
        next = { ...clip, keyframes: setKeyframe(clip, args.property as KeyframeProperty, local, value, easing) };
      }
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: `Keyframe set at ${formatTimecode(at, state.fps)}.` };
    },
  },
  {
    name: 'apply_animation',
    title: 'Aplicar una animacion',
    description: 'Applies a ready-made animation preset (entrance, exit or emphasis; see list_capabilities.animationPresets). Entrances go at the clip start, exits at its end, emphasis at `at`.',
    inputSchema: {
      type: 'object',
      properties: { clipId: { type: 'string' }, presetId: { type: 'string', enum: ANIMATION_PRESETS.map((preset) => preset.id) }, duration: { type: 'number', minimum: 0.1, maximum: 10 }, at: time('Emphasis presets: timeline time.') },
      required: ['clipId', 'presetId'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      const preset = ANIMATION_PRESETS.find((entry) => entry.id === args.presetId)!;
      if (!presetFits(preset, clip)) {
        throw new ToolError(`${preset.id} works on ${preset.only === 'text' ? 'text clips' : 'video and image clips'} only.`);
      }
      if (!isVisualClip(clip)) {
        throw new ToolError('Animations apply to visual clips (video, image, text).');
      }
      const length = Number(args.duration ?? (preset.duration === 'whole' ? clipDuration(clip) : preset.duration));
      const at = args.at === undefined ? 0 : seconds(args.at, state.fps, 'at') - clip.startTime;
      const next = { ...clip, keyframes: applyAnimationPreset(clip, preset.id, Math.min(length, clipDuration(clip)), at) };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: `Animation "${preset.label}" applied.` };
    },
  },
  {
    name: 'add_adjustment_layer',
    title: 'Agregar capa de ajuste',
    description:
      'Adds an adjustment layer above everything that shows in a time range: its color adjustments and effects apply to all the layers below it (a finishing pass: film grain, vignette, a color grade, glow, glitch). Effects are [{type, params}] like add_effect; animate them later with set_keyframe (effectId from data.effectIds). Default: the whole project.',
    inputSchema: {
      type: 'object',
      properties: {
        start: time('Timeline start. Default 0.'),
        duration: { type: 'number', minimum: 0.1, maximum: 36000, description: 'Seconds. Default: to the end of the project.' },
        color: { type: 'object', properties: ADJUSTMENT_FIELDS, additionalProperties: false, description: 'Color adjustments (-1..1), e.g. {"vignette": 0.4, "contrast": 0.1}.' },
        effects: {
          type: 'array',
          items: { type: 'object', properties: { type: { type: 'string', enum: EFFECT_TYPES }, params: { type: 'object', properties: {} } }, required: ['type'], additionalProperties: false },
        },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const start = args.start === undefined ? 0 : snapToFrame(seconds(args.start, state.fps, 'start'), state.fps);
      const end = state.clips.reduce((latest, clip) => Math.max(latest, clipEnd(clip)), 0);
      const length = Number(args.duration ?? Math.max(1, end - start));
      const effects = ((args.effects as Array<{ type: EffectType; params?: Record<string, unknown> }>) ?? []).map((entry) => {
        const effect = createEffect(entry.type, env.makeId('fx'));
        const definition = EFFECT_DEFINITIONS.find((item) => item.type === effect.type)!;
        for (const [key, value] of Object.entries(entry.params ?? {})) {
          const param = definition.params.find((item) => item.key === key);
          if (!param) {
            throw new ToolError(`${effect.type} has no parameter "${key}". Parameters: ${definition.params.map((item) => item.key).join(', ')}.`);
          }
          if (param.type === 'range' && typeof value === 'number') {
            effect.params[key] = Math.min(param.max ?? value, Math.max(param.min ?? value, value));
          } else if (param.type !== 'range' && typeof value === 'string') {
            effect.params[key] = value;
          }
        }
        return effect;
      });
      const clip: EditorClip = {
        id: env.makeId('adjust'),
        name: typeof args.name === 'string' && args.name.trim() ? args.name.trim() : 'Capa de ajuste',
        kind: 'adjustment',
        trackId: '',
        startTime: start,
        trimStart: 0,
        trimEnd: length,
        duration: length,
        volume: 1,
        muted: false,
        opacity: 1,
        ...(args.color ? { adjustments: args.color as EditorClip['adjustments'] } : {}),
        ...(effects.length ? { effects } : {}),
      };
      clip.trackId = resolveTrack(state, 'adjustment', undefined, start, length, () => env.addTrack('overlay'));
      const { clips, placed, adjusted } = placeNew(state, clip);
      env.commit({ clips, select: [placed.id] });
      return {
        ok: true,
        message: `Adjustment layer on ${placed.trackId} from ${formatTimecode(placed.startTime, state.fps)} for ${length.toFixed(2)} s${adjusted ? ' (moved to the nearest free spot)' : ''}.`,
        data: { clipId: placed.id, effectIds: effects.map((effect) => effect.id) },
      };
    },
  },
  {
    name: 'add_effect',
    title: 'Agregar un efecto',
    description: 'Adds an effect to the end of a visual clip\'s effect stack (see list_capabilities.effects). Optional params override defaults. Returns the effect id (for set_keyframe).',
    inputSchema: {
      type: 'object',
      properties: { clipId: { type: 'string' }, type: { type: 'string', enum: EFFECT_TYPES }, params: { type: 'object', properties: {}, description: 'Parameter values by key, e.g. {"amount": 0.5}.' } },
      required: ['clipId', 'type'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      if (!isVisualClip(clip)) {
        throw new ToolError('Effects apply to visual clips (video, image, text, adjustment layers).');
      }
      const effect = createEffect(args.type as EffectType, env.makeId('fx'));
      const definition = EFFECT_DEFINITIONS.find((entry) => entry.type === effect.type)!;
      for (const [key, value] of Object.entries((args.params as Record<string, unknown>) ?? {})) {
        const param = definition.params.find((entry) => entry.key === key);
        if (!param) {
          throw new ToolError(`${effect.type} has no parameter "${key}". Parameters: ${definition.params.map((entry) => entry.key).join(', ')}.`);
        }
        if (param.type === 'range') {
          if (typeof value !== 'number') {
            throw new ToolError(`${key} must be a number.`);
          }
          effect.params[key] = Math.min(param.max ?? value, Math.max(param.min ?? value, value));
        } else if (typeof value === 'string') {
          effect.params[key] = value;
        }
      }
      const next = { ...clip, effects: [...(clip.effects ?? []), effect] };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)), select: [clip.id] });
      return { ok: true, message: `${definition.label} added.`, data: { effectId: effect.id } };
    },
  },
  {
    name: 'remove_effect',
    title: 'Quitar un efecto',
    description: 'Removes an effect from a clip by its id (see get_project clips[].effects).',
    inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, effectId: { type: 'string' } }, required: ['clipId', 'effectId'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      if (!clip.effects?.some((effect) => effect.id === args.effectId)) {
        throw new ToolError(`Clip has no effect "${String(args.effectId)}".`);
      }
      const next = { ...clip, effects: clip.effects.filter((effect) => effect.id !== args.effectId) };
      env.commit({ clips: state.clips.map((entry) => (entry.id === clip.id ? next : entry)) });
      return { ok: true, message: 'Effect removed.' };
    },
  },
  {
    name: 'set_transition',
    title: 'Poner una transicion',
    description:
      'Sets the transition at the start (side "in") or end ("out") of a clip. Between two touching clips on the same track it overlaps them so they blend. type null removes it. Types: see list_capabilities.transitions.',
    inputSchema: {
      type: 'object',
      properties: { clipId: { type: 'string' }, side: { type: 'string', enum: ['in', 'out'] }, type: { type: 'string', enum: [...TRANSITION_TYPES.map((entry) => entry.value), 'none'] }, duration: { type: 'number', minimum: 0.05, maximum: 10, description: 'Seconds. Default 0.6.' } },
      required: ['clipId', 'side', 'type'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const clip = findClip(state, args.clipId);
      assertUnlocked(state, clip.trackId);
      const remove = args.type === 'none';
      const type = args.type as TransitionType;
      const length = Math.min(Number(args.duration ?? 0.6), clipDuration(clip) / 2);
      let target = clip;
      let side: 'in' | 'out' = args.side as 'in' | 'out';
      if (side === 'out') {
        const cut = listCuts(state.clips, clip.trackId).find((entry) => entry.left.id === clip.id);
        const overlapping = state.clips.find((entry) => entry.trackId === clip.trackId && entry.id !== clip.id && overlapBefore(state.clips, entry)?.id === clip.id);
        const right = overlapping ?? (cut && isVisualClip(cut.right) ? cut.right : null);
        if (right) {
          target = right;
          side = 'in';
        }
      }
      let clips: EditorClip[] | null = null;
      if (side === 'in') {
        const outgoing = overlapBefore(state.clips, target);
        const cut = listCuts(state.clips, target.trackId).find((entry) => entry.right.id === target.id);
        if (remove && outgoing) {
          clips = removeTransition(state.clips, target.id, state.fps);
        } else if (!remove && (outgoing || cut) && isVisualClip(target)) {
          clips = createTransitionAtCut(state.clips, (outgoing ?? cut!.left).id, target.id, length, type, state.fps);
          if (!clips) {
            throw new ToolError('Not enough room for that transition between the clips. Try a shorter duration.');
          }
        }
      }
      if (!clips) {
        const field = side === 'in' ? 'transitionIn' : 'transitionOut';
        const next = { ...target, [field]: remove ? undefined : { type, duration: length } };
        clips = state.clips.map((entry) => (entry.id === target.id ? next : entry));
      }
      env.commit({ clips, select: [target.id] });
      return { ok: true, message: remove ? 'Transition removed.' : `Transition "${type}" set.` };
    },
  },
  {
    name: 'add_marker',
    title: 'Agregar un marcador',
    description: 'Adds a named marker on the ruler (chapters, notes for later).',
    inputSchema: { type: 'object', properties: { time: time('Marker time.'), label: { type: 'string' }, color: { type: 'string', enum: MARKER_COLORS } }, required: ['time'], additionalProperties: false },
    run: (args, env) => {
      const state = env.getState();
      const result = addMarker(state.markers, seconds(args.time, state.fps, 'time'), state.fps, env.makeId('marker'), (args.color as (typeof MARKER_COLORS)[number]) ?? 'amber');
      const markers = result.markers.map((marker) => (marker.id === result.marker.id && args.label ? { ...marker, label: String(args.label).slice(0, 80) } : marker));
      env.commit({ markers });
      return { ok: true, message: result.created ? 'Marker added.' : 'A marker already existed on that frame; its label was updated.', data: { markerId: result.marker.id } };
    },
  },
  {
    name: 'add_track',
    title: 'Agregar una pista',
    description: 'Adds a track. Overlay tracks hold texts, motion graphics and adjustment layers; new tracks go on top of their group. Clips that overlap on one track become a transition, so put graphics that must show at the same time on different tracks.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['video', 'audio', 'overlay'] } }, required: ['kind'], additionalProperties: false },
    run: (args, env) => {
      const id = env.addTrack(args.kind as 'video' | 'audio' | 'overlay');
      return { ok: true, message: `Track ${id} added.`, data: { trackId: id } };
    },
  },
  {
    name: 'normalize_audio',
    title: 'Normalizar el audio',
    description: 'Measures a clip and sets its gain to a loudness target: "-14" LUFS (YouTube/Spotify), "-16" (podcasts), "-23" (TV) or "peak" (-1 dB peak). Never exceeds -1 dB peak.',
    inputSchema: { type: 'object', properties: { clipId: { type: 'string' }, target: { type: 'string', enum: LOUDNESS_TARGETS.map((target) => target.value) } }, required: ['clipId'], additionalProperties: false },
    run: async (args, env) => {
      const clip = findClip(env.getState(), args.clipId);
      if (!isMediaClip(clip) || clip.kind === 'image') {
        throw new ToolError('normalize_audio works on video and audio clips.');
      }
      return { ok: true, message: await env.normalize(clip.id, String(args.target ?? '-14')) };
    },
  },
  {
    name: 'set_project',
    title: 'Configurar el proyecto',
    description: 'Changes the project name, frame format (16:9, 9:16 vertical, 1:1, 4:5 feed) or frames per second.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, format: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'] }, fps: { type: 'integer', minimum: 24, maximum: 60 } }, additionalProperties: false },
    run: (args, env) => {
      if (args.fps !== undefined && !PROJECT_FPS_OPTIONS.includes(args.fps as never)) {
        throw new ToolError(`fps must be one of ${PROJECT_FPS_OPTIONS.join(', ')}.`);
      }
      env.setProject({ name: args.name as string | undefined, format: args.format as StudioFormat | undefined, fps: args.fps as number | undefined });
      return { ok: true, message: 'Project settings updated.' };
    },
  },
  {
    name: 'seek',
    title: 'Mover el cabezal',
    description: 'Moves the playhead (the frame shown in the preview).',
    inputSchema: { type: 'object', properties: { time: time('Timeline time.') }, required: ['time'], additionalProperties: false },
    readOnly: true,
    run: (args, env) => {
      const state = env.getState();
      const at = Math.min(seconds(args.time, state.fps, 'time'), state.duration);
      env.seek(at);
      return { ok: true, message: `Playhead at ${formatTimecode(at, state.fps)}.` };
    },
  },
  {
    name: 'playback',
    title: 'Reproducir o pausar',
    description: 'Starts or pauses preview playback.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['play', 'pause'] } }, required: ['action'], additionalProperties: false },
    readOnly: true,
    run: (args, env) => {
      if (args.action === 'play') {
        env.play();
      } else {
        env.pause();
      }
      return { ok: true, message: args.action === 'play' ? 'Playing.' : 'Paused.' };
    },
  },
  {
    name: 'undo',
    title: 'Deshacer',
    description: 'Undoes the last change (agent or manual).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: (_args, env) => (env.undo() ? { ok: true, message: 'Undone.' } : { ok: false, message: 'Nothing to undo.' }),
  },
  {
    name: 'redo',
    title: 'Rehacer',
    description: 'Redoes the last undone change.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: (_args, env) => (env.redo() ? { ok: true, message: 'Redone.' } : { ok: false, message: 'Nothing to redo.' }),
  },
  {
    name: 'save_project',
    title: 'Guardar el proyecto',
    description: 'Saves the project in this browser (with its media), optionally under a new name.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, additionalProperties: false },
    run: async (args, env) => ({ ok: true, message: await env.saveProject(args.name as string | undefined) }),
  },
  {
    name: 'list_sequences',
    title: 'Ver secuencias',
    description:
      'Lists the sequences (separate timelines) of the project: id, name, format, length, clips and which one is open. Every other tool, export_video included, works on the open sequence only.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    readOnly: true,
    run: (_args, env) => {
      const state = env.getState();
      const sequences = state.sequences ?? [{ id: 'seq-main', name: state.name, active: true, format: state.format, duration: state.duration, clips: state.clips.length }];
      return { ok: true, message: `${sequences.length} sequence(s); open: "${sequences.find((sequence) => sequence.active)?.name}".`, data: { sequences } };
    },
  },
  {
    name: 'create_sequence',
    title: 'Crear secuencia',
    description:
      'Makes a new sequence in the project and opens it. from "current" (default) copies the open sequence with its clips, effects, captions and mix; from "empty" starts a blank timeline. Pass format to make, for example, the 9:16 Shorts cut of a 16:9 video: main-track video fills the new frame, then reposition titles or use auto_zoom. Sequences are not undo steps: delete_sequence removes one.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Up to 60 characters. Default: from the open sequence.' },
        from: { type: 'string', enum: ['current', 'empty'] },
        format: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'] },
      },
      additionalProperties: false,
    },
    run: (args, env) => {
      const created = env.sequences.create({ name: typeof args.name === 'string' ? args.name : undefined, from: args.from === 'empty' ? 'empty' : 'current', format: args.format as StudioFormat | undefined });
      if (!created) {
        throw new ToolError('No more sequences fit in this project (limit reached).');
      }
      return { ok: true, message: `Sequence "${created.name}" (${created.format}, ${created.clips} clips) created and open.`, data: created };
    },
  },
  {
    name: 'open_sequence',
    title: 'Abrir secuencia',
    description: 'Opens another sequence of the project (by id or name). Its timeline, format and undo history come back; the one that was open is kept as it was.',
    inputSchema: { type: 'object', properties: { sequence: { type: 'string', description: 'Id or name from list_sequences.' } }, required: ['sequence'], additionalProperties: false },
    run: (args, env) => {
      const opened = env.sequences.open(String(args.sequence));
      if (!opened) {
        throw new ToolError(`No sequence "${String(args.sequence)}": call list_sequences.`);
      }
      return { ok: true, message: `Sequence "${opened.name}" open (${opened.format}, ${opened.clips} clips).`, data: opened };
    },
  },
  {
    name: 'rename_sequence',
    title: 'Renombrar secuencia',
    description: 'Renames a sequence (the open one if sequence is not given).',
    inputSchema: {
      type: 'object',
      properties: { sequence: { type: 'string', description: 'Id or name. Default: the open sequence.' }, name: { type: 'string', description: 'Up to 60 characters.' } },
      required: ['name'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const ref = typeof args.sequence === 'string' ? args.sequence : (state.sequences?.find((sequence) => sequence.active)?.id ?? 'seq-main');
      const renamed = env.sequences.rename(ref, String(args.name));
      if (!renamed) {
        throw new ToolError(`No sequence "${ref}": call list_sequences.`);
      }
      return { ok: true, message: `Sequence renamed to "${renamed.name}".`, data: renamed };
    },
  },
  {
    name: 'delete_sequence',
    title: 'Eliminar secuencia',
    description: 'Deletes a sequence and its timeline (media stays in the library). The last sequence cannot be deleted; if the open one is deleted, the next one opens. Not undoable.',
    inputSchema: { type: 'object', properties: { sequence: { type: 'string', description: 'Id or name from list_sequences.' } }, required: ['sequence'], additionalProperties: false },
    run: (args, env) => {
      const sequences = env.getState().sequences ?? [];
      if (sequences.length <= 1) {
        throw new ToolError('The project has a single sequence: it cannot be deleted.');
      }
      const target = sequences.find((sequence) => sequence.id === args.sequence) ?? sequences.find((sequence) => sequence.name.toLowerCase() === String(args.sequence).trim().toLowerCase());
      if (!target || !env.sequences.remove(target.id)) {
        throw new ToolError(`No sequence "${String(args.sequence)}": call list_sequences.`);
      }
      return { ok: true, message: `Sequence "${target.name}" deleted.` };
    },
  },
  {
    name: 'set_proxies',
    title: 'Proxies de vista previa',
    description:
      'Turns preview proxies on or off. With proxies on, heavy videos (4K, 1440p, 1080p at more than 40 fps) get a light 720p copy made in the browser, so the preview plays and scrubs smoothly; export always uses the original files. It is a view setting: it does not change the project and has no undo step.',
    inputSchema: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'], additionalProperties: false },
    run: (args, env) => {
      const status = env.setProxies(Boolean(args.enabled));
      return {
        ok: true,
        message: status.enabled
          ? `Proxies on: ${status.ready} ready, ${status.pending} in progress${status.failed ? `, ${status.failed} could not be made in this browser` : ''}.`
          : 'Proxies off: the preview plays the original files.',
        data: status,
      };
    },
  },
  {
    name: 'export_timeline',
    title: 'Exportar la timeline para otro editor',
    description:
      'Downloads the timeline for DaVinci Resolve, Final Cut Pro or Premiere: "fcpxml" (all tracks, trims, speed, volume, titles) or "edl" (CMX 3600, main video track only). Media is referenced by file name next to the file; with media: true each source file is downloaded too, under that name, so the other program can relink. Motion graphics, adjustment layers, effects and keyframes are not carried over: export the video for those.',
    inputSchema: {
      type: 'object',
      properties: { format: { type: 'string', enum: ['fcpxml', 'edl'] }, media: { type: 'boolean', description: 'Also download the media files. Default false.' } },
      required: ['format'],
      additionalProperties: false,
    },
    run: (args, env) => {
      const state = env.getState();
      const { width, height } = formatDimensions(state.format);
      const project = { name: state.name, fps: state.fps, width, height, clips: state.clips, tracks: state.tracks };
      const result = args.format === 'edl' ? toEdl(project) : toFcpxml(project);
      if (result.media.length === 0) {
        throw new ToolError(args.format === 'edl' ? 'There are no video or image clips on the main video track.' : 'There are no media clips to export.');
      }
      const safe = (state.name || 'studio-recorder').trim().replace(/[^a-z0-9-_ ]/gi, '').replace(/\s+/g, '-').toLowerCase() || 'studio-recorder';
      const fileName = `${safe}.${args.format}`;
      env.download(fileName, result.content, args.format === 'edl' ? 'text/plain' : 'application/xml');
      let downloaded = 0;
      if (args.media) {
        for (const entry of result.media) {
          if (entry.clip.blob) {
            env.download(entry.fileName, entry.clip.blob);
            downloaded += 1;
          }
        }
      }
      const notes = [
        result.skipped.generated ? `${result.skipped.generated} generated clip(s) (motion graphics, adjustment layers) skipped` : '',
        result.skipped.reversed ? `${result.skipped.reversed} reversed clip(s) skipped` : '',
        result.skipped.offMainTrack ? `${result.skipped.offMainTrack} clip(s) off the main video track not in the EDL` : '',
      ].filter(Boolean);
      return {
        ok: true,
        message: `${fileName} downloaded with ${result.media.length} media file reference(s)${downloaded ? `; ${downloaded} media file(s) downloaded` : ''}.${notes.length ? ` ${notes.join('; ')}.` : ''}`,
        data: { fileName, media: result.media.map((entry) => entry.fileName), skipped: result.skipped },
      };
    },
  },
  {
    name: 'export_video',
    title: 'Exportar el video',
    description: 'Renders the timeline (or start..end) to a video file and downloads it. Faster than real time in Chrome/Edge. Resolves when the file is ready.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['mp4', 'webm'] },
        resolution: { type: 'integer', minimum: 720, maximum: 2160, description: '720, 1080 or 2160 (4K). Default 1080.' },
        fps: { type: 'integer', minimum: 24, maximum: 60, description: '24, 30 or 60. Default: project fps.' },
        start: time('Optional range start.'),
        end: time('Optional range end.'),
      },
      additionalProperties: false,
    },
    run: async (args, env) => {
      const state = env.getState();
      if (state.clips.length === 0) {
        throw new ToolError('The timeline is empty.');
      }
      const resolution = Number(args.resolution ?? 1080);
      if (![720, 1080, 2160].includes(resolution)) {
        throw new ToolError('resolution must be 720, 1080 or 2160.');
      }
      const fps = Number(args.fps ?? (state.fps >= 50 ? 60 : state.fps <= 25 ? 24 : 30));
      if (![24, 30, 60].includes(fps)) {
        throw new ToolError('fps must be 24, 30 or 60.');
      }
      const result = await env.exportVideo({
        format: (args.format as 'mp4' | 'webm') ?? 'mp4',
        resolution: resolution as 720 | 1080 | 2160,
        fps: fps as 24 | 30 | 60,
        start: args.start === undefined ? undefined : seconds(args.start, state.fps, 'start'),
        end: args.end === undefined ? undefined : seconds(args.end, state.fps, 'end'),
      });
      return { ok: true, message: `Exported ${result.fileName} (${(result.sizeBytes / 1_048_576).toFixed(1)} MB in ${result.seconds.toFixed(1)} s). The browser downloaded it.`, data: result };
    },
  },
];

export function findTool(name: string) {
  return AGENT_TOOLS.find((tool) => tool.name === name) ?? null;
}

/** Validates and runs one tool call. Never throws: errors come back as { ok: false }. */
export async function runTool(name: string, args: unknown, env: AgentEnv): Promise<AgentResult> {
  const tool = findTool(name);
  if (!tool) {
    return { ok: false, message: `Unknown tool "${name}". Tools: ${AGENT_TOOLS.map((entry) => entry.name).join(', ')}.` };
  }
  try {
    validateArgs(tool.inputSchema, args);
    return await tool.run((args ?? {}) as Record<string, unknown>, env);
  } catch (error) {
    if (error instanceof ToolError || error instanceof ArgumentError) {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: `${name} failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}
