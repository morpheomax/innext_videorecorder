/// <reference lib="webworker" />
/**
 * Owns synchronous OPFS access handles. Writes go straight to disk (no swap
 * file), so a recording survives a crash or a closed tab.
 */

type OpfsRequest =
  | { id: number; type: 'open'; path: string[]; truncate: boolean }
  | { id: number; type: 'append'; path: string[]; data: ArrayBuffer }
  | { id: number; type: 'writeAt'; path: string[]; offset: number; data: ArrayBuffer }
  | { id: number; type: 'close'; path: string[] }
  | { id: number; type: 'remove'; path: string[] };

const handles = new Map<string, FileSystemSyncAccessHandle>();

async function getFileHandle(path: string[], create: boolean) {
  let dir = await navigator.storage.getDirectory();
  for (const segment of path.slice(0, -1)) {
    dir = await dir.getDirectoryHandle(segment, { create });
  }
  return await dir.getFileHandle(path[path.length - 1], { create });
}

async function getHandle(path: string[]) {
  const key = path.join('/');
  let handle = handles.get(key);
  if (!handle) {
    const fileHandle = await getFileHandle(path, true);
    handle = await fileHandle.createSyncAccessHandle();
    handles.set(key, handle);
  }
  return handle;
}

async function handle(request: OpfsRequest): Promise<unknown> {
  const key = request.path.join('/');

  switch (request.type) {
    case 'open': {
      const syncHandle = await getHandle(request.path);
      if (request.truncate) {
        syncHandle.truncate(0);
      }
      return syncHandle.getSize();
    }
    case 'append': {
      const syncHandle = await getHandle(request.path);
      const size = syncHandle.getSize();
      syncHandle.write(new Uint8Array(request.data), { at: size });
      syncHandle.flush();
      return size + request.data.byteLength;
    }
    case 'writeAt': {
      const syncHandle = await getHandle(request.path);
      syncHandle.write(new Uint8Array(request.data), { at: request.offset });
      syncHandle.flush();
      return syncHandle.getSize();
    }
    case 'close': {
      const syncHandle = handles.get(key);
      if (syncHandle) {
        syncHandle.flush();
        syncHandle.close();
        handles.delete(key);
      }
      return null;
    }
    case 'remove': {
      handles.get(key)?.close();
      handles.delete(key);
      let dir = await navigator.storage.getDirectory();
      for (const segment of request.path.slice(0, -1)) {
        dir = await dir.getDirectoryHandle(segment, { create: true });
      }
      await dir.removeEntry(request.path[request.path.length - 1]).catch(() => undefined);
      return null;
    }
  }
}

self.onmessage = async (event: MessageEvent<OpfsRequest>) => {
  const request = event.data;
  try {
    const result = await handle(request);
    self.postMessage({ id: request.id, ok: true, result });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : 'Error';
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ id: request.id, ok: false, name, message });
  }
};
export {};
