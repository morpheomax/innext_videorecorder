import { t } from '../../i18n';
/** Speech models and languages offered in the editor (no heavy imports: safe for the UI bundle). */

export type SpeechQuality = 'fast' | 'accurate';

export const SPEECH_MODELS: Record<SpeechQuality, { label: string; model: string; name: string; sizeMb: number }> = {
  fast: { label: t('Rapido'), model: 'onnx-community/whisper-base_timestamped', name: 'whisper-base', sizeMb: 80 },
  accurate: { label: t('Preciso'), model: 'onnx-community/whisper-small_timestamped', name: 'whisper-small', sizeMb: 230 },
};

export const SPEECH_LANGUAGES: Array<{ value: string; label: string }> = [
  { value: 'spanish', label: t('Espanol') },
  { value: 'english', label: t('Ingles') },
  { value: 'portuguese', label: t('Portugues') },
  { value: 'french', label: t('Frances') },
  { value: 'italian', label: t('Italiano') },
  { value: 'german', label: t('Aleman') },
  { value: 'auto', label: t('Detectar') },
];
