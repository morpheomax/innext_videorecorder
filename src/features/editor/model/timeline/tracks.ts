import { t } from '../../../../i18n';
import { clipEnd, isOverlayClip } from './timeline-utils';
import type { EditorClip, EditorTrackDefinition, EditorTrackId } from '../../types';

export const EDITOR_TRACKS: EditorTrackDefinition[] = [
  { id: 'overlay-1', label: t('T1 Texto'), kind: 'overlay' },
  { id: 'video-3', label: t('V3 Imagenes'), kind: 'video' },
  { id: 'video-2', label: t('V2 B-roll'), kind: 'video' },
  { id: 'video-1', label: t('V1 Principal'), kind: 'video' },
  { id: 'audio-1', label: t('A1 Audio'), kind: 'audio' },
  { id: 'audio-2', label: t('A2 Musica'), kind: 'audio' },
  { id: 'audio-3', label: t('A3 Voz'), kind: 'audio' },
];

export function getTrackDefinition(trackId: EditorTrackId) {
  return EDITOR_TRACKS.find((track) => track.id === trackId) ?? EDITOR_TRACKS[0];
}

export function getTrackOrder(trackId: EditorTrackId) {
  return EDITOR_TRACKS.findIndex((track) => track.id === trackId);
}

export function getTrackEnd(clips: EditorClip[], trackId: EditorTrackId) {
  return clips
    .filter((clip) => clip.trackId === trackId)
    .reduce((max, clip) => Math.max(max, clip.startTime + (clip.trimEnd - clip.trimStart)), 0);
}

export function getDefaultTrackId(kind: EditorClip['kind']): EditorTrackId {
  if (kind === 'audio') {
    return 'audio-1';
  }

  if (isOverlayClip({ kind })) {
    return 'overlay-1';
  }

  return 'video-1';
}

export function getCompatibleTrackIds(kind: EditorClip['kind']) {
  if (kind === 'audio') {
    return EDITOR_TRACKS.filter((track) => track.kind === 'audio').map((track) => track.id);
  }

  if (isOverlayClip({ kind })) {
    return EDITOR_TRACKS.filter((track) => track.kind === 'overlay').map((track) => track.id);
  }

  return EDITOR_TRACKS.filter((track) => track.kind === 'video').map((track) => track.id);
}

/**
 * Track list with `track` on top of its group (upper rows draw over lower ones, so a new
 * overlay or video track must not land under the main video).
 */
export function insertTrack(tracks: EditorTrackDefinition[], track: EditorTrackDefinition, position: 'top' | 'bottom' | 'lowest' = 'top') {
  if (position === 'lowest') {
    // Under every picture track (video included), above the audio: a backdrop for gaps in the footage.
    const firstAudio = tracks.findIndex((entry) => entry.kind === 'audio');
    return firstAudio === -1 ? [...tracks, track] : [...tracks.slice(0, firstAudio), track, ...tracks.slice(firstAudio)];
  }
  const sameKind = tracks.findIndex((entry) => entry.kind === track.kind);
  if (position === 'bottom' && sameKind !== -1) {
    // Below the last track of its kind: drawn under everything else of that kind (style backgrounds).
    let last = sameKind;
    tracks.forEach((entry, index) => {
      if (entry.kind === track.kind) last = index;
    });
    return [...tracks.slice(0, last + 1), track, ...tracks.slice(last + 1)];
  }
  let index = sameKind;
  if (index === -1) {
    // No track of that kind yet: overlays go first, video above the audio, audio last.
    index = track.kind === 'overlay' ? 0 : track.kind === 'video' ? tracks.findIndex((entry) => entry.kind === 'audio') : -1;
  }
  return index === -1 ? [...tracks, track] : [...tracks.slice(0, index), track, ...tracks.slice(index)];
}

/**
 * Overlay tracks where a new graphic stays visible between `start` and `end`: the free overlay
 * tracks above the first one that already shows something then, top first. Empty when a new
 * track is needed on top. `unavailable` lists locked or reserved tracks.
 */
export function overlayTracksOnTop(tracks: EditorTrackDefinition[], clips: EditorClip[], start: number, end: number, unavailable: string[] = []) {
  const found: string[] = [];
  for (const track of tracks) {
    if (track.kind !== 'overlay') {
      continue;
    }
    if (clips.some((clip) => clip.trackId === track.id && clip.startTime < end - 1e-6 && clipEnd(clip) > start + 1e-6)) {
      break;
    }
    if (!unavailable.includes(track.id)) {
      found.push(track.id);
    }
  }
  return found;
}
