import { afterEach, describe, expect, it, vi } from 'vitest';
import { EDITOR_TRACKS } from '../editor/model/timeline/tracks';
import type { EditorClip } from '../editor/types';
import { extractScript, parseScript } from './bridge';
import { agentToolSpecs, buildTaskMessage, transcriptDigest, type AgentEvent } from './llm';
import { buildAgentPrompt, referenceFor } from './prompt';
import { buildReelRequest } from './reel-request';
import type { AgentResult, AgentState } from './tools';

const create = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { create } };
  },
}));

function state(clips: EditorClip[] = []): AgentState {
  return { name: 'P', format: '9:16', fps: 30, playhead: 0, duration: 10, isPlaying: false, clips, tracks: [...EDITOR_TRACKS], lockedTrackIds: [], markers: [], inPoint: null, outPoint: null, media: [], selectedClipIds: [] };
}

const spoken: EditorClip = {
  id: 'a', name: 'a', kind: 'video', trackId: 'video-1', startTime: 0, trimStart: 0, trimEnd: 10, duration: 10, volume: 1, muted: false,
  transcript: { model: 'whisper-base', words: [{ text: 'Hola', start: 0.5, end: 0.9 }, { text: 'mundo.', start: 1, end: 1.4 }, { text: 'Chao', start: 3, end: 3.3 }] },
};

afterEach(() => {
  create.mockReset();
  vi.unstubAllGlobals();
});

describe('prompts', () => {
  it('pulls the JSON out of a chat answer with prose around it', () => {
    expect(parseScript(extractScript('Claro:\n```json\n[{"tool":"add_marker","args":{"time":1}}]\n```\nListo'))).toEqual([{ tool: 'add_marker', args: { time: 1 } }]);
    expect(parseScript(extractScript('Aqui: [{"tool":"add_marker","args":{"time":2}}] eso es todo'))[0].args).toEqual({ time: 2 });
  });

  it('includes the transcript with times in the task and the copy/paste prompt', () => {
    expect(transcriptDigest(state([spoken]))).toBe('[0.5] Hola mundo.\n[3.0] Chao');
    const task = buildTaskMessage(state([spoken]), 'quita la pausa');
    expect(task).toContain('Request: quita la pausa');
    expect(task).toContain('"transcribedWords":3');
    expect(task).not.toContain('"words"');
    const prompt = buildAgentPrompt(state([spoken]), 'x');
    expect(prompt).toContain('[0.5] Hola mundo.');
    expect(prompt).not.toContain('"tool":"get_project"');
    expect(prompt).toContain('"tool":"remove_ranges"');
  });
});

describe('Claude agent loop', () => {
  it('runs tool calls, sends all results back in one message with images, and stops at end_turn', async () => {
    create
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'Voy.' },
          { type: 'tool_use', id: 't1', name: 'add_marker', input: { time: 1 } },
          { type: 'tool_use', id: 't2', name: 'get_frame', input: { time: 1 } },
        ],
      })
      .mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Listo.' }] });
    const calls: string[] = [];
    const callTool = async (name: string): Promise<AgentResult> => {
      calls.push(name);
      return name === 'get_frame' ? { ok: true, message: 'frame', image: 'data:image/jpeg;base64,QUJD' } : { ok: true, message: 'ok' };
    };
    const events: AgentEvent[] = [];
    const { runClaudeAgent } = await import('./llm-claude');
    const steps = await runClaudeAgent({ provider: 'claude', apiKey: 'k', model: 'claude-opus-5-5' }, 'task', callTool, (event) => events.push(event), new AbortController().signal);
    expect(steps).toBe(2);
    expect(calls).toEqual(['add_marker', 'get_frame']);
    const second = create.mock.calls[1][0];
    expect(second.model).toBe('claude-opus-5-5');
    expect(second.cache_control).toEqual({ type: 'ephemeral' });
    // The history array keeps growing after the call: the tool results are its third entry.
    const last = second.messages[2];
    expect(last.role).toBe('user');
    expect(last.content).toHaveLength(2);
    expect(last.content[1].content[1]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } });
    expect(second.messages[1].content).toHaveLength(3);
    expect(events.map((event) => event.type)).toEqual(['text', 'tool', 'tool', 'text', 'done']);
  });

  it('reports refusals and marks failed tools as errors', async () => {
    create.mockResolvedValueOnce({ stop_reason: 'refusal', content: [] });
    const { runClaudeAgent } = await import('./llm-claude');
    await expect(runClaudeAgent({ provider: 'claude', apiKey: 'k', model: 'm' }, 't', async () => ({ ok: true, message: '' }), () => undefined, new AbortController().signal)).rejects.toThrow(/rechazo/);

    create.mockResolvedValueOnce({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'x', name: 'split_clip', input: {} }] }).mockResolvedValueOnce({ stop_reason: 'end_turn', content: [] });
    await runClaudeAgent({ provider: 'claude', apiKey: 'k', model: 'm' }, 't', async () => ({ ok: false, message: 'bad' }), () => undefined, new AbortController().signal);
    const results = create.mock.calls[2][0].messages[2].content;
    expect(results[0].is_error).toBe(true);
  });
});

describe('OpenAI agent loop', () => {
  it('runs function calls and sends frames as an image message', async () => {
    const replies = [
      { choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_frame', arguments: '{"time":1}' } }] } }] },
      { choices: [{ finish_reason: 'stop', message: { content: 'Hecho.' } }] },
    ];
    const bodies: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body));
        return { ok: true, status: 200, json: async () => replies.shift() };
      }),
    );
    const { runOpenAiAgent } = await import('./llm-openai');
    const steps = await runOpenAiAgent({ provider: 'openai', apiKey: 'k', model: 'gpt-5' }, 'task', async () => ({ ok: true, message: 'f', image: 'data:image/jpeg;base64,QUJD' }), () => undefined, new AbortController().signal);
    expect(steps).toBe(1);
    const roles = bodies[1].messages.map((message) => message.role);
    expect(roles).toEqual(['system', 'user', 'assistant', 'tool', 'user']);
  });
});

describe('Gemini agent loop', () => {
  it('turns tool schemas into the OpenAPI subset Gemini takes', async () => {
    const { toGeminiSchema } = await import('./llm-gemini');
    const out = toGeminiSchema({ type: 'object', additionalProperties: false, properties: { start: { type: ['number', 'string'], description: 'Start.' }, items: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { a: { type: 'string' } } } } }, required: ['start'] });
    expect(out).toEqual({
      type: 'object',
      properties: { start: { description: 'Start.', anyOf: [{ type: 'number' }, { type: 'string' }] }, items: { type: 'array', items: { type: 'object', properties: { a: { type: 'string' } } } } },
      required: ['start'],
    });
    expect(JSON.stringify(agentToolSpecs().map((tool) => toGeminiSchema(tool.input_schema)))).not.toMatch(/additionalProperties|"type":\[/);
  });

  it('echoes the model turn with its signature, answers each call and sends frames inline', async () => {
    const replies = [
      { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_frame', args: { time: 1 }, id: 'f1' }, thoughtSignature: 'SIG' }] } }] },
      { candidates: [{ content: { role: 'model', parts: [{ text: 'Hecho.' }] } }] },
    ];
    const calls: Array<{ url: string; headers: Record<string, string>; body: { contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> } }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { body: string; headers: Record<string, string> }) => {
        calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return { ok: true, status: 200, json: async () => replies.shift() };
      }),
    );
    const { runGeminiAgent } = await import('./llm-gemini');
    const events: string[] = [];
    const steps = await runGeminiAgent({ provider: 'gemini', apiKey: ' k ', model: 'gemini-helium' }, 'task', async () => ({ ok: true, message: 'f', image: 'data:image/jpeg;base64,QUJD' }), (event) => events.push(event.type), new AbortController().signal);
    expect(steps).toBe(1);
    expect(calls[0].url).toContain('/models/gemini-helium:generateContent');
    expect(calls[0].headers['x-goog-api-key']).toBe('k');
    const [, model, user] = calls[1].body.contents;
    expect(model.parts[0]).toEqual({ functionCall: { name: 'get_frame', args: { time: 1 }, id: 'f1' }, thoughtSignature: 'SIG' });
    expect(user.role).toBe('user');
    expect(user.parts[0]).toMatchObject({ functionResponse: { name: 'get_frame', id: 'f1', response: { ok: true, message: 'f' } } });
    expect(user.parts[2]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
    expect(events).toEqual(['tool', 'text', 'done']);
  });
});

describe('point and ask', () => {
  it('tells the model which clip, range and frame region the request is about', () => {
    const focus = { clipIds: ['a', 'missing'], range: { start: 2, end: 5 }, region: { x0: 0.1, y0: 0.2, x1: 0.5, y1: 0.4 }, time: 3 };
    const task = buildTaskMessage(state([spoken]), 'Destaca esto', focus);
    expect(task).toContain('The user is pointing at');
    expect(task).toContain('a (video "a", 0s on video-1)');
    expect(task).not.toContain('missing');
    expect(task).toContain('2s to 5s');
    expect(task).toContain('x 0.1..0.5, y 0.2..0.4');
    expect(task).toContain('center 0.3, 0.3');
    expect(buildAgentPrompt(state([spoken]), 'Destaca esto', focus)).toContain('marked at 3s');
  });

  it('adds nothing when nothing is pointed at', () => {
    expect(buildTaskMessage(state([spoken]), 'x', { clipIds: [], range: null, region: null })).not.toContain('pointing at');
    expect(buildTaskMessage(state([spoken]), 'x')).not.toContain('pointing at');
  });
});

describe('copy/paste prompt for a chat', () => {
  it('puts the request first and includes the recipe and style the chat cannot read', () => {
    const request = buildReelRequest({ idea: 'Como crear un Map en JavaScript y mostrarlo en HTML con CSS', seconds: 30, format: '9:16', style: 'collage', voice: 'es_AR-daniela-high' });
    expect(request).toContain('"Como crear un Map en JavaScript y mostrarlo en HTML con CSS"');
    expect(request).toContain('create_sequence con from "empty", format "9:16"');
    expect(request).toContain('voice "es_AR-daniela-high"');
    expect(request).toContain('apply_video_style con style "collage"');
    expect(request).toContain('texto del boton en cta');
    expect(request).toContain('auto_sfx');
    expect(request).toContain('export_cover');
    const prompt = buildAgentPrompt(state([]), request);
    expect(prompt.startsWith('# REQUEST FROM THE USER')).toBe(true);
    expect(prompt.indexOf('Como crear un Map')).toBeLessThan(prompt.indexOf('# HOW TO ANSWER'));
    expect(prompt).toContain('# REFERENCE (already read for you)');
    expect(prompt).toContain('get_story_guide {"kind": "explainer"}');
    expect(prompt).toContain('list_capabilities.explainer3d');
    expect(prompt).toContain('person-1 (person)');
    expect(prompt).not.toContain('get_story_guide {"kind": "animated"}');
    expect(prompt).toContain('list_video_styles {"style": "collage"}');
    const illustrated = buildAgentPrompt(state([]), buildReelRequest({ idea: 'Un tema', seconds: 30, format: '9:16', visual: 'illustrated' }));
    expect(illustrated).toContain('get_story_guide {"kind": "footage"}');
    // Read-only tools are named as unavailable, not offered as steps.
    expect(prompt).not.toContain('"tool":"list_video_styles"');
    expect(prompt).not.toContain('"tool":"get_story_guide"');
  });

  it('asks for a 3D story with add_reel_beat story beats, times as fractions, and attaches the story recipe', () => {
    const request = buildReelRequest({ idea: 'Un perro que aprende a volar', seconds: 40, format: '9:16', visual: 'story', voice: 'es_MX-claude-high' });
    expect(request).toContain('"Un perro que aprende a volar"');
    expect(request).toContain('add_reel_beat por tramo');
    expect(request).toContain('voice "es_MX-claude-high"');
    expect(request).toContain('van de 0 a 1');
    expect(request).toContain('No uses query ni scene');
    expect(request).toContain('unos 8 tramos');
    const prompt = buildAgentPrompt(state([]), request);
    expect(prompt).toContain('get_story_guide {"kind": "animated"}');
    expect(prompt).toContain('one add_reel_beat per beat with text (the narration) and story');
  });

  it('adds only the references a request names', () => {
    expect(referenceFor('agrega un titulo')).toEqual([]);
    expect(referenceFor('Sigue la receta get_story_guide (kind "animated")').map((block) => block.label)).toEqual(['get_story_guide {"kind": "animated"} (recipe for an animated story short)']);
    expect(referenceFor('elige un estilo con list_video_styles')[0].label).toContain('pick one');
    expect(referenceFor('usa el estilo "neon" y "minimal"').map((block) => block.label)).toEqual(['list_video_styles {"style": "minimal"}', 'list_video_styles {"style": "neon"}']);
  });
});
