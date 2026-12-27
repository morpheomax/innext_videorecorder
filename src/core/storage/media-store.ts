import { t } from '../../i18n';
import { getCapabilities } from '../platform/capabilities';
import { patchWebmDurationHead } from '../recorder/webm-duration';
import { openDatabase, requestToPromise, STORES, transactionDone } from './db';
import { OpfsClient, StorageError } from './opfs-client';

export type AssetBackend = 'opfs' | 'idb';
export type AssetStatus = 'writing' | 'ready';

export interface AssetRecord {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  createdAt: string;
  updatedAt: string;
  backend: AssetBackend;
  status: AssetStatus;
  /** IDB backend: number of stored chunks. */
  chunkCount?: number;
  /** Free-form metadata, e.g. the studio format of a recording. */
  extra?: Record<string, unknown>;
}

export interface AssetWriter {
  readonly assetId: string;
  /** Appends a chunk. Chunks are written in call order. */
  write(chunk: Blob): Promise<void>;
  /** Persists an approximate duration so an interrupted recording can be recovered. */
  checkpoint(durationMs: number): Promise<void>;
  finish(options?: { durationMs?: number }): Promise<AssetRecord>;
  abort(): Promise<void>;
}

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
}

const MEDIA_DIR = 'media';
const HEAD_BYTES = 64 * 1024;
const IMPORT_SLICE_BYTES = 8 * 1024 * 1024;
/** Placeholder written in the WebM header while recording; replaced on finish. */
const PLACEHOLDER_DURATION_MS = 1;
/** Writers checkpoint every ~5s; older `writing` assets are considered interrupted. */
const STALE_WRITER_MS = 30_000;

export function createAssetId() {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `asset-${Date.now().toString(36)}-${random}`;
}

export function describeStorageError(error: unknown) {
  if ((error instanceof StorageError && error.isQuotaExceeded) || (error instanceof DOMException && error.name === 'QuotaExceededError')) {
    return t('No queda espacio en el almacenamiento del navegador. Libera grabaciones o proyectos antiguos e intenta de nuevo.');
  }
  return error instanceof Error ? error.message : t('Error desconocido de almacenamiento.');
}

async function putAsset(record: AssetRecord) {
  const db = await openDatabase();
  const transaction = db.transaction(STORES.assets, 'readwrite');
  transaction.objectStore(STORES.assets).put(record);
  await transactionDone(transaction);
}

async function getAssetRecord(id: string) {
  const db = await openDatabase();
  const transaction = db.transaction(STORES.assets, 'readonly');
  return await requestToPromise(transaction.objectStore(STORES.assets).get(id) as IDBRequest<AssetRecord | undefined>);
}

class MediaStore {
  private opfsClient: OpfsClient | null = null;
  private readonly activeWriters = new Set<string>();
  private forcedBackend: AssetBackend | null = null;

  /** Tests and fallbacks can pin a backend. */
  setBackend(backend: AssetBackend | null) {
    this.forcedBackend = backend;
  }

  private opfsUnavailable = false;

  get backend(): AssetBackend {
    if (this.forcedBackend) {
      return this.forcedBackend;
    }
    return getCapabilities().opfsSyncHandles && !this.opfsUnavailable ? 'opfs' : 'idb';
  }

  private get opfs() {
    this.opfsClient ??= new OpfsClient();
    return this.opfsClient;
  }

  private path(assetId: string) {
    return [MEDIA_DIR, assetId];
  }

  async createWriter(options: { name: string; mimeType: string; extra?: Record<string, unknown>; id?: string }): Promise<AssetWriter> {
    const now = new Date().toISOString();
    const record: AssetRecord = {
      id: options.id ?? createAssetId(),
      name: options.name,
      mimeType: options.mimeType,
      sizeBytes: 0,
      durationMs: 0,
      createdAt: now,
      updatedAt: now,
      backend: this.backend,
      status: 'writing',
      chunkCount: 0,
      extra: options.extra,
    };

    if (record.backend === 'opfs') {
      try {
        await this.opfs.open(this.path(record.id), true);
      } catch (error) {
        if (error instanceof StorageError && error.isQuotaExceeded) {
          throw error;
        }
        // e.g. private browsing without OPFS: use IndexedDB chunks from now on.
        console.warn('OPFS no disponible, usando IndexedDB', error);
        this.opfsUnavailable = true;
        record.backend = 'idb';
      }
    }
    await putAsset(record);
    this.activeWriters.add(record.id);

    const isWebm = record.mimeType.includes('webm');
    let head: Uint8Array | null = null;
    let firstChunk: Uint8Array | null = null;
    let queue: Promise<void> = Promise.resolve();
    let failed: unknown = null;

    const enqueue = (task: () => Promise<void>) => {
      queue = queue.then(async () => {
        if (failed) return;
        try {
          await task();
        } catch (error) {
          failed = error;
        }
      });
      return queue.then(() => {
        if (failed) throw failed;
      });
    };

    const writeBytes = async (bytes: Uint8Array) => {
      if (record.backend === 'opfs') {
        const copy = bytes.slice().buffer;
        record.sizeBytes = await this.opfs.append(this.path(record.id), copy);
      } else {
        const db = await openDatabase();
        const transaction = db.transaction(STORES.assetChunks, 'readwrite');
        transaction.objectStore(STORES.assetChunks).put({ assetId: record.id, seq: record.chunkCount ?? 0, blob: new Blob([bytes as BlobPart]) });
        await transactionDone(transaction);
        record.chunkCount = (record.chunkCount ?? 0) + 1;
        record.sizeBytes += bytes.byteLength;
      }
    };

    return {
      assetId: record.id,

      write: (chunk: Blob) => {
        return enqueue(async () => {
          let bytes = new Uint8Array(await chunk.arrayBuffer());

          if (isWebm && record.sizeBytes === 0 && !firstChunk) {
            // Reserve a Duration element in the header so it can be patched in place later.
            const patchedHead = patchWebmDurationHead(bytes.subarray(0, Math.min(bytes.length, HEAD_BYTES)), PLACEHOLDER_DURATION_MS);
            if (patchedHead) {
              const tail = bytes.subarray(Math.min(bytes.length, HEAD_BYTES));
              const merged = new Uint8Array(patchedHead.length + tail.length);
              merged.set(patchedHead, 0);
              merged.set(tail, patchedHead.length);
              bytes = merged;
              head = merged.slice(0, Math.min(merged.length, HEAD_BYTES));
            }
            firstChunk = bytes;
          }

          await writeBytes(bytes);
        });
      },

      checkpoint: (durationMs: number) => {
        return enqueue(async () => {
          record.durationMs = durationMs;
          record.updatedAt = new Date().toISOString();
          await putAsset(record);
        });
      },

      finish: async (finishOptions: { durationMs?: number } = {}) => {
        await enqueue(async () => {
          const durationMs = finishOptions.durationMs ?? record.durationMs;
          record.durationMs = durationMs;

          if (head && firstChunk && durationMs > 0) {
            const patched = patchWebmDurationHead(head, durationMs);
            if (patched && patched.length === head.length) {
              if (record.backend === 'opfs') {
                await this.opfs.writeAt(this.path(record.id), 0, patched.slice().buffer);
              } else {
                const rewritten = firstChunk.slice();
                rewritten.set(patched, 0);
                const db = await openDatabase();
                const transaction = db.transaction(STORES.assetChunks, 'readwrite');
                transaction.objectStore(STORES.assetChunks).put({ assetId: record.id, seq: 0, blob: new Blob([rewritten as BlobPart]) });
                await transactionDone(transaction);
              }
            }
          }

          if (record.backend === 'opfs') {
            await this.opfs.close(this.path(record.id));
          }

          record.status = 'ready';
          record.updatedAt = new Date().toISOString();
          await putAsset(record);
        });

        this.activeWriters.delete(record.id);
        return { ...record };
      },

      abort: async () => {
        await queue.catch(() => undefined);
        this.activeWriters.delete(record.id);
        await this.deleteAsset(record.id);
      },
    };
  }

  /** Copies a Blob/File into local storage in slices (bounded memory). */
  async putBlob(blob: Blob, options: { name: string; durationMs?: number; extra?: Record<string, unknown> }) {
    const writer = await this.createWriter({ name: options.name, mimeType: blob.type || 'application/octet-stream', extra: options.extra });
    try {
      for (let offset = 0; offset < blob.size; offset += IMPORT_SLICE_BYTES) {
        await writer.write(blob.slice(offset, offset + IMPORT_SLICE_BYTES));
      }
      return await writer.finish({ durationMs: options.durationMs ?? 0 });
    } catch (error) {
      await writer.abort().catch(() => undefined);
      throw error;
    }
  }

  async getAsset(id: string) {
    return await getAssetRecord(id);
  }

  async listAssets() {
    const db = await openDatabase();
    const transaction = db.transaction(STORES.assets, 'readonly');
    return await requestToPromise(transaction.objectStore(STORES.assets).getAll() as IDBRequest<AssetRecord[]>);
  }

  /** Returns a disk-backed Blob for the asset (not loaded in memory). */
  async getFile(id: string): Promise<Blob | null> {
    const record = await getAssetRecord(id);
    if (!record) {
      return null;
    }

    if (record.backend === 'opfs') {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(MEDIA_DIR);
        const file = await (await dir.getFileHandle(id)).getFile();
        return file.slice(0, file.size, record.mimeType);
      } catch {
        return null;
      }
    }

    const db = await openDatabase();
    const transaction = db.transaction(STORES.assetChunks, 'readonly');
    const range = IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
    const chunks = await requestToPromise(transaction.objectStore(STORES.assetChunks).getAll(range) as IDBRequest<Array<{ blob: Blob }>>);
    return new Blob(chunks.map((chunk) => chunk.blob), { type: record.mimeType });
  }

  async deleteAsset(id: string) {
    const record = await getAssetRecord(id);
    const db = await openDatabase();
    const transaction = db.transaction([STORES.assets, STORES.assetChunks], 'readwrite');
    transaction.objectStore(STORES.assets).delete(id);
    transaction.objectStore(STORES.assetChunks).delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
    await transactionDone(transaction);

    if (record?.backend === 'opfs') {
      await this.opfs.remove(this.path(id)).catch(() => undefined);
    }
  }

  /**
   * Finalizes assets left in `writing` state by a crashed or closed tab.
   * Returns the recovered records (now `ready`).
   */
  async recoverInterruptedAssets(): Promise<AssetRecord[]> {
    const assets = await this.listAssets();
    const recovered: AssetRecord[] = [];

    for (const record of assets) {
      if (record.status !== 'writing' || this.activeWriters.has(record.id)) {
        continue;
      }

      // Another open tab may still be writing it (writers checkpoint every few seconds).
      if (Date.now() - Date.parse(record.updatedAt) < STALE_WRITER_MS) {
        continue;
      }

      try {
        const blob = await this.getFile(record.id);
        if (!blob || blob.size === 0) {
          await this.deleteAsset(record.id);
          continue;
        }

        record.sizeBytes = blob.size;
        if (record.mimeType.includes('webm') && record.durationMs > 0) {
          const head = new Uint8Array(await blob.slice(0, Math.min(blob.size, HEAD_BYTES)).arrayBuffer());
          const patched = patchWebmDurationHead(head, record.durationMs);
          if (patched && patched.length === head.length) {
            if (record.backend === 'opfs') {
              await this.opfs.writeAt(this.path(record.id), 0, patched.slice().buffer);
              await this.opfs.close(this.path(record.id));
            } else {
              const db = await openDatabase();
              const read = db.transaction(STORES.assetChunks, 'readonly');
              const first = await requestToPromise(read.objectStore(STORES.assetChunks).get([record.id, 0]) as IDBRequest<{ blob: Blob } | undefined>);
              if (first) {
                const bytes = new Uint8Array(await first.blob.arrayBuffer());
                bytes.set(patched.subarray(0, Math.min(patched.length, bytes.length)), 0);
                const write = db.transaction(STORES.assetChunks, 'readwrite');
                write.objectStore(STORES.assetChunks).put({ assetId: record.id, seq: 0, blob: new Blob([bytes as BlobPart]) });
                await transactionDone(write);
              }
            }
          }
        }

        record.status = 'ready';
        record.updatedAt = new Date().toISOString();
        await putAsset(record);
        recovered.push(record);
      } catch (error) {
        console.warn('No fue posible recuperar el asset', record.id, error);
      }
    }

    return recovered;
  }

  async estimate(): Promise<StorageEstimateInfo | null> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return null;
    }

    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted?.().catch(() => false) ?? Promise.resolve(false),
    ]);
    return { usageBytes: estimate.usage ?? 0, quotaBytes: estimate.quota ?? 0, persisted };
  }

  /** Asks the browser not to evict local data under storage pressure. */
  async requestPersistence() {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    if (await navigator.storage.persisted?.()) {
      return true;
    }
    return await navigator.storage.persist().catch(() => false);
  }

  async clearAll() {
    const db = await openDatabase();
    const transaction = db.transaction([STORES.assets, STORES.assetChunks], 'readwrite');
    transaction.objectStore(STORES.assets).clear();
    transaction.objectStore(STORES.assetChunks).clear();
    await transactionDone(transaction);

    if (getCapabilities().opfs) {
      try {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(MEDIA_DIR, { recursive: true });
      } catch {
        // Directory may not exist or a file may be locked by an active writer.
      }
    }
  }
}

export const mediaStore = new MediaStore();
