/// <reference lib="webworker" />
/**
 * Text-to-speech worker for Kokoro-82M (StyleTTS 2, Apache-2.0), run with ONNX Runtime on
 * WebAssembly. More natural than Piper, especially in English. The model (~92 MB, int8) and each
 * voice (0.5 MB of style vectors) are fetched once from Hugging Face and kept in Cache Storage.
 * Same messages as voice-worker.ts; the same pauses and voice polish are applied.
 */
import * as ort from 'onnxruntime-web/wasm';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { kokoroChunks, kokoroPhonemeText, kokoroStyleRow, kokoroTokens } from './kokoro-tokens';
import { sentencePauses } from './pauses';
import { cachedFetch } from './voice-cache';
import { joinSentences, polishVoice, trimSilence } from './voice-polish';
import { KOKORO_MODEL_URL, KOKORO_MODEL_MB, type SpeakRequest, type VoiceWorkerMessage } from './voices';

ort.env.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };
ort.env.wasm.numThreads = 1;

const SAMPLE_RATE = 24_000;
const STYLE_DIM = 256;

let session: Promise<ort.InferenceSession> | null = null;
const styles = new Map<string, Promise<Float32Array>>();

function post(message: VoiceWorkerMessage, transfer: Transferable[] = []) {
  self.postMessage(message, transfer);
}

function loadModel(id: number) {
  if (!session) {
    session = (async () => {
      const model = await cachedFetch(KOKORO_MODEL_URL, (loaded, total) => post({ type: 'download', id, loaded, total: total || KOKORO_MODEL_MB * 1e6 }));
      post({ type: 'status', id, status: 'loading', done: 0, total: 0 });
      return ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    })();
    session.catch(() => {
      session = null;
    });
  }
  return session;
}

function loadStyle(url: string) {
  let entry = styles.get(url);
  if (!entry) {
    entry = cachedFetch(url).then((bytes) => new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4)));
    entry.catch(() => styles.delete(url));
    styles.set(url, entry);
  }
  return entry;
}

async function speak(request: SpeakRequest) {
  const style = await loadStyle(request.voice.url);
  const model = await loadModel(request.id);
  const chunks: Float32Array[] = [];
  const speed = Math.min(2, Math.max(0.5, request.speed));
  for (let index = 0; index < request.sentences.length; index += 1) {
    post({ type: 'status', id: request.id, status: 'speaking', done: index, total: request.sentences.length });
    const parts: Float32Array[] = [];
    for (const text of kokoroChunks(kokoroPhonemeText(request.sentences[index], request.voice.language))) {
      const ids = kokoroTokens(text);
      if (ids.length <= 2) {
        continue;
      }
      const row = kokoroStyleRow(ids.length) * STYLE_DIM;
      const output = await model.run({
        input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        style: new ort.Tensor('float32', style.slice(row, row + STYLE_DIM), [1, STYLE_DIM]),
        speed: new ort.Tensor('float32', Float32Array.from([speed]), [1]),
      });
      parts.push(output[model.outputNames[0]].data as Float32Array);
    }
    const length = parts.reduce((sum, part) => sum + part.length, 0);
    const sentence = new Float32Array(length);
    let offset = 0;
    for (const part of parts) {
      sentence.set(part, offset);
      offset += part.length;
    }
    chunks.push(trimSilence(sentence, SAMPLE_RATE));
  }
  const samples = polishVoice(joinSentences(chunks, sentencePauses(request.sentences), SAMPLE_RATE), SAMPLE_RATE);
  post({ type: 'result', id: request.id, samples, sampleRate: SAMPLE_RATE }, [samples.buffer]);
}

self.onmessage = (event: MessageEvent<SpeakRequest>) => {
  const request = event.data;
  if (request.type !== 'speak') {
    return;
  }
  speak(request).catch((error: unknown) => post({ type: 'error', id: request.id, message: error instanceof Error ? error.message : String(error) }));
};
