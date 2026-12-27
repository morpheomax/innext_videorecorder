import { describe, expect, it } from 'vitest';
import type { EditorClip } from '../../types';
import { EDITOR_TRACKS } from './tracks';
import {
  duplicateSequenceData,
  emptySequenceData,
  findSequence,
  hydrateSequences,
  remapSequenceAssets,
  serializeSequences,
  stashedSequenceUrls,
  storedSequenceAssetIds,
  uniqueSequenceName,
  type SequenceData,
} from './sequences';

const clip = (id: string, extra: Partial<EditorClip> = {}): EditorClip => ({ id, name: id, kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 5, duration: 5, volume: 1, muted: false, ...extra });

const data = (clips: EditorClip[]): SequenceData => ({
  format: '16:9',
  fps: 30,
  markers: [{ id: 'm', time: 1, label: 'Inicio', color: 'sky' } as SequenceData['markers'][number]],
  inPoint: 1,
  outPoint: 4,
  tracks: [...EDITOR_TRACKS],
  trackVolumes: { 'audio-1': 0.5 },
  trackPans: {},
  trackDucking: {},
  mutedTrackIds: ['audio-2'],
  soloTrackIds: [],
  lockedTrackIds: [],
  collapsedTrackIds: [],
  clips,
});

describe('sequences', () => {
  it('names new sequences without repeats', () => {
    expect(uniqueSequenceName([{ name: 'Principal' }])).toBe('Secuencia 2');
    expect(uniqueSequenceName([{ name: 'Principal' }, { name: 'Shorts' }], 'shorts')).toBe('shorts (2)');
    expect(uniqueSequenceName([{ name: 'Principal' }], 'Reels')).toBe('Reels');
  });

  it('finds a sequence by id or by name', () => {
    const list = [{ id: 'seq-a', name: 'Principal' }, { id: 'seq-b', name: 'Shorts 9:16' }];
    expect(findSequence(list, 'seq-b')?.name).toBe('Shorts 9:16');
    expect(findSequence(list, ' shorts 9:16 ')?.id).toBe('seq-b');
    expect(findSequence(list, 'nope')).toBeUndefined();
  });

  it('duplicates in another format and empties without sharing state', () => {
    const source = data([clip('a', { url: 'blob:a' })]);
    const copy = duplicateSequenceData(source, '9:16');
    expect(copy.format).toBe('9:16');
    expect(copy.clips[0]).not.toBe(source.clips[0]);
    expect(copy.clips[0].url).toBe('blob:a');
    copy.trackVolumes['audio-1'] = 1;
    expect(source.trackVolumes['audio-1']).toBe(0.5);
    const empty = emptySequenceData(source);
    expect(empty).toMatchObject({ format: '16:9', clips: [], markers: [], inPoint: null, outPoint: null, mutedTrackIds: [] });
    expect(empty.tracks.map((track) => track.id)).toEqual(source.tracks.map((track) => track.id));
  });

  it('saves stashed sequences without media and restores them with it', () => {
    const blob = new Blob(['x'], { type: 'video/mp4' });
    const stored = serializeSequences(
      [
        { id: 'seq-a', name: 'Principal', data: null },
        { id: 'seq-b', name: 'Shorts', data: { ...data([clip('a', { assetId: 'asset-1', blob, url: 'blob:old' })]), format: '9:16' } },
      ],
      ({ url: _url, blob: _blob, ...rest }) => rest,
    );
    expect(stored[0]).toEqual({ id: 'seq-a', name: 'Principal' });
    expect(stored[1].data?.clips[0]).not.toHaveProperty('blob');
    expect([...storedSequenceAssetIds(stored)]).toEqual(['asset-1']);

    const restored = hydrateSequences(JSON.parse(JSON.stringify(stored)), new Map([['asset-1', blob]]), () => 'blob:new');
    expect(restored?.map((sequence) => [sequence.name, Boolean(sequence.data)])).toEqual([['Principal', false], ['Shorts', true]]);
    expect(restored?.[1].data?.clips[0]).toMatchObject({ blob, url: 'blob:new', assetId: 'asset-1' });
    expect([...stashedSequenceUrls(restored!)]).toEqual(['blob:new']);

    expect(remapSequenceAssets(stored, (id) => (id === 'asset-1' ? 'asset-9' : undefined))?.[1].data?.clips[0].assetId).toBe('asset-9');
  });

  it('treats a missing or single list as one sequence and repairs a list without the open one', () => {
    expect(hydrateSequences(undefined, new Map(), () => '')).toBeNull();
    expect(hydrateSequences([{ id: 'only', name: 'Principal' }], new Map(), () => '')).toBeNull();
    const repaired = hydrateSequences([{ id: 'seq-b', name: 'Shorts', data: { ...data([]), clips: [] } }], new Map(), () => '');
    expect(repaired?.map((sequence) => [sequence.name, Boolean(sequence.data)])).toEqual([['Principal', false], ['Shorts', true]]);
  });
});
