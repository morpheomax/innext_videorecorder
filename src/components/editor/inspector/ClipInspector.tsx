import { t } from '../../../i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { FILTER_PRESETS, TRANSITION_TYPES } from '../../../core/engine/composition';
import { animatedProperties, clearKeyframes, DEFAULT_MASK, formatPropertyValue, hasKeyframes, keyframeAt, keyframeTimes, propertyInfo, removeKeyframe, setKeyframe, setKeyframeEasing, valueAt, withBaseValue } from '../../../features/editor/model/motion/keyframes';
import { applyAnimationPreset, presetsFor, type AnimationPresetKind } from '../../../features/editor/model/motion/animation-presets';
import { GraphEditor } from './GraphEditor';
import { EffectsStack } from './EffectsStack';
import { audioValue, FADE_CURVES } from '../../../features/editor/model/audio/audio';
import { LOUDNESS_TARGETS, type LoudnessTarget } from '../../../features/editor/model/audio/loudness';
import { BLEND_MODES } from '../../../features/editor/model/look/effects';
import { supportsGlEffects } from '../../../core/engine/effects-render';
import { MIN_CLIP_LENGTH as MIN_CLIP_DURATION } from '../../../features/editor/model/timeline/edit-ops';
import { formatTimecode, parseTimecode } from '../../../features/editor/model/timeline/time';
import { clamp, clipDuration, clipEnd, clipSpeed, isMediaClip, isOverlayClip, isVisualClip, MAX_SPEED, MIN_SPEED } from '../../../features/editor/model/timeline/timeline-utils';
import type { AudioFadeCurve, BlendMode, ClipAudio, ClipAdjustments, ClipTransition, EditorClip, EditorTrackDefinition, KeyframeEasing, KeyframeProperty, TextStyle, TransitionType } from '../../../features/editor/types';
import { Icon } from '../../ui/Icon';
import { ToolbarIcon } from '../chrome/EditorIcons';
import { MotionSceneSection, TextAnimationSection } from './MotionInspector';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';

export interface ClipInspectorProps {
  clip: EditorClip;
  tracks: EditorTrackDefinition[];
  currentTime: number;
  /** Applies a patch. `commitHistory: false` while a slider is being dragged inside a transaction. */
  onUpdate: (patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) => void;
  onBeginEdit: () => void;
  onEndEdit: () => void;
  onSeek: (time: number) => void;
  onSplit: () => void;
  /** Freeze frame at the playhead for some seconds (video clips). */
  onFreeze?: (seconds: number) => void;
  /** Auto zoom on screen activity with a strongest zoom, or null to remove it (video clips). */
  onAutoZoom?: (strength: number | null) => void;
  onCopy: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Moves the clip by whole frames. */
  onNudge: (frames: number) => void;
  /** Sets a clip edge to a timeline time (respects media and neighbors). */
  onTrimEdge: (edge: 'start' | 'end', time: number) => void;
  /** Slip: shifts the media inside the clip by whole frames. */
  onSlip: (frames: number) => void;
  onToggleReverse: () => void;
  /** Applies an entry/exit transition (next to a cut it becomes an overlap with the neighbor). */
  onTransition: (side: 'transitionIn' | 'transitionOut', value: ClipTransition | undefined) => void;
  /** Project frame rate. */
  fps: number;
  /** Transition with the previous clip (overlap), if any. */
  overlapIn?: { type: TransitionType; duration: number } | null;
  overlapOut?: { type: TransitionType; duration: number } | null;
  /** Short status message (LUT loaded, parse errors). */
  onNotify?: (message: string) => void;
  /** Sets the clip gain for a peak (-1 dB) or loudness (LUFS) target. */
  onNormalize?: (target: LoudnessTarget) => void;
  /** Cleans background noise from the clip's voice (RNNoise). */
  onDenoise?: () => void;
  /** Project format (previews of animation styles). */
  format: StudioFormat;
}

/** Text field that shows a timecode and accepts timecode, seconds or frames. */
function TimecodeField({ label, value, fps, onCommit, disabled }: { label: string; value: number; fps: number; onCommit: (seconds: number) => void; disabled?: boolean }) {
  const [draft, setDraft] = useState(formatTimecode(value, fps));
  useEffect(() => setDraft(formatTimecode(value, fps)), [value, fps]);

  const commit = () => {
    const parsed = parseTimecode(draft, fps);
    if (parsed === null) {
      setDraft(formatTimecode(value, fps));
      return;
    }
    if (Math.abs(parsed - value) > 1e-6) {
      onCommit(parsed);
    }
  };

  return (
    <label className="block min-w-0">
      <span className="ui-label mb-1 block">{label}</span>
      <input
        type="text"
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
            (event.target as HTMLInputElement).blur();
          }
          if (event.key === 'Escape') {
            setDraft(formatTimecode(value, fps));
            (event.target as HTMLInputElement).blur();
          }
        }}
        className="ui-input h-7 w-full px-2 font-mono text-[11px] tabular-nums"
        title={t('hh:mm:ss:ff, segundos (12.5) o fotogramas (45f)')}
      />
    </label>
  );
}

const FONT_OPTIONS = [
  { value: 'Inter, system-ui, sans-serif', label: t('Inter') },
  { value: 'Georgia, "Times New Roman", serif', label: t('Serif') },
  { value: '"Courier New", ui-monospace, monospace', label: t('Mono') },
  { value: 'Impact, "Arial Black", sans-serif', label: t('Impact') },
  { value: '"Trebuchet MS", Verdana, sans-serif', label: t('Humanista') },
];

const EASING_OPTIONS: Array<{ value: KeyframeEasing; label: string }> = [
  { value: 'linear', label: t('Lineal') },
  { value: 'ease-in-out', label: t('Suave') },
  { value: 'ease-in', label: t('Acelerar') },
  { value: 'ease-out', label: t('Frenar') },
  { value: 'hold', label: t('Mantener') },
  { value: 'bezier', label: t('Personalizada (curva)') },
];

const PRESET_GROUPS: Array<{ kind: AnimationPresetKind; label: string }> = [
  { kind: 'in', label: t('Entrada') },
  { kind: 'emphasis', label: t('Enfasis (en el playhead)') },
  { kind: 'out', label: t('Salida') },
];

const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 4];

/** What each inspector slider does, shown when the pointer rests on its label. */
const SLIDER_HINTS: Record<string, string> = {
  [t('Posicion X')]: t('Posicion horizontal del clip en el cuadro (50% = centro)'),
  [t('Posicion Y')]: t('Posicion vertical del clip en el cuadro (50% = centro)'),
  [t('Escala')]: t('Tamano del clip (1x = tamano original)'),
  [t('Rotacion')]: t('Giro en grados alrededor del punto de anclaje'),
  [t('Opacidad')]: t('Transparencia del clip: 0% invisible, 100% opaco'),
  [t('Punto de anclaje X')]: t('Punto sobre el que el clip gira y cambia de tamano (horizontal)'),
  [t('Punto de anclaje Y')]: t('Punto sobre el que el clip gira y cambia de tamano (vertical)'),
  [t('Desenfoque')]: t('Difumina la imagen del clip'),
  [t('Revelar texto')]: t('Parte del texto que se ve. Animala de 0% a 100% para un efecto maquina de escribir'),
  [t('Izquierda')]: t('Recorta el borde izquierdo del clip'),
  [t('Derecha')]: t('Recorta el borde derecho del clip'),
  [t('Arriba')]: t('Recorta el borde superior del clip'),
  [t('Abajo')]: t('Recorta el borde inferior del clip'),
  [t('Centro X')]: t('Posicion horizontal del centro de la mascara'),
  [t('Centro Y')]: t('Posicion vertical del centro de la mascara'),
  [t('Ancho')]: t('Ancho de la mascara'),
  [t('Alto')]: t('Alto de la mascara'),
  [t('Suavizado del borde')]: t('Difumina el borde de la mascara para que no sea un corte duro'),
  [t('Volumen')]: t('Volumen del clip (100% = original). Con keyframes puedes subirlo y bajarlo en el tiempo'),
  [t('Ganancia')]: t('Amplifica o atenua la senal en decibeles antes del ecualizador y el compresor'),
  [t('Graves (200 Hz)')]: t('Refuerza o quita sonidos graves: cuerpo de la voz, bajos, retumbe'),
  [t('Medios (1,5 kHz)')]: t('Refuerza o quita frecuencias medias: presencia e inteligibilidad de la voz'),
  [t('Agudos (5 kHz)')]: t('Refuerza o quita agudos: brillo, claridad y sibilancia'),
  [t('Filtro de ruido (pasa altos)')]: t('Elimina lo que suena por debajo de esta frecuencia: zumbidos, golpes al microfono y viento'),
  [t('Umbral')]: t('Nivel desde el que el compresor empieza a bajar los picos de volumen'),
  [t('Proporcion')]: t('Cuanto comprime lo que pasa el umbral (4:1 = moderado, 10:1 = fuerte)'),
  [t('Cuanto baja')]: t('Cuanto se reduce este audio mientras se oye una voz en otra pista'),
  [t('Velocidad')]: t('Velocidad de reproduccion: 2x dura la mitad, 0.5x el doble'),
  [t('Inicio en timeline')]: t('Momento de la timeline en que empieza el clip'),
  [t('Recorte inicio (fuente)')]: t('Desde que segundo del archivo original empieza el clip'),
  [t('Recorte fin (fuente)')]: t('Hasta que segundo del archivo original llega el clip'),
  [t('Recorte inicio')]: t('Recorta el comienzo del clip'),
  [t('Fundido de entrada')]: t('Segundos que tarda el clip en aparecer desde transparente (y el audio desde silencio)'),
  [t('Fundido de salida')]: t('Segundos que tarda el clip en desaparecer al final (y el audio en apagarse)'),
  [t('Brillo')]: t('Aclara u oscurece la imagen'),
  [t('Contraste')]: t('Diferencia entre zonas claras y oscuras'),
  [t('Saturacion')]: t('Intensidad de los colores (al minimo queda en blanco y negro)'),
  [t('Temperatura')]: t('Tono calido (naranja) o frio (azul) de la imagen'),
  [t('Tono')]: t('Gira todos los colores en el circulo cromatico'),
  [t('Vineta')]: t('Oscurece los bordes para centrar la mirada'),
  [t('Tamano')]: t('Tamano de la letra'),
  [t('Ancho maximo')]: t('Ancho maximo de la caja de texto antes de pasar a la siguiente linea'),
  [t('Grosor del borde')]: t('Grosor del contorno de las letras'),
};

function Section({ title, children, defaultOpen = true, badge, hint }: { title: string; children: ReactNode; defaultOpen?: boolean; badge?: ReactNode; hint?: string }) {
  return (
    <details open={defaultOpen} className="group rounded-lg border border-white/[0.07] bg-white/[0.02]">
      <summary title={hint ? `${title}: ${hint}` : t('Mostrar u ocultar {v0}', { v0: title.toLowerCase() })} className="flex cursor-pointer select-none list-none items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-semibold text-zinc-200 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {title}
          {badge}
        </span>
        <span className="text-zinc-500 transition-transform group-open:rotate-90" aria-hidden="true">
          ›
        </span>
      </summary>
      <div className="space-y-3 border-t border-white/[0.05] px-3 py-3">
        {hint ? <p className="ui-hint -mt-1">{hint}</p> : null}
        {children}
      </div>
    </details>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
  onBegin: () => void;
  onEnd: () => void;
  keyframe?: { active: boolean; animated: boolean; onToggle: () => void };
  hint?: string;
}

function Slider({ label, value, min, max, step, format, onChange, onBegin, onEnd, keyframe, hint }: SliderProps) {
  const help = hint ?? SLIDER_HINTS[label];
  return (
    <label className="block min-w-0" title={help}>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 text-zinc-400">
          {keyframe ? (
            <button
              type="button"
              onClick={(event) => {
                event.preventDefault();
                keyframe.onToggle();
              }}
              className={[
                'flex h-5 w-5 items-center justify-center rounded transition-colors',
                keyframe.active ? 'text-amber-300' : keyframe.animated ? 'text-amber-300/50 hover:text-amber-300' : 'text-zinc-600 hover:text-zinc-300',
              ].join(' ')}
              title={keyframe.active ? t('Quitar el keyframe en el playhead') : t('Agregar un keyframe en el playhead: guarda este valor en este momento para animarlo')}
              aria-label={t('{v0} keyframe de {label}', { v0: keyframe.active ? 'Quitar' : 'Agregar', label })}
              aria-pressed={keyframe.active}
            >
              <svg viewBox="0 0 24 24" className="h-3 w-3" fill={keyframe.active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2">
                <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" />
              </svg>
            </button>
          ) : null}
          {label}
        </span>
        <span className="font-mono tabular-nums text-zinc-300">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamp(value, min, max)}
        onPointerDown={onBegin}
        onPointerUp={onEnd}
        onKeyDown={onBegin}
        onKeyUp={onEnd}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-emerald-400"
      />
    </label>
  );
}

function TransitionEditor({ label, value, maxDuration, onChange }: { label: string; value: ClipTransition | undefined; maxDuration: number; onChange: (value: ClipTransition | undefined) => void }) {
  return (
    <div className="grid grid-cols-[1fr_88px] items-end gap-2">
      <label className="block min-w-0">
        <span className="ui-label mb-1.5 block">{label}</span>
        <select
          className="ui-select h-8 w-full text-xs"
          title={t('Tipo de transicion')}
          value={value?.type ?? ''}
          onChange={(event) => {
            const type = event.target.value as TransitionType | '';
            onChange(type ? { type, duration: value?.duration ?? Math.min(0.6, maxDuration) } : undefined);
          }}
        >
          <option value="">{t('Ninguna')}</option>
          {TRANSITION_TYPES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="ui-label mb-1.5 block">{t('Duracion')}</span>
        <input
          type="number"
          className="ui-input h-8 w-full text-xs"
          min={0.1}
          max={maxDuration}
          step={0.1}
          disabled={!value}
          value={value ? Number(value.duration.toFixed(2)) : ''}
          onChange={(event) => value && onChange({ ...value, duration: clamp(Number(event.target.value) || 0.1, 0.1, maxDuration) })}
          aria-label={t('Duracion de {v0} en segundos', { v0: label.toLowerCase() })}
          title={t('Duracion de la transicion en segundos')}
        />
      </label>
    </div>
  );
}

export function ClipInspector({ clip, tracks, currentTime, onUpdate, onBeginEdit, onEndEdit, onSeek, onSplit, onFreeze, onAutoZoom, onCopy, onDuplicate, onDelete, onNudge, onToggleReverse, onTrimEdge, onSlip, onTransition, fps, overlapIn, overlapOut, onNotify, onNormalize, onDenoise, format }: ClipInspectorProps) {
  const duration = clipDuration(clip);
  const localTime = clamp(currentTime - clip.startTime, 0, duration);
  const playheadInside = currentTime >= clip.startTime && currentTime <= clip.startTime + duration;
  const visual = isVisualClip(clip);
  const media = isMediaClip(clip);
  const adjustmentLayer = clip.kind === 'adjustment';
  const speed = clipSpeed(clip);
  const adjustments = clip.adjustments ?? {};
  const style = clip.textStyle ?? {};
  const compatibleTracks = tracks.filter((track) => (clip.kind === 'audio' ? track.kind === 'audio' : isOverlayClip(clip) ? track.kind === 'overlay' : track.kind === 'video'));
  const times = keyframeTimes(clip);
  const animatedList = animatedProperties(clip);
  const easingAtPlayhead = animatedList.map((property) => keyframeAt(clip, property, localTime)).find(Boolean)?.easing;
  const [presetDuration, setPresetDuration] = useState(0.6);
  const [normalizeTarget, setNormalizeTarget] = useState<LoudnessTarget>('-14');
  const [graphChoice, setGraphChoice] = useState<KeyframeProperty | null>(null);
  const graphProperty = graphChoice && animatedList.includes(graphChoice) ? graphChoice : animatedList[0] ?? null;

  /** Live edit: inside a slider transaction, no history step per tick. */
  const live = (patch: Partial<EditorClip>) => onUpdate(patch, { commitHistory: false });

  function animated(property: KeyframeProperty, value: number) {
    if (hasKeyframes(clip, property)) {
      live({ keyframes: setKeyframe(clip, property, localTime, value) });
    } else {
      live(withBaseValue(clip, property, value));
    }
  }

  /** Slider for an animatable property, with its keyframe toggle. */
  function prop(property: KeyframeProperty, label?: string) {
    const info = propertyInfo(property);
    return (
      <Slider
        key={property}
        label={label ?? info.label}
        value={valueAt(clip, property, localTime)}
        min={info.min}
        max={info.max}
        step={info.step}
        format={(value) => formatPropertyValue(property, value)}
        onChange={(value) => animated(property, value)}
        onBegin={onBeginEdit}
        onEnd={onEndEdit}
        keyframe={keyframeToggle(property)}
      />
    );
  }

  /** Removes the animation of these properties, keeping the value at the playhead. */
  function clearAnimation(properties: KeyframeProperty[]) {
    let next: EditorClip = clip;
    let patch: Partial<EditorClip> = {};
    properties.forEach((property) => {
      const base = withBaseValue(next, property, valueAt(next, property, localTime));
      patch = { ...patch, ...base };
      next = { ...next, ...base, keyframes: clearKeyframes(next, property) };
    });
    onUpdate({ ...patch, keyframes: next.keyframes });
  }

  function keyframeToggle(property: KeyframeProperty) {
    return {
      active: Boolean(keyframeAt(clip, property, localTime)),
      animated: hasKeyframes(clip, property),
      onToggle: () => {
        if (!playheadInside) {
          onSeek(clip.startTime);
        }
        const existing = keyframeAt(clip, property, localTime);
        onUpdate({ keyframes: existing ? removeKeyframe(clip, property, localTime) : setKeyframe(clip, property, localTime, valueAt(clip, property, localTime)) });
      },
    };
  }

  function setAdjustment(key: keyof ClipAdjustments, value: number) {
    live({ adjustments: { ...adjustments, [key]: value } });
  }

  const audio = clip.audio ?? {};
  function setAudio(patch: Partial<ClipAudio>, isLive = false) {
    (isLive ? live : onUpdate)({ audio: { ...audio, ...patch } });
  }
  const db = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`;

  function setStyle(patch: Partial<TextStyle>) {
    onUpdate({ textStyle: { ...style, ...patch } });
  }

  const slider = (props: Omit<SliderProps, 'onBegin' | 'onEnd'>) => <Slider {...props} onBegin={onBeginEdit} onEnd={onEndEdit} />;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const signed = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)}`;

  return (
    <div className="min-w-0 space-y-2.5 text-sm text-zinc-300">
      <div className="ui-card p-3">
        <strong className="block truncate text-sm text-white" title={clip.name}>
          {clip.name}
        </strong>
        <p className="mt-0.5 text-xs text-zinc-500">
          {tracks.find((track) => track.id === clip.trackId)?.label ?? clip.trackId} · {formatTimecode(duration, fps)}{speed !== 1 ? ` · ${speed}x` : ''}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <TimecodeField label={t('Inicio')} value={clip.startTime} fps={fps} onCommit={(value) => onUpdate({ startTime: value })} />
          <TimecodeField label={t('Duracion')} value={duration} fps={fps} onCommit={(value) => onTrimEdge('end', clip.startTime + value)} />
          <TimecodeField label={t('Fin')} value={clipEnd(clip)} fps={fps} onCommit={(value) => onTrimEdge('end', value)} />
        </div>
        {isMediaClip(clip) ? (
          <div className="mt-1.5 grid grid-cols-[1fr_1fr_auto] items-end gap-1.5">
            <TimecodeField label={t('Entrada fuente')} value={clip.trimStart} fps={fps} onCommit={(value) => onUpdate({ trimStart: Math.min(value, clip.trimEnd - 0.1) })} />
            <TimecodeField label={t('Salida fuente')} value={clip.trimEnd} fps={fps} onCommit={(value) => onUpdate({ trimEnd: Math.max(value, clip.trimStart + 0.1) })} />
            <div className="flex gap-0.5" role="group" aria-label={t('Deslizar contenido')}>
              <button type="button" title={t('Deslizar contenido 1 fotograma antes (herramienta Y)')} aria-label={t('Deslizar contenido 1 fotograma antes')} className="ui-btn ui-btn-sm h-7 px-1.5 font-mono text-[10px]" onClick={() => onSlip(-1)}>‹</button>
              <button type="button" title={t('Deslizar contenido 1 fotograma despues (herramienta Y)')} aria-label={t('Deslizar contenido 1 fotograma despues')} className="ui-btn ui-btn-sm h-7 px-1.5 font-mono text-[10px]" onClick={() => onSlip(1)}>›</button>
            </div>
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-1">
          <button type="button" title={t('Cortar en el playhead (S)')} aria-label={t('Cortar en el playhead')} className="ui-btn ui-btn-sm ui-icon-btn" onClick={onSplit}>
            <ToolbarIcon name="cut" />
          </button>
          <button type="button" title={t('Copiar (Ctrl+C)')} aria-label={t('Copiar clip')} className="ui-btn ui-btn-sm ui-icon-btn" onClick={onCopy}>
            <ToolbarIcon name="copy" />
          </button>
          <button type="button" title={t('Duplicar')} aria-label={t('Duplicar clip')} className="ui-btn ui-btn-sm ui-icon-btn" onClick={onDuplicate}>
            <ToolbarIcon name="duplicate" />
          </button>
          <button type="button" title={t('Mover 1 segundo antes')} aria-label={t('Mover 1 segundo antes')} className="ui-btn ui-btn-sm px-1.5 font-mono text-[10px]" onClick={() => onNudge(-fps)}>
            -1s
          </button>
          <button type="button" title={t('Mover 1 fotograma antes (Alt + ←)')} aria-label={t('Mover 1 fotograma antes')} className="ui-btn ui-btn-sm ui-icon-btn" onClick={() => onNudge(-1)}>
            <ToolbarIcon name="rewind-small" />
          </button>
          <button type="button" title={t('Mover 1 fotograma despues (Alt + →)')} aria-label={t('Mover 1 fotograma despues')} className="ui-btn ui-btn-sm ui-icon-btn" onClick={() => onNudge(1)}>
            <ToolbarIcon name="forward-small" />
          </button>
          <button type="button" title={t('Mover 1 segundo despues')} aria-label={t('Mover 1 segundo despues')} className="ui-btn ui-btn-sm px-1.5 font-mono text-[10px]" onClick={() => onNudge(fps)}>
            +1s
          </button>
          <button type="button" title={t('Eliminar (Supr)')} aria-label={t('Eliminar clip')} className="ui-btn ui-btn-sm ui-icon-btn ml-auto text-rose-300" onClick={onDelete}>
            <Icon name="trash" />
          </button>
        </div>
        {clip.kind === 'video' && onFreeze ? <FreezeControl onFreeze={onFreeze} /> : null}
        {clip.kind === 'video' && onAutoZoom ? <AutoZoomControl onAutoZoom={onAutoZoom} zoomed={Boolean(clip.keyframes?.scale?.length)} /> : null}
      </div>

      {clip.kind === 'text' ? (
        <Section title={t('Texto')} hint={t('Contenido, tipografia, colores y caja del texto. Para moverlo, arrastralo en la vista previa.')}>
          <label className="block">
            <span className="ui-label mb-1.5 block">{t('Contenido')}</span>
            <textarea
              value={clip.text ?? ''}
              onFocus={onBeginEdit}
              onBlur={onEndEdit}
              onChange={(event) => live({ text: event.target.value, name: event.target.value.split('\n')[0].slice(0, 24) || 'Texto' })}
              rows={3}
              className="ui-input min-h-[72px] w-full resize-y py-2 text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Fuente')}</span>
              <select className="ui-select h-8 w-full text-xs" title={t('Tipo de letra')} value={style.fontFamily ?? FONT_OPTIONS[0].value} onChange={(event) => setStyle({ fontFamily: event.target.value })}>
                {FONT_OPTIONS.map((font) => (
                  <option key={font.label} value={font.value}>
                    {font.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Peso')}</span>
              <select className="ui-select h-8 w-full text-xs" title={t('Grosor de la letra')} value={style.fontWeight ?? 600} onChange={(event) => setStyle({ fontWeight: Number(event.target.value) })}>
                <option value={400}>{t('Normal')}</option>
                <option value={600}>{t('Semi')}</option>
                <option value={800}>{t('Negrita')}</option>
              </select>
            </label>
          </div>
          {slider({ label: t('Tamano'), value: clip.fontSize ?? 42, min: 12, max: 160, step: 1, format: (value) => `${Math.round(value)} px`, onChange: (value) => live({ fontSize: value }) })}
          <div className="ui-segmented w-full" role="radiogroup" aria-label={t('Alineacion')}>
            {(['left', 'center', 'right'] as const).map((align) => (
              <button key={align} type="button" role="radio" aria-checked={(style.align ?? 'center') === align} className="ui-segment flex-1" data-active={(style.align ?? 'center') === align} onClick={() => setStyle({ align })} title={align === 'left' ? t('Alinear el texto a la izquierda') : align === 'center' ? t('Centrar el texto') : t('Alinear el texto a la derecha')}>
                {align === 'left' ? t('Izquierda') : align === 'center' ? t('Centro') : t('Derecha')}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Color')}</span>
              <input type="color" title={t('Color de las letras')} value={clip.color ?? '#ffffff'} onChange={(event) => onUpdate({ color: event.target.value })} className="h-8 w-full cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5" />
            </label>
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Fondo')}</span>
              <input
                type="color"
                title={t('Color de la caja de fondo del texto')}
                value={(clip.background && clip.background !== 'transparent' ? clip.background : '#020617').slice(0, 7)}
                onChange={(event) => onUpdate({ background: `${event.target.value}cc`, textStyle: { ...style, box: true } })}
                className="h-8 w-full cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5"
              />
            </label>
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Borde')}</span>
              <input type="color" title={t('Color del contorno de las letras')} value={style.strokeColor ?? '#000000'} onChange={(event) => setStyle({ strokeColor: event.target.value, strokeWidth: style.strokeWidth || 0.08 })} className="h-8 w-full cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5" />
            </label>
          </div>
          {slider({ label: t('Grosor del borde'), value: style.strokeWidth ?? 0, min: 0, max: 0.3, step: 0.01, format: percent, onChange: (value) => live({ textStyle: { ...style, strokeWidth: value } }) })}
          {slider({ label: t('Ancho maximo'), value: style.maxWidth ?? 0.86, min: 0.2, max: 1, step: 0.01, format: percent, onChange: (value) => live({ textStyle: { ...style, maxWidth: value } }) })}
          {prop('textReveal')}
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-400" checked={style.box !== false} onChange={(event) => setStyle({ box: event.target.checked })} title={t('Dibuja un rectangulo de color detras del texto para que se lea mejor')} />
              {t('Caja de fondo')}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-400" checked={Boolean(style.shadow)} onChange={(event) => setStyle({ shadow: event.target.checked })} title={t('Sombra suave detras de las letras')} />
              {t('Sombra')}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-400" checked={Boolean(clip.caption)} onChange={(event) => onUpdate({ caption: event.target.checked })} title={t('Marca este texto como subtitulo: se incluye al exportar SRT o VTT')} />
              {t('Es subtitulo')}
            </label>
          </div>
        </Section>
      ) : null}

      {clip.kind === 'text' ? <TextAnimationSection clip={clip} onUpdate={(patch) => onUpdate(patch)} format={format} /> : null}

      {clip.kind === 'motion' ? <MotionSceneSection clip={clip} onUpdate={onUpdate} onBeginEdit={onBeginEdit} onEndEdit={onEndEdit} format={format} /> : null}

      {visual ? (
        <Section
          title={t('Transformar')}
          badge={times.length > 0 ? <span className="rounded bg-amber-300/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">{times.length} {t('keyframes')}</span> : null}
        >
          <p className="ui-hint -mt-1">
            {t('El rombo crea un keyframe en el playhead. Con keyframes, mover el clip en el preview anima la propiedad.')}
          </p>
          {adjustmentLayer ? (
            <p className="ui-hint">{t('Una capa de ajuste aplica su color, mascara y efectos a todo lo que esta debajo. La opacidad mezcla el resultado.')}</p>
          ) : (
            <>
              {prop('x')}
              {prop('y')}
              {prop('scale')}
              {prop('rotation')}
            </>
          )}
          {prop('opacity')}
          {adjustmentLayer ? null : (
            <>
              {prop('anchorX', t('Punto de anclaje X'))}
              {prop('anchorY', t('Punto de anclaje Y'))}
            </>
          )}
          {adjustmentLayer ? null : <label className="flex items-center justify-between text-xs" title={t('Difumina el movimiento rapido de posicion, escala y rotacion, como una camara real')}>
            <span className="text-zinc-400">{t('Desenfoque de movimiento')}</span>
            <input type="checkbox" checked={Boolean(clip.motionBlur)} onChange={(event) => onUpdate({ motionBlur: event.target.checked })} className="h-3.5 w-3.5 accent-emerald-400" aria-label={t('Desenfoque de movimiento')} title={t('Al exportar, difumina el clip en la direccion en que se mueve para un movimiento mas natural (exporta mas lento)')} />
          </label>}
          {clip.kind !== 'text' && clip.kind !== 'motion' && !adjustmentLayer ? (
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Ajuste al cuadro')}</span>
              <select className="ui-select h-8 w-full text-xs" title={t('Como encaja el video o la imagen en el cuadro del proyecto')} value={clip.fit ?? (clip.trackId === 'video-1' ? 'cover' : 'contain')} onChange={(event) => onUpdate({ fit: event.target.value as 'cover' | 'contain' })}>
                <option value="cover">{t('Llenar (recorta los bordes)')}</option>
                <option value="contain">{t('Ajustar (muestra todo)')}</option>
              </select>
            </label>
          ) : null}
          {times.length > 0 ? (
            <div className="space-y-2 rounded-md border border-amber-300/15 bg-amber-300/[0.04] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-400">{t('Interpolacion en el playhead')}</span>
                <select
                  className="ui-select h-7 w-auto text-xs"
                  title={t('Como cambia el valor desde el keyframe del playhead hasta el siguiente: lineal, suave, acelerando, frenando o de golpe (mantener)')}
                  value={easingAtPlayhead ?? ''}
                  disabled={!easingAtPlayhead}
                  onChange={(event) => {
                    let keyframes = clip.keyframes;
                    (Object.keys(keyframes ?? {}) as KeyframeProperty[]).forEach((property) => {
                      if (keyframeAt({ ...clip, keyframes }, property, localTime)) {
                        keyframes = setKeyframeEasing({ ...clip, keyframes }, property, localTime, event.target.value as KeyframeEasing);
                      }
                    });
                    onUpdate({ keyframes });
                  }}
                >
                  {!easingAtPlayhead ? <option value="">{t('Sin keyframe aqui')}</option> : null}
                  {EASING_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {times.map((time) => (
                  <button
                    key={time}
                    type="button"
                    className="ui-btn ui-btn-sm h-6 px-1.5 font-mono text-[10px]"
                    data-active={Math.abs(time - localTime) < 0.01}
                    onClick={() => onSeek(clip.startTime + time)}
                    title={t('Ir a este keyframe')}
                  >
                    {time.toFixed(2)}s
                  </button>
                ))}
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost ui-btn-sm ml-auto h-6 px-1.5 text-[10px] text-rose-300"
                  onClick={() => clearAnimation(animatedList.filter((property) => property !== 'volume'))}
                  title={t('Borra todos los keyframes visuales del clip (el volumen se mantiene)')}
                >
                  {t('Quitar animacion')}
                </button>
              </div>
            </div>
          ) : null}
        </Section>
      ) : null}

      {visual ? (
        <Section title={t('Animacion')} defaultOpen={false}>
          <p className="ui-hint -mt-1">{t('Crea keyframes listos para editar. Entrada al inicio del clip, salida al final y enfasis en el playhead.')}</p>
          {slider({ label: t('Duracion'), value: presetDuration, min: 0.1, max: Math.max(0.2, Math.min(5, duration)), step: 0.05, format: (value) => `${value.toFixed(2)} s`, onChange: setPresetDuration })}
          {PRESET_GROUPS.map((group) => (
            <div key={group.kind}>
              <p className="ui-label mb-1">{group.label}</p>
              <div className="flex flex-wrap gap-1">
                {presetsFor(clip, group.kind).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="ui-btn ui-btn-sm h-6 px-2 text-[11px]"
                    title={preset.duration === 'whole' ? t('Dura todo el clip') : undefined}
                    onClick={() => onUpdate({ keyframes: applyAnimationPreset(clip, preset.id, presetDuration, localTime) })}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Section>
      ) : null}

      {graphProperty ? (
        <Section title={t('Curvas')} defaultOpen={false} hint={t('Ajusta la aceleracion entre keyframes arrastrando los tiradores de la curva.')} badge={<span className="rounded bg-amber-300/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">{animatedList.length}</span>}>
          <label className="flex items-center justify-between gap-2 text-xs">
            <span className="text-zinc-400">{t('Propiedad')}</span>
            <select className="ui-select h-7 w-auto text-xs" value={graphProperty} onChange={(event) => setGraphChoice(event.target.value as KeyframeProperty)} aria-label={t('Propiedad de la curva')} title={t('Propiedad animada que muestra el editor de curvas')}>
              {animatedList.map((property) => (
                <option key={property} value={property}>
                  {propertyInfo(property).label}
                </option>
              ))}
            </select>
          </label>
          <GraphEditor
            clip={clip}
            property={graphProperty}
            localTime={localTime}
            fps={fps}
            onChange={(keyframes) => live({ keyframes })}
            onBegin={onBeginEdit}
            onEnd={onEndEdit}
            onSeek={(time) => onSeek(clip.startTime + time)}
          />
        </Section>
      ) : null}

      {visual && clip.kind !== 'text' && clip.kind !== 'motion' && !adjustmentLayer ? (
        <Section title={t('Recorte')} defaultOpen={false} hint={t('Oculta bordes del clip sin cambiar su tamano. Se puede animar con keyframes.')}>
          {prop('cropLeft', 'Izquierda')}
          {prop('cropRight', 'Derecha')}
          {prop('cropTop', 'Arriba')}
          {prop('cropBottom', 'Abajo')}
          <button
            type="button"
            className="ui-btn ui-btn-ghost ui-btn-sm w-full"
            onClick={() => {
              const keyframes = (['cropLeft', 'cropRight', 'cropTop', 'cropBottom'] as KeyframeProperty[]).reduce((current, property) => clearKeyframes({ ...clip, keyframes: current }, property), clip.keyframes);
              onUpdate({ cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, keyframes });
            }}
            title={t('Vuelve a mostrar el clip completo')}
          >
            {t('Quitar recorte')}
          </button>
        </Section>
      ) : null}

      {visual ? (
        <Section title={t('Mascara')} defaultOpen={false} hint={t('Deja ver solo una zona del clip (rectangulo o elipse) con borde suave. Se puede animar.')}>
          <label className="block">
            <span className="ui-label mb-1.5 block">{t('Forma')}</span>
            <select
              className="ui-select h-8 w-full text-xs"
              aria-label={t('Forma de la mascara')}
              title={t('Muestra solo una zona del clip con forma de rectangulo o elipse')}
              value={clip.mask?.shape ?? ''}
              onChange={(event) => {
                const shape = event.target.value as '' | 'rectangle' | 'ellipse';
                if (!shape) {
                  const keyframes = (['maskX', 'maskY', 'maskWidth', 'maskHeight', 'maskFeather'] as KeyframeProperty[]).reduce((current, property) => clearKeyframes({ ...clip, keyframes: current }, property), clip.keyframes);
                  onUpdate({ mask: undefined, keyframes });
                  return;
                }
                onUpdate({ mask: { ...(clip.mask ?? DEFAULT_MASK), shape } });
              }}
            >
              <option value="">{t('Sin mascara')}</option>
              <option value="rectangle">{t('Rectangulo')}</option>
              <option value="ellipse">{t('Elipse')}</option>
            </select>
          </label>
          {clip.mask ? (
            <>
              {prop('maskX', 'Centro X')}
              {prop('maskY', t('Centro Y'))}
              {prop('maskWidth', 'Ancho')}
              {prop('maskHeight', 'Alto')}
              {prop('maskFeather', t('Suavizado del borde'))}
              <label className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">{t('Invertir (ocultar el interior)')}</span>
                <input type="checkbox" title={t('Muestra lo de afuera de la mascara y oculta lo de adentro')} checked={Boolean(clip.mask.invert)} onChange={(event) => clip.mask && onUpdate({ mask: { ...clip.mask, invert: event.target.checked } })} className="h-3.5 w-3.5 accent-emerald-400" />
              </label>
            </>
          ) : (
            <p className="ui-hint">{t('Una mascara muestra solo una zona del clip. Sus medidas se pueden animar con keyframes.')}</p>
          )}
        </Section>
      ) : null}

      {media ? (
        <>
        <Section title={t('Audio')} hint={t('Volumen, ganancia y normalizacion del sonido del clip.')}>
          {slider({ label: t('Volumen'), value: valueAt(clip, 'volume', localTime), min: 0, max: 2, step: 0.01, format: percent, onChange: (value) => animated('volume', value), keyframe: keyframeToggle('volume') })}
          <label className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">{t('Silenciar clip')}</span>
            <input type="checkbox" title={t('Silencia el audio de este clip sin borrarlo')} checked={clip.muted} onChange={(event) => onUpdate({ muted: event.target.checked })} className="h-3.5 w-3.5 accent-emerald-400" />
          </label>
          <p className="ui-hint">{t('Tambien puedes arrastrar la linea amarilla del clip en la timeline. Alt + clic sobre ella agrega un keyframe de volumen.')}</p>
          {slider({ label: t('Ganancia'), value: audioValue(audio, 'gainDb'), min: -24, max: 24, step: 0.1, format: db, onChange: (value) => setAudio({ gainDb: value }, true) })}
          <div className="grid grid-cols-[1fr_auto] gap-1.5">
            <select className="ui-select h-8 w-full text-xs" aria-label={t('Objetivo de normalizacion')} title={t('Nivel al que se lleva el audio: pico a -1 dB, -14 LUFS (YouTube, Spotify), -16 LUFS (podcasts) o -23 LUFS (television)')} value={normalizeTarget} onChange={(event) => setNormalizeTarget(event.target.value as LoudnessTarget)}>
              {LOUDNESS_TARGETS.map((target) => (
                <option key={target.value} value={target.value}>
                  {target.label}
                </option>
              ))}
            </select>
            <button type="button" className="ui-btn ui-btn-sm h-8" onClick={() => onNormalize?.(normalizeTarget)} disabled={!onNormalize} title={t('Mide el clip (sonoridad BS.1770 o pico) y ajusta la ganancia. Nunca pasa de -1 dB de pico.')}>
              {t('Normalizar')}
            </button>
          </div>
          {onDenoise ? (
            <button type="button" className="ui-btn ui-btn-sm h-8 w-full" onClick={onDenoise} title={t('Quita el ruido de fondo de la voz (ventilador, zumbido, trafico, teclado) con RNNoise, en tu navegador. Crea un audio limpio en su lugar y silencia el original.')}>
              {t('Reducir ruido de la voz')}
            </button>
          ) : null}
          <label className="block">
            <span className="ui-label mb-1.5 block">{t('Curva de los fundidos')}</span>
            <select className="ui-select h-8 w-full text-xs" aria-label={t('Curva de los fundidos')} title={t('Forma en que sube y baja el volumen en los fundidos')} value={audio.fadeCurve ?? 'linear'} onChange={(event) => setAudio({ fadeCurve: event.target.value as AudioFadeCurve })}>
              {FADE_CURVES.map((curve) => (
                <option key={curve.value} value={curve.value} title={curve.hint}>
                  {curve.label}
                </option>
              ))}
            </select>
          </label>
        </Section>

        <Section title={t('Ecualizador y dinamica')} defaultOpen={false} hint={t('Ecualizador de 3 bandas, filtro de ruido, compresor y ducking. Se oyen en la vista previa y se aplican al exportar.')}>
          {slider({ label: t('Graves (200 Hz)'), value: audioValue(audio, 'eqLow'), min: -12, max: 12, step: 0.5, format: db, onChange: (value) => setAudio({ eqLow: value }, true) })}
          {slider({ label: t('Medios (1,5 kHz)'), value: audioValue(audio, 'eqMid'), min: -12, max: 12, step: 0.5, format: db, onChange: (value) => setAudio({ eqMid: value }, true) })}
          {slider({ label: t('Agudos (5 kHz)'), value: audioValue(audio, 'eqHigh'), min: -12, max: 12, step: 0.5, format: db, onChange: (value) => setAudio({ eqHigh: value }, true) })}
          {slider({ label: t('Filtro de ruido (pasa altos)'), value: audioValue(audio, 'highpass'), min: 0, max: 400, step: 10, format: (value) => (value > 0 ? `${Math.round(value)} Hz` : 'Apagado'), onChange: (value) => setAudio({ highpass: value }, true) })}
          <label className="flex items-center justify-between text-xs" title={t('Iguala el volumen bajando los picos fuertes')}>
            <span className="text-zinc-400">{t('Compresor')}</span>
            <input type="checkbox" checked={Boolean(audio.compressor)} onChange={(event) => setAudio({ compressor: event.target.checked })} className="h-3.5 w-3.5 accent-emerald-400" aria-label={t('Compresor')} title={t('Empareja el volumen: baja los picos fuertes para que la voz suene pareja')} />
          </label>
          {audio.compressor ? (
            <>
              {slider({ label: t('Umbral'), value: audioValue(audio, 'compThreshold'), min: -60, max: 0, step: 1, format: (value) => `${Math.round(value)} dB`, onChange: (value) => setAudio({ compThreshold: value }, true) })}
              {slider({ label: t('Proporcion'), value: audioValue(audio, 'compRatio'), min: 1, max: 20, step: 0.5, format: (value) => `${value.toFixed(1)}:1`, onChange: (value) => setAudio({ compRatio: value }, true) })}
            </>
          ) : null}
          <label className="flex items-center justify-between text-xs" title={t('Baja este clip (por ejemplo la musica) mientras otro clip tiene voz o sonido')}>
            <span className="text-zinc-400">{t('Ducking: bajar cuando hay voz')}</span>
            <input type="checkbox" checked={Boolean(audio.duck)} onChange={(event) => setAudio({ duck: event.target.checked })} className="h-3.5 w-3.5 accent-emerald-400" aria-label={t('Ducking')} title={t('Baja este audio automaticamente cuando suena una voz u otro audio en otra pista (ideal para musica de fondo)')} />
          </label>
          {audio.duck ? slider({ label: t('Cuanto baja'), value: audioValue(audio, 'duckAmount'), min: -30, max: -3, step: 1, format: (value) => `${Math.round(value)} dB`, onChange: (value) => setAudio({ duckAmount: value }, true) }) : null}
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm w-full" onClick={() => onUpdate({ audio: undefined })} disabled={!clip.audio} title={t('Quita ganancia, ecualizador, compresor y ducking del clip')}>
            {t('Restablecer audio')}
          </button>
        </Section>
        </>
      ) : null}

      <Section title={t('Tiempo y velocidad')} defaultOpen={false} hint={t('Pista, velocidad, reversa y que parte del archivo original usa el clip.')}>
        <label className="block">
          <span className="ui-label mb-1.5 block">{t('Pista')}</span>
          <select className="ui-select h-8 w-full text-xs" title={t('Pista de la timeline en la que esta el clip')} value={clip.trackId} onChange={(event) => onUpdate({ trackId: event.target.value })}>
            {compatibleTracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.label}
              </option>
            ))}
          </select>
        </label>
        {media ? (
          <>
            {slider({
              label: t('Velocidad'),
              value: speed,
              min: MIN_SPEED,
              max: MAX_SPEED,
              step: 0.05,
              format: (value) => `${value.toFixed(2)}x`,
              onChange: (value) => live({ speed: value }),
            })}
            <div className="flex flex-wrap gap-1">
              {SPEED_PRESETS.map((preset) => (
                <button key={preset} type="button" className="ui-btn ui-btn-sm h-6 px-2 text-[11px]" data-active={speed === preset} onClick={() => onUpdate({ speed: preset })} title={t('Velocidad {preset}x', { preset })}>
                  {preset}x
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">{t('Reproducir en reversa (sin audio)')}</span>
              <input type="checkbox" title={t('Reproduce el clip de atras hacia adelante (el audio se silencia)')} checked={Boolean(clip.reversed)} onChange={onToggleReverse} className="h-3.5 w-3.5 accent-emerald-400" />
            </label>
          </>
        ) : null}
        {slider({
          label: t('Inicio en timeline'),
          value: clip.startTime,
          min: 0,
          max: Math.max(clip.startTime + 30, 60),
          step: 0.01,
          format: (value) => `${value.toFixed(2)} s`,
          onChange: (value) => live({ startTime: value }),
        })}
        {slider({
          label: media ? t('Recorte inicio (fuente)') : t('Recorte inicio'),
          value: clip.trimStart,
          min: 0,
          max: Math.max(0, clip.trimEnd - MIN_CLIP_DURATION * speed),
          step: 0.01,
          format: (value) => `${value.toFixed(2)} s`,
          onChange: (value) => live({ trimStart: value }),
        })}
        {slider({
          label: media ? t('Recorte fin (fuente)') : t('Duracion'),
          value: clip.trimEnd,
          min: clip.trimStart + MIN_CLIP_DURATION * speed,
          max: media ? clip.duration : Math.max(60, clip.trimEnd + 30),
          step: 0.01,
          format: (value) => `${value.toFixed(2)} s`,
          onChange: (value) => live({ trimEnd: value }),
        })}
      </Section>

      {visual ? (
        <Section title={t('Transiciones')} defaultOpen={false}>
          <TransitionEditor label={overlapIn ? t('Con el clip anterior') : t('Entrada')} value={overlapIn ?? clip.transitionIn} maxDuration={Math.max(0.1, duration / 2)} onChange={(value) => onTransition('transitionIn', value)} />
          <TransitionEditor label={overlapOut ? t('Con el clip siguiente') : t('Salida')} value={overlapOut ?? clip.transitionOut} maxDuration={Math.max(0.1, duration / 2)} onChange={(value) => onTransition('transitionOut', value)} />
          <p className="ui-hint">{t('Superpon dos clips en la misma pista para mezclarlos: la zona superpuesta es la transicion. Junto a un corte, elegir una transicion crea esa superposicion.')}</p>
          {slider({ label: t('Fundido de entrada'), value: clip.fadeIn ?? 0, min: 0, max: Math.max(0, duration - MIN_CLIP_DURATION), step: 0.01, format: (value) => `${value.toFixed(2)} s`, onChange: (value) => live({ fadeIn: value }) })}
          {slider({ label: t('Fundido de salida'), value: clip.fadeOut ?? 0, min: 0, max: Math.max(0, duration - MIN_CLIP_DURATION), step: 0.01, format: (value) => `${value.toFixed(2)} s`, onChange: (value) => live({ fadeOut: value }) })}
        </Section>
      ) : media ? (
        <Section title={t('Fundidos')} defaultOpen={false} hint={t('Sube el audio desde silencio al comienzo y lo apaga al final.')}>
          {slider({ label: t('Fundido de entrada'), value: clip.fadeIn ?? 0, min: 0, max: Math.max(0, duration - MIN_CLIP_DURATION), step: 0.01, format: (value) => `${value.toFixed(2)} s`, onChange: (value) => live({ fadeIn: value }) })}
          {slider({ label: t('Fundido de salida'), value: clip.fadeOut ?? 0, min: 0, max: Math.max(0, duration - MIN_CLIP_DURATION), step: 0.01, format: (value) => `${value.toFixed(2)} s`, onChange: (value) => live({ fadeOut: value }) })}
        </Section>
      ) : null}

      {visual ? (
        <Section title={t('Color y efectos')} defaultOpen={false} hint={t('Filtros rapidos y ajustes de brillo, contraste, color y vineta.')}>
          <div className="flex flex-wrap gap-1">
            {FILTER_PRESETS.map((preset) => (
              <button key={preset.value} type="button" className="ui-btn ui-btn-sm h-6 px-2 text-[11px]" data-active={(clip.filter ?? 'none') === preset.value} onClick={() => onUpdate({ filter: preset.value })} title={preset.value === 'none' ? t('Sin filtro') : t('Filtro {label}', { label: preset.label })}>
                {preset.label}
              </button>
            ))}
          </div>
          {slider({ label: t('Brillo'), value: adjustments.brightness ?? 0, min: -1, max: 1, step: 0.01, format: signed, onChange: (value) => setAdjustment('brightness', value) })}
          {slider({ label: t('Contraste'), value: adjustments.contrast ?? 0, min: -1, max: 1, step: 0.01, format: signed, onChange: (value) => setAdjustment('contrast', value) })}
          {slider({ label: t('Saturacion'), value: adjustments.saturation ?? 0, min: -1, max: 1, step: 0.01, format: signed, onChange: (value) => setAdjustment('saturation', value) })}
          {slider({ label: t('Temperatura'), value: adjustments.temperature ?? 0, min: -1, max: 1, step: 0.01, format: signed, onChange: (value) => setAdjustment('temperature', value) })}
          {slider({ label: t('Tono'), value: adjustments.hue ?? 0, min: -180, max: 180, step: 1, format: (value) => `${Math.round(value)}°`, onChange: (value) => setAdjustment('hue', value) })}
          {prop('blur')}
          {slider({ label: t('Vineta'), value: adjustments.vignette ?? 0, min: 0, max: 1, step: 0.01, format: percent, onChange: (value) => setAdjustment('vignette', value) })}
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm w-full" onClick={() => onUpdate({ adjustments: undefined, filter: 'none' })} disabled={!clip.adjustments && (clip.filter ?? 'none') === 'none'} title={t('Quita filtros y ajustes de color del clip')}>
            {t('Restablecer color')}
          </button>
        </Section>
      ) : null}

      {visual ? (
        <Section
          title={t('Efectos')}
          hint={t('Pila de efectos del clip: se aplican de arriba hacia abajo. Puedes desactivarlos, reordenarlos y animar sus parametros con el rombo.')}
          defaultOpen={Boolean(clip.effects?.length) || adjustmentLayer}
          badge={clip.effects?.length ? <span className="rounded bg-violet-400/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">{clip.effects.length}</span> : null}
        >
          <label className="block">
            <span className="ui-label mb-1.5 block">{t('Modo de fusion')}</span>
            <select className="ui-select h-8 w-full text-xs" aria-label={t('Modo de fusion')} title={t('Como se mezcla el clip con lo que hay debajo (multiplicar oscurece, trama aclara, superponer da contraste)')} value={clip.blendMode ?? 'source-over'} onChange={(event) => onUpdate({ blendMode: event.target.value === 'source-over' ? undefined : (event.target.value as BlendMode) })}>
              {BLEND_MODES.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </select>
          </label>
          <EffectsStack
            effects={clip.effects ?? []}
            onChange={(effects, isLive) => (isLive ? live : onUpdate)({ effects: effects.length ? effects : undefined })}
            onBegin={onBeginEdit}
            onEnd={onEndEdit}
            notify={(message) => onNotify?.(message)}
            glAvailable={supportsGlEffects()}
            localTime={localTime}
            ensurePlayheadInside={() => {
              if (!playheadInside) {
                onSeek(clip.startTime);
                return 0;
              }
              return localTime;
            }}
          />
        </Section>
      ) : null}
    </div>
  );
}

const FREEZE_LENGTHS = [1, 2, 3, 5];

/** Holds the frame under the playhead for a chosen time and pushes what follows. */
function FreezeControl({ onFreeze }: { onFreeze: (seconds: number) => void }) {
  const [seconds, setSeconds] = useState(2);
  return (
    <div className="mt-2 flex items-center gap-1.5" role="group" aria-label={t('Congelar cuadro')}>
      <button type="button" title={t('Congelar el cuadro del playhead: inserta una imagen fija y mueve lo que sigue (Shift + F usa 2 s)')} className="ui-btn ui-btn-sm px-2 text-[11px]" onClick={() => onFreeze(seconds)}>
        {t('Congelar cuadro')}
      </button>
      <select value={seconds} onChange={(event) => setSeconds(Number(event.target.value))} title={t('Duracion del cuadro congelado')} aria-label={t('Duracion del cuadro congelado')} className="ui-input h-7 w-auto px-1.5 text-[11px]">
        {FREEZE_LENGTHS.map((value) => (
          <option key={value} value={value}>{value} s</option>
        ))}
      </select>
    </div>
  );
}

const ZOOM_STRENGTHS = [
  { value: 1.4, label: t('Suave') },
  { value: 1.8, label: t('Media') },
  { value: 2.4, label: t('Fuerte') },
];

/** Zooms in where a screen recording changes (clicks, typing) and back out. */
function AutoZoomControl({ onAutoZoom, zoomed }: { onAutoZoom: (strength: number | null) => void; zoomed: boolean }) {
  const [strength, setStrength] = useState(1.8);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t('Zoom automatico')}>
      <button type="button" title={t('Zoom automatico: acerca la imagen donde cambia la pantalla (clics, menus, escritura) y vuelve a la vista completa. Crea keyframes editables de escala y posicion.')} className="ui-btn ui-btn-sm px-2 text-[11px]" onClick={() => onAutoZoom(strength)}>
        {t('Zoom automatico')}
      </button>
      <select value={strength} onChange={(event) => setStrength(Number(event.target.value))} title={t('Intensidad del zoom')} aria-label={t('Intensidad del zoom')} className="ui-input h-7 w-auto px-1.5 text-[11px]">
        {ZOOM_STRENGTHS.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {zoomed ? (
        <button type="button" title={t('Quitar la animacion de escala y posicion del clip')} className="ui-btn ui-btn-ghost ui-btn-sm px-2 text-[11px]" onClick={() => onAutoZoom(null)}>
          {t('Quitar zoom')}
        </button>
      ) : null}
    </div>
  );
}
