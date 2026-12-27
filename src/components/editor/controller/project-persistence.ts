import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { EDITOR_TRACKS } from '../../../features/editor/model/timeline/tracks';
import type { HistorySnapshot } from '../../../features/editor/hooks/use-editor-history';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { flushSync } from 'react-dom';
import { type NewSequenceMode } from '../chrome/SequenceTabs';
import {
  createSequenceId,
  duplicateSequenceData,
  emptySequenceData,
  findSequence,
  hydrateSequences,
  initialSequences,
  MAX_SEQUENCES,
  sequenceEnd,
  serializeSequences,
  uniqueSequenceName,
  type EditorSequence,
  type SequenceData,
} from '../../../features/editor/model/timeline/sequences';
import { type TimelineMarker } from '../../../features/editor/model/timeline/markers';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { studioStorage, type PoolAssetRecord, type ProjectRecord } from '../../../core/storage/studio-storage';
import { mediaStore } from '../../../core/storage/media-store';
import { draftIdFor } from '../../../features/editor/model/timeline/project-drafts';
import type { EditorClip, EditorTrackDefinition } from '../../../features/editor/types';
import { normalizeFps, type ProjectFps } from '../../../features/editor/model/timeline/time';
import { type MediaPoolEntry, blobKeys, poolTemplate } from '../editor-helpers';

export interface CreateProjectPersistenceDeps {
  clips: EditorClip[];
  clipsRef: RefObject<EditorClip[]>;
  collapsedTrackIds: Set<string>;
  currentProjectId: string | null;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  inPoint: number | null;
  lockedTrackIds: Set<string>;
  markers: TimelineMarker[];
  markersRef: RefObject<TimelineMarker[]>;
  mediaPool: MediaPoolEntry[];
  mediaPoolRef: RefObject<MediaPoolEntry[]>;
  mutedTrackIds: Set<string>;
  outPoint: number | null;
  pauseAllMedia: () => void;
  playhead: PlayheadStore;
  projectFormat: StudioFormat;
  projectFormatRef: RefObject<StudioFormat>;
  projectFps: ProjectFps;
  projectName: string;
  projects: ProjectRecord[];
  putHistory: (history: { undo: HistorySnapshot[]; redo: HistorySnapshot[] } | undefined) => void;
  releaseClipNodes: (targetClips: EditorClip[]) => void;
  removedPoolKeysRef: RefObject<Set<string>>;
  sanitizeText: (value: string) => string;
  savingProject: boolean;
  seekTo: (time: number) => void;
  sequencesRef: RefObject<EditorSequence[]>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setCollapsedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setInPoint: Dispatch<SetStateAction<number | null>>;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setLockedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setMarkerPopover: Dispatch<SetStateAction<{ id: string; left: number; top: number } | null>>;
  setMarkers: Dispatch<SetStateAction<TimelineMarker[]>>;
  setMediaPool: Dispatch<SetStateAction<MediaPoolEntry[]>>;
  setMutedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setOutPoint: Dispatch<SetStateAction<number | null>>;
  setProjectFormat: Dispatch<SetStateAction<StudioFormat>>;
  setProjectFps: Dispatch<SetStateAction<ProjectFps>>;
  setProjects: Dispatch<SetStateAction<ProjectRecord[]>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSelectedClipIds: Dispatch<SetStateAction<Set<string>>>;
  setSequences: Dispatch<SetStateAction<EditorSequence[]>>;
  setSoloTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setTrackDucking: Dispatch<SetStateAction<Record<string, number>>>;
  setTrackPans: Dispatch<SetStateAction<Record<string, number>>>;
  setTrackVolumes: Dispatch<SetStateAction<Record<string, number>>>;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  skipHistoryRef: RefObject<boolean>;
  snapEnabled: boolean;
  soloTrackIds: Set<string>;
  takeHistory: () => { undo: HistorySnapshot[]; redo: HistorySnapshot[] };
  totalDuration: number;
  trackDucking: Record<string, number>;
  trackPans: Record<string, number>;
  trackVolumes: Record<string, number>;
  tracks: EditorTrackDefinition[];
  tracksRef: RefObject<EditorTrackDefinition[]>;
}

export function createProjectPersistence(deps: CreateProjectPersistenceDeps) {
  const {
    clips,
    clipsRef,
    collapsedTrackIds,
    currentProjectId,
    endHistoryTransaction,
    ensureToast,
    inPoint,
    lockedTrackIds,
    markers,
    markersRef,
    mediaPool,
    mediaPoolRef,
    mutedTrackIds,
    outPoint,
    pauseAllMedia,
    playhead,
    projectFormat,
    projectFormatRef,
    projectFps,
    projectName,
    projects,
    putHistory,
    releaseClipNodes,
    removedPoolKeysRef,
    sanitizeText,
    savingProject,
    seekTo,
    sequencesRef,
    setClips,
    setCollapsedTrackIds,
    setInPoint,
    setIsPlaying,
    setLockedTrackIds,
    setMarkerPopover,
    setMarkers,
    setMediaPool,
    setMutedTrackIds,
    setOutPoint,
    setProjectFormat,
    setProjectFps,
    setProjects,
    setSelectedClipId,
    setSelectedClipIds,
    setSequences,
    setSoloTrackIds,
    setTrackDucking,
    setTrackPans,
    setTrackVolumes,
    setTracks,
    skipHistoryRef,
    snapEnabled,
    soloTrackIds,
    takeHistory,
    totalDuration,
    trackDucking,
    trackPans,
    trackVolumes,
    tracks,
    tracksRef,
  } = deps;

  function cleanClipForStorage(clip: EditorClip) {
    return { ...clip, url: undefined, blob: undefined, text: clip.text ? sanitizeText(clip.text) : clip.text };
  }

  /** The open timeline as sequence data (to stash it when another sequence opens). */
  function captureSequenceData(): SequenceData {
    return {
      format: projectFormat,
      fps: projectFps,
      markers: markersRef.current,
      inPoint,
      outPoint,
      tracks: tracksRef.current,
      trackVolumes,
      trackPans,
      trackDucking,
      mutedTrackIds: Array.from(mutedTrackIds),
      soloTrackIds: Array.from(soloTrackIds),
      lockedTrackIds: Array.from(lockedTrackIds),
      collapsedTrackIds: Array.from(collapsedTrackIds),
      clips: clipsRef.current,
    };
  }

  function applySequenceData(data: SequenceData) {
    const nextTracks = data.tracks.length ? data.tracks : [...EDITOR_TRACKS];
    setProjectFormat(data.format);
    projectFormatRef.current = data.format;
    setProjectFps(normalizeFps(data.fps));
    setMarkers(data.markers);
    markersRef.current = data.markers;
    setInPoint(data.inPoint);
    setOutPoint(data.outPoint);
    setMarkerPopover(null);
    setTracks(nextTracks);
    tracksRef.current = nextTracks;
    setTrackVolumes(data.trackVolumes);
    setTrackPans(data.trackPans);
    setTrackDucking(data.trackDucking);
    setMutedTrackIds(new Set(data.mutedTrackIds));
    setSoloTrackIds(new Set(data.soloTrackIds));
    setLockedTrackIds(new Set(data.lockedTrackIds));
    setCollapsedTrackIds(new Set(data.collapsedTrackIds));
    setClips(data.clips);
    clipsRef.current = data.clips;
    setSelectedClipIds(new Set());
    setSelectedClipId(data.clips[0]?.id ?? null);
  }

  /**
   * Opens `targetId` from `list` (the current list, maybe with a new sequence): the open
   * timeline and its undo history are stashed, the target's come back.
   */
  function openSequenceFrom(list: EditorSequence[], targetId: string, message?: string) {
    const target = list.find((sequence) => sequence.id === targetId);
    if (!target?.data) {
      return false;
    }
    endHistoryTransaction();
    pauseAllMedia();
    const current = captureSequenceData();
    const history = takeHistory();
    releaseClipNodes(clipsRef.current);
    const next: EditorSequence[] = list.map((sequence) =>
      sequence.id === targetId
        ? { id: sequence.id, name: sequence.name, data: null }
        : !sequence.data
          ? { ...sequence, data: current, history }
          : sequence,
    );
    // The ref first: URL guards must already see the stashed timeline.
    sequencesRef.current = next;
    flushSync(() => {
      setIsPlaying(false);
      setSequences(next);
      applySequenceData(target.data!);
    });
    putHistory(target.history);
    flushSync(() => seekTo(Math.min(playhead.get(), sequenceEnd(target.data!.clips))));
    ensureToast(message ?? t('Secuencia "{name}" abierta.', { name: target.name }));
    return true;
  }

  function openSequence(ref: string) {
    const target = findSequence(sequencesRef.current, ref);
    if (!target) {
      return null;
    }
    if (target.data) {
      openSequenceFrom(sequencesRef.current, target.id);
    }
    return target;
  }

  /** A new sequence (a copy of the open one, maybe in another format, or empty), opened at once. */
  function createSequence(mode: NewSequenceMode, name?: string) {
    const list = sequencesRef.current;
    if (list.length >= MAX_SEQUENCES) {
      ensureToast(t('Maximo {MAX_SEQUENCES} secuencias por proyecto.', { MAX_SEQUENCES }));
      return null;
    }
    const current = captureSequenceData();
    const activeName = list.find((sequence) => !sequence.data)?.name ?? 'Secuencia';
    const data =
      mode.kind === 'duplicate' ? duplicateSequenceData(current, mode.format) : emptySequenceData(current, mode.format);
    const fallback =
      mode.kind === 'duplicate'
        ? mode.format && mode.format !== current.format
          ? `${activeName} ${mode.format}`
          : `${activeName} (copia)`
        : undefined;
    const entry: EditorSequence = { id: createSequenceId(), name: uniqueSequenceName(list, name ?? fallback), data };
    openSequenceFrom(
      [...list, entry],
      entry.id,
      `Secuencia "${entry.name}" creada${data.format !== current.format ? ` en ${data.format}` : ''}.`,
    );
    return entry;
  }

  function renameSequence(id: string, name: string) {
    const list = sequencesRef.current;
    const target = list.find((sequence) => sequence.id === id);
    const others = list.filter((sequence) => sequence.id !== id);
    if (!target || !name.trim()) {
      return null;
    }
    const finalName = uniqueSequenceName(others, name);
    const next = list.map((sequence) => (sequence.id === id ? { ...sequence, name: finalName } : sequence));
    sequencesRef.current = next;
    flushSync(() => setSequences(next));
    return finalName;
  }

  /** Removes a sequence (opening a neighbour first if it is the open one). Not undoable. */
  function deleteSequence(id: string) {
    const list = sequencesRef.current;
    const index = list.findIndex((sequence) => sequence.id === id);
    if (index === -1 || list.length <= 1) {
      return false;
    }
    if (!list[index].data) {
      openSequenceFrom(list, (list[index + 1] ?? list[index - 1]).id);
    }
    const name = list[index].name;
    // Object URLs of the removed timeline are left alone: the media pool may still show them.
    const next = sequencesRef.current.filter((sequence) => sequence.id !== id);
    sequencesRef.current = next;
    flushSync(() => setSequences(next));
    ensureToast(t('Secuencia "{name}" eliminada.', { name }));
    return true;
  }

  /** The sequence list for the AI tools (the open one from the live refs). */
  function describeSequences() {
    return sequencesRef.current.map((sequence) => {
      const sequenceClips = sequence.data?.clips ?? clipsRef.current;
      return {
        id: sequence.id,
        name: sequence.name,
        active: !sequence.data,
        format: sequence.data?.format ?? projectFormatRef.current,
        duration: sequenceEnd(sequenceClips),
        clips: sequenceClips.length,
      };
    });
  }

  /** Clips of the sequences that are not open (for saving and .srproj files). */
  function stashedSequenceClips() {
    return sequencesRef.current.flatMap((sequence) => sequence.data?.clips ?? []);
  }

  /** Stores media of stashed sequences that is not in the media store yet. */
  async function persistStashedSequences() {
    const list = sequencesRef.current;
    let changed = false;
    const next: EditorSequence[] = [];
    for (const sequence of list) {
      if (!sequence.data || sequence.data.clips.every((clip) => clip.assetId || !clip.blob)) {
        next.push(sequence);
        continue;
      }
      next.push({ ...sequence, data: { ...sequence.data, clips: await ensureClipAssets(sequence.data.clips) } });
      changed = true;
    }
    if (changed) {
      sequencesRef.current = next;
      setSequences(next);
    }
  }

  function restoreSequences(project: ProjectRecord, files: Map<string, Blob>) {
    const urls = new Map<Blob, string>();
    const restored = hydrateSequences(project.sequences, files, (blob) => {
      let url = urls.get(blob);
      if (!url) {
        url = URL.createObjectURL(blob);
        urls.set(blob, url);
      }
      return url;
    });
    const next = restored ?? initialSequences();
    sequencesRef.current = next;
    setSequences(next);
  }

  function createProjectRecord(id: string, name: string, createdAt = new Date().toISOString()): ProjectRecord {
    return {
      id,
      name,
      createdAt,
      updatedAt: new Date().toISOString(),
      duration: totalDuration,
      format: projectFormat,
      fps: projectFps,
      markers,
      inPoint,
      outPoint,
      tracks,
      trackVolumes,
      trackPans,
      trackDucking,
      mutedTrackIds: Array.from(mutedTrackIds),
      soloTrackIds: Array.from(soloTrackIds),
      lockedTrackIds: Array.from(lockedTrackIds),
      snapEnabled,
      collapsedTrackIds: Array.from(collapsedTrackIds),
      clips: clips.map(cleanClipForStorage),
      sequences:
        sequencesRef.current.length > 1 ? serializeSequences(sequencesRef.current, cleanClipForStorage) : undefined,
      poolAssets: mediaPool.flatMap((entry) =>
        entry.template.assetId ? [poolAssetRecord(entry, entry.template.assetId)] : [],
      ),
    };
  }

  function poolAssetRecord(entry: MediaPoolEntry, assetId: string): PoolAssetRecord {
    return { assetId, name: entry.template.name, kind: entry.template.kind, duration: entry.template.duration };
  }

  /**
   * Pool media for a save or .srproj: copies media that is not yet in the local store and
   * returns every entry (used on the timeline or not) with its blob.
   */
  async function collectPoolAssets(persistedClips: EditorClip[]) {
    const assetByBlob = new Map<Blob, string>();
    persistedClips.forEach((clip) => clip.blob && clip.assetId && assetByBlob.set(clip.blob, clip.assetId));
    const result: Array<{ record: PoolAssetRecord; blob: Blob }> = [];
    const assigned = new Map<string, string>();
    for (const entry of mediaPoolRef.current) {
      const blob = entry.template.blob;
      if (!blob) {
        continue;
      }
      let assetId = entry.template.assetId ?? assetByBlob.get(blob);
      if (!assetId) {
        assetId = (await mediaStore.putBlob(blob, { name: entry.template.name })).id;
        assetByBlob.set(blob, assetId);
      }
      if (assetId !== entry.template.assetId) {
        assigned.set(entry.key, assetId);
      }
      result.push({ record: poolAssetRecord(entry, assetId), blob });
    }
    if (assigned.size > 0) {
      setMediaPool((current) =>
        current.map((entry) =>
          assigned.has(entry.key)
            ? { ...entry, template: { ...entry.template, assetId: assigned.get(entry.key) } }
            : entry,
        ),
      );
    }
    return result;
  }

  /** Replaces the pool with a loaded project's media (clips add their own entries after). */
  function restorePool(records: PoolAssetRecord[], files: Map<string, Blob>) {
    mediaPoolRef.current.forEach((entry) => entry.template.url && URL.revokeObjectURL(entry.template.url));
    removedPoolKeysRef.current.clear();
    const entries: MediaPoolEntry[] = [];
    for (const record of records) {
      const blob = files.get(record.assetId);
      if (!blob || entries.some((entry) => entry.key === record.assetId)) {
        continue;
      }
      // Same key as the clips that share this Blob (see poolKeyFor).
      blobKeys.set(blob, record.assetId);
      entries.push({ key: record.assetId, template: poolTemplate(record.assetId, blob, record) });
    }
    setMediaPool(entries);
  }

  /** Copies media of clips that are not yet in the local media store (e.g. after a failed import copy). */
  async function ensureClipAssets(currentClips: EditorClip[]) {
    const assetIdByBlob = new Map<Blob, string>();
    let changed = false;
    const next: EditorClip[] = [];

    for (const clip of currentClips) {
      if (clip.assetId || !clip.blob) {
        next.push(clip);
        continue;
      }

      let assetId = assetIdByBlob.get(clip.blob);
      if (!assetId) {
        assetId = (await mediaStore.putBlob(clip.blob, { name: clip.name })).id;
        assetIdByBlob.set(clip.blob, assetId);
      }
      next.push({ ...clip, assetId });
      changed = true;
    }

    if (changed) {
      const byClipId = new Map(next.map((clip) => [clip.id, clip.assetId]));
      skipHistoryRef.current = true;
      setClips((current) => current.map((clip) => (clip.assetId ? clip : { ...clip, assetId: byClipId.get(clip.id) })));
      skipHistoryRef.current = false;
    }

    return next;
  }

  async function autoSaveProject() {
    if ((clips.length === 0 && stashedSequenceClips().length === 0) || savingProject) {
      return;
    }

    // Autosave writes a separate draft: it never overwrites the saved project.
    const draftId = draftIdFor(currentProjectId);
    const existingDraft = projects.find((project) => project.id === draftId);
    const record: ProjectRecord = {
      ...createProjectRecord(draftId, projectName || t('Proyecto sin titulo'), existingDraft?.createdAt),
      draftOf: currentProjectId,
    };

    try {
      // Only the project document is written; media already lives in the media store.
      await studioStorage.saveProject(record);
      setProjects((current) =>
        [record, ...current.filter((project) => project.id !== record.id)].sort(
          (a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt),
        ),
      );
    } catch {
      // Auto-save must not interrupt the editing workflow.
    }
  }

  return {
    cleanClipForStorage,
    captureSequenceData,
    applySequenceData,
    openSequenceFrom,
    openSequence,
    createSequence,
    renameSequence,
    deleteSequence,
    describeSequences,
    stashedSequenceClips,
    persistStashedSequences,
    restoreSequences,
    createProjectRecord,
    poolAssetRecord,
    collectPoolAssets,
    restorePool,
    ensureClipAssets,
    autoSaveProject,
  };
}
