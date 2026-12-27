import { audioValue, dbToGain } from '../../features/editor/model/audio/audio';
import type { ClipAudio } from '../../features/editor/types';

/**
 * Per-clip audio processing: high-pass → 3-band EQ → compressor (optional) → gain.
 * Built the same way on the preview AudioContext and the export OfflineAudioContext.
 */
export interface ClipAudioChain {
  input: AudioNode;
  output: AudioNode;
  update: (audio: ClipAudio | undefined) => void;
  disconnect: () => void;
}

/** Below this the high-pass sits at 10 Hz, inaudible: effectively off. */
const HIGHPASS_OFF = 10;

export function createClipAudioChain(context: BaseAudioContext, audio: ClipAudio | undefined): ClipAudioChain {
  const highpass = context.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.Q.value = 0.707;
  const low = context.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 200;
  const mid = context.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1500;
  mid.Q.value = 0.9;
  const high = context.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 5000;
  const compressor = context.createDynamicsCompressor();
  compressor.knee.value = 6;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.15;
  const output = context.createGain();

  highpass.connect(low);
  low.connect(mid);
  mid.connect(high);
  let compressed: boolean | null = null;

  const update = (next: ClipAudio | undefined) => {
    const cutoff = audioValue(next, 'highpass');
    highpass.frequency.value = cutoff > 0 ? cutoff : HIGHPASS_OFF;
    low.gain.value = audioValue(next, 'eqLow');
    mid.gain.value = audioValue(next, 'eqMid');
    high.gain.value = audioValue(next, 'eqHigh');
    compressor.threshold.value = audioValue(next, 'compThreshold');
    compressor.ratio.value = audioValue(next, 'compRatio');
    output.gain.value = dbToGain(audioValue(next, 'gainDb'));
    const wantCompressor = Boolean(next?.compressor);
    if (wantCompressor !== compressed) {
      high.disconnect();
      compressor.disconnect();
      if (wantCompressor) {
        high.connect(compressor).connect(output);
      } else {
        high.connect(output);
      }
      compressed = wantCompressor;
    }
  };
  update(audio);

  return {
    input: highpass,
    output,
    update,
    disconnect: () => [highpass, low, mid, high, compressor, output].forEach((node) => node.disconnect()),
  };
}
