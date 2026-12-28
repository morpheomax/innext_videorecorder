/**
 * Motion engine drawing: kinetic text and motion graphic scenes. Used by composition.ts, so the
 * preview and the export draw exactly the same frames. Timing comes from model/motion.ts.
 */
import { activeTimedWord, activeWordIndex, counterText, elementStateAt, hasTextAnimation, progressFill, splitGraphemes, unitStateAt } from '../../features/editor/model/motion/motion';
import { clamp } from '../../features/editor/model/timeline/timeline-utils';
import type { EditorClip, MotionElement, TextAnimation } from '../../features/editor/types';
import type { Canvas2D, FrameSize } from './composition';
import { flashAt, pixelBlock, type Scene3D } from '../../features/editor/model/motion/scene3d';
import { renderExplainer3D, renderScene3D } from './scene3d/runtime';
import { lottieFrame } from './lottie-runtime';
import { TOON_HEIGHT, TOON_WIDTH, type ToonPose } from './scene3d/toon';
import { drawPresenterArt } from './presenter-art';
import { ICON_PATHS, isIconName } from '../../features/editor/model/motion/icons';
import { DEFAULT_KEYWORD_COLOR, keywordInk, keywordKey, keywordKeys } from '../../features/editor/model/captions/keywords';

const DEFAULT_FONT = 'Inter, system-ui, sans-serif';
/** Same metrics as plain text clips, so selection boxes match. */
const LINE_HEIGHT = 1.22;
const PADDING = 0.45;

/** A text block with every size already in canvas pixels. */
export interface TextSpec {
  text: string;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  color: string;
  align: 'left' | 'center' | 'right';
  maxWidth: number;
  /** Width the alignment refers to (a motion element's box); defaults to the widest line. */
  alignWidth?: number;
  strokeColor?: string;
  /** Relative to the font size. */
  strokeWidth?: number;
  shadow?: boolean;
  /** Box color behind the text, or null for none. */
  box: string | null;
  animation?: TextAnimation;
  /** Fraction of characters shown (typewriter keyframes). */
  reveal?: number;
  /** When each word is said (captions from speech), seconds like `time`. Used when the count matches. */
  wordTimes?: Array<{ start: number; end: number }>;
  /** Seconds into the text and its length, for the animation. */
  time: number;
  length: number;
}

interface TextUnit {
  text: string;
  /** Offset from the line start. */
  x: number;
  width: number;
  wordIndex: number;
  charStart: number;
}

interface WordBox {
  line: number;
  x: number;
  width: number;
}

export interface KineticLayout {
  lines: Array<{ text: string; width: number; units: TextUnit[] }>;
  words: string[];
  wordBoxes: WordBox[];
  fontSize: number;
  lineHeight: number;
  boxWidth: number;
  boxHeight: number;
  padding: number;
  font: string;
  totalChars: number;
}

function wrapLine(ctx: Canvas2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [''];
  }
  const lines: string[] = [];
  // Leading indentation (code lines) stays: the layout turns it into an offset.
  let current = (text.match(/^\s+/)?.[0] ?? '') + words[0];
  for (const word of words.slice(1)) {
    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

export function layoutKineticText(ctx: Canvas2D, spec: TextSpec): KineticLayout {
  const font = `${spec.fontWeight} ${spec.fontSize}px ${spec.fontFamily}`;
  const unit = spec.animation?.unit ?? 'word';
  ctx.save();
  ctx.font = font;
  const texts = spec.text.split('\n').flatMap((line) => wrapLine(ctx, line, spec.maxWidth));
  // Key words get room on each side for their box.
  const keys = keywordKeys(spec.animation?.keywords);
  const keyGap = keys.size > 0 && unit !== 'line' ? spec.fontSize * 0.2 : 0;
  const words: string[] = [];
  const wordBoxes: WordBox[] = [];
  let charCursor = 0;
  const lines = texts.map((text, lineIndex) => {
    const units: TextUnit[] = [];
    const tokens = text.split(/(\s+)/);
    const firstWord = tokens.find((token) => token && !/^\s+$/.test(token));
    const lastWord = [...tokens].reverse().find((token) => token && !/^\s+$/.test(token));
    let extra = 0;
    const measure = (value: string) => ctx.measureText(value).width + extra;
    let prefix = '';
    let lineChar = charCursor;
    const lineUnits: TextUnit[] = [];
    for (const token of tokens) {
      if (!token) {
        continue;
      }
      if (/^\s+$/.test(token)) {
        prefix += token;
        lineChar += token.length;
        continue;
      }
      const wordIndex = words.length;
      const isKey = keyGap > 0 && keys.has(keywordKey(token));
      if (isKey && token !== firstWord) {
        extra += keyGap;
      }
      const x = measure(prefix);
      const wordWidth = ctx.measureText(token).width;
      words.push(token);
      wordBoxes.push({ line: lineIndex, x, width: wordWidth });
      if (unit === 'letter') {
        let letterPrefix = prefix;
        let letterChar = lineChar;
        for (const grapheme of splitGraphemes(token)) {
          units.push({ text: grapheme, x: measure(letterPrefix), width: ctx.measureText(grapheme).width, wordIndex, charStart: letterChar });
          letterPrefix += grapheme;
          letterChar += grapheme.length;
        }
      } else if (unit === 'word') {
        units.push({ text: token, x, width: wordWidth, wordIndex, charStart: lineChar });
      } else {
        lineUnits.push({ text: token, x, width: wordWidth, wordIndex, charStart: lineChar });
      }
      prefix += token;
      lineChar += token.length;
      if (isKey && token !== lastWord) {
        extra += keyGap;
      }
    }
    const width = ctx.measureText(text).width + extra;
    charCursor = lineChar + 1;
    if (unit === 'line') {
      units.push({ text, x: 0, width, wordIndex: lineUnits[0]?.wordIndex ?? words.length, charStart: lineUnits[0]?.charStart ?? lineChar });
    }
    return { text, width, units };
  });
  ctx.restore();
  const textWidth = Math.max(...lines.map((line) => line.width), spec.fontSize);
  const padding = spec.fontSize * PADDING;
  const lineHeight = spec.fontSize * LINE_HEIGHT;
  return {
    lines,
    words,
    wordBoxes,
    fontSize: spec.fontSize,
    lineHeight,
    boxWidth: textWidth + padding * 2,
    boxHeight: lines.length * lineHeight + padding * 2 - (lineHeight - spec.fontSize),
    padding,
    font,
    totalChars: Math.max(0, charCursor - 1),
  };
}

function roundRectPath(ctx: Canvas2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if ('roundRect' in ctx && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, width, height, r);
  } else {
    (ctx as CanvasRenderingContext2D).rect(x, y, width, height);
  }
}

/** Adds a blur to whatever filter the context already has (clip color looks, blur). */
function withBlur(baseFilter: string, px: number) {
  if (px < 0.1) {
    return baseFilter;
  }
  return `${baseFilter && baseFilter !== 'none' ? `${baseFilter} ` : ''}blur(${px.toFixed(2)}px)`;
}

/** Draws a text block centered on the current origin. Returns its layout. */
export function drawTextBlock(ctx: Canvas2D, spec: TextSpec): KineticLayout {
  const layout = layoutKineticText(ctx, spec);
  const animation = spec.animation && hasTextAnimation(spec.animation) ? spec.animation : null;
  const unitCount = layout.lines.reduce((sum, line) => sum + line.units.length, 0);
  const revealed = spec.reveal !== undefined && spec.reveal < 1 ? Math.round(layout.totalChars * Math.max(0, spec.reveal)) : Number.POSITIVE_INFINITY;
  const innerWidth = spec.alignWidth ?? layout.boxWidth - layout.padding * 2;
  const firstY = -((layout.lines.length - 1) * layout.lineHeight) / 2;
  const lineStart = (width: number) => (spec.align === 'left' ? -innerWidth / 2 : spec.align === 'right' ? innerWidth / 2 - width : -width / 2);
  const timed = spec.wordTimes && spec.wordTimes.length === layout.words.length ? spec.wordTimes : null;
  const active = animation && animation.highlight && animation.highlight !== 'none' ? (timed ? activeTimedWord(timed, spec.time) : activeWordIndex(layout.words, spec.time, spec.length)) : -1;
  const baseFilter = String(ctx.filter ?? 'none');
  const keys = keywordKeys(animation?.keywords);
  const isKey = keys.size > 0 ? layout.words.map((word) => keys.has(keywordKey(word))) : [];
  const keyColor = animation?.keywordColor ?? DEFAULT_KEYWORD_COLOR;
  const keyInk = keywordInk(keyColor);
  const keyPad = layout.fontSize * 0.14;
  const keyBox = (x: number, y: number, width: number) => {
    ctx.fillStyle = keyColor;
    roundRectPath(ctx, x - keyPad, y - layout.fontSize * 0.64, width + keyPad * 2, layout.fontSize * 1.28, layout.fontSize * 0.16);
    ctx.fill();
  };

  // Unit states first: the box follows the most visible unit.
  let index = 0;
  const wordUnits = animation?.unit === 'word' || animation?.unit === undefined;
  const states = layout.lines.map((line) => line.units.map((unit) => (animation ? unitStateAt(animation, index++, unitCount, spec.time, spec.length, timed && wordUnits ? timed[unit.wordIndex]?.start : undefined) : null)));
  const envelope = animation ? Math.max(0, ...states.flat().map((state) => state?.alpha ?? 0)) : 1;

  if (spec.box && envelope > 0.001) {
    ctx.save();
    ctx.globalAlpha *= envelope;
    ctx.fillStyle = spec.box;
    roundRectPath(ctx, -layout.boxWidth / 2, -layout.boxHeight / 2, layout.boxWidth, layout.boxHeight, layout.fontSize * 0.18);
    ctx.fill();
    ctx.restore();
  }

  if (animation?.highlight === 'box' && active >= 0) {
    const word = layout.wordBoxes[active];
    const line = layout.lines[word.line];
    const unitIndex = line.units.findIndex((unit) => unit.wordIndex === active);
    const state = unitIndex >= 0 ? states[word.line][unitIndex] : null;
    const alpha = state?.alpha ?? 1;
    if (alpha > 0.001) {
      const pad = layout.fontSize * 0.08;
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.fillStyle = animation.highlightColor ?? '#facc15';
      roundRectPath(ctx, lineStart(line.width) + word.x - pad, firstY + word.line * layout.lineHeight - layout.fontSize * 0.62, word.width + pad * 2, layout.fontSize * 1.24, layout.fontSize * 0.2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Key words animated by letter or line: a fixed box behind the whole word, shown with its first unit.
  if (isKey.length > 0 && wordUnits === false) {
    layout.wordBoxes.forEach((word, wordIndex) => {
      if (!isKey[wordIndex]) {
        return;
      }
      const line = layout.lines[word.line];
      const unitIndex = line.units.findIndex((unit) => unit.wordIndex === wordIndex || (animation?.unit === 'line' && unit.wordIndex <= wordIndex));
      const state = unitIndex >= 0 ? states[word.line][unitIndex] : null;
      const alpha = state?.alpha ?? 1;
      const firstChar = line.units[unitIndex]?.charStart ?? 0;
      if (alpha > 0.001 && firstChar < revealed) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        keyBox(lineStart(line.width) + word.x, firstY + word.line * layout.lineHeight, word.width);
        ctx.restore();
      }
    });
  }

  ctx.font = layout.font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (spec.shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = layout.fontSize * 0.25;
    ctx.shadowOffsetY = layout.fontSize * 0.06;
  }

  layout.lines.forEach((line, lineIndex) => {
    const startX = lineStart(line.width);
    const y = firstY + lineIndex * layout.lineHeight;
    line.units.forEach((unit, unitIndex) => {
      if (unit.charStart >= revealed) {
        return;
      }
      const state = states[lineIndex][unitIndex];
      if (state && state.alpha <= 0.001) {
        return;
      }
      const highlighted = animation?.highlight === 'color' && unit.wordIndex === active;
      const keyword = isKey[unit.wordIndex] === true && animation?.unit !== 'line';
      ctx.save();
      if (state) {
        ctx.globalAlpha *= clamp(state.alpha, 0, 1);
        ctx.translate(startX + unit.x + unit.width / 2 + state.dx * layout.fontSize, y + state.dy * layout.fontSize);
        ctx.rotate((state.rotation * Math.PI) / 180);
        ctx.scale(state.scale, state.scale);
        ctx.filter = withBlur(baseFilter, state.blur * layout.fontSize);
      } else {
        ctx.translate(startX + unit.x + unit.width / 2, y);
      }
      if (keyword) {
        // The box moves with the word (pop, rise...); the word reads on it without outline.
        if (wordUnits) {
          ctx.save();
          ctx.shadowColor = 'transparent';
          keyBox(-unit.width / 2, 0, unit.width);
          ctx.restore();
        }
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = keyInk;
        ctx.fillText(unit.text, -unit.width / 2, 0);
        ctx.restore();
        return;
      }
      if (spec.strokeWidth && spec.strokeWidth > 0) {
        ctx.lineWidth = layout.fontSize * spec.strokeWidth;
        ctx.strokeStyle = spec.strokeColor ?? '#000000';
        ctx.strokeText(unit.text, -unit.width / 2, 0);
      }
      ctx.fillStyle = highlighted ? animation?.highlightColor ?? '#34d399' : spec.color;
      ctx.fillText(unit.text, -unit.width / 2, 0);
      ctx.restore();
    });
  });
  return layout;
}

// ----- motion scenes -----

interface SceneTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

function elementTextSpec(element: MotionElement, text: string, frame: FrameSize, time: number, length: number, animation?: TextAnimation): TextSpec {
  const unit = frame.width / frame.baseWidth;
  return {
    text,
    fontSize: Math.max(4, (element.fontSize ?? 48) * unit),
    fontWeight: element.fontWeight ?? 700,
    fontFamily: element.fontFamily ?? DEFAULT_FONT,
    color: element.color ?? '#ffffff',
    align: element.align ?? 'center',
    maxWidth: Math.max(10, element.width * frame.width),
    alignWidth: Math.max(10, element.width * frame.width),
    strokeColor: element.strokeColor,
    strokeWidth: element.strokeWidth,
    shadow: element.shadow,
    box: null,
    animation,
    time,
    length,
  };
}

/** Scene time and length of a motion clip: splits keep the animation continuous. */
export function sceneClock(clip: EditorClip, mediaTime: number) {
  return { time: mediaTime, length: Math.max(0.01, clip.trimEnd) };
}

function applySceneTransform(ctx: Canvas2D, frame: FrameSize, transform: SceneTransform, anchorX: number, anchorY: number) {
  ctx.translate(frame.width * transform.x, frame.height * transform.y);
  ctx.rotate((transform.rotation * Math.PI) / 180);
  ctx.scale(transform.scale, transform.scale);
  ctx.translate(-frame.width * (0.5 + anchorX), -frame.height * (0.5 + anchorY));
}

const iconPaths = new Map<string, Path2D | null>();

/** Parsed icon path, cached (null when the name is unknown or Path2D is missing). */
function iconPath(name: string) {
  if (!iconPaths.has(name)) {
    iconPaths.set(name, isIconName(name) && typeof Path2D !== 'undefined' ? new Path2D(ICON_PATHS[name]) : null);
  }
  return iconPaths.get(name)!;
}

function drawElement(ctx: Canvas2D, element: MotionElement, frame: FrameSize, time: number, sceneLength: number) {
  const state = elementStateAt(element, time, sceneLength);
  if (!state.visible || state.alpha <= 0.001) {
    return;
  }
  const unit = frame.width / frame.baseWidth;
  const width = element.width * frame.width;
  const height = element.height * frame.height;
  ctx.save();
  ctx.globalAlpha *= clamp(state.alpha, 0, 1);
  ctx.translate((element.x + state.dx) * frame.width, (element.y + state.dy) * frame.height);
  ctx.rotate((state.rotation * Math.PI) / 180);
  ctx.scale(state.scale, state.scale);

  if (state.reveal) {
    // Text can be taller than its box: wipes only limit the axis they move along.
    const isText = element.type === 'text' || element.type === 'counter';
    const tall = isText ? Math.max(height, (element.fontSize ?? 48) * unit * 4) : height;
    const wide = isText ? Math.max(width, frame.width) : width;
    const { x0, x1, y0, y1 } = state.reveal;
    const horizontal = x0 > 0 || x1 < 1;
    const vertical = y0 > 0 || y1 < 1;
    ctx.beginPath();
    ctx.rect(horizontal ? -width / 2 + x0 * width : -wide / 2, vertical ? -height / 2 + y0 * height : -tall / 2, horizontal ? (x1 - x0) * width : wide, vertical ? (y1 - y0) * height : tall);
    ctx.clip();
  }

  if (element.shadow && element.type !== 'text' && element.type !== 'counter') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 18 * unit;
    ctx.shadowOffsetY = 6 * unit;
  }

  const radius = (element.radius ?? 0) * unit;
  const fill = element.color && element.color !== 'transparent' ? element.color : null;
  switch (element.type) {
    case 'rect':
    case 'ellipse': {
      ctx.beginPath();
      if (element.type === 'ellipse') {
        ctx.ellipse(0, 0, Math.max(0.5, width / 2), Math.max(0.5, height / 2), 0, 0, Math.PI * 2);
      } else {
        roundRectPath(ctx, -width / 2, -height / 2, width, height, radius);
      }
      const gradient = element.gradient && element.gradient.colors.length > 1 ? shapeGradient(ctx, element.gradient, width, height) : null;
      if (gradient || fill) {
        ctx.fillStyle = gradient ?? fill!;
        ctx.fill();
      }
      if (element.strokeWidth && element.strokeWidth > 0) {
        ctx.shadowColor = 'transparent';
        ctx.lineWidth = element.strokeWidth * unit;
        ctx.strokeStyle = element.strokeColor ?? '#ffffff';
        ctx.stroke();
      }
      break;
    }
    case 'progress': {
      ctx.fillStyle = element.trackColor ?? 'rgba(255, 255, 255, 0.2)';
      roundRectPath(ctx, -width / 2, -height / 2, width, height, radius);
      ctx.fill();
      const filled = width * progressFill(element, state.localTime, state.length);
      if (filled > 0.5) {
        ctx.fillStyle = fill ?? '#34d399';
        roundRectPath(ctx, -width / 2, -height / 2, filled, height, radius);
        ctx.fill();
      }
      break;
    }
    case 'text':
      drawTextBlock(ctx, elementTextSpec(element, element.text ?? '', frame, state.localTime, state.length, element.textAnimation));
      break;
    case 'counter':
      drawTextBlock(ctx, elementTextSpec(element, counterText(element, state.localTime), frame, state.localTime, state.length));
      break;
    case 'icon': {
      const path = element.icon ? iconPath(element.icon) : null;
      if (path) {
        // Line icons live on a 24-unit grid: fit it in the element's box, keeping it square.
        const size = Math.min(width, height);
        ctx.scale(size / 24, size / 24);
        ctx.translate(-12, -12);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = element.strokeWidth && element.strokeWidth > 0 ? Math.min(element.strokeWidth, 6) : 2;
        ctx.strokeStyle = fill ?? '#ffffff';
        ctx.stroke(path);
      }
      break;
    }
    case 'character': {
      const art = presenterFrame(element, state.localTime);
      if (art) {
        // The character stands in its box: fit by height, feet on the bottom edge.
        const fit = Math.min(width / TOON_WIDTH, height / TOON_HEIGHT);
        const bounce = element.pose === 'celebrate' ? Math.abs(Math.sin(state.localTime * 7)) * 0.05 : Math.sin(state.localTime * 2.4) * 0.008;
        ctx.translate(0, height / 2 - bounce * height);
        if (element.flip) {
          ctx.scale(-1, 1);
        }
        ctx.drawImage(art, (-TOON_WIDTH * fit) / 2, -TOON_HEIGHT * fit, TOON_WIDTH * fit, TOON_HEIGHT * fit);
      }
      break;
    }
    case 'lottie': {
      const sticker = element.lottie ? lottieFrame(element.lottie.data, state.localTime, element.speed ?? 1, element.repeat !== false) : null;
      if (sticker) {
        // Contain: the animation keeps its proportions inside the element's box.
        const fit = Math.min(width / sticker.width, height / sticker.height);
        ctx.drawImage(sticker.image, (-sticker.width * fit) / 2, (-sticker.height * fit) / 2, sticker.width * fit, sticker.height * fit);
      }
      break;
    }
  }
  ctx.restore();
}

// ----- cartoon presenter -----

const presenterCache = new Map<string, OffscreenCanvas | HTMLCanvasElement>();

function toonCanvas() {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(TOON_WIDTH, TOON_HEIGHT);
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = TOON_WIDTH;
    canvas.height = TOON_HEIGHT;
    return canvas;
  }
  return null;
}

/** Arms, face and mouth of a pose at a time (waving and talking move). */
export function presenterPoseAt(element: MotionElement, time: number): ToonPose {
  const pose = element.pose ?? 'talk';
  const talking = pose === 'talk' || pose === 'point' || pose === 'wave';
  // Mouth flaps about 7 times a second while talking; a blink every ~3.3 s.
  const open = talking && Math.floor(time * 7) % 2 === 0;
  const blink = time % 3.3 > 3.18;
  const wave = Math.round(Math.sin(time * 9) * 3) / 3;
  const arms =
    pose === 'point'
      ? { left: 0.15, right: 1.95 }
      : pose === 'wave'
        ? { left: 0.15, right: 2.55 + wave * 0.35 }
        : pose === 'celebrate'
          ? { left: 2.6, right: 2.6 }
          : pose === 'think'
            ? { left: 0.15, right: 0.55 }
            : { left: 0.18, right: 0.18 };
  const face = element.face ?? (pose === 'celebrate' ? 'laugh' : pose === 'think' ? 'thinking' : 'happy');
  return { face: open && face === 'happy' ? 'talking' : face, step: 0, open, blink, arms };
}

/** The presenter drawn for a time, cached per distinct pose. */
function presenterFrame(element: MotionElement, time: number) {
  const pose = presenterPoseAt(element, time);
  const look = element.character ?? {};
  const key = JSON.stringify([look, pose]);
  let canvas = presenterCache.get(key);
  if (!canvas) {
    const made = toonCanvas();
    const ctx = made?.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;
    if (!made || !ctx) {
      return null;
    }
    drawPresenterArt(ctx, { color: look.color ?? '#3b82f6', skin: look.skin, hair: look.hair }, pose);
    if (presenterCache.size > 240) {
      presenterCache.clear();
    }
    presenterCache.set(key, made);
    canvas = made;
  }
  return canvas;
}

let pixelCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;

/** The 3D world for the scene style: cartoon as rendered, 8-bit through a tiny canvas, noir in grey. */
function drawWorld(ctx: Canvas2D, world: Scene3D, time: number, frame: FrameSize) {
  if (world.style === 'pixel') {
    const block = pixelBlock(frame.width);
    const width = Math.max(2, Math.round(frame.width / block));
    const height = Math.max(2, Math.round(frame.height / block));
    const image = renderScene3D(world, time, width, height);
    if (!image) {
      return;
    }
    pixelCanvas ??= typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    if (pixelCanvas.width !== width || pixelCanvas.height !== height) {
      pixelCanvas.width = width;
      pixelCanvas.height = height;
    }
    const small = pixelCanvas.getContext('2d') as Canvas2D | null;
    if (!small) {
      return;
    }
    small.drawImage(image, 0, 0, width, height);
    // A short palette: 6 levels per channel.
    const pixels = small.getImageData(0, 0, width, height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.round(data[i] / 51) * 51;
      data[i + 1] = Math.round(data[i + 1] / 51) * 51;
      data[i + 2] = Math.round(data[i + 2] / 51) * 51;
    }
    small.putImageData(pixels, 0, 0);
    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(pixelCanvas, 0, 0, frame.width, frame.height);
    ctx.imageSmoothingEnabled = smoothing;
    return;
  }
  const image = renderScene3D(world, time, frame.width, frame.height);
  if (!image) {
    return;
  }
  if (world.style === 'noir') {
    const filter = ctx.filter;
    ctx.filter = `${filter && filter !== 'none' ? `${filter} ` : ''}grayscale(1) contrast(1.35) brightness(0.95)`;
    ctx.drawImage(image, 0, 0, frame.width, frame.height);
    ctx.filter = filter;
    return;
  }
  ctx.drawImage(image, 0, 0, frame.width, frame.height);
}

/** Draws a motion clip's scene with the clip transform (position, scale, rotation, anchor). */
/** Gradient over a shape centered on the origin (see MotionElement.gradient). */
function shapeGradient(ctx: Canvas2D, spec: NonNullable<MotionElement['gradient']>, width: number, height: number) {
  let gradient: CanvasGradient;
  if (spec.radial) {
    gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(width, height) / 2);
  } else {
    const angle = ((spec.angle ?? 90) * Math.PI) / 180;
    const dx = (Math.cos(angle) * width) / 2;
    const dy = (Math.sin(angle) * height) / 2;
    gradient = ctx.createLinearGradient(-dx, -dy, dx, dy);
  }
  spec.colors.forEach((color, index) => gradient.addColorStop(index / (spec.colors.length - 1), color));
  return gradient;
}

export function drawMotionScene(ctx: Canvas2D, clip: EditorClip, mediaTime: number, frame: FrameSize, transform: SceneTransform, anchorX: number, anchorY: number) {
  const elements = clip.motion?.elements ?? [];
  const world = clip.motion?.scene3d;
  const explainer = clip.motion?.explainer3d;
  if (elements.length === 0 && !world && !explainer) {
    return;
  }
  const { time, length } = sceneClock(clip, mediaTime);
  ctx.save();
  applySceneTransform(ctx, frame, transform, anchorX, anchorY);
  if (explainer) {
    const image = renderExplainer3D(explainer, time, length, frame.width, frame.height);
    if (image) {
      ctx.drawImage(image, 0, 0, frame.width, frame.height);
    }
  }
  if (world) {
    drawWorld(ctx, world, time, frame);
    const flash = flashAt(world, time);
    if (flash > 0) {
      ctx.save();
      ctx.globalAlpha = flash;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, frame.width, frame.height);
      ctx.restore();
    }
  }
  const drift = clip.motion?.drift ?? 0;
  if (drift > 0) {
    // Slow push in on the scene, eased so it starts and ends gently.
    const progress = clamp(time / length, 0, 1);
    const zoom = 1 + drift * (progress * progress * (3 - 2 * progress));
    ctx.translate(frame.width / 2, frame.height * 0.48);
    ctx.scale(zoom, zoom);
    ctx.translate(-frame.width / 2, -frame.height * 0.48);
  }
  for (const element of elements) {
    drawElement(ctx, element, frame, time, length);
  }
  ctx.restore();
}

/** Box around every element of the scene, in frame pixels (rotation ignored). */
export function motionSceneBounds(ctx: Canvas2D, clip: EditorClip, frame: FrameSize, transform: SceneTransform, anchorX: number, anchorY: number) {
  const elements = clip.motion?.elements ?? [];
  const world = clip.motion?.scene3d ?? clip.motion?.explainer3d;
  if (elements.length === 0 && !world) {
    return null;
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  if (world) {
    minX = 0;
    minY = 0;
    maxX = frame.width;
    maxY = frame.height;
  }
  for (const element of elements) {
    let width = element.width * frame.width;
    let height = element.height * frame.height;
    if (element.type === 'text' || element.type === 'counter') {
      const text = element.type === 'counter' ? counterText(element, Number.POSITIVE_INFINITY) : element.text ?? '';
      const layout = layoutKineticText(ctx, elementTextSpec(element, text, frame, 0, 1));
      width = Math.min(width, layout.boxWidth);
      height = Math.max(height, layout.boxHeight - layout.padding * 2);
    }
    const cx = element.x * frame.width;
    const cy = element.y * frame.height;
    const offsetX = element.type === 'text' && element.align === 'left' ? width / 2 - (element.width * frame.width) / 2 : element.type === 'text' && element.align === 'right' ? (element.width * frame.width) / 2 - width / 2 : 0;
    minX = Math.min(minX, cx + offsetX - width / 2);
    maxX = Math.max(maxX, cx + offsetX + width / 2);
    minY = Math.min(minY, cy - height / 2);
    maxY = Math.max(maxY, cy + height / 2);
  }
  const map = (px: number, py: number) => ({
    x: frame.width * transform.x + (px - frame.width * (0.5 + anchorX)) * transform.scale,
    y: frame.height * transform.y + (py - frame.height * (0.5 + anchorY)) * transform.scale,
  });
  const a = map(minX, minY);
  const b = map(maxX, maxY);
  return { boxX: a.x, boxY: a.y, boxWidth: b.x - a.x, boxHeight: b.y - a.y };
}
