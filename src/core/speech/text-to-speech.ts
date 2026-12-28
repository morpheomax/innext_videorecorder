import { t } from '../../i18n';
/**
 * Voice-over from text: Spanish or English text to a WAV. Local voices (Piper, Kokoro) run in the
 * browser, free and private: the text never leaves the device and each model is downloaded once.
 * Voices from the user's own AI account (Gemini, OpenAI) are sent to that provider (cloud-voices.ts).
 */
import { spanishPhonemes } from './spanish-phonemes';
import { englishPhonemes, loadEnglishDictionary } from './english-phonemes';
import { encodeWav } from './text-to-speech-wav';
import { cloudSpeech, type VoiceTone } from './cloud-voices';
import { DEFAULT_VOICE, voiceInfo, type SpeakRequest, type VoiceWorkerMessage } from './voices';

export { DEFAULT_VOICE, VOICES } from './voices';
export { encodeWav } from './text-to-speech-wav';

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

const workers = new Map<string, Worker>();
let nextId = 1;

/** One worker per local engine (Piper and Kokoro keep their models loaded apart). */
function getWorker(engine: string) {
  let worker = workers.get(engine);
  if (!worker) {
    worker = engine === 'kokoro' ? new Worker(new URL('./kokoro-worker.ts', import.meta.url), { type: 'module' }) : new Worker(new URL('./voice-worker.ts', import.meta.url), { type: 'module' });
    workers.set(engine, worker);
  }
  return worker;
}

/** Speaks `text` and returns a WAV blob with its length in seconds. */
export function synthesizeSpeech(text: string, options: { voice?: string; speed?: number; tone?: VoiceTone } = {}, onProgress?: (progress: SpeakProgress) => void, signal?: AbortSignal) {
  const voiceId = options.voice ?? DEFAULT_VOICE;
  const voice = voiceInfo(voiceId);
  if (voice.engine === 'gemini' || voice.engine === 'openai') {
    onProgress?.({ phase: 'loading' });
    return cloudSpeech(text.slice(0, MAX_SPEECH_CHARS), voice, { speed: options.speed, tone: options.tone }, signal).catch((error: unknown) => {
      throw signal?.aborted ? new SpeakCancelled() : error;
    });
  }
  return textPhonemes(text.slice(0, MAX_SPEECH_CHARS), voiceId).then((all) => speakSentences(all.filter((sentence) => sentence.some((symbol) => /\p{L}/u.test(symbol))), voiceId, options.speed ?? 1, onProgress, signal));
}

function speakSentences(sentences: string[][], voiceId: string, speed: number, onProgress?: (progress: SpeakProgress) => void, signal?: AbortSignal) {
  return new Promise<{ blob: Blob; duration: number }>((resolve, reject) => {
    if (sentences.length === 0) {
      reject(new Error(t('Escribe el texto que quieres convertir en voz.')));
      return;
    }
    const id = nextId++;
    const voice = voiceInfo(voiceId);
    const target = getWorker(voice.engine);
    const cleanup = () => {
      target.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      target.terminate();
      if (workers.get(voice.engine) === target) {
        workers.delete(voice.engine);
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
    const request: SpeakRequest = { type: 'speak', id, voice, sentences, speed };
    target.postMessage(request);
  });
}
