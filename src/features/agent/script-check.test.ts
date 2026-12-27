import { describe, expect, it } from 'vitest';
import { parseAnswer, rollbackScript, type ScriptReport } from './bridge';
import { buildAgentPrompt, REEL_TOOLS, toolsForRequest } from './prompt';
import { buildReelRequest, REEL_VISUALS } from './reel-request';
import { applyFixes, checkScript, repairJson } from './script-check';
import { collectArgIssues } from './schema';
import { AGENT_TOOLS, type AgentState } from './tools';

describe('repairJson / parseAnswer', () => {
  it('drops Markdown escapes that JSON rejects and keeps valid ones', () => {
    const pasted = '\\[{"tool": "add\\_text", "args": {"text": "a\\\\b \\"c\\" \\*d\\*\\nline"}}\\]';
    const { steps, repaired } = parseAnswer(pasted);
    expect(repaired).toBe(true);
    expect(steps[0].tool).toBe('add_text');
    expect(steps[0].args?.text).toBe('a\\b "c" *d*\nline');
  });

  it('turns typographic quotes used as JSON quotes into straight ones', () => {
    expect(JSON.parse(repairJson('[{“tool”: “undo”, “args”: {}}]'))).toEqual([{ tool: 'undo', args: {} }]);
  });

  it('does not touch valid JSON', () => {
    const { repaired } = parseAnswer('```json\n[{"tool": "undo", "args": {}}]\n```');
    expect(repaired).toBe(false);
  });
});

describe('collectArgIssues', () => {
  it('returns every problem with its path, nested ones included', () => {
    const tool = AGENT_TOOLS.find((entry) => entry.name === 'add_reel_beat')!;
    const issues = collectArgIssues(tool.inputSchema, {
      text: 5,
      scene: { template: 'icon-hero', accentColor: '#f00' },
      bogus: true,
    });
    expect(issues.map((issue) => issue.path.join('.'))).toEqual(expect.arrayContaining(['text', 'scene.accentColor']));
    expect(issues.find((issue) => issue.unknownKey === 'accentColor')?.message).toContain('scene.accentColor');
  });
});

describe('checkScript', () => {
  const beat = (extra: Record<string, unknown>) => ({
    tool: 'add_reel_beat',
    args: { text: 'Hola a todos los que miran', scene: { template: 'icon-hero', title: 'Map' }, ...extra },
  });

  it('finds the errors of the whole answer before anything runs, with fixes', () => {
    const steps = [
      { tool: 'create_sequence', args: { from: 'empty', format: '9:16' } },
      { tool: 'add_reel_beat', args: { text: 'Uno dos tres', scene: { template: 'icon-hero', accentColor: '#ff0' } } },
      beat({}),
      { tool: 'auto_captions', args: { look: 'Word-Pop' } },
      { tool: 'get_story_guide', args: { kind: 'footage' } },
      { tool: 'add_magic', args: {} },
    ];
    const check = checkScript(steps);
    const byIndex = (index: number) => check.issues.filter((issue) => issue.index === index);
    expect(byIndex(1)[0].fix).toMatchObject({ kind: 'move', path: ['scene', 'accentColor'], to: ['accentColor'] });
    expect(byIndex(3)[0].fix).toMatchObject({ kind: 'set', value: 'word-pop' });
    expect(byIndex(4)[0]).toMatchObject({ blocking: false, fix: { kind: 'drop-step' } });
    expect(byIndex(5)[0]).toMatchObject({ blocking: true, fix: { kind: 'drop-step' } });
    expect(check.valid).toBe(3);
    expect(check.estimatedSeconds).toBeGreaterThan(0);

    const fixed = applyFixes(steps, check.issues);
    expect(fixed).toHaveLength(4);
    expect(fixed[1].args).toEqual({ text: 'Uno dos tres', scene: { template: 'icon-hero' }, accentColor: '#ff0' });
    expect(fixed[3].args).toEqual({ look: 'word-pop' });
    expect(checkScript(fixed).issues).toEqual([]);
    expect(steps[1].args.scene).toHaveProperty('accentColor');
  });

  it('removes keys that exist nowhere and clamps numbers', () => {
    const steps = [{ tool: 'add_voiceover', args: { text: 'Hola', speed: 5, mood: 'happy' } }];
    const fixed = applyFixes(steps, checkScript(steps).issues);
    expect(fixed[0].args).toEqual({ text: 'Hola', speed: 2 });
  });
});

describe('rollbackScript', () => {
  it('deletes the sequence the run created and reopens the previous one', async () => {
    const calls: Array<[string, unknown]> = [];
    const steps = [
      { tool: 'create_sequence', args: { from: 'empty' } },
      { tool: 'add_text', args: { text: 'a' } },
      { tool: 'add_text', args: { text: 'b' } },
    ];
    const report: ScriptReport = {
      ok: false,
      completed: 2,
      results: [
        { tool: 'create_sequence', ok: true, message: '', data: { id: 'seq-2' } },
        { tool: 'add_text', ok: true, message: '' },
        { tool: 'add_text', ok: false, message: 'x' },
      ],
    };
    const result = await rollbackScript(steps, report, { sequence: 'seq-main', timeline: null }, async (name, args) => {
      calls.push([name, args]);
      return { ok: true, message: '' };
    });
    expect(result.ok).toBe(true);
    expect(calls).toEqual([
      ['open_sequence', { sequence: 'seq-main' }],
      ['delete_sequence', { sequence: 'seq-2' }],
    ]);
  });

  it('undoes only the completed editing steps otherwise', async () => {
    const calls: string[] = [];
    const steps = [
      { tool: 'add_text', args: {} },
      { tool: 'export_cover', args: {} },
      { tool: 'add_text', args: {} },
      { tool: 'add_text', args: {} },
    ];
    const report: ScriptReport = {
      ok: false,
      completed: 3,
      results: [
        { tool: 'add_text', ok: true, message: '' },
        { tool: 'export_cover', ok: true, message: '' },
        { tool: 'add_text', ok: true, message: '' },
        { tool: 'add_text', ok: false, message: 'x' },
      ],
    };
    await rollbackScript(steps, report, { sequence: null, timeline: null }, async (name) => {
      calls.push(name);
      return { ok: true, message: '' };
    });
    expect(calls).toEqual(['undo', 'undo']);
  });
});

/** Every argument name some tool takes: words of the request that are not one are plain text. */
const KNOWN_ARGS = new Set(AGENT_TOOLS.flatMap((tool) => Object.keys(tool.inputSchema.properties)));

describe('rollbackScript with a timeline fingerprint', () => {
  it('undoes until the timeline is back, when a tool made more than one undo step', async () => {
    const history = ['before', 'track', 'a', 'track2', 'b'];
    const steps = [
      { tool: 'add_text', args: {} },
      { tool: 'add_text', args: {} },
      { tool: 'split_clip', args: {} },
    ];
    const report: ScriptReport = {
      ok: false,
      completed: 2,
      results: [
        { tool: 'add_text', ok: true, message: '' },
        { tool: 'add_text', ok: true, message: '' },
        { tool: 'split_clip', ok: false, message: 'x' },
      ],
    };
    const result = await rollbackScript(
      steps,
      report,
      { sequence: null, timeline: 'before' },
      async () => ({ ok: history.pop() !== undefined, message: '' }),
      () => history[history.length - 1],
    );
    expect(result.ok).toBe(true);
    expect(history).toEqual(['before']);
  });
});

describe('reel prompt', () => {
  const state = {
    format: '9:16',
    fps: 30,
    duration: 0,
    playhead: 0,
    isPlaying: false,
    name: 'P',
    tracks: [],
    clips: [],
    markers: [],
    range: null,
    media: [],
    selectedClipIds: [],
  } as unknown as AgentState;

  it('sends only the tools a reel uses, and they exist', () => {
    const request = buildReelRequest({
      idea: 'Como crear un map en JavaScript',
      seconds: 30,
      format: '9:16',
      style: 'collage',
    });
    expect(
      toolsForRequest(request)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual([...REEL_TOOLS].sort());
    const reel = buildAgentPrompt(state, request).length;
    const full = buildAgentPrompt(state, 'agrega un titulo').length;
    expect(reel).toBeLessThan(full / 2);
  });

  it('only names arguments that exist on the tools of the same line', () => {
    for (const visual of REEL_VISUALS.map((entry) => entry.id)) {
      for (const style of ['collage', undefined]) {
        const request = buildReelRequest({
          idea: 'idea',
          seconds: 30,
          format: '9:16',
          style,
          visual,
          voice: 'es_MX-claude-high',
        });
        for (const line of request.split('\n')) {
          const tools = AGENT_TOOLS.filter((tool) => new RegExp(`\\b${tool.name}\\b`).test(line));
          if (tools.length === 0) continue;
          const allowed = new Set(tools.flatMap((tool) => Object.keys(tool.inputSchema.properties)));
          const named = [
            ...line.matchAll(/\b([a-z]+[A-Z][a-zA-Z]*)\b/g),
            ...line.matchAll(/\b([a-z][a-zA-Z]*) (?:"[^"]*"|true|false)/g),
          ].map((match) => match[1]);
          for (const key of named.filter((name) => name.length > 2 && KNOWN_ARGS.has(name))) {
            expect(allowed.has(key), `"${key}" in: ${line}`).toBe(true);
          }
        }
      }
    }
  });
});
