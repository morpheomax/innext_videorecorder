import { t } from '../../../i18n';
import { useRef, useState } from 'react';
import { BEZIER_PRESETS, EASING_HANDLES, formatPropertyValue, moveKeyframe, propertyInfo, setKeyframeEasing, valueAt } from '../../../features/editor/model/motion/keyframes';
import { snapToFrame } from '../../../features/editor/model/timeline/time';
import { clipDuration } from '../../../features/editor/model/timeline/timeline-utils';
import type { BezierHandles, ClipKeyframes, EditorClip, Keyframe, KeyframeProperty } from '../../../features/editor/types';

interface GraphEditorProps {
  clip: EditorClip;
  property: KeyframeProperty;
  /** Playhead, seconds from the clip start. */
  localTime: number;
  fps: number;
  onChange: (keyframes: ClipKeyframes | undefined) => void;
  onBegin: () => void;
  onEnd: () => void;
  onSeek: (localTime: number) => void;
}

const WIDTH = 268;
const HEIGHT = 120;
const PAD = 10;

function handlesOf(key: Keyframe): BezierHandles | null {
  if (key.easing === 'hold') {
    return null;
  }
  return key.easing === 'bezier' ? key.bezier ?? EASING_HANDLES['ease-in-out'] : EASING_HANDLES[key.easing];
}

/**
 * Value graph of one property (like After Effects' graph editor): drag keyframes in time and
 * value, click to move the playhead, and shape the curve of the selected segment below.
 */
export function GraphEditor({ clip, property, localTime, fps, onChange, onBegin, onEnd, onSeek }: GraphEditorProps) {
  const info = propertyInfo(property);
  const duration = Math.max(clipDuration(clip), 1 / fps);
  const keys = clip.keyframes?.[property] ?? [];
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ index: number; time: number } | null>(null);
  const [selectedTime, setSelectedTime] = useState<number | null>(null);

  const samples = Array.from({ length: 121 }, (_, index) => {
    const time = (index / 120) * duration;
    return { time, value: valueAt(clip, property, time) };
  });
  const values = [...samples.map((sample) => sample.value), ...keys.map((key) => key.value)];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < info.step * 4) {
    const middle = (max + min) / 2;
    const half = Math.max(info.step * 10, (info.max - info.min) / 20);
    min = middle - half;
    max = middle + half;
  }
  const margin = (max - min) * 0.12;
  min -= margin;
  max += margin;

  const toX = (time: number) => PAD + (time / duration) * (WIDTH - PAD * 2);
  const toY = (value: number) => HEIGHT - PAD - ((value - min) / (max - min)) * (HEIGHT - PAD * 2);
  const fromPointer = (event: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
    const time = Math.min(duration, Math.max(0, ((x - PAD) / (WIDTH - PAD * 2)) * duration));
    const rawValue = min + ((HEIGHT - PAD - y) / (HEIGHT - PAD * 2)) * (max - min);
    const value = Math.min(info.max, Math.max(info.min, Math.round(rawValue / info.step) * info.step));
    return { time: snapToFrame(time, fps), value };
  };

  const selected = keys.find((key) => selectedTime !== null && Math.abs(key.time - selectedTime) < 1e-3) ?? keys.find((key) => Math.abs(key.time - localTime) < 1e-3) ?? keys[0];
  const selectedIndex = selected ? keys.indexOf(selected) : -1;
  const segmentOpen = selectedIndex >= 0 && selectedIndex < keys.length - 1;

  return (
    <div className="space-y-2" data-testid="graph-editor">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-[120px] w-full cursor-crosshair touch-none rounded-md border border-white/[0.07] bg-black/30"
        role="img"
        aria-label={t('Curva de {label}', { label: info.label })}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) {
            onSeek(fromPointer(event).time);
          }
        }}
      >
        <line x1={PAD} x2={WIDTH - PAD} y1={toY(min + margin)} y2={toY(min + margin)} stroke="rgba(255,255,255,0.06)" />
        <line x1={PAD} x2={WIDTH - PAD} y1={toY(max - margin)} y2={toY(max - margin)} stroke="rgba(255,255,255,0.06)" />
        <text x={PAD} y={toY(max - margin) - 2} fill="rgba(255,255,255,0.35)" fontSize="8">{formatPropertyValue(property, max - margin)}</text>
        <text x={PAD} y={toY(min + margin) + 9} fill="rgba(255,255,255,0.35)" fontSize="8">{formatPropertyValue(property, min + margin)}</text>
        <line x1={toX(localTime)} x2={toX(localTime)} y1={0} y2={HEIGHT} stroke="rgba(251,113,133,0.7)" pointerEvents="none" />
        <polyline points={samples.map((sample) => `${toX(sample.time).toFixed(1)},${toY(sample.value).toFixed(1)}`).join(' ')} fill="none" stroke="rgb(110,231,183)" strokeWidth="1.6" pointerEvents="none" />
        {keys.map((key, index) => {
          const isSelected = key === selected;
          return (
            <rect
              // Index keys: the element must survive time changes while it is being dragged.
              key={index}
              x={toX(key.time) - 4.5}
              y={toY(key.value) - 4.5}
              width={9}
              height={9}
              transform={`rotate(45 ${toX(key.time)} ${toY(key.value)})`}
              className="cursor-move"
              fill={isSelected ? 'rgb(252,211,77)' : 'rgb(253,230,138)'}
              stroke={isSelected ? '#fff' : 'rgba(0,0,0,0.5)'}
              strokeWidth={1}
              role="button"
              aria-label={t('Keyframe {v0} en {v1} s', { v0: formatPropertyValue(property, key.value), v1: key.time.toFixed(2) })}
              onPointerDown={(event) => {
                event.stopPropagation();
                (event.currentTarget as Element).setPointerCapture(event.pointerId);
                dragRef.current = { index, time: key.time };
                setSelectedTime(key.time);
                onBegin();
              }}
              onPointerMove={(event) => {
                if (!dragRef.current) {
                  return;
                }
                const point = fromPointer(event);
                const next = moveKeyframe(clip, property, dragRef.current.time, point.time, point.value, duration);
                // Keys keep their order, so the dragged one is still at the same index.
                dragRef.current = { index: dragRef.current.index, time: next?.[property]?.[dragRef.current.index]?.time ?? dragRef.current.time };
                setSelectedTime(dragRef.current.time);
                onChange(next);
              }}
              onPointerUp={() => {
                if (dragRef.current) {
                  onSeek(dragRef.current.time);
                }
                dragRef.current = null;
                onEnd();
              }}
            />
          );
        })}
      </svg>
      {segmentOpen && selected ? (
        <BezierEditor
          handles={handlesOf(selected)}
          onBegin={onBegin}
          onEnd={onEnd}
          onChange={(handles) => onChange(handles ? setKeyframeEasing(clip, property, selected.time, 'bezier', handles) : setKeyframeEasing(clip, property, selected.time, 'hold'))}
        />
      ) : (
        <p className="ui-hint">{t('Selecciona un keyframe que tenga otro despues para editar su curva.')}</p>
      )}
    </div>
  );
}

const BOX = 96;
const BOX_PAD = 22;

/** Speed curve of one segment: drag the two handles (cubic-bezier). */
function BezierEditor({ handles, onChange, onBegin, onEnd }: { handles: BezierHandles | null; onChange: (handles: BezierHandles | null) => void; onBegin: () => void; onEnd: () => void }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<0 | 1 | null>(null);
  const size = BOX + BOX_PAD * 2;
  const toX = (value: number) => BOX_PAD + value * BOX;
  const toY = (value: number) => BOX_PAD + (1 - value) * BOX;
  const current = handles ?? [0, 0, 1, 1];
  const [x1, y1, x2, y2] = current;

  return (
    <div className="flex items-start gap-2">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${size} ${size}`}
        className="h-[110px] w-[110px] shrink-0 touch-none rounded-md border border-white/[0.07] bg-black/30"
        role="img"
        aria-label={t('Curva de velocidad')}
        onPointerMove={(event) => {
          if (dragRef.current === null) {
            return;
          }
          const rect = svgRef.current!.getBoundingClientRect();
          const x = Math.min(1, Math.max(0, (((event.clientX - rect.left) / rect.width) * size - BOX_PAD) / BOX));
          const y = Math.min(1.8, Math.max(-0.8, 1 - (((event.clientY - rect.top) / rect.height) * size - BOX_PAD) / BOX));
          const next: BezierHandles = dragRef.current === 0 ? [x, y, x2, y2] : [x1, y1, x, y];
          onChange(next.map((value) => Math.round(value * 100) / 100) as BezierHandles);
        }}
        onPointerUp={() => {
          if (dragRef.current !== null) {
            dragRef.current = null;
            onEnd();
          }
        }}
      >
        <rect x={BOX_PAD} y={BOX_PAD} width={BOX} height={BOX} fill="none" stroke="rgba(255,255,255,0.08)" />
        {handles ? (
          <>
            <line x1={toX(0)} y1={toY(0)} x2={toX(x1)} y2={toY(y1)} stroke="rgba(252,211,77,0.6)" />
            <line x1={toX(1)} y1={toY(1)} x2={toX(x2)} y2={toY(y2)} stroke="rgba(252,211,77,0.6)" />
            <path d={`M ${toX(0)} ${toY(0)} C ${toX(x1)} ${toY(y1)}, ${toX(x2)} ${toY(y2)}, ${toX(1)} ${toY(1)}`} fill="none" stroke="rgb(110,231,183)" strokeWidth="2" />
            {([0, 1] as const).map((index) => (
              <circle
                key={index}
                cx={toX(index === 0 ? x1 : x2)}
                cy={toY(index === 0 ? y1 : y2)}
                r={5}
                fill="rgb(252,211,77)"
                className="cursor-move"
                role="button"
                aria-label={index === 0 ? t('Tirador de salida') : t('Tirador de llegada')}
                onPointerDown={(event) => {
                  (event.currentTarget.ownerSVGElement ?? event.currentTarget).setPointerCapture(event.pointerId);
                  dragRef.current = index;
                  onBegin();
                }}
              />
            ))}
          </>
        ) : (
          <path d={`M ${toX(0)} ${toY(0)} H ${toX(1)} V ${toY(1)}`} fill="none" stroke="rgb(110,231,183)" strokeWidth="2" />
        )}
      </svg>
      <div className="flex min-w-0 flex-wrap gap-1">
        {BEZIER_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="ui-btn ui-btn-sm h-6 px-1.5 text-[10px]"
            data-active={Boolean(handles) && preset.handles.every((value, index) => Math.abs(value - current[index]) < 0.01)}
            onClick={() => onChange(preset.handles)}
            title={t('Aplicar la curva "{label}" entre este keyframe y el siguiente', { label: preset.label })}
          >
            {preset.label}
          </button>
        ))}
        <button type="button" className="ui-btn ui-btn-sm h-6 px-1.5 text-[10px]" data-active={!handles} onClick={() => onChange(null)} title={t('El valor salta al siguiente keyframe')}>
          {t('Mantener')}
        </button>
        <p className="ui-hint w-full font-mono">{handles ? `cubic-bezier(${current.join(', ')})` : t('Sin interpolacion')}</p>
      </div>
    </div>
  );
}
