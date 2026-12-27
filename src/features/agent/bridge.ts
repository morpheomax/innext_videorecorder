/**
 * Publishes the editing tools to AI agents:
 * - `window.studioRecorder`: call(name, args), run(script), getState(), tools (name + JSON Schema).
 *   Any agent that can run JavaScript in the page (browser-automation tools, Playwright, the
 *   DevTools console) can edit with it.
 * - WebMCP (`navigator.modelContext`), when the browser offers it: browser-native agents see the
 *   same tools without any setup. The API is experimental, so it is feature-detected and every
 *   call is guarded.
 * Calls run one at a time, in order, so a batch of edits never interleaves.
 */
import { repairJson } from './script-check';
import { AGENT_API_VERSION, AGENT_TOOLS, describeProject, runTool, type AgentEnv, type AgentResult } from './tools';

export interface ScriptStep {
  tool: string;
  args?: Record<string, unknown>;
}

export interface ScriptReport {
  ok: boolean;
  completed: number;
  results: Array<{ tool: string } & AgentResult>;
}

export interface StudioRecorderApi {
  version: string;
  help: string;
  tools: Array<{ name: string; title: string; description: string; inputSchema: unknown; readOnly: boolean }>;
  call(name: string, args?: Record<string, unknown>): Promise<AgentResult>;
  run(script: ScriptStep[] | { steps: ScriptStep[] } | string): Promise<ScriptReport>;
  getState(): ReturnType<typeof describeProject> | null;
}

declare global {
  interface Window {
    studioRecorder?: StudioRecorderApi;
  }
}

const HELP =
  'Studio Recorder editing API. Start with studioRecorder.call("get_project") and studioRecorder.call("list_capabilities"). ' +
  'Each tool in studioRecorder.tools has a JSON Schema for its args. Times are timeline seconds (or "hh:mm:ss:ff"). ' +
  'Every edit is one undo step. studioRecorder.run([{tool, args}, ...]) runs a list of calls and stops at the first error.';

/** Parses a pasted script: a JSON array of steps, or { steps: [...] }. Accepts "name" as an alias of "tool". */
export function parseScript(input: ScriptStep[] | { steps: ScriptStep[] } | string): ScriptStep[] {
  return parseAnswer(input).steps;
}

/**
 * Like parseScript, and says whether the text had to be repaired first (Markdown escapes such as
 * \_ or typographic quotes that chat apps add when the answer is copied).
 */
export function parseAnswer(input: ScriptStep[] | { steps: ScriptStep[] } | string): { steps: ScriptStep[]; repaired: boolean } {
  let value: unknown = input;
  let repaired = false;
  if (typeof input === 'string') {
    const trimmed = input.replace(/^\uFEFF/, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try {
      value = JSON.parse(trimmed);
    } catch (error) {
      try {
        value = JSON.parse(repairJson(trimmed));
        repaired = true;
      } catch {
        throw new Error(`The script is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  const steps = Array.isArray(value) ? value : (value as { steps?: unknown })?.steps;
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error('The script must be a JSON array of steps like [{"tool": "add_text", "args": {...}}].');
  }
  const parsed = steps.map((step, index) => {
    const entry = step as { tool?: unknown; name?: unknown; args?: unknown; arguments?: unknown };
    const tool = entry.tool ?? entry.name;
    if (typeof tool !== 'string') {
      throw new Error(`Step ${index + 1} has no "tool".`);
    }
    const args = entry.args ?? entry.arguments ?? {};
    if (typeof args !== 'object' || args === null || Array.isArray(args)) {
      throw new Error(`Step ${index + 1}: "args" must be an object.`);
    }
    return { tool, args: args as Record<string, unknown> };
  });
  return { steps: parsed, repaired };
}

/** The JSON part of a chat answer: a fenced block or the outermost [...] / {...}. */
export function extractScript(answer: string) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(answer);
  if (fenced) {
    return fenced[1];
  }
  const start = answer.search(/[[{]/);
  const end = Math.max(answer.lastIndexOf(']'), answer.lastIndexOf('}'));
  return start >= 0 && end > start ? answer.slice(start, end + 1) : answer;
}

/** Runs steps in order; stops at the first failure. */
export async function runScript(steps: ScriptStep[], call: (name: string, args?: Record<string, unknown>) => Promise<AgentResult>): Promise<ScriptReport> {
  const results: ScriptReport['results'] = [];
  for (const step of steps) {
    const result = await call(step.tool, step.args);
    results.push({ tool: step.tool, ...result });
    if (!result.ok) {
      return { ok: false, completed: results.length - 1, results };
    }
  }
  return { ok: true, completed: results.length, results };
}

/** Tools whose effect is not an undo step of the open sequence. */
const NOT_UNDOABLE = new Set(['create_sequence', 'open_sequence', 'rename_sequence', 'delete_sequence', 'export_video', 'export_timeline', 'export_cover', 'export_post_copy', 'save_project', 'set_proxies', 'undo', 'redo']);

/** A fingerprint of the open timeline (clips, tracks, markers): equal again once every change is undone. */
export function timelineSignature(state: ReturnType<typeof describeProject> | null) {
  return state ? JSON.stringify({ clips: state.clips, tracks: state.tracks, markers: state.markers }) : null;
}

/**
 * Takes back what a script run changed, so a retry does not add everything twice. When the run
 * started with create_sequence, that sequence is deleted and the one that was open comes back.
 * Otherwise it undoes until the timeline matches `before.timeline` (one tool can make more than one
 * undo step, e.g. a text that needs a new track), or, without it, once per completed editing step.
 */
export async function rollbackScript(
  steps: ScriptStep[],
  report: ScriptReport,
  before: { sequence: string | null; timeline: string | null },
  call: (name: string, args?: Record<string, unknown>) => Promise<AgentResult>,
  timeline: () => string | null = () => null,
): Promise<{ ok: boolean; message: string }> {
  const done = report.results.map((result, index) => ({ step: steps[index], result })).filter((entry) => entry.step && entry.result.ok);
  const created = done.find((entry) => entry.step.tool === 'create_sequence');
  if (created) {
    const id = (created.result.data as { id?: string } | undefined)?.id;
    if (before.sequence) {
      await call('open_sequence', { sequence: before.sequence });
    }
    const removed = id ? await call('delete_sequence', { sequence: id }) : { ok: false, message: 'The new sequence has no id.' };
    return removed.ok ? { ok: true, message: 'The new sequence was removed.' } : { ok: false, message: removed.message };
  }
  const undoable = done.filter((entry) => !NOT_UNDOABLE.has(entry.step.tool) && !AGENT_TOOLS.find((tool) => tool.name === entry.step.tool)?.readOnly).length;
  if (before.timeline !== null) {
    for (let attempt = 0; attempt < undoable * 4 + 10; attempt += 1) {
      if (timeline() === before.timeline) {
        return { ok: true, message: `${attempt} step(s) undone.` };
      }
      if (!(await call('undo')).ok) break;
    }
    return timeline() === before.timeline ? { ok: true, message: 'Undone.' } : { ok: false, message: 'The timeline could not be brought back to how it was.' };
  }
  let undone = 0;
  for (; undone < undoable; undone += 1) {
    if (!(await call('undo')).ok) break;
  }
  return { ok: undone === undoable, message: `${undone} step(s) undone.` };
}

interface WebMcpContent {
  type: 'text' | 'image';
  text?: string;
  data?: string;
  mimeType?: string;
}

interface WebMcpTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: unknown;
  annotations?: { readOnlyHint?: boolean };
  execute: (args: Record<string, unknown>) => Promise<{ content: WebMcpContent[]; isError?: boolean }>;
}

interface ModelContext {
  provideContext?: (context: { tools: WebMcpTool[] }) => void;
  registerTool?: (tool: WebMcpTool) => { unregister?: () => void } | void;
  unregisterTool?: (name: string) => void;
  clearContext?: () => void;
}

function toWebMcp(result: AgentResult) {
  const content: WebMcpContent[] = [{ type: 'text', text: JSON.stringify({ ok: result.ok, message: result.message, ...(result.data === undefined ? {} : { data: result.data }) }) }];
  if (result.image) {
    const [, mimeType = 'image/jpeg', data = ''] = /^data:([^;]+);base64,(.*)$/.exec(result.image) ?? [];
    content.push({ type: 'image', data, mimeType });
  }
  return { content, isError: !result.ok };
}

/**
 * Installs the API while the editor is open. `getEnv` returns the editor's current environment
 * (rebuilt on every render). Returns the uninstall function.
 */
export function installAgentBridge(getEnv: () => AgentEnv | null): () => void {
  let queue: Promise<unknown> = Promise.resolve();
  const call = (name: string, args?: Record<string, unknown>) => {
    const next = queue.then(() => {
      const env = getEnv();
      return env ? runTool(name, args ?? {}, env) : { ok: false, message: 'The editor is not open.' };
    });
    queue = next.catch(() => undefined);
    return next;
  };

  const api: StudioRecorderApi = {
    version: AGENT_API_VERSION,
    help: HELP,
    tools: AGENT_TOOLS.map((tool) => ({ name: tool.name, title: tool.title, description: tool.description, inputSchema: tool.inputSchema, readOnly: Boolean(tool.readOnly) })),
    call,
    run: async (script) => {
      let steps: ScriptStep[];
      try {
        steps = parseScript(script);
      } catch (error) {
        return { ok: false, completed: 0, results: [{ tool: '(script)', ok: false, message: error instanceof Error ? error.message : String(error) }] };
      }
      return runScript(steps, call);
    },
    getState: () => {
      const env = getEnv();
      return env ? describeProject(env.getState()) : null;
    },
  };
  window.studioRecorder = api;
  document.documentElement.dataset.agentApi = AGENT_API_VERSION;
  window.dispatchEvent(new CustomEvent('studiorecorder:ready', { detail: { version: AGENT_API_VERSION } }));

  const cleanups: Array<() => void> = [];
  const modelContext = (navigator as Navigator & { modelContext?: ModelContext }).modelContext;
  if (modelContext) {
    const webTools: WebMcpTool[] = AGENT_TOOLS.map((tool) => ({
      name: `studio_${tool.name}`,
      title: tool.title,
      description: `Studio Recorder video editor: ${tool.description}`,
      inputSchema: tool.inputSchema,
      annotations: { readOnlyHint: Boolean(tool.readOnly) },
      execute: async (args) => toWebMcp(await call(tool.name, args)),
    }));
    try {
      if (modelContext.registerTool) {
        for (const tool of webTools) {
          const registration = modelContext.registerTool(tool);
          cleanups.push(() => (registration && registration.unregister ? registration.unregister() : modelContext.unregisterTool?.(tool.name)));
        }
      } else if (modelContext.provideContext) {
        modelContext.provideContext({ tools: webTools });
        cleanups.push(() => (modelContext.clearContext ? modelContext.clearContext() : modelContext.provideContext?.({ tools: [] })));
      }
    } catch {
      // WebMCP is experimental: the window API keeps working without it.
    }
  }

  return () => {
    cleanups.forEach((cleanup) => {
      try {
        cleanup();
      } catch {
        // Ignore: the page is closing the editor anyway.
      }
    });
    if (window.studioRecorder === api) {
      delete window.studioRecorder;
      delete document.documentElement.dataset.agentApi;
    }
  };
}
