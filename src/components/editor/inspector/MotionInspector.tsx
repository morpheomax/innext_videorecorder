import { t } from '../../../i18n';
/**
 * Inspector sections of the motion engine: kinetic text (text clips and motion text elements)
 * and the elements of a motion graphics clip.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { ELEMENT_ANIMATIONS, ELEMENT_LOOPS, hasTextAnimation, TEXT_ANIMATION_PRESETS, TEXT_ANIMATION_STYLES, TEXT_HIGHLIGHT_MODES, TEXT_LOOP_PRESETS } from '../../../features/editor/model/motion/motion';
import { motionTemplate } from '../../../features/editor/model/motion/motion-templates';
import { SCENE3D_LIGHT_LABELS, SCENE3D_LIGHTS, SCENE3D_STYLES, SCENE3D_WORLDS, type Scene3D, type Scene3DFace } from '../../../features/editor/model/motion/scene3d';
import type { EditorClip, MotionElement, MotionElementAnimation, MotionElementLoop, PresenterPose, TextAnimation, TextAnimationPreset, TextAnimationUnit, TextHighlightMode, TextLoopPreset } from '../../../features/editor/types';
import { Icon } from '../../ui/Icon';
import { ClipPreviewCanvas } from './MotionPreview';
import { ICON_NAMES } from '../../../features/editor/model/motion/icons';

function Panel({ title, hint, children, defaultOpen = true }: { title: string; hint?: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group rounded-lg border border-white/[0.07] bg-white/[0.02]">
      <summary title={hint ? `${title}: ${hint}` : t('Mostrar u ocultar {v0}', { v0: title.toLowerCase() })} className="flex cursor-pointer select-none list-none items-center justify-between gap-2 px-3 py-2.5 text-[12px] font-semibold text-zinc-200 [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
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

function SelectField<T extends string>({ label, value, options, onChange, title }: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; title: string }) {
  return (
    <label className="block">
      <span className="ui-label mb-1.5 block">{label}</span>
      <select className="ui-select h-8 w-full text-xs" title={title} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function NumberField({ label, value, onChange, title, step = 0.05, min = 0, max }: { label: string; value: number | undefined; onChange: (value: number | undefined) => void; title: string; step?: number; min?: number; max?: number }) {
  return (
    <label className="block">
      <span className="ui-label mb-1.5 block">{label}</span>
      <input
        type="number"
        className="ui-input h-8 w-full text-xs"
        title={title}
        value={value ?? ''}
        step={step}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value === '' ? undefined : Number(event.target.value))}
      />
    </label>
  );
}

/** Hex for a color input; keeps the alpha of rgba colors when writing back. */
function colorToHex(color: string | undefined, fallback = '#ffffff') {
  if (!color) {
    return fallback;
  }
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    return color;
  }
  if (/^#[0-9a-f]{3}$/i.test(color)) {
    return `#${color.slice(1).split('').map((digit) => digit + digit).join('')}`;
  }
  const rgb = color.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgb) {
    return `#${rgb.slice(1, 4).map((value) => Number(value).toString(16).padStart(2, '0')).join('')}`;
  }
  return fallback;
}

function withAlphaOf(original: string | undefined, hex: string) {
  const alpha = original?.match(/rgba\([^)]*,\s*([\d.]+)\s*\)/i)?.[1];
  if (!alpha) {
    return hex;
  }
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function ColorField({ label, value, onChange, title, fallback }: { label: string; value: string | undefined; onChange: (value: string) => void; title: string; fallback?: string }) {
  return (
    <label className="block">
      <span className="ui-label mb-1.5 block">{label}</span>
      <input type="color" title={title} value={colorToHex(value, fallback)} onChange={(event) => onChange(withAlphaOf(value, event.target.value))} className="h-8 w-full cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5" />
    </label>
  );
}

// ----- kinetic text -----

function styleSampleClip(text: string, animation: TextAnimation): EditorClip {
  return {
    id: 'style-preview',
    name: 'preview',
    kind: 'text',
    trackId: 'overlay-1',
    startTime: 0,
    trimStart: 0,
    trimEnd: 2.6,
    duration: 2.6,
    volume: 1,
    muted: false,
    text,
    fontSize: 110,
    color: '#ffffff',
    background: 'transparent',
    x: 0.5,
    y: 0.5,
    textStyle: { fontWeight: 800, box: false, maxWidth: 0.9 },
    textAnimation: animation,
  };
}

/** Kinetic text editor: style gallery (plays on hover) and fine controls. */
export function TextAnimationEditor({ animation, onChange, format, sample }: { animation: TextAnimation | undefined; onChange: (animation: TextAnimation | undefined) => void; format: StudioFormat; sample: string }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const text = (sample.split('\n')[0] || 'Texto animado').slice(0, 22);
  const styles = useMemo(() => TEXT_ANIMATION_STYLES.map((style) => ({ style, clip: styleSampleClip(text, style.animation) })), [text]);
  const active = hasTextAnimation(animation) ? animation : null;
  const previewWidth = format === '9:16' ? 64 : format === '4:5' ? 70 : format === '1:1' ? 78 : 96;
  const set = (patch: Partial<TextAnimation>) => {
    const next = { ...(active ?? { unit: 'word' as const }), ...patch };
    onChange(hasTextAnimation(next) ? next : undefined);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1.5">
        {styles.map(({ style, clip }) => {
          const selected = active !== null && JSON.stringify(active) === JSON.stringify(style.animation);
          return (
            <button
              key={style.id}
              type="button"
              className={['flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors', selected ? 'border-emerald-400/60 bg-emerald-400/[0.08]' : 'border-white/[0.07] bg-white/[0.02] hover:border-emerald-400/40'].join(' ')}
              onMouseEnter={() => setHovered(style.id)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(style.id)}
              onBlur={() => setHovered(null)}
              onClick={() => onChange({ ...style.animation })}
              title={t('{label}: {hint}. Pasa el mouse para verla.', { label: style.label, hint: style.hint })}
            >
              <ClipPreviewCanvas clip={clip} format={format} playing={hovered === style.id} width={previewWidth} className="rounded" />
              <span className="text-[10px] leading-tight text-zinc-300">{style.label}</span>
            </button>
          );
        })}
      </div>
      {active ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <SelectField<TextAnimationPreset> label={t('Entrada')} value={active.in ?? 'none'} options={TEXT_ANIMATION_PRESETS} onChange={(value) => set({ in: value })} title={t('Como aparece cada letra, palabra o linea')} />
            <SelectField<TextAnimationPreset> label={t('Salida')} value={active.out ?? 'none'} options={TEXT_ANIMATION_PRESETS} onChange={(value) => set({ out: value })} title={t('Como se va cada unidad al final del clip')} />
            <SelectField<TextAnimationUnit>
              label={t('Animar por')}
              value={active.unit ?? 'word'}
              options={[
                { value: 'letter', label: t('Letra') },
                { value: 'word', label: t('Palabra') },
                { value: 'line', label: t('Linea') },
              ]}
              onChange={(value) => set({ unit: value })}
              title={t('Que se anima por separado')}
            />
            <SelectField<TextLoopPreset> label={t('Movimiento')} value={active.loop ?? 'none'} options={TEXT_LOOP_PRESETS} onChange={(value) => set({ loop: value })} title={t('Movimiento continuo mientras el texto esta en pantalla')} />
            <NumberField label={t('Retraso (s)')} value={active.stagger} onChange={(value) => set({ stagger: value })} title={t('Segundos entre una unidad y la siguiente')} step={0.01} max={2} />
            <NumberField label={t('Duracion (s)')} value={active.duration} onChange={(value) => set({ duration: value })} title={t('Segundos que tarda cada unidad en entrar o salir')} step={0.05} max={5} />
          </div>
          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <SelectField<TextHighlightMode> label={t('Resaltar palabra')} value={active.highlight ?? 'none'} options={TEXT_HIGHLIGHT_MODES} onChange={(value) => set({ highlight: value })} title={t('Marca la palabra que se esta diciendo, estilo karaoke. Las palabras se reparten a lo largo del clip segun su largo.')} />
            {active.highlight && active.highlight !== 'none' ? (
              <input type="color" title={t('Color del resaltado')} aria-label={t('Color del resaltado')} value={colorToHex(active.highlightColor, '#facc15')} onChange={(event) => set({ highlightColor: event.target.value })} className="h-8 w-10 cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5" />
            ) : null}
          </div>
          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <label className="block text-[11px] text-zinc-400" title={t('Palabras que quedan marcadas en una caja de color mientras el texto esta en pantalla. Separalas con comas; no importan mayusculas ni tildes.')}>
              {t('Palabras clave')}
              <input
                type="text"
                className="ui-input mt-1 h-8 w-full text-xs"
                placeholder="ej: gratis, 3 pasos"
                title={t('Palabras que quedan marcadas en una caja de color. Separalas con comas')}
                defaultValue={(active.keywords ?? []).join(', ')}
                key={(active.keywords ?? []).join(',')}
                onBlur={(event) => {
                  const words = event.target.value.split(',').map((word) => word.trim()).filter(Boolean);
                  set({ keywords: words.length ? words : undefined });
                }}
              />
            </label>
            {active.keywords?.length ? (
              <input type="color" title={t('Color de la caja de las palabras clave')} aria-label={t('Color de las palabras clave')} value={colorToHex(active.keywordColor, '#facc15')} onChange={(event) => set({ keywordColor: event.target.value })} className="h-8 w-10 cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5" />
            ) : null}
          </div>
          <button type="button" className="ui-btn ui-btn-sm w-full" onClick={() => onChange(undefined)} title={t('Quita la animacion por letra o palabra (el texto queda fijo)')}>
            {t('Quitar animacion')}
          </button>
        </>
      ) : (
        <p className="ui-hint">{t('Elige un estilo: cada letra, palabra o linea se anima por separado. Funciona en la vista previa y al exportar.')}</p>
      )}
    </div>
  );
}

export function TextAnimationSection({ clip, onUpdate, format }: { clip: EditorClip; onUpdate: (patch: Partial<EditorClip>) => void; format: StudioFormat }) {
  return (
    <Panel title={t('Texto animado')} hint={t('Anima el texto letra por letra, palabra por palabra o por lineas, con resaltado tipo karaoke para subtitulos de reels.')}>
      <TextAnimationEditor animation={clip.textAnimation} onChange={(textAnimation) => onUpdate({ textAnimation })} format={format} sample={clip.text ?? ''} />
    </Panel>
  );
}

// ----- motion scene -----

const ELEMENT_LABELS: Record<MotionElement['type'], string> = {
  rect: 'Rectangulo',
  ellipse: 'Circulo',
  text: t('Texto'),
  counter: 'Contador',
  progress: t('Barra de progreso'),
  lottie: 'Sticker animado',
  icon: 'Icono',
  character: 'Presentador',
};

const PRESENTER_POSES: Array<{ value: PresenterPose; label: string }> = [
  { value: 'talk', label: t('Habla') },
  { value: 'point', label: t('Senala') },
  { value: 'wave', label: t('Saluda') },
  { value: 'think', label: t('Piensa') },
  { value: 'celebrate', label: t('Celebra') },
  { value: 'idle', label: t('Quieto') },
];

const PRESENTER_FACES: Array<{ value: Scene3DFace; label: string }> = [
  { value: 'happy', label: t('Feliz') },
  { value: 'laugh', label: t('Rie') },
  { value: 'surprised', label: t('Sorprendido') },
  { value: 'thinking', label: t('Pensando') },
  { value: 'smug', label: t('Confiado') },
  { value: 'worried', label: t('Preocupado') },
  { value: 'neutral', label: t('Neutral') },
];

function elementTitle(element: MotionElement) {
  const label = ELEMENT_LABELS[element.type];
  if (element.type === 'text' && element.text) {
    return `${label}: ${element.text.split('\n')[0].slice(0, 22)}`;
  }
  if (element.type === 'counter') {
    return `${label}: ${element.prefix ?? ''}${element.to ?? 100}${element.suffix ?? ''}`;
  }
  if (element.type === 'icon' && element.icon) {
    return `${label}: ${element.icon}`;
  }
  if (element.type === 'lottie' && element.lottie?.emoji) {
    return `${label}: ${String.fromCodePoint(...element.lottie.emoji.split('_').map((hex) => parseInt(hex, 16)))}`;
  }
  return label;
}

function ElementEditor({ element, onChange, onRemove, onBeginEdit, onEndEdit, format }: { element: MotionElement; onChange: (patch: Partial<MotionElement>, live?: boolean) => void; onRemove: () => void; onBeginEdit: () => void; onEndEdit: () => void; format: StudioFormat }) {
  const textual = element.type === 'text' || element.type === 'counter';
  return (
    <details className="group rounded-md border border-white/[0.06] bg-slate-950/30">
      <summary className="flex cursor-pointer select-none list-none items-center justify-between gap-2 px-2.5 py-2 text-xs text-zinc-200 [&::-webkit-details-marker]:hidden" title={t('Mostrar u ocultar las opciones de este elemento')}>
        <span className="truncate">{elementTitle(element)}</span>
        <span className="text-zinc-500 transition-transform group-open:rotate-90" aria-hidden="true">
          ›
        </span>
      </summary>
      <div className="space-y-2.5 border-t border-white/[0.05] px-2.5 py-2.5">
        {element.type === 'text' ? (
          <label className="block">
            <span className="ui-label mb-1.5 block">{t('Texto')}</span>
            <textarea value={element.text ?? ''} rows={2} className="ui-input min-h-[52px] w-full resize-y py-2 text-sm" onFocus={onBeginEdit} onBlur={onEndEdit} onChange={(event) => onChange({ text: event.target.value }, true)} title={t('Texto de este elemento')} />
          </label>
        ) : null}
        {element.type === 'counter' ? (
          <div className="grid grid-cols-2 gap-2">
            <NumberField label={t('Desde')} value={element.from ?? 0} onChange={(value) => onChange({ from: value ?? 0 })} title={t('Numero inicial del contador')} step={1} min={-1e9} />
            <NumberField label={t('Hasta')} value={element.to ?? 100} onChange={(value) => onChange({ to: value ?? 0 })} title={t('Numero final del contador')} step={1} min={-1e9} />
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Antes')}</span>
              <input className="ui-input h-8 w-full text-xs" value={element.prefix ?? ''} onChange={(event) => onChange({ prefix: event.target.value })} title={t('Texto antes del numero, por ejemplo $ o +')} />
            </label>
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Despues')}</span>
              <input className="ui-input h-8 w-full text-xs" value={element.suffix ?? ''} onChange={(event) => onChange({ suffix: event.target.value })} title={t('Texto despues del numero, por ejemplo % o k')} />
            </label>
          </div>
        ) : null}
        {element.type === 'icon' ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="ui-label mb-1.5 block">{t('Icono')}</span>
              <select className="ui-input h-8 w-full text-xs" value={element.icon ?? ''} onChange={(event) => onChange({ icon: event.target.value })} title={t('Icono que se dibuja (Lucide, licencia ISC)')}>
                {ICON_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <NumberField label={t('Grosor')} value={element.strokeWidth ?? 2} onChange={(strokeWidth) => onChange({ strokeWidth: strokeWidth ?? 2 })} title={t('Grosor de la linea del icono')} step={0.2} min={0.5} max={6} />
          </div>
        ) : null}
        {element.type === 'character' ? (
          <div className="grid grid-cols-2 gap-2">
            <SelectField<PresenterPose> label={t('Pose')} value={element.pose ?? 'talk'} options={PRESENTER_POSES} onChange={(pose) => onChange({ pose })} title={t('Que hace el presentador: habla (mueve la boca), senala el contenido, saluda, piensa o celebra')} />
            <SelectField<Scene3DFace> label={t('Cara')} value={element.face ?? (element.pose === 'celebrate' ? 'laugh' : element.pose === 'think' ? 'thinking' : 'happy')} options={PRESENTER_FACES} onChange={(face) => onChange({ face })} title={t('Expresion del presentador')} />
            <label className="flex items-center gap-2 text-[11px] text-zinc-300" title={t('Espeja al presentador para que mire y senale hacia la izquierda')}>
              <input type="checkbox" checked={element.flip === true} onChange={(event) => onChange({ flip: event.target.checked })} title={t('Mirar hacia la izquierda')} />
              {t('Mirar a la izquierda')}
            </label>
            <label className="flex items-center gap-2 text-[11px] text-zinc-300" title={t('Color de la polera del presentador')}>
              <input type="color" value={colorToHex(element.character?.color, '#3b82f6')} onChange={(event) => onChange({ character: { ...element.character, color: event.target.value } })} className="h-7 w-9 cursor-pointer rounded border border-white/10 bg-transparent p-0.5" title={t('Color de la polera')} aria-label={t('Color de la polera')} />
              {t('Polera')}
            </label>
          </div>
        ) : null}
        {element.type === 'lottie' ? (
          <div className="grid grid-cols-2 gap-2">
            <NumberField label={t('Velocidad')} value={element.speed ?? 1} onChange={(speed) => onChange({ speed: speed ?? 1 })} title={t('Velocidad de la animacion (1 = normal)')} step={0.1} min={0.1} max={4} />
            <label className="flex items-end gap-2 pb-1.5 text-xs text-zinc-300" title={t('Repite la animacion mientras se ve; desactivado, se detiene en su ultimo cuadro')}>
              <input type="checkbox" checked={element.repeat !== false} onChange={(event) => onChange({ repeat: event.target.checked })} />
              {t('Repetir')}
            </label>
            {element.lottie?.credit ? <p className="ui-hint col-span-2">{element.lottie.credit}</p> : null}
          </div>
        ) : null}
        <div className={element.type === 'lottie' ? 'hidden' : 'grid grid-cols-2 gap-2'}>
          <ColorField label={textual ? t('Color del texto') : t('Color')} value={element.color} onChange={(color) => onChange({ color })} title={t('Color del elemento')} />
          {element.strokeWidth && element.type !== 'icon' ? <ColorField label={t('Borde')} value={element.strokeColor} onChange={(strokeColor) => onChange({ strokeColor })} title={t('Color del borde')} /> : null}
          {element.type === 'progress' ? <ColorField label={t('Fondo')} value={element.trackColor} onChange={(trackColor) => onChange({ trackColor })} title={t('Color de la parte vacia de la barra')} /> : null}
          {textual ? <NumberField label={t('Tamano (px)')} value={element.fontSize} onChange={(fontSize) => onChange({ fontSize: fontSize ?? 48 })} title={t('Tamano de la letra')} step={1} min={4} max={400} /> : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <SelectField<MotionElementAnimation> label={t('Entrada')} value={element.in ?? 'none'} options={ELEMENT_ANIMATIONS} onChange={(value) => onChange({ in: value })} title={t('Como aparece el elemento')} />
          <SelectField<MotionElementAnimation> label={t('Salida')} value={element.out ?? 'none'} options={ELEMENT_ANIMATIONS} onChange={(value) => onChange({ out: value })} title={t('Como se va el elemento')} />
          <NumberField label={t('Aparece (s)')} value={element.start} onChange={(start) => onChange({ start })} title={t('Segundos desde el inicio del clip en que aparece')} step={0.05} />
          <NumberField label={t('Se va (s)')} value={element.end} onChange={(end) => onChange({ end })} title={t('Segundos desde el inicio del clip en que se va (vacio = al final)')} step={0.05} />
          <SelectField<MotionElementLoop> label={t('Movimiento')} value={element.loop ?? 'none'} options={ELEMENT_LOOPS} onChange={(value) => onChange({ loop: value })} title={t('Movimiento continuo mientras se ve')} />
          <NumberField label={t('Animacion (s)')} value={element.animDuration} onChange={(animDuration) => onChange({ animDuration })} title={t('Segundos que dura la entrada y la salida')} step={0.05} max={10} />
        </div>
        {element.type === 'text' ? (
          <details className="rounded-md border border-white/[0.05] px-2 py-1.5">
            <summary className="cursor-pointer text-[11px] text-zinc-400" title={t('Animar este texto letra por letra o palabra por palabra')}>{t('Texto animado')}</summary>
            <div className="pt-2">
              <TextAnimationEditor animation={element.textAnimation} onChange={(textAnimation) => onChange({ textAnimation })} format={format} sample={element.text ?? ''} />
            </div>
          </details>
        ) : null}
        <button type="button" className="ui-btn ui-btn-sm w-full text-rose-300" onClick={onRemove} title={t('Quita este elemento del grafico')}>
          <Icon name="trash" />
          {t('Quitar elemento')}
        </button>
      </div>
    </details>
  );
}

/** World, light and look of a 3D scene. Characters and shots are edited by the AI (update_story_scene). */
function Scene3DFields({ world, onChange }: { world: Scene3D; onChange: (patch: Partial<Scene3D>) => void }) {
  return (
    <div className="space-y-2 rounded-md border border-sky-400/20 bg-sky-400/[0.04] p-2">
      <p className="text-[12px] font-medium text-zinc-100">{t('Escena 3D')}</p>
      <div className="grid grid-cols-2 gap-2">
        <SelectField label={t('Mundo')} value={world.world} options={SCENE3D_WORLDS} onChange={(value) => onChange({ world: value })} title={t('Donde ocurre la escena')} />
        <SelectField label={t('Luz')} value={world.light} options={SCENE3D_LIGHTS.map((value) => ({ value, label: SCENE3D_LIGHT_LABELS[value] }))} onChange={(value) => onChange({ light: value })} title={t('Hora del dia: cambia el cielo, el sol y las sombras')} />
      </div>
      <SelectField label={t('Estilo')} value={world.style ?? 'toon'} options={SCENE3D_STYLES} onChange={(value) => onChange({ style: value === 'toon' ? undefined : value })} title={t('Cambia el aspecto de toda la escena: caricatura, pixeles 8-bit o blanco y negro')} />
      <p className="ui-hint">{t('Personajes, objetos y tomas de camara: pideselos a la IA (panel IA).')}</p>
    </div>
  );
}

export function MotionSceneSection({ clip, onUpdate, onBeginEdit, onEndEdit, format }: { clip: EditorClip; onUpdate: (patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) => void; onBeginEdit: () => void; onEndEdit: () => void; format: StudioFormat }) {
  const scene = clip.motion ?? { elements: [] };
  const template = scene.template ? motionTemplate(scene.template) : null;
  const update = (elements: MotionElement[], live = false) => onUpdate({ motion: { ...scene, elements } }, live ? { commitHistory: false } : undefined);
  return (
    <Panel title={t('Motion graphics')} hint={t('Cada elemento tiene su texto, color y animacion. Para mover o escalar todo el grafico, arrastralo en la vista previa o usa Transformar.')}>
      {template ? <p className="text-xs text-zinc-400">{t('Plantilla:')} {template.label}</p> : null}
      {scene.scene3d ? <Scene3DFields world={scene.scene3d} onChange={(patch) => onUpdate({ motion: { ...scene, scene3d: { ...scene.scene3d!, ...patch } } })} /> : null}
      {scene.elements.length === 0 && !scene.scene3d ? <p className="ui-hint">{t('Este grafico no tiene elementos.')}</p> : null}
      <div className="space-y-1.5">
        {scene.elements.map((element) => (
          <ElementEditor
            key={element.id}
            element={element}
            format={format}
            onBeginEdit={onBeginEdit}
            onEndEdit={onEndEdit}
            onChange={(patch, live) => update(scene.elements.map((entry) => (entry.id === element.id ? { ...entry, ...patch } : entry)), live)}
            onRemove={() => update(scene.elements.filter((entry) => entry.id !== element.id))}
          />
        ))}
      </div>
    </Panel>
  );
}
