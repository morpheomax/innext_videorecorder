/** OpenAI agent loop (Chat Completions with function tools), run in the browser with the user's key. */
import { AGENT_SYSTEM_PROMPT, AgentStopped, agentToolSpecs, MAX_AGENT_TURNS, toolResultText, type AgentEvent, type LlmSettings, type ToolCaller } from './llm';

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

type ChatMessage =
  | { role: 'system' | 'user'; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export async function runOpenAiAgent(settings: LlmSettings, task: string, callTool: ToolCaller, onEvent: (event: AgentEvent) => void, signal: AbortSignal) {
  const tools = agentToolSpecs().map((tool) => ({ type: 'function' as const, function: { name: tool.name, description: tool.description, parameters: tool.input_schema } }));
  const messages: ChatMessage[] = [
    { role: 'system', content: AGENT_SYSTEM_PROMPT },
    { role: 'user', content: task },
  ];
  let steps = 0;
  for (let turn = 0; turn < MAX_AGENT_TURNS; turn += 1) {
    if (signal.aborted) {
      throw new AgentStopped();
    }
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey.trim()}` },
      body: JSON.stringify({ model: settings.model, messages, tools }),
      signal,
    });
    const body = (await response.json().catch(() => null)) as { error?: { message?: string }; choices?: Array<{ message: { content: string | null; tool_calls?: ToolCall[] }; finish_reason: string }> } | null;
    if (!response.ok || !body?.choices?.length) {
      throw new Error(`OpenAI respondio ${response.status}: ${body?.error?.message ?? 'sin detalle'}`);
    }
    const message = body.choices[0].message;
    messages.push({ role: 'assistant', content: message.content ?? null, ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}) });
    if (message.content?.trim()) {
      onEvent({ type: 'text', text: message.content.trim() });
    }
    const calls = message.tool_calls ?? [];
    if (calls.length === 0) {
      onEvent({ type: 'done', steps });
      return steps;
    }
    const images: string[] = [];
    for (const call of calls) {
      if (signal.aborted) {
        throw new AgentStopped();
      }
      let args: Record<string, unknown> = {};
      try {
        args = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
      } catch {
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify({ ok: false, message: 'Arguments are not valid JSON.' }) });
        continue;
      }
      const result = await callTool(call.function.name, args);
      steps += 1;
      onEvent({ type: 'tool', name: call.function.name, args, ok: result.ok, message: result.message });
      messages.push({ role: 'tool', tool_call_id: call.id, content: toolResultText(result) });
      if (result.image) {
        images.push(result.image);
      }
    }
    // Tool messages carry text only: frames from get_frame go in a user message after them.
    if (images.length) {
      messages.push({ role: 'user', content: [{ type: 'text', text: 'Frames returned by get_frame, in order:' }, ...images.map((url) => ({ type: 'image_url' as const, image_url: { url } }))] });
    }
  }
  throw new Error(`Se alcanzo el limite de ${MAX_AGENT_TURNS} turnos. Revisa el resultado y pide lo que falte.`);
}
