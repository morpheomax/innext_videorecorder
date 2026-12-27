import { t } from '../../../i18n';
import { useEffect, useState } from 'react';
import { MARKER_COLOR_CLASS, MARKER_COLORS, type MarkerColor, type TimelineMarker } from '../../../features/editor/model/timeline/markers';
import { usePlayheadTime, type PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { TIMELINE_LABEL_WIDTH } from './timeline-types';

/** Vertical playhead line across the tracks; only this element re-renders while playing. */
export function PlayheadLine({ playhead, zoom }: { playhead: PlayheadStore; zoom: number }) {
  const time = usePlayheadTime(playhead);
  return <div className="pointer-events-none absolute top-0 z-10 h-full w-px bg-rose-400/70" style={{ left: TIMELINE_LABEL_WIDTH + time * zoom }} />;
}

/** Live timecode of the playhead. */
export function PlayheadTimecode({ playhead, format, className }: { playhead: PlayheadStore; format: (seconds: number) => string; className?: string }) {
  const time = usePlayheadTime(playhead);
  return <span className={className}>{format(time)}</span>;
}

/** Keeps the playhead visible by scrolling the timeline while it moves. */
export function usePlayheadAutoScroll(playhead: PlayheadStore, scroller: React.RefObject<HTMLDivElement | null>, zoom: number) {
  useEffect(() => {
    const follow = () => {
      const element = scroller.current;
      if (!element) {
        return;
      }
      const playheadLeft = TIMELINE_LABEL_WIDTH + playhead.get() * zoom;
      const visibleLeft = element.scrollLeft + TIMELINE_LABEL_WIDTH;
      const visibleRight = element.scrollLeft + element.clientWidth;
      const gutter = 96;
      if (playheadLeft < visibleLeft + gutter) {
        element.scrollLeft = Math.max(0, playheadLeft - TIMELINE_LABEL_WIDTH - gutter);
      } else if (playheadLeft > visibleRight - gutter) {
        element.scrollLeft = Math.max(0, playheadLeft - element.clientWidth + gutter);
      }
    };
    follow();
    return playhead.subscribe(follow);
  }, [playhead, scroller, zoom]);
}

export interface TimelineRulerProps {
  rulerRef: React.RefObject<HTMLDivElement | null>;
  contentWidth: number;
  zoom: number;
  totalDuration: number;
  minorStep: number;
  majorStep: number;
  playhead: PlayheadStore;
  isScrubbing: boolean;
  hoverTime: number | null;
  formatTime: (seconds: number) => string;
  formatTick: (seconds: number) => string;
  markers: TimelineMarker[];
  inPoint: number | null;
  outPoint: number | null;
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeave: () => void;
  onPlayheadPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onMarkerPointerDown: (event: React.PointerEvent<HTMLButtonElement>, marker: TimelineMarker) => void;
  onMarkerEdit: (marker: TimelineMarker, anchor: DOMRect) => void;
}

/** Ruler: time ticks, in/out range, markers and the playhead head. */
export function TimelineRuler({
  rulerRef,
  contentWidth,
  zoom,
  totalDuration,
  minorStep,
  majorStep,
  playhead,
  isScrubbing,
  hoverTime,
  formatTime,
  formatTick,
  markers,
  inPoint,
  outPoint,
  onPointerDown,
  onPointerMove,
  onPointerLeave,
  onPlayheadPointerDown,
  onMarkerPointerDown,
  onMarkerEdit,
}: TimelineRulerProps) {
  const time = usePlayheadTime(playhead);
  const rangeStart = inPoint ?? 0;
  const rangeEnd = outPoint ?? Math.max(totalDuration, rangeStart);
  const hasRange = inPoint !== null || outPoint !== null;

  return (
    <div
      ref={rulerRef}
      className="sticky top-0 z-20 mb-3 flex h-10 cursor-pointer items-end gap-0 border-b border-white/[0.07] bg-[#0e1013] text-xs text-slate-500"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      data-testid="timeline-ruler"
    >
      <div className="sticky left-0 z-10 h-full shrink-0 border-r border-white/[0.07] bg-[#0e1013]" style={{ width: TIMELINE_LABEL_WIDTH }} />
      <div className="relative h-full" style={{ width: contentWidth }}>
        {minorStep < 1
          ? Array.from({ length: Math.floor((Math.ceil(totalDuration) + 8) / minorStep) }, (_, index) => {
              const tick = index * minorStep;
              if (Math.abs(tick - Math.round(tick)) < 0.001) {
                return null;
              }
              return <div key={`minor-${tick.toFixed(3)}`} className="pointer-events-none absolute bottom-0 top-4 w-px bg-white/6" style={{ left: tick * zoom }} />;
            })
          : null}
        {Array.from({ length: Math.ceil((totalDuration + majorStep * 4) / majorStep) + 1 }, (_, index) => index * majorStep).map((tick) => (
          <div key={tick} className="absolute inset-y-0 border-l border-white/[0.07] pl-2 pt-4" style={{ left: tick * zoom, width: majorStep * zoom }}>
            {formatTick(tick)}
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/5" />
          </div>
        ))}
        {hasRange ? (
          <div
            className="pointer-events-none absolute bottom-0 h-2 border-x-2 border-sky-300 bg-sky-400/35"
            style={{ left: rangeStart * zoom, width: Math.max(0, rangeEnd - rangeStart) * zoom }}
            title={t('Rango {v0} - {v1}', { v0: formatTime(rangeStart), v1: formatTime(rangeEnd) })}
            data-testid="timeline-range"
          />
        ) : null}
        {markers.map((marker) => (
          <button
            key={marker.id}
            type="button"
            className="absolute top-0 z-20 flex -translate-x-1/2 cursor-pointer flex-col items-center"
            style={{ left: marker.time * zoom }}
            title={t('{v0} · {v1}. Arrastra para moverlo, doble clic para editarlo.', { v0: marker.label || 'Marcador', v1: formatTime(marker.time) })}
            aria-label={t('Marcador {label}', { label: marker.label })}
            onPointerDown={(event) => onMarkerPointerDown(event, marker)}
            onDoubleClick={(event) => {
              event.stopPropagation();
              onMarkerEdit(marker, event.currentTarget.getBoundingClientRect());
            }}
          >
            <span className={['block h-3 w-3 rotate-45 rounded-[2px] border border-black/40', MARKER_COLOR_CLASS[marker.color].bg].join(' ')} />
            <span className={['mt-px h-6 w-px opacity-70', MARKER_COLOR_CLASS[marker.color].bg].join(' ')} />
          </button>
        ))}
      </div>
      <div className="absolute inset-y-0 z-30 w-px bg-rose-400" style={{ left: TIMELINE_LABEL_WIDTH + time * zoom }}>
        <button type="button" aria-label={t('Mover playhead')} title={t('Arrastra para moverte por el video')} className="absolute left-1/2 top-0 h-full w-4 -translate-x-1/2 cursor-ew-resize bg-transparent" onPointerDown={onPlayheadPointerDown} />
        <span
          className={[
            'absolute -left-10 -top-7 rounded-lg border px-2 py-1 text-[10px] font-medium shadow-lg backdrop-blur',
            isScrubbing ? 'border-rose-300/40 bg-rose-400/20 text-rose-50' : 'border-white/10 bg-slate-950/90 text-slate-200',
          ].join(' ')}
        >
          {formatTime(time)}
        </span>
      </div>
      {hoverTime !== null ? (
        <div className="pointer-events-none absolute inset-y-0 z-20 w-px bg-sky-300/55" style={{ left: TIMELINE_LABEL_WIDTH + hoverTime * zoom }}>
          <span className="absolute -left-10 -top-7 rounded-lg border border-sky-300/30 bg-sky-400/15 px-2 py-1 text-[10px] font-medium text-sky-50 shadow-lg backdrop-blur">{formatTime(hoverTime)}</span>
        </div>
      ) : null}
    </div>
  );
}

export interface MarkerPopoverProps {
  marker: TimelineMarker;
  left: number;
  top: number;
  formatTime: (seconds: number) => string;
  onChange: (patch: { label?: string; color?: MarkerColor }) => void;
  onDelete: () => void;
  onClose: () => void;
}

/** Small editor for a marker: name, color, delete. */
export function MarkerPopover({ marker, left, top, formatTime, onChange, onDelete, onClose }: MarkerPopoverProps) {
  const [label, setLabel] = useState(marker.label);
  useEffect(() => setLabel(marker.label), [marker.label]);

  return (
    <div
      className="fixed z-[200] w-60 rounded-lg border border-white/10 bg-[#181b20] p-3 text-xs text-zinc-300 shadow-2xl shadow-black/60"
      style={{ left, top }}
      role="dialog"
      aria-label={t('Editar marcador')}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between">
        <strong className="text-white">{t('Marcador')}</strong>
        <span className="font-mono text-[10px] text-zinc-500">{formatTime(marker.time)}</span>
      </div>
      <label className="block">
        <span className="ui-label mb-1 block">{t('Nombre')}</span>
        <input
          type="text"
          value={label}
          autoFocus
          maxLength={80}
          className="ui-input h-7 w-full px-2 text-xs"
          onChange={(event) => setLabel(event.target.value)}
          onBlur={() => label !== marker.label && onChange({ label })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              onChange({ label });
              onClose();
            }
            if (event.key === 'Escape') {
              onClose();
            }
          }}
        />
      </label>
      <div className="mt-2 flex gap-1.5" role="radiogroup" aria-label={t('Color')}>
        {MARKER_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={marker.color === color}
            aria-label={MARKER_COLOR_CLASS[color].label}
            title={MARKER_COLOR_CLASS[color].label}
            className={['h-5 w-5 rounded-full border-2', MARKER_COLOR_CLASS[color].bg, marker.color === color ? 'border-white' : 'border-transparent'].join(' ')}
            onClick={() => onChange({ color })}
          />
        ))}
      </div>
      <div className="mt-3 flex justify-between">
        <button type="button" className="ui-btn ui-btn-sm text-rose-300" onClick={onDelete} title={t('Eliminar este marcador')}>{t('Eliminar')}</button>
        <button type="button" className="ui-btn ui-btn-sm" onClick={() => { if (label !== marker.label) onChange({ label }); onClose(); }}>{t('Listo')}</button>
      </div>
    </div>
  );
}
