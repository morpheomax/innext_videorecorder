import { t } from '../../i18n';
/**
 * Faster-than-real-time export with WebCodecs (via mediabunny).
 *
 * Every output frame is drawn with the same composition code as the preview, from frames
 * decoded at the exact media time. Audio is mixed offline in short segments, so memory stays
 * bounded and nothing plays through the speakers. The file is written to the origin private
 * file system when possible, then handed back as a Blob.
 */
import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  StreamTarget,
  WebMOutputFormat,
  type Quality,
  type Target,
  type WrappedCanvas,
} from 'mediabunny';
import { clipEnd, clipSpeed, isMediaClip } from '../../features/editor/model/timeline/timeline-utils';
import type { EditorClip } from '../../features/editor/types';
import type { StudioFormat } from '../compositor/stream-compositor';
import { createClipAudioChain } from '../audio/clip-audio-chain';
import { getAssetPeaks, waveformKeyFor } from '../audio/waveform-generator';
import type { DuckOptions } from '../../features/editor/model/audio/audio';
import { ensureScene3D } from './scene3d/runtime';
import { prepareLottie } from './lottie-runtime';
import { clipAudioGain, drawFrame, mediaTimeAt, resolveVisualLayers, type FrameSize, type MediaSource2D, type RenderLayer } from './composition';

export type ExportContainer = 'mp4' | 'webm';
export type ExportResolution = 720 | 1080 | 2160;
export type ExportQualityLevel = 'draft' | 'standard' | 'high';

export interface ExportJob {
  clips: EditorClip[];
  duration: number;
  format: StudioFormat;
  /** Width the project was authored at (preview width). */
  baseWidth: number;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  container: ExportContainer;
  quality: ExportQualityLevel;
  getBlob: (clip: EditorClip) => Blob | null;
  trackOrder: (trackId: string) => number;
  /** Volume, pan and audibility (mute/solo) of a track. */
  trackMix: (trackId: string) => { gain: number; pan: number; audible: boolean; duck?: number | null };
  signal?: AbortSignal;
  onProgress?: (progress: number, stage: string) => void;
}

export interface ExportResult {
  blob: Blob;
  mimeType: string;
  extension: string;
  videoCodec: string;
  audioCodec: string | null;
}

const AUDIO_SAMPLE_RATE = 48_000;
const AUDIO_SEGMENT_SECONDS = 10;

const QUALITY: Record<ExportQualityLevel, Quality> = {
  draft: QUALITY_MEDIUM,
  standard: QUALITY_HIGH,
  high: QUALITY_VERY_HIGH,
};

export function supportsWebCodecsExport() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof AudioEncoder !== 'undefined' && typeof OfflineAudioContext !== 'undefined';
}

/** Output frame size for a project format at a given resolution (short side). */
export function exportFrameSize(format: StudioFormat, resolution: ExportResolution) {
  const even = (value: number) => Math.round(value / 2) * 2;
  if (format === '9:16') {
    return { width: resolution, height: even((resolution * 16) / 9) };
  }
  if (format === '1:1') {
    return { width: resolution, height: resolution };
  }
  if (format === '4:5') {
    return { width: resolution, height: even((resolution * 5) / 4) };
  }
  return { width: even((resolution * 16) / 9), height: resolution };
}

class ExportCanceledError extends Error {
  constructor() {
    super('Exportacion cancelada.');
    this.name = 'AbortError';
  }
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new ExportCanceledError();
  }
}

/** One demuxer per media file, shared by all clips cut from it. */
class InputPool {
  private inputs = new Map<Blob, Input>();

  get(blob: Blob) {
    let input = this.inputs.get(blob);
    if (!input) {
      input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      this.inputs.set(blob, input);
    }
    return input;
  }

  dispose() {
    this.inputs.forEach((input) => input.dispose());
    this.inputs.clear();
  }
}

/** Yields the decoded frame of one clip for each output frame it appears in, in order. */
class ClipFrameReader {
  private iterator: AsyncGenerator<WrappedCanvas | null, void, unknown> | null = null;
  private last: MediaSource2D | null = null;

  constructor(
    private readonly pool: InputPool,
    private readonly blob: Blob,
    private readonly timestamps: number[],
    private readonly maxWidth: number,
  ) {}

  async next(): Promise<MediaSource2D | null> {
    if (!this.iterator) {
      const track = await this.pool.get(this.blob).getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) {
        this.iterator = (async function* empty() {})();
      } else {
        const width = Math.min(track.displayWidth, this.maxWidth);
        const sink = new CanvasSink(track, { width: Math.max(2, Math.round(width / 2) * 2) });
        this.iterator = sink.canvasesAtTimestamps(this.timestamps);
      }
    }

    const result = await this.iterator.next();
    if (!result.done && result.value) {
      const canvas = result.value.canvas;
      this.last = { image: canvas, width: canvas.width, height: canvas.height };
    }
    // Before the first decodable frame (or past the end) keep the last frame instead of a gap.
    return this.last;
  }

  async close() {
    await this.iterator?.return(undefined);
  }
}

async function createTarget(extension: string): Promise<{ target: Target; read: () => Promise<Blob>; cleanup: () => Promise<void> }> {
  try {
    const root = await navigator.storage.getDirectory();
    const name = `export-${Date.now()}.${extension}`;
    const handle = await root.getFileHandle(name, { create: true });
    if (typeof handle.createWritable !== 'function') {
      throw new Error(t('createWritable no disponible'));
    }
    const writable = await handle.createWritable();
    return {
      target: new StreamTarget(writable as unknown as WritableStream, { chunked: true, chunkSize: 4 * 1024 * 1024 }),
      read: () => handle.getFile(),
      cleanup: async () => {
        await writable.close().catch(() => undefined);
        await root.removeEntry(name).catch(() => undefined);
      },
    };
  } catch {
    const target = new BufferTarget();
    return {
      target,
      read: async () => new Blob([target.buffer ?? new ArrayBuffer(0)]),
      cleanup: async () => undefined,
    };
  }
}

/** Removes leftovers of exports that never finished (closed tab during export). */
export async function cleanupStaleExports(keep?: string) {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (name.startsWith('export-') && name !== keep) {
        await root.removeEntry(name).catch(() => undefined);
      }
    }
  } catch {
    // OPFS unavailable: nothing to clean.
  }
}

/**
 * Seconds mixed before each segment and thrown away, so compressors and filters enter the
 * segment with settled state instead of restarting every AUDIO_SEGMENT_SECONDS.
 */
const AUDIO_PREROLL_SECONDS = 0.5;

async function mixAudioSegment(job: ExportJob, pool: InputPool, sinks: Map<Blob, AudioBufferSink | null>, start: number, end: number, duck: DuckOptions) {
  const renderFrom = Math.max(0, start - AUDIO_PREROLL_SECONDS);
  const mixed = await mixAudioRange(job, pool, sinks, renderFrom, end, duck);
  const skip = Math.round((start - renderFrom) * AUDIO_SAMPLE_RATE);
  if (skip === 0) {
    return mixed;
  }
  // Same length the segment would have without pre-roll (keeps segments sample-aligned).
  const length = Math.max(1, Math.min(mixed.length - skip, Math.round((end - start) * AUDIO_SAMPLE_RATE)));
  const trimmed = new AudioBuffer({ numberOfChannels: mixed.numberOfChannels, length, sampleRate: mixed.sampleRate });
  for (let channel = 0; channel < mixed.numberOfChannels; channel += 1) {
    trimmed.copyToChannel(mixed.getChannelData(channel).subarray(skip, skip + length), channel);
  }
  return trimmed;
}

async function mixAudioRange(job: ExportJob, pool: InputPool, sinks: Map<Blob, AudioBufferSink | null>, start: number, end: number, duck: DuckOptions) {
  const length = Math.max(1, Math.round((end - start) * AUDIO_SAMPLE_RATE));
  const context = new OfflineAudioContext(2, length, AUDIO_SAMPLE_RATE);

  for (const clip of job.clips) {
    if (!isMediaClip(clip) || clip.muted || clip.reversed) {
      continue;
    }
    const mix = job.trackMix(clip.trackId);
    if (!mix.audible || mix.gain <= 0) {
      continue;
    }
    const from = Math.max(start, clip.startTime);
    const to = Math.min(end, clipEnd(clip));
    if (to <= from) {
      continue;
    }

    const blob = job.getBlob(clip);
    if (!blob) {
      continue;
    }
    if (!sinks.has(blob)) {
      const track = await pool.get(blob).getPrimaryAudioTrack().catch(() => null);
      sinks.set(blob, track && (await track.canDecode()) ? new AudioBufferSink(track) : null);
    }
    const sink = sinks.get(blob);
    if (!sink) {
      continue;
    }

    const speed = clipSpeed(clip);
    // source → EQ/compressor/gain chain → envelope → pan.
    const chain = createClipAudioChain(context, clip.audio);
    const gain = context.createGain();
    const panner = context.createStereoPanner();
    panner.pan.value = mix.pan;
    chain.output.connect(gain).connect(panner).connect(context.destination);

    // Gain envelope (fades, transitions, volume keyframes) sampled every 20 ms.
    const step = 0.02;
    gain.gain.setValueAtTime(clipAudioGain(clip, from, job.clips, duck) * mix.gain, from - start);
    for (let time = from + step; time < to; time += step) {
      gain.gain.linearRampToValueAtTime(clipAudioGain(clip, time, job.clips, duck) * mix.gain, time - start);
    }
    gain.gain.setValueAtTime(0, to - start);

    const mediaFrom = mediaTimeAt(clip, from - clip.startTime);
    const mediaTo = mediaTimeAt(clip, to - clip.startTime);
    for await (const chunk of sink.buffers(Math.max(0, mediaFrom - 0.05), mediaTo + 0.05)) {
      // Where this chunk's first sample lands on the timeline, relative to the segment.
      let when = clip.startTime + (chunk.timestamp - clip.trimStart) / speed - start;
      let offset = 0;
      const segmentFrom = from - start;
      if (when < segmentFrom) {
        offset = (segmentFrom - when) * speed;
        when = segmentFrom;
      }
      if (offset >= chunk.duration) {
        continue;
      }
      const source = context.createBufferSource();
      source.buffer = chunk.buffer;
      source.playbackRate.value = speed;
      source.connect(chain.input);
      source.start(when, offset);
      source.stop(to - start);
    }
  }

  return context.startRendering();
}

export async function exportTimeline(job: ExportJob): Promise<ExportResult> {
  const { signal } = job;
  const size = exportFrameSize(job.format, job.resolution);
  const frame: FrameSize = { ...size, baseWidth: job.baseWidth };
  const totalFrames = Math.max(1, Math.ceil(job.duration * job.fps));
  const report = (progress: number, stage: string) => job.onProgress?.(Math.min(1, Math.max(0, progress)), stage);

  const outputFormat = job.container === 'mp4' ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat();
  const quality = QUALITY[job.quality];
  const videoCodec = await getFirstEncodableVideoCodec(outputFormat.getSupportedVideoCodecs(), { width: size.width, height: size.height, bitrate: quality });
  if (!videoCodec) {
    throw new Error(t('Este navegador no puede codificar video {v0} a {width}x{height}.', { v0: job.container.toUpperCase(), width: size.width, height: size.height }));
  }

  const hasAudio = job.clips.some((clip) => isMediaClip(clip) && !clip.muted && !clip.reversed);
  const audioCodec = hasAudio
    ? await getFirstEncodableAudioCodec(outputFormat.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: AUDIO_SAMPLE_RATE, bitrate: quality })
    : null;

  if (job.clips.some((clip) => clip.motion?.scene3d)) {
    if (!(await ensureScene3D())) {
      throw new Error(t('No se pudo cargar el motor 3D para exportar la escena.'));
    }
  }
  const stickers = job.clips.flatMap((clip) => clip.motion?.elements ?? []).flatMap((element) => (element.type === 'lottie' && element.lottie ? [element.lottie.data] : []));
  if (stickers.length && !(await prepareLottie(stickers))) {
    throw new Error(t('No se pudo cargar una animacion Lottie para exportar.'));
  }

  const { target, read, cleanup } = await createTarget(outputFormat.fileExtension.replace('.', ''));
  const output = new Output({ format: outputFormat, target });

  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error(t('No se pudo crear el lienzo de exportacion.'));
  }

  const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate: quality, keyFrameInterval: 2, latencyMode: 'quality' });
  output.addVideoTrack(videoSource, { frameRate: job.fps });
  const audioSource = audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: quality }) : null;
  if (audioSource) {
    output.addAudioTrack(audioSource);
  }

  const pool = new InputPool();
  const audioSinks = new Map<Blob, AudioBufferSink | null>();
  const readers = new Map<string, ClipFrameReader>();
  const images = new Map<string, MediaSource2D | null>();
  const timeOf = (index: number) => index / job.fps;

  // Ducking listens to the other clips' levels: decode their peaks once (cached per asset).
  const clipPeaks = new Map<string, Float32Array | null>();
  if (job.clips.some((clip) => clip.audio?.duck || job.trackMix(clip.trackId).duck != null)) {
    for (const clip of job.clips) {
      const blob = isMediaClip(clip) ? job.getBlob(clip) : null;
      if (blob) {
        clipPeaks.set(clip.id, await getAssetPeaks(waveformKeyFor(blob, clip.assetId), blob));
      }
    }
  }
  const duck: DuckOptions = { peaksFor: (clip) => clipPeaks.get(clip.id), audible: (clip) => job.trackMix(clip.trackId).audible, trackDuck: (clip) => job.trackMix(clip.trackId).duck };

  try {
    await output.start();

    // Pass 1: which media time every video layer needs, per clip, in frame order.
    report(0, t('Preparando'));
    const layersByFrame: RenderLayer[][] = [];
    const timestampsByClip = new Map<string, number[]>();
    const lastFrameByClip = new Map<string, number>();
    for (let index = 0; index < totalFrames; index += 1) {
      const layers = resolveVisualLayers(job.clips, timeOf(index), job.trackOrder);
      layersByFrame.push(layers);
      for (const layer of layers) {
        if (layer.clip.kind === 'video') {
          const list = timestampsByClip.get(layer.clip.id) ?? [];
          list.push(layer.mediaTime);
          timestampsByClip.set(layer.clip.id, list);
          lastFrameByClip.set(layer.clip.id, index);
        }
      }
    }

    const maxSourceWidth = Math.max(size.width, size.height);
    for (const clip of job.clips) {
      const timestamps = timestampsByClip.get(clip.id);
      const blob = job.getBlob(clip);
      if (clip.kind === 'video' && timestamps && blob) {
        readers.set(clip.id, new ClipFrameReader(pool, blob, timestamps, maxSourceWidth));
      }
      if (clip.kind === 'image' && blob) {
        const bitmap = await createImageBitmap(blob).catch(() => null);
        images.set(clip.id, bitmap ? { image: bitmap, width: bitmap.width, height: bitmap.height } : null);
      }
    }

    // Pass 2: render, interleaving audio segments so the muxer never waits on one track.
    let audioRenderedUntil = 0;
    for (let index = 0; index < totalFrames; index += 1) {
      throwIfAborted(signal);
      const time = timeOf(index);

      if (audioSource && time >= audioRenderedUntil - 0.5 && audioRenderedUntil < job.duration) {
        const segmentEnd = Math.min(job.duration, audioRenderedUntil + AUDIO_SEGMENT_SECONDS);
        const buffer = await mixAudioSegment(job, pool, audioSinks, audioRenderedUntil, segmentEnd, duck);
        await audioSource.add(buffer);
        audioRenderedUntil = segmentEnd;
      }

      const layers = layersByFrame[index];
      const sources = new Map<RenderLayer, MediaSource2D | null>();
      for (const layer of layers) {
        if (layer.clip.kind === 'video') {
          sources.set(layer, (await readers.get(layer.clip.id)?.next()) ?? null);
        } else if (layer.clip.kind === 'image') {
          sources.set(layer, images.get(layer.clip.id) ?? null);
        }
      }
      drawFrame(ctx, layers, frame, (layer) => sources.get(layer) ?? null);
      await videoSource.add(time, 1 / job.fps);

      for (const [clipId, last] of lastFrameByClip) {
        if (last === index) {
          await readers.get(clipId)?.close();
          readers.delete(clipId);
        }
      }

      if (index % 5 === 0) {
        report(index / totalFrames, t('Renderizando'));
      }
      layersByFrame[index] = [];
    }

    videoSource.close();
    audioSource?.close();
    report(0.99, t('Finalizando'));
    await output.finalize();
    const blob = await read();
    const result: ExportResult = {
      blob: new Blob([blob], { type: outputFormat.mimeType }),
      mimeType: outputFormat.mimeType,
      extension: outputFormat.fileExtension.replace('.', ''),
      videoCodec,
      audioCodec,
    };
    report(1, t('Listo'));
    return result;
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') {
      await output.cancel().catch(() => undefined);
    }
    await cleanup();
    throw error;
  } finally {
    await Promise.all([...readers.values()].map((reader) => reader.close().catch(() => undefined)));
    images.forEach((image) => {
      if (image?.image instanceof ImageBitmap) {
        image.image.close();
      }
    });
    pool.dispose();
  }
}
