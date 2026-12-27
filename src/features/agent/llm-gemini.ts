/** Gemini agent loop (generateContent with function declarations), run in the browser with the user's key. */
import { AGENT_SYSTEM_PROMPT, AgentStopped, agentToolSpecs, MAX_AGENT_TURNS, splitDataUrl, type AgentEvent, type LlmSettings, type ToolCaller } from './llm';
import type { AgentResult } from './tools';

type Part =
  | { text: string; thoughtSignature?: string; thought?: boolean }
  | { functionCall: { name: string; args?: Record<string, unknown>; id?: string }; thoughtSignature?: string }
  | { functionResponse: { name: string; response: Record<string, unknown>; id?: string } }
  | { inlineData: { mimeType: string; data: string } };

interface Content {
  role: 'user' | 'model';
  parts: Part[];
}

/** Gemini takes an OpenAPI subset: no additionalProperties or $schema, and a list of types becomes anyOf. */
export function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(toGeminiSchema);
  }
  if (!schema || typeof schema !== 'object') {
    return schema;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === 'additionalProperties' || key === '$schema') {
      continue;
    }
    if (key === 'properties' && value && typeof value === 'object') {
      out.properties = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([name, prop]) => [name, toGeminiSchema(prop)]));
      continue;
    }
    out[key] = toGeminiSchema(value);
  }
  if (Array.isArray(out.type)) {
    const { type, description, ...rest } = out;
    return { ...(description ? { description } : {}), anyOf: (type as string[]).map((one) => ({ type: one, ...rest })) };
  }
  return out;
}

function responseFor(result: AgentResult): Record<string, unknown> {
  return { ok: result.ok, message: result.message, ...(result.data === undefined ? {} : { data: result.data }) };
}

export async function runGeminiAgent(settings: LlmSettings, task: string, callTool: ToolCaller, onEvent: (event: AgentEvent) => void, signal: AbortSignal) {
  const tools = [{ functionDeclarations: agentToolSpecs().map((tool) => ({ name: tool.name, description: tool.description, parameters: toGeminiSchema(tool.input_schema) })) }];
  const contents: Content[] = [{ role: 'user', parts: [{ text: task }] }];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent`;
  let steps = 0;
  for (let turn = 0; turn < MAX_AGENT_TURNS; turn += 1) {
    if (signal.aborted) {
      throw new AgentStopped();
    }
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.apiKey.trim() },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: AGENT_SYSTEM_PROMPT }] }, contents, tools }),
      signal,
    });
    const body = (await response.json().catch(() => null)) as { error?: { message?: string }; promptFeedback?: { blockReason?: string }; candidates?: Array<{ content?: { parts?: Part[] }; finishReason?: string }> } | null;
    if (!response.ok) {
      const hint = response.status === 404 ? ' Prueba con otro modelo de la lista.' : '';
      throw new Error(`Gemini respondio ${response.status}: ${body?.error?.message ?? 'sin detalle'}.${hint}`);
    }
    const candidate = body?.candidates?.[0];
    if (!candidate?.content?.parts) {
      const reason = body?.promptFeedback?.blockReason ?? candidate?.finishReason ?? 'sin respuesta';
      throw new Error(`Gemini no respondio (${reason}). Reformula la peticion.`);
    }
    // The model turn goes back exactly as received: Gemini 3+ checks the thought signatures in it.
    const parts = candidate.content.parts;
    contents.push({ role: 'model', parts });
    const text = parts
      .filter((part): part is { text: string; thought?: boolean } => 'text' in part && !part.thought)
      .map((part) => part.text)
      .join('')
      .trim();
    if (text) {
      onEvent({ type: 'text', text });
    }
    const calls = parts.filter((part): part is Extract<Part, { functionCall: unknown }> => 'functionCall' in part);
    if (calls.length === 0) {
      onEvent({ type: 'done', steps });
      return steps;
    }
    const replies: Part[] = [];
    const images: Part[] = [];
    for (const { functionCall } of calls) {
      if (signal.aborted) {
        throw new AgentStopped();
      }
      const args = functionCall.args ?? {};
      const result = await callTool(functionCall.name, args);
      steps += 1;
      onEvent({ type: 'tool', name: functionCall.name, args, ok: result.ok, message: result.message });
      replies.push({ functionResponse: { name: functionCall.name, response: responseFor(result), ...(functionCall.id ? { id: functionCall.id } : {}) } });
      if (result.image) {
        const { mediaType, data } = splitDataUrl(result.image);
        images.push({ inlineData: { mimeType: mediaType, data } });
      }
    }
    // Function responses first, then the frames from get_frame, all in one user turn.
    contents.push({ role: 'user', parts: images.length ? [...replies, { text: 'Frames returned by get_frame, in order:' }, ...images] : replies });
  }
  throw new Error(`Se alcanzo el limite de ${MAX_AGENT_TURNS} turnos. Revisa el resultado y pide lo que falte.`);
}
