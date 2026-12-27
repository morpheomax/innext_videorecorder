/**
 * Minimal JSON Schema subset used by the agent tools: enough to describe arguments to an LLM
 * (the schemas are published as-is through WebMCP and window.studioRecorder.tools) and to
 * validate what it sends back with clear, fixable error messages.
 */
export type JsonSchema =
  | { type: 'object'; description?: string; properties: Record<string, JsonSchema>; required?: string[]; additionalProperties?: boolean }
  | { type: 'array'; description?: string; items: JsonSchema; minItems?: number }
  | { type: 'string'; description?: string; enum?: readonly string[] }
  | { type: 'number'; description?: string; minimum?: number; maximum?: number }
  | { type: 'integer'; description?: string; minimum?: number; maximum?: number }
  | { type: 'boolean'; description?: string }
  | { type: ['number', 'string']; description?: string };

export class ArgumentError extends Error {}

/** One problem in the arguments. `path` is the keys and indices from the root (empty for the root). */
export interface ArgIssue {
  path: Array<string | number>;
  message: string;
  /** Set when the problem is a key the schema does not allow (it can be removed or moved). */
  unknownKey?: string;
}

function label(path: Array<string | number>) {
  if (path.length === 0) {
    return 'args';
  }
  return path.reduce<string>((text, part) => (typeof part === 'number' ? `${text}[${part}]` : text ? `${text}.${part}` : part), '');
}

function check(schema: JsonSchema, value: unknown, path: Array<string | number>, issues: ArgIssue[]): void {
  const at = label(path);
  if (Array.isArray(schema.type)) {
    if (typeof value !== 'number' && typeof value !== 'string') {
      issues.push({ path, message: `${at} must be a number of seconds or a timecode string.` });
    }
    return;
  }
  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        issues.push({ path, message: `${at} must be an object.` });
        return;
      }
      const record = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (record[key] === undefined) {
          issues.push({ path: [...path, key], message: `Missing required argument "${label([...path, key])}".` });
        }
      }
      for (const [key, entry] of Object.entries(record)) {
        const child = schema.properties[key];
        if (!child) {
          if (schema.additionalProperties === false) {
            issues.push({ path: [...path, key], unknownKey: key, message: `Unknown argument "${label([...path, key])}". Allowed: ${Object.keys(schema.properties).join(', ')}.` });
          }
          continue;
        }
        if (entry !== undefined) {
          check(child, entry, [...path, key], issues);
        }
      }
      return;
    }
    case 'array':
      if (!Array.isArray(value)) {
        issues.push({ path, message: `${at} must be an array.` });
        return;
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        issues.push({ path, message: `${at} needs at least ${schema.minItems} item(s).` });
      }
      value.forEach((item, index) => check(schema.items, item, [...path, index], issues));
      return;
    case 'string':
      if (typeof value !== 'string') {
        issues.push({ path, message: `${at} must be a string.` });
      } else if (schema.enum && !schema.enum.includes(value)) {
        issues.push({ path, message: `${at} must be one of: ${schema.enum.join(', ')}.` });
      }
      return;
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value))) {
        issues.push({ path, message: `${at} must be ${schema.type === 'integer' ? 'an integer' : 'a number'}.` });
      } else if (schema.minimum !== undefined && value < schema.minimum) {
        issues.push({ path, message: `${at} must be >= ${schema.minimum}.` });
      } else if (schema.maximum !== undefined && value > schema.maximum) {
        issues.push({ path, message: `${at} must be <= ${schema.maximum}.` });
      }
      return;
    case 'boolean':
      if (typeof value !== 'boolean') {
        issues.push({ path, message: `${at} must be true or false.` });
      }
  }
}

/** Every problem in the arguments, in schema order (empty when they are valid). */
export function collectArgIssues(schema: JsonSchema, value: unknown): ArgIssue[] {
  const issues: ArgIssue[] = [];
  check(schema, value ?? {}, [], issues);
  return issues;
}

/** Throws an ArgumentError describing the first problem found. */
export function validateArgs(schema: JsonSchema, value: unknown) {
  const [first] = collectArgIssues(schema, value);
  if (first) {
    throw new ArgumentError(first.message);
  }
}
