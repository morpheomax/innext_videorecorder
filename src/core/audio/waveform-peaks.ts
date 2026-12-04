/** Peak resolution kept per asset; clips slice and downsample from it. */
export const PEAKS_PER_SECOND = 50;

/** Absolute peak per window of `sampleRate / peaksPerSecond` samples. */
export function computePeaks(channel: Float32Array, sampleRate: number, peaksPerSecond = PEAKS_PER_SECOND) {
  const window = Math.max(1, Math.round(sampleRate / peaksPerSecond));
  const count = Math.ceil(channel.length / window);
  const peaks = new Float32Array(count);

  for (let index = 0; index < count; index += 1) {
    const start = index * window;
    const end = Math.min(channel.length, start + window);
    let peak = 0;
    for (let sample = start; sample < end; sample += 1) {
      const value = Math.abs(channel[sample]);
      if (value > peak) {
        peak = value;
      }
    }
    peaks[index] = peak;
  }

  return peaks;
}

/**
 * Bars (0..1, normalized to the asset's loudest peak) for the media range [start, end) in seconds.
 * Returns an empty array when the range holds no peaks.
 */
export function slicePeaks(
  peaks: Float32Array,
  startSeconds: number,
  endSeconds: number,
  bars: number,
  { peaksPerSecond = PEAKS_PER_SECOND, reversed = false }: { peaksPerSecond?: number; reversed?: boolean } = {},
) {
  const from = Math.max(0, Math.floor(startSeconds * peaksPerSecond));
  const to = Math.min(peaks.length, Math.ceil(endSeconds * peaksPerSecond));
  const safeBars = Math.max(1, Math.floor(bars));
  if (to <= from) {
    return [];
  }

  let max = 0.01;
  for (let index = 0; index < peaks.length; index += 1) {
    if (peaks[index] > max) {
      max = peaks[index];
    }
  }

  const span = to - from;
  const values: number[] = [];
  for (let bar = 0; bar < safeBars; bar += 1) {
    const barStart = from + Math.floor((bar * span) / safeBars);
    const barEnd = Math.max(barStart + 1, from + Math.floor(((bar + 1) * span) / safeBars));
    let peak = 0;
    for (let index = barStart; index < Math.min(barEnd, to); index += 1) {
      if (peaks[index] > peak) {
        peak = peaks[index];
      }
    }
    values.push(peak / max);
  }

  return reversed ? values.reverse() : values;
}
