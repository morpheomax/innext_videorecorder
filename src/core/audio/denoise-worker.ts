/// <reference lib="webworker" />
/**
 * Voice noise reduction worker: RNNoise (Xiph, BSD-3) compiled to WebAssembly
 * (@shiguredo/rnnoise-wasm, Apache-2.0). Works on 48 kHz mono in 10 ms frames.
 */
import { Rnnoise } from '@shiguredo/rnnoise-wasm';

export interface DenoiseRequest {
  id: number;
  samples: Float32Array;
  /** 0..1: how much of the cleaned signal replaces the original. */
  strength: number;
}

export type DenoiseMessage = { id: number; type: 'progress'; done: number } | { id: number; type: 'result'; samples: Float32Array } | { id: number; type: 'error'; message: string };

let loading: Promise<Rnnoise> | null = null;

self.addEventListener('message', async (event: MessageEvent<DenoiseRequest>) => {
  const { id, samples, strength } = event.data;
  try {
    loading ??= Rnnoise.load();
    const rnnoise = await loading;
    const state = rnnoise.createDenoiseState();
    const size = rnnoise.frameSize;
    const frame = new Float32Array(size);
    const output = new Float32Array(samples.length);
    const wet = Math.min(1, Math.max(0, strength));
    try {
      for (let offset = 0; offset < samples.length; offset += size) {
        frame.fill(0);
        const chunk = samples.subarray(offset, Math.min(samples.length, offset + size));
        // RNNoise expects 16-bit PCM levels.
        for (let index = 0; index < chunk.length; index += 1) {
          frame[index] = chunk[index] * 32768;
        }
        state.processFrame(frame);
        for (let index = 0; index < chunk.length; index += 1) {
          output[offset + index] = (frame[index] / 32768) * wet + chunk[index] * (1 - wet);
        }
        if ((offset / size) % 500 === 0) {
          self.postMessage({ id, type: 'progress', done: offset / samples.length } satisfies DenoiseMessage);
        }
      }
    } finally {
      state.destroy();
    }
    self.postMessage({ id, type: 'result', samples: output } satisfies DenoiseMessage, [output.buffer]);
  } catch (error) {
    self.postMessage({ id, type: 'error', message: error instanceof Error ? error.message : String(error) } satisfies DenoiseMessage);
  }
});
