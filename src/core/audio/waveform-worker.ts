/// <reference lib="webworker" />
import { computePeaks } from './waveform-peaks';

interface PeaksRequest {
  id: number;
  channel: Float32Array;
  sampleRate: number;
}

self.onmessage = (event: MessageEvent<PeaksRequest>) => {
  const { id, channel, sampleRate } = event.data;
  const peaks = computePeaks(channel, sampleRate);
  (self as unknown as Worker).postMessage({ id, peaks }, [peaks.buffer]);
};

export {};
