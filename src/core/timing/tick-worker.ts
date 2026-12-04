/// <reference lib="webworker" />
// Timers inside a dedicated worker are not throttled when the page is hidden,
// unlike requestAnimationFrame (paused) or main-thread setInterval (>=1s).
let timer: ReturnType<typeof setInterval> | null = null;

self.onmessage = (event: MessageEvent<{ type: 'start'; intervalMs: number } | { type: 'stop' }>) => {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }

  if (event.data.type === 'start') {
    timer = setInterval(() => self.postMessage(performance.now()), event.data.intervalMs);
  }
};
