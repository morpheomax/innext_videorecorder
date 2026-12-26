/** Text-to-speech voices offered in the editor (no heavy imports: safe for the UI bundle). */

export interface VoiceInfo {
  id: string;
  label: string;
  /** Base URL of the .onnx and .onnx.json files (Hugging Face, rhasspy/piper-voices). */
  url: string;
  sizeMb: number;
  license: string;
}

export const VOICES: VoiceInfo[] = [
  {
    id: 'es_MX-claude-high',
    label: 'Espanol latino (natural)',
    url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/claude/high/es_MX-claude-high',
    sizeMb: 63,
    license: 'Apache-2.0',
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
