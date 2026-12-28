import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LLM_PROVIDERS } from '../../features/agent/llm';
import { loadSettings, saveSettings } from '../../features/agent/llm-settings';
import { cloudSpeech, cloudVoiceReady, decodeWav16, splitForLimit } from './cloud-voices';
import { encodeWav } from './text-to-speech-wav';
import { kokoroChunks, kokoroPhonemeText, kokoroStyleRow, kokoroTokens } from './kokoro-tokens';
import { isLocalVoice, VOICES, voiceInfo } from './voices';

function pcm(seconds: number, rate = 24_000) {
  const samples = Float32Array.from({ length: Math.round(seconds * rate) }, (_, index) => 0.2 * Math.sin((2 * Math.PI * 200 * index) / rate));
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((value, index) => view.setInt16(index * 2, Math.round(value * 0x7fff), true));
  return bytes;
}

function base64(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

// Node's own (empty) localStorage hides the DOM one: a small in-memory store instead.
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key), clear: () => store.clear() });
});

afterEach(() => {
  saveSettings({ provider: 'claude', model: 'claude-opus-5-5', remember: false }, '');
  vi.unstubAllGlobals();
});

describe('voices from the user AI', () => {
  it('turn on only with a key for their provider', () => {
    const gemini = voiceInfo('gemini:Kore');
    expect(gemini.engine).toBe('gemini');
    expect(cloudVoiceReady(gemini)).toBe(false);
    saveSettings({ provider: 'gemini', model: 'gemini-helium', remember: false }, 'AIza-test');
    expect(cloudVoiceReady(gemini)).toBe(true);
    expect(cloudVoiceReady(voiceInfo('openai:nova'))).toBe(false);
    // Not remembered: the key is not written to the device.
    expect(localStorage.getItem('studio-recorder:ai-settings')).not.toContain('AIza-test');
  });

  it('asks Gemini for audio with the chosen voice and tone, using the newest flash TTS model', async () => {
    saveSettings({ provider: 'gemini', model: 'gemini-helium', remember: false }, 'AIza-test');
    const calls: Array<{ url: string; body?: unknown; headers: Record<string, string> }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: init.headers as Record<string, string> });
      if (url.includes('/models?')) {
        return new Response(JSON.stringify({ models: [{ name: 'models/gemini-3.1-flash-tts-preview' }, { name: 'models/gemini-3.8-flash-tts' }, { name: 'models/gemini-3.8-pro-tts' }, { name: 'models/gemini-helium' }] }));
      }
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: base64(pcm(1.5)) } }] } }] }));
    });
    const { blob, duration } = await cloudSpeech('Hola, ¿cómo estás?', voiceInfo('gemini:Puck'), { tone: 'warm' });
    expect(duration).toBeCloseTo(1.5, 2);
    expect(blob.type).toBe('audio/wav');
    expect(calls[1].url).toContain('/models/gemini-3.8-flash-tts:generateContent');
    expect(calls[1].headers['x-goog-api-key']).toBe('AIza-test');
    const body = calls[1].body as { contents: Array<{ parts: Array<{ text: string }> }>; generationConfig: { responseModalities: string[]; speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } } } };
    expect(body.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Puck');
    expect(body.contents[0].parts[0].text).toMatch(/cálido y cercano[\s\S]*Hola, ¿cómo estás\?/);
  });

  it('asks OpenAI for a WAV with instructions and joins long texts', async () => {
    saveSettings({ provider: 'openai', model: 'gpt-5', remember: false }, 'sk-test');
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(await encodeWav(Float32Array.from(new Float32Array(24_000).map((_, index) => 0.2 * Math.sin(index / 10))), 24_000).arrayBuffer());
    });
    const text = `${'Una frase de prueba. '.repeat(250)}Fin.`;
    const { duration } = await cloudSpeech(text, voiceInfo('openai:onyx:en'), { tone: 'excited', speed: 1.1 });
    expect(bodies.length).toBe(splitForLimit(text).length);
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies[0]).toMatchObject({ model: 'gpt-4o-mini-tts', voice: 'onyx', response_format: 'wav', speed: 1.1 });
    expect(String(bodies[0].instructions)).toMatch(/energy/);
    expect(duration).toBeCloseTo(bodies.length, 1);
  });

  it('explains a rejected key instead of a raw error', async () => {
    saveSettings({ provider: 'openai', model: 'gpt-5', remember: false }, 'sk-bad');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 }));
    await expect(cloudSpeech('Hola', voiceInfo('openai:nova'))).rejects.toThrow(/rechazo la clave/);
  });

  it('reads 16-bit WAVs, also streamed ones without a data length', () => {
    const wav = new Uint8Array(encodeWavBytes(0.5));
    new DataView(wav.buffer).setUint32(40, 0xffffffff, true);
    const decoded = decodeWav16(wav);
    expect(decoded.sampleRate).toBe(24_000);
    expect(decoded.samples.length).toBe(12_000);
  });

  it('cuts long texts between sentences', () => {
    const parts = splitForLimit('Uno dos tres. Cuatro cinco seis. Siete ocho nueve.', 20);
    expect(parts).toEqual(['Uno dos tres.', 'Cuatro cinco seis.', 'Siete ocho nueve.']);
  });
});

function encodeWavBytes(seconds: number) {
  // A 16-bit mono WAV header, built by hand (reading a Blob is async).
  const samples = new Float32Array(Math.round(seconds * 24_000));
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  [...'RIFF'].forEach((char, index) => (bytes[index] = char.charCodeAt(0)));
  view.setUint32(4, 36 + samples.length * 2, true);
  [...'WAVEfmt '].forEach((char, index) => (bytes[8 + index] = char.charCodeAt(0)));
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24_000, true);
  view.setUint32(28, 48_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  [...'data'].forEach((char, index) => (bytes[36 + index] = char.charCodeAt(0)));
  view.setUint32(40, samples.length * 2, true);
  return bytes;
}

describe('Kokoro input', () => {
  it('maps our phonemes to its tokens, wrapped in $', () => {
    const text = kokoroPhonemeText(['o', 'l', 'ˈ', 'a', ',', ' ', 'ʲ', 'o', '¶'], 'es');
    expect(text).toBe('olˈa, jo');
    const ids = kokoroTokens(text);
    expect(ids[0]).toBe(0);
    expect(ids.at(-1)).toBe(0);
    expect(ids).toHaveLength(text.length + 2);
    expect(kokoroPhonemeText(['r', 'ɛ', 'd'], 'en')).toBe('ɹɛd');
  });

  it('splits long sentences at pauses and picks the style row by length', () => {
    const long = Array.from({ length: 80 }, () => 'ola ola,').join(' ');
    const chunks = kokoroChunks(long);
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach((chunk) => expect([...chunk].length).toBeLessThanOrEqual(508));
    expect(kokoroStyleRow(2)).toBe(0);
    expect(kokoroStyleRow(10)).toBe(8);
    expect(kokoroStyleRow(5000)).toBe(509);
  });
});

describe('voice catalog', () => {
  it('has a male and a female voice in each language for every engine, with unique ids', () => {
    expect(new Set(VOICES.map((voice) => voice.id)).size).toBe(VOICES.length);
    for (const engine of ['piper', 'kokoro', 'gemini', 'openai'] as const) {
      for (const language of ['es', 'en'] as const) {
        const voices = VOICES.filter((voice) => voice.engine === engine && voice.language === language);
        expect(voices.some((voice) => voice.gender === 'male'), `${engine} ${language} male`).toBe(true);
        expect(voices.some((voice) => voice.gender === 'female'), `${engine} ${language} female`).toBe(true);
      }
    }
    expect(isLocalVoice(VOICES[0])).toBe(true);
  });

  it('defaults the AI settings to the first Claude model', () => {
    expect(loadSettings().model).toBe(LLM_PROVIDERS.claude.models[0].id);
  });
});
