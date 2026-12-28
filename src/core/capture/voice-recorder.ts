/**
 * Records the user's own voice from the microphone (for narration), with the browser's echo
 * cancellation, noise suppression and automatic gain, and a level meter for the panel.
 * Then cleanRecording() removes the background noise (RNNoise), trims the silence at both ends
 * and evens out the voice to -16 LUFS. Everything stays in the browser.
 */
import { t } from '../../i18n';
import { denoiseSamples } from '../audio/denoise';
import { decodeSpeechAudio } from '../speech/transcriber';
import { encodeWav } from '../speech/text-to-speech';
import { polishVoice, trimSilence } from '../speech/voice-polish';

const RATE = 48_000;

export interface VoiceRecording {
  /** Microphone level now, 0..1 (for a meter). */
  level(): number;
  /** Stops and returns the recorded audio. */
  stop(): Promise<Blob>;
  /** Stops and throws the audio away. */
  cancel(): void;
}

function pickMime() {
  const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return options.find((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) ?? '';
}

/** Asks for the microphone and starts recording. */
export async function startVoiceRecording(): Promise<VoiceRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const buffer = new Float32Array(analyser.fftSize);
  const mime = pickMime();
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) {
      parts.push(event.data);
    }
  };
  recorder.start(250);
  const release = () => {
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => undefined);
  };
  return {
    level() {
      analyser.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const value of buffer) {
        sum += value * value;
      }
      // -60..0 dBFS shown as 0..1.
      const db = 10 * Math.log10(sum / buffer.length + 1e-12);
      return Math.max(0, Math.min(1, (db + 60) / 60));
    },
    stop() {
      return new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          release();
          resolve(new Blob(parts, { type: recorder.mimeType || mime || 'audio/webm' }));
        };
        recorder.stop();
      });
    },
    cancel() {
      recorder.onstop = release;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        release();
      }
    },
  };
}

/** The recording without background noise, trimmed (keeping 0.15 s) and at -16 LUFS, as a WAV. */
export async function cleanRecording(blob: Blob, onProgress?: (done: number) => void) {
  const samples = await decodeSpeechAudio(blob, 0, Number.MAX_SAFE_INTEGER, undefined, RATE);
  if (!samples || samples.length === 0) {
    throw new Error(t('No se escucho audio en la grabacion.'));
  }
  const clean = await denoiseSamples(samples, 1, onProgress);
  const trimmed = trimSilence(clean, RATE, -42, 0.15);
  if (trimmed.length < RATE * 0.3) {
    throw new Error(t('No se escucho tu voz: revisa que el microfono este activo.'));
  }
  const voice = polishVoice(Float32Array.from(trimmed), RATE, { room: false });
  return { blob: encodeWav(voice, RATE), duration: voice.length / RATE };
}
