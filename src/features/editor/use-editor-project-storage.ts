import type { Dispatch, RefObject, SetStateAction } from 'react';
import { studioStorage, type ProjectRecord } from '../../core/storage/studio-storage';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { EDITOR_TRACKS } from './tracks';
import { draftIdFor, isDraftProject } from './project-drafts';
import type { EditorClip, EditorTrackDefinition } from './types';

interface UseEditorProjectStorageOptions {
  clips: EditorClip[];
  projectName: string;
  currentProjectId: string | null;
  projects: ProjectRecord[];
  createRecord: (id: string, name: string, createdAt?: string) => ProjectRecord;
  setProjectName: Dispatch<SetStateAction<string>>;
  setCurrentProjectId: Dispatch<SetStateAction<string | null>>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setProjectFormat: Dispatch<SetStateAction<StudioFormat>>;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  setTrackVolumes: Dispatch<SetStateAction<Record<string, number>>>;
  setTrackPans: Dispatch<SetStateAction<Record<string, number>>>;
  setMutedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setSoloTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setLockedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setSnapEnabled: Dispatch<SetStateAction<boolean>>;
  setCollapsedTrackIds: Dispatch<SetStateAction<Set<string>>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSavingProject: Dispatch<SetStateAction<boolean>>;
  pauseMedia: () => void;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setCurrentTime: Dispatch<SetStateAction<number>>;
  pushHistorySnapshot: (clips: EditorClip[]) => void;
  clearHistory: (nextClips?: EditorClip[]) => void;
  revokeClipResources: (clips: EditorClip[], remaining?: EditorClip[]) => void;
  skipHistoryRef: RefObject<boolean>;
  refreshProjects: () => Promise<void>;
  /** Copies media of clips without `assetId` into the local media store. */
  ensureClipAssets: (clips: EditorClip[]) => Promise<EditorClip[]>;
  notify: (message: string) => void;
}

export function useEditorProjectStorage({
  clips,
  projectName,
  currentProjectId,
  projects,
  createRecord,
  setProjectName,
  setCurrentProjectId,
  setClips,
  setProjectFormat,
  setTracks,
  setTrackVolumes,
  setTrackPans,
  setMutedTrackIds,
  setSoloTrackIds,
  setLockedTrackIds,
  setSnapEnabled,
  setCollapsedTrackIds,
  setSelectedClipId,
  setSavingProject,
  pauseMedia,
  setIsPlaying,
  setCurrentTime,
  pushHistorySnapshot,
  clearHistory,
  revokeClipResources,
  skipHistoryRef,
  refreshProjects,
  ensureClipAssets,
  notify,
}: UseEditorProjectStorageOptions) {
  async function saveProject() {
    if (clips.length === 0) {
      notify('No hay clips para guardar como proyecto.');
      return;
    }

    const name = window.prompt('Nombre del proyecto', projectName || `Proyecto ${new Date().toLocaleString()}`)?.trim();
    if (!name) {
      return;
    }

    const projectId = currentProjectId ?? `project-${Date.now()}`;
    const existingProject = currentProjectId ? projects.find((project) => project.id === currentProjectId) : null;

    try {
      setSavingProject(true);
      setProjectName(name);
      const persistedClips = await ensureClipAssets(clips);
      const record = { ...createRecord(projectId, name, existingProject?.createdAt), clips: persistedClips.map(({ url: _url, blob: _blob, ...clip }) => clip) };
      await studioStorage.saveProject(record);
      // The saved project now owns the state: drop the autosave draft(s) for this session.
      await studioStorage.deleteProject(draftIdFor(currentProjectId)).catch(() => undefined);
      if (!currentProjectId) {
        await studioStorage.deleteProject(draftIdFor(projectId)).catch(() => undefined);
      }
      setCurrentProjectId(projectId);
      await refreshProjects();
      notify(currentProjectId ? 'Proyecto actualizado localmente.' : 'Proyecto guardado localmente.');
    } catch {
      notify('No fue posible guardar el proyecto localmente.');
    } finally {
      setSavingProject(false);
    }
  }

  async function loadProject(projectId: string) {
    try {
      const snapshot = await studioStorage.getProject(projectId);
      if (!snapshot) {
        notify('El proyecto solicitado no existe.');
        return;
      }

      pauseMedia();
      setIsPlaying(false);
      setCurrentTime(0);
      setClips((current) => {
        pushHistorySnapshot(current);
        revokeClipResources(current);
        return [];
      });

      skipHistoryRef.current = true;
      const nextClips: EditorClip[] = snapshot.project.clips.map((clip) => {
        const blob = clip.assetId ? snapshot.files.get(clip.assetId) : undefined;
        return { ...clip, blob, url: blob ? URL.createObjectURL(blob) : undefined };
      });
      const missingMedia = nextClips.filter((clip) => clip.kind !== 'text' && !clip.blob).length;

      setProjectFormat(snapshot.project.format ?? '16:9');
      // A draft restores into the project it belongs to (or an unsaved session).
      setCurrentProjectId(isDraftProject(snapshot.project) ? (snapshot.project.draftOf ?? null) : snapshot.project.id);
      setProjectName(snapshot.project.name);
      setTracks(snapshot.project.tracks?.length ? snapshot.project.tracks : [...EDITOR_TRACKS]);
      setTrackVolumes(snapshot.project.trackVolumes ?? {});
      setTrackPans(snapshot.project.trackPans ?? {});
      setMutedTrackIds(new Set(snapshot.project.mutedTrackIds ?? []));
      setSoloTrackIds(new Set(snapshot.project.soloTrackIds ?? []));
      setLockedTrackIds(new Set(snapshot.project.lockedTrackIds ?? []));
      setSnapEnabled(snapshot.project.snapEnabled ?? true);
      setCollapsedTrackIds(new Set(snapshot.project.collapsedTrackIds ?? []));
      setClips(nextClips);
      setSelectedClipId(nextClips[0]?.id ?? null);
      clearHistory(nextClips);
      skipHistoryRef.current = false;
      notify(
        missingMedia > 0
          ? `Proyecto "${snapshot.project.name}" cargado, pero ${missingMedia} clip(s) no tienen su archivo local.`
          : `Proyecto "${snapshot.project.name}" cargado.`,
      );
    } catch {
      skipHistoryRef.current = false;
      notify('No fue posible cargar el proyecto.');
    }
  }

  async function deleteProject(projectId: string) {
    try {
      await studioStorage.deleteProject(projectId);
      if (currentProjectId === projectId) {
        setCurrentProjectId(null);
      }
      await refreshProjects();
      notify('Proyecto eliminado del almacenamiento local.');
    } catch {
      notify('No fue posible eliminar el proyecto.');
    }
  }

  return { saveProject, loadProject, deleteProject };
}
