import { useEffect, useRef } from 'react';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { drawLayer, resolveVisualLayers, type FrameSize } from '../../../core/engine/composition';
import { formatDimensions } from '../../../features/editor/model/timeline/format';
import { clipDuration } from '../../../features/editor/model/timeline/timeline-utils';
import type { EditorClip } from '../../../features/editor/types';

/** Pause between loops of a preview, seconds. */
const LOOP_GAP = 0.6;

/**
 * Small live preview of a generated clip (motion template, kinetic text style), drawn with the
 * same engine as the editor. Plays in a loop while `playing`, otherwise shows a resting frame.
 */
export function ClipPreviewCanvas({ clip, format, playing, width = 168, className }: { clip: EditorClip; format: StudioFormat; playing: boolean; width?: number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const base = formatDimensions(format);
  const height = Math.round((width * base.height) / base.width);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const frame: FrameSize = { width: canvas.width, height: canvas.height, baseWidth: base.width };
    const length = clipDuration(clip);
    const placed: EditorClip = { ...clip, startTime: 0 };

    const draw = (time: number) => {
      const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      gradient.addColorStop(0, '#1e293b');
      gradient.addColorStop(1, '#0b1220');
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      for (const layer of resolveVisualLayers([placed], Math.min(time, length - 0.001), () => 0)) {
        drawLayer(ctx, layer, null, frame);
      }
    };

    if (!playing) {
      draw(Math.min(length * 0.6, Math.max(0, length - 0.05)));
      return;
    }
    let raf = 0;
    const started = performance.now();
    const tick = (now: number) => {
      draw(((now - started) / 1000) % (length + LOOP_GAP));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [clip, format, playing, width, height, base.width]);

  return <canvas ref={canvasRef} style={{ width, height }} className={className} aria-hidden="true" />;
}
