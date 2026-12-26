/** Claude agent loop (Messages API, manual loop with client tools), run in the browser with the user's key. */
import Anthropic from '@anthropic-ai/sdk';
import { AGENT_SYSTEM_PROMPT, AgentStopped, agentToolSpecs, MAX_AGENT_TURNS, splitDataUrl, toolResultText, type AgentEvent, type LlmSettings, type ToolCaller } from './llm';

export async function runClaudeAgent(settings: LlmSettings, task: string, callTool: ToolCaller, onEvent: (event: AgentEvent) => void, signal: AbortSignal) {
  // The key is the user's own and stays in their browser; requests go straight to Anthropic.
  const client = new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true });
  const tools = agentToolSpecs() as Anthropic.Beta.BetaTool[];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: task }];
  let steps = 0;
  for (let turn = 0; turn < MAX_AGENT_TURNS; turn += 1) {
    if (signal.aborted) {
      throw new AgentStopped();
    }
    const response = await client.beta.messages.create(
      {
        model: settings.model,
        max_tokens: 16000,
        // Stable system prompt and tool list first, then auto-caching of the growing conversation.
        system: AGENT_SYSTEM_PROMPT,
        tools,
        messages,
        cache_control: { type: 'ephemeral' },
        output_config: { effort: 'medium' },
        // If a safety classifier declines, the API retries on a suitable model in the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal },
    );
    if (response.stop_reason === 'refusal') {
      throw new Error('Claude rechazo la solicitud. Prueba a reformularla.');
    }
    // Keep the whole assistant turn (thinking blocks included) unchanged in the history.
    messages.push({ role: 'assistant', content: response.content });
    for (const block of response.content) {
      if (block.type === 'text' && block.text.trim()) {
        onEvent({ type: 'text', text: block.text.trim() });
      }
    }
    if (response.stop_reason === 'pause_turn') {
      continue;
    }
    if (response.stop_reason === 'max_tokens') {
      throw new Error('La respuesta de Claude se corto (max_tokens). Pide un cambio mas acotado.');
    }
    const calls = response.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use');
    if (calls.length === 0) {
      onEvent({ type: 'done', steps });
      return steps;
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    // Tools change the timeline, so they run one at a time, in order.
    for (const call of calls) {
      if (signal.aborted) {
        throw new AgentStopped();
      }
      const args = (call.input ?? {}) as Record<string, unknown>;
      const result = await callTool(call.name, args);
      steps += 1;
      onEvent({ type: 'tool', name: call.name, args, ok: result.ok, message: result.message });
      const content: Array<Anthropic.Beta.BetaTextBlockParam | Anthropic.Beta.BetaImageBlockParam> = [{ type: 'text', text: toolResultText(result) }];
      if (result.image) {
        const { mediaType, data } = splitDataUrl(result.image);
        content.push({ type: 'image', source: { type: 'base64', media_type: mediaType as 'image/jpeg', data } });
      }
      results.push({ type: 'tool_result', tool_use_id: call.id, content, ...(result.ok ? {} : { is_error: true }) });
    }
    // All results of one turn go back in a single user message.
    messages.push({ role: 'user', content: results });
  }
  throw new Error(`Se alcanzo el limite de ${MAX_AGENT_TURNS} turnos. Revisa el resultado y pide lo que falte.`);
}
