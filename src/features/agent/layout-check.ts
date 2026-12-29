/**
 * Layout review of a finished video: finds text and graphics that fall inside the zones the social
 * apps cover (9:16) and captions that sit on top of a graphic's text at the same time, and fixes
 * what has an obvious fix (refit a graphic into the free area, move a caption to the other band).
 * Pure: works on the project state with estimated text sizes (no canvas), so it can run in tests.
 */
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import type { EditorClip, MotionElement } from '../editor/types';
import { clipDuration } from '../editor/model/timeline/timeline-utils';
import { formatDimensions, safeArea, zoneHit, type FrameRect } from '../editor/model/timeline/format';
import { captionPlacement } from '../editor/model/captions/transcript';
import { fitToArea, placedBox, type ClipPlacement } from '../editor/model/motion/fit-area';
import { SCENE_TEMPLATES } from '../editor/model/motion/scene-templates';

export interface LayoutIssue {
  kind: 'zone' | 'overlap' | 'variety';
  clipId: string;
  /** Timeline seconds where it shows. */
  time: number;
  message: string;
  fixed: boolean;
}

export interface LayoutReport {
  issues: LayoutIssue[];
  /** Clips after the fixes (same order); equal to the input when nothing was fixed. */
  clips: EditorClip[];
}

const LINE = 1.22;

/** Rough width of a text in pixels: wide for heavy uppercase display text. */
function textWidthPx(text: string, fontSize: number, weight = 600) {
  const upper = text === text.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(text);
  const factor = upper && weight >= 800 ? 0.72 : weight >= 700 ? 0.6 : 0.55;
  return text.length * fontSize * factor;
}

/** Lines a text wraps to inside a box `maxPx` wide. */
function lineCount(text: string, fontSize: number, maxPx: number, weight?: number) {
  return text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(textWidthPx(line, fontSize, weight) / Math.max(maxPx, 1))), 0);
}

/** Box of a text clip (center position, anchor, scale), like composition's layoutText. */
export function textClipBox(clip: EditorClip, format: StudioFormat): FrameRect {
  const { width, height } = formatDimensions(format);
  const scale = clip.scale ?? 1;
  const fontSize = (clip.fontSize ?? 42) * scale;
  const weight = clip.textStyle?.fontWeight;
  const maxPx = width * Math.min(1, Math.max(0.2, clip.textStyle?.maxWidth ?? 0.86)) * Math.max(scale, 0.2);
  const longest = (clip.text ?? '').split('\n').reduce((max, line) => Math.max(max, Math.min(maxPx, textWidthPx(line, fontSize, weight))), fontSize);
  const lines = lineCount(clip.text ?? '', fontSize, maxPx, weight);
  const padding = fontSize * 0.45;
  const boxW = (longest + padding * 2) / width;
  const boxH = (lines * fontSize * LINE + padding * 2 - fontSize * (LINE - 1)) / height;
  const x = (clip.x ?? 0.5) - boxW * (clip.anchorX ?? 0);
  const y = (clip.y ?? 0.5) - boxH * (clip.anchorY ?? 0);
  return { x0: x - boxW / 2, x1: x + boxW / 2, y0: y - boxH / 2, y1: y + boxH / 2 };
}

/** Box of a motion element's visible content (texts by their wrapped lines, not their box). */
function elementContentBox(element: MotionElement, format: StudioFormat): FrameRect | null {
  const { width, height } = formatDimensions(format);
  if (element.type === 'text' || element.type === 'counter') {
    const text = element.type === 'counter' ? `${element.prefix ?? ''}${element.to ?? 0}${element.suffix ?? ''}` : element.text ?? '';
    if (!text.trim()) {
      return null;
    }
    const fontSize = element.fontSize ?? 32;
    const maxPx = element.width * width;
    const w = Math.min(maxPx, Math.max(...text.split('\n').map((line) => textWidthPx(line, fontSize, element.fontWeight)))) / width;
    const h = Math.min(element.height * 1.6, (lineCount(text, fontSize, maxPx, element.fontWeight) * fontSize * LINE) / height);
    const align = element.align ?? 'center';
    const x = align === 'left' ? element.x - element.width / 2 + w / 2 : align === 'right' ? element.x + element.width / 2 - w / 2 : element.x;
    return { x0: x - w / 2, x1: x + w / 2, y0: element.y - h / 2, y1: element.y + h / 2 };
  }
  if (element.type === 'icon' || element.type === 'character') {
    return { x0: element.x - element.width / 2, x1: element.x + element.width / 2, y0: element.y - element.height / 2, y1: element.y + element.height / 2 };
  }
  return null;
}

interface Placed {
  box: FrameRect;
  from: number;
  to: number;
  label: string;
}

function motionContent(clip: EditorClip, format: StudioFormat): Placed[] {
  const placement: ClipPlacement = { x: clip.x ?? 0.5, y: clip.y ?? 0.5, scale: clip.scale ?? 1 };
  const length = clipDuration(clip);
  return (clip.motion?.elements ?? []).flatMap((element) => {
    const box = elementContentBox(element, format);
    if (!box) {
      return [];
    }
    const from = clip.startTime + (element.start ?? 0);
    const to = clip.startTime + Math.min(length, element.end ?? length);
    return to > from ? [{ box: placedBox(box, placement), from, to, label: element.text ?? element.icon ?? element.type }] : [];
  });
}

const overlaps = (a: FrameRect, b: FrameRect) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const round = (value: number) => Math.round(value * 100) / 100;
const short = (text: string) => (text.length > 28 ? `${text.slice(0, 27)}…` : text);

function isScene(clip: EditorClip) {
  return SCENE_TEMPLATES.some((template) => template.id === clip.motion?.template);
}

/** The caption in the caption bands of vertical video it is not in yet (top, then bottom). */
function otherBands(clip: EditorClip): EditorClip[] {
  const band = (position: 'top' | 'bottom'): EditorClip => {
    const place = captionPlacement('9:16', position);
    return { ...clip, x: place.x, y: place.y, anchorY: place.anchorY, textStyle: { ...clip.textStyle, maxWidth: Math.min(clip.textStyle?.maxWidth ?? place.maxWidth, place.maxWidth) } };
  };
  const top = band('top');
  const bottom = band('bottom');
  const anchor = clip.anchorY ?? 0;
  return anchor < 0 ? [bottom] : anchor > 0 ? [top] : [top, bottom];
}

/**
 * Reviews the layout. With `fix`, graphics in a zone are refit into the free area, texts in a zone
 * are moved out of it, and captions that cover a graphic's text move to the other caption band
 * when that one is clear. What cannot be fixed stays in the report.
 */
export function checkLayout(clips: EditorClip[], format: StudioFormat, fix = true): LayoutReport {
  const issues: LayoutIssue[] = [];
  const result = clips.map((clip) => ({ ...clip }));
  const portrait = format === '9:16';

  // 1. Graphics (motion clips with elements, not 3D scenes) inside a zone.
  result.forEach((clip, index) => {
    if (clip.kind !== 'motion' || clip.motion?.scene3d || !clip.motion?.elements.length || clip.motion.template === 'progress') {
      return;
    }
    const hit = motionContent(clip, format).find((item) => zoneHit(format, item.box));
    if (!hit) {
      return;
    }
    const zone = zoneHit(format, hit.box)!;
    let fixed = false;
    if (fix) {
      const placement = fitToArea(clip.motion.elements, format, safeArea(format, { captions: isScene(clip) }));
      const moved = { ...clip, ...placement };
      if (!motionContent(moved, format).some((item) => zoneHit(format, item.box))) {
        result[index] = moved;
        fixed = true;
      }
    }
    issues.push({ kind: 'zone', clipId: clip.id, time: round(hit.from), message: `"${short(hit.label)}" (${clip.name}) is under "${zone.label}".`, fixed });
  });

  // 2. Text clips inside a zone (titles and captions).
  result.forEach((clip, index) => {
    if (clip.kind !== 'text' || !portrait) {
      return;
    }
    const box = textClipBox(clip, format);
    const zone = zoneHit(format, box);
    if (!zone) {
      return;
    }
    let fixed = false;
    if (fix) {
      const area = safeArea(format);
      const h = box.y1 - box.y0;
      const w = box.x1 - box.x0;
      const dy = box.y0 < area.y0 ? area.y0 - box.y0 : box.y1 > area.y1 ? area.y1 - box.y1 : 0;
      const dx = box.x1 > area.x1 && box.y1 > 0.42 && box.y0 < 0.8 ? area.x1 - box.x1 : box.x0 < area.x0 ? area.x0 - box.x0 : 0;
      if (h <= area.y1 - area.y0 && w <= 1) {
        const moved = { ...clip, y: (clip.y ?? 0.5) + dy, x: (clip.x ?? 0.5) + dx };
        if (!zoneHit(format, textClipBox(moved, format))) {
          result[index] = moved;
          fixed = true;
        }
      }
    }
    issues.push({ kind: 'zone', clipId: clip.id, time: round(clip.startTime), message: `Text "${short(clip.text ?? '')}" is under "${zone.label}".`, fixed });
  });

  // 3. Captions over a graphic's text at the same time.
  const graphics = result.filter((clip) => clip.kind === 'motion' && !clip.motion?.scene3d).flatMap((clip) => motionContent(clip, format));
  const covered = (caption: EditorClip) => {
    const box = textClipBox(caption, format);
    const from = caption.startTime;
    const to = caption.startTime + clipDuration(caption);
    return graphics.find((item) => item.from < to - 1e-3 && item.to > from + 1e-3 && overlaps(box, item.box)) ?? null;
  };
  result.forEach((clip, index) => {
    if (clip.kind !== 'text' || !clip.caption) {
      return;
    }
    const hit = covered(clip);
    if (!hit) {
      return;
    }
    let fixed = false;
    if (fix && portrait) {
      const moved = otherBands(clip).find((candidate) => !covered(candidate) && !zoneHit(format, textClipBox(candidate, format)));
      if (moved) {
        result[index] = moved;
        fixed = true;
      }
    }
    issues.push({ kind: 'overlap', clipId: clip.id, time: round(clip.startTime), message: `Caption "${short(clip.text ?? '')}" covers "${short(hit.label)}".`, fixed });
  });

  issues.push(...checkVariety(clips));
  return { issues, clips: issues.some((issue) => issue.fixed) ? result : clips };
}

/** Templates that should change from beat to beat so a video does not feel like one slide repeated. */
const REPEAT_LIMIT = 3;
const OTHER_TEMPLATES = ['stat', 'timeline', 'split', 'diagram', 'map', 'icon-cards', 'flow', 'quote'];

/** Illustrated scenes using the same template 3 or more times in a row: a warning with options. */
export function checkVariety(clips: EditorClip[]): LayoutIssue[] {
  const scenes = clips.filter((clip) => isScene(clip) && clip.motion?.template).sort((a, b) => a.startTime - b.startTime);
  const issues: LayoutIssue[] = [];
  let run: EditorClip[] = [];
  const close = () => {
    if (run.length >= REPEAT_LIMIT) {
      const template = run[0].motion!.template!;
      const options = OTHER_TEMPLATES.filter((other) => other !== template).slice(0, 3).join(', ');
      issues.push({ kind: 'variety', clipId: run[REPEAT_LIMIT - 1].id, time: round(run[REPEAT_LIMIT - 1].startTime), message: `${run.length} scenes in a row use "${template}": change one to ${options} so the video does not repeat itself.`, fixed: false });
    }
  };
  for (const clip of scenes) {
    if (run.length && run[run.length - 1].motion?.template !== clip.motion?.template) {
      close();
      run = [];
    }
    run.push(clip);
  }
  close();
  return issues;
}
