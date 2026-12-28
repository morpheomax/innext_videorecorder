import { t } from '../../../../i18n';
import type { StudioFormat } from '../../../../core/compositor/stream-compositor';
import type { ClipAdjustments, EditorClip, EffectType, MotionElement, MotionElementAnimation, MotionElementLoop, TextAnimation, TransitionType } from '../../types';
import type { Scene3DStyle } from './scene3d';
import type { CaptionLook } from '../captions/transcript';
import { badgeGradient, SCENE_TEMPLATES } from './scene-templates';
import { clear } from './color';

const SCENE_TEMPLATE_IDS = new Set(SCENE_TEMPLATES.map((template) => template.id));


/**
 * Visual styles for whole videos (the looks that go viral: collage, futuristic, neon, VHS...).
 * A style is data: palette, type, how text and shapes move, transitions, caption look, an
 * animated background recipe and a finishing pass (color + effects on an adjustment layer).
 * `restyleClips` recolors an existing edit; the AI reads the same data to build new scenes.
 */

export interface VideoStyle {
  id: string;
  label: string;
  hint: string;
  palette: { background: string; surface: string; ink: string; accent: string; accent2: string; muted: string };
  font: { display: string; body: string; weight: number; uppercase?: boolean };
  text: Pick<TextAnimation, 'in' | 'unit' | 'stagger' | 'duration' | 'loop' | 'highlight'>;
  elementIn: MotionElementAnimation;
  elementLoop?: MotionElementLoop;
  /** Small rotations on shapes and texts (cut-out paper, stickers). Degrees, 0 = straight. */
  tilt?: number;
  shadows?: boolean;
  /** Outline on titles (width relative to the font size). None by default. */
  textStroke?: { color: string; width: number };
  transitions: TransitionType[];
  caption: { look: CaptionLook; color: string; background: string; stroke?: string };
  scene3d: Scene3DStyle;
  finish: { color?: ClipAdjustments; effects?: Array<{ type: EffectType; params?: Record<string, number | string> }> };
  /** How to compose scenes in this style, for the AI. */
  guidance: string;
  background: (fmt: StyleFrame) => Partial<MotionElement>[];
}

/** Frame helpers for background recipes: `fy` turns a width-relative size into a height fraction. */
export interface StyleFrame {
  format: StudioFormat;
  portrait: boolean;
  fy: (widthFraction: number) => number;
}

export function styleFrame(format: StudioFormat): StyleFrame {
  const aspect = format === '9:16' ? 9 / 16 : format === '1:1' ? 1 : format === '4:5' ? 4 / 5 : 16 / 9;
  return { format, portrait: aspect < 1, fy: (fraction) => fraction * aspect };
}

const FONTS = {
  sans: 'Inter, system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  didone: 'Didot, "Bodoni 72", Georgia, serif',
  mono: '"SF Mono", Menlo, "Courier New", monospace',
  impact: 'Impact, "Arial Black", sans-serif',
  rounded: '"Arial Rounded MT Bold", "Trebuchet MS", sans-serif',
  chalk: '"Chalkboard SE", "Comic Sans MS", cursive',
  condensed: '"Avenir Next Condensed", "Arial Narrow", sans-serif',
};

// ----- background building blocks (fractions of the frame) -----

const fill = (color: string): Partial<MotionElement> => ({ type: 'rect', x: 0.5, y: 0.5, width: 1.04, height: 1.04, color, in: 'none', out: 'none' });

function grid(color: string, lines: number, fmt: StyleFrame, opacity = 0.5): Partial<MotionElement>[] {
  const out: Partial<MotionElement>[] = [];
  for (let index = 1; index < lines; index += 1) {
    out.push({ type: 'rect', x: index / lines, y: 0.5, width: 0.0015, height: 1.04, color, opacity, in: 'wipe-down', out: 'none', animDuration: 0.8, start: index * 0.04 });
    out.push({ type: 'rect', x: 0.5, y: index / lines, width: 1.04, height: fmt.fy(0.0015), color, opacity, in: 'wipe-right', out: 'none', animDuration: 0.8, start: index * 0.04 });
  }
  return out;
}

function blobs(colors: string[], fmt: StyleFrame, opacity = 0.2): Partial<MotionElement>[] {
  const spots = [
    [0.2, 0.25, 0.7],
    [0.82, 0.78, 0.8],
    [0.75, 0.2, 0.45],
  ];
  return colors.map((color, index) => {
    const [x, y, size] = spots[index % spots.length];
    return { type: 'ellipse', x, y, width: size, height: fmt.fy(size), color, opacity, loop: 'float', in: 'fade', out: 'none', animDuration: 1 + index * 0.3 };
  });
}

function scanlines(color: string, count: number, opacity: number, fmt: StyleFrame): Partial<MotionElement>[] {
  return Array.from({ length: count }, (_, index) => ({ type: 'rect', x: 0.5, y: (index + 0.5) / count, width: 1.04, height: fmt.fy(0.002), color, opacity, in: 'none', out: 'none' }));
}

/** Seeded pseudo-random 0..1, so a style always draws the same background. */
const seeded = (index: number) => {
  const value = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function scraps(colors: string[], count: number, fmt: StyleFrame): Partial<MotionElement>[] {
  return Array.from({ length: count }, (_, index) => {
    const w = 0.18 + seeded(index) * 0.22;
    return {
      type: 'rect',
      x: 0.08 + seeded(index + 10) * 0.84,
      y: 0.08 + seeded(index + 20) * 0.84,
      width: w,
      height: fmt.fy(w * (0.5 + seeded(index + 30) * 0.6)),
      color: colors[index % colors.length],
      rotation: (seeded(index + 40) - 0.5) * 24,
      shadow: true,
      in: 'drop',
      out: 'none',
      start: index * 0.08,
      animDuration: 0.4,
    } as Partial<MotionElement>;
  });
}

function tapes(color: string, count: number, fmt: StyleFrame): Partial<MotionElement>[] {
  return Array.from({ length: count }, (_, index) => ({
    type: 'rect',
    x: 0.12 + seeded(index + 50) * 0.76,
    y: 0.1 + seeded(index + 60) * 0.8,
    width: 0.12,
    height: fmt.fy(0.03),
    color,
    opacity: 0.55,
    rotation: (seeded(index + 70) - 0.5) * 60,
    in: 'pop',
    out: 'none',
    start: 0.4 + index * 0.1,
  }));
}

function dots(color: string, columns: number, fmt: StyleFrame, opacity = 0.25): Partial<MotionElement>[] {
  const rows = Math.round(columns / (fmt.fy(1) || 1));
  const out: Partial<MotionElement>[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const size = 0.012 + 0.01 * ((row + column) % 2);
      out.push({ type: 'ellipse', x: (column + 0.5) / columns, y: (row + 0.5) / rows, width: size, height: fmt.fy(size), color, opacity, in: 'none', out: 'none' });
    }
  }
  return out;
}

function particles(color: string, count: number, fmt: StyleFrame, opacity = 0.6): Partial<MotionElement>[] {
  return Array.from({ length: count }, (_, index) => {
    const size = 0.004 + seeded(index + 80) * 0.01;
    return { type: 'ellipse', x: seeded(index + 90), y: seeded(index + 100), width: size, height: fmt.fy(size), color, opacity: opacity * (0.4 + seeded(index + 110) * 0.6), loop: index % 3 === 0 ? 'pulse' : 'float', in: 'fade', out: 'none', start: seeded(index + 120) * 0.8 };
  });
}

function stripes(color: string, count: number, _fmt: StyleFrame, opacity = 0.12, angle = -30): Partial<MotionElement>[] {
  return Array.from({ length: count }, (_, index) => ({ type: 'rect', x: (index + 0.5) / count, y: 0.5, width: 0.04, height: 1.6, color, opacity, rotation: angle, in: 'none', out: 'none' }) as Partial<MotionElement>);
}

const letterbox = (fmt: StyleFrame): Partial<MotionElement>[] => [
  { type: 'rect', x: 0.5, y: fmt.portrait ? 0.04 : 0.055, width: 1.04, height: fmt.portrait ? 0.08 : 0.11, color: '#000000', in: 'wipe-down', out: 'none', animDuration: 0.6 },
  { type: 'rect', x: 0.5, y: fmt.portrait ? 0.96 : 0.945, width: 1.04, height: fmt.portrait ? 0.08 : 0.11, color: '#000000', in: 'wipe-up', out: 'none', animDuration: 0.6 },
];

const frameBorder = (color: string, fmt: StyleFrame, inset = 0.04, width = 0.006): Partial<MotionElement>[] => [
  { type: 'rect', x: 0.5, y: 0.5, width: 1 - inset * 2, height: 1 - fmt.fy(inset * 2), color: 'transparent', strokeColor: color, strokeWidth: Math.max(2, Math.round(width * 1080)), in: 'zoom', out: 'none', animDuration: 0.6 },
];

const rings = (colors: string[], fmt: StyleFrame): Partial<MotionElement>[] =>
  colors.map((color, index) => {
    const size = 0.5 + index * 0.22;
    return { type: 'ellipse', x: 0.5, y: 0.5, width: size, height: fmt.fy(size), color: 'transparent', strokeColor: color, strokeWidth: 3, opacity: 0.45, loop: index % 2 ? 'spin' : 'pulse', in: 'zoom', out: 'none', start: index * 0.15 };
  });

/** Vaporwave sun: a disc cut by horizontal bars, low on the frame. */
const sun = (colors: [string, string], background: string, fmt: StyleFrame): Partial<MotionElement>[] => {
  const size = fmt.portrait ? 0.7 : 0.38;
  const y = fmt.portrait ? 0.42 : 0.5;
  const bars = Array.from({ length: 5 }, (_, index) => ({ type: 'rect', x: 0.5, y: y + fmt.fy(size) * (0.08 + index * 0.085), width: size * 1.1, height: fmt.fy(0.006 + index * 0.004), color: background, in: 'none', out: 'none' }) as Partial<MotionElement>);
  return [
    { type: 'ellipse', x: 0.5, y, width: size, height: fmt.fy(size), color: colors[0], in: 'rise', out: 'none', animDuration: 0.8 },
    { type: 'ellipse', x: 0.5, y: y + fmt.fy(size * 0.2), width: size * 0.92, height: fmt.fy(size * 0.55), color: colors[1], opacity: 0.6, in: 'rise', out: 'none', animDuration: 0.9 },
    ...bars,
  ];
};

const horizon = (color: string, fmt: StyleFrame): Partial<MotionElement>[] => {
  const top = fmt.portrait ? 0.62 : 0.68;
  const lines: Partial<MotionElement>[] = [{ type: 'rect', x: 0.5, y: top, width: 1.04, height: fmt.fy(0.003), color, opacity: 0.9, in: 'wipe-right', out: 'none' }];
  for (let index = 1; index <= 6; index += 1) {
    lines.push({ type: 'rect', x: 0.5, y: top + (1 - top) * (index / 6) ** 1.6, width: 1.04, height: fmt.fy(0.002), color, opacity: 0.6, in: 'wipe-right', out: 'none', start: index * 0.05 });
  }
  for (let index = -6; index <= 6; index += 1) {
    lines.push({ type: 'rect', x: 0.5 + index * 0.09, y: (top + 1) / 2, width: 0.002, height: 1 - top, color, opacity: 0.5, rotation: index * 7, in: 'wipe-down', out: 'none' });
  }
  return lines;
};

// ----- the catalog -----

export const VIDEO_STYLES: VideoStyle[] = [
  {
    id: 'collage',
    label: t('Collage'),
    hint: t('Recortes de papel, cinta adhesiva y fotos torcidas, como un cuaderno'),
    palette: { background: '#efe6d6', surface: '#ffffff', ink: '#1c1917', accent: '#e4572e', accent2: '#2a9d8f', muted: '#c9b99b' },
    font: { display: FONTS.serif, body: FONTS.sans, weight: 900 },
    text: { in: 'drop', unit: 'word', stagger: 0.1, duration: 0.3, highlight: 'box' },
    elementIn: 'drop',
    elementLoop: 'wiggle',
    tilt: 5,
    shadows: true,
    transitions: ['slide-left', 'slide-up', 'slide-right'],
    caption: { look: 'word-pop', color: '#1c1917', background: '#ffffff' },
    scene3d: 'toon',
    finish: { color: { temperature: 0.12, contrast: 0.05, vignette: 0.25 }, effects: [{ type: 'grain', params: { amount: 0.06, size: 1.8 } }] },
    guidance: 'Each idea is a scrap of paper (rect with shadow, rotated 3-8°) with black serif text, plus tape strips. Photos or footage sit inside a white frame, slightly rotated. Words drop in one by one; use slide transitions.',
    background: (f) => [fill('#efe6d6'), ...scraps(['#f6d6ad', '#bcd8c1', '#f2b5a7', '#ffffff', '#d7c9f0'], 7, f), ...tapes('#f9e79f', 4, f)],
  },
  {
    id: 'futurista',
    label: t('Futurista'),
    hint: t('HUD de ciencia ficción: cuadrícula, anillos, neón cian y texto monoespaciado'),
    palette: { background: '#030712', surface: '#0b1324', ink: '#e0f2fe', accent: '#22d3ee', accent2: '#a855f7', muted: '#1e293b' },
    font: { display: FONTS.mono, body: FONTS.mono, weight: 700, uppercase: true },
    text: { in: 'typewriter', unit: 'letter', stagger: 0.025, duration: 0.15, highlight: 'color' },
    elementIn: 'zoom',
    elementLoop: 'pulse',
    transitions: ['zoom-in', 'blur', 'wipe-right'],
    caption: { look: 'karaoke', color: '#e0f2fe', background: 'rgba(3, 7, 18, 0.7)' },
    scene3d: 'toon',
    finish: { color: { contrast: 0.12, vignette: 0.4, temperature: -0.15 }, effects: [{ type: 'glow', params: { color: '#22d3ee', strength: 0.35, radius: 14 } }] },
    guidance: 'Data on screen: monospace uppercase labels, counters, progress bars and thin cyan outlines (strokeColor) instead of filled boxes. Rings and a grid behind. Typewriter text, zoom-in and blur transitions, glitch hits on cuts.',
    background: (f) => [fill('#030712'), ...grid('#0f2a3d', 10, f, 0.7), ...rings(['#22d3ee', '#a855f7', '#22d3ee'], f), ...scanlines('#22d3ee', 40, 0.04, f)],
  },
  {
    id: 'minimal',
    label: t('Minimal'),
    hint: t('Blanco, tipografía grande y mucho aire: un acento de color'),
    palette: { background: '#fafaf9', surface: '#f5f5f4', ink: '#0c0a09', accent: '#2563eb', accent2: '#0c0a09', muted: '#d6d3d1' },
    font: { display: FONTS.sans, body: FONTS.sans, weight: 800 },
    text: { in: 'rise', unit: 'line', stagger: 0.12, duration: 0.5 },
    elementIn: 'fade',
    transitions: ['fade', 'dissolve'],
    caption: { look: 'plain', color: '#0c0a09', background: 'transparent' },
    scene3d: 'toon',
    finish: {},
    guidance: 'One idea per scene, big black text left aligned, one thin accent line. No decorations, slow rises, fades only.',
    background: () => [fill('#fafaf9'), { type: 'rect', x: 0.08, y: 0.5, width: 0.004, height: 0.8, color: '#2563eb', in: 'wipe-down', out: 'none', animDuration: 0.8 }],
  },
  {
    id: 'neon',
    label: t('Neón'),
    hint: t('Noche, letreros de neón rosados y violetas que laten'),
    palette: { background: '#07020f', surface: '#140726', ink: '#fdf4ff', accent: '#f472b6', accent2: '#8b5cf6', muted: '#2e1065' },
    font: { display: FONTS.rounded, body: FONTS.sans, weight: 800 },
    text: { in: 'blur', unit: 'word', stagger: 0.12, duration: 0.35, loop: 'pulse', highlight: 'color' },
    elementIn: 'zoom',
    elementLoop: 'pulse',
    transitions: ['blur', 'zoom-out'],
    caption: { look: 'karaoke', color: '#fdf4ff', background: 'rgba(7, 2, 15, 0.6)' },
    scene3d: 'toon',
    finish: { color: { contrast: 0.1, saturation: 0.2, vignette: 0.45 }, effects: [{ type: 'glow', params: { color: '#f472b6', strength: 0.6, radius: 20 } }] },
    guidance: 'Outlined shapes (transparent fill, pink/violet strokeColor) that pulse, glowing rounded text. Dark empty space around. Blur transitions.',
    background: (f) => [fill('#07020f'), ...rings(['#f472b6', '#8b5cf6'], f), ...particles('#f472b6', 24, f, 0.5)],
  },
  {
    id: 'retro-vhs',
    label: t('Retro VHS'),
    hint: t('Cinta de los 80: colores saturados, líneas de barrido y glitch'),
    palette: { background: '#1a0b2e', surface: '#2d1b4e', ink: '#fef3c7', accent: '#fb923c', accent2: '#22d3ee', muted: '#4c1d95' },
    font: { display: FONTS.impact, body: FONTS.mono, weight: 900, uppercase: true },
    text: { in: 'slide', unit: 'word', stagger: 0.08, duration: 0.25, loop: 'shake' },
    elementIn: 'slide-left',
    textStroke: { color: '#1a0b2e', width: 0.04 },
    transitions: ['wipe-left', 'slide-right'],
    caption: { look: 'word-pop', color: '#fef3c7', background: 'transparent', stroke: '#1a0b2e' },
    scene3d: 'pixel',
    finish: { color: { saturation: 0.3, contrast: 0.1, vignette: 0.35 }, effects: [{ type: 'glitch', params: { amount: 0.12, split: 0.8 } }, { type: 'grain', params: { amount: 0.1, size: 2 } }] },
    guidance: 'Big condensed uppercase titles with a hard outline, orange and cyan, a REC-style label (small text + red dot). Constant light glitch, wipe transitions.',
    background: (f) => [fill('#1a0b2e'), ...stripes('#fb923c', 6, f, 0.08), ...scanlines('#000000', 60, 0.18, f), { type: 'ellipse', x: 0.9, y: 0.08, width: 0.025, height: f.fy(0.025), color: '#ef4444', loop: 'pulse', in: 'none', out: 'none' }, { type: 'text', x: 0.8, y: 0.08, width: 0.2, height: f.fy(0.05), text: 'REC', fontSize: 34, fontWeight: 800, fontFamily: FONTS.mono, color: '#fef3c7', in: 'none', out: 'none' }],
  },
  {
    id: 'editorial',
    label: t('Editorial'),
    hint: t('Revista: serif elegante, negro, blanco y un rojo intenso'),
    palette: { background: '#111111', surface: '#1c1c1c', ink: '#f5f5f4', accent: '#dc2626', accent2: '#f5f5f4', muted: '#404040' },
    font: { display: FONTS.didone, body: FONTS.serif, weight: 700 },
    text: { in: 'rise', unit: 'word', stagger: 0.09, duration: 0.45 },
    elementIn: 'wipe-right',
    transitions: ['wipe-right', 'fade'],
    caption: { look: 'plain', color: '#f5f5f4', background: 'transparent' },
    scene3d: 'noir',
    finish: { color: { contrast: 0.12, saturation: -0.2, vignette: 0.3 } },
    guidance: 'Magazine layout: a large serif headline, a red rule above it, small uppercase kicker text, generous margins. Wipe-right reveals.',
    background: (f) => [fill('#111111'), { type: 'rect', x: 0.5, y: 0.1, width: 0.84, height: f.fy(0.002), color: '#f5f5f4', opacity: 0.6, in: 'wipe-right', out: 'none' }, { type: 'rect', x: 0.5, y: 0.9, width: 0.84, height: f.fy(0.002), color: '#f5f5f4', opacity: 0.6, in: 'wipe-left', out: 'none' }, { type: 'rect', x: 0.12, y: 0.16, width: 0.08, height: f.fy(0.008), color: '#dc2626', in: 'wipe-right', out: 'none', start: 0.3 }],
  },
  {
    id: 'comic',
    label: t('Cómic pop'),
    hint: t('Pop art: amarillo, puntos de trama, contornos negros gruesos'),
    palette: { background: '#fde047', surface: '#ffffff', ink: '#111827', accent: '#ef4444', accent2: '#2563eb', muted: '#fef08a' },
    font: { display: FONTS.impact, body: FONTS.rounded, weight: 900, uppercase: true },
    text: { in: 'pop', unit: 'word', stagger: 0.1, duration: 0.3 },
    elementIn: 'pop',
    elementLoop: 'wiggle',
    tilt: 4,
    textStroke: { color: '#111827', width: 0.025 },
    transitions: ['zoom-in', 'slide-left'],
    caption: { look: 'word-pop', color: '#ffffff', background: 'transparent', stroke: '#111827' },
    scene3d: 'toon',
    finish: { color: { saturation: 0.25, contrast: 0.1 }, effects: [{ type: 'stroke', params: { color: '#111827', width: 3 } }] },
    guidance: 'Speech-bubble boxes (white ellipses or rects with a thick black strokeColor), red and blue bursts, big uppercase words that pop. Slight tilt.',
    background: (f) => [fill('#fde047'), ...dots('#f59e0b', 14, f, 0.45), ...stripes('#ffffff', 8, f, 0.18, 20)],
  },
  {
    id: 'documental',
    label: t('Documental'),
    hint: t('Cine: franjas negras, color cálido y títulos sobrios'),
    palette: { background: '#0c0a09', surface: '#1c1917', ink: '#fafaf9', accent: '#fbbf24', accent2: '#fafaf9', muted: '#44403c' },
    font: { display: FONTS.serif, body: FONTS.sans, weight: 600 },
    text: { in: 'fade', unit: 'line', stagger: 0.2, duration: 0.8 },
    elementIn: 'fade',
    transitions: ['dissolve', 'fade'],
    caption: { look: 'plain', color: '#fafaf9', background: 'transparent' },
    scene3d: 'toon',
    finish: { color: { temperature: 0.15, contrast: 0.08, saturation: -0.1, vignette: 0.4 }, effects: [{ type: 'grain', params: { amount: 0.05, size: 1.5 } }] },
    guidance: 'Footage first. Lower thirds with a thin amber line, place and year as small caps text, slow fades and dissolves, letterbox bars. No bouncing.',
    // Vertical video has no room for cinema bars (the apps cover top and bottom): a warm, lit backdrop instead.
    background: (f) =>
      f.portrait
        ? [
            { ...fill('#0c0a09'), gradient: { colors: ['#292018', '#14100c', '#0c0a09'], angle: 90 } },
            { type: 'ellipse', x: 0.5, y: 0.42, width: 1.3, height: f.fy(1.3), color: '#fbbf24', opacity: 0.07, gradient: { colors: ['#fbbf24', 'rgba(251, 191, 36, 0)'], radial: true }, in: 'fade', out: 'none', animDuration: 1.2 },
            ...particles('#fde68a', 14, f, 0.25),
          ]
        : [fill('#0c0a09'), ...letterbox(f)],
  },
  {
    id: 'pixel',
    label: '8-bit',
    hint: t('Videojuego retro: píxeles, paleta corta y texto de máquina'),
    palette: { background: '#0f0f23', surface: '#1d2b53', ink: '#fff1e8', accent: '#ffec27', accent2: '#ff004d', muted: '#29adff' },
    font: { display: FONTS.mono, body: FONTS.mono, weight: 800, uppercase: true },
    text: { in: 'typewriter', unit: 'letter', stagger: 0.04, duration: 0.05 },
    elementIn: 'pop',
    elementLoop: 'float',
    transitions: ['wipe-left', 'wipe-right'],
    caption: { look: 'word-pop', color: '#fff1e8', background: '#1d2b53' },
    scene3d: 'pixel',
    finish: { effects: [{ type: 'pixelate', params: { size: 4 } }] },
    guidance: 'Square blocks only (rect, radius 0), a short palette (yellow, red, blue), monospace uppercase text typed letter by letter, score counters. Wipe transitions. 3D scenes use style pixel.',
    background: (f) => [fill('#0f0f23'), ...grid('#1d2b53', 16, f, 0.6), ...particles('#ffec27', 18, f, 0.8)],
  },
  {
    id: 'papel-pastel',
    label: t('Papel pastel'),
    hint: t('Papercraft suave: formas redondeadas en tonos pastel'),
    palette: { background: '#fdf2f8', surface: '#ffffff', ink: '#3b0764', accent: '#f472b6', accent2: '#60a5fa', muted: '#fbcfe8' },
    font: { display: FONTS.rounded, body: FONTS.rounded, weight: 800 },
    text: { in: 'pop', unit: 'word', stagger: 0.1, duration: 0.35 },
    elementIn: 'pop',
    elementLoop: 'float',
    shadows: true,
    transitions: ['slide-up', 'zoom-in'],
    caption: { look: 'word-pop', color: '#3b0764', background: '#ffffff' },
    scene3d: 'toon',
    finish: { color: { brightness: 0.03, saturation: -0.05 } },
    guidance: 'Rounded cards (radius 30+) with soft shadows, pastel circles floating, friendly rounded type. Pop and slide-up.',
    background: (f) => [fill('#fdf2f8'), ...blobs(['#fbcfe8', '#bfdbfe', '#ddd6fe'], f, 0.9)],
  },
  {
    id: 'brutalista',
    label: t('Brutalista'),
    hint: t('Bloques duros, negro y verde ácido, tipografía enorme'),
    palette: { background: '#f4f4f0', surface: '#000000', ink: '#000000', accent: '#c6ff00', accent2: '#ff3d00', muted: '#d4d4d4' },
    font: { display: FONTS.impact, body: FONTS.mono, weight: 900, uppercase: true },
    text: { in: 'slide', unit: 'line', stagger: 0.06, duration: 0.18 },
    elementIn: 'wipe-left',
    transitions: ['slide-left', 'slide-up'],
    caption: { look: 'karaoke', color: '#000000', background: '#c6ff00' },
    scene3d: 'toon',
    finish: { color: { contrast: 0.2 } },
    guidance: 'Hard-edged rectangles (radius 0) with thick black borders, giant uppercase words that fill the frame, an acid green highlight box. Fast cuts, no easing softness.',
    background: (f) => [fill('#f4f4f0'), ...frameBorder('#000000', f, 0.03, 0.01), { type: 'rect', x: 0.85, y: 0.12, width: 0.2, height: f.fy(0.06), color: '#c6ff00', in: 'wipe-left', out: 'none' }],
  },
  {
    id: 'lujo',
    label: t('Lujo'),
    hint: t('Negro y dorado, serif fina y movimientos lentos'),
    palette: { background: '#0a0a0a', surface: '#171717', ink: '#f5f0e6', accent: '#d4af37', accent2: '#f5f0e6', muted: '#3f3f46' },
    font: { display: FONTS.didone, body: FONTS.serif, weight: 400, uppercase: true },
    text: { in: 'blur', unit: 'letter', stagger: 0.04, duration: 0.6 },
    elementIn: 'fade',
    transitions: ['dissolve', 'zoom-out'],
    caption: { look: 'plain', color: '#f5f0e6', background: 'transparent' },
    scene3d: 'noir',
    finish: { color: { contrast: 0.1, saturation: -0.15, vignette: 0.5 }, effects: [{ type: 'glow', params: { color: '#d4af37', strength: 0.25, radius: 12 } }] },
    guidance: 'Wide-spaced thin uppercase serif, gold hairlines and a thin gold frame, slow blur-in letters, lots of black space. Dissolves.',
    background: (f) => [fill('#0a0a0a'), ...frameBorder('#d4af37', f, 0.05, 0.002), ...particles('#d4af37', 16, f, 0.35)],
  },
  {
    id: 'corporativo',
    label: t('Corporativo'),
    hint: t('Limpio y confiable: azul, gris claro y gráficos de datos'),
    palette: { background: '#f8fafc', surface: '#ffffff', ink: '#0f172a', accent: '#2563eb', accent2: '#14b8a6', muted: '#cbd5e1' },
    font: { display: FONTS.sans, body: FONTS.sans, weight: 700 },
    text: { in: 'rise', unit: 'word', stagger: 0.06, duration: 0.4 },
    elementIn: 'wipe-right',
    transitions: ['slide-left', 'fade'],
    caption: { look: 'plain', color: '#ffffff', background: 'rgba(15, 23, 42, 0.8)' },
    scene3d: 'toon',
    finish: {},
    guidance: 'White cards with a blue accent bar, counters and progress bars for numbers, step lists, lower thirds. Calm rise and slide.',
    background: (f) => [fill('#f8fafc'), ...dots('#cbd5e1', 22, f, 0.6), { type: 'rect', x: 0.5, y: 0.985, width: 1.04, height: f.fy(0.01), color: '#2563eb', in: 'wipe-right', out: 'none' }],
  },
  {
    id: 'vaporwave',
    label: t('Vaporwave'),
    hint: t('Atardecer synthwave: sol a franjas, horizonte cuadriculado, rosa y cian'),
    palette: { background: '#1e0b3a', surface: '#2e1065', ink: '#fdf4ff', accent: '#ff6ec7', accent2: '#3cf0ff', muted: '#581c87' },
    font: { display: FONTS.impact, body: FONTS.sans, weight: 900, uppercase: true },
    text: { in: 'zoom', unit: 'word', stagger: 0.12, duration: 0.35, loop: 'wave' },
    elementIn: 'rise',
    elementLoop: 'float',
    transitions: ['zoom-in', 'blur'],
    caption: { look: 'karaoke', color: '#fdf4ff', background: 'rgba(30, 11, 58, 0.6)', stroke: '#ff6ec7' },
    scene3d: 'toon',
    finish: { color: { saturation: 0.2, vignette: 0.35 }, effects: [{ type: 'glow', params: { color: '#ff6ec7', strength: 0.4, radius: 18 } }] },
    guidance: 'Chrome-pink uppercase titles with a wave loop, the striped sun and grid horizon behind, cyan accents. Zoom-in transitions.',
    background: (f) => [fill('#1e0b3a'), ...particles('#fdf4ff', 30, f, 0.5), ...sun(['#ff6ec7', '#ffb347'], '#1e0b3a', f), ...horizon('#3cf0ff', f)],
  },
  {
    id: 'pizarra',
    label: t('Pizarra'),
    hint: t('Clase en pizarra verde: tiza blanca y dibujos a mano'),
    palette: { background: '#1f3a2e', surface: '#24443a', ink: '#f8fafc', accent: '#fde68a', accent2: '#fca5a5', muted: '#3f6b5a' },
    font: { display: FONTS.chalk, body: FONTS.chalk, weight: 700 },
    text: { in: 'typewriter', unit: 'letter', stagger: 0.03, duration: 0.1 },
    elementIn: 'wipe-right',
    transitions: ['wipe-right', 'fade'],
    caption: { look: 'plain', color: '#f8fafc', background: 'transparent' },
    scene3d: 'toon',
    finish: { color: { vignette: 0.35, contrast: -0.05 }, effects: [{ type: 'grain', params: { amount: 0.08, size: 2.2 } }] },
    guidance: 'Handwritten chalk text written letter by letter, outlined shapes (transparent fill, white or yellow strokeColor) like hand drawings, arrows as thin rects. Great for explainers.',
    background: (f) => [fill('#1f3a2e'), ...frameBorder('#8b5a2b', f, 0.015, 0.02), ...stripes('#ffffff', 5, f, 0.03, -10)],
  },
  {
    id: 'organico',
    label: t('Orgánico'),
    hint: t('Natural y cálido: tierra, verde salvia y formas suaves'),
    palette: { background: '#f3eee3', surface: '#e8dfcc', ink: '#2f2a24', accent: '#7c9a6d', accent2: '#c2703d', muted: '#d6cbb5' },
    font: { display: FONTS.serif, body: FONTS.sans, weight: 700 },
    text: { in: 'rise', unit: 'word', stagger: 0.1, duration: 0.6 },
    elementIn: 'fade',
    elementLoop: 'float',
    transitions: ['dissolve', 'slide-up'],
    caption: { look: 'plain', color: '#2f2a24', background: 'rgba(243, 238, 227, 0.85)' },
    scene3d: 'toon',
    finish: { color: { temperature: 0.1, saturation: -0.1 }, effects: [{ type: 'grain', params: { amount: 0.05, size: 1.6 } }] },
    guidance: 'Soft round shapes in sage and terracotta drifting slowly, warm serif headlines, calm pacing. Good for wellness, food and nature.',
    background: (f) => [fill('#f3eee3'), ...blobs(['#c7d3bb', '#e9c9a8', '#d9cfba'], f, 0.85)],
  },
  {
    id: 'cristal',
    label: t('Cristal'),
    hint: t('Glassmorphism: tarjetas translúcidas sobre degradados de color'),
    palette: { background: '#0b1026', surface: 'rgba(255, 255, 255, 0.12)', ink: '#ffffff', accent: '#818cf8', accent2: '#34d399', muted: 'rgba(255, 255, 255, 0.25)' },
    font: { display: FONTS.sans, body: FONTS.sans, weight: 700 },
    text: { in: 'blur', unit: 'word', stagger: 0.08, duration: 0.4 },
    elementIn: 'zoom',
    elementLoop: 'float',
    shadows: true,
    transitions: ['blur', 'zoom-in'],
    caption: { look: 'karaoke', color: '#ffffff', background: 'rgba(255, 255, 255, 0.14)' },
    scene3d: 'toon',
    finish: { color: { saturation: 0.1, vignette: 0.25 } },
    guidance: 'Translucent white cards (surface color, radius 28, thin white strokeColor) floating over big colorful blurred blobs; app-like UI. Blur transitions.',
    background: (f) => [fill('#0b1026'), ...blobs(['#6366f1', '#ec4899', '#10b981'], f, 0.45)],
  },
  {
    id: 'tipografico',
    label: t('Tipográfico'),
    hint: t('Kinetic typography: solo palabras enormes en negro y amarillo'),
    palette: { background: '#0a0a0a', surface: '#facc15', ink: '#fafafa', accent: '#facc15', accent2: '#fafafa', muted: '#262626' },
    font: { display: FONTS.condensed, body: FONTS.sans, weight: 900, uppercase: true },
    text: { in: 'zoom', unit: 'word', stagger: 0.14, duration: 0.2, highlight: 'color' },
    elementIn: 'zoom',
    transitions: ['zoom-in', 'slide-up', 'zoom-out'],
    caption: { look: 'word-pop', color: '#fafafa', background: 'transparent', stroke: '#0a0a0a' },
    scene3d: 'noir',
    finish: { color: { contrast: 0.15 } },
    guidance: 'No pictures: each spoken phrase becomes 1-3 huge uppercase words that slam in on the beat, key word in yellow. Cut on every phrase.',
    background: () => [fill('#0a0a0a')],
  },
  {
    id: 'infantil',
    label: t('Infantil'),
    hint: t('Alegre y colorido: formas que rebotan y letras redondas'),
    palette: { background: '#e0f2fe', surface: '#ffffff', ink: '#1e3a8a', accent: '#f97316', accent2: '#22c55e', muted: '#fde68a' },
    font: { display: FONTS.rounded, body: FONTS.rounded, weight: 900 },
    text: { in: 'pop', unit: 'letter', stagger: 0.04, duration: 0.3, loop: 'wave' },
    elementIn: 'pop',
    elementLoop: 'wiggle',
    tilt: 6,
    transitions: ['zoom-in', 'slide-up'],
    caption: { look: 'word-pop', color: '#1e3a8a', background: '#ffffff' },
    scene3d: 'toon',
    finish: { color: { saturation: 0.2, brightness: 0.03 } },
    guidance: 'Bouncy colorful circles and stars (spin loop), rounded letters popping one by one with a wave, big friendly numbers. Zoom and slide-up.',
    background: (f) => [fill('#e0f2fe'), ...particles('#f97316', 10, f, 0.7), ...particles('#22c55e', 10, f, 0.7), ...blobs(['#fde68a', '#fbcfe8'], f, 0.6)],
  },
  {
    id: 'terminal',
    label: t('Terminal hacker'),
    hint: t('Pantalla verde de consola: código, cursor y líneas de barrido'),
    palette: { background: '#020a02', surface: '#062006', ink: '#4ade80', accent: '#86efac', accent2: '#facc15', muted: '#14532d' },
    font: { display: FONTS.mono, body: FONTS.mono, weight: 700 },
    text: { in: 'typewriter', unit: 'letter', stagger: 0.03, duration: 0.02 },
    elementIn: 'wipe-down',
    transitions: ['slide-down', 'fade'],
    caption: { look: 'plain', color: '#4ade80', background: 'rgba(2, 10, 2, 0.8)' },
    scene3d: 'pixel',
    finish: { color: { contrast: 0.1 }, effects: [{ type: 'glow', params: { color: '#4ade80', strength: 0.4, radius: 10 } }] },
    guidance: 'Text typed in green monospace starting with "> ", a blinking block cursor (small rect with pulse loop), counters as percentages. Wipe-down cuts.',
    background: (f) => [fill('#020a02'), ...scanlines('#4ade80', 70, 0.05, f), { type: 'rect', x: 0.06, y: 0.08, width: 0.02, height: f.fy(0.035), color: '#4ade80', loop: 'pulse', in: 'none', out: 'none' }],
  },
  {
    id: 'deportivo',
    label: t('Deportivo'),
    hint: t('Energía de estadio: diagonales, rojo y negro, cortes rápidos'),
    palette: { background: '#0b0b0b', surface: '#1a1a1a', ink: '#ffffff', accent: '#ef4444', accent2: '#facc15', muted: '#3f3f3f' },
    font: { display: FONTS.condensed, body: FONTS.sans, weight: 900, uppercase: true },
    text: { in: 'slide', unit: 'word', stagger: 0.06, duration: 0.2 },
    elementIn: 'slide-right',
    transitions: ['slide-left', 'zoom-in', 'wipe-right'],
    caption: { look: 'word-pop', color: '#ffffff', background: 'transparent', stroke: '#000000' },
    scene3d: 'toon',
    finish: { color: { contrast: 0.18, saturation: 0.15, vignette: 0.3 } },
    guidance: 'Slanted red and yellow bars (rotation -12°) that slide in, huge condensed italic-like uppercase scores and stats, counters. Fast slide and zoom cuts on the beat.',
    background: (f) => [fill('#0b0b0b'), ...stripes('#ef4444', 4, f, 0.25, -12), ...stripes('#facc15', 2, f, 0.15, -12)],
  },
];

export const DEFAULT_VIDEO_STYLE = 'futurista';

export function videoStyle(id: string) {
  return VIDEO_STYLES.find((style) => style.id === id);
}

/** Elements of the animated background of a style, ready for a motion clip. */
export function styleBackgroundElements(style: VideoStyle, format: StudioFormat, makeId: () => string): MotionElement[] {
  return style.background(styleFrame(format)).map((element) => ({ x: 0.5, y: 0.5, width: 1, height: 1, ...element, id: makeId() }) as MotionElement);
}

const isFullFrame = (element: MotionElement) => element.width >= 0.95 && element.height >= 0.95;

/**
 * Recolors an edit in a style: texts take its ink, font and text animation; highlights and shapes
 * its accents; captions its caption look; transitions its transition list; 3D scenes its scene
 * style. Clips the style generated (backgrounds, finishing layers) are left to the caller.
 */
export function restyleClips(clips: EditorClip[], style: VideoStyle): EditorClip[] {
  const { palette, font } = style;
  const shapeColors = [palette.accent, palette.accent2, palette.surface];
  let transitionIndex = 0;
  const nextTransition = () => style.transitions[transitionIndex++ % style.transitions.length];
  return clips.map((clip) => {
    let next: EditorClip = clip;
    if (clip.transitionIn) {
      next = { ...next, transitionIn: { ...clip.transitionIn, type: nextTransition() } };
    }
    if (clip.transitionOut) {
      next = { ...next, transitionOut: { ...clip.transitionOut, type: nextTransition() } };
    }
    if (clip.kind === 'text') {
      if (clip.caption) {
        return {
          ...next,
          color: style.caption.color,
          background: style.caption.background,
          textStyle: { ...clip.textStyle, fontFamily: font.body, fontWeight: Math.max(600, Math.min(900, font.weight)), box: style.caption.background !== 'transparent', strokeColor: style.caption.stroke, strokeWidth: style.caption.stroke ? 0.12 : clip.textStyle?.strokeWidth },
          // Key words take the style's accent.
          ...(clip.textAnimation?.keywords?.length ? { textAnimation: { ...clip.textAnimation, keywordColor: palette.accent } } : {}),
        };
      }
      return { ...next, color: palette.ink, textStyle: { ...clip.textStyle, fontFamily: font.display, fontWeight: font.weight }, textAnimation: clip.textAnimation ? { ...clip.textAnimation, ...style.text, highlightColor: palette.accent } : clip.textAnimation };
    }
    if (clip.kind === 'motion' && clip.motion) {
      if (clip.name.startsWith(STYLE_BACKGROUND_NAME)) {
        return next;
      }
      // Code and browser windows keep their own look (monospace, syntax colors, a white page); only the accent follows the style.
      if (clip.motion.template === 'code' || clip.motion.template === 'browser') {
        return { ...next, motion: { ...clip.motion, elements: clip.motion.elements.map((element) => (element.id === 'accent' || element.id.startsWith('bullet-') ? { ...element, color: palette.accent } : element)) } };
      }
      // Illustrated scenes keep their white cards, dark text and green/red marks; only what sits on
      // the background (ink) and the accents follow the palette, and titles take the style's font.
      if (clip.motion.template && SCENE_TEMPLATE_IDS.has(clip.motion.template)) {
        const elements = clip.motion.elements.map((element): MotionElement => {
          if (element.paint === 'accent') {
            // Lights fade the accent out; badges and panels are a lit duotone of it.
            const gradient = element.gradient ? (element.gradient.radial ? { ...element.gradient, colors: [palette.accent, clear(palette.accent)] } : badgeGradient(palette.accent)) : undefined;
            const strokeColor = element.strokeColor && element.strokeColor !== '#ffffff' ? palette.accent : element.strokeColor;
            return { ...element, color: element.color === 'transparent' ? element.color : palette.accent, strokeColor, ...(gradient ? { gradient } : {}) };
          }
          if (element.paint === 'ink') {
            const text = element.type === 'text' && font.uppercase && element.text ? element.text.toUpperCase() : element.text;
            return { ...element, color: palette.ink, ...(element.type === 'text' ? { text, fontFamily: font.display, fontWeight: font.weight, strokeColor: style.textStroke?.color, strokeWidth: style.textStroke?.width } : {}) };
          }
          return element;
        });
        return { ...next, motion: { ...clip.motion, elements } };
      }
      let shapeIndex = 0;
      const elements = clip.motion.elements.map((element, index): MotionElement => {
        const tilt = style.tilt ? ((index % 3) - 1) * style.tilt : 0;
        if (element.type === 'text' || element.type === 'counter') {
          const text = font.uppercase && element.text && element.type === 'text' ? element.text.toUpperCase() : element.text;
          return {
            ...element,
            text,
            color: palette.ink,
            fontFamily: font.display,
            fontWeight: font.weight,
            strokeColor: style.textStroke?.color,
            strokeWidth: style.textStroke?.width,
            rotation: style.tilt ? tilt * 0.4 : element.rotation,
            textAnimation: element.textAnimation ? { ...element.textAnimation, ...style.text, highlightColor: palette.accent } : element.textAnimation,
            in: element.in && element.in !== 'none' ? style.elementIn : element.in,
          };
        }
        if (isFullFrame(element)) {
          return { ...element, color: element.color === 'transparent' ? element.color : palette.background };
        }
        const color = element.color === 'transparent' ? 'transparent' : shapeColors[shapeIndex++ % shapeColors.length];
        return {
          ...element,
          color,
          strokeColor: element.strokeColor ? palette.accent : element.strokeColor,
          trackColor: element.type === 'progress' ? palette.muted : element.trackColor,
          shadow: style.shadows ?? element.shadow,
          rotation: style.tilt && element.type !== 'progress' ? (element.rotation ?? 0) + tilt : element.rotation,
          in: element.in && element.in !== 'none' ? style.elementIn : element.in,
          loop: element.loop && element.loop !== 'none' && style.elementLoop ? style.elementLoop : element.loop,
        };
      });
      const scene3d = clip.motion.scene3d ? { ...clip.motion.scene3d, style: style.scene3d } : undefined;
      return { ...next, motion: { ...clip.motion, elements, ...(scene3d ? { scene3d } : {}), template: clip.motion.template } };
    }
    return next;
  });
}

/** Names of the clips a style adds, so applying another style replaces them. */
export const STYLE_BACKGROUND_NAME = 'Fondo de estilo';
export const STYLE_FINISH_NAME = 'Acabado de estilo';

/** What the AI needs to build scenes in a style (list_video_styles). */
export function describeStyle(style: VideoStyle) {
  return {
    id: style.id,
    label: style.label,
    hint: style.hint,
    palette: style.palette,
    fonts: { display: style.font.display, body: style.font.body, weight: style.font.weight, uppercase: Boolean(style.font.uppercase) },
    textAnimation: style.text,
    elementIn: style.elementIn,
    elementLoop: style.elementLoop ?? 'none',
    transitions: style.transitions,
    captionLook: style.caption.look,
    scene3dStyle: style.scene3d,
    guidance: style.guidance,
  };
}
