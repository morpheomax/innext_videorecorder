import { describe, expect, it } from 'vitest';
import type { EditorClip } from '../../types';
import { retimeSpan } from './retime';
import { clipEnd } from './timeline-utils';

function clip(id: string, kind: EditorClip['kind'], start: number, length: number, extra: Partial<EditorClip> = {}): EditorClip {
  return { id, name: id, kind, trackId: kind === 'audio' ? 'audio-3' : kind === 'video' ? 'video-1' : 'overlay-1', startTime: start, trimStart: 0, trimEnd: length, duration: length, volume: 1, muted: false, ...extra };
}

describe('retimeSpan', () => {
  // Beat 1: 0..2, beat 2: 2..5 (being re-recorded, 3 s -> 4 s), beat 3: 5..7.
  const clips = [
    clip('voice1', 'audio', 0, 2),
    clip('video2', 'video', 2, 3, { duration: 20 }),
    clip('title2', 'motion', 2, 3),
    clip('sfx2', 'audio', 3.5, 0.4, { duration: 0.4 }),
    clip('voice3', 'audio', 5, 2),
    clip('video3', 'video', 5, 2, { duration: 2 }),
    clip('background', 'motion', 0, 7),
    clip('music', 'audio', 0, 7, { trackId: 'audio-2', duration: 7.5 }),
  ];
  const byId = (list: EditorClip[]) => Object.fromEntries(list.map((entry) => [entry.id, entry]));

  it('stretches the beat, shifts the rest and extends what spans across it', () => {
    const out = byId(retimeSpan(clips, { start: 2, end: 5 }, 4));
    expect(out.voice1).toBe(clips[0]);
    expect(out.video2.startTime).toBe(2);
    expect(clipEnd(out.video2)).toBeCloseTo(6);
    expect(out.video2.speed).toBeUndefined();
    expect(clipEnd(out.title2)).toBeCloseTo(6);
    expect(out.sfx2.startTime).toBeCloseTo(2 + 1.5 * (4 / 3));
    expect(out.voice3.startTime).toBeCloseTo(6);
    expect(clipEnd(out.voice3)).toBeCloseTo(8);
    expect(clipEnd(out.background)).toBeCloseTo(8);
    // Music keeps its speed and stops where the file ends (7.5 s).
    expect(clipEnd(out.music)).toBeCloseTo(7.5);
    expect(out.music.speed).toBeUndefined();
  });

  it('slows footage that is too short for the longer beat, never below half speed', () => {
    const short = [clip('video', 'video', 0, 3, { duration: 3 })];
    const out = retimeSpan(short, { start: 0, end: 3 }, 4)[0];
    expect(out.speed).toBeCloseTo(0.75);
    expect(clipEnd(out)).toBeCloseTo(4);
  });

  it('shrinks a beat recorded faster and pulls the rest earlier', () => {
    const out = byId(retimeSpan(clips, { start: 2, end: 5 }, 2));
    expect(clipEnd(out.video2)).toBeCloseTo(4);
    expect(out.voice3.startTime).toBeCloseTo(4);
    expect(clipEnd(out.background)).toBeCloseTo(6);
  });
});
