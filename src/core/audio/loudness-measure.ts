import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny';
import { LoudnessMeter } from '../../features/editor/model/audio/loudness';

export interface LoudnessMeasurement {
  /** Integrated loudness, LUFS (-Infinity when silent). */
  lufs: number;
  /** Sample peak (0..1+). */
  peak: number;
}

/**
 * Measures the integrated loudness of `blob` between two media times, decoding in chunks so
 * long recordings do not have to fit in memory.
 */
export async function measureLoudness(blob: Blob, from: number, to: number, signal?: AbortSignal): Promise<LoudnessMeasurement | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) {
      return null;
    }
    const sink = new AudioBufferSink(track);
    let meter: LoudnessMeter | null = null;
    for await (const chunk of sink.buffers(from, to)) {
      if (signal?.aborted) {
        return null;
      }
      const buffer = chunk.buffer;
      meter ??= new LoudnessMeter(buffer.sampleRate);
      // Only the part of the chunk inside [from, to).
      const startSample = Math.max(0, Math.round((from - chunk.timestamp) * buffer.sampleRate));
      const endSample = Math.min(buffer.length, Math.round((to - chunk.timestamp) * buffer.sampleRate));
      if (endSample <= startSample) {
        continue;
      }
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, channel) => buffer.getChannelData(channel).subarray(startSample, endSample));
      // The export is stereo: a mono source plays on both channels (dual mono).
      if (channels.length === 1) {
        channels.push(channels[0]);
      }
      meter.push(channels);
    }
    return meter ? { lufs: meter.integrated(), peak: meter.samplePeak } : null;
  } finally {
    input.dispose();
  }
}
