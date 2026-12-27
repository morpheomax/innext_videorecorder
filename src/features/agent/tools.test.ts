import { describe, expect, it } from 'vitest';
import { EDITOR_TRACKS } from '../editor/model/timeline/tracks';
import type { EditorClip } from '../editor/types';
import { parseScript, runScript } from './bridge';
import { validateArgs } from './schema';
import { AGENT_TOOLS, describeProject, findSilentRanges, runTool, type AgentEnv, type AgentState } from './tools';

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
  const downloads: string[] = [];
  // Sequences: the open one lives in `state`, the others keep their format and clips here.
  const sequenceList: Array<{ id: string; name: string; format: AgentState['format']; clips: EditorClip[] }> = [{ id: 'seq-main', name: 'Principal', format: '16:9', clips: [] }];
  let openId = 'seq-main';
  const describeSequences = () =>
    sequenceList.map((entry) => ({ id: entry.id, name: entry.name, active: entry.id === openId, format: entry.id === openId ? state.format : entry.format, duration: 0, clips: (entry.id === openId ? state.clips : entry.clips).length }));
  const switchTo = (id: string) => {
    const current = sequenceList.find((entry) => entry.id === openId)!;
    current.format = state.format;
    current.clips = state.clips;
    const target = sequenceList.find((entry) => entry.id === id)!;
    openId = id;
    state.format = target.format;
    state.clips = target.clips;
  };
  const findEntry = (ref: string) => sequenceList.find((entry) => entry.id === ref || entry.name.toLowerCase() === ref.toLowerCase());
  const env: AgentEnv = {
    getState: () => ({ ...state, sequences: describeSequences(), duration: state.clips.reduce((max, clip) => Math.max(max, clip.startTime + (clip.trimEnd - clip.trimStart) / (clip.speed ?? 1)), 0) }),
    sequences: {
      create: ({ name, from, format }) => {
        const entry = { id: `seq-${sequenceList.length + 1}`, name: name ?? `Secuencia ${sequenceList.length + 1}`, format: format ?? state.format, clips: from === 'empty' ? [] : state.clips.map((clip) => ({ ...clip })) };
        sequenceList.push(entry);
        switchTo(entry.id);
        return describeSequences().find((sequence) => sequence.id === entry.id)!;
      },
      open: (ref) => {
        const entry = findEntry(ref);
        if (!entry) return null;
        switchTo(entry.id);
        return describeSequences().find((sequence) => sequence.id === entry.id)!;
      },
      rename: (ref, name) => {
        const entry = findEntry(ref);
        if (!entry) return null;
        entry.name = name;
        return describeSequences().find((sequence) => sequence.id === entry.id)!;
      },
      remove: (ref) => {
        const entry = findEntry(ref);
        if (!entry || sequenceList.length <= 1) return false;
        if (entry.id === openId) switchTo(sequenceList.find((other) => other.id !== entry.id)!.id);
        sequenceList.splice(sequenceList.indexOf(entry), 1);
        return true;
      },
    },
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
    download: (fileName: string) => {
      downloads.push(fileName);
    },
    setProxies: (enabled: boolean) => ({ enabled, ready: enabled ? 1 : 0, pending: 0, failed: 0 }),
    loadSticker: async (code: string) => JSON.stringify({ v: '5.7', fr: 30, ip: 0, op: 60, w: 512, h: 512, layers: [], nm: code }),
    setProject: () => undefined,
    captureFrame: async () => 'data:image/jpeg;base64,AAAA',
    getPeaks: async () => null,
    addTrack: () => 'overlay-2',
    transcribe: async () => null,
    grabFrame: async () => ({ blob: new Blob(['png']), assetId: 'still-1' }),
    searchStock: async ({ query }: { query: string }) => [
      { id: `pexels:${query.length}`, provider: 'pexels' as const, title: query, author: 'Ana', pageUrl: 'https://www.pexels.com/video/1/', fileUrl: 'https://videos.pexels.com/1.mp4', width: 1080, height: 1920, duration: 12, license: 'Pexels License', creditRequired: false },
      { id: 'commons:File:Mar.webm', provider: 'commons' as const, title: 'Mar', author: 'Luis', pageUrl: 'https://commons.wikimedia.org/wiki/File:Mar.webm', fileUrl: 'https://upload.wikimedia.org/mar.webm', width: 1280, height: 720, duration: 8, license: 'CC BY 4.0', creditRequired: true },
    ],
    importStock: async (video: { id: string; title: string; duration: number; license: string }) => ({ id: `stock-${++counter}`, name: video.title, kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: video.duration, duration: video.duration, volume: 1, muted: false, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0, credit: `${video.title} (${video.license})` }),
    denoise: async (clipId: string) => ({ id: `clean-${++counter}`, name: `Voz limpia: ${clipId}`, kind: 'audio', trackId: 'audio-1', startTime: 0, trimStart: 0, trimEnd: 5, duration: 5, volume: 1, muted: false, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0 }),
    renderCover: async () => new Blob(['jpeg'], { type: 'image/jpeg' }),
    makeSfx: async (sound: string) => ({ id: `sfx-${++counter}`, name: sound, kind: 'audio', trackId: 'audio-1', startTime: 0, trimStart: 0, trimEnd: 0.5, duration: 0.5, volume: 1, muted: false, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0 }),
    speak: async (text: string) => ({ id: `voice-${++counter}`, name: `Voz: ${text.slice(0, 10)}`, kind: 'audio', trackId: 'audio-1', startTime: 0, trimStart: 0, trimEnd: 3.5, duration: 3.5, volume: 1, muted: false, x: 0.5, y: 0.5, scale: 1, opacity: 1, rotation: 0 }),
    analyzeActivity: async () => ({ aspect: 16 / 9, samples: [{ t: 2, changed: 0.02, x0: 0.7, y0: 0.1, x1: 0.8, y1: 0.2 }, { t: 2.5, changed: 0.02, x0: 0.7, y0: 0.1, x1: 0.8, y1: 0.2 }] }),
  };
  return { env, state, commits, downloads };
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

describe('motion graphics tools', () => {
  it('adds a template with its texts as one undo step', async () => {
    const { env, state, commits } = makeEnv();
    const result = await runTool('add_motion', { template: 'lower-third', title: 'Ana Perez', subtitle: 'Disenadora', start: 1 }, env);
    expect(result.ok).toBe(true);
    expect(commits).toHaveLength(1);
    const clip = state.clips.find((entry) => entry.kind === 'motion')!;
    expect(clip.trackId).toBe('overlay-1');
    expect(clip.startTime).toBe(1);
    expect(clip.motion?.template).toBe('lower-third');
    expect(clip.motion?.elements.map((element) => element.text).filter(Boolean)).toEqual(['Ana Perez', 'Disenadora']);
  });

  it('builds a custom graphic from elements and lists it in get_project', async () => {
    const { env } = makeEnv();
    const added = await runTool(
      'add_motion',
      {
        elements: [
          { type: 'rect', x: 0.5, y: 0.5, width: 0.4, height: 0.2, color: '#111111', in: 'wipe-right' },
          { type: 'text', x: 0.5, y: 0.5, width: 0.4, height: 0.1, text: 'Hola\\nmundo', textAnimation: { in: 'pop', unit: 'word' } },
        ],
        duration: 3,
      },
      env,
    );
    expect(added.ok).toBe(true);
    const project = (await runTool('get_project', {}, env)).data as { clips: Array<{ motion?: { elements: Array<{ id: string; type: string; text?: string }> } }> };
    const elements = project.clips[0].motion!.elements;
    expect(elements.map((element) => element.id)).toEqual(['rect-1', 'text-2']);
    expect(elements[1].text).toBe('Hola\nmundo');
  });

  it('rejects a motion clip with nothing in it', async () => {
    const { env } = makeEnv();
    expect((await runTool('add_motion', { start: 0 }, env)).ok).toBe(false);
  });

  it('edits, adds and removes elements', async () => {
    const { env, state } = makeEnv();
    const { data } = await runTool('add_motion', { template: 'counter', value: 50 }, env);
    const clipId = (data as { clipId: string }).clipId;
    expect((await runTool('update_motion_element', { clipId, elementId: 'number', set: { to: 99, suffix: '%' } }, env)).ok).toBe(true);
    expect(state.clips[0].motion?.elements.find((element) => element.id === 'number')).toMatchObject({ to: 99, suffix: '%' });
    expect((await runTool('add_motion_element', { clipId, element: { type: 'ellipse', x: 0.2, y: 0.2, width: 0.05, height: 0.05 } }, env)).ok).toBe(true);
    expect((await runTool('update_motion_element', { clipId, elementId: 'label', remove: true }, env)).ok).toBe(true);
    expect(state.clips[0].motion?.elements.map((element) => element.id)).toEqual(['number', 'ellipse-1']);
    const missing = await runTool('update_motion_element', { clipId, elementId: 'nope', set: { color: '#fff' } }, env);
    expect(missing.message).toContain('number');
  });

  it('sets kinetic text from a style and removes it', async () => {
    const { env, state } = makeEnv();
    const { data } = await runTool('add_text', { text: 'Hola mundo', start: 0 }, env);
    const clipId = (data as { clipId: string }).clipId;
    expect((await runTool('set_text_animation', { clipId, style: 'karaoke', highlightColor: '#ff0000' }, env)).ok).toBe(true);
    expect(state.clips[0].textAnimation).toMatchObject({ unit: 'word', highlight: 'box', highlightColor: '#ff0000' });
    expect((await runTool('set_text_animation', { clipId, style: 'none' }, env)).ok).toBe(true);
    expect(state.clips[0].textAnimation).toBeUndefined();
  });

  it('animates a text element inside a motion clip', async () => {
    const { env, state } = makeEnv();
    const { data } = await runTool('add_motion', { template: 'title-card' }, env);
    const clipId = (data as { clipId: string }).clipId;
    expect((await runTool('set_text_animation', { clipId, elementId: 'subtitle', style: 'letters' }, env)).ok).toBe(true);
    expect(state.clips[0].motion?.elements.find((element) => element.id === 'subtitle')?.textAnimation?.unit).toBe('letter');
    expect((await runTool('set_text_animation', { clipId, elementId: 'bar', style: 'letters' }, env)).ok).toBe(false);
    expect((await runTool('set_text_animation', { clipId, style: 'letters' }, env)).ok).toBe(false);
  });

  it('keeps media-only presets off motion clips', async () => {
    const { env } = makeEnv();
    const { data } = await runTool('add_motion', { template: 'cta' }, env);
    const result = await runTool('apply_animation', { clipId: (data as { clipId: string }).clipId, presetId: 'wipe-in' }, env);
    expect(result.ok).toBe(false);
  });
});

describe('reel kit tool', () => {
  it('adds hook, call to action and progress bar fitted to the video', async () => {
    const { env, state, commits } = makeEnv([videoClip('v', 0, 12)]);
    const result = await runTool('add_reel_kit', { hook: 'Ojo con esto', cta: 'Guardalo' }, env);
    expect(result.ok, result.message).toBe(true);
    expect(commits).toHaveLength(1);
    const motion = state.clips.filter((clip) => clip.kind === 'motion');
    expect(motion.map((clip) => clip.motion?.template).sort()).toEqual(['cta', 'hook', 'progress']);
    const progress = motion.find((clip) => clip.motion?.template === 'progress')!;
    expect(progress.trimEnd).toBe(12);
    expect(progress.trackId).toBe('overlay-2');
    expect(motion.find((clip) => clip.motion?.template === 'hook')!.trackId).toBe('overlay-1');
  });

  it('needs a video on the timeline', async () => {
    const { env } = makeEnv();
    expect((await runTool('add_reel_kit', {}, env)).ok).toBe(false);
  });
});

describe('speech tools', () => {
  const words = [
    { text: 'Hola', start: 0, end: 0.4 },
    { text: 'eh', start: 0.8, end: 1 },
    { text: 'bienvenidos.', start: 1.4, end: 2 },
    { text: 'Hoy', start: 3, end: 3.3 },
    { text: 'vemos', start: 3.4, end: 3.8 },
    { text: 'esto', start: 3.9, end: 4.3 },
  ];
  const transcribed = () => [videoClip('a', 0, 10, { transcript: { model: 'whisper-base', words } })];

  it('reads the transcript with timeline times and flags fillers', async () => {
    const { env } = makeEnv(transcribed());
    const result = await runTool('get_transcript', {}, env);
    const data = result.data as { text: string; words: Array<{ text: string; filler?: boolean; index: number }> };
    expect(data.text).toBe('Hola eh bienvenidos. Hoy vemos esto');
    expect(data.words.find((word) => word.text === 'eh')?.filler).toBe(true);
    const empty = await runTool('get_transcript', {}, makeEnv([videoClip('a', 0, 10)]).env);
    expect(empty.message).toMatch(/transcribe/);
  });

  it('creates auto captions with word timings and replaces them on a second run', async () => {
    const { env, state, commits } = makeEnv(transcribed());
    await runTool('auto_captions', { look: 'word-pop' }, env);
    const first = state.clips.filter((clip) => clip.caption);
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(first[0].words?.length).toBeGreaterThan(0);
    expect(first[0].textAnimation?.unit).toBe('word');
    await runTool('auto_captions', { look: 'plain' }, env);
    const second = state.clips.filter((clip) => clip.caption);
    expect(second.length).toBe(first.length);
    expect(second.every((clip) => !clip.textAnimation)).toBe(true);
    expect(commits).toHaveLength(2);
  });

  it('marks key words in captions and changes or removes them in one step', async () => {
    const { env, state, commits } = makeEnv(transcribed());
    await runTool('auto_captions', { look: 'plain', keywords: ['Bienvenidos'], autoKeywords: true }, env);
    const caps = state.clips.filter((clip) => clip.caption);
    const first = caps.find((clip) => clip.text?.includes('bienvenidos'));
    expect(first?.textAnimation?.keywords).toEqual(['bienvenidos']);
    expect(first?.textAnimation?.keywordColor).toBe('#facc15');
    // Auto: the other caption gets its own key word, never a stop word.
    const other = caps.find((clip) => clip !== first);
    expect(other?.textAnimation?.keywords?.[0]).toMatch(/vemos|hoy/);
    const changed = await runTool('highlight_keywords', { words: ['hoy'], color: '#22d3ee' }, env);
    expect(changed.ok).toBe(true);
    const after = state.clips.filter((clip) => clip.caption);
    expect(after.find((clip) => clip.text?.includes('Hoy'))?.textAnimation).toMatchObject({ keywords: ['hoy'], keywordColor: '#22d3ee' });
    expect(after.find((clip) => clip.text?.includes('bienvenidos'))?.textAnimation).toBeUndefined();
    await runTool('highlight_keywords', {}, env);
    expect(state.clips.filter((clip) => clip.caption).every((clip) => !clip.textAnimation)).toBe(true);
    expect(commits).toHaveLength(3);
    expect((await runTool('highlight_keywords', { words: ['x'], clipIds: ['a'] }, env)).ok).toBe(false);
  });

  it('refuses auto captions without a transcript', async () => {
    const { env } = makeEnv([videoClip('a', 0, 10)]);
    expect((await runTool('auto_captions', {}, env)).message).toMatch(/transcribe/);
  });

  it('removes words and fillers in one undo step', async () => {
    const { env, state, commits } = makeEnv(transcribed());
    await runTool('remove_words', { words: [{ clipId: 'a', index: 5 }], fillers: true }, env);
    expect(commits).toHaveLength(1);
    const rest = (await runTool('get_transcript', {}, env)).data as { text: string };
    expect(rest.text).toBe('Hola bienvenidos. Hoy vemos');
    const end = Math.max(...state.clips.map((clip) => clip.startTime + (clip.trimEnd - clip.trimStart)));
    expect(end).toBeLessThan(10);
    expect((await runTool('remove_words', { words: [{ clipId: 'a', index: 99 }] }, env)).message).toMatch(/get_transcript/);
  });

  it('removes several ranges at once', async () => {
    const { env, state, commits } = makeEnv([videoClip('a', 0, 10)]);
    await runTool('remove_ranges', { ranges: [{ start: 1, end: 2 }, { start: 4, end: 5 }] }, env);
    expect(commits).toHaveLength(1);
    expect(Math.max(...state.clips.map((clip) => clip.startTime + clip.trimEnd - clip.trimStart))).toBeCloseTo(8);
  });

  it('reports when there is nothing to transcribe', async () => {
    const { env } = makeEnv([videoClip('a', 0, 10)]);
    expect((await runTool('transcribe', {}, env)).message).toMatch(/Nothing was transcribed/);
    expect((await runTool('transcribe', { clipId: 'nope' }, env)).message).toMatch(/No clip/);
  });
});

describe('new overlay clips are never hidden', () => {
  it('puts titles and the reel kit above a full-frame graphic', async () => {
    const { env, state } = makeEnv([videoClip('v1', 0, 10)]);
    const tracks: string[] = [];
    env.addTrack = () => {
      const id = `overlay-new-${tracks.length}`;
      tracks.push(id);
      state.tracks = [{ id, label: 'Overlay', kind: 'overlay' }, ...state.tracks];
      return id;
    };
    // A background on the top overlay track hides every track below it.
    const topOverlay = state.tracks.find((track) => track.kind === 'overlay')!.id;
    await runTool('add_motion', { elements: [{ type: 'rect', x: 0.5, y: 0.5, width: 1, height: 1, color: '#000' }], start: 0, duration: 10, trackId: topOverlay }, env);
    const text = await runTool('add_text', { text: 'Encima', start: 1, duration: 2 }, env);
    expect(text.ok).toBe(true);
    const textTrack = state.clips.find((clip) => clip.text === 'Encima')!.trackId;
    expect(state.tracks.findIndex((track) => track.id === textTrack)).toBeLessThan(state.tracks.findIndex((track) => track.id === topOverlay));
    const kit = await runTool('add_reel_kit', { hook: 'Gancho' }, env);
    const kitTracks = (kit.data as { tracks: { titles: string; progress: string } }).tracks;
    for (const id of [kitTracks.titles, kitTracks.progress]) {
      expect(state.tracks.findIndex((track) => track.id === id)).toBeLessThan(state.tracks.findIndex((track) => track.id === topOverlay));
    }
  });
});

describe('freeze frame', () => {
  it('holds the frame and moves later clips on every track by the same time', async () => {
    const caption: EditorClip = { id: 'cap', name: 'c', kind: 'text', trackId: 'overlay-1', startTime: 5, trimStart: 0, trimEnd: 2, duration: 2, volume: 1, muted: false, text: 'hola' };
    const music: EditorClip = { id: 'music', name: 'm', kind: 'audio', trackId: 'audio-2', startTime: 0, trimStart: 0, trimEnd: 20, duration: 60, volume: 1, muted: false };
    const { env, state, commits } = makeEnv([videoClip('a', 0, 10, { scale: 1.2 }), caption, music]);
    const result = await runTool('freeze_frame', { clipId: 'a', time: 4, seconds: 2 }, env);
    expect(result.ok).toBe(true);
    expect(commits).toHaveLength(1);
    const frame = state.clips.find((clip) => clip.kind === 'image')!;
    expect(frame).toMatchObject({ startTime: 4, trimEnd: 2, trackId: 'video-1', scale: 1.2, assetId: 'still-1' });
    const pieces = state.clips.filter((clip) => clip.kind === 'video').sort((x, y) => x.startTime - y.startTime);
    expect(pieces.map((clip) => [clip.startTime, clip.trimStart, clip.trimEnd])).toEqual([[0, 0, 4], [6, 4, 10]]);
    expect(state.clips.find((clip) => clip.id === 'cap')!.startTime).toBe(7);
    expect(state.clips.find((clip) => clip.id === 'music')!.startTime).toBe(0);
  });

  it('refuses text clips and times outside the clip', async () => {
    const { env } = makeEnv([videoClip('a', 0, 10)]);
    expect((await runTool('freeze_frame', { clipId: 'a', time: 12 }, env)).ok).toBe(false);
    const text = makeEnv([{ id: 't', name: 't', kind: 'text', trackId: 'overlay-1', startTime: 0, trimStart: 0, trimEnd: 3, duration: 3, volume: 1, muted: false }]);
    expect((await runTool('freeze_frame', { clipId: 't', time: 1 }, text.env)).ok).toBe(false);
  });
});

describe('auto zoom', () => {
  it('adds editable zoom keyframes where the screen changes, and removes them', async () => {
    const { env, state, commits } = makeEnv([videoClip('a', 0, 10)]);
    const result = await runTool('auto_zoom', { clipId: 'a' }, env);
    expect(result.ok, result.message).toBe(true);
    const zoomed = state.clips[0];
    expect(zoomed.keyframes?.scale?.some((key) => key.value > 1.2)).toBe(true);
    expect(zoomed.keyframes?.x?.length).toBe(zoomed.keyframes?.scale?.length);
    expect((await runTool('auto_zoom', { clipId: 'a', remove: true }, env)).ok).toBe(true);
    expect(state.clips[0].keyframes).toBeUndefined();
    expect(commits).toHaveLength(2);
  });
});

describe('3D story scenes', () => {
  it('adds the sample scene, or a cleaned scene, as one undo step', async () => {
    const { env, state, commits } = makeEnv();
    const sample = await runTool('add_story_scene', { start: 2 }, env);
    expect(sample.ok, sample.message).toBe(true);
    const custom = await runTool(
      'add_story_scene',
      { start: 8, duration: 6, scene: { world: 'park', light: 'night', style: 'pixel', characters: [{ id: 'eva', x: 0, z: 0, face: 'happy' }], camera: [{ t: 0, position: [0, 2, 8], target: [0, 1, 0] }] } },
      env,
    );
    expect(custom.ok, custom.message).toBe(true);
    expect(commits).toHaveLength(2);
    const scenes = state.clips.filter((clip) => clip.motion?.scene3d);
    expect(scenes.map((clip) => clip.startTime)).toEqual([2, 8]);
    expect(scenes[0].motion?.scene3d?.world).toBe('town');
    expect(scenes[1].motion?.scene3d).toMatchObject({ world: 'park', light: 'night', style: 'pixel' });
    expect(scenes[1].trimEnd).toBe(6);
  });

  it('restyles and changes a scene with update_story_scene, and get_project shows it', async () => {
    const { env, state } = makeEnv();
    const { data } = await runTool('add_story_scene', {}, env);
    const clipId = (data as { clipId: string }).clipId;
    const updated = await runTool('update_story_scene', { clipId, set: { style: 'noir', flashes: [1] } }, env);
    expect(updated.ok, updated.message).toBe(true);
    const scene = state.clips.find((clip) => clip.id === clipId)!.motion!.scene3d!;
    expect(scene.style).toBe('noir');
    expect(scene.flashes).toEqual([1]);
    expect(scene.characters).toHaveLength(2);
    const project = await runTool('get_project', {}, env);
    expect(JSON.stringify(project.data)).toContain('"style":"noir"');
  });

  it('refuses clips without a scene and returns the story guide', async () => {
    const { env } = makeEnv();
    const { data } = await runTool('add_motion', { template: 'cta' }, env);
    expect((await runTool('update_story_scene', { clipId: (data as { clipId: string }).clipId, set: {} }, env)).ok).toBe(false);
    const guide = await runTool('get_story_guide', {}, env);
    expect(guide.ok).toBe(true);
    expect((guide.data as { structure: unknown[] }).structure.length).toBeGreaterThan(4);
  });
});

describe('voice-over from text', () => {
  it('speaks the text on the voice track at the playhead, as one undo step', async () => {
    const { env, state, commits } = makeEnv();
    state.playhead = 2;
    const result = await runTool('add_voiceover', { text: 'Hola, esto es una prueba.', speed: 1.1 }, env);
    expect(result.ok, result.message).toBe(true);
    expect(commits).toHaveLength(1);
    const clip = state.clips.find((entry) => entry.kind === 'audio')!;
    expect(clip).toMatchObject({ trackId: 'audio-3', startTime: 2 });
    expect(result.data).toMatchObject({ duration: 3.5, start: 2 });
  });

  it('uses another audio track when the voice track is busy, and refuses empty text', async () => {
    const { env, state } = makeEnv();
    await runTool('add_voiceover', { text: 'Primera', start: 0 }, env);
    await runTool('add_voiceover', { text: 'Segunda', start: 1 }, env);
    const tracks = state.clips.filter((entry) => entry.kind === 'audio').map((entry) => entry.trackId);
    expect(tracks[0]).toBe('audio-3');
    expect(tracks[1]).not.toBe('audio-3');
    expect((await runTool('add_voiceover', { text: '   ' }, env)).ok).toBe(false);
  });
});

describe('voice noise reduction', () => {
  it('adds the cleaned audio in place and mutes the original, as one undo step', async () => {
    const { env, state, commits } = makeEnv([videoClip('v', 3, 5, { duration: 20, volume: 0.8 })]);
    const result = await runTool('denoise_voice', { clipId: 'v' }, env);
    expect(result.ok, result.message).toBe(true);
    expect(commits).toHaveLength(1);
    expect(state.clips.find((clip) => clip.id === 'v')?.muted).toBe(true);
    const clean = state.clips.find((clip) => clip.kind === 'audio')!;
    expect(clean).toMatchObject({ startTime: 3, trackId: 'audio-3', volume: 0.8 });
  });

  it('refuses text clips and sped-up clips', async () => {
    const { env } = makeEnv([videoClip('fast', 0, 5, { duration: 20, speed: 2 })]);
    expect((await runTool('denoise_voice', { clipId: 'fast' }, env)).ok).toBe(false);
    await runTool('add_text', { text: 'Hola', start: 0 }, env);
    const text = env.getState().clips.find((clip) => clip.kind === 'text')!;
    expect((await runTool('denoise_voice', { clipId: text.id }, env)).ok).toBe(false);
  });
});

describe('stock video for reels from text', () => {
  it('searches, adds a muted cover shot trimmed to the beat, and lists credits', async () => {
    const { env, state, commits } = makeEnv();
    const search = await runTool('search_stock_video', { query: 'ocean waves', orientation: 'portrait' }, env);
    expect(search.ok).toBe(true);
    const videos = (search.data as { videos: Array<{ id: string }> }).videos;
    expect(videos).toHaveLength(2);
    const added = await runTool('add_stock_video', { id: videos[1].id, start: 2, duration: 3, sourceStart: 1 }, env);
    expect(added.ok, added.message).toBe(true);
    expect(added.message).toMatch(/credit/);
    expect(commits).toHaveLength(1);
    const clip = state.clips.find((entry) => entry.kind === 'video')!;
    expect(clip).toMatchObject({ startTime: 2, trimStart: 1, trimEnd: 4, fit: 'cover', muted: true });
    const credits = await runTool('get_credits', {}, env);
    expect((credits.data as { credits: string[] }).credits).toEqual(['Mar (CC BY 4.0)']);
  });

  it('takes the best match from a query (scripts) and rejects unknown ids', async () => {
    const { env, state } = makeEnv();
    expect((await runTool('add_stock_video', { query: 'city night', start: 0, duration: 2.5 }, env)).ok).toBe(true);
    expect(state.clips[0].trimEnd).toBe(2.5);
    expect((await runTool('add_stock_video', { id: 'pexels:nope' }, env)).ok).toBe(false);
  });
});

describe('reel beats', () => {
  it('speaks, finds footage and adds a headline in sync, one undo step per beat', async () => {
    const { env, state, commits } = makeEnv();
    const first = await runTool('add_reel_beat', { text: 'El cafe es la bebida mas tomada del mundo.', query: 'coffee', headline: 'cafe' }, env);
    expect(first.ok, first.message).toBe(true);
    const second = await runTool('add_reel_beat', { text: 'Pero casi nadie sabe de donde viene.', query: 'coffee farm' }, env);
    expect(second.ok, second.message).toBe(true);
    expect(commits).toHaveLength(2);
    const voices = state.clips.filter((clip) => clip.kind === 'audio').sort((a, b) => a.startTime - b.startTime);
    expect(voices.map((clip) => [clip.trackId, clip.startTime])).toEqual([['audio-3', 0], ['audio-3', 3.5]]);
    const videos = state.clips.filter((clip) => clip.kind === 'video').sort((a, b) => a.startTime - b.startTime);
    expect(videos.map((clip) => [clip.trackId, clip.startTime, clip.trimEnd - clip.trimStart, clip.muted, clip.fit])).toEqual([
      ['video-1', 0, 3.5, true, 'cover'],
      ['video-1', 3.5, 3.5, true, 'cover'],
    ]);
    const headline = state.clips.find((clip) => clip.kind === 'motion')!;
    expect(headline.motion?.elements[0].text).toBe('CAFE');
    expect(headline.trimEnd).toBe(3.5);
  });

  it('shows code being typed and the rendered result as graphics inside a technical beat', async () => {
    const { env, state, commits } = makeEnv();
    const code = ['const precios = new Map();', "precios.set('pan', 1200);", "precios.set('leche', 990);"];
    const beat = await runTool('add_reel_beat', { text: 'Un Map guarda pares de clave y valor.', query: 'programmer typing laptop', code, codeTitle: 'app.js' }, env);
    expect(beat.ok, beat.message).toBe(true);
    const shown = await runTool('add_reel_beat', { text: 'Y asi se ve en la pagina.', query: 'code on monitor', result: { title: 'Precios', items: ['pan: 1200', 'leche: 990'] } }, env);
    expect(shown.ok, shown.message).toBe(true);
    expect(commits).toHaveLength(2);
    const window = state.clips.find((clip) => clip.motion?.template === 'code')!;
    expect([window.startTime, window.trimEnd]).toEqual([0, 3.5]);
    const lines = window.motion!.elements.filter((element) => element.id.startsWith('line-'));
    expect(lines.map((line) => line.text)).toEqual(code);
    // Every line starts typing before the voice of the beat ends, in monospace.
    expect(Math.max(...lines.map((line) => line.start ?? 0))).toBeLessThan(3.5);
    expect(lines[0].fontFamily).toContain('monospace');
    expect(window.motion!.elements.find((element) => element.id === 'file')?.text).toBe('app.js');
    const page = state.clips.find((clip) => clip.motion?.template === 'browser')!;
    expect(page.startTime).toBe(3.5);
    expect(page.motion!.elements.filter((element) => element.id.startsWith('item-')).map((element) => element.text)).toEqual(['pan: 1200', 'leche: 990']);
    const closing = await runTool('add_reel_beat', { text: 'Sigueme para mas trucos.', query: 'smiling developer', cta: 'Sigueme' }, env);
    expect(closing.ok, closing.message).toBe(true);
    const button = state.clips.find((clip) => clip.motion?.template === 'cta')!;
    expect([button.startTime, button.trimEnd]).toEqual([7, 3.5]);
    // A style recolors the accent only: the code keeps its font and syntax colors.
    expect((await runTool('apply_video_style', { style: 'collage' }, env)).ok).toBe(true);
    const styled = state.clips.find((clip) => clip.motion?.template === 'code')!;
    expect(styled.motion!.elements.find((element) => element.id === 'line-1')?.fontFamily).toContain('monospace');
  });

  it('draws an illustrated scene instead of footage, and puts captions on top', async () => {
    const { env, state, commits } = makeEnv();
    const beat = await runTool('add_reel_beat', { text: 'Sin camara, sin microfono y sin editar.', scene: { template: 'icon-cards', items: ['✗ Camara', '✗ Microfono', '✗ Edicion'], icons: ['camera', 'mic', 'scissors'] } }, env);
    expect(beat.ok, beat.message).toBe(true);
    expect(commits).toHaveLength(1);
    expect(state.clips.some((clip) => clip.kind === 'video')).toBe(false);
    const scene = state.clips.find((clip) => clip.motion?.template === 'icon-cards')!;
    expect([scene.startTime, scene.trimEnd]).toEqual([0, 3.5]);
    expect(scene.motion!.elements.filter((element) => element.type === 'icon' && element.id.startsWith('icon-')).map((element) => element.icon)).toEqual(['camera', 'mic', 'scissors']);
    expect((await runTool('add_reel_beat', { text: 'Solo una idea.' }, env)).ok).toBe(false);
    // No footage matched: a big animated icon instead of an empty frame.
    env.searchStock = async () => [];
    const bare = await runTool('add_reel_beat', { text: 'Toma agua cada manana.', query: 'drink water' }, env);
    expect(bare.message).toContain('big animated icon');
    expect(state.clips.filter((clip) => clip.motion?.template === 'icon-hero').at(-1)?.motion?.elements.find((element) => element.id === 'icon')?.icon).toBe('droplet');
    // Code beats carry their own graphic: no footage or scene needed.
    expect((await runTool('add_reel_beat', { text: 'Asi se crea.', code: ['const m = new Map();'] }, env)).ok).toBe(true);
    expect((await runTool('add_reel_beat', { text: 'Hola.', scene: { template: 'nope' } }, env)).ok).toBe(false);
    expect((await runTool('add_motion', { template: 'flow', items: ['Idea', 'Video'], icons: ['lightbulb', 'video'] }, env)).ok).toBe(true);
    expect((await runTool('add_motion', { elements: [{ type: 'icon', icon: 'nope', x: 0.5, y: 0.5, width: 0.1, height: 0.1 }] }, env)).ok).toBe(false);
  });

  it('tells a story beat with a 3D scene sized to the voice (times as fractions of the beat)', async () => {
    const { env, state, commits } = makeEnv();
    const story = {
      world: 'park',
      characters: [{ id: 'ana', x: -1, z: 0, color: '#e85d75', face: 'happy', faces: [{ t: 0.5, face: 'surprised' }], moves: [{ t: 1, x: 1, z: 0 }] }],
      camera: [
        { t: 0, position: [0, 3, 10], target: [0, 1.2, 0] },
        { t: 1, position: [0, 1.5, 4], target: [0, 1.3, 0] },
      ],
      flashes: [0.2],
    };
    const beat = await runTool('add_reel_beat', { text: 'Ana encontro un mapa en el parque.', story, headline: 'El mapa' }, env);
    expect(beat.ok, beat.message).toBe(true);
    expect(beat.message).toContain('3D story scene');
    expect(commits).toHaveLength(1);
    expect(state.clips.some((clip) => clip.kind === 'video')).toBe(false);
    const clip = state.clips.find((entry) => entry.motion?.scene3d)!;
    expect([clip.startTime, clip.trimEnd]).toEqual([0, 3.5]);
    const scene = clip.motion!.scene3d!;
    expect(scene.camera.map((key) => key.t)).toEqual([0, 3.5]);
    expect(scene.characters[0].faces?.[0].t).toBe(1.75);
    expect(scene.flashes).toEqual([0.7]);
    // The headline draws over the scene: its track is listed above the scene's.
    const order = state.tracks.map((track) => track.id);
    const headline = state.clips.find((entry) => entry.motion?.template === 'hook')!;
    expect(order.indexOf(headline.trackId)).toBeLessThan(order.indexOf(clip.trackId));
    // The next beat starts where this voice ends.
    const next = await runTool('add_reel_beat', { text: 'Y lo siguio.', story }, env);
    expect((next.data as { start: number }).start).toBe(3.5);
  });

  it('returns the footage recipe', async () => {
    const { env } = makeEnv();
    const guide = await runTool('get_story_guide', { kind: 'footage' }, env);
    expect(JSON.stringify(guide.data)).toContain('add_reel_beat');
  });
});

describe('adjustment layers', () => {
  it('adds a finishing layer over the whole project with color and effects, one commit', async () => {
    const { env, state, commits } = makeEnv();
    await runTool('add_reel_beat', { text: 'El cafe es la bebida mas tomada del mundo.', query: 'coffee', headline: 'cafe' }, env);
    const before = commits.length;
    const result = await runTool('add_adjustment_layer', { color: { vignette: 0.4 }, effects: [{ type: 'grain', params: { amount: 0.1 } }, { type: 'glitch' }] }, env);
    expect(result.ok, result.message).toBe(true);
    expect(commits.length).toBe(before + 1);
    const layer = state.clips.find((clip) => clip.kind === 'adjustment')!;
    expect([layer.startTime, layer.duration]).toEqual([0, 3.5]);
    expect(layer.adjustments?.vignette).toBe(0.4);
    expect(layer.effects?.map((effect) => effect.type)).toEqual(['grain', 'glitch']);
    expect(layer.effects?.[0].params.amount).toBe(0.1);
    expect((result.data as { effectIds: string[] }).effectIds).toHaveLength(2);
    // Above the headline: the first overlay track listed that is free in that range.
    const order = state.tracks.map((track) => track.id);
    const headline = state.clips.find((clip) => clip.kind === 'motion')!;
    expect(order.indexOf(layer.trackId)).toBeLessThan(order.indexOf(headline.trackId));
  });

  it('rejects unknown effect parameters without committing', async () => {
    const { env, commits } = makeEnv();
    const result = await runTool('add_adjustment_layer', { duration: 2, effects: [{ type: 'grain', params: { nope: 1 } }] }, env);
    expect(result.ok).toBe(false);
    expect(commits).toHaveLength(0);
  });
});

describe('timeline export for other editors', () => {
  it('downloads an FCPXML or EDL, and the media files on request, without committing', async () => {
    const { env, commits, downloads } = makeEnv();
    expect((await runTool('export_timeline', { format: 'fcpxml' }, env)).ok).toBe(false);
    await runTool('add_media', { mediaId: 'pool:a', start: 0 }, env);
    const before = commits.length;
    const fcpxml = await runTool('export_timeline', { format: 'fcpxml' }, env);
    expect(fcpxml.ok, fcpxml.message).toBe(true);
    const edl = await runTool('export_timeline', { format: 'edl', media: true }, env);
    expect(edl.ok, edl.message).toBe(true);
    expect(commits.length).toBe(before);
    expect(downloads[0]).toBe('prueba.fcpxml');
    expect(downloads[1]).toBe('prueba.edl');
    expect((edl.data as { media: string[] }).media).toEqual(['entrevista.webm']);
  });
});

describe('video styles', () => {
  it('lists every style with palette, fonts, animations and guidance', async () => {
    const { env } = makeEnv();
    const result = await runTool('list_video_styles', {}, env);
    const styles = (result.data as { styles: Array<{ id: string; palette: { accent: string }; guidance: string }> }).styles;
    expect(styles.length).toBeGreaterThanOrEqual(20);
    expect(styles.map((style) => style.id)).toEqual(expect.arrayContaining(['collage', 'futurista', 'neon', 'retro-vhs', 'vaporwave', 'minimal']));
    styles.forEach((style) => expect(style.guidance.length).toBeGreaterThan(40));
  });

  it('restyles texts, shapes and captions, adds background and finish, and replaces them on a second style', async () => {
    const { env, state, commits } = makeEnv();
    await runTool('add_motion', { template: 'title-card', title: 'Hola mundo', start: 0, duration: 3 }, env);
    expect((await runTool('add_captions', { captions: [{ text: 'Hola', start: 0, end: 1 }] }, env)).ok).toBe(true);
    const before = commits.length;
    const applied = await runTool('apply_video_style', { style: 'futurista' }, env);
    expect(applied.ok, applied.message).toBe(true);
    expect(commits.length).toBe(before + 1);
    const motion = state.clips.find((clip) => clip.kind === 'motion' && !clip.name.startsWith('Fondo'))!;
    const title = motion.motion!.elements.find((element) => element.type === 'text')!;
    expect(title.fontFamily).toContain('Courier New');
    expect(title.text).toBe('HOLA MUNDO');
    expect(title.color).toBe('#e0f2fe');
    const background = state.clips.find((clip) => clip.name.startsWith('Fondo de estilo'))!;
    expect(background.motion!.elements.length).toBeGreaterThan(10);
    expect(background.duration).toBe(3);
    const finish = state.clips.find((clip) => clip.name.startsWith('Acabado de estilo'))!;
    expect(finish.kind).toBe('adjustment');
    expect(finish.effects?.[0].type).toBe('glow');
    const caption = state.clips.find((clip) => clip.caption)!;
    expect(caption.color).toBe('#e0f2fe');

    await runTool('apply_video_style', { style: 'collage' }, env);
    expect(state.clips.filter((clip) => clip.name.startsWith('Fondo de estilo'))).toHaveLength(1);
    expect(state.clips.filter((clip) => clip.name.startsWith('Acabado de estilo'))).toHaveLength(1);
    expect(state.clips.find((clip) => clip.name.startsWith('Fondo de estilo'))!.name).toContain('Collage');
  });

  it('skips the background over footage unless asked, and refuses an empty timeline', async () => {
    const { env, state } = makeEnv();
    expect((await runTool('apply_video_style', { style: 'neon' }, env)).ok).toBe(false);
    await runTool('add_media', { mediaId: 'pool:a', start: 0 }, env);
    expect((await runTool('apply_video_style', { style: 'documental' }, env)).ok).toBe(true);
    expect(state.clips.some((clip) => clip.name.startsWith('Fondo de estilo'))).toBe(false);
    expect(state.clips.some((clip) => clip.name.startsWith('Acabado de estilo'))).toBe(true);
  });
});

describe('preview proxies', () => {
  it('turn on and off without touching the project', async () => {
    const { env, commits } = makeEnv([videoClip('v1', 0, 10)]);
    const on = await runTool('set_proxies', { enabled: true }, env);
    expect(on.ok, on.message).toBe(true);
    expect(on.message).toContain('1 ready');
    const off = await runTool('set_proxies', { enabled: false }, env);
    expect(off.message).toContain('original');
    expect(commits.length).toBe(0);
  });
});

describe('animated stickers', () => {
  it('find and add Noto emoji as a new clip or inside a motion clip, with credit', async () => {
    const { env, commits, state } = makeEnv([videoClip('v1', 0, 10)]);
    const found = await runTool('find_stickers', { query: 'fire' }, env);
    expect(found.message).toContain('🔥');
    const added = await runTool('add_sticker', { emoji: '🔥', start: 1, x: 0.7, y: 0.3, loop: 'float' }, env);
    expect(added.ok, added.message).toBe(true);
    expect(commits.length).toBe(1);
    const clip = state.clips.find((entry) => entry.kind === 'motion')!;
    expect(clip).toMatchObject({ startTime: 1, duration: 2.5 });
    expect(clip.motion!.elements[0]).toMatchObject({ type: 'lottie', x: 0.7, y: 0.3, loop: 'float', lottie: { emoji: '1f525' } });

    const inside = await runTool('add_sticker', { emoji: 'thumbs up', clipId: clip.id, start: 0.5, duration: 1 }, env);
    expect(inside.ok, inside.message).toBe(true);
    const second = state.clips.find((entry) => entry.id === clip.id)!.motion!.elements[1];
    expect(second).toMatchObject({ type: 'lottie', start: 0.5, end: 1.5, lottie: { emoji: '1f44d' } });

    // The project description names the sticker but never carries the animation data.
    const project = JSON.stringify((await runTool('get_project', {}, env)).data);
    expect(project).toContain('"sticker":"🔥"');
    expect(project).not.toContain('layers');
    const credits = await runTool('get_credits', {}, env);
    expect((credits.data as { credits: string[] }).credits).toEqual([expect.stringContaining('CC BY 4.0')]);
    expect((await runTool('add_sticker', { emoji: 'zzzz-not-an-emoji' }, env)).ok).toBe(false);
  });
});

describe('sequences', () => {
  it('makes a 9:16 cut of the open sequence, switches between them and deletes one', async () => {
    const { env, state } = makeEnv([videoClip('a', 0, 10)]);
    const listed = await runTool('list_sequences', {}, env);
    expect(listed.ok).toBe(true);
    expect((listed.data as { sequences: unknown[] }).sequences).toHaveLength(1);

    const created = await runTool('create_sequence', { name: 'Shorts', format: '9:16' }, env);
    expect(created).toMatchObject({ ok: true, data: { name: 'Shorts', format: '9:16', clips: 1, active: true } });
    expect(state.format).toBe('9:16');
    // Edits now land in the Shorts cut only.
    expect((await runTool('delete_clips', { clipIds: ['a'] }, env)).ok).toBe(true);
    expect(state.clips).toHaveLength(0);

    expect((await runTool('open_sequence', { sequence: 'principal' }, env)).ok).toBe(true);
    expect(state.format).toBe('16:9');
    expect(state.clips.map((clip) => clip.id)).toEqual(['a']);
    expect(describeProject(env.getState()).sequences?.map((sequence) => sequence.name)).toEqual(['Principal', 'Shorts']);

    expect((await runTool('rename_sequence', { sequence: 'Shorts', name: 'Reels' }, env)).ok).toBe(true);
    expect((await runTool('open_sequence', { sequence: 'nope' }, env)).ok).toBe(false);
    expect((await runTool('delete_sequence', { sequence: 'Reels' }, env)).ok).toBe(true);
    expect((await runTool('delete_sequence', { sequence: 'Principal' }, env)).ok).toBe(false);
  });

  it('starts an empty sequence', async () => {
    const { env, state } = makeEnv([videoClip('a', 0, 10)]);
    expect((await runTool('create_sequence', { from: 'empty' }, env))).toMatchObject({ ok: true, data: { clips: 0 } });
    expect(state.clips).toHaveLength(0);
  });
});

describe('sound effects', () => {
  it('places effects on free audio tracks, away from the voice track, and replaces automatic ones', async () => {
    const { env, state, commits } = makeEnv();
    await runTool('add_reel_beat', { text: 'Sin camara y sin editar.', scene: { template: 'icon-cards', items: ['✗ Camara', '✓ Ideas'] } }, env);
    await runTool('add_reel_beat', { text: 'Pide el video y listo.', scene: { template: 'checklist', items: ['Guion', 'Voz'] } }, env);
    const manual = await runTool('add_sfx', { sound: 'whoosh', times: [1, '00:00:02:00'] }, env);
    expect(manual.ok, manual.message).toBe(true);
    const whooshes = state.clips.filter((clip) => clip.name === 'SFX: Whoosh');
    // The loudest point lands on the time: the file starts a bit before.
    expect(whooshes.map((clip) => clip.startTime)).toEqual([0.666666667, 1.666666667].map((value) => Math.round(value * 30) / 30));
    expect(whooshes.every((clip) => clip.trackId !== 'audio-3')).toBe(true);
    const auto = await runTool('auto_sfx', {}, env);
    expect(auto.ok, auto.message).toBe(true);
    const first = state.clips.filter((clip) => clip.name.startsWith('SFX auto'));
    expect(first.some((clip) => clip.name.endsWith('Pop'))).toBe(true);
    expect(first.some((clip) => clip.name.endsWith('Clic'))).toBe(true);
    await runTool('auto_sfx', { density: 'light' }, env);
    const light = state.clips.filter((clip) => clip.name.startsWith('SFX auto'));
    expect(light.length).toBeLessThan(first.length);
    expect(light.every((clip) => clip.name.endsWith('Whoosh'))).toBe(true);
    await runTool('auto_sfx', { density: 'none' }, env);
    expect(state.clips.some((clip) => clip.name.startsWith('SFX auto'))).toBe(false);
    expect(state.clips.filter((clip) => clip.name === 'SFX: Whoosh')).toHaveLength(2);
    expect(commits).toHaveLength(6);
    expect((await runTool('add_sfx', { sound: 'boom', times: [1] }, env)).ok).toBe(false);
    expect((await runTool('auto_sfx', {}, makeEnv().env)).ok).toBe(false);
  });
});

describe('publishing', () => {
  it('downloads a cover and the post texts without changing the project', async () => {
    const { env, commits, downloads } = makeEnv([videoClip('a', 0, 10)]);
    const cover = await runTool('export_cover', { time: 2, title: 'Videos con IA\\ngratis' }, env);
    expect(cover.ok, cover.message).toBe(true);
    expect((await runTool('export_cover', { time: 99 }, env)).ok).toBe(false);
    const post = await runTool('export_post_copy', { title: 'Crea videos con IA', description: 'Sin camara.', hashtags: ['ia', '#reels'] }, env);
    expect(post.ok).toBe(true);
    expect((post.data as { posts: Array<{ network: string }> }).posts).toHaveLength(3);
    expect(downloads.map((name) => name.split('-').pop())).toEqual(['portada.jpg', 'publicacion.txt']);
    expect(commits).toHaveLength(0);
    expect((await runTool('export_cover', {}, makeEnv().env)).ok).toBe(false);
  });
});
