import { t } from '../../../../i18n';
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import type { EditorClip, EditorTrackDefinition } from '../../types';
import type { HistorySnapshot } from '../../hooks/use-editor-history';
import type { TimelineMarker } from './markers';

/**
 * Several timelines in one project (the long version, the Shorts cut...). The editor keeps
 * the active sequence in its usual state; every other sequence waits here as plain data,
 * with its own undo history, and swaps in when the user opens it.
 */
export interface SequenceData {
  format: StudioFormat;
  fps: number;
  markers: TimelineMarker[];
  inPoint: number | null;
  outPoint: number | null;
  tracks: EditorTrackDefinition[];
  trackVolumes: Record<string, number>;
  trackPans: Record<string, number>;
  trackDucking: Record<string, number>;
  mutedTrackIds: string[];
  soloTrackIds: string[];
  lockedTrackIds: string[];
  collapsedTrackIds: string[];
  clips: EditorClip[];
}

/** Undo/redo stacks of a sequence that is not open. */
export interface SequenceHistory {
  undo: HistorySnapshot[];
  redo: HistorySnapshot[];
}

export interface EditorSequence {
  id: string;
  name: string;
  /** Null for the open sequence: its data lives in the editor state. */
  data: SequenceData | null;
  history?: SequenceHistory;
}

export type StoredClip = Omit<EditorClip, 'url' | 'blob'>;

/** How a sequence is saved inside a project (the open one carries no data: it is the project's own fields). */
export interface StoredSequence {
  id: string;
  name: string;
  data?: Omit<SequenceData, 'clips'> & { clips: StoredClip[] };
}

export const DEFAULT_SEQUENCE_NAME = t('Principal');
export const MAX_SEQUENCES = 12;

let sequenceCounter = 0;
export function createSequenceId() {
  sequenceCounter += 1;
  return `seq-${Date.now().toString(36)}-${sequenceCounter}`;
}

export function initialSequences(): EditorSequence[] {
  return [{ id: 'seq-main', name: DEFAULT_SEQUENCE_NAME, data: null }];
}

/** A name not used yet: "Secuencia 2", "Shorts (2)"... */
export function uniqueSequenceName(sequences: Array<Pick<EditorSequence, 'name'>>, wanted?: string) {
  const taken = new Set(sequences.map((sequence) => sequence.name.trim().toLowerCase()));
  const base = wanted?.trim().slice(0, 60);
  if (base) {
    if (!taken.has(base.toLowerCase())) {
      return base;
    }
    for (let index = 2; ; index += 1) {
      const candidate = `${base} (${index})`;
      if (!taken.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
  }
  for (let index = sequences.length + 1; ; index += 1) {
    const candidate = `Secuencia ${index}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
}

/** Finds a sequence by id, or by name ignoring case. */
export function findSequence<T extends Pick<EditorSequence, 'id' | 'name'>>(sequences: T[], ref: string | undefined | null) {
  if (!ref) {
    return undefined;
  }
  const needle = ref.trim().toLowerCase();
  return sequences.find((sequence) => sequence.id === ref) ?? sequences.find((sequence) => sequence.name.trim().toLowerCase() === needle);
}

/** An empty timeline that keeps the track layout of `like` (without clips, marks or mix). */
export function emptySequenceData(like: SequenceData, format?: StudioFormat): SequenceData {
  return {
    ...like,
    format: format ?? like.format,
    markers: [],
    inPoint: null,
    outPoint: null,
    trackVolumes: {},
    trackPans: {},
    trackDucking: {},
    mutedTrackIds: [],
    soloTrackIds: [],
    lockedTrackIds: [],
    collapsedTrackIds: [],
    tracks: like.tracks.map((track) => ({ ...track })),
    clips: [],
  };
}

/** A full copy (clips keep their media, ids and links, so effects and transitions survive). */
export function duplicateSequenceData(source: SequenceData, format?: StudioFormat): SequenceData {
  return {
    ...source,
    format: format ?? source.format,
    markers: source.markers.map((marker) => ({ ...marker })),
    tracks: source.tracks.map((track) => ({ ...track })),
    trackVolumes: { ...source.trackVolumes },
    trackPans: { ...source.trackPans },
    trackDucking: { ...source.trackDucking },
    mutedTrackIds: [...source.mutedTrackIds],
    soloTrackIds: [...source.soloTrackIds],
    lockedTrackIds: [...source.lockedTrackIds],
    collapsedTrackIds: [...source.collapsedTrackIds],
    clips: source.clips.map((clip) => ({ ...clip })),
  };
}

export function sequenceEnd(clips: Array<Pick<EditorClip, 'startTime' | 'duration'>>) {
  return clips.reduce((end, clip) => Math.max(end, clip.startTime + clip.duration), 0);
}

/** Every object URL a stashed sequence (or its history) can still show. */
export function stashedSequenceUrls(sequences: EditorSequence[]) {
  const urls = new Set<string>();
  const add = (clips: EditorClip[]) => clips.forEach((clip) => clip.url && urls.add(clip.url));
  for (const sequence of sequences) {
    if (sequence.data) {
      add(sequence.data.clips);
    }
    sequence.history?.undo.forEach((step) => add(step.clips));
    sequence.history?.redo.forEach((step) => add(step.clips));
  }
  return urls;
}

/** Saves the sequence list: the open one is only named, the others carry their timeline. */
export function serializeSequences(sequences: EditorSequence[], cleanClip: (clip: EditorClip) => StoredClip): StoredSequence[] {
  return sequences.map((sequence) =>
    sequence.data
      ? { id: sequence.id, name: sequence.name, data: { ...sequence.data, clips: sequence.data.clips.map(cleanClip) } }
      : { id: sequence.id, name: sequence.name },
  );
}

/**
 * Restores a saved sequence list. Media comes from `files` (by asset id); `urlFor` creates
 * (or reuses) the object URL of a blob. Returns null when the project has a single sequence.
 */
export function hydrateSequences(
  stored: StoredSequence[] | undefined,
  files: Map<string, Blob>,
  urlFor: (blob: Blob) => string,
): EditorSequence[] | null {
  if (!Array.isArray(stored) || stored.length === 0) {
    return null;
  }
  const seen = new Set<string>();
  const list: EditorSequence[] = [];
  let open = 0;
  for (const entry of stored) {
    if (!entry || typeof entry.id !== 'string' || seen.has(entry.id)) {
      continue;
    }
    seen.add(entry.id);
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 60) : uniqueSequenceName(list);
    if (!entry.data) {
      if (open === 0) {
        list.push({ id: entry.id, name, data: null });
        open += 1;
      }
      continue;
    }
    const clips: EditorClip[] = (Array.isArray(entry.data.clips) ? entry.data.clips : []).map((clip) => {
      const blob = clip.assetId ? files.get(clip.assetId) : undefined;
      return { ...clip, blob, url: blob ? urlFor(blob) : undefined };
    });
    list.push({ id: entry.id, name, data: { ...entry.data, clips } });
  }
  if (open === 0) {
    // A damaged list without the open sequence: the project's own fields become "Principal".
    list.unshift({ id: createSequenceId(), name: uniqueSequenceName(list, DEFAULT_SEQUENCE_NAME), data: null });
  }
  return list.length > 1 ? list : null;
}

/** Asset ids used by stored sequences (so saving, cleanup and .srproj keep their media). */
export function storedSequenceAssetIds(stored: StoredSequence[] | undefined) {
  const ids = new Set<string>();
  (stored ?? []).forEach((sequence) => sequence.data?.clips?.forEach((clip) => clip.assetId && ids.add(clip.assetId)));
  return ids;
}

/** Maps asset ids of stored sequences (used when a .srproj is imported into this browser). */
export function remapSequenceAssets(stored: StoredSequence[] | undefined, map: (assetId: string) => string | undefined) {
  return stored?.map((sequence) =>
    sequence.data
      ? { ...sequence, data: { ...sequence.data, clips: sequence.data.clips.map((clip) => ({ ...clip, assetId: clip.assetId ? (map(clip.assetId) ?? clip.assetId) : undefined })) } }
      : sequence,
  );
}
