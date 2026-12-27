import { t } from '../../i18n';
/**
 * Voice-over from text: Spanish or English text to a WAV with a Piper neural voice, all in the browser.
 * Free and private: the text never leaves the device; the voice model is downloaded once.
 */
import { spanishPhonemes } from './spanish-phonemes';
import { englishPhonemes, loadEnglishDictionary } from './english-phonemes';
import { DEFAULT_VOICE, voiceInfo, type SpeakRequest, type VoiceWorkerMessage } from './voices';

export { DEFAULT_VOICE, VOICES } from './voices';

/** Phoneme symbols per sentence for a voice (English loads its pronunciation dictionary first). */
export async function textPhonemes(text: string, voiceId: string): Promise<string[][]> {
  const voice = voiceInfo(voiceId);
  if (voice.language === 'en') {
    const dictionary = await loadEnglishDictionary();
    return englishPhonemes(text, (word) => dictionary.get(word), voice.dialect === 'en-gb' ? 'en-gb' : 'en-us');
  }
  return spanishPhonemes(text, voice.dialect === 'spain' ? 'spain' : 'latam');
}

export type SpeakProgress = { phase: 'download'; loaded: number; total: number } | { phase: 'loading' } | { phase: 'speaking'; done: number; total: number };

export class SpeakCancelled extends Error {
  constructor() {
    super('Voz cancelada.');
  }
}

/** Longest text spoken at once (characters). */
export const MAX_SPEECH_CHARS = 5000;

let worker: Worker | null = null;
let nextId = 1;

function getWorker() {
  worker ??= new Worker(new URL('./voice-worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** 16-bit PCM WAV from mono samples. */
export function encodeWav(samples: Float32Array, sampleRate: number) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Speaks `text` and returns a WAV blob with its length in seconds. */
export function synthesizeSpeech(text: string, options: { voice?: string; speed?: number } = {}, onProgress?: (progress: SpeakProgress) => void, signal?: AbortSignal) {
  const voiceId = options.voice ?? DEFAULT_VOICE;
  return textPhonemes(text.slice(0, MAX_SPEECH_CHARS), voiceId).then((all) => speakSentences(all.filter((sentence) => sentence.some((symbol) => /\p{L}/u.test(symbol))), voiceId, options.speed ?? 1, onProgress, signal));
}

function speakSentences(sentences: string[][], voiceId: string, speed: number, onProgress?: (progress: SpeakProgress) => void, signal?: AbortSignal) {
  return new Promise<{ blob: Blob; duration: number }>((resolve, reject) => {
    if (sentences.length === 0) {
      reject(new Error(t('Escribe el texto que quieres convertir en voz.')));
      return;
    }
    const id = nextId++;
    const target = getWorker();
    const cleanup = () => {
      target.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      target.terminate();
      if (worker === target) {
        worker = null;
      }
      reject(new SpeakCancelled());
    };
    const onMessage = (event: MessageEvent<VoiceWorkerMessage>) => {
      const message = event.data;
      if (message.id !== id) {
        return;
      }
      if (message.type === 'download') {
        onProgress?.({ phase: 'download', loaded: message.loaded, total: message.total });
      } else if (message.type === 'status') {
        onProgress?.(message.status === 'loading' ? { phase: 'loading' } : { phase: 'speaking', done: message.done, total: message.total });
      } else if (message.type === 'result') {
        cleanup();
        resolve({ blob: encodeWav(message.samples, message.sampleRate), duration: message.samples.length / message.sampleRate });
      } else if (message.type === 'error') {
        cleanup();
        reject(new Error(message.message));
      }
    };
    if (signal?.aborted) {
      reject(new SpeakCancelled());
      return;
    }
    target.addEventListener('message', onMessage);
    signal?.addEventListener('abort', onAbort, { once: true });
    const request: SpeakRequest = { type: 'speak', id, voice: voiceInfo(voiceId), sentences, speed };
    target.postMessage(request);
  });
}
