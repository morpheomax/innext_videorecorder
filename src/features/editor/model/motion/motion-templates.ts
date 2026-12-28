import { t } from '../../../../i18n';
/**
 * Motion graphics templates: titles, lower thirds, counters, calls to action... Each one builds
 * ordinary motion elements for the project's format, so the result can be edited afterwards
 * (texts, colors, timing) in the inspector or by an agent.
 */
import { sampleScene3D, type Scene3D } from './scene3d';
import { sampleExplainer3D, type Explainer3D } from './explainer3d';
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import type { EditorClip, MotionElement } from '../../types';
import { formatDimensions, safeArea, type FrameRect } from '../timeline/format';
import { fitToArea } from './fit-area';
import { SCENE_DRIFT, SCENE_TEMPLATES } from './scene-templates';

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
  /** code template: seconds between the start of one line and the next (default 0.55). */
  lineDelay?: number;
  /** Illustrated scenes: icon names from the line icon set, one per item (guessed from the text when missing). */
  icons?: string[];
}

export interface BuildContext {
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
export const CODE_FONT = '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, Consolas, monospace';

/** Color of a code line: comments dim, markup green, CSS rules pink, the rest light. */
export function codeLineColor(line: string) {
  const trimmed = line.trim();
  if (/^(\/\/|\/\*|\*|#|<!--)/.test(trimmed)) return '#8b949e';
  if (trimmed.startsWith('<')) return '#7ee787';
  if (/^[a-z-]+\s*:\s*[^;]+;$/i.test(trimmed) || /^[.#]?[a-z][\w-]*\s*\{$/i.test(trimmed)) return '#ff9bce';
  return '#e6edf3';
}

export const MOTION_TEMPLATES: MotionTemplate[] = [
  {
    id: 'title-card',
    label: t('Titulo animado'),
    hint: t('Titulo palabra por palabra con subrayado'),
    duration: 4,
    defaults: { title: t('Tu titulo aqui'), subtitle: t('Un subtitulo corto') },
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
    label: t('Tercio inferior'),
    hint: t('Nombre y cargo con barra de color'),
    duration: 5,
    defaults: { title: t('Nombre Apellido'), subtitle: t('Cargo o descripcion') },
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
    label: t('Gancho de reel'),
    hint: t('Frase grande arriba, la palabra actual resaltada'),
    duration: 3,
    defaults: { title: t('NADIE TE CUENTA ESTO') },
    build: (p, c) => {
      const size = Math.round(c.m * (c.portrait ? 0.12 : 0.1));
      return [
        { id: 'title', type: 'text', x: 0.5, y: c.portrait ? 0.24 : 0.3, width: 0.9, height: c.fy(size * 2.6), text: p.title, fontSize: size, fontWeight: 900, fontFamily: DISPLAY, color: p.textColor, strokeColor: '#000000', strokeWidth: 0.08, textAnimation: { in: 'pop', unit: 'word', stagger: 0.1, duration: 0.3, highlight: 'color', highlightColor: p.accentColor } },
      ];
    },
  },
  {
    id: 'counter',
    label: t('Contador'),
    hint: t('Numero que sube hasta la cifra'),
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
    label: t('Llamada a la accion'),
    hint: t('Boton que late: siguenos, suscribete...'),
    duration: 4,
    defaults: { title: t('Siguenos para mas') },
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
    label: t('Lista de pasos'),
    hint: t('Puntos numerados que entran en orden'),
    duration: 6,
    defaults: { title: t('Como empezar'), items: [t('Graba tu pantalla'), t('Edita con plantillas'), t('Exporta y publica')] },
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
    id: 'code',
    label: t('Ventana de codigo'),
    hint: t('Editor de codigo donde las lineas se escriben solas (tutoriales de programacion)'),
    duration: 5,
    defaults: { title: 'app.js', items: ['const precios = new Map();', "precios.set('pan', 1200);", "precios.get('pan'); // 1200"] },
    build: (p, c) => {
      const lines = (p.items?.length ? p.items : ['// codigo']).slice(0, 14).map((line) => line.replace(/\t/g, '  ').trimEnd());
      const longest = Math.max(16, ...lines.map((line) => line.length));
      const panelW = c.portrait ? 0.92 : 0.7;
      // The longest line fits inside the side paddings (a monospace character is ~0.6 em; 0.64 leaves room).
      const size = Math.floor(Math.min(c.m * 0.045, (c.width * panelW) / (longest * 0.64 + 2.4)));
      const lineH = size * 1.55;
      const barH = size * 2.1;
      const panelH = barH + lines.length * lineH + size * 1.4;
      // In vertical video the window sits above the captions band (which starts near 60 % of the height).
      const centerY = c.portrait ? Math.max(c.fy(panelH) / 2 + 0.1, Math.min(0.5, 0.56 - c.fy(panelH) / 2)) : 0.5;
      const top = centerY - c.fy(panelH) / 2;
      const left = 0.5 - panelW / 2;
      const padX = c.fx(size * 1.1);
      const delay = p.lineDelay ?? 0.55;
      const elements: MotionElement[] = [
        { id: 'panel', type: 'rect', x: 0.5, y: centerY, width: panelW, height: c.fy(panelH), color: 'rgba(13, 17, 23, 0.94)', radius: size * 0.6, shadow: true, strokeColor: 'rgba(255, 255, 255, 0.12)', strokeWidth: 2, in: 'pop', out: 'fade', animDuration: 0.35 },
        { id: 'accent', type: 'rect', x: 0.5, y: top + c.fy(3), width: panelW, height: c.fy(6), color: p.accentColor, radius: 3, start: 0.1, in: 'wipe-right', out: 'fade', animDuration: 0.4 },
        ...(['#ff5f57', '#febc2e', '#28c840'] as const).map((color, index): MotionElement => ({
          id: `dot-${index + 1}`,
          type: 'ellipse',
          x: left + padX + c.fx(size * 0.45 + index * size * 1.1),
          y: top + c.fy(barH / 2),
          width: c.fx(size * 0.7),
          height: c.fy(size * 0.7),
          color,
          start: 0.15,
          in: 'pop',
          out: 'fade',
          animDuration: 0.3,
        })),
        { id: 'file', type: 'text', x: 0.5, y: top + c.fy(barH / 2), width: panelW * 0.6, height: c.fy(size * 1.2), text: p.title ?? 'codigo', fontSize: Math.round(size * 0.8), fontWeight: 600, fontFamily: CODE_FONT, color: '#8b949e', start: 0.2, in: 'fade', out: 'fade', animDuration: 0.3 },
      ];
      lines.forEach((line, index) => {
        const chars = Math.max(1, line.length);
        elements.push({
          id: `line-${index + 1}`,
          type: 'text',
          x: 0.5,
          y: top + c.fy(barH + size * 0.7 + lineH * (index + 0.5)),
          width: panelW - padX * 2,
          height: c.fy(lineH),
          // Indentation survives text layout as no-break spaces.
          text: line.replace(/^ +/, (spaces) => '\u00a0'.repeat(spaces.length)) || ' ',
          fontSize: size,
          fontWeight: 500,
          fontFamily: CODE_FONT,
          color: codeLineColor(line),
          align: 'left',
          start: 0.4 + index * delay,
          out: 'fade',
          animDuration: 0.3,
          // Typed letter by letter, finishing before the next line starts.
          textAnimation: { in: 'typewriter', unit: 'letter', stagger: Math.min(0.045, (delay * 0.8) / chars), duration: 0.01 },
        });
      });
      return elements;
    },
  },
  {
    id: 'browser',
    label: t('Ventana de navegador'),
    hint: t('Una pagina web simple: el resultado de un tutorial de HTML y CSS'),
    duration: 4,
    defaults: { title: t('Mis precios'), subtitle: 'localhost:3000', items: ['Pan: $1.200', 'Leche: $990', 'Cafe: $3.500'] },
    build: (p, c) => {
      const items = (p.items?.length ? p.items : ['Elemento']).slice(0, 8);
      const panelW = c.portrait ? 0.86 : 0.56;
      const size = Math.round(c.m * (c.portrait ? 0.042 : 0.036));
      const barH = size * 2;
      const rowH = size * 1.9;
      const panelH = barH + size * 3.4 + items.length * rowH + size * 1.2;
      const centerY = c.portrait ? Math.max(c.fy(panelH) / 2 + 0.1, Math.min(0.5, 0.56 - c.fy(panelH) / 2)) : 0.5;
      const top = centerY - c.fy(panelH) / 2;
      const left = 0.5 - panelW / 2;
      const pad = c.fx(size * 1.3);
      const elements: MotionElement[] = [
        { id: 'panel', type: 'rect', x: 0.5, y: centerY, width: panelW, height: c.fy(panelH), color: '#ffffff', radius: size * 0.6, shadow: true, in: 'zoom', out: 'fade', animDuration: 0.4 },
        { id: 'bar', type: 'rect', x: 0.5, y: top + c.fy(barH / 2), width: panelW, height: c.fy(barH), color: '#e5e7eb', radius: size * 0.6, in: 'zoom', out: 'fade', animDuration: 0.4 },
        { id: 'url', type: 'rect', x: 0.5 + c.fx(size), y: top + c.fy(barH / 2), width: panelW * 0.62, height: c.fy(size * 1.25), color: '#ffffff', radius: size, start: 0.15, in: 'fade', out: 'fade', animDuration: 0.3 },
        { id: 'address', type: 'text', x: 0.5 + c.fx(size), y: top + c.fy(barH / 2), width: panelW * 0.58, height: c.fy(size), text: p.subtitle ?? 'localhost', fontSize: Math.round(size * 0.62), fontWeight: 500, fontFamily: FONT, color: '#6b7280', start: 0.2, in: 'fade', out: 'fade', animDuration: 0.3 },
        { id: 'heading', type: 'text', x: 0.5, y: top + c.fy(barH + size * 1.9), width: panelW - pad * 2, height: c.fy(size * 1.6), text: p.title ?? '', fontSize: Math.round(size * 1.25), fontWeight: 800, fontFamily: FONT, color: '#111827', align: 'left', start: 0.35, in: 'rise', out: 'fade', animDuration: 0.4 },
      ];
      items.forEach((item, index) => {
        const y = top + c.fy(barH + size * 3.6 + rowH * (index + 0.5));
        const start = 0.6 + index * 0.25;
        elements.push(
          { id: `row-${index + 1}`, type: 'rect', x: 0.5, y, width: panelW - pad * 2, height: c.fy(rowH * 0.82), color: index % 2 ? '#f3f4f6' : '#ecfdf5', radius: size * 0.4, start, in: 'slide-left', out: 'fade', animDuration: 0.35 },
          { id: `bullet-${index + 1}`, type: 'rect', x: left + pad + c.fx(size * 0.25), y, width: c.fx(size * 0.22), height: c.fy(rowH * 0.5), color: p.accentColor, radius: 2, start, in: 'slide-left', out: 'fade', animDuration: 0.35 },
          { id: `item-${index + 1}`, type: 'text', x: 0.5 + c.fx(size * 0.4), y, width: panelW - pad * 2 - c.fx(size * 1.4), height: c.fy(rowH * 0.8), text: item, fontSize: size, fontWeight: 600, fontFamily: FONT, color: '#1f2937', align: 'left', start, in: 'slide-left', out: 'fade', animDuration: 0.35 },
        );
      });
      return elements;
    },
  },
  {
    id: 'callout',
    label: t('Destacar zona'),
    hint: t('Recuadro con etiqueta para señalar algo en pantalla'),
    duration: 3,
    defaults: { title: t('Mira aqui') },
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
    label: t('Barra de progreso'),
    hint: t('Barra fina arriba que se llena con el video'),
    duration: 10,
    defaults: {},
    build: (p, c) => [{ id: 'bar', type: 'progress', x: 0.5, y: c.fy(10), width: 0.96, height: c.fy(8), color: p.accentColor, trackColor: 'rgba(255, 255, 255, 0.22)', radius: 4, from: 0, to: 1 }],
  },
  ...SCENE_TEMPLATES,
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

/** Templates that sit on the frame edge on purpose (a progress bar along the top). */
const EDGE_TEMPLATES = new Set(['progress']);

/**
 * Where a template's graphic goes: inside the area the social apps leave free (9:16). Explainer
 * scenes also leave the top band for captions, which they usually have on top.
 */
export function templatePlacement(templateId: string, elements: MotionElement[], format: StudioFormat, area?: FrameRect) {
  if (EDGE_TEMPLATES.has(templateId)) {
    return { x: 0.5, y: 0.5, scale: 1 };
  }
  const scene = SCENE_TEMPLATES.some((template) => template.id === templateId);
  return fitToArea(elements, format, area ?? safeArea(format, { captions: scene }));
}

/** A new motion clip from a template, ready to place on an overlay track. */
export function createMotionClip(
  templateId: string,
  params: MotionTemplateParams,
  format: StudioFormat,
  base: { id: string; trackId: string; startTime: number; duration?: number },
  options: { area?: FrameRect } = {},
): EditorClip | null {
  const template = motionTemplate(templateId);
  const elements = buildMotionElements(templateId, params, format);
  if (!template || !elements) {
    return null;
  }
  const placement = templatePlacement(templateId, elements, format, options.area);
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
    ...placement,
    opacity: 1,
    rotation: 0,
    motion: { template: templateId, elements, ...(SCENE_TEMPLATES.some((scene) => scene.id === templateId) ? { drift: SCENE_DRIFT } : {}) },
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

/** A motion clip that draws a 3D explainer diorama (the sample scene when none is given). */
export function createExplainer3DClip(base: { id: string; trackId: string; startTime: number; duration?: number; name?: string }, scene?: Explainer3D): EditorClip {
  const length = Math.max(0.5, base.duration ?? 16);
  return {
    id: base.id,
    name: base.name ?? 'Escena 3D explicativa',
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
    motion: { elements: [], explainer3d: scene ?? sampleExplainer3D() },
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
