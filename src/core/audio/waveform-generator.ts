import { computePeaks } from './waveform-peaks';

/** Decoding resamples to this rate: plenty for peaks and ~5x less memory than 44.1 kHz. */
const DECODE_SAMPLE_RATE = 8000;
/** Files larger than this are not decoded for a waveform (they would need the whole file in RAM). */
const MAX_DECODE_BYTES = 512 * 1024 * 1024;

const peaksCache = new Map<string, Promise<Float32Array | null>>();

let worker: Worker | null = null;
let workerFailed = false;
let nextRequestId = 0;
const pending = new Map<number, (peaks: Float32Array) => void>();

function getWorker() {
  if (worker || workerFailed || typeof Worker === 'undefined') {
    return worker;
  }

  try {
    worker = new Worker(new URL('./waveform-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ id: number; peaks: Float32Array }>) => {
      pending.get(event.data.id)?.(event.data.peaks);
      pending.delete(event.data.id);
    };
    worker.onerror = () => {
      workerFailed = true;
      worker?.terminate();
      worker = null;
      // Transferred buffers are gone: settle waiting callers with no peaks.
      pending.forEach((resolve) => resolve(new Float32Array(0)));
      pending.clear();
    };
  } catch {
    workerFailed = true;
  }
  return worker;
}

/** Peak scan runs in a worker so long recordings do not block the UI thread. */
function peaksOffThread(channel: Float32Array, sampleRate: number) {
  const target = getWorker();
  if (!target) {
    return Promise.resolve(computePeaks(channel, sampleRate));
  }

  const id = nextRequestId++;
  return new Promise<Float32Array>((resolve) => {
    pending.set(id, resolve);
    target.postMessage({ id, channel, sampleRate }, [channel.buffer]);
  });
}

async function decodePeaks(blob: Blob) {
  if (blob.size === 0 || blob.size > MAX_DECODE_BYTES) {
    return null;
  }

  // decodeAudioData runs off the main thread; an OfflineAudioContext needs no user gesture.
  const context = new OfflineAudioContext(1, 1, DECODE_SAMPLE_RATE);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  const channel = buffer.getChannelData(0).slice();
  return peaksOffThread(channel, buffer.sampleRate);
}

/**
 * Peaks for a whole media asset, decoded once per session and shared by every clip using it.
 * `key` should be the asset id when known.
 */
export function getAssetPeaks(key: string, blob: Blob) {
  let request = peaksCache.get(key);
  if (!request) {
    request = decodePeaks(blob).catch(() => null);
    peaksCache.set(key, request);
  }
  return request;
}

export function waveformKeyFor(blob: Blob, assetId?: string) {
  return assetId ?? `blob:${blob.size}:${blob.type}`;
}
