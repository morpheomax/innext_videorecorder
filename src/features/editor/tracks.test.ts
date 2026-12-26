import { describe, expect, it } from 'vitest';
import { EDITOR_TRACKS, insertTrack } from './tracks';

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
