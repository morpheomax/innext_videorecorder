import { t } from '../../i18n';
/**
 * In-editor AI agent with the user's own API key (Claude or OpenAI). Optional: the free way is
 * the copy/paste panel. No backend: the browser talks straight to the provider, and the key
 * stays on this device. The loop calls the same tools as window.studioRecorder, so every change
 * is one undo step.
 */
import { timelineWords } from '../editor/model/captions/transcript';
import { AGENT_TOOLS, describeProject, type AgentResult, type AgentState } from './tools';

export type LlmProvider = 'claude' | 'gemini' | 'openai';

export interface LlmSettings {
  provider: LlmProvider;
  apiKey: string;
  model: string;
}

export const LLM_PROVIDERS: Record<LlmProvider, { label: string; keyHint: string; keyUrl: string; models: Array<{ id: string; label: string }> }> = {
  claude: {
    label: t('Claude (Anthropic)'),
    keyHint: 'sk-ant-...',
    keyUrl: 'https://platform.claude.com/settings/keys',
    models: [
      { id: 'claude-opus-5-5', label: t('Claude Opus 5.5 (recomendado)') },
      { id: 'claude-sonnet-5-5', label: t('Claude Sonnet 5.5 (mas economico)') },
      { id: 'claude-haiku-5-5', label: t('Claude Haiku 5.5 (el mas economico)') },
    ],
  },
  gemini: {
    label: t('Gemini (Google)'),
    keyHint: 'AIza...',
    keyUrl: 'https://aistudio.google.com/apikey',
    models: [
      { id: 'gemini-helium', label: t('Gemini Helium (recomendado, tiene nivel gratuito)') },
      { id: 'gemini-3.5-flash-lite', label: t('Gemini 3.5 Flash-Lite (el mas economico, nivel gratuito)') },
      { id: 'gemini-4-carbon', label: t('Gemini 4 Carbon (el mas capaz, solo de pago)') },
    ],
  },
  openai: {
    label: t('ChatGPT (OpenAI)'),
    keyHint: 'sk-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    models: [{ id: 'gpt-5', label: t('GPT-5') }],
  },
};

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; args: Record<string, unknown>; ok: boolean; message: string }
  | { type: 'done'; steps: number }
  | { type: 'error'; message: string };

export type ToolCaller = (name: string, args: Record<string, unknown>) => Promise<AgentResult>;

/** Most model turns per request: a runaway loop must not spend the user's credit. */
export const MAX_AGENT_TURNS = 30;

/** Stable instructions (cached by the provider between turns). */
export const AGENT_SYSTEM_PROMPT = [
  'You are the editing assistant inside Studio Recorder, a browser video editor. You edit the open project only through the tools; every tool call is applied at once and is one undo step for the user.',
  'Work like a careful video editor: read the project first (it comes with the request), plan, then make the edits. Use get_transcript to find what is said and where; remove_words / remove_ranges to cut; auto_captions for subtitles; add_motion, add_reel_kit and set_text_animation for graphics and kinetic text; add_story_scene for animated 3D cartoon scenes (world, characters, camera); for a story short, read get_story_guide first; add_voiceover speaks Spanish text with a natural voice; for a reel from an idea without footage, read get_story_guide with kind "footage" and use add_reel_beat; for the look of a whole video pick a style with list_video_styles (collage, futurista, neon, retro-vhs, vaporwave, minimal...), build scenes with its palette, fonts and animations, and finish with apply_video_style; animated emoji stickers come from find_stickers and add_sticker; for another cut of the same video (a 9:16 Short of a 16:9 video, say) use create_sequence with format, and open_sequence to move between cuts (every tool and export work on the open sequence). Check visual results with get_frame when placement matters.',
  'Times are timeline seconds. Positions x/y are 0..1 of the frame. In 9:16 keep text out of socialSafeZones (see list_capabilities).',
  'Do not ask the user questions: make reasonable choices. Keep your messages short and in the language the user wrote in. When done, reply with a one or two sentence summary of what changed.',
].join('\n');

export function agentToolSpecs() {
  return AGENT_TOOLS.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.inputSchema }));
}

/** Transcript as "[12.3] word" text, capped so huge videos do not blow the context. */
export function transcriptDigest(state: AgentState, maxWords = 4000) {
  const words = timelineWords(state.clips);
  if (words.length === 0) {
    return '';
  }
  const shown = words.slice(0, maxWords);
  const lines: string[] = [];
  let line: string[] = [];
  shown.forEach((word, index) => {
    if (line.length === 0) {
      line.push(`[${word.start.toFixed(1)}]`);
    }
    line.push(word.text);
    if (line.length > 14 || /[.!?]$/.test(word.text) || index === shown.length - 1) {
      lines.push(line.join(' '));
      line = [];
    }
  });
  return `${lines.join('\n')}${words.length > maxWords ? `\n(... ${words.length - maxWords} more words: use get_transcript with start/end)` : ''}`;
}

/** Part of the frame, as fractions (0,0 = top left). */
export interface FrameRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What the user points at when asking ("point and ask"): clips, a time range, a frame region. */
export interface AgentFocus {
  clipIds?: string[];
  range?: { start: number; end: number } | null;
  region?: FrameRegion | null;
  /** Timeline time the region was marked at. */
  time?: number;
}

const fixed = (value: number) => Number(value.toFixed(3));

/** Lines that tell the model what the request refers to; empty when nothing is pointed at. */
export function focusLines(state: AgentState, focus?: AgentFocus) {
  if (!focus) {
    return [];
  }
  const lines: string[] = [];
  const clips = (focus.clipIds ?? []).map((id) => state.clips.find((clip) => clip.id === id)).filter((clip) => clip !== undefined);
  if (clips.length > 0) {
    lines.push(`- Selected clip(s): ${clips.map((clip) => `${clip.id} (${clip.kind} "${clip.name}", ${fixed(clip.startTime)}s on ${clip.trackId})`).join('; ')}.`);
  }
  if (focus.range && focus.range.end > focus.range.start) {
    lines.push(`- Time range: ${fixed(focus.range.start)}s to ${fixed(focus.range.end)}s of the timeline.`);
  }
  if (focus.region) {
    const { x0, y0, x1, y1 } = focus.region;
    lines.push(
      `- Frame region${focus.time === undefined ? '' : ` marked at ${fixed(focus.time)}s`}: x ${fixed(x0)}..${fixed(x1)}, y ${fixed(y0)}..${fixed(y1)} (fractions of the frame, 0,0 = top left; center ${fixed((x0 + x1) / 2)}, ${fixed((y0 + y1) / 2)}; size ${fixed(x1 - x0)} x ${fixed(y1 - y0)}). Use these coordinates for anything placed, highlighted, zoomed, blurred or masked there.`,
    );
  }
  return lines.length > 0 ? ['', 'The user is pointing at (apply the request to this unless it says otherwise):', ...lines] : [];
}

/** The request with the current project (and transcript, if any). */
export function buildTaskMessage(state: AgentState, request: string, focus?: AgentFocus) {
  const transcript = transcriptDigest(state);
  return [
    `Request: ${request.trim()}`,
    ...focusLines(state, focus),
    '',
    'Project:',
    JSON.stringify(describeProject(state)),
    ...(transcript ? ['', 'Transcript (timeline seconds; word indices via get_transcript):', transcript] : []),
  ].join('\n');
}

/** Result text sent back to the model for a tool call. */
export function toolResultText(result: AgentResult) {
  return JSON.stringify({ ok: result.ok, message: result.message, ...(result.data === undefined ? {} : { data: result.data }) });
}

export function splitDataUrl(dataUrl: string) {
  const [, mediaType = 'image/jpeg', data = ''] = /^data:([^;]+);base64,(.*)$/.exec(dataUrl) ?? [];
  return { mediaType, data };
}

export class AgentStopped extends Error {
  constructor() {
    super('Detenido.');
  }
}

/** Runs the agent until it finishes, fails, is stopped or reaches MAX_AGENT_TURNS. */
export async function runEditingAgent(settings: LlmSettings, task: string, callTool: ToolCaller, onEvent: (event: AgentEvent) => void, signal: AbortSignal) {
  if (!settings.apiKey.trim()) {
    throw new Error(t('Falta la API key.'));
  }
  const run =
    settings.provider === 'claude' ? (await import('./llm-claude')).runClaudeAgent : settings.provider === 'gemini' ? (await import('./llm-gemini')).runGeminiAgent : (await import('./llm-openai')).runOpenAiAgent;
  return run(settings, task, callTool, onEvent, signal);
}
