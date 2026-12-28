import { t } from '../../../../i18n';
/**
 * Speech transcripts: words with times, how they map to the timeline, how they become captions
 * and which ones are fillers ("eh", "este"...). Pure functions; transcription itself runs in
 * core/speech.
 */
import { clamp, clipDuration, clipSpeed } from '../timeline/timeline-utils';
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import type { ClipTranscript, EditorClip, EditorTrackDefinition, TranscriptWord } from '../../types';
import { TEXT_ANIMATION_STYLES } from '../motion/motion';
import { DEFAULT_KEYWORD_COLOR, keywordKey, keywordKeys, pickKeywords } from './keywords';
import { CAPTION_STYLE } from '../look/presets';
import { CAPTION_LINES } from '../timeline/format';

/** A transcript word placed on the timeline. */
export interface TimelineWord {
  clipId: string;
  /** Index in the clip's transcript. */
  index: number;
  text: string;
  start: number;
  end: number;
}

export interface CaptionGroup {
  text: string;
  start: number;
  end: number;
  words: TimelineWord[];
}

/**
 * Words of a clip's transcript on the timeline (times are source media seconds, so cuts and
 * trims keep them right). Words outside the trimmed part are dropped; reversed clips have none.
 */
export function clipWordsOnTimeline(clip: EditorClip): TimelineWord[] {
  const words = clip.transcript?.words;
  if (!words?.length || clip.reversed) {
    return [];
  }
  const speed = clipSpeed(clip);
  const length = clipDuration(clip);
  const result: TimelineWord[] = [];
  words.forEach((word, index) => {
    if (word.end <= clip.trimStart + 1e-3 || word.start >= clip.trimEnd - 1e-3) {
      return;
    }
    const start = clip.startTime + clamp((word.start - clip.trimStart) / speed, 0, length);
    const end = clip.startTime + clamp((word.end - clip.trimStart) / speed, 0, length);
    if (end - start > 1e-3) {
      result.push({ clipId: clip.id, index, text: word.text, start, end });
    }
  });
  return result;
}

/** Every transcribed word on the timeline, in time order. */
export function timelineWords(clips: EditorClip[]) {
  return clips.flatMap(clipWordsOnTimeline).sort((a, b) => a.start - b.start || a.index - b.index);
}

export interface CaptionOptions {
  /** Most characters per caption. */
  maxChars?: number;
  /** Longest caption, seconds. */
  maxDuration?: number;
  /** A silence longer than this starts a new caption, seconds. */
  maxGap?: number;
}

/**
 * Groups words into captions: a new caption after sentence punctuation, a pause, or when the
 * current one gets too long. Captions never overlap.
 */
export function groupCaptions(words: TimelineWord[], options: CaptionOptions = {}): CaptionGroup[] {
  const maxChars = options.maxChars ?? 42;
  const maxDuration = options.maxDuration ?? 3.2;
  const maxGap = options.maxGap ?? 0.6;
  const groups: CaptionGroup[] = [];
  let current: TimelineWord[] = [];
  const flush = () => {
    if (current.length > 0) {
      groups.push({ text: current.map((word) => word.text).join(' '), start: current[0].start, end: current[current.length - 1].end, words: current });
      current = [];
    }
  };
  for (const word of words) {
    const previous = current[current.length - 1];
    if (previous) {
      const text = `${current.map((entry) => entry.text).join(' ')} ${word.text}`;
      const tooLong = text.length > maxChars || word.end - current[0].start > maxDuration;
      const pause = word.start - previous.end > maxGap;
      const sentenceEnd = /[.!?…]$/.test(previous.text);
      const clauseEnd = /[,;:]$/.test(previous.text) && text.length > maxChars * 0.6;
      if (tooLong || pause || sentenceEnd || clauseEnd) {
        flush();
      }
    }
    current.push(word);
  }
  flush();
  // Hold each caption until the next one (short gaps only) so it does not flicker.
  return groups.map((group, index) => {
    const next = groups[index + 1];
    const end = next && next.start - group.end < 0.4 ? next.start : group.end;
    return { ...group, end: Math.max(end, group.start + 0.3) };
  });
}

/** Spanish and English hesitation words. "este" and "bueno" only count alone in a pause. */
const FILLERS = new Set(['eh', 'ehh', 'ehhh', 'em', 'emm', 'ehm', 'mm', 'mmm', 'hmm', 'ah', 'ahh', 'uh', 'um', 'umm', 'er', 'erm']);
const SOFT_FILLERS = new Set(['este', 'bueno', 'like', 'pues']);

export function normalizeWord(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}' ]/gu, '')
    .trim();
}

/**
 * Filler words to suggest removing. Hesitations always count; soft ones ("este", "bueno")
 * only when surrounded by pauses, which is how they sound when used as fillers.
 */
export function findFillers(words: TimelineWord[], pause = 0.25) {
  return words.filter((word, index) => {
    const normalized = normalizeWord(word.text);
    if (FILLERS.has(normalized)) {
      return true;
    }
    if (!SOFT_FILLERS.has(normalized)) {
      return false;
    }
    const before = words[index - 1];
    const after = words[index + 1];
    const pausedBefore = !before || word.start - before.end >= pause;
    const pausedAfter = !after || after.start - word.end >= pause || /[,.]$/.test(word.text);
    return pausedBefore && pausedAfter;
  });
}

/**
 * Timeline ranges that cover the given words, merged when they touch. Each range is widened a
 * little into the surrounding silence so cuts do not clip the next syllable.
 */
export function wordRanges(words: TimelineWord[], all: TimelineWord[], pad = 0.04) {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const ranges: Array<{ start: number; end: number }> = [];
  for (const word of sorted) {
    const position = all.findIndex((entry) => entry.clipId === word.clipId && entry.index === word.index);
    const previous = position > 0 ? all[position - 1] : null;
    const next = position >= 0 ? all[position + 1] : null;
    const start = Math.max(previous ? (previous.end + word.start) / 2 : word.start - pad, word.start - pad);
    const end = Math.min(next ? (word.end + next.start) / 2 : word.end + pad, word.end + pad);
    const last = ranges[ranges.length - 1];
    if (last && start <= last.end + 0.05) {
      last.end = Math.max(last.end, end);
    } else {
      ranges.push({ start: Math.max(0, start), end });
    }
  }
  return ranges;
}

/** Cleans what Whisper returns: trims spaces, drops empty and bracketed noise tags. */
export function cleanWhisperWords(chunks: Array<{ text: string; timestamp: [number, number | null] }>, offset = 0): TranscriptWord[] {
  const words: TranscriptWord[] = [];
  for (const chunk of chunks) {
    const text = chunk.text.trim();
    if (!text || /^[[(].*[\])]$/.test(text)) {
      continue;
    }
    const start = (chunk.timestamp[0] ?? 0) + offset;
    const end = (chunk.timestamp[1] ?? chunk.timestamp[0] + 0.3) + offset;
    words.push({ text, start, end: Math.max(end, start + 0.05) });
  }
  return words;
}

// ----- auto captions -----

export type CaptionLook = 'plain' | 'karaoke' | 'word-pop';

export const CAPTION_LOOKS: Array<{ id: CaptionLook; label: string; hint: string }> = [
  { id: 'plain', label: t('Clasico'), hint: t('Frase completa sobre una caja oscura, abajo') },
  { id: 'karaoke', label: t('Karaoke'), hint: t('Letras grandes y una caja de color que sigue la palabra que se dice') },
  { id: 'word-pop', label: t('Palabra por palabra'), hint: t('Cada palabra aparece cuando se dice, estilo reel') },
];

/** Where captions sit: the default for the format, or top (clear of illustrated scenes, as in explainer shorts). */
export type CaptionPosition = 'top' | 'middle' | 'bottom';

/**
 * Where captions go. Vertical video: top captions hang from the line under the account row and
 * bottom ones stand on the line over the description (a second line grows away from the zone);
 * lower than the top band they are narrower and a bit to the left, clear of the app buttons.
 */
export function captionPlacement(format: StudioFormat, position?: CaptionPosition) {
  const portrait = format === '9:16';
  const feed = format === '1:1' || format === '4:5';
  const usual = portrait ? 0.6 : format === '4:5' ? 0.78 : feed ? 0.8 : 0.86;
  const y = position === 'top' ? (portrait ? CAPTION_LINES.top : 0.12) : position === 'middle' ? 0.5 : position === 'bottom' ? (portrait ? CAPTION_LINES.bottom : usual) : usual;
  const anchorY = portrait && position === 'top' ? -0.5 : portrait && position === 'bottom' ? 0.5 : 0;
  const besideButtons = portrait && position !== 'top';
  return { x: besideButtons ? 0.47 : 0.5, y, anchorY, maxWidth: besideButtons ? 0.7 : portrait ? 0.84 : 0.7 };
}

/** Caption clip look for a style and format. */
export function captionLookPatch(look: CaptionLook, format: StudioFormat, position?: CaptionPosition): Partial<EditorClip> {
  const portrait = format === '9:16';
  const feed = format === '1:1' || format === '4:5';
  const place = captionPlacement(format, position);
  const at = { x: place.x, y: place.y, ...(place.anchorY ? { anchorY: place.anchorY } : {}) };
  // Font sizes are pixels at the format's base width (1280, 720 or 1080): the square needs more.
  if (look === 'plain') {
    return { ...CAPTION_STYLE, ...at, ...(portrait ? { textStyle: { ...CAPTION_STYLE.textStyle, maxWidth: place.maxWidth - 0.04 } } : {}), fontSize: feed ? 44 : 34, textAnimation: undefined };
  }
  const reel = {
    ...CAPTION_STYLE,
    ...at,
    fontSize: portrait ? 46 : feed ? 58 : 40,
    background: 'transparent',
    color: '#ffffff',
    textStyle: { fontWeight: 800, box: false, maxWidth: place.maxWidth, strokeColor: '#000000', strokeWidth: 0.12, shadow: true },
  } satisfies Partial<EditorClip>;
  const style = TEXT_ANIMATION_STYLES.find((entry) => entry.id === look);
  // Karaoke shows the whole line from the start; only the highlight follows the voice.
  const animation = style ? { ...style.animation, ...(look === 'karaoke' ? { in: 'none' as const, out: 'none' as const } : {}) } : undefined;
  return { ...reel, textAnimation: animation };
}

/** Key words to mark in captions: given words, and/or one picked per caption (auto). */
export interface CaptionKeywords {
  words?: string[];
  auto?: boolean;
  color?: string;
}

/**
 * The textAnimation of a caption with its key words: only the ones in its own text.
 * Nothing changes when none of them is in the text.
 */
export function withKeywords(clip: Partial<EditorClip>, text: string, options?: CaptionKeywords): Partial<EditorClip> {
  if (!options || (!options.auto && !options.words?.length)) {
    return {};
  }
  const own = new Set(text.split(/\s+/).map(keywordKey).filter(Boolean));
  const given = [...keywordKeys(options.words)].filter((key) => own.has(key));
  const picked = given.length > 0 || !options.auto ? given : pickKeywords([text]);
  if (picked.length === 0) {
    return {};
  }
  return { textAnimation: { ...clip.textAnimation, keywords: picked, keywordColor: options.color ?? clip.textAnimation?.keywordColor ?? DEFAULT_KEYWORD_COLOR } };
}

/** Max characters per caption for a look: word-by-word captions are short and punchy. */
export function captionMaxChars(look: CaptionLook, format: StudioFormat) {
  if (look === 'plain') {
    return format === '9:16' ? 34 : 42;
  }
  return format === '9:16' ? 22 : 30;
}

/**
 * Caption clips for grouped words. Each clip keeps its word timings (seconds from the clip start)
 * so kinetic styles show each word when it is said.
 */
export function buildCaptionClips(
  groups: CaptionGroup[],
  look: CaptionLook,
  format: StudioFormat,
  trackId: string,
  makeId: () => string,
  fps = 30,
  position?: CaptionPosition,
  keywords?: CaptionKeywords,
): EditorClip[] {
  const patch = captionLookPatch(look, format, position);
  const frame = 1 / fps;
  const snap = (value: number) => Math.round(value * fps) / fps;
  const clips: EditorClip[] = [];
  groups.forEach((group, index) => {
    const start = Math.max(0, snap(group.start));
    const nextStart = groups[index + 1] ? snap(groups[index + 1].start) : Infinity;
    const end = Math.min(Math.max(snap(group.end), start + Math.max(frame, 0.3)), nextStart);
    const length = end - start;
    if (length < frame) {
      return;
    }
    clips.push({
      ...(patch as EditorClip),
      id: makeId(),
      name: `Sub: ${group.text.slice(0, 18)}`,
      kind: 'text',
      trackId,
      startTime: start,
      trimStart: 0,
      trimEnd: length,
      duration: length,
      volume: 1,
      muted: false,
      scale: 1,
      opacity: 1,
      rotation: 0,
      text: group.text,
      caption: true,
      ...withKeywords(patch, group.text, keywords),
      words: group.words.map((word) => ({ text: word.text, start: Math.max(0, word.start - start), end: Math.max(0, Math.min(length, word.end - start)) })),
    });
  });
  return clips;
}

/** Plain text of the words, a line per caption-sized group (for the agent and copy). */
export function transcriptText(words: TimelineWord[]) {
  return groupCaptions(words, { maxChars: 80, maxDuration: 8, maxGap: 1 })
    .map((group) => group.text)
    .join('\n');
}

/** Auto captions are the caption clips that carry word timings. */
export function isAutoCaption(clip: EditorClip) {
  return clip.kind === 'text' && Boolean(clip.caption) && Boolean(clip.words?.length);
}

/**
 * Overlay track where captions between two times fit: the preferred track (where the previous
 * auto captions were) if free, else a free "Subtitulos" track. Null when a new track is needed.
 */
export function freeCaptionTrack(tracks: EditorTrackDefinition[], clips: EditorClip[], start: number, end: number, lockedTrackIds: string[] = [], preferred?: string) {
  const busy = (track: EditorTrackDefinition) => clips.some((clip) => clip.trackId === track.id && clip.startTime < end - 1e-6 && clip.startTime + clipDuration(clip) > start + 1e-6);
  const free = (track: EditorTrackDefinition) => track.kind === 'overlay' && !lockedTrackIds.includes(track.id) && !busy(track);
  // Only tracks above everything showing at that time (tracks are listed top first).
  const onTop: EditorTrackDefinition[] = [];
  for (const track of tracks) {
    if (track.kind !== 'overlay') {
      continue;
    }
    if (busy(track)) {
      break;
    }
    onTop.push(track);
  }
  const previous = onTop.find((track) => track.id === preferred);
  if (previous && free(previous)) {
    return previous.id;
  }
  return onTop.find((track) => track.label.startsWith('Subtitulos') && free(track))?.id ?? null;
}

/** Words of all transcribed clips, grouped into captions for a look. */
export function captionGroupsFor(clips: EditorClip[], look: CaptionLook, format: StudioFormat, maxChars?: number) {
  return groupCaptions(timelineWords(clips), { maxChars: maxChars ?? captionMaxChars(look, format), maxDuration: look === 'plain' ? 3.2 : 2.2 });
}

/** Transcript limited to a media range (with a little margin), to store it on one clip. */
export function transcriptForClip(clip: EditorClip, transcript: ClipTranscript): ClipTranscript {
  const from = clip.trimStart - 0.5;
  const to = clip.trimEnd + 0.5;
  return { ...transcript, words: transcript.words.filter((word) => word.end > from && word.start < to) };
}
