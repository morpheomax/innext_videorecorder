import { t } from '../../../i18n';
import { useRef, useState } from 'react';
import {
  arrayParam,
  bytesToBase64,
  colorParam,
  createEffect,
  curveFunction,
  EFFECT_CATEGORY_LABEL,
  EFFECT_DEFINITIONS,
  effectDefinition,
  effectKeyframeAt,
  effectParamAt,
  removeEffectKeyframe,
  setEffectKeyframe,
  numberParam,
  parseCubeLut,
  type EffectCategory,
  type EffectParamDef,
} from '../../../features/editor/model/look/effects';
import { clamp } from '../../../features/editor/model/timeline/timeline-utils';
import type { EffectInstance, EffectParamValue, EffectType } from '../../../features/editor/types';

interface EffectsStackProps {
  effects: EffectInstance[];
  /** `live`: part of a drag already inside a history transaction. */
  onChange: (effects: EffectInstance[], live?: boolean) => void;
  onBegin: () => void;
  onEnd: () => void;
  notify: (message: string) => void;
  /** Pixel effects need WebGL2; shown as a warning when missing. */
  glAvailable: boolean;
  /** Playhead time inside the clip (seconds), for animated params. */
  localTime: number;
  /** Moves the playhead inside the clip before adding a key when it is outside. */
  ensurePlayheadInside: () => number;
}

/** What each effect parameter does, shown on hover (keyed by effect type and parameter). */
const PARAM_HINTS: Record<string, string> = {
  'chromaKey.color': t('Color del fondo que se vuelve transparente (por ejemplo, el verde de la pantalla)'),
  'chromaKey.similarity': t('Cuanto se parece un color al color clave para borrarse. Subelo si quedan restos de fondo'),
  'chromaKey.smoothness': t('Suaviza el borde entre lo que se borra y lo que queda'),
  'chromaKey.spill': t('Quita el tono verde (o del color clave) que rebota sobre la persona'),
  'lut.intensity': t('Mezcla entre la imagen original (0%) y el LUT completo (100%)'),
  'sharpen.amount': t('Cuanto se realzan los bordes. Demasiado agrega halos'),
  'grain.amount': t('Cantidad de grano'),
  'grain.size': t('Tamano de cada grano'),
  'glitch.amount': t('Frecuencia y fuerza de las franjas desplazadas'),
  'glitch.split': t('Separacion de los canales rojo y azul'),
  'pixelate.size': t('Tamano de cada bloque en pixeles'),
  'shadow.color': t('Color de la sombra'),
  'shadow.opacity': t('Que tan oscura es la sombra'),
  'shadow.blur': t('Que tan difusa es la sombra'),
  'shadow.distance': t('Separacion entre la sombra y el contenido'),
  'shadow.angle': t('Direccion hacia la que cae la sombra'),
  'glow.color': t('Color del resplandor'),
  'glow.strength': t('Intensidad del resplandor'),
  'glow.radius': t('Hasta donde llega el resplandor'),
  'stroke.color': t('Color del contorno'),
  'stroke.width': t('Grosor del contorno'),
};

function newEffectId() {
  return `fx-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`;
}

function formatParam(param: EffectParamDef, value: number) {
  switch (param.unit) {
    case 'percent':
      return `${Math.round(value * 100)}%`;
    case 'px':
      return `${value.toFixed(value < 10 ? 1 : 0)} px`;
    case 'deg':
      return `${Math.round(value)}°`;
    default:
      return value.toFixed(2);
  }
}

/** Effect stack editor: add, reorder, toggle, remove and tune effects. */
export function EffectsStack({ effects, onChange, onBegin, onEnd, notify, glAvailable, localTime, ensurePlayheadInside }: EffectsStackProps) {
  const categories = Object.keys(EFFECT_CATEGORY_LABEL) as EffectCategory[];

  const update = (id: string, patch: Partial<EffectInstance>, live = false) => onChange(effects.map((effect) => (effect.id === id ? { ...effect, ...patch } : effect)), live);
  const setParams = (effect: EffectInstance, params: Record<string, EffectParamValue>, live = false) => update(effect.id, { params: { ...effect.params, ...params } }, live);
  /** Slider edit: with keyframes it keys the value at the playhead, otherwise sets the static value. */
  const setNumber = (effect: EffectInstance, key: string, value: number) => {
    if (effect.keyframes?.[key]?.length) {
      onChange(effects.map((entry) => (entry.id === effect.id ? setEffectKeyframe(entry, key, localTime, value) : entry)), true);
    } else {
      setParams(effect, { [key]: value }, true);
    }
  };
  const toggleKey = (effect: EffectInstance, key: string) => {
    const at = ensurePlayheadInside();
    const next = effectKeyframeAt(effect, key, at) ? removeEffectKeyframe(effect, key, at) : setEffectKeyframe(effect, key, at, effectParamAt(effect, key, at));
    onChange(effects.map((entry) => (entry.id === effect.id ? next : entry)));
  };
  const move = (index: number, direction: -1 | 1) => {
    const next = [...effects];
    const [item] = next.splice(index, 1);
    next.splice(index + direction, 0, item);
    onChange(next);
  };

  return (
    <div className="space-y-2" data-testid="effects-stack">
      <select
        className="ui-select h-8 w-full text-xs"
        aria-label={t('Agregar efecto')}
        title={t('Agrega un efecto al final de la pila del clip')}
        value=""
        onChange={(event) => {
          const type = event.target.value as EffectType;
          if (type) {
            onChange([...effects, createEffect(type, newEffectId())]);
          }
        }}
      >
        <option value="">{t('+ Agregar efecto...')}</option>
        {categories.map((category) => (
          <optgroup key={category} label={EFFECT_CATEGORY_LABEL[category]}>
            {EFFECT_DEFINITIONS.filter((definition) => definition.category === category).map((definition) => (
              <option key={definition.type} value={definition.type}>
                {definition.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {!glAvailable && effects.some((effect) => effectDefinition(effect.type).engine === 'gl') ? (
        <p className="rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-1.5 text-[11px] text-amber-100">{t('Este navegador no tiene WebGL2: los efectos de color, croma y distorsion se calculan con el procesador. Se ven igual, pero el preview puede ir mas lento.')}</p>
      ) : null}
      {effects.length === 0 ? <p className="ui-hint">{t('Los efectos se aplican en orden, de arriba hacia abajo. Sombra, resplandor y contorno van al final.')}</p> : null}
      {effects.map((effect, index) => {
        const definition = effectDefinition(effect.type);
        return (
          <div key={effect.id} className={['rounded-md border p-2.5', effect.enabled ? 'border-white/[0.09] bg-white/[0.02]' : 'border-white/[0.05] opacity-60'].join(' ')} aria-label={t('Efecto {label}', { label: definition.label })} role="group">
            <div className="mb-2 flex items-center gap-1.5">
              <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-400" checked={effect.enabled} onChange={(event) => update(effect.id, { enabled: event.target.checked })} aria-label={t('Activar {label}', { label: definition.label })} title={t('Activar o desactivar este efecto sin borrarlo')} />
              <strong className="min-w-0 flex-1 truncate text-xs text-zinc-100" title={definition.hint}>
                {definition.label}
              </strong>
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm h-6 px-1.5 text-[11px]" disabled={index === 0} onClick={() => move(index, -1)} aria-label={t('Subir {label}', { label: definition.label })} title={t('Subir: se aplica antes')}>
                ↑
              </button>
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm h-6 px-1.5 text-[11px]" disabled={index === effects.length - 1} onClick={() => move(index, 1)} aria-label={t('Bajar {label}', { label: definition.label })} title={t('Bajar: se aplica despues')}>
                ↓
              </button>
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm h-6 px-1.5 text-[11px] text-rose-300" onClick={() => onChange(effects.filter((entry) => entry.id !== effect.id))} aria-label={t('Quitar {label}', { label: definition.label })} title={t('Quitar este efecto')}>
                ×
              </button>
            </div>
            <div className="space-y-2">
              {definition.custom === 'lut' ? <LutPicker effect={effect} onLoad={(params) => setParams(effect, params)} notify={notify} /> : null}
              {definition.custom === 'curves' ? <CurvesEditor effect={effect} onChange={(params, live) => setParams(effect, params, live)} onBegin={onBegin} onEnd={onEnd} /> : null}
              {definition.custom === 'wheels' ? <ColorWheels effect={effect} onChange={(params, live) => setParams(effect, params, live)} onBegin={onBegin} onEnd={onEnd} /> : null}
              {definition.params.map((param) =>
                param.type === 'color' ? (
                  <label key={param.key} className="flex items-center justify-between gap-2 text-xs" title={PARAM_HINTS[`${effect.type}.${param.key}`]}>
                    <span className="text-zinc-400">{param.label}</span>
                    <input
                      type="color"
                      value={colorParam(effect, param.key)}
                      onChange={(event) => setParams(effect, { [param.key]: event.target.value })}
                      className="h-7 w-14 cursor-pointer rounded-md border border-white/10 bg-transparent p-0.5"
                      aria-label={`${definition.label}: ${param.label}`}
                    />
                  </label>
                ) : (
                  <label key={param.key} className="block" title={PARAM_HINTS[`${effect.type}.${param.key}`]}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1 text-zinc-400">
                        <KeyToggle
                          label={`${definition.label}: ${param.label}`}
                          active={Boolean(effectKeyframeAt(effect, param.key, localTime))}
                          animated={Boolean(effect.keyframes?.[param.key]?.length)}
                          onToggle={() => toggleKey(effect, param.key)}
                        />
                        {param.label}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-300">{formatParam(param, effectParamAt(effect, param.key, localTime))}</span>
                    </div>
                    <input
                      type="range"
                      min={param.min}
                      max={param.max}
                      step={param.step}
                      value={effectParamAt(effect, param.key, localTime)}
                      onPointerDown={onBegin}
                      onPointerUp={onEnd}
                      onKeyDown={onBegin}
                      onKeyUp={onEnd}
                      onChange={(event) => setNumber(effect, param.key, Number(event.target.value))}
                      className="w-full accent-emerald-400"
                      aria-label={`${definition.label}: ${param.label}`}
                    />
                  </label>
                ),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function KeyToggle({ label, active, animated, onToggle }: { label: string; active: boolean; animated: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.preventDefault();
        onToggle();
      }}
      className={['flex h-4 w-4 items-center justify-center rounded transition-colors', active ? 'text-amber-300' : animated ? 'text-amber-300/50 hover:text-amber-300' : 'text-zinc-600 hover:text-zinc-300'].join(' ')}
      title={active ? t('Quitar keyframe en el playhead') : t('Agregar keyframe en el playhead')}
      aria-label={t('{v0} keyframe de {label}', { v0: active ? 'Quitar' : 'Agregar', label })}
      aria-pressed={active}
    >
      <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" />
      </svg>
    </button>
  );
}

function LutPicker({ effect, onLoad, notify }: { effect: EffectInstance; onLoad: (params: Record<string, EffectParamValue>) => void; notify: (message: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const name = String(effect.params.lutName ?? '');
  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept=".cube"
        className="hidden"
        aria-label={t('Archivo LUT .cube')}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) {
            return;
          }
          try {
            const lut = parseCubeLut(await file.text());
            onLoad({ lutName: lut.title || file.name.replace(/\.cube$/i, ''), lutSize: lut.size, lutData: bytesToBase64(lut.data) });
            notify(t('LUT "{name}" cargado ({size}³).', { name: lut.title || file.name, size: lut.size }));
          } catch (error) {
            notify(error instanceof Error ? error.message : t('No se pudo leer el LUT.'));
          }
        }}
      />
      <button type="button" className="ui-btn ui-btn-sm" onClick={() => inputRef.current?.click()} title={t('Carga un archivo .cube exportado de DaVinci Resolve, Premiere u otra herramienta de color')}>
        {name ? t('Cambiar .cube') : t('Cargar .cube')}
      </button>
      <span className="min-w-0 truncate text-[11px] text-zinc-400" title={name}>
        {name ? `${name} · ${numberParam(effect, 'lutSize')}³` : t('Sin LUT')}
      </span>
    </div>
  );
}

const CURVE_CHANNELS: Array<{ key: string; label: string; color: string }> = [
  { key: 'master', label: t('Maestro'), color: 'rgb(228,228,231)' },
  { key: 'red', label: 'R', color: 'rgb(248,113,113)' },
  { key: 'green', label: 'G', color: 'rgb(74,222,128)' },
  { key: 'blue', label: 'B', color: 'rgb(96,165,250)' },
];

const CURVE_SIZE = 150;
const CURVE_PAD = 8;

function CurvesEditor({ effect, onChange, onBegin, onEnd }: { effect: EffectInstance; onChange: (params: Record<string, EffectParamValue>, live?: boolean) => void; onBegin: () => void; onEnd: () => void }) {
  const [channel, setChannel] = useState('master');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<number | null>(null);
  const offsets = arrayParam(effect, channel);
  const active = CURVE_CHANNELS.find((entry) => entry.key === channel)!;
  const inner = CURVE_SIZE - CURVE_PAD * 2;
  const toX = (value: number) => CURVE_PAD + value * inner;
  const toY = (value: number) => CURVE_PAD + (1 - value) * inner;
  const curve = curveFunction(offsets);
  const path = Array.from({ length: 65 }, (_, index) => `${toX(index / 64).toFixed(1)},${toY(curve(index / 64)).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-1.5">
      <div className="ui-segmented w-full" role="radiogroup" aria-label={t('Canal de la curva')}>
        {CURVE_CHANNELS.map((entry) => (
          <button key={entry.key} type="button" role="radio" aria-checked={channel === entry.key} className="ui-segment flex-1 text-[11px]" data-active={channel === entry.key} onClick={() => setChannel(entry.key)} title={entry.key === 'master' ? t('Curva de luminosidad (todos los canales)') : t('Curva del canal {v0}', { v0: entry.key === 'red' ? 'rojo' : entry.key === 'green' ? 'verde' : 'azul' })}>
            {entry.label}
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CURVE_SIZE} ${CURVE_SIZE}`}
          className="block aspect-square w-full max-w-[240px] touch-none rounded-md border border-white/[0.07] bg-black/30"
          role="img"
          aria-label={t('Curva {label}', { label: active.label })}
          onPointerMove={(event) => {
            if (dragRef.current === null) {
              return;
            }
            const rect = svgRef.current!.getBoundingClientRect();
            const y = 1 - (((event.clientY - rect.top) / rect.height) * CURVE_SIZE - CURVE_PAD) / inner;
            const point = dragRef.current;
            const next = [...offsets];
            next[point] = Math.round(clamp(y - (point + 1) * 0.25, -0.25 - point * 0.25, 0.75 - point * 0.25) * 1000) / 1000;
            onChange({ [channel]: next }, true);
          }}
          onPointerUp={() => {
            if (dragRef.current !== null) {
              dragRef.current = null;
              onEnd();
            }
          }}
        >
          {[0.25, 0.5, 0.75].map((value) => (
            <g key={value} stroke="rgba(255,255,255,0.06)">
              <line x1={toX(value)} x2={toX(value)} y1={toY(0)} y2={toY(1)} />
              <line x1={toX(0)} x2={toX(1)} y1={toY(value)} y2={toY(value)} />
            </g>
          ))}
          <line x1={toX(0)} y1={toY(0)} x2={toX(1)} y2={toY(1)} stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
          <polyline points={path} fill="none" stroke={active.color} strokeWidth="2" />
          {[0, 1, 2].map((point) => (
            <circle
              key={point}
              cx={toX((point + 1) * 0.25)}
              cy={toY(clamp((point + 1) * 0.25 + offsets[point], 0, 1))}
              r={5}
              fill={active.color}
              stroke="rgba(0,0,0,0.6)"
              className="cursor-ns-resize"
              role="button"
              aria-label={`${['Sombras', 'Medios', 'Luces'][point]} ${active.label}`}
              onPointerDown={(event) => {
                (event.currentTarget.ownerSVGElement ?? event.currentTarget).setPointerCapture(event.pointerId);
                dragRef.current = point;
                onBegin();
              }}
              onDoubleClick={() => {
                const next = [...offsets];
                next[point] = 0;
                onChange({ [channel]: next });
              }}
            />
          ))}
        </svg>
        <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
          <p>{t('Arrastra sombras, medios y luces. Doble clic restablece un punto.')}</p>
          <button type="button" className="ui-btn ui-btn-sm shrink-0" onClick={() => onChange({ [channel]: [0, 0, 0] })} title={t('Vuelve esta curva a una linea recta')}>
            {t('Restablecer')}
          </button>
        </div>
      </div>
    </div>
  );
}

const WHEELS: Array<{ key: string; label: string }> = [
  { key: 'lift', label: t('Lift (sombras)') },
  { key: 'gamma', label: t('Gamma (medios)') },
  { key: 'gain', label: t('Gain (luces)') },
];

function ColorWheels({ effect, onChange, onBegin, onEnd }: { effect: EffectInstance; onChange: (params: Record<string, EffectParamValue>, live?: boolean) => void; onBegin: () => void; onEnd: () => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {WHEELS.map((wheel) => (
        <WheelPad key={wheel.key} label={wheel.label} value={arrayParam(effect, wheel.key)} onChange={(value, live) => onChange({ [wheel.key]: value }, live)} onBegin={onBegin} onEnd={onEnd} />
      ))}
    </div>
  );
}

const WHEEL_SIZE = 72;

function WheelPad({ label, value, onChange, onBegin, onEnd }: { label: string; value: number[]; onChange: (value: number[], live?: boolean) => void; onBegin: () => void; onEnd: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const [x, y, luminance] = value;
  const radius = WHEEL_SIZE / 2;

  const pick = (event: React.PointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    let px = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    let py = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
    const length = Math.hypot(px, py);
    if (length > 1) {
      px /= length;
      py /= length;
    }
    onChange([Math.round(px * 1000) / 1000, Math.round(py * 1000) / 1000, luminance], true);
  };

  return (
    <div className="min-w-0 space-y-1 text-center">
      <div
        ref={ref}
        className="relative mx-auto touch-none rounded-full border border-white/15"
        style={{ width: WHEEL_SIZE, height: WHEEL_SIZE, background: 'radial-gradient(circle, rgba(128,128,128,1) 0%, rgba(128,128,128,0) 70%), conic-gradient(from 90deg, #ff4040, #ff40ff, #4040ff, #40ffff, #40ff40, #ffff40, #ff4040)' }}
        role="slider"
        aria-label={label}
        aria-valuetext={`${Math.round(Math.hypot(x, y) * 100)}%`}
        tabIndex={0}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragging.current = true;
          onBegin();
          pick(event);
        }}
        onPointerMove={(event) => dragging.current && pick(event)}
        onPointerUp={() => {
          if (dragging.current) {
            dragging.current = false;
            onEnd();
          }
        }}
        onDoubleClick={() => onChange([0, 0, luminance])}
        title={t('Arrastra el punto hacia un color para tenir esta zona. Doble clic para centrar.')}
      >
        <span className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/40 shadow" style={{ left: radius + x * radius, top: radius - y * radius }} />
      </div>
      <p className="truncate text-[10px] text-zinc-400" title={label}>
        {label}
      </p>
      <input
        type="range"
        min={-1}
        max={1}
        step={0.01}
        value={luminance}
        onPointerDown={onBegin}
        onPointerUp={onEnd}
        onChange={(event) => onChange([x, y, Number(event.target.value)], true)}
        onDoubleClick={() => onChange([x, y, 0])}
        title={t('Brillo de esta zona. Doble clic para restablecer')}
        className="w-full accent-emerald-400"
        aria-label={`${label}: brillo`}
      />
    </div>
  );
}
