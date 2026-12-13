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

function check(schema: JsonSchema, value: unknown, path: string): void {
  if (Array.isArray(schema.type)) {
    if (typeof value !== 'number' && typeof value !== 'string') {
      throw new ArgumentError(`${path} must be a number of seconds or a timecode string.`);
    }
    return;
  }
  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new ArgumentError(`${path} must be an object.`);
      }
      const record = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (record[key] === undefined) {
          throw new ArgumentError(`Missing required argument "${path === 'args' ? key : `${path}.${key}`}".`);
        }
      }
      for (const [key, entry] of Object.entries(record)) {
        const child = schema.properties[key];
        if (!child) {
          if (schema.additionalProperties === false) {
            throw new ArgumentError(`Unknown argument "${key}". Allowed: ${Object.keys(schema.properties).join(', ')}.`);
          }
          continue;
        }
        if (entry !== undefined) {
          check(child, entry, path === 'args' ? key : `${path}.${key}`);
        }
      }
      return;
    }
    case 'array':
      if (!Array.isArray(value)) {
        throw new ArgumentError(`${path} must be an array.`);
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        throw new ArgumentError(`${path} needs at least ${schema.minItems} item(s).`);
      }
      value.forEach((item, index) => check(schema.items, item, `${path}[${index}]`));
      return;
    case 'string':
      if (typeof value !== 'string') {
        throw new ArgumentError(`${path} must be a string.`);
      }
      if (schema.enum && !schema.enum.includes(value)) {
        throw new ArgumentError(`${path} must be one of: ${schema.enum.join(', ')}.`);
      }
      return;
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value))) {
        throw new ArgumentError(`${path} must be ${schema.type === 'integer' ? 'an integer' : 'a number'}.`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        throw new ArgumentError(`${path} must be >= ${schema.minimum}.`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        throw new ArgumentError(`${path} must be <= ${schema.maximum}.`);
      }
      return;
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw new ArgumentError(`${path} must be true or false.`);
      }
  }
}

/** Throws an ArgumentError describing the first problem found. */
export function validateArgs(schema: JsonSchema, value: unknown) {
  check(schema, value ?? {}, 'args');
}
