import { t } from '../../i18n';
import { fixWebmDuration } from './webm-duration';

const preferredMimeTypes = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
];

export function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') {
    return '';
  }

  for (const mimeType of preferredMimeTypes) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return mimeType;
    }
  }

  return '';
}

export function extensionForMime(mimeType: string) {
  if (mimeType.includes('mp4')) {
    return 'mp4';
  }
  if (mimeType.startsWith('audio/')) {
    return mimeType.includes('ogg') ? 'ogg' : 'webm';
  }
  return 'webm';
}

export interface RecorderStartOptions {
  /** Target video bitrate. Defaults to the browser choice. */
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  /** How often MediaRecorder emits a chunk. */
  timesliceMs?: number;
  /**
   * Receives every chunk as soon as it is produced (e.g. to stream it to disk).
   * When provided, chunks are NOT kept in memory and `stop()` returns `blob: null`.
   */
  onChunk?: (chunk: Blob) => void | Promise<void>;
  /** Called when the recorder fails mid-recording. The recording is stopped. */
  onError?: (error: Error) => void;
}

export interface RecordingResult {
  /** The full recording when chunks were kept in memory; null when streamed through `onChunk`. */
  blob: Blob | null;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
}

const STOP_TIMEOUT_MS = 5000;

export class RecorderPipeline {
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private onChunk: RecorderStartOptions['onChunk'] | null = null;
  private pendingWrites: Promise<void> = Promise.resolve();
  private writeError: Error | null = null;
  private sizeBytes = 0;
  private activeStartedAt = 0;
  private accumulatedMs = 0;

  get state(): RecordingState {
    return this.mediaRecorder?.state ?? 'inactive';
  }

  /** Recorded time excluding pauses, in milliseconds. */
  getElapsedMs() {
    if (this.mediaRecorder?.state === 'recording') {
      return this.accumulatedMs + (performance.now() - this.activeStartedAt);
    }
    return this.accumulatedMs;
  }

  start(videoStream: MediaStream, audioTrack: MediaStreamTrack | null, options: RecorderStartOptions = {}) {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      throw new Error(t('Ya hay una grabacion en curso.'));
    }

    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (audioTrack) {
      tracks.push(audioTrack);
    }

    const stream = new MediaStream(tracks);
    const mimeType = pickMimeType();
    const recorderOptions: MediaRecorderOptions = {};
    if (mimeType) recorderOptions.mimeType = mimeType;
    if (options.videoBitsPerSecond) recorderOptions.videoBitsPerSecond = options.videoBitsPerSecond;
    if (options.audioBitsPerSecond) recorderOptions.audioBitsPerSecond = options.audioBitsPerSecond;

    const recorder = new MediaRecorder(stream, recorderOptions);
    this.mediaRecorder = recorder;
    this.recordedChunks = [];
    this.onChunk = options.onChunk ?? null;
    this.pendingWrites = Promise.resolve();
    this.writeError = null;
    this.sizeBytes = 0;
    this.accumulatedMs = 0;

    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size === 0) {
        return;
      }

      this.sizeBytes += event.data.size;

      const sink = this.onChunk;
      if (!sink) {
        this.recordedChunks.push(event.data);
        return;
      }

      // Keep chunk order: each write waits for the previous one.
      this.pendingWrites = this.pendingWrites.then(async () => {
        if (this.writeError) {
          return;
        }
        try {
          await sink(event.data);
        } catch (error) {
          this.writeError = error instanceof Error ? error : new Error(String(error));
          options.onError?.(this.writeError);
        }
      });
    });

    recorder.addEventListener('error', (event) => {
      const domError = (event as Event & { error?: DOMException }).error;
      const error = new Error(domError?.message || t('El grabador del navegador fallo.'));
      options.onError?.(error);
    });

    recorder.addEventListener('pause', () => {
      this.accumulatedMs += performance.now() - this.activeStartedAt;
    });
    recorder.addEventListener('resume', () => {
      this.activeStartedAt = performance.now();
    });

    recorder.start(options.timesliceMs ?? 1000);
    this.activeStartedAt = performance.now();
  }

  pause() {
    if (this.mediaRecorder?.state === 'recording') {
      this.mediaRecorder.pause();
    }
  }

  resume() {
    if (this.mediaRecorder?.state === 'paused') {
      this.mediaRecorder.resume();
    }
  }

  async stop(): Promise<RecordingResult | null> {
    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === 'inactive') {
      return null;
    }

    const durationMs = Math.round(this.getElapsedMs());

    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, STOP_TIMEOUT_MS);
      recorder.addEventListener(
        'stop',
        () => {
          window.clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );

      try {
        recorder.stop();
      } catch {
        window.clearTimeout(timeout);
        resolve();
      }
    });

    this.accumulatedMs = durationMs;
    await this.pendingWrites;

    const mimeType = recorder.mimeType || 'video/webm';
    let blob: Blob | null = null;
    if (!this.onChunk) {
      blob = await fixWebmDuration(new Blob(this.recordedChunks, { type: mimeType }), durationMs);
    }

    this.recordedChunks = [];
    this.mediaRecorder = null;
    this.onChunk = null;

    if (this.writeError) {
      throw this.writeError;
    }

    return { blob, mimeType, durationMs, sizeBytes: this.sizeBytes };
  }

  dispose() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }

    this.recordedChunks = [];
    this.mediaRecorder = null;
    this.onChunk = null;
  }
}
