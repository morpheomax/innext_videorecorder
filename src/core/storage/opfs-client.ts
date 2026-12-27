import { t } from '../../i18n';
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

export class StorageError extends Error {
  constructor(
    message: string,
    readonly name: string,
  ) {
    super(message);
  }

  get isQuotaExceeded() {
    return this.name === 'QuotaExceededError';
  }
}

/** Promise-based RPC to the OPFS worker. */
export class OpfsClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL('./opfs-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; name?: string; message?: string }>) => {
      const { id, ok } = event.data;
      const entry = this.pending.get(id);
      if (!entry) {
        return;
      }
      this.pending.delete(id);
      if (ok) {
        entry.resolve(event.data.result);
      } else {
        entry.reject(new StorageError(event.data.message ?? t('Error de almacenamiento'), event.data.name ?? 'Error'));
      }
    };
    this.worker.onerror = (event) => {
      const error = new StorageError(event.message || t('El worker de almacenamiento fallo.'), 'WorkerError');
      this.pending.forEach((entry) => entry.reject(error));
      this.pending.clear();
    };
  }

  private call<T>(message: Record<string, unknown>, transfer: Transferable[] = []) {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage({ ...message, id }, transfer);
    });
  }

  open(path: string[], truncate: boolean) {
    return this.call<number>({ type: 'open', path, truncate });
  }

  append(path: string[], data: ArrayBuffer) {
    return this.call<number>({ type: 'append', path, data }, [data]);
  }

  writeAt(path: string[], offset: number, data: ArrayBuffer) {
    return this.call<number>({ type: 'writeAt', path, offset, data }, [data]);
  }

  close(path: string[]) {
    return this.call<null>({ type: 'close', path });
  }

  remove(path: string[]) {
    return this.call<null>({ type: 'remove', path });
  }
}
