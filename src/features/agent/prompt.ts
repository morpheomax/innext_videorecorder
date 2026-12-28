import { describeStyle, VIDEO_STYLES } from '../editor/model/motion/video-styles';
import { focusLines, transcriptDigest, type AgentFocus } from './llm';
import { EXPLAINER_EVENT_HELP, EXPLAINER_SHOTS, EXPLAINER_WORLDS, explainerObjects } from '../editor/model/motion/explainer3d';
import { EXPLAINER_GUIDE, REEL_GUIDE, STORY_GUIDE } from './story-guide';
import { AGENT_TOOLS, describeProject, type AgentState } from './tools';

const READ_ONLY_TOOLS = AGENT_TOOLS.filter((tool) => tool.readOnly || tool.name === 'transcribe').map((tool) => tool.name);

/**
 * Tools a reel from text uses (see buildReelRequest). A reel request sends only these: the full
 * catalog is ~73 KB and long prompts make chats skip instructions or cut their answer.
 */
export const REEL_TOOLS = ['create_sequence', 'add_reel_beat', 'auto_captions', 'check_layout', 'apply_video_style', 'auto_sfx', 'add_sfx', 'set_transition', 'add_text', 'export_cover', 'export_post_copy'];

/** The tools a pasted script may use for this request. */
export function toolsForRequest(request: string) {
  const writable = AGENT_TOOLS.filter((tool) => !READ_ONLY_TOOLS.includes(tool.name));
  return /\badd_reel_beat\b/.test(request) ? writable.filter((tool) => REEL_TOOLS.includes(tool.name)) : writable;
}

/**
 * Results of read-only tools the request names (the recipe of a story or reel, a video style),
 * read here because a pasted script cannot read anything back. Returns labelled JSON blocks.
 */
export function referenceFor(request: string) {
  const blocks: Array<{ label: string; data: unknown }> = [];
  if (/get_story_guide/.test(request)) {
    const footage = /footage/.test(request);
    const explainer = /kind "explainer"/.test(request);
    const animated = /animated/.test(request) || (!footage && !explainer);
    if (footage) blocks.push({ label: 'get_story_guide {"kind": "footage"} (recipe for a reel from text)', data: REEL_GUIDE });
    if (explainer) blocks.push({ label: 'get_story_guide {"kind": "explainer"} (recipe for a 3D explainer video)', data: EXPLAINER_GUIDE });
    if (animated) blocks.push({ label: 'get_story_guide {"kind": "animated"} (recipe for an animated story short)', data: STORY_GUIDE });
  }
  if (/explainer3d|kind "explainer"/.test(request)) {
    blocks.push({
      label: 'list_capabilities.explainer3d (worlds, their object ids, shots and events of a 3D explainer scene)',
      data: {
        worlds: EXPLAINER_WORLDS.map((world) => ({ id: world.value, use: world.use, objects: explainerObjects(world.value).map((object) => `${object.id} (${object.kind})`) })),
        shots: EXPLAINER_SHOTS,
        events: EXPLAINER_EVENT_HELP,
      },
    });
  }
  const named = VIDEO_STYLES.filter((style) => new RegExp(`["“'\\s]${style.id}["”'\\s.,]`, 'i').test(` ${request} `));
  if (named.length > 0) {
    named.forEach((style) => blocks.push({ label: `list_video_styles {"style": "${style.id}"}`, data: describeStyle(style) }));
  } else if (/list_video_styles/.test(request)) {
    blocks.push({ label: 'list_video_styles (pick one; then use its palette, fonts and animations, and end with apply_video_style)', data: VIDEO_STYLES.map((style) => ({ id: style.id, hint: style.hint, palette: style.palette, fonts: style.font.display })) });
  }
  return blocks;
}

/**
 * Instructions plus the current project, ready to paste into any chat assistant (Claude, ChatGPT,
 * Gemini...). The assistant answers with a JSON script that the "Editar con IA" panel previews
 * and runs. The user's request comes first; read-only tools are left out (a pasted script cannot
 * read results back) and what the request needs from them is included instead.
 */
export function buildAgentPrompt(state: AgentState, request = '', focus?: AgentFocus) {
  const tools = toolsForRequest(request).map((tool) => ({
    tool: tool.name,
    description: tool.description,
    args: tool.inputSchema.properties,
    required: tool.inputSchema.required ?? [],
  }));
  const transcript = transcriptDigest(state, 3000);
  const wanted = request.trim();
  const reference = referenceFor(wanted);
  return [
    '# REQUEST FROM THE USER (do exactly this)',
    wanted || '(describe here what you want, e.g. "add a title at the start and cut the pause between 12 s and 15 s")',
    ...focusLines(state, focus),
    '',
    '# HOW TO ANSWER',
    'You are editing a video in Studio Recorder, a browser video editor. Reply ONLY with a JSON array of steps, nothing else:',
    '[{"tool": "<name>", "args": {...}}, ...]',
    'The editor shows the steps to the user, then runs them in order and stops at the first error. Times are seconds on the timeline (or "hh:mm:ss:ff"). Positions x/y are 0..1 of the frame.',
    'Use the clip ids from the project below; clips created by earlier steps get new ids you cannot know, so prefer steps that target existing clips, or put new clips at explicit times.',
    `You cannot read anything back in this mode: do not use ${READ_ONLY_TOOLS.join(', ')}. When the request asks to read one of them, its result is in REFERENCE below. Credits of stock footage are listed for the user in the editor (Medios → Videos de stock), so no step is needed for them.`,
    'Write all texts the viewer sees or hears (voice, titles, code comments) in the language of the request.',
    ...(transcript ? ['To cut spoken words, use remove_ranges with times from the transcript (cut from just before the first word to just before the next kept word); remove_words with fillers=true removes hesitations. Cuts shift later times, which remove_ranges handles if you pass all ranges in one step.'] : []),
    ...(reference.length > 0 ? ['', '# REFERENCE (already read for you)', ...reference.flatMap((block) => [`## ${block.label}`, JSON.stringify(block.data)])] : []),
    '',
    '# PROJECT',
    JSON.stringify(describeProject(state)),
    ...(transcript ? ['', '# TRANSCRIPT ([start second] words)', transcript] : []),
    '',
    '# TOOLS',
    JSON.stringify(tools),
  ].join('\n');
}
