export type TickCallback = (now: number) => void;

/**
 * Calls `onTick` at a steady rate that keeps running while the tab is hidden.
 * Uses a dedicated worker timer when available and falls back to requestAnimationFrame.
 */
export class FrameTicker {
  private worker: Worker | null = null;
  private rafId = 0;
  private running = false;

  constructor(
    private readonly onTick: TickCallback,
    private readonly fps = 30,
  ) {}

  start() {
    if (this.running) {
      return;
    }

    this.running = true;

    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./tick-worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = () => {
          if (this.running) {
            this.onTick(performance.now());
          }
        };
        this.worker.postMessage({ type: 'start', intervalMs: Math.round(1000 / this.fps) });
        return;
      } catch {
        this.worker = null;
      }
    }

    const loop = (now: number) => {
      if (!this.running) {
        return;
      }

      this.onTick(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.rafId);

    if (this.worker) {
      this.worker.postMessage({ type: 'stop' });
      this.worker.terminate();
      this.worker = null;
    }
  }
}
