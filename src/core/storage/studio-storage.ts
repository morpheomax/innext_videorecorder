import type { EditorClip, EditorClipKind, EditorTrackDefinition } from '../../features/editor/types';
import type { TimelineMarker } from '../../features/editor/model/timeline/markers';
import type { StudioFormat } from '../compositor/stream-compositor';
import { storedSequenceAssetIds, type StoredSequence } from '../../features/editor/model/timeline/sequences';
import { getMeta, openDatabase, requestToPromise, setMeta, STORES, transactionDone } from './db';
import { mediaStore, type AssetRecord } from './media-store';

export interface RecordingMeta {
  id: string;
  name: string;
  createdAt: string;
  durationMs: number;
  mimeType: string;
  sizeBytes: number;
  format?: StudioFormat;
  /** Media file in the media store. */
  assetId: string;
  /** Small JPEG data URL used as poster in the library. */
  thumbnail?: string;
}

export interface RecordingEntry extends RecordingMeta {
  blob: Blob;
}

/** Media in the project's pool (kept even when no clip uses it). */
export interface PoolAssetRecord {
  assetId: string;
  name: string;
  kind: EditorClipKind;
  /** Source length in seconds. */
  duration: number;
}

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  duration: number;
  format?: StudioFormat;
  /** Project frame rate (24, 25, 30, 60). */
  fps?: number;
  /** Named points on the ruler. */
  markers?: TimelineMarker[];
  /** In/out points (I/O keys), seconds. */
  inPoint?: number | null;
  outPoint?: number | null;
  tracks?: EditorTrackDefinition[];
  trackVolumes?: Record<string, number>;
  trackPans?: Record<string, number>;
  /** Ducking depth (dB) per track that lowers itself while other tracks have sound. */
  trackDucking?: Record<string, number>;
  /** Media pool entries, including media not used on the timeline. */
  poolAssets?: PoolAssetRecord[];
  mutedTrackIds?: string[];
  soloTrackIds?: string[];
  lockedTrackIds?: string[];
  snapEnabled?: boolean;
  collapsedTrackIds?: string[];
  /** Set on autosave drafts: the saved project this draft belongs to (if any). */
  draftOf?: string | null;
  clips: Array<Omit<EditorClip, 'url' | 'blob'>>;
  /**
   * Every sequence of the project, in tab order. The open one has no `data`: it is the
   * fields above. Absent in projects with a single sequence.
   */
  sequences?: StoredSequence[];
}

export interface ProjectSnapshot {
  project: ProjectRecord;
  /** Disk-backed media by asset id. Missing assets are absent from the map. */
  files: Map<string, Blob>;
}

/** v1 recording rows stored the media inline. */
type LegacyRecordingRow = Omit<RecordingMeta, 'assetId'> & { assetId?: string; blob?: Blob };
type LegacyProjectAssetRow = { projectId: string; clipId: string; blob: Blob; name: string };

const MIGRATION_KEY = 'migrated-v1-blobs';
/** Unreferenced assets younger than this are kept (e.g. imported in an unsaved session). */
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

function projectAssetIds(project: Pick<ProjectRecord, 'clips' | 'poolAssets' | 'sequences'>) {
  const ids = [
    ...project.clips.map((clip) => clip.assetId),
    ...(project.poolAssets ?? []).map((asset) => asset.assetId),
    ...storedSequenceAssetIds(project.sequences),
  ];
  return new Set(ids.filter((id): id is string => Boolean(id)));
}

class StudioStorage {
  private ready: Promise<void> | null = null;

  /** Opens the database and runs one-time migrations. */
  private init() {
    this.ready ??= this.migrateV1().catch((error) => {
      console.warn('Migracion de almacenamiento incompleta', error);
    });
    return this.ready;
  }

  /** Moves v1 inline blobs (recordings, project clips) into the media store. */
  private async migrateV1() {
    if (await getMeta<boolean>(MIGRATION_KEY)) {
      return;
    }

    const db = await openDatabase();

    // Recordings: read keys first and migrate one row at a time to bound memory.
    const recordingKeys = await requestToPromise(
      db.transaction(STORES.recordings, 'readonly').objectStore(STORES.recordings).getAllKeys(),
    );
    for (const key of recordingKeys) {
      const row = await requestToPromise(
        db.transaction(STORES.recordings, 'readonly').objectStore(STORES.recordings).get(key) as IDBRequest<LegacyRecordingRow | undefined>,
      );
      if (!row?.blob || row.assetId) {
        continue;
      }

      const asset = await mediaStore.putBlob(row.blob, { name: row.name, durationMs: row.durationMs, extra: { format: row.format } });
      const { blob: _blob, ...meta } = row;
      const transaction = db.transaction(STORES.recordings, 'readwrite');
      transaction.objectStore(STORES.recordings).put({ ...meta, assetId: asset.id } satisfies RecordingMeta);
      await transactionDone(transaction);
    }

    // Project clip blobs: one asset per distinct (project, name, size, type) to undo split duplicates.
    const legacyKeys = await requestToPromise(
      db.transaction(STORES.legacyProjectAssets, 'readonly').objectStore(STORES.legacyProjectAssets).getAllKeys(),
    );
    const assetByProjectAndClip = new Map<string, string>();
    const dedupe = new Map<string, string>();
    for (const key of legacyKeys) {
      const row = await requestToPromise(
        db.transaction(STORES.legacyProjectAssets, 'readonly').objectStore(STORES.legacyProjectAssets).get(key) as IDBRequest<LegacyProjectAssetRow | undefined>,
      );
      if (!row?.blob) {
        continue;
      }

      const signature = `${row.projectId}|${row.name}|${row.blob.size}|${row.blob.type}`;
      let assetId = dedupe.get(signature);
      if (!assetId) {
        assetId = (await mediaStore.putBlob(row.blob, { name: row.name })).id;
        dedupe.set(signature, assetId);
      }
      assetByProjectAndClip.set(`${row.projectId}|${row.clipId}`, assetId);
    }

    if (assetByProjectAndClip.size > 0) {
      const projects = await requestToPromise(
        db.transaction(STORES.projects, 'readonly').objectStore(STORES.projects).getAll() as IDBRequest<ProjectRecord[]>,
      );
      const transaction = db.transaction(STORES.projects, 'readwrite');
      for (const project of projects) {
        project.clips = project.clips.map((clip) => ({
          ...clip,
          assetId: clip.assetId ?? assetByProjectAndClip.get(`${project.id}|${clip.id}`),
        }));
        transaction.objectStore(STORES.projects).put(project);
      }
      await transactionDone(transaction);
    }

    const cleanup = db.transaction(STORES.legacyProjectAssets, 'readwrite');
    cleanup.objectStore(STORES.legacyProjectAssets).clear();
    await transactionDone(cleanup);
    await setMeta(MIGRATION_KEY, true);
  }

  async saveRecording(meta: RecordingMeta) {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction(STORES.recordings, 'readwrite');
    transaction.objectStore(STORES.recordings).put(meta);
    await transactionDone(transaction);
  }

  async listRecordings() {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction(STORES.recordings, 'readonly');
    const records = await requestToPromise(transaction.objectStore(STORES.recordings).getAll() as IDBRequest<RecordingMeta[]>);
    return records.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }

  async getRecording(id: string): Promise<RecordingEntry | null> {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction(STORES.recordings, 'readonly');
    const meta = await requestToPromise(transaction.objectStore(STORES.recordings).get(id) as IDBRequest<RecordingMeta | undefined>);
    if (!meta) {
      return null;
    }

    const blob = await mediaStore.getFile(meta.assetId);
    return blob ? { ...meta, blob } : null;
  }

  async deleteRecording(id: string) {
    await this.init();
    const db = await openDatabase();
    const read = db.transaction(STORES.recordings, 'readonly');
    const meta = await requestToPromise(read.objectStore(STORES.recordings).get(id) as IDBRequest<RecordingMeta | undefined>);

    const transaction = db.transaction(STORES.recordings, 'readwrite');
    transaction.objectStore(STORES.recordings).delete(id);
    await transactionDone(transaction);

    if (meta?.assetId) {
      await this.deleteAssetsIfUnreferenced([meta.assetId]);
    }
  }

  /** Saves the project document. Media must already be in the media store (clips carry `assetId`). */
  async saveProject(record: ProjectRecord) {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction(STORES.projects, 'readwrite');
    transaction.objectStore(STORES.projects).put(record);
    await transactionDone(transaction);
  }

  async listProjects() {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction(STORES.projects, 'readonly');
    const projects = await requestToPromise(transaction.objectStore(STORES.projects).getAll() as IDBRequest<ProjectRecord[]>);
    return projects.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
  }

  async getProject(id: string): Promise<ProjectSnapshot | null> {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction(STORES.projects, 'readonly');
    const project = await requestToPromise(transaction.objectStore(STORES.projects).get(id) as IDBRequest<ProjectRecord | undefined>);
    if (!project) {
      return null;
    }

    const files = new Map<string, Blob>();
    for (const assetId of projectAssetIds(project)) {
      const blob = await mediaStore.getFile(assetId);
      if (blob) {
        files.set(assetId, blob);
      }
    }

    return { project, files };
  }

  async deleteProject(id: string) {
    await this.init();
    const db = await openDatabase();
    const read = db.transaction(STORES.projects, 'readonly');
    const project = await requestToPromise(read.objectStore(STORES.projects).get(id) as IDBRequest<ProjectRecord | undefined>);

    const transaction = db.transaction(STORES.projects, 'readwrite');
    transaction.objectStore(STORES.projects).delete(id);
    await transactionDone(transaction);

    if (project) {
      await this.deleteAssetsIfUnreferenced([...projectAssetIds(project)]);
    }
  }

  private async collectReferencedAssetIds() {
    const [recordings, projects] = await Promise.all([this.listRecordings(), this.listProjects()]);
    const referenced = new Set<string>(recordings.map((recording) => recording.assetId));
    projects.forEach((project) => projectAssetIds(project).forEach((assetId) => referenced.add(assetId)));
    return referenced;
  }

  private async deleteAssetsIfUnreferenced(assetIds: string[]) {
    const referenced = await this.collectReferencedAssetIds();
    for (const assetId of assetIds) {
      if (!referenced.has(assetId)) {
        await mediaStore.deleteAsset(assetId);
      }
    }
    // Preview proxies live as long as the asset they stand for.
    const assets = await mediaStore.listAssets();
    for (const asset of assets) {
      const proxyOf = asset.extra?.proxyOf;
      if (typeof proxyOf === 'string' && assetIds.includes(proxyOf) && !referenced.has(proxyOf)) {
        await mediaStore.deleteAsset(asset.id);
      }
    }
  }

  /** Removes ready assets that no recording or project uses and are older than the grace period. */
  async collectGarbage() {
    await this.init();
    const referenced = await this.collectReferencedAssetIds();
    const assets = await mediaStore.listAssets();
    const now = Date.now();
    let removed = 0;

    for (const asset of assets) {
      const proxyOf = asset.extra?.proxyOf;
      if (asset.status !== 'ready' || referenced.has(asset.id) || (typeof proxyOf === 'string' && referenced.has(proxyOf))) {
        continue;
      }
      if (now - Date.parse(asset.createdAt) < ORPHAN_GRACE_MS) {
        continue;
      }
      await mediaStore.deleteAsset(asset.id);
      removed += 1;
    }

    return removed;
  }

  /**
   * Finalizes recordings interrupted by a crash or closed tab and lists them in the library.
   */
  async recoverInterruptedRecordings(): Promise<RecordingMeta[]> {
    await this.init();
    const assets: AssetRecord[] = await mediaStore.recoverInterruptedAssets();
    const recovered: RecordingMeta[] = [];

    for (const asset of assets) {
      if (asset.extra?.kind !== 'recording') {
        continue;
      }

      const meta: RecordingMeta = {
        id: typeof asset.extra.recordingId === 'string' ? asset.extra.recordingId : `rec-${Date.now()}`,
        name: asset.name,
        createdAt: asset.createdAt,
        durationMs: asset.durationMs,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        format: asset.extra.format as StudioFormat | undefined,
        assetId: asset.id,
      };
      await this.saveRecording(meta);
      recovered.push(meta);
    }

    return recovered;
  }

  async clearAll() {
    await this.init();
    const db = await openDatabase();
    const transaction = db.transaction([STORES.recordings, STORES.projects, STORES.legacyProjectAssets], 'readwrite');
    transaction.objectStore(STORES.recordings).clear();
    transaction.objectStore(STORES.projects).clear();
    transaction.objectStore(STORES.legacyProjectAssets).clear();
    await transactionDone(transaction);
    await mediaStore.clearAll();
  }
}

export const studioStorage = new StudioStorage();
