import { t } from '../../i18n';
/** Text-to-speech voices offered in the editor (no heavy imports: safe for the UI bundle). */

export type VoiceEngine = 'piper' | 'kokoro' | 'gemini' | 'openai';

export interface VoiceInfo {
  id: string;
  /** What makes the voice: Piper or Kokoro in the browser, or the user's own AI account. */
  engine: VoiceEngine;
  gender: 'male' | 'female';
  label: string;
  /** Base URL of the .onnx and .onnx.json files (Hugging Face, rhasspy/piper-voices). */
  url: string;
  sizeMb: number;
  license: string;
  /** Language the voice speaks. */
  language: 'es' | 'en';
  /**
   * Phoneme set the voice was trained with: Latin American Spanish (seseo), Spain (θ, ʎ), or English
   * from espeak "en-us" or "en" (non-rhotic; ljspeech and norman sound American but use it).
   */
  dialect: 'latam' | 'spain' | 'en-us' | 'en-gb';
  /** Speaker id for voices trained with several speakers. */
  speaker?: number;
  /** Credit the license asks for, if any. */
  credit?: string;
}

/** Kokoro-82M v1.0 (Apache-2.0): one shared model, a small style file per voice. */
const KOKORO_BASE = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main';
export const KOKORO_MODEL_URL = `${KOKORO_BASE}/onnx/model_quantized.onnx`;
export const KOKORO_MODEL_MB = 92;

export const VOICES: VoiceInfo[] = [
  {
    id: 'es_MX-claude-high',
    engine: 'piper',
    gender: 'female',
    label: t('México · mujer'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/claude/high/es_MX-claude-high',
    sizeMb: 63,
    license: 'Apache-2.0',
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'es_MX-ald-medium',
    engine: 'piper',
    gender: 'male',
    label: t('México · hombre'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/ald/medium/es_MX-ald-medium',
    sizeMb: 63,
    license: t('Dominio público'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'es_AR-daniela-high',
    engine: 'piper',
    gender: 'female',
    label: t('Argentina · mujer'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_AR/daniela/high/es_AR-daniela-high',
    sizeMb: 114,
    license: 'CC BY-SA 4.0',
    language: 'es',
    dialect: 'latam',
    credit: t('Voz "daniela" de Piper (datos OpenSLR 61, Google, CC BY-SA 4.0)'),
  },
  {
    id: 'es_ES-sharvard-medium-F',
    engine: 'piper',
    gender: 'female',
    label: t('España · mujer (básica)'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_ES/sharvard/medium/es_ES-sharvard-medium',
    sizeMb: 77,
    license: 'CC BY 3.0',
    language: 'es',
    dialect: 'spain',
    speaker: 1,
    credit: t('Voz "sharvard" de Piper (Sharvard corpus, Universidad de Edimburgo, CC BY 3.0)'),
  },
  {
    id: 'es_ES-davefx-medium',
    engine: 'piper',
    gender: 'male',
    label: t('España · hombre (básica)'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_ES/davefx/medium/es_ES-davefx-medium',
    sizeMb: 63,
    license: 'CC0',
    language: 'es',
    dialect: 'spain',
  },
  {
    id: 'en_US-ljspeech-high',
    engine: 'piper',
    gender: 'female',
    label: t('Inglés EE. UU. · mujer'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/high/en_US-ljspeech-high',
    sizeMb: 114,
    license: t('Dominio público'),
    language: 'en',
    dialect: 'en-gb',
  },
  {
    id: 'en_GB-cori-high',
    engine: 'piper',
    gender: 'female',
    label: t('Inglés británico · mujer'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/cori/high/en_GB-cori-high',
    sizeMb: 114,
    license: t('Dominio público'),
    language: 'en',
    dialect: 'en-gb',
  },
  {
    id: 'en_US-joe-medium',
    engine: 'piper',
    gender: 'male',
    label: t('Inglés EE. UU. · hombre (básica)'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/joe/medium/en_US-joe-medium',
    sizeMb: 63,
    license: 'CC0',
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'en_US-norman-medium',
    engine: 'piper',
    gender: 'male',
    label: t('Inglés EE. UU. · hombre, narrador (básica)'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/norman/medium/en_US-norman-medium',
    sizeMb: 63,
    license: t('Dominio público'),
    language: 'en',
    dialect: 'en-gb',
  },
  {
    id: 'kokoro:ef_dora',
    engine: 'kokoro',
    gender: 'female',
    label: t('Español · mujer (Kokoro)'),
    url: `${KOKORO_BASE}/voices/ef_dora.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'kokoro:em_alex',
    engine: 'kokoro',
    gender: 'male',
    label: t('Español · hombre (Kokoro)'),
    url: `${KOKORO_BASE}/voices/em_alex.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'kokoro:em_santa',
    engine: 'kokoro',
    gender: 'male',
    label: t('Español · hombre 2 (Kokoro)'),
    url: `${KOKORO_BASE}/voices/em_santa.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'kokoro:af_heart',
    engine: 'kokoro',
    gender: 'female',
    label: t('Inglés EE. UU. · mujer (Kokoro)'),
    url: `${KOKORO_BASE}/voices/af_heart.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'kokoro:af_bella',
    engine: 'kokoro',
    gender: 'female',
    label: t('Inglés EE. UU. · mujer 2 (Kokoro)'),
    url: `${KOKORO_BASE}/voices/af_bella.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'kokoro:am_michael',
    engine: 'kokoro',
    gender: 'male',
    label: t('Inglés EE. UU. · hombre (Kokoro)'),
    url: `${KOKORO_BASE}/voices/am_michael.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'kokoro:bm_george',
    engine: 'kokoro',
    gender: 'male',
    label: t('Inglés británico · hombre (Kokoro)'),
    url: `${KOKORO_BASE}/voices/bm_george.bin`,
    sizeMb: KOKORO_MODEL_MB,
    license: 'Apache-2.0',
    language: 'en',
    dialect: 'en-gb',
  },
  {
    id: 'gemini:Kore',
    engine: 'gemini',
    gender: 'female',
    label: t('Español · mujer · Kore (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'gemini:Aoede',
    engine: 'gemini',
    gender: 'female',
    label: t('Español · mujer · Aoede (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'gemini:Puck',
    engine: 'gemini',
    gender: 'male',
    label: t('Español · hombre · Puck (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'gemini:Charon',
    engine: 'gemini',
    gender: 'male',
    label: t('Español · hombre · Charon (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'gemini:Kore:en',
    engine: 'gemini',
    gender: 'female',
    label: t('Inglés · mujer · Kore (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'gemini:Aoede:en',
    engine: 'gemini',
    gender: 'female',
    label: t('Inglés · mujer · Aoede (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'gemini:Puck:en',
    engine: 'gemini',
    gender: 'male',
    label: t('Inglés · hombre · Puck (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'gemini:Charon:en',
    engine: 'gemini',
    gender: 'male',
    label: t('Inglés · hombre · Charon (Gemini)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de Gemini'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'openai:nova',
    engine: 'openai',
    gender: 'female',
    label: t('Español · mujer · Nova (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'openai:coral',
    engine: 'openai',
    gender: 'female',
    label: t('Español · mujer · Coral (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'openai:onyx',
    engine: 'openai',
    gender: 'male',
    label: t('Español · hombre · Onyx (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'openai:ash',
    engine: 'openai',
    gender: 'male',
    label: t('Español · hombre · Ash (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'es',
    dialect: 'latam',
  },
  {
    id: 'openai:nova:en',
    engine: 'openai',
    gender: 'female',
    label: t('Inglés · mujer · Nova (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'openai:coral:en',
    engine: 'openai',
    gender: 'female',
    label: t('Inglés · mujer · Coral (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'openai:onyx:en',
    engine: 'openai',
    gender: 'male',
    label: t('Inglés · hombre · Onyx (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'en',
    dialect: 'en-us',
  },
  {
    id: 'openai:ash:en',
    engine: 'openai',
    gender: 'male',
    label: t('Inglés · hombre · Ash (OpenAI)'),
    url: '',
    sizeMb: 0,
    license: t('Tu cuenta de OpenAI'),
    language: 'en',
    dialect: 'en-us',
  },
];

export const DEFAULT_VOICE = VOICES[0].id;
export const DEFAULT_ENGLISH_VOICE = 'en_US-joe-medium';

/** The first voice for the interface language (English UI -> an English voice). */
export function defaultVoiceFor(locale: 'es' | 'en') {
  return locale === 'en' ? DEFAULT_ENGLISH_VOICE : DEFAULT_VOICE;
}

/** Whether a voice runs in the browser (free) or on the user's AI account. */
export function isLocalVoice(voice: VoiceInfo) {
  return voice.engine === 'piper' || voice.engine === 'kokoro';
}

export function voiceInfo(id: string) {
  return VOICES.find((voice) => voice.id === id) ?? VOICES[0];
}

/** Messages between the editor and the voice worker. */
export interface SpeakRequest {
  type: 'speak';
  id: number;
  voice: VoiceInfo;
  /** Phoneme symbols, one list per sentence (computed on the main thread). */
  sentences: string[][];
  /** Speaking speed: 1 normal, higher is faster. */
  speed: number;
  /** Rhythm variation (Piper noise_w); the voice's own value when not given. */
  noiseW?: number;
}

export type VoiceWorkerMessage =
  | { type: 'download'; id: number; loaded: number; total: number }
  | { type: 'status'; id: number; status: 'loading' | 'speaking'; done: number; total: number }
  | { type: 'result'; id: number; samples: Float32Array; sampleRate: number }
  | { type: 'error'; id: number; message: string };
