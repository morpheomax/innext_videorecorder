/**
 * Checks a pasted AI answer before it touches the timeline: every step against its tool's JSON
 * Schema (the same schemas the prompt sends), with fixes for the mistakes chats make most (a key
 * one level too deep, a value in the wrong case, a number out of range), and the voice length.
 */
import { collectArgIssues, type ArgIssue, type JsonSchema } from './schema';
import { AGENT_TOOLS, findTool } from './tools';

export interface StepFix {
  kind: 'remove' | 'move' | 'set' | 'drop-step';
  path: Array<string | number>;
  /** move: where the value goes. */
  to?: Array<string | number>;
  /** set: the new value. */
  value?: unknown;
  /** Short English description, e.g. 'move "scene.accentColor" to "accentColor"'. */
  description: string;
}

export interface StepIssue {
  index: number;
  tool: string;
  message: string;
  /** False for steps that run fine but do nothing useful (read-only tools in a script). */
  blocking: boolean;
  fix?: StepFix;
}

export interface ScriptCheck {
  issues: StepIssue[];
  /** Steps without a blocking issue. */
  valid: number;
  /** Rough voice length in seconds from the narration texts (0 when there is none). */
  estimatedSeconds: number;
}

interface Step {
  tool: string;
  args?: Record<string, unknown>;
}

/** Words per second of the narration voices at speed 1 (measured on the Piper voices). */
const WORDS_PER_SECOND = 2.6;

/**
 * Repairs what chat apps add to JSON when it is copied as Markdown: backslashes before characters
 * that JSON never escapes (\_ \[ \*), which JSON.parse rejects anyway, and typographic quotes used
 * as JSON quotes. Text inside strings is kept as it is.
 */
export function repairJson(text: string) {
  let out = '';
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\') {
      const next = text[index + 1] ?? '';
      if (inString && '"\\/bfnrtu'.includes(next) && next !== '') {
        out += char + next;
        index += 1;
      }
      // Anything else: an invalid escape, so the backslash is dropped and the character kept.
      continue;
    }
    if (!inString && (char === '\u201c' || char === '\u201d')) {
      out += '"';
      inString = true;
      continue;
    }
    if (inString && (char === '\u201d' || char === '\u201c') && /^\s*[:,}\]]/.test(text.slice(index + 1))) {
      out += '"';
      inString = false;
      continue;
    }
    if (char === '"') {
      inString = !inString;
    }
    out += char;
  }
  return out;
}

function schemaAt(root: JsonSchema, path: Array<string | number>): JsonSchema | null {
  let schema: JsonSchema | undefined = root;
  for (const part of path) {
    if (!schema) return null;
    if (typeof part === 'number') {
      schema = schema.type === 'array' ? schema.items : undefined;
    } else {
      schema = schema.type === 'object' ? schema.properties[part] : undefined;
    }
  }
  return schema ?? null;
}

function valueAt(root: unknown, path: Array<string | number>) {
  return path.reduce<unknown>(
    (value, part) =>
      value && typeof value === 'object' ? (value as Record<string | number, unknown>)[part] : undefined,
    root,
  );
}

function labelOf(path: Array<string | number>) {
  return path.reduce<string>(
    (text, part) => (typeof part === 'number' ? `${text}[${part}]` : text ? `${text}.${part}` : part),
    '',
  );
}

function fixFor(issue: ArgIssue, schema: JsonSchema, args: Record<string, unknown>): StepFix | undefined {
  const { path } = issue;
  if (issue.unknownKey) {
    // The key exists one level up (e.g. accentColor written inside scene): move it there.
    for (let depth = path.length - 2; depth >= 0; depth -= 1) {
      const target = [...path.slice(0, depth), issue.unknownKey];
      const parent = schemaAt(schema, path.slice(0, depth));
      if (parent?.type === 'object' && parent.properties[issue.unknownKey] && valueAt(args, target) === undefined) {
        return { kind: 'move', path, to: target, description: `move "${labelOf(path)}" to "${labelOf(target)}"` };
      }
    }
    return { kind: 'remove', path, description: `remove "${labelOf(path)}"` };
  }
  const field = schemaAt(schema, path);
  const value = valueAt(args, path);
  if (field?.type === 'string' && field.enum && typeof value === 'string') {
    const wanted = value
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-');
    const match = field.enum.find((option) => option.toLowerCase() === wanted);
    if (match) {
      return { kind: 'set', path, value: match, description: `use "${match}"` };
    }
  }
  if ((field?.type === 'number' || field?.type === 'integer') && typeof value === 'number' && Number.isFinite(value)) {
    let fixed = field.type === 'integer' ? Math.round(value) : value;
    if (field.minimum !== undefined) fixed = Math.max(field.minimum, fixed);
    if (field.maximum !== undefined) fixed = Math.min(field.maximum, fixed);
    if (fixed !== value) {
      return { kind: 'set', path, value: fixed, description: `use ${fixed}` };
    }
  }
  if (field?.type === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return { kind: 'set', path, value: Number(value), description: `use the number ${Number(value)}` };
  }
  return undefined;
}

/** Checks every step without running anything. */
export function checkScript(steps: Step[]): ScriptCheck {
  const issues: StepIssue[] = [];
  let words = 0;
  steps.forEach((step, index) => {
    const tool = findTool(step.tool);
    if (!tool) {
      const near = AGENT_TOOLS.find(
        (entry) =>
          entry.name ===
          step.tool
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, '_'),
      );
      issues.push({
        index,
        tool: step.tool,
        blocking: true,
        message: `Unknown tool "${step.tool}".`,
        fix: near
          ? { kind: 'set', path: [], value: near.name, description: `use "${near.name}"` }
          : { kind: 'drop-step', path: [], description: 'skip this step' },
      });
      return;
    }
    const args = step.args ?? {};
    if (tool.readOnly) {
      issues.push({
        index,
        tool: step.tool,
        blocking: false,
        message: `${step.tool} only reads the project; in a pasted answer it does nothing.`,
        fix: { kind: 'drop-step', path: [], description: 'skip this step' },
      });
      return;
    }
    for (const issue of collectArgIssues(tool.inputSchema, args)) {
      issues.push({
        index,
        tool: step.tool,
        blocking: true,
        message: issue.message,
        fix: fixFor(issue, tool.inputSchema, args),
      });
    }
    if ((step.tool === 'add_reel_beat' || step.tool === 'add_voiceover') && typeof args.text === 'string') {
      words += args.text.split(/\s+/).filter(Boolean).length;
    }
  });
  const broken = new Set(issues.filter((issue) => issue.blocking).map((issue) => issue.index));
  return {
    issues,
    valid: steps.length - broken.size,
    estimatedSeconds: words > 0 ? Math.round(words / WORDS_PER_SECOND) : 0,
  };
}

function setAt(root: Record<string | number, unknown>, path: Array<string | number>, value: unknown) {
  const parent = valueAt(root, path.slice(0, -1)) as Record<string | number, unknown> | undefined;
  if (parent && typeof parent === 'object') {
    parent[path[path.length - 1]] = value;
  }
}

function removeAt(root: Record<string | number, unknown>, path: Array<string | number>) {
  const parent = valueAt(root, path.slice(0, -1)) as Record<string | number, unknown> | undefined;
  if (parent && typeof parent === 'object') {
    delete parent[path[path.length - 1]];
  }
}

/**
 * Applies every fix found by checkScript and returns new steps (the input is not changed).
 * Steps with a blocking issue that has no fix are kept, so the user still sees them.
 */
export function applyFixes<T extends Step>(steps: T[], issues: StepIssue[]): T[] {
  const copy = steps.map((step) => ({ ...step, args: structuredClone(step.args ?? {}) }));
  const dropped = new Set<number>();
  for (const issue of issues) {
    const fix = issue.fix;
    const step = copy[issue.index];
    if (!fix || !step) continue;
    if (fix.kind === 'drop-step') {
      dropped.add(issue.index);
    } else if (fix.path.length === 0 && fix.kind === 'set') {
      step.tool = String(fix.value);
    } else if (fix.kind === 'remove') {
      removeAt(step.args, fix.path);
    } else if (fix.kind === 'move' && fix.to) {
      const value = valueAt(step.args, fix.path);
      removeAt(step.args, fix.path);
      setAt(step.args, fix.to, value);
    } else if (fix.kind === 'set') {
      setAt(step.args, fix.path, fix.value);
    }
  }
  return copy.filter((_, index) => !dropped.has(index));
}
