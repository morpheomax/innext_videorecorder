import { focusLines, transcriptDigest, type AgentFocus } from './llm';
import { AGENT_TOOLS, describeProject, type AgentState } from './tools';

/**
 * Instructions plus the current project, ready to paste into any chat assistant (Claude, ChatGPT,
 * Gemini...). The assistant answers with a JSON script that the "Editar con IA" panel previews
 * and runs. Read-only tools are left out: a pasted script cannot read results back.
 */
export function buildAgentPrompt(state: AgentState, request = '', focus?: AgentFocus) {
  const tools = AGENT_TOOLS.filter((tool) => !tool.readOnly && tool.name !== 'transcribe').map((tool) => ({
    tool: tool.name,
    description: tool.description,
    args: tool.inputSchema.properties,
    required: tool.inputSchema.required ?? [],
  }));
  const transcript = transcriptDigest(state, 3000);
  return [
    'You are editing a video in Studio Recorder, a browser video editor. Reply ONLY with a JSON array of steps:',
    '[{"tool": "<name>", "args": {...}}, ...]',
    'Steps run in order and stop at the first error. Times are seconds on the timeline (or "hh:mm:ss:ff"). Positions x/y are 0..1 of the frame.',
    'Use the clip ids from the project below; clips created by earlier steps get new ids you cannot know, so prefer steps that target existing clips, or put new clips at explicit times.',
    ...(transcript ? ['To cut spoken words, use remove_ranges with times from the transcript (cut from just before the first word to just before the next kept word); remove_words with fillers=true removes hesitations. Cuts shift later times, which remove_ranges handles if you pass all ranges in one step.'] : []),
    '',
    `Request: ${request.trim() || '(describe here what you want, e.g. "add a title at the start and cut the pause between 12 s and 15 s")'}`,
    ...focusLines(state, focus),
    '',
    'Project:',
    JSON.stringify(describeProject(state)),
    ...(transcript ? ['', 'Transcript ([start second] words):', transcript] : []),
    '',
    'Tools:',
    JSON.stringify(tools),
  ].join('\n');
}
