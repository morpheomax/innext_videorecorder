import { t } from '../../../i18n';
/**
 * "Point and ask": drag a box over the preview to tell the AI where something is. The box is in
 * fractions of the frame, so it does not depend on the preview size.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { FrameRegion } from '../../../features/agent/llm';

interface RegionPickerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  region: FrameRegion | null;
  picking: boolean;
  onPick: (region: FrameRegion) => void;
  onCancel: () => void;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function RegionPicker({ canvasRef, region, picking, onPick, onCancel }: RegionPickerProps) {
  const [box, setBox] = useState<Box | null>(null);
  const [draft, setDraft] = useState<FrameRegion | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  // Follow the canvas box inside its (relative) parent.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || (!picking && !region)) {
      return;
    }
    const measure = () => {
      const parent = canvas.parentElement?.getBoundingClientRect();
      const rect = canvas.getBoundingClientRect();
      if (parent) {
        setBox({ left: rect.left - parent.left, top: rect.top - parent.top, width: rect.width, height: rect.height });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [canvasRef, picking, region]);

  useEffect(() => {
    if (!picking) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        setDraft(null);
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [picking, onCancel]);

  if (!box || (!picking && !region)) {
    return null;
  }

  const toFraction = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: clamp01((event.clientX - rect.left) / rect.width), y: clamp01((event.clientY - rect.top) / rect.height) };
  };
  const shown = draft ?? region;

  return (
    <div
      className={`absolute z-20 ${picking ? 'cursor-crosshair bg-black/25' : 'pointer-events-none'}`}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-testid="region-picker"
      aria-label={picking ? t('Arrastra para marcar la zona para la IA') : t('Zona marcada para la IA')}
      onPointerDown={(event) => {
        if (!picking) {
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = toFraction(event);
        startRef.current = point;
        setDraft({ x0: point.x, y0: point.y, x1: point.x, y1: point.y });
      }}
      onPointerMove={(event) => {
        const start = startRef.current;
        if (!picking || !start) {
          return;
        }
        const point = toFraction(event);
        setDraft({ x0: Math.min(start.x, point.x), y0: Math.min(start.y, point.y), x1: Math.max(start.x, point.x), y1: Math.max(start.y, point.y) });
      }}
      onPointerUp={() => {
        const picked = draft;
        startRef.current = null;
        setDraft(null);
        if (!picking || !picked) {
          return;
        }
        // A click without dragging marks a small box around the point.
        const tiny = picked.x1 - picked.x0 < 0.02 && picked.y1 - picked.y0 < 0.02;
        onPick(tiny ? { x0: clamp01(picked.x0 - 0.08), y0: clamp01(picked.y0 - 0.08), x1: clamp01(picked.x0 + 0.08), y1: clamp01(picked.y0 + 0.08) } : picked);
      }}
    >
      {picking && !draft ? (
        <p className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-black/70 px-3 py-1 text-xs text-white">{t('Arrastra para marcar la zona · Esc cancela')}</p>
      ) : null}
      {shown ? (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-dashed border-amber-300 bg-amber-300/10"
          style={{ left: `${shown.x0 * 100}%`, top: `${shown.y0 * 100}%`, width: `${(shown.x1 - shown.x0) * 100}%`, height: `${(shown.y1 - shown.y0) * 100}%` }}
        >
          <span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-amber-300 px-1.5 text-[10px] font-semibold text-black">{t('Zona para la IA')}</span>
        </div>
      ) : null}
    </div>
  );
}
