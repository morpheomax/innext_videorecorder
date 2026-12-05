import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPlayheadStore } from './playhead-store';

interface UseEditorPlaybackOptions {
  totalDuration: number;
  syncMediaPlayback: () => void;
  renderPreview: () => void;
  pauseMedia: () => void;
  resumeAudio: () => void;
  onEnd: () => void;
  onTick?: (time: number) => void;
  notifyEmpty: () => void;
}

/** Shuttle speeds for J/K/L (pressing L or J again goes faster). */
export const SHUTTLE_SPEEDS = [1, 2, 4] as const;

/** How often the React copy of the time follows the playhead while playing (ms). */
const COARSE_UPDATE_MS = 250;

/**
 * Playback clock. The exact time lives in `playhead` (updated every frame); `currentTime` is the
 * React copy, exact while paused and refreshed a few times per second while playing.
 * `rate` is the playback speed: negative plays backwards (J).
 */
export function useEditorPlayback({
  totalDuration,
  syncMediaPlayback,
  renderPreview,
  pauseMedia,
  resumeAudio,
  onEnd,
  onTick,
  notifyEmpty,
}: UseEditorPlaybackOptions) {
  const [playhead] = useState(() => createPlayheadStore(0));
  const [currentTime, setCurrentTimeState] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  // Synchronous copy so quick key repeats (L, L) see the state they just set.
  const shuttleRef = useRef({ playing: false, rate: 1 });
  shuttleRef.current = { playing: isPlaying, rate };
  const callbacksRef = useRef({ syncMediaPlayback, renderPreview, onEnd, onTick });
  callbacksRef.current = { syncMediaPlayback, renderPreview, onEnd, onTick };

  const setCurrentTime: Dispatch<SetStateAction<number>> = (value) => {
    const next = typeof value === 'function' ? value(playhead.get()) : value;
    playhead.set(next);
    setCurrentTimeState(next);
  };

  useEffect(() => {
    // Paused: the editor renders on demand (state changes, media events), not every frame.
    if (!isPlaying) {
      setCurrentTimeState(playhead.get());
      return;
    }

    let frame = 0;
    let lastTimestamp: number | null = null;
    let lastCoarse = 0;

    const loop = (timestamp: number) => {
      const last = lastTimestamp;
      const delta = last ? (timestamp - last) / 1000 : 0;
      lastTimestamp = timestamp;

      if (totalDuration > 0) {
        const next = playhead.get() + delta * rate;
        // Forward stops at the end, backwards (J) at the start.
        if ((rate > 0 && next >= totalDuration) || (rate < 0 && next <= 0)) {
          const edge = rate > 0 ? totalDuration : 0;
          playhead.set(edge);
          callbacksRef.current.onTick?.(edge);
          setCurrentTimeState(edge);
          callbacksRef.current.onEnd();
          callbacksRef.current.syncMediaPlayback();
          callbacksRef.current.renderPreview();
          return;
        }
        playhead.set(next);
        callbacksRef.current.onTick?.(next);
        if (timestamp - lastCoarse >= COARSE_UPDATE_MS) {
          lastCoarse = timestamp;
          setCurrentTimeState(next);
        }
      }

      callbacksRef.current.syncMediaPlayback();
      callbacksRef.current.renderPreview();
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, totalDuration, rate, playhead]);

  /** External start/stop (export, project load): always normal forward speed. */
  const setPlaying: Dispatch<SetStateAction<boolean>> = (value) => {
    shuttleRef.current = { playing: typeof value === 'boolean' ? value : shuttleRef.current.playing, rate: 1 };
    setRate(1);
    setIsPlaying(value);
  };

  function seekTo(time: number) {
    pauseMedia();
    setIsPlaying(false);
    setCurrentTime(Math.max(0, Math.min(totalDuration || 0, time)));
  }

  function startPlayback(nextRate: number) {
    if (totalDuration === 0) {
      notifyEmpty();
      return;
    }
    resumeAudio();
    if (nextRate > 0 && playhead.get() >= totalDuration) {
      setCurrentTime(0);
    }
    if (nextRate < 0 && playhead.get() <= 0) {
      return;
    }
    shuttleRef.current = { playing: true, rate: nextRate };
    setRate(nextRate);
    setIsPlaying(true);
  }

  function pausePlayback() {
    shuttleRef.current = { playing: false, rate: 1 };
    pauseMedia();
    setIsPlaying(false);
    setRate(1);
  }

  function togglePlayback() {
    if (shuttleRef.current.playing) {
      pausePlayback();
      return;
    }
    startPlayback(1);
  }

  /** J (-1) / L (1): play in that direction; pressing again while playing goes faster. */
  function shuttle(direction: 1 | -1) {
    const current = shuttleRef.current;
    if (current.playing && Math.sign(current.rate) === direction) {
      const index = SHUTTLE_SPEEDS.indexOf(Math.abs(current.rate) as (typeof SHUTTLE_SPEEDS)[number]);
      startPlayback(direction * SHUTTLE_SPEEDS[Math.min(SHUTTLE_SPEEDS.length - 1, index + 1)]);
      return;
    }
    startPlayback(direction);
  }

  return {
    playhead,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying: setPlaying,
    rate,
    seekTo,
    togglePlayback,
    pausePlayback,
    shuttle,
  };
}
