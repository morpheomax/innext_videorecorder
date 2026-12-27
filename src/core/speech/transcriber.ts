/**
 * Local speech recognition for auto captions and edit by text. Decodes a clip's audio to 16 kHz
 * mono and runs Whisper in a worker. Free and private: nothing is uploaded, only the model is
 * downloaded from Hugging Face the first time.
 */
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny';
import { cleanWhisperWords } from '../../features/editor/model/captions/transcript';
import type { TranscriptWord } from '../../features/editor/types';
import { SPEECH_MODELS, type SpeechQuality } from './models';
import type { TranscribeRequest, WorkerMessage } from './protocol';

export { SPEECH_LANGUAGES, SPEECH_MODELS, type SpeechQuality } from './models';

const SAMPLE_RATE = 16_000;
/** Longest stretch transcribed at once (memory), seconds. */
export const MAX_TRANSCRIBE_SECONDS = 60 * 60;

export type TranscribeProgress =
  | { phase: 'decoding' }
  | { phase: 'download'; loaded: number; total: number }
  | { phase: 'loading'; device: string }
  | { phase: 'transcribing'; device: string };

export class TranscribeCancelled extends Error {
  constructor() {
    super('Transcripcion cancelada.');
  }
}

/** The clip's audio between two media times as mono (16 kHz by default), or null when it has no audio. */
export async function decodeSpeechAudio(blob: Blob, from: number, to: number, signal?: AbortSignal, sampleRate = SAMPLE_RATE): Promise<Float32Array | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) {
      return null;
    }
    const sink = new AudioBufferSink(track);
    const parts: Float32Array[] = [];
    let sourceRate = 0;
    let total = 0;
    for await (const chunk of sink.buffers(from, to)) {
      if (signal?.aborted) {
        throw new TranscribeCancelled();
      }
      const buffer = chunk.buffer;
      sourceRate ||= buffer.sampleRate;
      const startSample = Math.max(0, Math.round((from - chunk.timestamp) * buffer.sampleRate));
      const endSample = Math.min(buffer.length, Math.round((to - chunk.timestamp) * buffer.sampleRate));
      if (endSample <= startSample) {
        continue;
      }
      const mono = new Float32Array(endSample - startSample);
      const channels = Math.min(2, buffer.numberOfChannels);
      for (let channel = 0; channel < channels; channel += 1) {
        const data = buffer.getChannelData(channel).subarray(startSample, endSample);
        for (let index = 0; index < mono.length; index += 1) {
          mono[index] += data[index] / channels;
        }
      }
      parts.push(mono);
      total += mono.length;
    }
    if (total === 0 || !sourceRate) {
      return null;
    }
    const joined = new Float32Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    if (sourceRate === sampleRate) {
      return joined;
    }
    const context = new OfflineAudioContext(1, Math.max(1, Math.ceil((total / sourceRate) * sampleRate)), sampleRate);
    const buffer = context.createBuffer(1, total, sourceRate);
    buffer.copyToChannel(joined, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    return (await context.startRendering()).getChannelData(0);
  } finally {
    input.dispose();
  }
}

let worker: Worker | null = null;
let nextId = 1;

function getWorker() {
  worker ??= new Worker(new URL('./transcriber-worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Runs Whisper on 16 kHz samples. Word times are seconds from the start of the samples. */
export function transcribeSamples(audio: Float32Array, options: { quality: SpeechQuality; language: string }, onProgress?: (progress: TranscribeProgress) => void, signal?: AbortSignal) {
  return new Promise<{ words: TranscriptWord[]; text: string; device: string }>((resolve, reject) => {
    const id = nextId++;
    const target = getWorker();
    const cleanup = () => {
      target.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      // A running inference cannot be interrupted: drop the worker (the model stays in the cache).
      target.terminate();
      if (worker === target) {
        worker = null;
      }
      reject(new TranscribeCancelled());
    };
    const onMessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.id !== id) {
        return;
      }
      if (message.type === 'download') {
        onProgress?.({ phase: 'download', loaded: message.loaded, total: message.total });
      } else if (message.type === 'status') {
        onProgress?.(message.status === 'loading' ? { phase: 'loading', device: message.device } : { phase: 'transcribing', device: message.device });
      } else if (message.type === 'result') {
        cleanup();
        resolve({ words: cleanWhisperWords(message.chunks), text: message.text.trim(), device: message.device });
      } else if (message.type === 'error') {
        cleanup();
        reject(new Error(message.message));
      }
    };
    if (signal?.aborted) {
      reject(new TranscribeCancelled());
      return;
    }
    target.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });
    const request: TranscribeRequest = { type: 'transcribe', id, audio, model: SPEECH_MODELS[options.quality].model, language: options.language };
    target.postMessage(request, [audio.buffer]);
  });
}

/** Words said in a media file between two media times; word times are media seconds. */
export async function transcribeMedia(blob: Blob, from: number, to: number, options: { quality: SpeechQuality; language: string }, onProgress?: (progress: TranscribeProgress) => void, signal?: AbortSignal) {
  onProgress?.({ phase: 'decoding' });
  const end = Math.min(to, from + MAX_TRANSCRIBE_SECONDS);
  const audio = await decodeSpeechAudio(blob, from, end, signal);
  if (!audio) {
    return null;
  }
  const result = await transcribeSamples(audio, options, onProgress, signal);
  return { ...result, words: result.words.map((word) => ({ ...word, start: word.start + from, end: word.end + from })) };
}
