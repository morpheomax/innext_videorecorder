import { t } from '../../i18n';
/** Text-to-speech voices offered in the editor (no heavy imports: safe for the UI bundle). */

export interface VoiceInfo {
  id: string;
  label: string;
  /** Base URL of the .onnx and .onnx.json files (Hugging Face, rhasspy/piper-voices). */
  url: string;
  sizeMb: number;
  license: string;
  /** Pronunciation the voice was trained with: Latin American (seseo) or Spain (θ, ʎ). */
  dialect: 'latam' | 'spain';
  /** Speaker id for voices trained with several speakers. */
  speaker?: number;
  /** Credit the license asks for, if any. */
  credit?: string;
}

export const VOICES: VoiceInfo[] = [
  {
    id: 'es_MX-claude-high',
    label: t('Latino · hombre'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/claude/high/es_MX-claude-high',
    sizeMb: 63,
    license: 'Apache-2.0',
    dialect: 'latam',
  },
  {
    id: 'es_AR-daniela-high',
    label: t('Argentina · mujer'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_AR/daniela/high/es_AR-daniela-high',
    sizeMb: 114,
    license: 'CC BY-SA 4.0',
    dialect: 'latam',
    credit: t('Voz "daniela" de Piper (datos OpenSLR 61, Google, CC BY-SA 4.0)'),
  },
  {
    id: 'es_ES-sharvard-medium-F',
    label: t('España · mujer'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_ES/sharvard/medium/es_ES-sharvard-medium',
    sizeMb: 77,
    license: 'CC BY 3.0',
    dialect: 'spain',
    speaker: 1,
    credit: t('Voz "sharvard" de Piper (Sharvard corpus, Universidad de Edimburgo, CC BY 3.0)'),
  },
  {
    id: 'es_ES-davefx-medium',
    label: t('España · hombre'),
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_ES/davefx/medium/es_ES-davefx-medium',
    sizeMb: 63,
    license: 'CC0',
    dialect: 'spain',
  },
];

export const DEFAULT_VOICE = VOICES[0].id;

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
}

export type VoiceWorkerMessage =
  | { type: 'download'; id: number; loaded: number; total: number }
  | { type: 'status'; id: number; status: 'loading' | 'speaking'; done: number; total: number }
  | { type: 'result'; id: number; samples: Float32Array; sampleRate: number }
  | { type: 'error'; id: number; message: string };
