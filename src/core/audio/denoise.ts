/**
 * Voice noise reduction for a clip: decodes the part of the media the clip uses at 48 kHz mono,
 * cleans it with RNNoise in a worker and returns a WAV. Everything stays in the browser.
 */
import { decodeSpeechAudio } from '../speech/transcriber';
import { encodeWav } from '../speech/text-to-speech';
import type { DenoiseMessage, DenoiseRequest } from './denoise-worker';

const RATE = 48_000;
let worker: Worker | null = null;
let nextId = 1;

function getWorker() {
  worker ??= new Worker(new URL('./denoise-worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Cleans 48 kHz mono samples. */
export function denoiseSamples(samples: Float32Array, strength: number, onProgress?: (done: number) => void) {
  return new Promise<Float32Array>((resolve, reject) => {
    const id = nextId++;
    const target = getWorker();
    const onMessage = (event: MessageEvent<DenoiseMessage>) => {
      const message = event.data;
      if (message.id !== id) {
        return;
      }
      if (message.type === 'progress') {
        onProgress?.(message.done);
        return;
      }
      target.removeEventListener('message', onMessage);
      if (message.type === 'result') {
        resolve(message.samples);
      } else {
        reject(new Error(message.message));
      }
    };
    target.addEventListener('message', onMessage);
    target.postMessage({ id, samples, strength } satisfies DenoiseRequest, [samples.buffer]);
  });
}

/** The media between two media times, without background noise, as a WAV (null without audio). */
export async function denoiseMedia(blob: Blob, from: number, to: number, strength: number, onProgress?: (done: number) => void) {
  const samples = await decodeSpeechAudio(blob, from, to, undefined, RATE);
  if (!samples) {
    return null;
  }
  const clean = await denoiseSamples(samples, strength, onProgress);
  return { blob: encodeWav(clean, RATE), duration: clean.length / RATE };
}
