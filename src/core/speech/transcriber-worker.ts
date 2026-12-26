/// <reference lib="webworker" />
/**
 * Speech recognition worker: Whisper through Transformers.js, on WebGPU when the browser has it
 * and WebAssembly otherwise. Audio never leaves the device; only the model files are downloaded
 * (once, then the browser cache serves them).
 */
import { env, pipeline, type ProgressInfo } from '@huggingface/transformers';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import type { TranscribeRequest, WorkerMessage } from './protocol';

env.allowLocalModels = false;
// The ONNX runtime is served by this site (not a third-party CDN); only the model comes from Hugging Face.
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };
}

type Transcriber = (audio: Float32Array, options: Record<string, unknown>) => Promise<{ text: string; chunks?: Array<{ text: string; timestamp: [number, number | null] }> }>;

const loaded = new Map<string, Promise<Transcriber>>();

function post(message: WorkerMessage) {
  self.postMessage(message);
}

async function hasWebGpu() {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu) {
    return { ok: false, f16: false };
  }
  try {
    const adapter = await gpu.requestAdapter();
    return { ok: Boolean(adapter), f16: Boolean(adapter?.features.has('shader-f16')) };
  } catch {
    return { ok: false, f16: false };
  }
}

async function load(model: string, id: number) {
  const gpu = await hasWebGpu();
  const device = gpu.ok ? 'webgpu' : 'wasm';
  const key = `${model}:${device}`;
  let transcriber = loaded.get(key);
  if (!transcriber) {
    post({ type: 'status', id, status: 'loading', device });
    transcriber = pipeline('automatic-speech-recognition', model, {
      device,
      // Quantized decoder everywhere; the encoder keeps more precision on the GPU.
      dtype: { encoder_model: device === 'webgpu' ? (gpu.f16 ? 'fp16' : 'fp32') : 'q8', decoder_model_merged: 'q8' },
      progress_callback: (info: ProgressInfo) => {
        if (info.status === 'progress_total') {
          post({ type: 'download', id, loaded: info.loaded, total: info.total });
        }
      },
    }) as unknown as Promise<Transcriber>;
    loaded.set(key, transcriber);
    transcriber.catch(() => loaded.delete(key));
  }
  return { transcriber: await transcriber, device };
}

async function transcribe(request: TranscribeRequest) {
  const { id, audio, model, language } = request;
  try {
    const { transcriber, device } = await load(model, id);
    post({ type: 'status', id, status: 'transcribing', device });
    const output = await transcriber(audio, {
      return_timestamps: 'word',
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
      ...(language && language !== 'auto' ? { language } : {}),
    });
    post({ type: 'result', id, text: output.text, chunks: output.chunks ?? [], device });
  } catch (error) {
    post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) });
  }
}

self.addEventListener('message', (event: MessageEvent<TranscribeRequest>) => {
  if (event.data?.type === 'transcribe') {
    void transcribe(event.data);
  }
});
