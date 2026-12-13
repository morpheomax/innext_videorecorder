import { AGENT_TOOLS, describeProject, type AgentState } from './tools';

/**
 * Instructions plus the current project, ready to paste into any chat assistant (Claude, ChatGPT,
 * Gemini...). The assistant answers with a JSON script that the "Script de edicion" panel runs.
 */
export function buildAgentPrompt(state: AgentState, request = '') {
  const tools = AGENT_TOOLS.filter((tool) => !['get_frame', 'find_silences', 'get_project', 'list_capabilities'].includes(tool.name)).map((tool) => ({
    tool: tool.name,
    description: tool.description,
    args: tool.inputSchema.properties,
    required: tool.inputSchema.required ?? [],
  }));
  return [
    'You are editing a video in Studio Recorder, a browser video editor. Reply ONLY with a JSON array of steps:',
    '[{"tool": "<name>", "args": {...}}, ...]',
    'Steps run in order and stop at the first error. Times are seconds on the timeline (or "hh:mm:ss:ff"). Positions x/y are 0..1 of the frame.',
    'Use the clip ids from the project below; clips created by earlier steps get new ids you cannot know, so prefer steps that target existing clips, or put new clips at explicit times.',
    '',
    `Request: ${request.trim() || '(describe here what you want, e.g. "add a title at the start and cut the pause between 12 s and 15 s")'}`,
    '',
    'Project:',
    JSON.stringify(describeProject(state)),
    '',
    'Tools:',
    JSON.stringify(tools),
  ].join('\n');
}
