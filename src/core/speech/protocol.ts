/** Messages between the editor and the speech recognition worker. */

export interface TranscribeRequest {
  type: 'transcribe';
  id: number;
  /** 16 kHz mono samples. */
  audio: Float32Array;
  /** Hugging Face model id. */
  model: string;
  /** Whisper language name ("spanish") or "auto". */
  language: string;
}

export type WorkerMessage =
  | { type: 'status'; id: number; status: 'loading' | 'transcribing'; device: string }
  | { type: 'download'; id: number; loaded: number; total: number }
  | { type: 'result'; id: number; text: string; chunks: Array<{ text: string; timestamp: [number, number | null] }>; device: string }
  | { type: 'error'; id: number; message: string };
