/// <reference lib="webworker" />
/**
 * Text-to-speech worker: a Piper neural voice (VITS) run with ONNX Runtime on WebAssembly.
 * Phonemes come from our own Spanish rules (spanish-phonemes.ts), so no phonemizer is downloaded.
 * The voice model is fetched once from Hugging Face and kept in the browser's Cache Storage.
 */
import * as ort from 'onnxruntime-web/wasm';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { sentencePauses } from './pauses';
import { joinSentences, polishVoice, trimSilence } from './voice-polish';
import { cachedFetch } from './voice-cache';
import type { SpeakRequest, VoiceInfo, VoiceWorkerMessage } from './voices';

// The ONNX runtime is served by this site (not a third-party CDN).
ort.env.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };
ort.env.wasm.numThreads = 1;


interface LoadedVoice {
  session: ort.InferenceSession;
  ids: Record<string, number[]>;
  sampleRate: number;
  noiseScale: number;
  lengthScale: number;
  noiseW: number;
}

const voices = new Map<string, Promise<LoadedVoice>>();

function post(message: VoiceWorkerMessage, transfer: Transferable[] = []) {
  self.postMessage(message, transfer);
}

function loadVoice(voice: VoiceInfo, id: number) {
  let entry = voices.get(voice.id);
  if (!entry) {
    entry = (async () => {
      const config = JSON.parse(new TextDecoder().decode(await cachedFetch(`${voice.url}.onnx.json`))) as {
        audio: { sample_rate: number };
        inference?: { noise_scale?: number; length_scale?: number; noise_w?: number };
        phoneme_id_map: Record<string, number[]>;
      };
      const model = await cachedFetch(`${voice.url}.onnx`, (loaded, total) => post({ type: 'download', id, loaded, total: total || voice.sizeMb * 1e6 }));
      post({ type: 'status', id, status: 'loading', done: 0, total: 0 });
      const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
      return {
        session,
        ids: config.phoneme_id_map,
        sampleRate: config.audio.sample_rate,
        noiseScale: config.inference?.noise_scale ?? 0.667,
        lengthScale: config.inference?.length_scale ?? 1,
        noiseW: config.inference?.noise_w ?? 0.8,
      };
    })();
    entry.catch(() => voices.delete(voice.id));
    voices.set(voice.id, entry);
  }
  return entry;
}

/** Piper input: ^ _ p1 _ p2 _ ... $ (unknown symbols skipped). */
export function phonemeIds(phonemes: string[], map: Record<string, number[]>) {
  const ids = [...(map['^'] ?? [1]), ...(map._ ?? [0])];
  for (const symbol of phonemes) {
    const id = map[symbol];
    if (id) {
      ids.push(...id, ...(map._ ?? [0]));
    }
  }
  ids.push(...(map.$ ?? [2]));
  return ids;
}

async function speak(request: SpeakRequest) {
  const voice = await loadVoice(request.voice, request.id);
  const chunks: Float32Array[] = [];
  const lengthScale = voice.lengthScale / Math.min(2, Math.max(0.5, request.speed));
  for (let index = 0; index < request.sentences.length; index += 1) {
    post({ type: 'status', id: request.id, status: 'speaking', done: index, total: request.sentences.length });
    const ids = phonemeIds(request.sentences[index], voice.ids);
    const feeds: Record<string, ort.Tensor> = {
      input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor('float32', Float32Array.from([voice.noiseScale, lengthScale, request.noiseW ?? voice.noiseW]), [3]),
    };
    if (request.voice.speaker !== undefined && voice.session.inputNames.includes('sid')) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(request.voice.speaker)]), [1]);
    }
    const output = await voice.session.run(feeds);
    // The model's own silence around the sentence is cut: the pauses come from the punctuation.
    chunks.push(trimSilence(output[voice.session.outputNames[0]].data as Float32Array, voice.sampleRate));
  }
  const samples = polishVoice(joinSentences(chunks, sentencePauses(request.sentences), voice.sampleRate), voice.sampleRate);
  post({ type: 'result', id: request.id, samples, sampleRate: voice.sampleRate }, [samples.buffer]);
}

self.addEventListener('message', (event: MessageEvent<SpeakRequest>) => {
  const request = event.data;
  if (request.type !== 'speak') {
    return;
  }
  speak(request).catch((error: unknown) => post({ type: 'error', id: request.id, message: error instanceof Error ? error.message : String(error) }));
});
