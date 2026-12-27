/**
 * Where sound effects go in an edit, explainer-short style: a whoosh on each cut, a pop when an
 * icon or card appears, clicks on checks, typing on a chat, a hit on the hook and a chime on the
 * call to action. Pure: reads the clips, returns times.
 */
import type { SfxSound } from '../../../../core/audio/sfx-synth';
import type { EditorClip } from '../../types';
import { STYLE_BACKGROUND_NAME } from '../motion/video-styles';

export interface SfxEvent {
  sound: SfxSound;
  /** Timeline seconds where the sound file starts. */
  time: number;
  volume: number;
}

/** Mix level of each sound under a voice. */
export const SFX_VOLUME: Record<SfxSound, number> = {
  whoosh: 0.45,
  swipe: 0.4,
  pop: 0.5,
  click: 0.5,
  hit: 0.6,
  ding: 0.45,
  success: 0.5,
  rise: 0.45,
  typing: 0.35,
};

/**
 * Seconds before the moment where the file starts, so its loudest point lands on the moment
 * (a whoosh peaks at the cut, not after it).
 */
export const SFX_LEAD: Partial<Record<SfxSound, number>> = { whoosh: 0.33, swipe: 0.14, rise: 1.45 };

/** Clip names of automatic sound effects (replaced on the next run). */
export const AUTO_SFX_PREFIX = 'SFX auto';

export function isAutoSfx(clip: EditorClip) {
  return clip.kind === 'audio' && clip.name.startsWith(AUTO_SFX_PREFIX);
}

/** Sound for an element of a scene template as it comes in, or null. */
function elementSound(template: string | undefined, id: string): SfxSound | null {
  if (id === 'icon') {
    return 'pop';
  }
  if (/^card-\d+$/.test(id) || /^ring-\d+$/.test(id)) {
    return 'pop';
  }
  if (/^done-\d+$/.test(id) || /^mark-\d+$/.test(id)) {
    return 'click';
  }
  if (template === 'chat' && /^bubble-\d+$/.test(id)) {
    return id === 'bubble-1' ? 'typing' : 'pop';
  }
  if (/^panel-\d+$/.test(id)) {
    return 'swipe';
  }
  if (id === 'vs-disc') {
    return 'hit';
  }
  return null;
}

/** Sound of a whole motion template at its start, or null. */
function templateSound(template: string | undefined): SfxSound | null {
  if (template === 'hook') {
    return 'hit';
  }
  if (template === 'cta') {
    return 'success';
  }
  return null;
}

function isVisual(clip: EditorClip) {
  if (clip.caption || clip.kind === 'text' || clip.kind === 'audio' || clip.kind === 'adjustment') {
    return false;
  }
  return !clip.name.startsWith(STYLE_BACKGROUND_NAME);
}

export interface SfxPlanOptions {
  /** light: only cuts and the hook/CTA; normal: also icons, cards, checks and chats. */
  density?: 'light' | 'normal';
}

export function planSfx(clips: EditorClip[], options: SfxPlanOptions = {}): SfxEvent[] {
  const density = options.density ?? 'normal';
  const events: Array<{ sound: SfxSound; moment: number }> = [];
  const visuals = clips.filter(isVisual);
  const end = Math.max(0, ...clips.map((clip) => clip.startTime + clip.trimEnd - clip.trimStart));

  for (const clip of visuals) {
    // The hit belongs to the opening hook; later headlines (hook template too) get a whoosh like any cut.
    const sound = clip.kind === 'motion' ? templateSound(clip.motion?.template) : null;
    const own = sound === 'hit' && clip.startTime > 0.5 ? null : sound;
    if (own) {
      events.push({ sound: own, moment: clip.startTime + (own === 'success' ? 0.25 : 0) });
    } else if (clip.startTime > 0.05) {
      events.push({ sound: 'whoosh', moment: clip.startTime });
    }
    if (density === 'normal' && clip.kind === 'motion' && clip.motion) {
      const length = clip.trimEnd - clip.trimStart;
      for (const element of clip.motion.elements) {
        const sound = elementSound(clip.motion.template, element.id);
        const local = (element.start ?? 0) - clip.trimStart;
        if (sound && local >= 0 && local < length - 0.1) {
          events.push({ sound, moment: clip.startTime + local });
        }
      }
    }
  }

  events.sort((a, b) => a.moment - b.moment);
  const kept: SfxEvent[] = [];
  let last = -Infinity;
  for (const event of events) {
    // One sound at a time: two within 120 ms blur into noise.
    if (event.moment - last < 0.12) {
      continue;
    }
    const time = Math.max(0, event.moment - (SFX_LEAD[event.sound] ?? 0));
    if (time >= end) {
      continue;
    }
    kept.push({ sound: event.sound, time, volume: SFX_VOLUME[event.sound] });
    last = event.moment;
  }
  return kept;
}
