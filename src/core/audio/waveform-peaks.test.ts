import { describe, expect, it } from 'vitest';
import { computePeaks, slicePeaks } from './waveform-peaks';

describe('computePeaks', () => {
  it('keeps the absolute peak of each window', () => {
    const channel = new Float32Array([0.1, -0.5, 0.2, 0.3, -0.9, 0.4]);
    expect(Array.from(computePeaks(channel, 2, 1))).toEqual([expect.closeTo(0.5), expect.closeTo(0.3), expect.closeTo(0.9)]);
  });
});

describe('slicePeaks', () => {
  const peaks = new Float32Array([0.2, 0.4, 0.6, 0.8, 1, 0.5]);

  it('slices the media range and normalizes to the asset peak', () => {
    expect(slicePeaks(peaks, 1, 3, 2, { peaksPerSecond: 1 })).toEqual([expect.closeTo(0.4), expect.closeTo(0.6)]);
  });

  it('downsamples by taking the max of each bar', () => {
    expect(slicePeaks(peaks, 0, 6, 3, { peaksPerSecond: 1 })).toEqual([expect.closeTo(0.4), expect.closeTo(0.8), expect.closeTo(1)]);
  });

  it('reverses bars for reversed clips', () => {
    expect(slicePeaks(peaks, 0, 2, 2, { peaksPerSecond: 1, reversed: true })).toEqual([expect.closeTo(0.4), expect.closeTo(0.2)]);
  });

  it('returns nothing for an empty range', () => {
    expect(slicePeaks(peaks, 10, 12, 4, { peaksPerSecond: 1 })).toEqual([]);
  });
});
