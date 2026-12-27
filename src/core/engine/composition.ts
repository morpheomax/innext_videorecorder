import { t } from '../../i18n';
/**
 * Frame composition shared by the editor preview and the exporter, so what you see is what
 * gets exported. Everything here is pure except the drawing functions, which only touch the
 * canvas context they receive.
 */
import { ease, valueAt } from '../../features/editor/model/motion/keyframes';
import { hasActiveEffects, renderEffects } from './effects-render';
import { drawMotionScene, drawTextBlock, motionSceneBounds } from './motion-render';
import { hasTextAnimation } from '../../features/editor/model/motion/motion';
import { duckGain, fadeShape, type DuckOptions } from '../../features/editor/model/audio/audio';
import { resolveEffectsAt } from '../../features/editor/model/look/effects';
import { clamp, clipDuration, clipEnd, clipSpeed, isMediaClip, isOverlayClip, isVisualClip } from '../../features/editor/model/timeline/timeline-utils';
import type { ClipAdjustments, ClipMask, ClipTransition, EditorClip, EffectInstance, TransitionType } from '../../features/editor/types';

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface FrameSize {
  width: number;
  height: number;
  /** Width the project's pixel values (font sizes, blur) were authored for. */
  baseWidth: number;
}

export interface MediaSource2D {
  image: CanvasImageSource;
  width: number;
  height: number;
}

/** Where and how one clip is drawn in a frame. */
export interface RenderLayer {
  clip: EditorClip;
  /** Seconds since the clip started on the timeline (may exceed its length for dissolve tails). */
  localTime: number;
  /** Seconds in the source media to show. */
  mediaTime: number;
  alpha: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  /** Extra blur in base pixels (blur transition). */
  blur: number;
  /** Visible region in frame fractions (wipe transitions). */
  reveal: { x0: number; x1: number; y0: number; y1: number } | null;
  /** True for the outgoing clip kept on screen under a dissolve. */
  tail: boolean;
  /** Pivot relative to the layer box (-0.5..0.5). */
  anchorX: number;
  anchorY: number;
  /** Fractions of the media hidden on each side. */
  crop: { left: number; right: number; top: number; bottom: number };
  /** Fraction of the text shown (typewriter). */
  textReveal: number;
  /** Mask at this instant, in frame fractions (feather in base pixels). */
  mask: ClipMask | null;
  /** The clip's effect stack with animated params resolved at this time. */
  effects: EffectInstance[] | undefined;
  /** Earlier transform samples drawn semi-transparent for motion blur (oldest first). */
  ghosts: Array<{ x: number; y: number; scale: number; rotation: number }> | null;
}

/** Motion blur: samples per frame and how far back they reach (seconds, ~180° shutter at 30 fps). */
const MOTION_BLUR_SAMPLES = 6;
const MOTION_BLUR_SHUTTER = 1 / 60;

export interface LayerBounds {
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  x: number;
  y: number;
}

export const FILTER_PRESETS: Array<{ value: NonNullable<EditorClip['filter']>; label: string; css: string }> = [
  { value: 'none', label: t('Normal'), css: '' },
  { value: 'warm', label: t('Calido'), css: 'saturate(1.15) sepia(0.18) contrast(1.04)' },
  { value: 'cool', label: t('Frio'), css: 'saturate(0.9) hue-rotate(12deg) brightness(1.02)' },
  { value: 'mono', label: 'B/N', css: 'grayscale(1) contrast(1.08)' },
  { value: 'dramatic', label: t('Dramatico'), css: 'contrast(1.18) saturate(1.22) brightness(0.96)' },
];

export const TRANSITION_TYPES: Array<{ value: TransitionType; label: string }> = [
  { value: 'fade', label: t('Fundido') },
  { value: 'dissolve', label: t('Disolvencia cruzada') },
  { value: 'slide-left', label: t('Deslizar a la izquierda') },
  { value: 'slide-right', label: t('Deslizar a la derecha') },
  { value: 'slide-up', label: t('Deslizar hacia arriba') },
  { value: 'slide-down', label: t('Deslizar hacia abajo') },
  { value: 'wipe-left', label: t('Barrido desde la izquierda') },
  { value: 'wipe-right', label: t('Barrido desde la derecha') },
  { value: 'zoom-in', label: t('Zoom de entrada') },
  { value: 'zoom-out', label: t('Zoom de salida') },
  { value: 'blur', label: t('Desenfoque') },
];

/** Gap (seconds) under which two clips on a track count as touching, for dissolves. */
const CUT_TOLERANCE = 0.05;

export function mediaTimeAt(clip: EditorClip, localTime: number) {
  const offset = localTime * clipSpeed(clip);
  const time = clip.reversed ? clip.trimEnd - offset : clip.trimStart + offset;
  const sourceEnd = isMediaClip(clip) ? clip.duration : Number.POSITIVE_INFINITY;
  return clamp(time, 0, Math.max(0, sourceEnd - 0.001));
}

export function isClipActive(clip: EditorClip, time: number) {
  return time >= clip.startTime && time < clipEnd(clip);
}

interface FadeSkip {
  fadeIn?: boolean;
  fadeOut?: boolean;
}

function fadeMultiplier(clip: EditorClip, localTime: number, skip: FadeSkip = {}) {
  const duration = clipDuration(clip);
  let value = 1;
  if (!skip.fadeIn && clip.fadeIn && clip.fadeIn > 0) {
    value = Math.min(value, clamp(localTime / clip.fadeIn, 0, 1));
  }
  if (!skip.fadeOut && clip.fadeOut && clip.fadeOut > 0) {
    value = Math.min(value, clamp((duration - localTime) / clip.fadeOut, 0, 1));
  }
  return value;
}

function transitionLength(transition: ClipTransition | undefined, clip: EditorClip) {
  if (!transition || transition.duration <= 0) {
    return 0;
  }
  return Math.min(transition.duration, clipDuration(clip) / 2);
}

/** Previous clip on the same track that ends exactly where `clip` starts. */
export function findDissolveSource(clips: EditorClip[], clip: EditorClip) {
  return (
    clips.find(
      (candidate) =>
        candidate.id !== clip.id &&
        candidate.trackId === clip.trackId &&
        isVisualClip(candidate) &&
        Math.abs(clipEnd(candidate) - clip.startTime) <= CUT_TOLERANCE,
    ) ?? null
  );
}

const OVERLAP_EPS = 1e-6;

/**
 * Clip on the same track that overlaps the start of `clip`. The overlap is a transition:
 * `clip` comes in, the returned clip goes out.
 */
export function findOverlapPartner(clips: EditorClip[], clip: EditorClip) {
  return (
    clips.find(
      (candidate) =>
        candidate.id !== clip.id &&
        candidate.trackId === clip.trackId &&
        candidate.startTime < clip.startTime - OVERLAP_EPS &&
        clipEnd(candidate) > clip.startTime + OVERLAP_EPS,
    ) ?? null
  );
}

/** Clip whose start overlaps the end of `clip` (the clip `clip` transitions into). */
function findOverlapIncoming(clips: EditorClip[], clip: EditorClip) {
  return (
    clips.find(
      (candidate) =>
        candidate.id !== clip.id &&
        candidate.trackId === clip.trackId &&
        candidate.startTime > clip.startTime + OVERLAP_EPS &&
        candidate.startTime < clipEnd(clip) - OVERLAP_EPS,
    ) ?? null
  );
}

/** Progress 0..1 of the overlap transition into `incoming` at timeline `time`. */
function overlapProgress(outgoing: EditorClip, incoming: EditorClip, time: number) {
  const length = Math.min(clipEnd(outgoing), clipEnd(incoming)) - incoming.startTime;
  return length > 0 ? clamp((time - incoming.startTime) / length, 0, 1) : 1;
}

/** How the outgoing clip of an overlap transition looks at progress `p`. */
function applyOutgoing(layer: RenderLayer, type: TransitionType, progress: number) {
  const p = ease('ease-in-out', progress);
  switch (type) {
    case 'fade':
      // Dip to black: out during the first half.
      layer.alpha *= clamp(1 - progress * 2, 0, 1);
      break;
    case 'slide-left':
      layer.x -= p;
      break;
    case 'slide-right':
      layer.x += p;
      break;
    case 'slide-up':
      layer.y -= p;
      break;
    case 'slide-down':
      layer.y += p;
      break;
    case 'zoom-out':
      layer.scale *= 1 - 0.4 * p;
      break;
    case 'zoom-in':
      layer.scale *= 1 + 0.4 * p;
      break;
    case 'blur':
      layer.blur += p * 30;
      break;
    default:
      // dissolve and wipes: the outgoing clip stays put under the incoming one.
      break;
  }
}

/** How the incoming clip of an overlap transition looks at progress `p`. */
function applyIncoming(layer: RenderLayer, type: TransitionType, progress: number) {
  if (type === 'fade') {
    // Dip to black: in during the second half.
    layer.alpha *= clamp(progress * 2 - 1, 0, 1);
    return;
  }
  applyTransition(layer, type, progress, true);
}

function applyTransition(layer: RenderLayer, type: TransitionType, progress: number, entering: boolean) {
  const p = ease('ease-in-out', progress);
  const away = 1 - p;
  switch (type) {
    case 'fade':
    case 'dissolve':
      layer.alpha *= p;
      break;
    case 'slide-left':
      layer.x += entering ? away : -away;
      break;
    case 'slide-right':
      layer.x += entering ? -away : away;
      break;
    case 'slide-up':
      layer.y += entering ? away : -away;
      break;
    case 'slide-down':
      layer.y += entering ? -away : away;
      break;
    case 'wipe-left':
      layer.reveal = entering ? { x0: 0, x1: p, y0: 0, y1: 1 } : { x0: away, x1: 1, y0: 0, y1: 1 };
      break;
    case 'wipe-right':
      layer.reveal = entering ? { x0: away, x1: 1, y0: 0, y1: 1 } : { x0: 0, x1: p, y0: 0, y1: 1 };
      break;
    case 'zoom-in':
      layer.scale *= 0.6 + 0.4 * p;
      layer.alpha *= p;
      break;
    case 'zoom-out':
      layer.scale *= 1.4 - 0.4 * p;
      layer.alpha *= p;
      break;
    case 'blur':
      layer.blur += away * 30;
      layer.alpha *= p;
      break;
  }
}

function resolveMask(clip: EditorClip, localTime: number): ClipMask | null {
  if (!clip.mask) {
    return null;
  }
  return {
    ...clip.mask,
    x: valueAt(clip, 'maskX', localTime),
    y: valueAt(clip, 'maskY', localTime),
    width: Math.max(0, valueAt(clip, 'maskWidth', localTime)),
    height: Math.max(0, valueAt(clip, 'maskHeight', localTime)),
    feather: Math.max(0, valueAt(clip, 'maskFeather', localTime)),
  };
}

function baseLayer(clip: EditorClip, localTime: number, tail = false, skip: FadeSkip = {}): RenderLayer {
  const clamped = Math.min(localTime, clipDuration(clip));
  const crop = (property: 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom') => clamp(valueAt(clip, property, localTime), 0, 0.95);
  return {
    clip,
    localTime,
    mediaTime: mediaTimeAt(clip, localTime),
    // Dissolve tails keep full opacity (their own fade-out would turn the dissolve into a dip).
    alpha: valueAt(clip, 'opacity', clamped) * (tail ? 1 : fadeMultiplier(clip, clamped, skip)),
    x: valueAt(clip, 'x', localTime),
    y: valueAt(clip, 'y', localTime),
    scale: valueAt(clip, 'scale', localTime),
    rotation: valueAt(clip, 'rotation', localTime),
    blur: Math.max(0, valueAt(clip, 'blur', localTime)),
    reveal: null,
    tail,
    anchorX: valueAt(clip, 'anchorX', localTime),
    anchorY: valueAt(clip, 'anchorY', localTime),
    crop: { left: crop('cropLeft'), right: crop('cropRight'), top: crop('cropTop'), bottom: crop('cropBottom') },
    textReveal: clamp(valueAt(clip, 'textReveal', localTime), 0, 1),
    mask: resolveMask(clip, localTime),
    effects: resolveEffectsAt(clip.effects, localTime),
    ghosts: null,
  };
}

/**
 * Transform samples just before `localTime`, shifted by whatever transitions added to the
 * layer. Null when the clip does not move enough to need motion blur.
 */
function motionGhosts(layer: RenderLayer) {
  const { clip, localTime } = layer;
  const sample = (time: number) => ({
    x: valueAt(clip, 'x', time),
    y: valueAt(clip, 'y', time),
    scale: valueAt(clip, 'scale', time),
    rotation: valueAt(clip, 'rotation', time),
  });
  const now = sample(localTime);
  const oldest = sample(Math.max(0, localTime - MOTION_BLUR_SHUTTER));
  const moved = Math.abs(now.x - oldest.x) + Math.abs(now.y - oldest.y) + Math.abs(now.scale - oldest.scale) + Math.abs(now.rotation - oldest.rotation) / 360;
  if (moved < 0.002) {
    return null;
  }
  const ghosts: NonNullable<RenderLayer['ghosts']> = [];
  for (let index = MOTION_BLUR_SAMPLES - 1; index >= 1; index -= 1) {
    const at = sample(Math.max(0, localTime - (MOTION_BLUR_SHUTTER * index) / (MOTION_BLUR_SAMPLES - 1)));
    ghosts.push({
      x: layer.x + at.x - now.x,
      y: layer.y + at.y - now.y,
      scale: now.scale > 0 ? (layer.scale * at.scale) / now.scale : layer.scale,
      rotation: layer.rotation + at.rotation - now.rotation,
    });
  }
  return ghosts;
}

/**
 * Visual layers at timeline `time`, bottom first. `trackOrder` returns the track's row index:
 * rows on top of the timeline are drawn on top.
 */
export function resolveVisualLayers(clips: EditorClip[], time: number, trackOrder: (trackId: string) => number, isTrackVisible: (trackId: string) => boolean = () => true) {
  const layers: Array<RenderLayer & { order: number }> = [];

  for (const clip of clips) {
    if (!isVisualClip(clip) || !isTrackVisible(clip.trackId) || !isClipActive(clip, time)) {
      continue;
    }

    const localTime = time - clip.startTime;
    const order = trackOrder(clip.trackId);
    // Overlap transitions replace the clip's own fades and transitions on that side.
    const outgoing = findOverlapPartner(clips, clip);
    const incoming = findOverlapIncoming(clips, clip);
    const inOverlap = outgoing !== null && time < clipEnd(outgoing);
    const outOverlap = incoming !== null && time >= incoming.startTime;
    const layer = baseLayer(clip, localTime, false, { fadeIn: outgoing !== null, fadeOut: incoming !== null });

    if (inOverlap && outgoing) {
      applyIncoming(layer, clip.transitionIn?.type ?? 'dissolve', overlapProgress(outgoing, clip, time));
    } else if (!outgoing) {
      const inLength = transitionLength(clip.transitionIn, clip);
      if (clip.transitionIn && inLength > 0 && localTime < inLength) {
        applyTransition(layer, clip.transitionIn.type, localTime / inLength, true);

        // Legacy dissolve between butted clips: the previous clip is held under this one.
        if (clip.transitionIn.type === 'dissolve') {
          const previous = findDissolveSource(clips, clip);
          if (previous) {
            const tail = baseLayer(previous, time - previous.startTime, true);
            layers.push({ ...tail, order });
          }
        }
      }
    }

    if (outOverlap && incoming) {
      applyOutgoing(layer, incoming.transitionIn?.type ?? 'dissolve', overlapProgress(clip, incoming, time));
    } else if (!incoming) {
      const outLength = transitionLength(clip.transitionOut, clip);
      const remaining = clipDuration(clip) - localTime;
      if (clip.transitionOut && outLength > 0 && remaining < outLength) {
        applyTransition(layer, clip.transitionOut.type, remaining / outLength, false);
      }
    }

    if (clip.motionBlur) {
      layer.ghosts = motionGhosts(layer);
    }
    layers.push({ ...layer, order });
  }

  // Higher rows (lower index) on top; within a track, dissolve tails first and later clips on top.
  return layers
    .sort((a, b) => b.order - a.order || Number(b.tail) - Number(a.tail) || a.clip.startTime - b.clip.startTime)
    .map(({ order: _order, ...layer }) => layer);
}

/**
 * Audio gain multiplier of a clip at timeline time (volume keyframes, fades, transitions).
 * Pass the timeline clips to get equal-power crossfades on overlap transitions.
 */
export function clipAudioGain(clip: EditorClip, time: number, clips?: EditorClip[], duck?: DuckOptions) {
  if (!isClipActive(clip, time) || clip.muted || clip.reversed) {
    return 0;
  }
  const localTime = time - clip.startTime;
  const outgoing = clips ? findOverlapPartner(clips, clip) : null;
  const incoming = clips ? findOverlapIncoming(clips, clip) : null;
  let gain = valueAt(clip, 'volume', localTime) * fadeShape(clip.audio?.fadeCurve, fadeMultiplier(clip, localTime, { fadeIn: outgoing !== null, fadeOut: incoming !== null }));
  if (clips) {
    gain *= duckGain(clip, time, clips, duck);
  }

  if (outgoing) {
    if (time < clipEnd(outgoing)) {
      gain *= Math.sin((overlapProgress(outgoing, clip, time) * Math.PI) / 2);
    }
  } else {
    const inLength = transitionLength(clip.transitionIn, clip);
    if (clip.transitionIn && inLength > 0 && localTime < inLength) {
      gain *= ease('ease-in-out', localTime / inLength);
    }
  }

  if (incoming) {
    if (time >= incoming.startTime) {
      gain *= Math.cos((overlapProgress(clip, incoming, time) * Math.PI) / 2);
    }
  } else {
    const outLength = transitionLength(clip.transitionOut, clip);
    const remaining = clipDuration(clip) - localTime;
    if (clip.transitionOut && outLength > 0 && remaining < outLength) {
      gain *= ease('ease-in-out', remaining / outLength);
    }
  }
  return Math.max(0, gain);
}

/** CSS filter string for a clip's preset and adjustments. */
export function clipFilterCss(clip: EditorClip, unit: number, extraBlur = 0) {
  const parts: string[] = [];
  const preset = FILTER_PRESETS.find((entry) => entry.value === (clip.filter ?? 'none'))?.css;
  if (preset) {
    parts.push(preset);
  }

  const adj: ClipAdjustments = clip.adjustments ?? {};
  if (adj.brightness) {
    parts.push(`brightness(${(1 + adj.brightness).toFixed(3)})`);
  }
  if (adj.contrast) {
    parts.push(`contrast(${(1 + adj.contrast).toFixed(3)})`);
  }
  if (adj.saturation) {
    parts.push(`saturate(${(1 + adj.saturation).toFixed(3)})`);
  }
  if (adj.hue) {
    parts.push(`hue-rotate(${adj.hue.toFixed(1)}deg)`);
  }
  // adjustments.blur is the static value of the animatable `blur` property: the layer passes it in.
  const blur = extraBlur * unit;
  if (blur > 0.1) {
    parts.push(`blur(${blur.toFixed(2)}px)`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function needsColorPass(clip: EditorClip) {
  return Boolean(clip.adjustments?.temperature) || Boolean(clip.adjustments?.vignette);
}

/** Color looks, masks, motion blur and effects render the layer on its own canvas first. */
function needsLayerPass(layer: RenderLayer) {
  return needsColorPass(layer.clip) || layer.mask !== null || (layer.ghosts?.length ?? 0) > 0 || hasActiveEffects(layer.effects);
}

function effectContext(layer: RenderLayer, frame: FrameSize) {
  return { width: frame.width, height: frame.height, unit: frame.width / frame.baseWidth, time: Math.max(0, layer.localTime) };
}

/**
 * Adjustment layer: takes everything drawn so far, applies the layer's color, effects and mask,
 * and lays the result back on top (its opacity mixes the original and the adjusted image).
 */
function drawAdjustmentLayer(ctx: Canvas2D, layer: RenderLayer, frame: FrameSize) {
  const pass = getScratch(frame.width, frame.height);
  if (!pass) {
    return;
  }
  const unit = frame.width / frame.baseWidth;
  pass.ctx.save();
  pass.ctx.setTransform(1, 0, 0, 1, 0, 0);
  pass.ctx.globalAlpha = 1;
  pass.ctx.globalCompositeOperation = 'copy';
  pass.ctx.filter = clipFilterCss(layer.clip, unit, layer.blur);
  pass.ctx.drawImage(ctx.canvas as CanvasImageSource, 0, 0, frame.width, frame.height);
  pass.ctx.restore();
  if (needsColorPass(layer.clip)) {
    applyColorPass(pass.ctx, layer.clip, frame);
  }
  if (layer.mask) {
    applyMaskPass(pass.ctx, layer.mask, frame);
  }
  const output = renderEffects(pass.canvas, layer.effects, effectContext(layer, frame));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (layer.reveal) {
    ctx.beginPath();
    ctx.rect(layer.reveal.x0 * frame.width, layer.reveal.y0 * frame.height, (layer.reveal.x1 - layer.reveal.x0) * frame.width, (layer.reveal.y1 - layer.reveal.y0) * frame.height);
    ctx.clip();
  }
  ctx.globalAlpha = clamp(layer.alpha, 0, 1);
  ctx.globalCompositeOperation = layer.clip.blendMode ?? 'source-over';
  ctx.drawImage(output, 0, 0);
  ctx.restore();
}

/** Size the media is drawn at before the clip's own scale. */
function fittedSize(clip: EditorClip, mediaWidth: number, mediaHeight: number, frame: FrameSize) {
  const fit = clip.fit ?? (clip.trackId === 'video-1' ? 'cover' : 'contain');
  const ratio = fit === 'cover' ? Math.max(frame.width / mediaWidth, frame.height / mediaHeight) : Math.min(frame.width / mediaWidth, frame.height / mediaHeight);
  return { width: mediaWidth * ratio, height: mediaHeight * ratio };
}

// ----- Text -----

const DEFAULT_FONT = 'Inter, system-ui, sans-serif';

interface TextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  boxWidth: number;
  boxHeight: number;
  padding: number;
  font: string;
}

function wrapLine(ctx: Canvas2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [''];
  }
  const lines: string[] = [];
  let current = words[0];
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

export function layoutText(ctx: Canvas2D, clip: EditorClip, scale: number, frame: FrameSize): TextLayout {
  const unit = frame.width / frame.baseWidth;
  const style = clip.textStyle ?? {};
  const fontSize = Math.max(8, (clip.fontSize ?? 42) * scale * unit);
  const font = `${style.fontWeight ?? 600} ${fontSize}px ${style.fontFamily ?? DEFAULT_FONT}`;
  const maxWidth = frame.width * clamp(style.maxWidth ?? 0.86, 0.2, 1) * Math.max(scale, 0.2);
  ctx.save();
  ctx.font = font;
  const lines = (clip.text ?? '').split('\n').flatMap((line) => wrapLine(ctx, line, maxWidth));
  const textWidth = Math.max(...lines.map((line) => ctx.measureText(line).width), fontSize);
  ctx.restore();
  const padding = fontSize * 0.45;
  const lineHeight = fontSize * 1.22;
  return {
    lines,
    fontSize,
    lineHeight,
    boxWidth: textWidth + padding * 2,
    boxHeight: lines.length * lineHeight + padding * 2 - (lineHeight - fontSize),
    padding,
    font,
  };
}

/** First `count` characters of the lines (typewriter reveal). */
export function revealLines(lines: string[], fraction: number) {
  if (fraction >= 1) {
    return lines;
  }
  let remaining = Math.round(lines.reduce((sum, line) => sum + line.length, 0) * Math.max(0, fraction));
  return lines.map((line) => {
    const shown = line.slice(0, Math.max(0, remaining));
    remaining -= line.length;
    return shown;
  });
}

function drawText(ctx: Canvas2D, layer: RenderLayer, frame: FrameSize, transform: LayerTransform) {
  const clip = layer.clip;
  const style = clip.textStyle ?? {};
  const layout = layoutText(ctx, clip, transform.scale, frame);
  const align = style.align ?? 'center';

  ctx.translate(frame.width * transform.x, frame.height * transform.y);
  ctx.rotate((transform.rotation * Math.PI) / 180);
  // The anchor point of the box sits on the position.
  ctx.translate(-layer.anchorX * layout.boxWidth, -layer.anchorY * layout.boxHeight);

  if (hasTextAnimation(clip.textAnimation)) {
    // Kinetic text: same layout and box, each letter/word/line animated on its own.
    drawTextBlock(ctx, {
      text: clip.text ?? '',
      fontSize: layout.fontSize,
      fontWeight: style.fontWeight ?? 600,
      fontFamily: style.fontFamily ?? DEFAULT_FONT,
      color: clip.color ?? '#ffffff',
      align,
      maxWidth: frame.width * clamp(style.maxWidth ?? 0.86, 0.2, 1) * Math.max(transform.scale, 0.2),
      strokeColor: style.strokeColor,
      strokeWidth: style.strokeWidth,
      shadow: style.shadow,
      box: style.box !== false && clip.background !== 'transparent' ? clip.background ?? 'rgba(2, 6, 23, 0.55)' : null,
      animation: clip.textAnimation,
      wordTimes: clip.words,
      reveal: layer.textReveal,
      time: layer.mediaTime,
      length: Math.max(0.01, clip.trimEnd),
    });
    return;
  }

  if (style.box !== false && clip.background !== 'transparent') {
    ctx.fillStyle = clip.background ?? 'rgba(2, 6, 23, 0.55)';
    const radius = layout.fontSize * 0.18;
    const x = -layout.boxWidth / 2;
    const y = -layout.boxHeight / 2;
    ctx.beginPath();
    if ('roundRect' in ctx) {
      ctx.roundRect(x, y, layout.boxWidth, layout.boxHeight, radius);
    } else {
      (ctx as CanvasRenderingContext2D).rect(x, y, layout.boxWidth, layout.boxHeight);
    }
    ctx.fill();
  }

  ctx.font = layout.font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const innerWidth = layout.boxWidth - layout.padding * 2;
  const anchorX = align === 'left' ? -innerWidth / 2 : align === 'right' ? innerWidth / 2 : 0;
  const firstY = -((layout.lines.length - 1) * layout.lineHeight) / 2;

  if (style.shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = layout.fontSize * 0.25;
    ctx.shadowOffsetY = layout.fontSize * 0.06;
  }

  revealLines(layout.lines, layer.textReveal).forEach((line, index) => {
    if (!line) {
      return;
    }
    const y = firstY + index * layout.lineHeight;
    if (style.strokeWidth && style.strokeWidth > 0) {
      ctx.lineWidth = layout.fontSize * style.strokeWidth;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = style.strokeColor ?? '#000000';
      ctx.strokeText(line, anchorX, y);
    }
    ctx.fillStyle = clip.color ?? '#ffffff';
    ctx.fillText(line, anchorX, y);
  });
}

// ----- Bounds (selection and hit testing) -----

export function getLayerBounds(ctx: Canvas2D, layer: RenderLayer, source: MediaSource2D | null, frame: FrameSize): LayerBounds | null {
  const clip = layer.clip;
  if (clip.kind === 'motion') {
    const box = motionSceneBounds(ctx, clip, frame, layer, layer.anchorX, layer.anchorY);
    return box ? { ...box, x: layer.x, y: layer.y } : null;
  }
  if (clip.kind === 'text') {
    const layout = layoutText(ctx, clip, layer.scale, frame);
    return {
      boxX: frame.width * layer.x - layout.boxWidth * (0.5 + layer.anchorX),
      boxY: frame.height * layer.y - layout.boxHeight * (0.5 + layer.anchorY),
      boxWidth: layout.boxWidth,
      boxHeight: layout.boxHeight,
      x: layer.x,
      y: layer.y,
    };
  }
  if (!source || !source.width || !source.height) {
    return null;
  }
  const size = fittedSize(clip, source.width, source.height, frame);
  const fullWidth = size.width * layer.scale;
  const fullHeight = size.height * layer.scale;
  const { left, right, top, bottom } = layer.crop;
  // Visible (cropped) part of the box.
  return {
    boxX: frame.width * layer.x - fullWidth * (0.5 + layer.anchorX) + fullWidth * left,
    boxY: frame.height * layer.y - fullHeight * (0.5 + layer.anchorY) + fullHeight * top,
    boxWidth: fullWidth * Math.max(0, 1 - left - right),
    boxHeight: fullHeight * Math.max(0, 1 - top - bottom),
    x: layer.x,
    y: layer.y,
  };
}

// ----- Drawing -----

let scratch: OffscreenCanvas | HTMLCanvasElement | null = null;

function getScratch(width: number, height: number) {
  if (!scratch) {
    scratch = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
  }
  if (scratch.width !== width || scratch.height !== height) {
    scratch.width = width;
    scratch.height = height;
  }
  const ctx = scratch.getContext('2d') as Canvas2D | null;
  return ctx ? { canvas: scratch, ctx } : null;
}

interface LayerTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

function drawLayerContent(ctx: Canvas2D, layer: RenderLayer, source: MediaSource2D | null, frame: FrameSize, transform: LayerTransform = layer) {
  const clip = layer.clip;
  const unit = frame.width / frame.baseWidth;
  ctx.filter = clipFilterCss(clip, unit, layer.blur);

  if (clip.kind === 'text') {
    drawText(ctx, layer, frame, transform);
    return;
  }
  if (clip.kind === 'motion') {
    drawMotionScene(ctx, clip, layer.mediaTime, frame, transform, layer.anchorX, layer.anchorY);
    return;
  }
  if (!source || !source.width || !source.height) {
    return;
  }

  const size = fittedSize(clip, source.width, source.height, frame);
  const width = size.width * transform.scale;
  const height = size.height * transform.scale;
  const { left, right, top, bottom } = layer.crop;
  const visibleX = Math.max(0, 1 - left - right);
  const visibleY = Math.max(0, 1 - top - bottom);
  if (visibleX <= 0 || visibleY <= 0) {
    return;
  }
  ctx.translate(frame.width * transform.x, frame.height * transform.y);
  ctx.rotate((transform.rotation * Math.PI) / 180);
  // Box origin so that the anchor point lands on the position; crop keeps content in place.
  const originX = -width * (0.5 + layer.anchorX);
  const originY = -height * (0.5 + layer.anchorY);
  ctx.drawImage(
    source.image,
    source.width * left,
    source.height * top,
    source.width * visibleX,
    source.height * visibleY,
    originX + width * left,
    originY + height * top,
    width * visibleX,
    height * visibleY,
  );
}

/** Draws the layer and its motion blur samples (averaged) on a transparent context. */
function drawLayerSamples(ctx: Canvas2D, layer: RenderLayer, source: MediaSource2D | null, frame: FrameSize) {
  const samples: LayerTransform[] = [...(layer.ghosts ?? []), layer];
  samples.forEach((transform, index) => {
    ctx.save();
    // Running average: sample k blends in with weight 1 / (k + 1).
    ctx.globalAlpha = 1 / (index + 1);
    drawLayerContent(ctx, layer, source, frame, transform);
    ctx.restore();
  });
}

function applyMaskPass(ctx: Canvas2D, mask: ClipMask, frame: FrameSize) {
  const unit = frame.width / frame.baseWidth;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = mask.invert ? 'destination-out' : 'destination-in';
  ctx.filter = mask.feather > 0.1 ? `blur(${(mask.feather * unit).toFixed(2)}px)` : 'none';
  ctx.fillStyle = '#ffffff';
  const width = mask.width * frame.width;
  const height = mask.height * frame.height;
  const centerX = mask.x * frame.width;
  const centerY = mask.y * frame.height;
  ctx.beginPath();
  if (mask.shape === 'ellipse') {
    ctx.ellipse(centerX, centerY, Math.max(0.5, width / 2), Math.max(0.5, height / 2), 0, 0, Math.PI * 2);
  } else {
    ctx.rect(centerX - width / 2, centerY - height / 2, width, height);
  }
  ctx.fill();
  ctx.restore();
}

function applyColorPass(ctx: Canvas2D, clip: EditorClip, frame: FrameSize) {
  const adj = clip.adjustments ?? {};
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-atop';

  if (adj.temperature) {
    const t = clamp(adj.temperature, -1, 1);
    ctx.globalAlpha = Math.abs(t) * 0.28;
    ctx.fillStyle = t > 0 ? '#ff9a3c' : '#3c8cff';
    ctx.fillRect(0, 0, frame.width, frame.height);
  }

  if (adj.vignette) {
    const radius = Math.hypot(frame.width, frame.height) / 2;
    const gradient = ctx.createRadialGradient(frame.width / 2, frame.height / 2, radius * 0.35, frame.width / 2, frame.height / 2, radius);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, `rgba(0,0,0,${clamp(adj.vignette, 0, 1) * 0.85})`);
    ctx.globalAlpha = 1;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, frame.width, frame.height);
  }
  ctx.restore();
}

/** Draws one layer onto `ctx`. `source` is the decoded frame or image (null for text). */
export function drawLayer(ctx: Canvas2D, layer: RenderLayer, source: MediaSource2D | null, frame: FrameSize) {
  if (layer.alpha <= 0.001) {
    return;
  }
  if (layer.clip.kind === 'adjustment') {
    drawAdjustmentLayer(ctx, layer, frame);
    return;
  }
  if (layer.clip.kind !== 'text' && layer.clip.kind !== 'motion' && !source) {
    return;
  }
  const blend = layer.clip.blendMode ?? 'source-over';

  const reveal = layer.reveal;
  const clipToReveal = (target: Canvas2D) => {
    if (reveal) {
      target.beginPath();
      target.rect(reveal.x0 * frame.width, reveal.y0 * frame.height, (reveal.x1 - reveal.x0) * frame.width, (reveal.y1 - reveal.y0) * frame.height);
      target.clip();
    }
  };

  if (needsLayerPass(layer)) {
    const pass = getScratch(frame.width, frame.height);
    if (pass) {
      pass.ctx.save();
      pass.ctx.setTransform(1, 0, 0, 1, 0, 0);
      pass.ctx.clearRect(0, 0, frame.width, frame.height);
      drawLayerSamples(pass.ctx, layer, source, frame);
      pass.ctx.restore();
      if (needsColorPass(layer.clip)) {
        applyColorPass(pass.ctx, layer.clip, frame);
      }
      if (layer.mask) {
        applyMaskPass(pass.ctx, layer.mask, frame);
      }
      const output = renderEffects(pass.canvas, layer.effects, effectContext(layer, frame));

      ctx.save();
      clipToReveal(ctx);
      ctx.globalAlpha = clamp(layer.alpha, 0, 1);
      ctx.globalCompositeOperation = blend;
      ctx.drawImage(output, 0, 0);
      ctx.restore();
      return;
    }
  }

  ctx.save();
  clipToReveal(ctx);
  ctx.globalAlpha = clamp(layer.alpha, 0, 1);
  ctx.globalCompositeOperation = blend;
  drawLayerContent(ctx, layer, source, frame);
  ctx.restore();
}

/** Clears to black and draws every layer. */
export function drawFrame(ctx: Canvas2D, layers: RenderLayer[], frame: FrameSize, getSource: (layer: RenderLayer) => MediaSource2D | null) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, frame.width, frame.height);
  ctx.restore();

  for (const layer of layers) {
    drawLayer(ctx, layer, isOverlayClip(layer.clip) ? null : getSource(layer), frame);
  }
}
