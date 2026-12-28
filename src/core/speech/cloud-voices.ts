/**
 * Voices from the user's own AI account: Gemini or OpenAI text-to-speech, with the key the user
 * gave in the AI panel. Optional and paid (or free tier) by the user: the text goes from this
 * browser straight to that provider, never through this site. They sound the most natural and
 * take a tone ("warm", "excited"...). The audio gets the same loudness as the local voices.
 */
import { t } from '../../i18n';
import { aiKeyFor } from '../../features/agent/llm-settings';
import { encodeWav } from './text-to-speech-wav';
import { polishVoice } from './voice-polish';
import type { VoiceInfo } from './voices';

export type VoiceTone = 'natural' | 'warm' | 'excited' | 'serious' | 'narrator';

export const VOICE_TONES: Array<{ id: VoiceTone; label: string; es: string; en: string }> = [
  { id: 'natural', label: t('Natural'), es: 'con naturalidad, como una persona real conversando', en: 'naturally, like a real person talking' },
  { id: 'warm', label: t('Cercano'), es: 'con tono cálido y cercano, como si hablaras con un amigo', en: 'in a warm, friendly tone, as if talking to a friend' },
  { id: 'excited', label: t('Entusiasta'), es: 'con entusiasmo y energía, como en un video para redes', en: 'with energy and enthusiasm, like a social media video' },
  { id: 'serious', label: t('Serio'), es: 'con tono serio, claro y pausado', en: 'in a serious, clear and steady tone' },
  { id: 'narrator', label: t('Narrador'), es: 'como un narrador de documental, con pausas y emoción', en: 'like a documentary narrator, with pauses and feeling' },
];

const TONE_KEY = 'studio-recorder:voice-tone';

export function getVoiceTone(): VoiceTone {
  const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(TONE_KEY);
  return VOICE_TONES.some((tone) => tone.id === stored) ? (stored as VoiceTone) : 'natural';
}

export function setVoiceTone(tone: VoiceTone) {
  localStorage.setItem(TONE_KEY, tone);
}

/** True when the user gave a key for the provider of this voice. */
export function cloudVoiceReady(voice: VoiceInfo) {
  return (voice.engine === 'gemini' || voice.engine === 'openai') && Boolean(aiKeyFor(voice.engine));
}

function toneLine(tone: VoiceTone, language: 'es' | 'en') {
  const entry = VOICE_TONES.find((option) => option.id === tone) ?? VOICE_TONES[0];
  return language === 'en' ? entry.en : entry.es;
}

/** 16-bit PCM (little endian) to samples. */
export function pcm16ToFloat(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = view.getInt16(index * 2, true) / 0x8000;
  }
  return out;
}

/** Samples and rate of a 16-bit PCM WAV file (mono, or the first channel). */
export function decodeWav16(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let rate = 24_000;
  let channels = 1;
  while (offset + 8 <= bytes.byteLength) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    let size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      channels = view.getUint16(offset + 10, true);
      rate = view.getUint32(offset + 12, true);
    } else if (id === 'data') {
      // Streamed WAVs may say 0 or 0xFFFFFFFF: take the rest of the file.
      if (size === 0 || size === 0xffffffff || offset + 8 + size > bytes.byteLength) {
        size = bytes.byteLength - offset - 8;
      }
      const all = pcm16ToFloat(bytes.subarray(offset + 8, offset + 8 + size));
      const samples = channels > 1 ? all.filter((_, index) => index % channels === 0) : all;
      return { samples, sampleRate: rate };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error(t('La voz de la IA llego en un formato que no se pudo leer.'));
}

function fromBase64(data: string) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function failure(response: Response, provider: string) {
  let detail = '';
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    detail = body.error?.message ?? '';
  } catch {
    // No JSON body.
  }
  if (response.status === 401 || response.status === 403) {
    return new Error(t('{provider} rechazo la clave. Revisala en el panel IA.', { provider }));
  }
  if (response.status === 429) {
    return new Error(t('{provider}: se alcanzo el limite de uso de tu cuenta. Espera un poco o revisa tu plan.', { provider }));
  }
  return new Error(`${provider} (${response.status}): ${detail || response.statusText}`);
}

let geminiModel: { key: string; model: Promise<string> } | null = null;

/** The newest text-to-speech model the key can use (Google renames them often). */
function findGeminiTtsModel(key: string, signal?: AbortSignal) {
  if (geminiModel?.key !== key) {
    const model = (async () => {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, signal });
      if (!response.ok) {
        throw await failure(response, 'Gemini');
      }
      const body = (await response.json()) as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
      const names = (body.models ?? []).filter((entry) => /tts/i.test(entry.name) && (entry.supportedGenerationMethods ?? ['generateContent']).includes('generateContent')).map((entry) => entry.name.replace(/^models\//, ''));
      // Flash before Pro (cheaper, free tier), newest version first.
      names.sort((a, b) => Number(/pro/i.test(a)) - Number(/pro/i.test(b)) || b.localeCompare(a, 'en', { numeric: true }));
      if (!names[0]) {
        throw new Error(t('Tu cuenta de Gemini no tiene un modelo de voz disponible.'));
      }
      return names[0];
    })();
    geminiModel = { key, model };
    model.catch(() => {
      geminiModel = null;
    });
  }
  return geminiModel.model;
}

async function geminiSpeech(text: string, voice: VoiceInfo, tone: VoiceTone, speed: number, signal?: AbortSignal) {
  const key = aiKeyFor('gemini');
  if (!key) {
    throw new Error(t('Para esta voz pon tu clave de Gemini en el panel IA.'));
  }
  const model = await findGeminiTtsModel(key, signal);
  const pace = speed > 1.04 ? (voice.language === 'en' ? ', a bit faster' : ', un poco más rápido') : speed < 0.96 ? (voice.language === 'en' ? ', a bit slower' : ', un poco más lento') : '';
  const prompt = voice.language === 'en' ? `Read this ${toneLine(tone, 'en')}${pace}:\n${text}` : `Lee este texto ${toneLine(tone, 'es')}${pace}:\n${text}`;
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    signal,
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.id.split(':')[1] } } } },
    }),
  });
  if (!response.ok) {
    throw await failure(response, 'Gemini');
  }
  const body = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }> };
  const part = body.candidates?.[0]?.content?.parts?.find((entry) => entry.inlineData?.data)?.inlineData;
  if (!part?.data) {
    throw new Error(t('Gemini no devolvio audio. Prueba de nuevo o con otro texto.'));
  }
  const rate = Number(/rate=(\d+)/.exec(part.mimeType ?? '')?.[1]) || 24_000;
  const bytes = fromBase64(part.data);
  return /wav/i.test(part.mimeType ?? '') ? decodeWav16(bytes) : { samples: pcm16ToFloat(bytes), sampleRate: rate };
}

/** OpenAI takes up to 4096 characters: longer texts go in parts, cut between sentences. */
export function splitForLimit(text: string, limit = 4000) {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '), window.lastIndexOf('\n'));
    const at = cut > limit / 3 ? cut + 1 : Math.max(window.lastIndexOf(' '), limit / 2);
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) {
    parts.push(rest);
  }
  return parts;
}

async function openaiSpeech(text: string, voice: VoiceInfo, tone: VoiceTone, speed: number, signal?: AbortSignal) {
  const key = aiKeyFor('openai');
  if (!key) {
    throw new Error(t('Para esta voz pon tu clave de OpenAI en el panel IA.'));
  }
  const pieces: Float32Array[] = [];
  let rate = 24_000;
  for (const input of splitForLimit(text)) {
    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      signal,
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voice.id.split(':')[1], input, instructions: `Speak ${toneLine(tone, 'en')}. The text is in ${voice.language === 'en' ? 'English' : 'Spanish'}.`, response_format: 'wav', speed: Math.min(2, Math.max(0.5, speed)) }),
    });
    if (!response.ok) {
      throw await failure(response, 'OpenAI');
    }
    const decoded = decodeWav16(new Uint8Array(await response.arrayBuffer()));
    rate = decoded.sampleRate;
    pieces.push(decoded.samples);
  }
  const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
  const samples = new Float32Array(total);
  let offset = 0;
  for (const piece of pieces) {
    samples.set(piece, offset);
    offset += piece.length;
  }
  return { samples, sampleRate: rate };
}

/** Speaks `text` with a Gemini or OpenAI voice; same result as the local voices. */
export async function cloudSpeech(text: string, voice: VoiceInfo, options: { speed?: number; tone?: VoiceTone } = {}, signal?: AbortSignal) {
  const tone = options.tone ?? getVoiceTone();
  const speed = options.speed ?? 1;
  const { samples, sampleRate } = voice.engine === 'gemini' ? await geminiSpeech(text, voice, tone, speed, signal) : await openaiSpeech(text, voice, tone, speed, signal);
  if (samples.length === 0) {
    throw new Error(t('La IA devolvio un audio vacio.'));
  }
  const polished = polishVoice(Float32Array.from(samples), sampleRate, { room: false });
  return { blob: encodeWav(polished, sampleRate), duration: polished.length / sampleRate };
}
