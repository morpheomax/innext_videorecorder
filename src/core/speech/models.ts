/** Speech models and languages offered in the editor (no heavy imports: safe for the UI bundle). */

export type SpeechQuality = 'fast' | 'accurate';

export const SPEECH_MODELS: Record<SpeechQuality, { label: string; model: string; name: string; sizeMb: number }> = {
  fast: { label: 'Rapido', model: 'onnx-community/whisper-base_timestamped', name: 'whisper-base', sizeMb: 80 },
  accurate: { label: 'Preciso', model: 'onnx-community/whisper-small_timestamped', name: 'whisper-small', sizeMb: 230 },
};

export const SPEECH_LANGUAGES: Array<{ value: string; label: string }> = [
  { value: 'spanish', label: 'Espanol' },
  { value: 'english', label: 'Ingles' },
  { value: 'portuguese', label: 'Portugues' },
  { value: 'french', label: 'Frances' },
  { value: 'italian', label: 'Italiano' },
  { value: 'german', label: 'Aleman' },
  { value: 'auto', label: 'Detectar' },
];
