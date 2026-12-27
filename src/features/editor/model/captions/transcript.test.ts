import { describe, expect, it } from 'vitest';
import { activeTimedWord, unitStateAt } from '../motion/motion';
import { removeRanges } from '../timeline/range';
import {
  buildCaptionClips,
  captionLookPatch,
  cleanWhisperWords,
  clipWordsOnTimeline,
  findFillers,
  freeCaptionTrack,
  groupCaptions,
  isAutoCaption,
  timelineWords,
  transcriptForClip,
  wordRanges,
  type TimelineWord,
} from './transcript';
import { clipEnd } from '../timeline/timeline-utils';
import type { EditorClip, TranscriptWord } from '../../types';

function clip(id: string, startTime: number, trimStart: number, trimEnd: number, extra: Partial<EditorClip> = {}): EditorClip {
  return { id, name: id, kind: 'video', trackId: 'v1', startTime, trimStart, trimEnd, duration: 60, volume: 1, muted: false, ...extra };
}

/** Words of a sentence, 0.4 s each with 0.1 s gaps, from a start time. */
function say(text: string, start = 0, step = 0.5): TranscriptWord[] {
  return text.split(' ').map((word, index) => ({ text: word, start: start + index * step, end: start + index * step + 0.4 }));
}

const tw = (words: TranscriptWord[], clipId = 'a'): TimelineWord[] => words.map((word, index) => ({ clipId, index, ...word }));

let counter = 0;
const makeId = () => `n${(counter += 1)}`;

describe('transcript on the timeline', () => {
  it('maps media times through trim, position and speed', () => {
    const transcript = { model: 'whisper-base', words: say('uno dos tres cuatro cinco') };
    // Media 1..2.5 s, at timeline 10 s, double speed.
    const words = clipWordsOnTimeline(clip('a', 10, 1, 2.5, { transcript, speed: 2 }));
    expect(words.map((word) => word.text)).toEqual(['tres', 'cuatro', 'cinco']);
    expect(words[0].start).toBeCloseTo(10);
    expect(words[1].start).toBeCloseTo(10.25);
    expect(words[2].end).toBeLessThanOrEqual(10.75 + 1e-9);
  });

  it('skips reversed clips and sorts words of several clips', () => {
    const transcript = { model: 'm', words: say('hola mundo') };
    expect(clipWordsOnTimeline(clip('r', 0, 0, 2, { transcript, reversed: true }))).toEqual([]);
    const words = timelineWords([clip('b', 5, 0, 2, { transcript }), clip('a', 0, 0, 2, { transcript })]);
    expect(words.map((word) => `${word.clipId}${word.text}`)).toEqual(['ahola', 'amundo', 'bhola', 'bmundo']);
  });

  it('keeps only the words of a clip range when storing it', () => {
    const transcript = { model: 'm', words: say('a b c d e f g h') };
    expect(transcriptForClip(clip('a', 0, 2, 3), transcript).words.map((word) => word.text)).toEqual(['d', 'e', 'f', 'g']);
  });
});

describe('caption grouping', () => {
  it('splits at sentence ends, pauses and length, without overlaps', () => {
    const words = tw([...say('Hola a todos. Hoy vamos', 0), ...say('a ver algo nuevo', 4)]);
    const groups = groupCaptions(words, { maxChars: 42 });
    expect(groups.map((group) => group.text)).toEqual(['Hola a todos.', 'Hoy vamos', 'a ver algo nuevo']);
    groups.slice(1).forEach((group, index) => expect(group.start).toBeGreaterThanOrEqual(groups[index].end - 1e-9));
  });

  it('holds a caption until the next one when the gap is short', () => {
    const groups = groupCaptions(tw(say('uno dos. tres cuatro')), { maxChars: 42 });
    expect(groups[0].end).toBeCloseTo(groups[1].start);
  });

  it('respects the character limit', () => {
    const groups = groupCaptions(tw(say('palabra '.repeat(20).trim())), { maxChars: 20, maxDuration: 100 });
    groups.forEach((group) => expect(group.text.length).toBeLessThanOrEqual(20));
  });
});

describe('fillers and word ranges', () => {
  it('finds hesitations always and soft fillers only between pauses', () => {
    const words = tw([
      { text: 'eh', start: 0, end: 0.3 },
      { text: 'este', start: 0.9, end: 1.2 },
      { text: 'video', start: 1.6, end: 2 },
      { text: 'es', start: 2.05, end: 2.2 },
      { text: 'este', start: 2.25, end: 2.5 },
      { text: 'Em,', start: 3, end: 3.3 },
    ]);
    expect(findFillers(words).map((word) => word.index)).toEqual([0, 1, 5]);
  });

  it('cuts in the middle of the silence around words and merges neighbors', () => {
    const all = tw([
      { text: 'a', start: 0, end: 1 },
      { text: 'b', start: 1.2, end: 1.6 },
      { text: 'c', start: 1.62, end: 2 },
      { text: 'd', start: 3, end: 3.5 },
    ]);
    const ranges = wordRanges([all[1], all[2]], all);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].start).toBeCloseTo(1.16);
    expect(ranges[0].end).toBeCloseTo(2.04);
  });

  it('cleans Whisper chunks', () => {
    const words = cleanWhisperWords(
      [
        { text: ' Hola', timestamp: [0, 0.4] },
        { text: ' [Música]', timestamp: [0.4, 1] },
        { text: ' mundo', timestamp: [1, null] },
      ],
      10,
    );
    expect(words).toEqual([
      { text: 'Hola', start: 10, end: 10.4 },
      { text: 'mundo', start: 11, end: 11.3 },
    ]);
  });
});

describe('auto caption clips', () => {
  it('builds caption clips with word times from their own start', () => {
    const groups = groupCaptions(tw(say('Hola a todos. Bienvenidos al canal', 1)));
    const clips = buildCaptionClips(groups, 'karaoke', '9:16', 'sub', makeId, 30);
    expect(clips).toHaveLength(2);
    expect(clips.every(isAutoCaption)).toBe(true);
    expect(clips[0].words?.[0].start).toBeCloseTo(0);
    expect(clips[0].words).toHaveLength(3);
    expect(clips[0].textAnimation?.highlight).toBe('box');
    expect(clips[0].textAnimation?.in).toBe('none');
    expect(clips[0].y).toBeCloseTo(0.6);
    expect(clipEnd(clips[0])).toBeLessThanOrEqual(clips[1].startTime + 1e-9);
  });

  it('plain captions have no animation and sit low in landscape', () => {
    const patch = captionLookPatch('plain', '16:9');
    expect(patch.textAnimation).toBeUndefined();
    expect(patch.y).toBeGreaterThan(0.8);
  });

  it('reuses the previous caption track, else a free Subtitulos track', () => {
    const tracks = [
      { id: 'o1', label: 'Overlay', kind: 'overlay' as const },
      { id: 's1', label: 'Subtitulos', kind: 'overlay' as const },
    ];
    const busy = [clip('x', 0, 0, 10, { trackId: 's1', kind: 'text' })];
    expect(freeCaptionTrack(tracks, [], 0, 5, [], 'o1')).toBe('o1');
    expect(freeCaptionTrack(tracks, [], 0, 5)).toBe('s1');
    expect(freeCaptionTrack(tracks, busy, 0, 5)).toBeNull();
    expect(freeCaptionTrack(tracks, [], 0, 5, ['s1'])).toBeNull();
  });

  it('keeps spoken words on screen until the caption ends', () => {
    const animation = { in: 'pop' as const, out: 'fade' as const, unit: 'word' as const, stagger: 0.12, duration: 0.35 };
    // Caption of 2 s whose last word is said at 1.7 s: the first word stays until the end.
    expect(unitStateAt(animation, 0, 4, 1.6, 2, 0).alpha).toBeCloseTo(1);
    expect(unitStateAt(animation, 3, 4, 1.6, 2, 1.7).alpha).toBe(0);
    expect(unitStateAt(animation, 0, 4, 1.99, 2, 0).alpha).toBeLessThan(0.1);
  });

  it('marks the word being said from its own time', () => {
    const times = [{ start: 0 }, { start: 0.5 }, { start: 1.4 }];
    expect(activeTimedWord(times, 0.2)).toBe(0);
    expect(activeTimedWord(times, 1)).toBe(1);
    expect(activeTimedWord(times, 2)).toBe(2);
  });
});

describe('removing several ranges', () => {
  it('cuts from last to first and closes the gaps', () => {
    const clips = [clip('a', 0, 0, 10, { duration: 10 }), clip('m', 0, 0, 10, { trackId: 'a1', kind: 'audio', duration: 10 })];
    const result = removeRanges(clips, [{ start: 1, end: 2 }, { start: 5, end: 6 }, { start: 5.5, end: 6.5 }], new Set(['v1', 'a1']), makeId, 30)!;
    expect(result.count).toBe(2);
    expect(result.removed).toBeCloseTo(2.5);
    const video = result.clips.filter((entry) => entry.trackId === 'v1');
    expect(video.reduce((max, entry) => Math.max(max, clipEnd(entry)), 0)).toBeCloseTo(7.5);
    expect(result.clips.filter((entry) => entry.trackId === 'a1').reduce((max, entry) => Math.max(max, clipEnd(entry)), 0)).toBeCloseTo(7.5);
  });

  it('keeps transcript words in sync after a cut', () => {
    const transcript = { model: 'm', words: say('uno dos tres cuatro') };
    const all = timelineWords([clip('a', 0, 0, 2, { transcript, duration: 2 })]);
    const result = removeRanges([clip('a', 0, 0, 2, { transcript, duration: 2 })], wordRanges([all[1]], all), new Set(['v1']), makeId, 30)!;
    expect(timelineWords(result.clips).map((word) => word.text)).toEqual(['uno', 'tres', 'cuatro']);
  });
});

describe('cutting words under auto captions', () => {
  it('drops caption slivers instead of refusing the cut', () => {
    const text = 'Hola a todos. Eh bienvenidos al canal. Hoy vamos a probar los subtitulos'.split(' ');
    const words = text.map((word, index) => ({ text: word, start: 0.3 + index * 0.37, end: 0.6 + index * 0.37 }));
    const audio = clip('a', 0, 0, 7, { kind: 'audio', trackId: 'a1', transcript: { model: 'm', words } });
    const captions = buildCaptionClips(groupCaptions(timelineWords([audio]), { maxChars: 30 }), 'karaoke', '16:9', 'sub', makeId, 30);
    const all = timelineWords([audio]);
    const result = removeRanges([audio, ...captions], wordRanges(all.filter((word) => word.text === 'canal.'), all), new Set(['a1', 'sub']), makeId, 30);
    expect(result).not.toBeNull();
    expect(timelineWords(result!.clips).map((word) => word.text)).not.toContain('canal.');
  });
});

describe('feed formats', () => {
  it('sizes 4:5 captions like the square feed and keeps them inside the frame', () => {
    const square = captionLookPatch('word-pop', '1:1');
    const feed = captionLookPatch('word-pop', '4:5');
    expect(feed.fontSize).toBe(square.fontSize);
    expect(feed.y).toBeGreaterThan(0.6);
    expect(feed.y).toBeLessThan(0.85);
  });
});
