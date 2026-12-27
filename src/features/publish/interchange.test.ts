import { describe, expect, it } from 'vitest';
import type { EditorClip, EditorTrackDefinition } from '../editor/types';
import { edlTimecode, toEdl, toFcpxml, type InterchangeProject } from './interchange';

const base = { volume: 1, muted: false };
const clip = (patch: Partial<EditorClip> & Pick<EditorClip, 'id' | 'kind' | 'trackId' | 'startTime' | 'trimStart' | 'trimEnd'>): EditorClip => ({
  name: patch.id,
  duration: 20,
  ...base,
  ...patch,
});

const tracks = [
  { id: 'overlay-1', kind: 'overlay', label: 'T1' },
  { id: 'video-1', kind: 'video', label: 'V1' },
  { id: 'audio-1', kind: 'audio', label: 'A1' },
  { id: 'audio-3', kind: 'audio', label: 'A3' },
] as unknown as EditorTrackDefinition[];

const project = (clips: EditorClip[]): InterchangeProject => ({ name: 'Mi video', fps: 30, width: 1920, height: 1080, clips, tracks });

describe('timeline interchange', () => {
  const clips = [
    clip({ id: 'a', name: 'entrevista.mp4', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 2, trimEnd: 5, assetId: 'x' }),
    clip({ id: 'b', name: 'entrevista.mp4', kind: 'video', trackId: 'video-1', startTime: 3, trimStart: 10, trimEnd: 14, assetId: 'x', speed: 2 }),
    clip({ id: 'c', name: 'Voz', kind: 'audio', trackId: 'audio-3', startTime: 0.5, trimStart: 0, trimEnd: 4, assetId: 'y', volume: 0.5 }),
    clip({ id: 't', kind: 'text', trackId: 'overlay-1', startTime: 1, trimStart: 0, trimEnd: 2, text: 'Hola & "chao"' }),
    clip({ id: 'm', kind: 'motion', trackId: 'overlay-1', startTime: 4, trimStart: 0, trimEnd: 1 }),
  ];

  it('writes FCPXML with one asset per source, lanes per track, trims, speed and volume', () => {
    const { content, media, skipped } = toFcpxml(project(clips));
    expect(media.map((entry) => entry.fileName)).toEqual(['entrevista.mp4', 'Voz.wav']);
    expect(content).toContain('<fcpxml version="1.10">');
    expect(content).toContain('frameDuration="1/30s" width="1920" height="1080"');
    expect(content).toContain('<asset-clip ref="r2" lane="1" offset="0s" start="60/30s" duration="90/30s" name="entrevista.mp4">');
    expect(content).toContain('offset="90/30s" start="300/30s" duration="60/30s"');
    expect(content).toContain('<timept time="60/30s" value="420/30s" interp="linear"/>');
    expect(content).toContain('lane="-2" offset="15/30s"');
    expect(content).toContain('<adjust-volume amount="-6dB"/>');
    expect(content).toContain('Hola &amp; &quot;chao&quot;');
    expect(content).toContain('lane="2" offset="30/30s"');
    expect(content).toContain('<gap name="Timeline" offset="0s" start="0s" duration="150/30s">');
    expect(skipped.generated).toBe(1);
  });

  it('writes a CMX 3600 EDL of the main video track', () => {
    const { content, skipped } = toEdl(project(clips));
    expect(content).toContain('TITLE: Mi video');
    expect(content).toContain('001  AX       V     C        00:00:02:00 00:00:05:00 00:00:00:00 00:00:03:00');
    expect(content).toContain('002  AX       V     C        00:00:10:00 00:00:14:00 00:00:03:00 00:00:05:00');
    expect(content).toContain('M2   AX       060.0    00:00:10:00');
    expect(content).toContain('* FROM CLIP NAME: entrevista.mp4');
    expect(skipped.offMainTrack).toBe(1);
  });

  it('formats timecodes and keeps file names unique', () => {
    expect(edlTimecode(30 * 3661 + 5, 30)).toBe('01:01:01:05');
    const { media } = toFcpxml(project([
      clip({ id: 'a', name: 'toma', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 1, assetId: '1', blob: new Blob([], { type: 'video/mp4' }) }),
      clip({ id: 'b', name: 'toma', kind: 'video', trackId: 'video-1', startTime: 1, trimStart: 0, trimEnd: 1, assetId: '2', blob: new Blob([], { type: 'video/mp4' }) }),
    ]));
    expect(media.map((entry) => entry.fileName)).toEqual(['toma.mp4', 'toma-2.mp4']);
  });
});
