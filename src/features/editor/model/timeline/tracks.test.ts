import { describe, expect, it } from 'vitest';
import { EDITOR_TRACKS, insertTrack, overlayTracksOnTop } from './tracks';
import type { EditorClip, EditorTrackDefinition } from '../../types';

describe('insertTrack', () => {
  it('puts a new track on top of its group', () => {
    const ids = (kind: 'overlay' | 'video' | 'audio') => insertTrack(EDITOR_TRACKS, { id: 'new', label: 'new', kind }).map((track) => track.id);
    expect(ids('overlay').slice(0, 2)).toEqual(['new', 'overlay-1']);
    expect(ids('video').indexOf('new')).toBe(ids('video').indexOf('video-3') - 1);
    expect(ids('audio').indexOf('new')).toBe(ids('audio').indexOf('audio-1') - 1);
  });

  it('keeps overlays above video when the group is empty', () => {
    const noOverlay = EDITOR_TRACKS.filter((track) => track.kind !== 'overlay');
    expect(insertTrack(noOverlay, { id: 'new', label: 'new', kind: 'overlay' })[0].id).toBe('new');
    const noVideo = EDITOR_TRACKS.filter((track) => track.kind !== 'video');
    const withVideo = insertTrack(noVideo, { id: 'new', label: 'new', kind: 'video' }).map((track) => track.id);
    expect(withVideo.indexOf('new')).toBe(withVideo.indexOf('audio-1') - 1);
  });
});

describe('overlayTracksOnTop', () => {
  const tracks: EditorTrackDefinition[] = [
    { id: 'o-top', label: 'T3', kind: 'overlay' },
    { id: 'o-mid', label: 'T2', kind: 'overlay' },
    { id: 'overlay-1', label: 'T1', kind: 'overlay' },
    ...EDITOR_TRACKS.filter((track) => track.kind !== 'overlay'),
  ];
  const clip = (trackId: string, startTime: number, length: number): EditorClip =>
    ({ id: `${trackId}-${startTime}`, name: 'c', kind: 'motion', trackId, startTime, trimStart: 0, trimEnd: length, duration: length, volume: 1, muted: false }) as EditorClip;

  it('lists only the free tracks above what already shows at that time', () => {
    const clips = [clip('o-mid', 0, 10)];
    expect(overlayTracksOnTop(tracks, clips, 2, 4)).toEqual(['o-top']);
    expect(overlayTracksOnTop(tracks, clips, 10, 12)).toEqual(['o-top', 'o-mid', 'overlay-1']);
  });

  it('asks for a new track when the top one is busy, and skips locked tracks', () => {
    expect(overlayTracksOnTop(tracks, [clip('o-top', 0, 10)], 1, 2)).toEqual([]);
    expect(overlayTracksOnTop(tracks, [clip('overlay-1', 0, 10)], 1, 2, ['o-top'])).toEqual(['o-mid']);
  });
});
