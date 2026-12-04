// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DB_NAME, openDatabase, resetDatabaseConnection, STORES, transactionDone } from './db';
import { mediaStore } from './media-store';
import { studioStorage, type ProjectRecord } from './studio-storage';
import { patchWebmDurationHead } from '../recorder/webm-duration';

mediaStore.setBackend('idb');

async function resetDb() {
  resetDatabaseConnection();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
  // studioStorage caches its init promise; force a fresh migration check.
  (studioStorage as unknown as { ready: Promise<void> | null }).ready = null;
}

function project(id: string, assetIds: string[], extra: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id,
    name: id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    duration: 1,
    clips: assetIds.map((assetId, index) => ({
      id: `clip-${index}`,
      name: 'c',
      kind: 'video',
      trackId: 'video-1',
      startTime: 0,
      trimStart: 0,
      trimEnd: 1,
      duration: 1,
      volume: 1,
      muted: false,
      assetId,
    })),
    ...extra,
  };
}

const readText = async (blob: Blob | null) => (blob ? await blob.text() : null);

describe('mediaStore (idb backend)', () => {
  beforeEach(resetDb);

  it('streams chunks and reads them back in order', async () => {
    const writer = await mediaStore.createWriter({ name: 'a', mimeType: 'text/plain' });
    await writer.write(new Blob(['hello ']));
    await writer.write(new Blob(['world']));
    const record = await writer.finish({ durationMs: 10 });

    expect(record.status).toBe('ready');
    expect(record.sizeBytes).toBe(11);
    expect(await readText(await mediaStore.getFile(record.id))).toBe('hello world');
  });

  it('putBlob copies data and deleteAsset removes it', async () => {
    const record = await mediaStore.putBlob(new Blob(['abc'], { type: 'text/plain' }), { name: 'x' });
    const file = await mediaStore.getFile(record.id);
    expect(file?.type).toBe('text/plain');
    await mediaStore.deleteAsset(record.id);
    expect(await mediaStore.getFile(record.id)).toBeNull();
  });

  it('reserves and patches the WebM duration in the first chunk', async () => {
    // Minimal WebM header without Duration (see webm-duration.test.ts).
    const header = Uint8Array.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x82, 0x81, 0x77,
      0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
      0x1f, 0x43, 0xb6, 0x75, 0x82, 0x01, 0x02,
    ]);
    const writer = await mediaStore.createWriter({ name: 'rec', mimeType: 'video/webm' });
    await writer.write(new Blob([header]));
    await writer.write(new Blob([new Uint8Array([9, 9, 9])]));
    const record = await writer.finish({ durationMs: 4321 });

    const bytes = new Uint8Array(await (await mediaStore.getFile(record.id))!.arrayBuffer());
    const expected = patchWebmDurationHead(header, 4321)!;
    expect(Array.from(bytes.slice(0, expected.length))).toEqual(Array.from(expected));
    expect(Array.from(bytes.slice(-3))).toEqual([9, 9, 9]);
  });
});

describe('studioStorage', () => {
  beforeEach(resetDb);

  it('keeps assets shared by a project when a recording is deleted', async () => {
    const asset = await mediaStore.putBlob(new Blob(['rec']), { name: 'r' });
    await studioStorage.saveRecording({
      id: 'rec-1', name: 'r', createdAt: new Date().toISOString(), durationMs: 1, mimeType: 'video/webm', sizeBytes: 3, assetId: asset.id,
    });
    await studioStorage.saveProject(project('p1', [asset.id]));

    await studioStorage.deleteRecording('rec-1');
    expect(await mediaStore.getAsset(asset.id)).toBeDefined();

    await studioStorage.deleteProject('p1');
    expect(await mediaStore.getAsset(asset.id)).toBeUndefined();
  });

  it('loads a project with its media files', async () => {
    const asset = await mediaStore.putBlob(new Blob(['media']), { name: 'm' });
    await studioStorage.saveProject(project('p1', [asset.id, asset.id]));
    const snapshot = await studioStorage.getProject('p1');
    expect(snapshot?.files.size).toBe(1);
    expect(await readText(snapshot!.files.get(asset.id)!)).toBe('media');
  });

  it('recovers interrupted recordings', async () => {
    const writer = await mediaStore.createWriter({
      name: 'crash.webm', mimeType: 'video/webm', extra: { kind: 'recording', recordingId: 'rec-crash', format: '16:9' },
    });
    await writer.write(new Blob(['partial']));
    // Simulate a closed tab: forget the active writer and age the record.
    (mediaStore as unknown as { activeWriters: Set<string> }).activeWriters.clear();
    const db = await openDatabase();
    const record = await mediaStore.getAsset(writer.assetId);
    const tx = db.transaction(STORES.assets, 'readwrite');
    tx.objectStore(STORES.assets).put({ ...record, updatedAt: new Date(Date.now() - 60_000).toISOString() });
    await transactionDone(tx);

    const recovered = await studioStorage.recoverInterruptedRecordings();
    expect(recovered.map((entry) => entry.id)).toEqual(['rec-crash']);
    const entry = await studioStorage.getRecording('rec-crash');
    expect(await readText(entry!.blob)).toBe('partial');
  });

  it('migrates v1 inline blobs into the media store', async () => {
    // Build a v1-shaped dataset through the current schema (v1 stores still exist).
    const db = await openDatabase();
    const tx = db.transaction([STORES.recordings, STORES.projects, STORES.legacyProjectAssets], 'readwrite');
    tx.objectStore(STORES.recordings).put({
      id: 'old-rec', name: 'old', createdAt: new Date().toISOString(), durationMs: 5, mimeType: 'video/webm', sizeBytes: 3, blob: new Blob(['old']),
    });
    const legacyProject = project('old-project', []);
    legacyProject.clips = [{ ...project('x', ['tmp']).clips[0], id: 'c1', assetId: undefined }, { ...project('x', ['tmp']).clips[0], id: 'c2', assetId: undefined }];
    tx.objectStore(STORES.projects).put(legacyProject);
    tx.objectStore(STORES.legacyProjectAssets).put({ projectId: 'old-project', clipId: 'c1', name: 'clip.webm', blob: new Blob(['same']) });
    tx.objectStore(STORES.legacyProjectAssets).put({ projectId: 'old-project', clipId: 'c2', name: 'clip.webm', blob: new Blob(['same']) });
    await transactionDone(tx);

    const recordings = await studioStorage.listRecordings();
    expect(recordings[0].assetId).toBeTruthy();
    expect(await readText((await studioStorage.getRecording('old-rec'))!.blob)).toBe('old');

    const snapshot = await studioStorage.getProject('old-project');
    const ids = snapshot!.project.clips.map((clip) => clip.assetId);
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).toBe(ids[1]); // split duplicates collapse into one asset
    expect(await readText(snapshot!.files.get(ids[0]!)!)).toBe('same');
  });
});
