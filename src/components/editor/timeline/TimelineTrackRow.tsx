import { t } from '../../../i18n';
import { useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { getTimelineClipDecoration } from '../chrome/EditorIcons';
import { TRANSITION_TYPES } from '../../../core/engine/composition';
import { listOverlapTransitions, overlapAfter, overlapBefore } from '../../../features/editor/model/timeline/edit-ops';
import { formatTimecode } from '../../../features/editor/model/timeline/time';
import { clipDuration } from '../../../features/editor/model/timeline/timeline-utils';
import type { EditorClip, EditorTrackDefinition, EditorTrackId, TransitionType } from '../../../features/editor/types';
import { TimelineClipItem, TimelineTrackDragHandle } from './TimelineClip';
import { TIMELINE_LABEL_WIDTH, type DropIndicator, type TimelineTool } from './timeline-types';

export interface TimelineTrackRowProps {
  track: EditorTrackDefinition;
  laneClips: EditorClip[];
  isTrackCollapsed: boolean;
  isTrackReorderTarget: boolean;
  isLaneDropTarget: boolean;
  laneRefSetter: (element: HTMLDivElement | null) => void;
  selectedClipIds: Set<string>;
  activeClipDragId: string | null;
  clipWaveforms: Map<string, number[]>;
  openTrackControl: { trackId: EditorTrackId; type: 'volume' | 'pan' } | null;
  zoom: number;
  getTrackVolume: (trackId: EditorTrackId) => number;
  getTrackPan: (trackId: EditorTrackId) => number;
  formatPan: (value: number) => string;
  toggleTrackCollapsed: (trackId: EditorTrackId) => void;
  removeTrack: (trackId: EditorTrackId) => void;
  setOpenTrackControl: React.Dispatch<React.SetStateAction<{ trackId: EditorTrackId; type: 'volume' | 'pan' } | null>>;
  updateTrackVolume: (trackId: EditorTrackId, value: number) => void;
  updateTrackPan: (trackId: EditorTrackId, value: number) => void;
  /** Ducking depth (dB) of an audio track, null when off. */
  getTrackDucking: (trackId: EditorTrackId) => number | null;
  updateTrackDucking: (trackId: EditorTrackId, value: number | null) => void;
  toggleTrackMuted: (trackId: EditorTrackId) => void;
  toggleTrackSolo: (trackId: EditorTrackId) => void;
  toggleTrackLocked: (trackId: EditorTrackId) => void;
  isTrackMuted: (trackId: EditorTrackId) => boolean;
  isTrackSolo: (trackId: EditorTrackId) => boolean;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  seekTo: (time: number) => void;
  setSelectedClipId: (clipId: string, additive?: boolean, range?: boolean) => void;
  onBeginTrimStart: (event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip) => void;
  onBeginTrimEnd: (event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip) => void;
  dropIndicator: DropIndicator | null;
  clearDropIndicator: () => void;
  draggedLibraryClipIdRef: { current: string | null };
  /** Media pool entry or timeline clip being dragged from the library. */
  resolveLibraryClip: (id: string) => EditorClip | null;
  getCompatibleTrackIds: (kind: EditorClip['kind']) => EditorTrackId[];
  updateLibraryDropIndicator: (sourceClipId: string, trackId: EditorTrackId, clientX: number, laneElement: HTMLDivElement) => void;
  insertLibraryClipIntoTrack: (sourceClipId: string, trackId: EditorTrackId, proposedStartTime: number) => void;
  fps: number;
  onTransitionType: (incomingId: string, type: TransitionType) => void;
  onTransitionRemove: (incomingId: string) => void;
  tool: TimelineTool;
  onToolPointerDown: (event: React.PointerEvent<HTMLDivElement>, clip: EditorClip) => void;
  onKeyframePointerDown: (event: React.PointerEvent<HTMLButtonElement>, clip: EditorClip, time: number) => void;
  onVolumePointerDown: (event: React.PointerEvent<Element>, clip: EditorClip, keyIndex: number | null) => void;
  /** Pointer down on an empty part of the lane (seek, rectangle selection or pan). */
  onLanePointerDown: (event: React.PointerEvent<HTMLDivElement>, trackId: EditorTrackId) => void;
}

const TRANSITION_SHORT: Partial<Record<TransitionType, string>> = {
  dissolve: 'Disolver',
  fade: 'Negro',
  'slide-left': 'Empujar ←',
  'slide-right': 'Empujar →',
  'slide-up': 'Empujar ↑',
  'slide-down': 'Empujar ↓',
  'wipe-left': 'Barrido',
  'wipe-right': 'Barrido',
  'zoom-in': 'Zoom',
  'zoom-out': 'Zoom',
  blur: 'Blur',
};

export function TimelineTrackRow({
  track,
  laneClips,
  isTrackCollapsed,
  isTrackReorderTarget,
  isLaneDropTarget,
  laneRefSetter,
  selectedClipIds,
  activeClipDragId,
  clipWaveforms,
  openTrackControl,
  zoom,
  getTrackVolume,
  getTrackPan,
  formatPan,
  toggleTrackCollapsed,
  removeTrack,
  setOpenTrackControl,
  updateTrackVolume,
  updateTrackPan,
  getTrackDucking,
  updateTrackDucking,
  toggleTrackMuted,
  toggleTrackSolo,
  toggleTrackLocked,
  isTrackMuted,
  isTrackSolo,
  isTrackLocked: getIsTrackLocked,
  seekTo,
  setSelectedClipId,
  onBeginTrimStart,
  onBeginTrimEnd,
  dropIndicator,
  clearDropIndicator,
  draggedLibraryClipIdRef,
  resolveLibraryClip,
  getCompatibleTrackIds,
  updateLibraryDropIndicator,
  insertLibraryClipIntoTrack,
  fps,
  onTransitionType,
  onTransitionRemove,
  tool,
  onToolPointerDown,
  onKeyframePointerDown,
  onVolumePointerDown,
  onLanePointerDown,
}: TimelineTrackRowProps) {
  const [transitionMenu, setTransitionMenu] = useState<{ id: string; left: number; top: number } | null>(null);
  const setTransitionMenuId = (id: string | null) => {
    if (id === null) {
      setTransitionMenu(null);
    }
  };
  const transitions = listOverlapTransitions(laneClips);
  const formatTime = (seconds: number) => formatTimecode(seconds, fps);
  const { setNodeRef: setTrackDropRef, isOver: isTrackOver } = useDroppable({
    id: `track-drop:${track.id}`,
    data: { type: 'track-drop', trackId: track.id },
  });
  const { setNodeRef: setLaneDropRef } = useDroppable({
    id: `lane:${track.id}`,
    data: { type: 'lane', trackId: track.id },
  });
  const showTrackReorderIndicator = isTrackOver || isTrackReorderTarget;

  return (
    <div
      ref={setTrackDropRef}
      className={[
        'relative grid items-stretch gap-0 transition',
        openTrackControl?.trackId === track.id ? 'z-[80]' : 'z-0',
        showTrackReorderIndicator ? 'bg-sky-400/5 ring-1 ring-sky-300/35' : '',
      ].join(' ')}
      style={{ gridTemplateColumns: `${TIMELINE_LABEL_WIDTH}px 1fr` }}
    >
      {showTrackReorderIndicator ? (
        <>
          <div className="pointer-events-none absolute inset-x-0 -top-1 z-[90] h-0.5 rounded-full bg-sky-300 shadow-[0_0_12px_rgba(125,211,252,0.85)]" />
          <div className="pointer-events-none absolute inset-y-1 left-1 z-[90] w-1 rounded-full bg-sky-300/65 shadow-[0_0_14px_rgba(125,211,252,0.55)]" />
        </>
      ) : null}
      <div
        className={[
          'sticky left-0 z-[70] flex flex-col justify-center gap-1 overflow-visible border-y border-l border-white/[0.07] bg-[#121418] py-1 pl-1.5 pr-2 text-zinc-200',
          'before:absolute before:inset-y-0 before:left-0 before:w-[3px]',
          track.kind === 'audio' ? 'before:bg-teal-500/80' : track.kind === 'overlay' ? 'before:bg-fuchsia-500/80' : 'before:bg-sky-500/80',
        ].join(' ')}
      >
        <div className="flex items-center gap-1">
          <TimelineTrackDragHandle trackId={track.id} label={track.label} />
          <strong className="min-w-0 flex-1 truncate text-xs font-semibold text-zinc-100" title={`${track.label} · ${laneClips.length} clip(s)`}>{track.label}</strong>
          <button type="button" className="flex h-5 w-5 items-center justify-center rounded text-[11px] text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200" onClick={() => toggleTrackCollapsed(track.id)} title={isTrackCollapsed ? t('Expandir pista') : t('Colapsar pista')} aria-label={isTrackCollapsed ? t('Expandir pista') : t('Colapsar pista')}>
            {isTrackCollapsed ? '▸' : '▾'}
          </button>
          <button type="button" className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 hover:bg-red-500/15 hover:text-red-300 disabled:pointer-events-none disabled:opacity-25" onClick={() => removeTrack(track.id)} disabled={laneClips.length > 0} title={t('Quitar pista vacia')} aria-label={t('Quitar pista vacia')}>
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {!isTrackCollapsed ? (
          <div className="relative flex items-center gap-1 pl-5 text-[10px]">
            {track.kind !== 'overlay' ? (
              <>
                <button type="button" aria-pressed={isTrackMuted(track.id)} className={[ 'h-5 w-5 rounded font-semibold transition-colors', isTrackMuted(track.id) ? 'bg-red-500/80 text-white' : 'bg-white/[0.06] text-zinc-400 hover:text-zinc-100' ].join(' ')} onClick={() => toggleTrackMuted(track.id)} title={isTrackMuted(track.id) ? t('Activar pista') : t('Silenciar pista')}>M</button>
                <button type="button" aria-pressed={isTrackSolo(track.id)} className={[ 'h-5 w-5 rounded font-semibold transition-colors', isTrackSolo(track.id) ? 'bg-amber-400 text-zinc-950' : 'bg-white/[0.06] text-zinc-400 hover:text-zinc-100' ].join(' ')} onClick={() => toggleTrackSolo(track.id)} title={isTrackSolo(track.id) ? t('Desactivar solo') : t('Solo pista')}>S</button>
              </>
            ) : null}
            <button type="button" aria-pressed={getIsTrackLocked(track.id)} className={[ 'flex h-5 w-5 items-center justify-center rounded transition-colors', getIsTrackLocked(track.id) ? 'bg-orange-400/80 text-zinc-950' : 'bg-white/[0.06] text-zinc-400 hover:text-zinc-100' ].join(' ')} onClick={() => toggleTrackLocked(track.id)} title={getIsTrackLocked(track.id) ? t('Desbloquear pista') : t('Bloquear pista')} aria-label={getIsTrackLocked(track.id) ? t('Desbloquear pista') : t('Bloquear pista')}>
              <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d={getIsTrackLocked(track.id) ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.5-2'} /></svg>
            </button>
            {track.kind !== 'overlay' ? (
              <>
            <button
              type="button"
              className="h-5 whitespace-nowrap rounded bg-white/[0.06] px-1.5 font-mono tabular-nums text-zinc-300 hover:text-white"
              title={t('Volumen {v0}%{v1}', { v0: Math.round(getTrackVolume(track.id) * 100), v1: getTrackDucking(track.id) !== null ? ` · ducking ${getTrackDucking(track.id)} dB` : '' })}
              data-track-control=""
              onClick={() => setOpenTrackControl((current) => current?.trackId === track.id && current.type === 'volume' ? null : { trackId: track.id, type: 'volume' })}
            >
              {Math.round(getTrackVolume(track.id) * 100)}%{getTrackDucking(track.id) !== null ? ' ↓' : ''}
            </button>
            <button
              type="button"
              className="h-5 rounded bg-white/[0.06] px-1.5 font-mono text-zinc-300 hover:text-white"
              title={t('Paneo {v0}', { v0: formatPan(getTrackPan(track.id)) })}
              data-track-control=""
              onClick={() => setOpenTrackControl((current) => current?.trackId === track.id && current.type === 'pan' ? null : { trackId: track.id, type: 'pan' })}
            >
              {formatPan(getTrackPan(track.id)) === 'Centro' ? 'C' : formatPan(getTrackPan(track.id))}
            </button>
            {openTrackControl?.trackId === track.id ? (
              <div className="absolute left-0 top-7 z-[120] w-52 rounded-lg border border-white/10 bg-[#181b20] p-3 shadow-2xl shadow-black/50" data-track-control="">
                {openTrackControl.type === 'volume' ? (
                  <div className="block">
                    <div className="mb-2 flex items-center justify-between text-xs text-zinc-300">
                      <span>{t('Volumen de pista')}</span>
                      <span className="font-mono">{Math.round(getTrackVolume(track.id) * 100)}%</span>
                    </div>
                    <input type="range" min="0" max="2" step="0.05" value={getTrackVolume(track.id)} onChange={(event) => updateTrackVolume(track.id, Number(event.target.value))} className="ui-range" aria-label={t('Volumen de pista {label}', { label: track.label })} title={t('Volumen de toda la pista; se suma al volumen de cada clip')} />
                    <label className="mt-3 flex items-center justify-between gap-2 text-xs text-zinc-300" title={t('Baja toda la pista (por ejemplo la musica) mientras otras pistas tienen voz o sonido')}>
                      <span>{t('Ducking automatico')}</span>
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-emerald-400"
                        checked={getTrackDucking(track.id) !== null}
                        onChange={(event) => updateTrackDucking(track.id, event.target.checked ? -12 : null)}
                        aria-label={t('Ducking automatico de {label}', { label: track.label })}
                      />
                    </label>
                    {getTrackDucking(track.id) !== null ? (
                      <span className="mt-2 block">
                        <span className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
                          <span>{t('Cuanto baja')}</span>
                          <span className="font-mono">{getTrackDucking(track.id)} {t('dB')}</span>
                        </span>
                        <input type="range" min="-30" max="-3" step="1" value={getTrackDucking(track.id) ?? -12} onChange={(event) => updateTrackDucking(track.id, Number(event.target.value))} className="ui-range" aria-label={t('Ducking de {label}', { label: track.label })} title={t('Cuanto baja la pista mientras suenan las otras')} />
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <label className="block">
                    <div className="mb-2 flex items-center justify-between text-xs text-zinc-300">
                      <span>{t('Paneo')}</span>
                      <span>{formatPan(getTrackPan(track.id))}</span>
                    </div>
                    <input type="range" min="-1" max="1" step="0.05" value={getTrackPan(track.id)} onChange={(event) => updateTrackPan(track.id, Number(event.target.value))} className="ui-range" title={t('Ubica el sonido de la pista a la izquierda, al centro o a la derecha')} />
                    <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                      <span>{t('Izq')}</span>
                      <span>{t('Centro')}</span>
                      <span>{t('Der')}</span>
                    </div>
                  </label>
                )}
              </div>
            ) : null}
              </>
            ) : null}
          </div>
        ) : null}

      </div>

      <div
        ref={(element) => {
          setLaneDropRef(element);
          laneRefSetter(element);
        }}
        className={[
          'relative overflow-hidden border-y border-r border-white/[0.07] bg-white/[0.015]',
          isTrackCollapsed ? 'h-8' : 'h-16',
          isLaneDropTarget ? 'ring-1 ring-emerald-300/35' : '',
        ].join(' ')}
        onDoubleClick={(event) => {
          const rect = (event.currentTarget as HTMLDivElement).getBoundingClientRect();
          seekTo((event.clientX - rect.left) / zoom);
        }}
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) {
            return;
          }
          onLanePointerDown(event, track.id);
        }}
        onDragOver={(event) => {
          const draggedClipId = draggedLibraryClipIdRef.current;
          const draggedClip = draggedClipId ? resolveLibraryClip(draggedClipId) : null;
          if (!draggedClip) {
            clearDropIndicator();
            return;
          }

           if (!getCompatibleTrackIds(draggedClip.kind).includes(track.id)) {
             clearDropIndicator();
             return;
           }

           if (getIsTrackLocked(track.id)) {
             clearDropIndicator();
             return;
           }

          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          updateLibraryDropIndicator(draggedClip.id, track.id, event.clientX, event.currentTarget);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            clearDropIndicator();
          }
        }}
        onDrop={(event) => {
          const draggedClipId = draggedLibraryClipIdRef.current ?? event.dataTransfer.getData('text/plain');
          if (!draggedClipId) {
            clearDropIndicator();
            return;
          }

          const draggedClip = resolveLibraryClip(draggedClipId);
           if (!draggedClip || !getCompatibleTrackIds(draggedClip.kind).includes(track.id)) {
            draggedLibraryClipIdRef.current = null;
            clearDropIndicator();
             return;
           }

           if (getIsTrackLocked(track.id)) {
             draggedLibraryClipIdRef.current = null;
             clearDropIndicator();
             return;
           }

          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          const indicatorStart = dropIndicator?.trackId === track.id ? dropIndicator.startTime : null;
          const startTime = indicatorStart ?? Math.max(0, (event.clientX - rect.left) / zoom);
          insertLibraryClipIntoTrack(draggedClipId, track.id, startTime);
          draggedLibraryClipIdRef.current = null;
          clearDropIndicator();
        }}
      >
        {dropIndicator?.trackId === track.id ? (
          <>
            <div className={[ 'pointer-events-none absolute inset-0 border', dropIndicator.valid ? 'border-emerald-300/35 bg-emerald-400/6' : 'border-rose-300/35 bg-rose-400/6' ].join(' ')} />
            <div
              className={[
                'pointer-events-none absolute inset-y-1 z-20 rounded-md border px-2 py-1 shadow-2xl',
                dropIndicator.valid ? 'border-emerald-300/65 bg-emerald-400/18 text-emerald-50' : 'border-rose-300/65 bg-rose-400/18 text-rose-50',
              ].join(' ')}
              style={{ left: dropIndicator.startTime * zoom, width: Math.max(dropIndicator.duration * zoom, 28) }}
            >
              {!isTrackCollapsed ? (
                <>
                  <span className="block truncate text-xs font-semibold">{t('Soltar aqui')}</span>
                  <span className="mt-1 block text-[10px] opacity-85">{formatTime(dropIndicator.startTime)} - {formatTime(dropIndicator.endTime)}</span>
                </>
              ) : null}
            </div>
            <div className={[ 'pointer-events-none absolute inset-y-0 z-30 w-px', dropIndicator.valid ? 'bg-emerald-300' : 'bg-rose-300' ].join(' ')} style={{ left: dropIndicator.startTime * zoom }}>
              <span className={[ 'absolute -left-11 top-2 rounded-md border px-2 py-1 text-[10px] font-medium shadow-lg', dropIndicator.valid ? 'border-emerald-300/40 bg-emerald-400/20 text-emerald-50' : 'border-rose-300/40 bg-rose-400/20 text-rose-50' ].join(' ')}>
                {dropIndicator.valid ? formatTime(dropIndicator.startTime) : dropIndicator.reason ?? t('No cabe')}
                <span className="ml-1 text-[9px] text-emerald-100/90">
                  {dropIndicator.deltaSeconds >= 0 ? '+' : ''}{dropIndicator.deltaSeconds.toFixed(2)}s
                </span>
              </span>
            </div>
            {dropIndicator.snapped ? (
              <div className="pointer-events-none absolute right-2 top-2 rounded-full border border-emerald-300/35 bg-emerald-400/15 px-2 py-1 text-[10px] font-medium text-emerald-50 shadow-lg">
                {t('Snap')}
              </div>
            ) : null}
          </>
        ) : null}
        {laneClips.map((clip) => (
          <TimelineClipItem
            key={clip.id}
            clip={clip}
             isSelected={selectedClipIds.has(clip.id)}
             isTrackLocked={getIsTrackLocked(track.id)}
            isTrackCollapsed={isTrackCollapsed}
            width={Math.max(clipDuration(clip) * zoom, 28)}
            left={clip.startTime * zoom}
            decoration={getTimelineClipDecoration(clip)}
            waveform={clipWaveforms.get(clip.id)}
            activeClipDragId={activeClipDragId}
             onSelect={setSelectedClipId}
            onBeginTrimStart={onBeginTrimStart}
            onBeginTrimEnd={onBeginTrimEnd}
            fps={fps}
            overlapsBefore={Boolean(overlapBefore(laneClips, clip))}
            overlapsAfter={Boolean(overlapAfter(laneClips, clip))}
            tool={tool}
            onToolPointerDown={onToolPointerDown}
            onKeyframePointerDown={onKeyframePointerDown}
            onVolumePointerDown={onVolumePointerDown}
          />
        ))}
        {transitions.map((transition) => {
          const width = Math.max((transition.end - transition.start) * zoom, 14);
          const label = TRANSITION_SHORT[transition.type] ?? 'Transicion';
          const menuOpen = transitionMenu?.id === transition.incoming.id;
          return (
            <div
              key={`transition-${transition.incoming.id}`}
              className="absolute inset-y-1 z-30"
              style={{ left: transition.start * zoom, width }}
            >
              <button
                type="button"
                className="absolute inset-y-0 left-2 right-2 flex items-center justify-center overflow-hidden rounded-[4px] border border-white/60 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.32)_0_6px,rgba(255,255,255,0.12)_6px_12px)] text-[10px] font-semibold text-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)] backdrop-blur-[1px] hover:border-white"
                title={t('{v0} · {v1}. Doble clic para cambiar.', { v0: TRANSITION_TYPES.find((entry) => entry.value === transition.type)?.label ?? label, v1: formatTime(transition.end - transition.start) })}
                aria-label={t('Transicion {label}', { label })}
                onClick={(event) => {
                  event.stopPropagation();
                  setSelectedClipId(transition.incoming.id);
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (menuOpen) {
                    setTransitionMenu(null);
                    return;
                  }
                  // Fixed menu next to the block; opens upwards when the timeline is at the bottom.
                  const rect = event.currentTarget.getBoundingClientRect();
                  const menuHeight = 440;
                  const top = rect.bottom + menuHeight > window.innerHeight ? Math.max(8, rect.top - menuHeight) : rect.bottom + 4;
                  const left = Math.min(Math.max(8, rect.left), window.innerWidth - 220);
                  setTransitionMenu({ id: transition.incoming.id, left, top });
                }}
              >
                {width > 60 ? <span className="truncate px-1 drop-shadow">{label}</span> : <span aria-hidden="true">⧖</span>}
              </button>
              <button
                type="button"
                aria-label={t('Alargar transicion por la izquierda')}
                title={t('Arrastra para alargar o acortar la transicion')}
                className="absolute inset-y-0 left-0 w-2 cursor-ew-resize rounded-l bg-white/25 hover:bg-white/70"
                onPointerDown={(event) => onBeginTrimStart(event, transition.incoming)}
              />
              <button
                type="button"
                aria-label={t('Alargar transicion por la derecha')}
                title={t('Arrastra para alargar o acortar la transicion')}
                className="absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r bg-white/25 hover:bg-white/70"
                onPointerDown={(event) => onBeginTrimEnd(event, transition.outgoing)}
              />
              {menuOpen ? (
                <div
                  className="fixed z-[200] max-h-[440px] w-52 overflow-y-auto rounded-lg border border-white/10 bg-[#181b20] p-1.5 shadow-2xl shadow-black/60"
                  style={{ left: transitionMenu.left, top: transitionMenu.top }}
                  role="menu"
                  aria-label={t('Tipo de transicion')}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  {TRANSITION_TYPES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={transition.type === option.value}
                      className={['block w-full rounded px-2 py-1.5 text-left text-xs', transition.type === option.value ? 'bg-emerald-400/15 text-white' : 'text-zinc-300 hover:bg-white/[0.06]'].join(' ')}
                      onClick={() => {
                        onTransitionType(transition.incoming.id, option.value);
                        setTransitionMenuId(null);
                      }}
                      title={t('Cambiar a {v0}', { v0: option.label.toLowerCase() })}
                    >
                      {option.label}
                    </button>
                  ))}
                  <div className="my-1 h-px bg-white/10" />
                  <button
                    type="button"
                    role="menuitem"
                    className="block w-full rounded px-2 py-1.5 text-left text-xs text-rose-300 hover:bg-rose-500/10"
                    onClick={() => {
                      onTransitionRemove(transition.incoming.id);
                      setTransitionMenuId(null);
                    }}
                  >
                    {t('Quitar transicion (corte simple)')}
                  </button>
                  <button type="button" role="menuitem" className="block w-full rounded px-2 py-1.5 text-left text-xs text-zinc-500 hover:bg-white/[0.06]" onClick={() => setTransitionMenuId(null)}>
                    {t('Cerrar')}
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
