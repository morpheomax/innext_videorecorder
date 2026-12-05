import { useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { keyframeTimes } from '../../../features/editor/model/keyframes';
import { formatDurationFrames } from '../../../features/editor/model/time';
import { clipDuration, clipSpeed } from '../../../features/editor/timeline-utils';
import type { EditorClip, EditorTrackId } from '../../../features/editor/types';
import { TOOL_CURSOR, type TimelineTool } from './timeline-types';

export function TimelineTrackDragHandle({ trackId, label }: { trackId: EditorTrackId; label: string }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `track:${trackId}`,
    data: { type: 'track', trackId },
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      title={`Mover canal ${label}`}
      aria-label={`Mover canal ${label}`}
      {...attributes}
      {...listeners}
      className="flex h-5 w-4 shrink-0 cursor-grab items-center justify-center rounded text-zinc-600 transition-colors hover:text-zinc-300 active:cursor-grabbing"
      style={{ transform: CSS.Translate.toString(transform), opacity: isDragging ? 0.55 : 1, touchAction: 'none' }}
    >
      <svg viewBox="0 0 8 14" className="h-3.5 w-2" fill="currentColor" aria-hidden="true"><circle cx="2" cy="2" r="1.1" /><circle cx="6" cy="2" r="1.1" /><circle cx="2" cy="7" r="1.1" /><circle cx="6" cy="7" r="1.1" /><circle cx="2" cy="12" r="1.1" /><circle cx="6" cy="12" r="1.1" /></svg>
    </button>
  );
}

export interface TimelineClipItemProps {
  clip: EditorClip;
  isSelected: boolean;
  isTrackLocked: boolean;
  isTrackCollapsed: boolean;
  width: number;
  left: number;
  decoration: Array<number>;
  waveform?: number[];
  activeClipDragId: string | null;
  onSelect: (clipId: string, additive: boolean, range: boolean) => void;
  onBeginTrimStart: (event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip) => void;
  onBeginTrimEnd: (event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip) => void;
  fps: number;
  /** The clip starts inside the previous one (transition drawn by the track row). */
  overlapsBefore: boolean;
  overlapsAfter: boolean;
  tool: TimelineTool;
  /** Pointer down on the clip body with a tool other than select (blade, slip, slide, hand). */
  onToolPointerDown: (event: React.PointerEvent<HTMLDivElement>, clip: EditorClip) => void;
  /** Pointer down on a keyframe diamond (drag to retime, click to seek). */
  onKeyframePointerDown: (event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip, time: number) => void;
}

export function TimelineClipItem({
  clip,
  isSelected,
  isTrackLocked,
  isTrackCollapsed,
  width,
  left,
  decoration,
  waveform,
  activeClipDragId,
  onSelect,
  onBeginTrimStart,
  onBeginTrimEnd,
  fps,
  overlapsBefore,
  overlapsAfter,
  tool,
  onToolPointerDown,
  onKeyframePointerDown,
}: TimelineClipItemProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `clip:${clip.id}`,
    data: { type: 'clip', clipId: clip.id },
    disabled: isTrackLocked || tool !== 'select',
  });
  // Blade preview line (pixels from the clip's left edge).
  const [bladeX, setBladeX] = useState<number | null>(null);

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={[
        'absolute inset-y-1 z-10 select-none overflow-hidden rounded-md border px-2 transition-colors',
        isTrackLocked ? 'cursor-not-allowed' : TOOL_CURSOR[tool],
        isTrackCollapsed ? 'py-0.5' : 'py-1',
        isSelected
          ? 'z-20 border-white/80 ring-1 ring-white/40'
          : 'border-black/30 hover:border-white/30',
        clip.kind === 'audio'
          ? 'bg-teal-700/70 text-teal-50'
          : clip.kind === 'text'
            ? 'bg-fuchsia-800/70 text-fuchsia-50'
            : clip.kind === 'image'
              ? 'bg-amber-800/60 text-amber-50'
              : clip.kind === 'adjustment'
                ? 'bg-violet-800/55 text-violet-50 [background-image:repeating-linear-gradient(135deg,rgba(255,255,255,0.07)_0_6px,transparent_6px_12px)]'
                : 'bg-sky-800/70 text-sky-50',
      ].join(' ')}
      style={{
        left,
        width,
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.28 : activeClipDragId === clip.id ? 0.5 : 1,
        touchAction: 'none',
      }}
      onClick={(event) => {
        if (tool === 'select' || tool === 'roll') {
          onSelect(clip.id, event.metaKey || event.ctrlKey, event.shiftKey);
        }
      }}
      onPointerDown={(event) => {
        // Keep dnd-kit's own handler (this prop replaces the spread listener).
        listeners?.onPointerDown?.(event);
        if (tool !== 'select' && tool !== 'roll' && event.button === 0) {
          onToolPointerDown(event, clip);
        }
      }}
      onPointerMove={(event) => {
        if (tool === 'blade') {
          setBladeX(event.clientX - event.currentTarget.getBoundingClientRect().left);
        }
      }}
      onPointerLeave={() => setBladeX(null)}
      data-clip-id={clip.id}
    >
      {tool === 'blade' && bladeX !== null && !isTrackLocked ? (
        <span className="pointer-events-none absolute inset-y-0 z-30 w-px bg-rose-300 shadow-[0_0_6px_rgba(253,164,175,0.9)]" style={{ left: bladeX }} aria-hidden="true" />
      ) : null}
      <button
        type="button"
        aria-label="Recortar inicio"
        className={['absolute left-0 top-0 z-20 h-full w-2 bg-white/0 transition-colors hover:bg-white/40', tool === 'roll' ? 'cursor-col-resize hover:bg-amber-300/70' : 'cursor-ew-resize', tool === 'select' || tool === 'roll' ? '' : 'pointer-events-none'].join(' ')}
        onPointerDown={(event) => onBeginTrimStart(event, clip)}
      />
      <button
        type="button"
        aria-label="Recortar final"
        className={['absolute right-0 top-0 z-20 h-full w-2 bg-white/0 transition-colors hover:bg-white/40', tool === 'roll' ? 'cursor-col-resize hover:bg-amber-300/70' : 'cursor-ew-resize', tool === 'select' || tool === 'roll' ? '' : 'pointer-events-none'].join(' ')}
        onPointerDown={(event) => onBeginTrimEnd(event, clip)}
      />
      {!isTrackCollapsed ? <div className="pointer-events-none absolute inset-x-2 bottom-1 top-5 overflow-hidden">
        {clip.kind === 'audio' || clip.kind === 'video' ? (
          <div className="flex h-full items-end gap-px opacity-60">
            {(waveform ?? decoration).map((value, index) => (
              <span
                key={index}
                className="w-[3px] shrink-0 rounded-sm bg-white/70"
                style={{ height: typeof value === 'number' && value <= 1 ? `${Math.max(8, value * 100)}%` : value }}
              />
            ))}
          </div>
        ) : clip.kind === 'adjustment' ? (
          <div className="flex h-full items-center gap-1 pt-3 text-[10px] font-medium uppercase tracking-wide opacity-75">
            <span>Ajuste</span>
            {clip.effects?.length ? <span className="rounded bg-white/15 px-1">{clip.effects.length} fx</span> : null}
          </div>
        ) : clip.kind === 'text' ? (
          <div className="space-y-2 pt-6 opacity-60">
            {decoration.map((opacity, index) => (
              <span key={index} className="block h-1.5 rounded-full bg-white" style={{ width: `${72 - index * 6}%`, opacity }} />
            ))}
          </div>
        ) : (
          <div className="grid h-full grid-cols-7 gap-1 opacity-45">
            {decoration.map((opacity, index) => (
              <span key={index} className="rounded-lg bg-white/80" style={{ opacity }} />
            ))}
          </div>
        )}
      </div> : null}
      {clip.transitionIn && !overlapsBefore ? (
        <span
          className="pointer-events-none absolute inset-y-0 left-0 z-0 bg-gradient-to-r from-white/35 to-transparent"
          style={{ width: Math.min(width / 2, (Math.min(clip.transitionIn.duration, clipDuration(clip) / 2) / Math.max(clipDuration(clip), 0.001)) * width) }}
          aria-hidden="true"
        />
      ) : null}
      {clip.transitionOut && !overlapsAfter ? (
        <span
          className="pointer-events-none absolute inset-y-0 right-0 z-0 bg-gradient-to-l from-white/35 to-transparent"
          style={{ width: Math.min(width / 2, (Math.min(clip.transitionOut.duration, clipDuration(clip) / 2) / Math.max(clipDuration(clip), 0.001)) * width) }}
          aria-hidden="true"
        />
      ) : null}
      {keyframeTimes(clip).map((time, index) => (
        <button
          // Index keys keep the element (and the drag) alive while its time changes.
          key={index}
          type="button"
          className={[
            'absolute bottom-0 z-20 flex h-3.5 w-3.5 -translate-x-1/2 items-center justify-center',
            tool === 'select' && !isTrackLocked ? 'cursor-ew-resize' : 'pointer-events-none',
          ].join(' ')}
          style={{ left: (time / Math.max(clipDuration(clip), 0.001)) * width }}
          title={`Keyframe en ${time.toFixed(2)} s. Arrastra para moverlo, clic para ir.`}
          aria-label={`Keyframe en ${time.toFixed(2)} s`}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            event.stopPropagation();
            onKeyframePointerDown(event, clip, time);
          }}
        >
          <span className="block h-2 w-2 rotate-45 rounded-[1px] border border-black/40 bg-amber-300 hover:bg-white" />
        </button>
      ))}
      <div className="relative z-10 flex items-baseline gap-2">
        <span className="truncate text-[11px] font-medium">
          {clip.reversed ? '↺ ' : ''}
          {clip.caption ? 'CC · ' : ''}
          {clip.name}
        </span>
        {!isTrackCollapsed ? (
          <span className="shrink-0 font-mono text-[10px] opacity-70">
            {formatDurationFrames(clipDuration(clip), fps)}{clipSpeed(clip) !== 1 ? ` · ${clipSpeed(clip)}x` : ''}
          </span>
        ) : null}
      </div>
    </div>
  );
}

