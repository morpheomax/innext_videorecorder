/**
 * Preview proxies: light copies of heavy videos (4K, 1440p, 1080p60) made in the
 * browser with mediabunny. The preview plays the proxy; export always reads the
 * original. A proxy keeps the aspect ratio, so layout, fit and crop (which are
 * relative) stay identical, and it gets a short keyframe interval so scrubbing seeks
 * fast.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, getFirstEncodableVideoCodec, Input, Mp4OutputFormat, Output, WebMOutputFormat } from 'mediabunny';

/** Short side of a proxy, in pixels. */
export const PROXY_SHORT_SIDE = 720;
const PROXY_MAX_FPS = 30;

export interface VideoInfo {
  width: number;
  height: number;
  fps: number;
}

/** Whether a video is heavy enough for the preview to benefit from a proxy. */
export function needsProxy(info: VideoInfo) {
  const shortSide = Math.min(info.width, info.height);
  if (!shortSide) {
    return false;
  }
  return shortSide > 1080 || (shortSide >= 1080 && info.fps > 40);
}

/** Proxy frame size: short side PROXY_SHORT_SIDE, even dimensions, same aspect ratio. */
export function proxySize(width: number, height: number, shortSide = PROXY_SHORT_SIDE) {
  const scale = Math.min(1, shortSide / Math.max(1, Math.min(width, height)));
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export async function probeVideo(blob: Blob): Promise<VideoInfo | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) {
      return null;
    }
    const stats = await track.computePacketStats(90);
    return { width: track.displayWidth, height: track.displayHeight, fps: stats.averagePacketRate || 30 };
  } catch {
    return null;
  } finally {
    input.dispose?.();
  }
}

export interface ProxyOptions {
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

/** Transcodes `blob` into a preview proxy. Returns null when the browser cannot encode video. */
export async function createProxy(blob: Blob, info: VideoInfo, options: ProxyOptions = {}): Promise<Blob | null> {
  const size = proxySize(info.width, info.height);
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8'], size);
  if (!codec) {
    return null;
  }
  const mp4 = codec === 'avc';
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const target = new BufferTarget();
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target });
  try {
    const conversion = await Conversion.init({
      input,
      output,
      video: {
        width: size.width,
        height: size.height,
        fit: 'fill',
        codec,
        frameRate: Math.min(PROXY_MAX_FPS, Math.round(info.fps) || PROXY_MAX_FPS),
        bitrate: Math.round(size.width * size.height * 2.2),
        keyFrameInterval: 0.5,
      },
      audio: mp4 ? { codec: 'aac', bitrate: 128_000 } : { codec: 'opus', bitrate: 128_000 },
    });
    if (!conversion.isValid) {
      return null;
    }
    const abort = () => void conversion.cancel();
    options.signal?.addEventListener('abort', abort, { once: true });
    conversion.onProgress = (progress) => options.onProgress?.(progress);
    try {
      await conversion.execute();
    } finally {
      options.signal?.removeEventListener('abort', abort);
    }
    if (options.signal?.aborted || !target.buffer) {
      return null;
    }
    return new Blob([target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' });
  } finally {
    input.dispose?.();
  }
}
