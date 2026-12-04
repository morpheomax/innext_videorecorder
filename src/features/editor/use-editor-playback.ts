import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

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
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const callbacksRef = useRef({ syncMediaPlayback, renderPreview, onEnd, onTick });
  callbacksRef.current = { syncMediaPlayback, renderPreview, onEnd, onTick };

  useEffect(() => {
    // Paused: the editor renders on demand (state changes, media events), not every frame.
    if (!isPlaying) {
      return;
    }

    let frame = 0;
    let lastTimestamp: number | null = null;

    const loop = (timestamp: number) => {
      const last = lastTimestamp;
      const delta = last ? (timestamp - last) / 1000 : 0;
      lastTimestamp = timestamp;

      setCurrentTime((time) => {
        if (totalDuration <= 0) {
          return time;
        }

        const next = time + delta;
        callbacksRef.current.onTick?.(Math.min(next, totalDuration));
        if (next >= totalDuration) {
          callbacksRef.current.onEnd();
          return totalDuration;
        }

        return next;
      });

      callbacksRef.current.syncMediaPlayback();
      callbacksRef.current.renderPreview();
      frame = requestAnimationFrame(loop);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, totalDuration]);

  function seekTo(time: number) {
    pauseMedia();
    setIsPlaying(false);
    setCurrentTime(Math.max(0, Math.min(totalDuration || 0, time)));
  }

  function togglePlayback() {
    if (totalDuration === 0) {
      notifyEmpty();
      return;
    }

    resumeAudio();
    if (currentTime >= totalDuration) {
      setCurrentTime(0);
    }
    setIsPlaying((value) => !value);
  }

  return {
    currentTime,
    setCurrentTime: setCurrentTime as Dispatch<SetStateAction<number>>,
    isPlaying,
    setIsPlaying,
    seekTo,
    togglePlayback,
  };
}
