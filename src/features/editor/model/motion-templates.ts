/**
 * Motion graphics templates: titles, lower thirds, counters, calls to action... Each one builds
 * ordinary motion elements for the project's format, so the result can be edited afterwards
 * (texts, colors, timing) in the inspector or by an agent.
 */
import { sampleScene3D, type Scene3D } from './scene3d';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import type { EditorClip, MotionElement } from '../types';
import { formatDimensions } from './format';

export interface MotionTemplateParams {
  title?: string;
  subtitle?: string;
  /** List items (steps template). */
  items?: string[];
  /** Target number (counter template). */
  value?: number;
  prefix?: string;
  suffix?: string;
  accentColor?: string;
  textColor?: string;
}

interface BuildContext {
  /** Base frame size in pixels. */
  width: number;
  height: number;
  /** Shorter side: sizes scale with it so templates look alike in every format. */
  m: number;
  portrait: boolean;
  /** Pixels to frame fractions. */
  fx: (px: number) => number;
  fy: (px: number) => number;
}

export interface MotionTemplate {
  id: string;
  label: string;
  hint: string;
  /** Default length in seconds. */
  duration: number;
  defaults: MotionTemplateParams;
  build: (params: Required<Pick<MotionTemplateParams, 'accentColor' | 'textColor'>> & MotionTemplateParams, context: BuildContext) => MotionElement[];
}

const ACCENT = '#34d399';
const INK = '#ffffff';
const FONT = 'Inter, system-ui, sans-serif';
const DISPLAY = '"Arial Black", Inter, system-ui, sans-serif';

export const MOTION_TEMPLATES: MotionTemplate[] = [
  {
    id: 'title-card',
    label: 'Titulo animado',
    hint: 'Titulo palabra por palabra con subrayado',
    duration: 4,
    defaults: { title: 'Tu titulo aqui', subtitle: 'Un subtitulo corto' },
    build: (p, c) => {
      const size = Math.round(c.m * (c.portrait ? 0.11 : 0.13));
      return [
        { id: 'title', type: 'text', x: 0.5, y: 0.45, width: 0.86, height: c.fy(size * 1.3), text: p.title, fontSize: size, fontWeight: 800, fontFamily: FONT, color: p.textColor, shadow: true, textAnimation: { in: 'pop', out: 'fade', unit: 'word', stagger: 0.12, duration: 0.4 } },
        { id: 'bar', type: 'rect', x: 0.5, y: 0.45 + c.fy(size * 0.95), width: c.portrait ? 0.4 : 0.22, height: c.fy(Math.max(4, size * 0.09)), color: p.accentColor, radius: 4, start: 0.45, in: 'wipe-right', out: 'wipe-left', animDuration: 0.45 },
        { id: 'subtitle', type: 'text', x: 0.5, y: 0.45 + c.fy(size * 1.6), width: 0.8, height: c.fy(size * 0.6), text: p.subtitle, fontSize: Math.round(size * 0.42), fontWeight: 500, fontFamily: FONT, color: p.textColor, opacity: 0.85, start: 0.7, in: 'rise', out: 'fade', animDuration: 0.5 },
      ];
    },
  },
  {
    id: 'lower-third',
    label: 'Tercio inferior',
    hint: 'Nombre y cargo con barra de color',
    duration: 5,
    defaults: { title: 'Nombre Apellido', subtitle: 'Cargo o descripcion' },
    build: (p, c) => {
      const size = Math.round(c.m * (c.portrait ? 0.052 : 0.06));
      const plateW = c.portrait ? 0.8 : 0.4;
      const plateH = c.fy(size * 2.9);
      const left = c.portrait ? 0.08 : 0.06;
      const y = c.portrait ? 0.7 : 0.8;
      const textX = left + c.fx(size * 0.9);
      const textW = plateW - c.fx(size * 1.4);
      return [
        { id: 'plate', type: 'rect', x: left + plateW / 2, y, width: plateW, height: plateH, color: 'rgba(9, 12, 18, 0.86)', radius: 6, start: 0.1, in: 'wipe-right', out: 'wipe-left', animDuration: 0.5 },
        { id: 'accent', type: 'rect', x: left + c.fx(4), y, width: c.fx(8), height: plateH, color: p.accentColor, radius: 3, in: 'wipe-up', out: 'wipe-down', animDuration: 0.35 },
        { id: 'title', type: 'text', x: textX + textW / 2, y: y - c.fy(size * 0.55), width: textW, height: c.fy(size * 1.2), text: p.title, fontSize: size, fontWeight: 800, fontFamily: FONT, color: p.textColor, align: 'left', start: 0.35, textAnimation: { in: 'rise', out: 'fade', unit: 'letter', stagger: 0.018, duration: 0.35 } },
        { id: 'subtitle', type: 'text', x: textX + textW / 2, y: y + c.fy(size * 0.65), width: textW, height: c.fy(size * 0.9), text: p.subtitle, fontSize: Math.round(size * 0.62), fontWeight: 500, fontFamily: FONT, color: p.accentColor, align: 'left', start: 0.55, in: 'fade', out: 'fade', animDuration: 0.4 },
      ];
    },
  },
  {
    id: 'hook',
    label: 'Gancho de reel',
    hint: 'Frase grande arriba, la palabra actual resaltada',
    duration: 3,
    defaults: { title: 'NADIE TE CUENTA ESTO' },
    build: (p, c) => {
      const size = Math.round(c.m * (c.portrait ? 0.12 : 0.1));
      return [
        { id: 'title', type: 'text', x: 0.5, y: c.portrait ? 0.24 : 0.3, width: 0.9, height: c.fy(size * 2.6), text: p.title, fontSize: size, fontWeight: 900, fontFamily: DISPLAY, color: p.textColor, strokeColor: '#000000', strokeWidth: 0.08, textAnimation: { in: 'pop', unit: 'word', stagger: 0.1, duration: 0.3, highlight: 'color', highlightColor: p.accentColor } },
      ];
    },
  },
  {
    id: 'counter',
    label: 'Contador',
    hint: 'Numero que sube hasta la cifra',
    duration: 3.5,
    defaults: { value: 1000, prefix: '+', suffix: '', subtitle: 'clientes felices' },
    build: (p, c) => {
      const size = Math.round(c.m * 0.17);
      return [
        { id: 'number', type: 'counter', x: 0.5, y: 0.44, width: 0.8, height: c.fy(size * 1.2), from: 0, to: p.value ?? 1000, prefix: p.prefix, suffix: p.suffix, countDuration: 1.6, fontSize: size, fontWeight: 900, fontFamily: FONT, color: p.accentColor, shadow: true, in: 'zoom', out: 'fade', animDuration: 0.4 },
        { id: 'label', type: 'text', x: 0.5, y: 0.44 + c.fy(size * 0.85), width: 0.8, height: c.fy(size * 0.4), text: p.subtitle, fontSize: Math.round(size * 0.26), fontWeight: 600, fontFamily: FONT, color: p.textColor, start: 0.5, in: 'rise', out: 'fade', animDuration: 0.45 },
      ];
    },
  },
  {
    id: 'cta',
    label: 'Llamada a la accion',
    hint: 'Boton que late: siguenos, suscribete...',
    duration: 4,
    defaults: { title: 'Siguenos para mas' },
    build: (p, c) => {
      const size = Math.round(c.m * 0.055);
      const height = size * 2.2;
      const width = Math.min(0.86, c.fx(size * Math.max(6, (p.title ?? '').length * 0.62 + 2.4)));
      const y = c.portrait ? 0.7 : 0.82;
      return [
        { id: 'button', type: 'rect', x: 0.5, y, width, height: c.fy(height), color: p.accentColor, radius: height / 2, shadow: true, in: 'pop', out: 'zoom', loop: 'pulse', animDuration: 0.45 },
        { id: 'label', type: 'text', x: 0.5, y, width, height: c.fy(size * 1.2), text: p.title, fontSize: size, fontWeight: 800, fontFamily: FONT, color: '#052e1c', in: 'pop', out: 'zoom', loop: 'pulse', animDuration: 0.45 },
      ];
    },
  },
  {
    id: 'steps',
    label: 'Lista de pasos',
    hint: 'Puntos numerados que entran en orden',
    duration: 6,
    defaults: { title: 'Como empezar', items: ['Graba tu pantalla', 'Edita con plantillas', 'Exporta y publica'] },
    build: (p, c) => {
      const size = Math.round(c.m * 0.05);
      const items = (p.items?.length ? p.items : ['Paso uno']).slice(0, 6);
      const gap = c.fy(size * 2.2);
      const top = 0.5 - ((items.length - 1) * gap) / 2 + c.fy(size * 0.8);
      const left = c.portrait ? 0.1 : 0.2;
      const dot = size * 1.5;
      const elements: MotionElement[] = [
        { id: 'heading', type: 'text', x: 0.5, y: top - c.fy(size * 2.4), width: 0.86, height: c.fy(size * 1.6), text: p.title, fontSize: Math.round(size * 1.35), fontWeight: 800, fontFamily: FONT, color: p.textColor, in: 'rise', out: 'fade', animDuration: 0.45 },
      ];
      items.forEach((item, index) => {
        const y = top + index * gap;
        const start = 0.5 + index * 0.45;
        elements.push(
          { id: `dot-${index + 1}`, type: 'ellipse', x: left + c.fx(dot / 2), y, width: c.fx(dot), height: c.fy(dot), color: p.accentColor, start, in: 'pop', out: 'fade', animDuration: 0.4 },
          { id: `num-${index + 1}`, type: 'text', x: left + c.fx(dot / 2), y, width: c.fx(dot), height: c.fy(dot), text: String(index + 1), fontSize: Math.round(size * 0.8), fontWeight: 800, fontFamily: FONT, color: '#052e1c', start, in: 'pop', out: 'fade', animDuration: 0.4 },
          { id: `item-${index + 1}`, type: 'text', x: left + c.fx(dot * 1.5) + (1 - left * 2 - c.fx(dot * 1.5)) / 2, y, width: 1 - left * 2 - c.fx(dot * 1.5), height: c.fy(size * 1.3), text: item, fontSize: size, fontWeight: 600, fontFamily: FONT, color: p.textColor, align: 'left', start: start + 0.1, in: 'slide-left', out: 'fade', animDuration: 0.45 },
        );
      });
      return elements;
    },
  },
  {
    id: 'callout',
    label: 'Destacar zona',
    hint: 'Recuadro con etiqueta para señalar algo en pantalla',
    duration: 3,
    defaults: { title: 'Mira aqui' },
    build: (p, c) => {
      const size = Math.round(c.m * 0.04);
      const boxW = c.portrait ? 0.6 : 0.34;
      const boxH = c.portrait ? 0.2 : 0.32;
      const labelH = size * 1.9;
      const labelW = Math.min(0.8, c.fx(size * Math.max(5, (p.title ?? '').length * 0.62 + 2)));
      return [
        { id: 'box', type: 'rect', x: 0.5, y: 0.5, width: boxW, height: boxH, color: 'transparent', strokeColor: p.accentColor, strokeWidth: Math.max(3, size * 0.18), radius: size * 0.6, in: 'pop', out: 'fade', loop: 'pulse', animDuration: 0.4 },
        { id: 'tag', type: 'rect', x: 0.5 - boxW / 2 + labelW / 2, y: 0.5 - boxH / 2 - c.fy(labelH * 0.75), width: labelW, height: c.fy(labelH), color: p.accentColor, radius: labelH / 2, start: 0.25, in: 'drop', out: 'fade', animDuration: 0.35 },
        { id: 'label', type: 'text', x: 0.5 - boxW / 2 + labelW / 2, y: 0.5 - boxH / 2 - c.fy(labelH * 0.75), width: labelW, height: c.fy(size * 1.2), text: p.title, fontSize: size, fontWeight: 800, fontFamily: FONT, color: '#052e1c', start: 0.25, in: 'drop', out: 'fade', animDuration: 0.35 },
      ];
    },
  },
  {
    id: 'progress',
    label: 'Barra de progreso',
    hint: 'Barra fina arriba que se llena con el video',
    duration: 10,
    defaults: {},
    build: (p, c) => [{ id: 'bar', type: 'progress', x: 0.5, y: c.fy(10), width: 0.96, height: c.fy(8), color: p.accentColor, trackColor: 'rgba(255, 255, 255, 0.22)', radius: 4, from: 0, to: 1 }],
  },
];

export function motionTemplate(id: string) {
  return MOTION_TEMPLATES.find((template) => template.id === id) ?? null;
}

/** Elements of a template for a format, with params over the template defaults. */
export function buildMotionElements(templateId: string, params: MotionTemplateParams, format: StudioFormat) {
  const template = motionTemplate(templateId);
  if (!template) {
    return null;
  }
  const { width, height } = formatDimensions(format);
  const m = Math.min(width, height);
  const merged = { ...template.defaults, ...Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)), accentColor: params.accentColor ?? ACCENT, textColor: params.textColor ?? INK };
  return template.build(merged, { width, height, m, portrait: height > width, fx: (px) => px / width, fy: (px) => px / height });
}

/** A new motion clip from a template, ready to place on an overlay track. */
export function createMotionClip(templateId: string, params: MotionTemplateParams, format: StudioFormat, base: { id: string; trackId: string; startTime: number; duration?: number }): EditorClip | null {
  const template = motionTemplate(templateId);
  const elements = buildMotionElements(templateId, params, format);
  if (!template || !elements) {
    return null;
  }
  const length = Math.max(0.2, base.duration ?? template.duration);
  const title = params.title ?? template.defaults.title;
  return {
    id: base.id,
    name: title ? `${template.label}: ${title.slice(0, 18)}` : template.label,
    kind: 'motion',
    trackId: base.trackId,
    startTime: base.startTime,
    trimStart: 0,
    trimEnd: length,
    duration: length,
    volume: 1,
    muted: false,
    x: 0.5,
    y: 0.5,
    scale: 1,
    opacity: 1,
    rotation: 0,
    motion: { template: templateId, elements },
  };
}

/** A motion clip that draws a 3D story scene (the sample scene when none is given). */
export function createScene3DClip(format: StudioFormat, base: { id: string; trackId: string; startTime: number; duration?: number; name?: string }, scene?: Scene3D): EditorClip {
  const length = Math.max(0.5, base.duration ?? 5);
  return {
    id: base.id,
    name: base.name ?? 'Escena 3D',
    kind: 'motion',
    trackId: base.trackId,
    startTime: base.startTime,
    trimStart: 0,
    trimEnd: length,
    duration: length,
    volume: 1,
    muted: false,
    x: 0.5,
    y: 0.5,
    scale: 1,
    opacity: 1,
    rotation: 0,
    motion: { elements: [], scene3d: scene ?? sampleScene3D(format === '9:16' || format === '4:5') },
  };
}

/**
 * Reel structure for a timeline of `length` seconds: a hook at the start and a call to action at
 * the end (same track, they never overlap) and a progress bar for the whole video.
 */
export function buildReelKit(format: StudioFormat, length: number, options: { hook?: string; cta?: string; accentColor?: string }, makeId: () => string) {
  const hookLength = Math.min(3, length * 0.45);
  const ctaLength = Math.min(4, length * 0.45);
  const accent = options.accentColor ? { accentColor: options.accentColor } : {};
  const hook = createMotionClip('hook', { title: options.hook, ...accent }, format, { id: makeId(), trackId: '', startTime: 0, duration: hookLength });
  const cta = length >= hookLength + ctaLength + 0.5 ? createMotionClip('cta', { title: options.cta, ...accent }, format, { id: makeId(), trackId: '', startTime: length - ctaLength, duration: ctaLength }) : null;
  const progress = createMotionClip('progress', accent, format, { id: makeId(), trackId: '', startTime: 0, duration: length });
  return { titles: [hook, cta].filter((clip): clip is EditorClip => clip !== null), progress: progress! };
}
