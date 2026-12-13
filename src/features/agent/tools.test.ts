import { describe, expect, it } from 'vitest';
import { EDITOR_TRACKS } from '../editor/tracks';
import type { EditorClip } from '../editor/types';
import { parseScript, runScript } from './bridge';
import { validateArgs } from './schema';
import { AGENT_TOOLS, findSilentRanges, runTool, type AgentEnv, type AgentState } from './tools';

function videoClip(id: string, start: number, length: number, extra: Partial<EditorClip> = {}): EditorClip {
  return { id, name: id, kind: 'video', trackId: 'video-1', startTime: start, trimStart: 0, trimEnd: length, duration: 60, volume: 1, muted: false, ...extra };
}

function makeEnv(clips: EditorClip[] = []) {
  let counter = 0;
  const state: AgentState = {
    name: 'Prueba',
    format: '16:9',
    fps: 30,
    playhead: 0,
    duration: 0,
    isPlaying: false,
    clips,
    tracks: [...EDITOR_TRACKS],
    lockedTrackIds: [],
    markers: [],
    inPoint: null,
    outPoint: null,
    media: [{ id: 'pool:a', name: 'entrevista.webm', kind: 'video', duration: 20 }],
    selectedClipIds: [],
  };
  const commits: number[] = [];
  const env: AgentEnv = {
    getState: () => ({ ...state, duration: state.clips.reduce((max, clip) => Math.max(max, clip.startTime + (clip.trimEnd - clip.trimStart) / (clip.speed ?? 1)), 0) }),
    commit: (changes) => {
      commits.push(1);
      if (changes.clips) state.clips = changes.clips;
      if (changes.markers) state.markers = changes.markers;
    },
    makeId: (prefix) => `${prefix}-${++counter}`,
    mediaTemplate: (id) => (id === 'pool:a' ? videoClip('pool:a', 0, 20, { duration: 20, name: 'entrevista.webm' }) : null),
    seek: (time) => {
      state.playhead = time;
    },
    play: () => undefined,
    pause: () => undefined,
    undo: () => false,
    redo: () => false,
    normalize: async () => 'ok',
    exportVideo: async () => ({ fileName: 'x.mp4', sizeBytes: 1, seconds: 1 }),
    saveProject: async () => 'saved',
    setProject: () => undefined,
    captureFrame: async () => 'data:image/jpeg;base64,AAAA',
    getPeaks: async () => null,
    addTrack: () => 'overlay-2',
  };
  return { env, state, commits };
}

describe('agent schema validation', () => {
  const schema = AGENT_TOOLS.find((tool) => tool.name === 'split_clip')!.inputSchema;

  it('accepts seconds or a timecode and rejects the rest', () => {
    expect(() => validateArgs(schema, { clipId: 'a', time: 2 })).not.toThrow();
    expect(() => validateArgs(schema, { clipId: 'a', time: '00:00:02:00' })).not.toThrow();
    expect(() => validateArgs(schema, { clipId: 'a' })).toThrow(/time/);
    expect(() => validateArgs(schema, { clipId: 'a', time: true })).toThrow(/time/);
    expect(() => validateArgs(schema, { clipId: 'a', time: 1, extra: 1 })).toThrow(/extra/);
  });

  it('every tool has a unique snake_case name and an object schema', () => {
    const names = AGENT_TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    names.forEach((name) => expect(name).toMatch(/^[a-z][a-z_]+$/));
    AGENT_TOOLS.forEach((tool) => expect(tool.inputSchema.type).toBe('object'));
  });
});

describe('agent tools', () => {
  it('describes the project with clip ids and timecodes', async () => {
    const { env } = makeEnv([videoClip('v1', 0, 10)]);
    const result = await runTool('get_project', {}, env);
    expect(result.ok).toBe(true);
    const data = result.data as { clips: Array<{ id: string; timecode: string; end: number }>; duration: number };
    expect(data.clips[0]).toMatchObject({ id: 'v1', end: 10, timecode: '00:00:00:00 - 00:00:10:00' });
    expect(data.duration).toBe(10);
  });

  it('adds media from the pool and text on an overlay track, one commit each', async () => {
    const { env, state, commits } = makeEnv();
    const media = await runTool('add_media', { mediaId: 'pool:a', start: 0, sourceIn: 2, sourceOut: 12 }, env);
    expect(media.ok).toBe(true);
    expect(state.clips[0]).toMatchObject({ trackId: 'video-1', startTime: 0, trimStart: 2, trimEnd: 12 });

    const text = await runTool('add_text', { text: 'Hola\\nmundo', start: 1, duration: 3, template: 'title' }, env);
    expect(text.ok).toBe(true);
    const added = state.clips.find((clip) => clip.kind === 'text')!;
    expect(added).toMatchObject({ trackId: 'overlay-1', text: 'Hola\nmundo', startTime: 1, trimEnd: 3 });
    expect(commits).toHaveLength(2);
  });

  it('reports unknown media and wrong tracks as errors without committing', async () => {
    const { env, commits } = makeEnv();
    expect((await runTool('add_media', { mediaId: 'nope' }, env)).message).toMatch(/No media/);
    expect((await runTool('add_text', { text: 'x', trackId: 'audio-1' }, env)).message).toMatch(/cannot go on track/);
    expect((await runTool('nope', {}, env)).message).toMatch(/Unknown tool/);
    expect(commits).toHaveLength(0);
  });

  it('splits, trims, moves and ripple-deletes', async () => {
    const { env, state } = makeEnv([videoClip('v1', 0, 10), videoClip('v2', 10, 5, { trimStart: 10, trimEnd: 15 })]);
    const split = await runTool('split_clip', { clipId: 'v1', time: 4 }, env);
    expect(split.ok).toBe(true);
    const { rightId } = split.data as { rightId: string };
    expect(state.clips.find((clip) => clip.id === 'v1')).toMatchObject({ trimEnd: 4 });

    const trimmed = await runTool('trim_clip', { clipId: 'v1', edge: 'end', time: 3 }, env);
    expect(trimmed.ok).toBe(true);
    expect(state.clips.find((clip) => clip.id === 'v1')!.trimEnd).toBeCloseTo(3);

    const deleted = await runTool('delete_clips', { clipIds: [rightId], closeGap: true }, env);
    expect(deleted.ok).toBe(true);
    expect(state.clips.find((clip) => clip.id === 'v2')!.startTime).toBeCloseTo(4);

    const moved = await runTool('move_clip', { clipId: 'v2', start: 20 }, env);
    expect(moved.ok).toBe(true);
    expect(state.clips.find((clip) => clip.id === 'v2')!.startTime).toBeCloseTo(20);

    expect((await runTool('split_clip', { clipId: 'v1', time: 50 }, env)).ok).toBe(false);
  });

  it('removes a range and closes the gap', async () => {
    const { env, state } = makeEnv([videoClip('v1', 0, 10)]);
    const result = await runTool('remove_range', { start: 2, end: 4 }, env);
    expect(result.ok).toBe(true);
    const total = state.clips.reduce((sum, clip) => sum + (clip.trimEnd - clip.trimStart), 0);
    expect(total).toBeCloseTo(8);
  });

  it('respects locked tracks', async () => {
    const { env, state } = makeEnv([videoClip('v1', 0, 10)]);
    state.lockedTrackIds = ['video-1'];
    expect((await runTool('split_clip', { clipId: 'v1', time: 5 }, env)).message).toMatch(/locked/);
  });

  it('updates whitelisted fields and refuses text on video clips', async () => {
    const { env, state } = makeEnv([videoClip('v1', 0, 10)]);
    const ok = await runTool('update_clip', { clipId: 'v1', set: { opacity: 0.5, fadeIn: 1 }, color: { saturation: -1 }, audio: { gainDb: 3 } }, env);
    expect(ok.ok).toBe(true);
    expect(state.clips[0]).toMatchObject({ opacity: 0.5, fadeIn: 1, adjustments: { saturation: -1 }, audio: { gainDb: 3 } });
    expect((await runTool('update_clip', { clipId: 'v1', set: { text: 'x' } }, env)).ok).toBe(false);
    expect((await runTool('update_clip', { clipId: 'v1', set: { url: 'x' } }, env)).message).toMatch(/url/);
    expect((await runTool('update_clip', { clipId: 'v1', set: { opacity: 3 } }, env)).ok).toBe(false);
  });

  it('adds effects, keyframes and animation presets', async () => {
    const { env, state } = makeEnv([videoClip('v1', 2, 10)]);
    const effect = await runTool('add_effect', { clipId: 'v1', type: 'grain', params: { amount: 5 } }, env);
    expect(effect.ok).toBe(true);
    expect(state.clips[0].effects?.[0]).toMatchObject({ type: 'grain', params: { amount: 1 } });
    expect((await runTool('add_effect', { clipId: 'v1', type: 'grain', params: { nope: 1 } }, env)).message).toMatch(/no parameter/);

    expect((await runTool('set_keyframe', { clipId: 'v1', property: 'scale', time: 2, value: 1 }, env)).ok).toBe(true);
    expect((await runTool('set_keyframe', { clipId: 'v1', property: 'scale', time: 6, value: 1.3 }, env)).ok).toBe(true);
    expect(state.clips[0].keyframes?.scale?.map((key) => key.time)).toEqual([0, 4]);
    expect((await runTool('set_keyframe', { clipId: 'v1', property: 'scale', time: 30, value: 1 }, env)).ok).toBe(false);

    expect((await runTool('apply_animation', { clipId: 'v1', presetId: 'fade-in' }, env)).ok).toBe(true);
    expect(state.clips[0].keyframes?.opacity?.length).toBeGreaterThan(0);
  });

  it('turns a cut into an overlapping transition and removes it', async () => {
    const { env, state } = makeEnv([videoClip('a', 0, 5, { duration: 20 }), videoClip('b', 5, 5, { trimStart: 5, trimEnd: 10, duration: 20 })]);
    const added = await runTool('set_transition', { clipId: 'a', side: 'out', type: 'dissolve', duration: 1 }, env);
    expect(added.ok).toBe(true);
    const b = state.clips.find((clip) => clip.id === 'b')!;
    expect(b.transitionIn?.type).toBe('dissolve');
    expect(b.startTime).toBeLessThan(5);

    expect((await runTool('set_transition', { clipId: 'b', side: 'in', type: 'none' }, env)).ok).toBe(true);
    expect(state.clips.find((clip) => clip.id === 'b')!.transitionIn).toBeUndefined();
  });

  it('adds captions and markers', async () => {
    const { env, state } = makeEnv([videoClip('v1', 0, 10)]);
    const captions = await runTool('add_captions', { captions: [{ text: 'Uno', start: 0, end: 2 }, { text: 'Dos', start: 2, end: '00:00:04:00' }] }, env);
    expect(captions.ok).toBe(true);
    expect(state.clips.filter((clip) => clip.caption)).toHaveLength(2);
    expect((await runTool('add_captions', { captions: [{ text: 'Choca', start: 1, end: 3 }] }, env)).ok).toBe(false);

    expect((await runTool('add_marker', { time: 3, label: 'Capitulo 1' }, env)).ok).toBe(true);
    expect(state.markers[0]).toMatchObject({ label: 'Capitulo 1' });
  });

  it('returns frames as images', async () => {
    const { env } = makeEnv([videoClip('v1', 0, 10)]);
    const frame = await runTool('get_frame', { time: 1 }, env);
    expect(frame.image).toMatch(/^data:image\/jpeg/);
  });
});

describe('silence detection', () => {
  it('maps quiet stretches of the source to timeline time', () => {
    const peaks = new Float32Array(50 * 10).fill(0.5);
    peaks.fill(0.001, 100, 200); // 2 s .. 4 s of the source are silent
    const clip = videoClip('v1', 10, 8, { trimStart: 1, trimEnd: 9 });
    expect(findSilentRanges(clip, peaks, -40, 0.5)).toEqual([{ start: 11, end: 13 }]);
  });

  it('handles speed and ignores short gaps', () => {
    const peaks = new Float32Array(50 * 10).fill(0.5);
    peaks.fill(0, 100, 200);
    peaks.fill(0, 300, 310);
    const clip = videoClip('v1', 0, 10, { speed: 2 });
    expect(findSilentRanges(clip, peaks, -40, 0.5)).toEqual([{ start: 1, end: 2 }]);
  });
});

describe('scripts', () => {
  it('parses fenced JSON and the {steps} form', () => {
    expect(parseScript('```json\n[{"tool":"seek","args":{"time":1}}]\n```')).toEqual([{ tool: 'seek', args: { time: 1 } }]);
    expect(parseScript({ steps: [{ name: 'undo' } as never] })).toEqual([{ tool: 'undo', args: {} }]);
    expect(() => parseScript('not json')).toThrow(/valid JSON/);
    expect(() => parseScript('[]')).toThrow(/array/);
  });

  it('stops at the first failing step', async () => {
    const { env } = makeEnv([videoClip('v1', 0, 10)]);
    const report = await runScript(parseScript([{ tool: 'add_marker', args: { time: 1 } }, { tool: 'split_clip', args: { clipId: 'zz', time: 1 } }, { tool: 'add_marker', args: { time: 2 } }]), (name, args) => runTool(name, args, env));
    expect(report).toMatchObject({ ok: false, completed: 1 });
    expect(report.results).toHaveLength(2);
  });
});
