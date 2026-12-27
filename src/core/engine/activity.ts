/**
 * Where the screen changes in a recording, for auto zoom. Decodes small frames (mediabunny) and
 * compares each one with the previous: changed pixels, and the box around them.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { ActivitySample } from '../../features/editor/model/timeline/auto-zoom';

const WIDTH = 192;
/** Grey level difference that counts as a change (0..255). */
const THRESHOLD = 28;

export interface ActivityResult {
  samples: ActivitySample[];
  /** Source width / height. */
  aspect: number;
}

/** Activity between media times `from` and `to`, `fps` comparisons per second. */
export async function analyzeActivity(blob: Blob, from: number, to: number, fps = 4, signal?: AbortSignal): Promise<ActivityResult | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) {
      return null;
    }
    const aspect = track.displayWidth / Math.max(1, track.displayHeight);
    const sink = new CanvasSink(track, { width: WIDTH });
    const times: number[] = [];
    for (let t = Math.max(0, from); t <= to; t += 1 / fps) {
      times.push(t);
    }
    const samples: ActivitySample[] = [];
    let previous: Uint8ClampedArray | null = null;
    let index = 0;
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      if (signal?.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      const t = times[index];
      index += 1;
      if (!wrapped) {
        continue;
      }
      const canvas = wrapped.canvas as HTMLCanvasElement | OffscreenCanvas;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!ctx) {
        continue;
      }
      const { width, height } = canvas;
      const pixels = ctx.getImageData(0, 0, width, height).data;
      const grey = new Uint8ClampedArray(width * height);
      for (let i = 0; i < grey.length; i += 1) {
        grey[i] = (pixels[i * 4] * 77 + pixels[i * 4 + 1] * 150 + pixels[i * 4 + 2] * 29) >> 8;
      }
      if (previous && previous.length === grey.length) {
        let count = 0;
        let x0 = width;
        let y0 = height;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const i = y * width + x;
            if (Math.abs(grey[i] - previous[i]) > THRESHOLD) {
              count += 1;
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        if (count > 0) {
          samples.push({ t, changed: count / grey.length, x0: x0 / width, y0: y0 / height, x1: (x1 + 1) / width, y1: (y1 + 1) / height });
        }
      }
      previous = grey;
    }
    return { samples, aspect };
  } finally {
    input.dispose();
  }
}
