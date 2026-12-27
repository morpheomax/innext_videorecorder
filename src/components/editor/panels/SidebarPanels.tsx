import { t } from '../../../i18n';
import { useMemo, useRef, useState } from 'react';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { createMotionClip, MOTION_TEMPLATES } from '../../../features/editor/model/motion/motion-templates';
import { ClipPreviewCanvas } from '../inspector/MotionPreview';
import { FILTER_PRESETS, TRANSITION_TYPES } from '../../../core/engine/composition';
import { COLOR_LOOKS, TEXT_TEMPLATES } from '../../../features/editor/model/look/presets';
import { effectDefinition } from '../../../features/editor/model/look/effects';
import { clipDuration, isMediaClip, isVisualClip } from '../../../features/editor/model/timeline/timeline-utils';
import type { ClipTransition, EditorClip, EffectType, TransitionType } from '../../../features/editor/types';
import { Icon } from '../../ui/Icon';

function formatClock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60)
    .toString()
    .padStart(2, '0');
  return `${minutes}:${secs}`;
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-white/10 px-4 py-6 text-center text-xs leading-5 text-zinc-500">{children}</p>;
}

function ClipList({ clips, selectedId, onSelect, describe }: { clips: EditorClip[]; selectedId: string | null; onSelect: (clip: EditorClip) => void; describe: (clip: EditorClip) => string }) {
  if (clips.length === 0) {
    return null;
  }
  return (
    <ul className="space-y-1">
      {clips.map((clip) => (
        <li key={clip.id}>
          <button
            type="button"
            className={[
              'w-full rounded-md border px-3 py-2 text-left transition-colors',
              clip.id === selectedId ? 'border-emerald-400/40 bg-emerald-400/[0.07]' : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]',
            ].join(' ')}
            onClick={() => onSelect(clip)}
            title={t('Seleccionar y saltar a este clip')}
          >
            <span className="block truncate text-[13px] text-zinc-100">{(clip.text ?? clip.name).split('\n')[0]}</span>
            <span className="mt-0.5 block font-mono text-[11px] text-zinc-500">{describe(clip)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ----- Text -----

export function TextPanel({ draft, onDraftChange, onAdd, clips, selectedId, onSelect }: { draft: string; onDraftChange: (value: string) => void; onAdd: (patch?: Partial<EditorClip>, sample?: string) => void; clips: EditorClip[]; selectedId: string | null; onSelect: (clip: EditorClip) => void }) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="ui-section-title">{t('Plantillas')}</p>
        <div className="grid grid-cols-2 gap-2">
          {TEXT_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3 text-left transition-colors hover:border-emerald-400/40 hover:bg-emerald-400/[0.04]"
              onClick={() => onAdd(template.patch, template.sample)}
              title={t('Agregar {v0} en el playhead', { v0: template.label.toLowerCase() })}
            >
              <span className="block text-[13px] font-medium text-zinc-100">{template.label}</span>
              <span className="block text-[11px] text-zinc-500">{template.hint}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <p className="ui-section-title">{t('Texto libre')}</p>
        <textarea value={draft} onChange={(event) => onDraftChange(event.target.value)} className="ui-input min-h-[64px] w-full resize-y py-2" placeholder={t('Escribe un titulo')} rows={2} />
        <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => onAdd()} title={t('Crea un clip de texto con lo que escribiste, en la posicion del playhead')}>
          {t('Agregar texto en el playhead')}
        </button>
      </div>
      <ClipList clips={clips} selectedId={selectedId} onSelect={onSelect} describe={(clip) => `${formatClock(clip.startTime)} · ${clipDuration(clip).toFixed(1)} s`} />
    </div>
  );
}

// ----- Captions -----

/** Motion graphics templates; each card plays its animation on hover. */
export function MotionPanel({ format, onAdd, onReelKit, onScene3D, clips, selectedId, onSelect }: { format: StudioFormat; onAdd: (templateId: string) => void; onReelKit: () => void; onScene3D: () => void; clips: EditorClip[]; selectedId: string | null; onSelect: (clip: EditorClip) => void }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const previews = useMemo(
    () => MOTION_TEMPLATES.map((template) => ({ template, clip: createMotionClip(template.id, {}, format, { id: `preview-${template.id}`, trackId: 'overlay-1', startTime: 0 }) })).filter((entry): entry is { template: (typeof MOTION_TEMPLATES)[number]; clip: EditorClip } => entry.clip !== null),
    [format],
  );
  const previewWidth = format === '9:16' ? 84 : format === '4:5' ? 100 : format === '1:1' ? 112 : 132;
  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.04] p-3">
        <p className="text-[13px] font-medium text-zinc-100">{t('Estructura de reel')}</p>
        <p className="ui-hint">{t('Gancho en los primeros segundos, llamada a la accion al final y barra de progreso durante todo el video.')}{format === '9:16' ? t(' Activa las guias para ver las zonas que tapa la interfaz de Reels y TikTok.') : ''}</p>
        <button type="button" className="ui-btn ui-btn-primary w-full" onClick={onReelKit} title={t('Agrega gancho, llamada a la accion y barra de progreso ajustados a la duracion de tu video')}>
          {t('Agregar estructura de reel')}
        </button>
      </div>
      <div className="space-y-2 rounded-lg border border-sky-400/20 bg-sky-400/[0.04] p-3">
        <p className="text-[13px] font-medium text-zinc-100">{t('Escena 3D animada')}</p>
        <p className="ui-hint">{t('Un pueblo en 3D con personajes dibujados que caminan y cambian de expresion, y una camara que se mueve sola. Pidele a la IA que la cambie: mundo, luz, personajes y tomas.')}</p>
        <button type="button" className="ui-btn w-full" onClick={onScene3D} title={t('Agrega una escena 3D de ejemplo de 5 segundos en el playhead')}>
          {t('Agregar escena 3D')}
        </button>
      </div>
      <div className="space-y-2">
        <p className="ui-section-title">{t('Plantillas animadas')}</p>
        <p className="ui-hint">{t('Pasa el mouse sobre una tarjeta para ver la animacion. Al agregarla, cambia textos, colores y tiempos en el inspector.')}</p>
        <div className="grid grid-cols-2 gap-2">
          {previews.map(({ template, clip }) => (
            <button
              key={template.id}
              type="button"
              className="flex flex-col items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2 text-left transition-colors hover:border-emerald-400/40 hover:bg-emerald-400/[0.04]"
              onMouseEnter={() => setHovered(template.id)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(template.id)}
              onBlur={() => setHovered(null)}
              onClick={() => onAdd(template.id)}
              title={t('Agregar {v0} en el playhead: {v1}', { v0: template.label.toLowerCase(), v1: template.hint.toLowerCase() })}
            >
              <ClipPreviewCanvas clip={clip} format={format} playing={hovered === template.id} width={previewWidth} className="rounded-md" />
              <span className="block w-full text-[12px] font-medium text-zinc-100">{template.label}</span>
              <span className="block w-full text-[10px] leading-tight text-zinc-500">{template.hint}</span>
            </button>
          ))}
        </div>
      </div>
      <ClipList clips={clips} selectedId={selectedId} onSelect={onSelect} describe={(clip) => `${formatClock(clip.startTime)} · ${clipDuration(clip).toFixed(1)} s`} />
    </div>
  );
}

interface CaptionsPanelProps {
  draft: string;
  onDraftChange: (value: string) => void;
  onAdd: () => void;
  captions: EditorClip[];
  selected: EditorClip | null;
  onSelect: (clip: EditorClip) => void;
  onImport: (file: File) => void;
  onExport: (format: 'srt' | 'vtt') => void;
  onApplyStyleToAll: (source: EditorClip) => void;
  /** Auto captions box, shown first. */
  autoCaptions?: React.ReactNode;
}

export function CaptionsPanel({ draft, onDraftChange, onAdd, captions, selected, onSelect, onImport, onExport, onApplyStyleToAll, autoCaptions }: CaptionsPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedCaption = selected?.caption ? selected : null;

  return (
    <div className="space-y-4">
      <input
        ref={inputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            onImport(file);
          }
          event.target.value = '';
        }}
      />
      {autoCaptions}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="ui-btn col-span-2" onClick={() => inputRef.current?.click()} title={t('Carga un archivo de subtitulos .srt o .vtt y crea un clip por cada linea')}>
          <Icon name="upload" />
          {t('Importar SRT o VTT')}
        </button>
        <button type="button" className="ui-btn" onClick={() => onExport('srt')} disabled={captions.length === 0} title={t('Descarga los subtitulos como .srt (YouTube, reproductores)')}>
          <Icon name="download" />
          {t('Exportar SRT')}
        </button>
        <button type="button" className="ui-btn" onClick={() => onExport('vtt')} disabled={captions.length === 0} title={t('Descarga los subtitulos como .vtt (video en la web)')}>
          <Icon name="download" />
          {t('Exportar VTT')}
        </button>
      </div>

      <div className="space-y-2">
        <p className="ui-section-title">{t('Nuevo subtitulo')}</p>
        <textarea value={draft} onChange={(event) => onDraftChange(event.target.value)} className="ui-input min-h-[64px] w-full resize-y py-2" placeholder={t('Escribe el subtitulo')} rows={2} />
        <button type="button" className="ui-btn ui-btn-primary w-full" onClick={onAdd} title={t('Crea un subtitulo con este texto en el playhead')}>
          {t('Insertar en el playhead')}
        </button>
      </div>

      {selectedCaption ? (
        <button type="button" className="ui-btn ui-btn-ghost w-full" onClick={() => onApplyStyleToAll(selectedCaption)} title={t('Copia fuente, tamano, colores y posicion del subtitulo seleccionado a todos los demas')}>
          {t('Usar el estilo de este subtitulo en todos')}
        </button>
      ) : null}

      {captions.length === 0 ? (
        <EmptyHint>{t('Los subtitulos aparecen en el video exportado y tambien se pueden descargar como SRT o VTT.')}</EmptyHint>
      ) : (
        <div className="space-y-2">
          <p className="ui-section-title">{captions.length} {t('subtitulos')}</p>
          <ClipList clips={captions} selectedId={selected?.id ?? null} onSelect={onSelect} describe={(clip) => `${formatClock(clip.startTime)} → ${formatClock(clip.startTime + clipDuration(clip))}`} />
        </div>
      )}
    </div>
  );
}

// ----- Transitions -----

interface TransitionsPanelProps {
  selected: EditorClip | null;
  onApply: (side: 'transitionIn' | 'transitionOut', value: ClipTransition | undefined) => void;
  onDissolveTrack: (clip: EditorClip, duration: number) => void;
}

export function TransitionsPanel({ selected, onApply, onDissolveTrack }: TransitionsPanelProps) {
  const [duration, setDuration] = useState(0.6);
  const [side, setSide] = useState<'transitionIn' | 'transitionOut'>('transitionIn');

  if (!selected || !isVisualClip(selected)) {
    return <EmptyHint>{t('Selecciona un clip de video, imagen o texto. Junto a un corte, la transicion superpone los dos clips; en un borde libre anima la entrada o salida. Tambien puedes arrastrar un clip sobre otro en la misma pista.')}</EmptyHint>;
  }

  const current = selected[side];
  const maxDuration = Math.max(0.1, clipDuration(selected) / 2);

  return (
    <div className="space-y-4">
      <div className="ui-segmented w-full" role="radiogroup" aria-label={t('Aplicar a')}>
        {(['transitionIn', 'transitionOut'] as const).map((value) => (
          <button key={value} type="button" role="radio" aria-checked={side === value} className="ui-segment flex-1" data-active={side === value} onClick={() => setSide(value)} title={value === 'transitionIn' ? t('La transicion se aplica al comienzo del clip') : t('La transicion se aplica al final del clip')}>
            {value === 'transitionIn' ? t('Entrada') : t('Salida')}
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <p className="ui-label">{t('Duracion')}</p>
        <div className="ui-segmented w-full" role="radiogroup" aria-label={t('Duracion')}>
          {[0.3, 0.6, 1, 1.5].map((value) => (
            <button key={value} type="button" role="radio" aria-checked={duration === value} className="ui-segment flex-1" data-active={duration === value} onClick={() => setDuration(value)} title={t('Duracion de la transicion: {value} segundos', { value })}>
              {value}s
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {TRANSITION_TYPES.map((option) => (
          <button
            key={option.value}
            type="button"
            className={[
              'rounded-md border px-2.5 py-2 text-left text-xs transition-colors',
              current?.type === option.value ? 'border-emerald-400/50 bg-emerald-400/10 text-white' : 'border-white/[0.07] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.05]',
            ].join(' ')}
            onClick={() => onApply(side, { type: option.value as TransitionType, duration: Math.min(duration, maxDuration) })}
            title={t('Aplicar "{label}" a la {v1} del clip seleccionado', { label: option.label, v1: side === 'transitionIn' ? 'entrada' : 'salida' })}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={() => onApply(side, undefined)} disabled={!current} title={t('Quita la transicion y deja un corte simple')}>
          {t('Quitar')} {side === 'transitionIn' ? 'entrada' : 'salida'}
        </button>
      </div>
      <div className="ui-card space-y-2 p-3">
        <p className="text-[13px] font-medium text-zinc-100">{t('Disolvencia en toda la pista')}</p>
        <p className="ui-hint">{t('Convierte cada corte de esta pista en una superposicion con disolvencia. Usa el material sobrante de los clips; si no alcanza, adelanta los clips siguientes.')}</p>
        <button type="button" className="ui-btn w-full" onClick={() => onDissolveTrack(selected, duration)} title={t('Superpone cada par de clips de esta pista para crear disolvencias')}>
          {t('Aplicar en todos los cortes')}
        </button>
      </div>
    </div>
  );
}

// ----- Effects -----

const QUICK_EFFECTS: EffectType[] = ['chromaKey', 'lut', 'curves', 'colorWheels', 'glitch', 'glow', 'shadow', 'pixelate'];

export function EffectsPanel({ selected, onUpdate, onToggleReverse, onAddAdjustmentLayer, onAddEffect }: { selected: EditorClip | null; onUpdate: (patch: Partial<EditorClip>) => void; onToggleReverse: () => void; onAddAdjustmentLayer: () => void; onAddEffect: (type: EffectType) => void }) {
  const adjustmentButton = (
    <div className="space-y-1.5">
      <button type="button" className="ui-btn w-full" onClick={onAddAdjustmentLayer} title={t('Agrega en el playhead un clip que aplica sus efectos a todo lo que hay debajo')}>
        {t('Agregar capa de ajuste')}
      </button>
      <p className="ui-hint">{t('Una capa de ajuste aplica sus efectos a todos los clips que estan debajo mientras dura.')}</p>
    </div>
  );
  if (!selected || !isVisualClip(selected)) {
    return (
      <div className="space-y-4">
        {adjustmentButton}
        <EmptyHint>{t('Selecciona un clip de video, imagen o texto para aplicar looks de color, filtros y efectos.')}</EmptyHint>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {adjustmentButton}
      <div className="space-y-2">
        <p className="ui-section-title">{t('Efectos')}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_EFFECTS.map((type) => (
            <button key={type} type="button" className="ui-btn ui-btn-sm min-w-0 justify-start" title={effectDefinition(type).hint} aria-label={`+ ${effectDefinition(type).label}`} onClick={() => onAddEffect(type)}>
              <span className="truncate">+ {effectDefinition(type).shortLabel ?? effectDefinition(type).label}</span>
            </button>
          ))}
        </div>
        <p className="ui-hint">{t('Todos los efectos, su orden y parametros estan en el inspector, seccion Efectos.')}</p>
      </div>
      <div className="space-y-2">
        <p className="ui-section-title">{t('Looks')}</p>
        <div className="grid grid-cols-2 gap-2">
          {COLOR_LOOKS.map((look) => (
            <button
              key={look.id}
              type="button"
              className="flex items-center gap-2 rounded-md border border-white/[0.07] bg-white/[0.02] p-2 text-left text-xs text-zinc-200 transition-colors hover:border-emerald-400/40"
              onClick={() => onUpdate({ adjustments: { ...look.adjustments }, filter: look.filter ?? 'none' })}
              title={t('Aplicar el look "{label}": ajusta color, contraste y vineta del clip', { label: look.label })}
            >
              <span className="h-7 w-7 shrink-0 rounded" style={{ background: look.swatch }} aria-hidden="true" />
              {look.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <p className="ui-section-title">{t('Filtros')}</p>
        <div className="flex flex-wrap gap-1.5">
          {FILTER_PRESETS.map((filter) => (
            <button key={filter.value} type="button" className="ui-btn ui-btn-sm" data-active={(selected.filter ?? 'none') === filter.value} onClick={() => onUpdate({ filter: filter.value })} title={filter.value === 'none' ? t('Quitar el filtro') : t('Filtro {label}', { label: filter.label })}>
              {filter.label}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="ui-btn ui-btn-ghost w-full" onClick={() => onUpdate({ adjustments: undefined, filter: 'none' })} title={t('Quita looks, filtros y ajustes de color del clip')}>
        {t('Restablecer color')}
      </button>
      {isMediaClip(selected) ? (
        <button type="button" className="ui-btn w-full" data-active={Boolean(selected.reversed)} onClick={onToggleReverse} title={t('Reproduce el clip de atras hacia adelante (sin audio)')}>
          {selected.reversed ? t('Quitar reversa') : t('Reproducir en reversa')}
        </button>
      ) : null}
      <p className="ui-hint">{t('Los ajustes finos (brillo, contraste, temperatura, vineta) estan en el inspector, seccion Color y efectos.')}</p>
    </div>
  );
}
