import { t } from '../../i18n';
export const DB_NAME = 'studio-recorder-db';
export const DB_VERSION = 2;

export const STORES = {
  recordings: 'recordings',
  projects: 'projects',
  assets: 'assets',
  assetChunks: 'asset-chunks',
  meta: 'meta',
  /** v1 only: per-clip blobs. Migrated to `assets` and then cleared. */
  legacyProjectAssets: 'project-assets',
} as const;

export function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(t('IndexedDB request failed.')));
  });
}

export function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error(t('IndexedDB transaction failed.')));
    transaction.onabort = () => reject(transaction.error ?? new Error(t('IndexedDB transaction aborted.')));
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const ensure = (name: string, options: IDBObjectStoreParameters) => {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, options);
        }
      };

      ensure(STORES.recordings, { keyPath: 'id' });
      ensure(STORES.projects, { keyPath: 'id' });
      ensure(STORES.legacyProjectAssets, { keyPath: ['projectId', 'clipId'] });
      ensure(STORES.assets, { keyPath: 'id' });
      ensure(STORES.assetChunks, { keyPath: ['assetId', 'seq'] });
      ensure(STORES.meta, { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab upgraded the schema: close so it can proceed.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error(t('No fue posible abrir IndexedDB.')));
    };
    request.onblocked = () => {
      console.warn('IndexedDB upgrade blocked by another open tab.');
    };
  });

  return dbPromise;
}

/** For tests: forget the cached connection. */
export function resetDatabaseConnection() {
  void dbPromise?.then((db) => db.close()).catch(() => undefined);
  dbPromise = null;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  const transaction = db.transaction(STORES.meta, 'readonly');
  const entry = await requestToPromise(transaction.objectStore(STORES.meta).get(key) as IDBRequest<{ key: string; value: T } | undefined>);
  return entry?.value;
}

export async function setMeta<T>(key: string, value: T) {
  const db = await openDatabase();
  const transaction = db.transaction(STORES.meta, 'readwrite');
  transaction.objectStore(STORES.meta).put({ key, value });
  await transactionDone(transaction);
}
