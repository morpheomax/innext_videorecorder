import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Builds the demo videos shown on the site (public/demos) with the editor's own tools, the way a
 * motion designer would finish them: a natural voice, automatic captions from that voice (local
 * Whisper), motion graphics with kinetic type, a slow camera push on every scene, glow on the
 * titles, glitch hits on the cuts and a finishing pass (vignette, contrast) on an
 * adjustment layer. Two demos show the newer pipelines: an animated 3D story and a reel made
 * from text only (voice in the browser + stock footage).
 *
 * Opt-in: DEMOS=1 npx playwright test demos  (downloads the speech model the first time).
 * Voice: a natural neural voice with Piper (free, offline) when PIPER_MODEL points to a voice
 * (.onnx, e.g. es_MX-claude-high, Apache-2.0) and PIPER_BIN to the piper command; otherwise
 * macOS `say`. The reel demo uses the same Piper voice inside the browser (add_reel_beat).
 */
test.skip(!process.env.DEMOS, 'Set DEMOS=1 to rebuild the demo videos.');

function speak(text: string, wav: string) {
  const model = process.env.PIPER_MODEL;
  if (model) {
    execFileSync(process.env.PIPER_BIN ?? 'piper', ['-m', model, '-f', wav, '--sentence-silence', '0.3', '--length-scale', process.env.PIPER_LENGTH ?? '1.0'], { input: text });
    return;
  }
  execFileSync('say', ['-v', 'Paulina', '-r', '185', '-o', wav, '--data-format=LEI16@24000', text]);
}

const OUT = join(process.cwd(), 'public', 'demos');

type Format = '16:9' | '9:16' | '1:1';
/** A tool call. `track` puts motion clips that share a name on one track, in order; `transition` blends a clip in from the previous one; `glow` adds a glow in that color; `push` a slow camera push. */
type Call = [string, Record<string, unknown>, { track?: string; transition?: string; glow?: string; push?: boolean }?];

interface Demo {
  slug: string;
  format: Format;
  voice: string;
  /** Captions from the voice; none for pure motion graphics. */
  look?: 'plain' | 'karaoke' | 'word-pop';
  background: { base: string; blobs: string[]; grid?: string };
  /** Seconds after the voice ends, for the closing graphic. */
  tail: number;
  /** Graphics, given the voice length, the total length and when each spoken sentence starts. */
  scenes: (voice: number, total: number, sentences: number[]) => Call[];
  posterAt: (voice: number, total: number) => number;
}

const ink = '#f8fafc';
const DISPLAY = 'Inter, system-ui, sans-serif';

/** Height (fraction of the frame height) of a circle `width` wide (fraction of the frame width). */
const round = (format: Format, width: number) => width * (format === '9:16' ? 0.5625 : format === '1:1' ? 1 : 1.78);

const DEMOS: Demo[] = [
  {
    // Pure motion graphics: no recording, every frame is an animated scene made in the editor.
    slug: 'demo-motion',
    format: '16:9',
    voice: 'Esto no es un video grabado. Cada forma, cada palabra y cada número se animó en el editor. Con plantillas, texto cinético, efectos y transiciones. Todo en tu navegador, y gratis.',
    background: { base: '#05070f', blobs: ['#6366f1', '#22d3ee'], grid: '#1e293b' },
    tail: 2.8,
    scenes: (voice, total, [s1 = 0, s2 = 2.4, s3 = 6.8, s4 = 10.5]) => {
      const scene = (start: number, end: number, elements: Record<string, unknown>[], transition?: string, glow?: string): Call => [
        'add_motion',
        { name: 'Escena', start, duration: Math.max(1, end - start), elements },
        { track: 'scenes', transition, glow, push: true },
      ];
      return [
        scene(0, s2, [
          { type: 'ellipse', x: 0.5, y: 0.5, width: 0.62, height: round('16:9', 0.62), color: 'transparent', strokeColor: '#22d3ee', strokeWidth: 4, opacity: 0.5, in: 'zoom', out: 'none', loop: 'pulse', animDuration: 0.6 },
          { type: 'ellipse', x: 0.5, y: 0.5, width: 0.4, height: round('16:9', 0.4), color: 'transparent', strokeColor: '#6366f1', strokeWidth: 2, opacity: 0.6, start: 0.25, in: 'zoom', out: 'none', loop: 'spin' },
          { type: 'rect', x: 0.5, y: 0.5, width: 1.4, height: 0.006, color: '#22d3ee', opacity: 0.8, rotation: -8, start: 0.05, end: 0.75, in: 'wipe-right', out: 'wipe-right', animDuration: 0.35 },
          { type: 'text', x: 0.5, y: 0.5, width: 0.9, height: 0.3, text: 'Esto no es un video grabado', fontSize: 70, fontWeight: 900, fontFamily: DISPLAY, color: ink, start: s1 + 0.1, textAnimation: { in: 'zoom', unit: 'word', stagger: 0.2, duration: 0.25, highlight: 'color', highlightColor: '#22d3ee' } },
          { type: 'rect', x: 0.2, y: 0.24, width: 0.04, height: 0.07, color: '#f472b6', rotation: 18, radius: 6, start: 0.5, in: 'pop', loop: 'spin' },
          { type: 'rect', x: 0.82, y: 0.74, width: 0.05, height: 0.09, color: '#facc15', rotation: -12, radius: 6, start: 0.8, in: 'pop', loop: 'spin' },
          { type: 'ellipse', x: 0.84, y: 0.22, width: 0.03, height: round('16:9', 0.03), color: '#a78bfa', start: 1, in: 'pop', loop: 'float' },
        ], undefined, '#22d3ee'),
        scene(s2, s3, [
          { type: 'rect', x: 0.3, y: 0.38, width: 0.12, height: 0.21, color: '#f472b6', radius: 22, start: 0.2, in: 'pop', loop: 'wiggle', animDuration: 0.5, shadow: true },
          { type: 'ellipse', x: 0.5, y: 0.38, width: 0.12, height: round('16:9', 0.12), color: '#facc15', start: 0.7, in: 'pop', loop: 'float', animDuration: 0.5, shadow: true },
          { type: 'counter', x: 0.7, y: 0.38, width: 0.2, height: 0.22, from: 0, to: 123, countDuration: 1.6, fontSize: 70, fontWeight: 900, fontFamily: DISPLAY, color: '#22d3ee', start: 1.4, in: 'pop' },
          { type: 'rect', x: 0.5, y: 0.6, width: 0.56, height: 0.004, color: '#334155', start: 0.2, in: 'wipe-right', out: 'none', animDuration: 0.6 },
          { type: 'text', x: 0.5, y: 0.72, width: 0.9, height: 0.16, text: 'cada forma · cada palabra · cada número', fontSize: 42, fontWeight: 800, fontFamily: DISPLAY, color: ink, start: 0.3, textAnimation: { in: 'rise', unit: 'word', stagger: 0.28, duration: 0.35, highlight: 'color', highlightColor: '#facc15' } },
        ], 'zoom-in'),
        ['add_motion', { template: 'steps', title: 'Así se hizo', items: ['Plantillas', 'Texto cinético', 'Efectos y transiciones'], accentColor: '#22d3ee', start: s3, duration: Math.max(2, s4 - s3) }, { track: 'scenes', transition: 'slide-left', push: true }],
        ['add_motion', { template: 'counter', value: 100, prefix: '', suffix: '%', subtitle: 'en tu navegador', accentColor: '#a78bfa', start: s4, duration: Math.max(2, voice - s4 + 0.2) }, { track: 'scenes', transition: 'wipe-right', glow: '#a78bfa', push: true }],
        scene(voice + 0.2, total, [
          { type: 'rect', x: 0.5, y: 0.5, width: 1.4, height: 0.3, color: '#22d3ee', opacity: 0.08, rotation: -8, in: 'wipe-right', out: 'none', animDuration: 0.5 },
          { type: 'text', x: 0.5, y: 0.42, width: 0.9, height: 0.2, text: 'Studio Recorder', fontSize: 88, fontWeight: 900, fontFamily: DISPLAY, color: ink, textAnimation: { in: 'rise', unit: 'letter', stagger: 0.035, duration: 0.4 } },
          { type: 'rect', x: 0.5, y: 0.54, width: 0.3, height: 0.012, color: '#22d3ee', radius: 4, start: 0.5, in: 'wipe-right', out: 'none', animDuration: 0.5 },
          { type: 'text', x: 0.5, y: 0.64, width: 0.9, height: 0.1, text: 'Gratis · sin instalar · en tu navegador', fontSize: 30, fontWeight: 600, fontFamily: DISPLAY, color: '#cbd5e1', start: 0.8, textAnimation: { in: 'pop', unit: 'word', stagger: 0.08, duration: 0.3 } },
        ], 'blur', '#22d3ee'),
      ];
    },
    posterAt: () => 4.6,
  },
  {
    slug: 'demo-16x9',
    format: '16:9',
    voice: 'Graba tu pantalla y tu cámara en un clic. Edita en el navegador, con subtítulos automáticos y gráficos animados. Y exporta en alta calidad, sin marca de agua.',
    look: 'plain',
    background: { base: '#0b1220', blobs: ['#34d399', '#8b5cf6'], grid: '#132033' },
    tail: 3,
    scenes: (voice, total) => [
      ['add_motion', { template: 'title-card', title: 'Studio Recorder', subtitle: 'Graba · Edita · Exporta', start: 0, duration: 3.2 }, { track: 'scenes', glow: '#34d399', push: true }],
      ['add_motion', { template: 'steps', title: 'Así de simple', items: ['Graba', 'Edita', 'Exporta'], start: 3.2, duration: Math.max(4, voice - 3.4) }, { track: 'scenes', transition: 'zoom-in', push: true }],
      ['add_motion', { template: 'cta', title: 'Pruébalo gratis', subtitle: 'Sin registro', start: voice - 0.2, duration: total - voice + 0.2 }, { track: 'scenes', transition: 'slide-left', glow: '#8b5cf6', push: true }],
    ],
    posterAt: () => 5.5,
  },
  {
    slug: 'demo-9x16',
    format: '9:16',
    voice: 'Tres trucos para que tus reels se vean profesionales. Uno: subtítulos que acompañan tu voz. Dos: textos animados palabra por palabra. Tres: un llamado a la acción al final.',
    look: 'karaoke',
    background: { base: '#14061f', blobs: ['#f43f5e', '#6366f1'], grid: '#2a1238' },
    // The reel kit ends with the voice: no empty tail.
    tail: 0,
    scenes: (voice) => [
      ['add_reel_kit', { hook: '3 trucos para tus reels', cta: 'Síguenos para más', accentColor: '#f43f5e' }],
      ['add_motion', { template: 'counter', value: 3, prefix: '', suffix: ' trucos', subtitle: 'en menos de 15 segundos', accentColor: '#f43f5e', start: 3.2, duration: Math.min(3.5, voice - 3.4) }, { glow: '#f43f5e', push: true }],
    ],
    posterAt: (voice) => voice * 0.5,
  },
  {
    slug: 'demo-1x1',
    format: '1:1',
    voice: '¿Necesitas contenido para tus redes? Graba, agrega gráficos animados y subtítulos, y exporta en formato cuadrado. Sin instalar nada.',
    look: 'word-pop',
    background: { base: '#03211f', blobs: ['#2dd4bf', '#facc15'], grid: '#0b3532' },
    tail: 3,
    scenes: (voice, total) => [
      ['add_motion', { template: 'hook', title: 'Videos para tu feed', accentColor: '#facc15', start: 0, duration: 3 }, { track: 'scenes', glow: '#facc15', push: true }],
      ['add_motion', { template: 'counter', value: 100, prefix: '', suffix: '%', subtitle: 'en tu navegador', accentColor: '#2dd4bf', start: voice * 0.42, duration: 3.5 }, { track: 'scenes', transition: 'zoom-in', push: true }],
      ['add_motion', { template: 'cta', title: 'Crea el tuyo', subtitle: 'studio recorder', accentColor: '#facc15', start: voice - 0.2, duration: total - voice + 0.2 }, { track: 'scenes', transition: 'slide-up', glow: '#facc15', push: true }],
    ],
    posterAt: (voice) => voice * 0.55,
  },
];

async function call(page: Page, name: string, args: Record<string, unknown> = {}) {
  const result = await page.evaluate(([tool, input]) => window.studioRecorder!.call(tool as string, input as Record<string, unknown>), [name, args] as const);
  expect(result.ok, `${name}: ${result.message}`).toBe(true);
  return result;
}

async function openEditor(page: Page, format: Format, name: string) {
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await call(page, 'set_project', { format, name });
}

/** A slow camera push: the clip grows a few percent from its first to its last frame. */
async function push(page: Page, clipId: string, start: number, end: number, amount = 0.06) {
  await call(page, 'set_keyframe', { clipId, property: 'scale', time: start, value: 1, easing: 'linear' });
  await call(page, 'set_keyframe', { clipId, property: 'scale', time: Math.max(start + 0.1, end - 1 / 30), value: 1 + amount, easing: 'linear' });
}

/**
 * The finishing pass of a motion designer: a glitch hit on every cut (short adjustment layers)
 * and vignette and a touch of contrast over the whole video.
 */
async function finish(page: Page, total: number, cuts: number[], grade: Record<string, number> = { vignette: 0.35, contrast: 0.08 }) {
  for (const cut of cuts.filter((at) => at > 0.2 && at < total - 0.3)) {
    await call(page, 'add_adjustment_layer', { name: 'Glitch', start: Math.max(0, cut - 0.07), duration: 0.24, effects: [{ type: 'glitch', params: { amount: 0.75, split: 1 } }] });
  }
  // No film grain on the site demos: per-frame noise multiplies the MP4 size.
  await call(page, 'add_adjustment_layer', { name: 'Acabado', start: 0, duration: total, color: grade });
}

/** Animated background on the lowest overlay track (tracks added later draw on top of it): a base color, a thin grid that draws itself and two soft light blobs. */
async function background(page: Page, format: Format, total: number, { base, blobs: [blobA, blobB], grid }: Demo['background']) {
  const trackId = ((await call(page, 'add_track', { kind: 'overlay' })).data as { trackId: string }).trackId;
  const lines: Record<string, unknown>[] = [];
  if (grid) {
    for (let index = 1; index < 8; index += 1) {
      lines.push({ type: 'rect', x: index / 8, y: 0.5, width: 0.0015, height: 1.02, color: grid, opacity: 0.55, in: 'wipe-down', out: 'none', animDuration: 0.8, start: index * 0.04 });
      lines.push({ type: 'rect', x: 0.5, y: index / 8, width: 1.02, height: round(format, 0.0015), color: grid, opacity: 0.55, in: 'wipe-right', out: 'none', animDuration: 0.8, start: index * 0.04 });
    }
  }
  await call(page, 'add_motion', {
    name: 'Fondo',
    start: 0,
    duration: total,
    trackId,
    elements: [
      { type: 'rect', x: 0.5, y: 0.5, width: 1.02, height: 1.02, color: base, in: 'none', out: 'none' },
      ...lines,
      { type: 'ellipse', x: 0.22, y: 0.28, width: 0.7, height: round(format, 0.7), color: blobA, opacity: 0.2, loop: 'float', in: 'fade', out: 'none', animDuration: 1 },
      { type: 'ellipse', x: 0.8, y: 0.78, width: 0.8, height: round(format, 0.8), color: blobB, opacity: 0.18, loop: 'float', in: 'fade', out: 'none', animDuration: 1.4 },
    ],
  });
}

async function exportDemo(page: Page, slug: string, posterAt: number, total: number) {
  const poster = await call(page, 'get_frame', { time: posterAt, maxWidth: 720 });
  writeFileSync(join(OUT, `${slug}.jpg`), Buffer.from(poster.image!.split(',')[1], 'base64'));
  const download = page.waitForEvent('download', { timeout: 600_000 });
  await call(page, 'export_video', { format: 'mp4', resolution: 720, fps: 30 });
  const file = join(OUT, `${slug}.mp4`);
  await (await download).saveAs(file);
  console.log(`${slug}: ${total}s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);
}

/** Imports a voice WAV and transcribes it: returns its length and when each sentence starts. */
async function voiceOver(page: Page, slug: string, text: string, wav: string) {
  speak(text, wav);
  await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(wav);
  await expect(page.getByText(/1 archivo cargado/)).toBeVisible({ timeout: 15_000 });
  const voice = ((await call(page, 'get_project')).data as { duration: number }).duration;
  await call(page, 'transcribe', { language: 'spanish', quality: 'accurate' });
  const words = ((await call(page, 'get_transcript')).data as { words: Array<{ text: string; start: number }> }).words;
  console.log(`${slug} words: ${JSON.stringify(words.map((word) => word.text))}`);
  const sentences = words.filter((word, index) => index === 0 || /[.!?]$/.test(words[index - 1].text)).map((word) => Math.max(0, word.start - 0.15));
  return { voice, sentences };
}

for (const demo of DEMOS) {
  test(`demo video ${demo.slug}`, async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(OUT, { recursive: true });
    await openEditor(page, demo.format, `Demo ${demo.format}`);
    const { voice, sentences } = await voiceOver(page, demo.slug, demo.voice, testInfo.outputPath('voz.wav'));
    const total = Math.round((voice + demo.tail) * 10) / 10;
    await background(page, demo.format, total, demo.background);

    const tracks = new Map<string, string>();
    const cuts: number[] = [];
    for (const [tool, args, meta] of demo.scenes(voice, total, sentences)) {
      if (tool !== 'add_motion') {
        await call(page, tool, args);
        continue;
      }
      let trackId = meta?.track ? tracks.get(meta.track) : undefined;
      if (!trackId) {
        trackId = ((await call(page, 'add_track', { kind: 'overlay' })).data as { trackId: string }).trackId;
        if (meta?.track) {
          tracks.set(meta.track, trackId);
        }
      }
      const added = await call(page, tool, { ...args, trackId });
      const clipId = (added.data as { clipId: string }).clipId;
      const start = Number(args.start);
      const end = start + Number(args.duration);
      if (meta?.transition) {
        await call(page, 'set_transition', { clipId, side: 'in', type: meta.transition, duration: 0.5 });
        cuts.push(start);
      }
      if (meta?.push) {
        await push(page, clipId, start, end);
      }
      if (meta?.glow) {
        await call(page, 'add_effect', { clipId, type: 'glow', params: { color: meta.glow, strength: 0.55, radius: 16 } });
      }
    }

    if (demo.look) {
      await call(page, 'auto_captions', { look: demo.look });
    }
    await finish(page, total, cuts);
    await exportDemo(page, demo.slug, demo.posterAt(voice, total), total);
  });
}

test('demo video demo-story (animated 3D story)', async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  mkdirSync(OUT, { recursive: true });
  await openEditor(page, '9:16', 'Demo historia 3D');
  const text = 'En mil ochocientos ochenta y tres, el cielo de todo el mundo se volvió rojo. Ana lo vio desde la plaza. Nadie entendía por qué los atardeceres duraban horas. La respuesta estaba al otro lado del mundo: un volcán.';
  const { voice, sentences } = await voiceOver(page, 'demo-story', text, testInfo.outputPath('voz.wav'));
  const [, s2 = 4, s3 = 6.5, s4 = 10] = sentences;
  const total = Math.round((voice + 0.8) * 10) / 10;
  const back = 11.5;
  const close = 5.6;
  await call(page, 'add_story_scene', {
    name: 'Historia',
    start: 0,
    duration: total,
    scene: {
      world: 'town',
      light: 'golden',
      seed: 11,
      props: [
        { type: 'lamp', x: -2.2, z: 1 },
        { type: 'bench', x: 2.4, z: 0.6, rotation: -10 },
        { type: 'sign', x: 3.4, z: -1.2, text: 'PLAZA' },
        { type: 'crate', x: -3.2, z: -0.6, color: '#b7793f' },
      ],
      characters: [
        { id: 'ana', x: -4.5, z: 0.4, color: '#e85d75', hair: '#3b2416', hat: 'bun', face: 'happy', moves: [{ t: s2 + 1.6, x: -0.9, z: 0.4 }], faces: [{ t: s2 + 1.7, face: 'surprised' }, { t: s3 + 0.5, face: 'thinking' }, { t: s4 + 0.6, face: 'surprised' }] },
        { id: 'leo', x: 1.3, z: 0.2, color: '#3b82f6', hair: '#1f2937', hat: 'cap', face: 'thinking', faces: [{ t: s3 + 0.3, face: 'talking' }, { t: s4 + 0.6, face: 'surprised' }] },
      ],
      camera: [
        { t: 0, position: [0, 6, back + 10], target: [0, 4.5, 0], fov: 46 },
        { t: s2, position: [0, 2.2, back], target: [0, 1.4, 0.3], fov: 42 },
        { t: s3, position: [-0.6, 1.55, close], target: [-0.6, 1.25, 0.4], fov: 36, cut: true },
        { t: s4, position: [1.6, 1.5, close - 1], target: [1.3, 1.3, 0.2], fov: 34, roll: 4, cut: true },
        { t: total, position: [0, 3.5, back + 2], target: [0, 3.2, 0], fov: 44 },
      ],
      flashes: [s3 - 0.02, s4 - 0.02],
    },
  });
  await call(page, 'add_motion', {
    name: 'Gancho',
    start: 0.2,
    duration: Math.max(2, s2 - 0.2),
    elements: [
      { type: 'text', x: 0.5, y: 0.2, width: 0.9, height: 0.12, text: '1883', fontSize: 150, fontWeight: 900, fontFamily: DISPLAY, color: '#fde68a', textAnimation: { in: 'zoom', unit: 'letter', stagger: 0.08, duration: 0.3 } },
      { type: 'text', x: 0.5, y: 0.29, width: 0.9, height: 0.06, text: 'EL CIELO SE VOLVIÓ ROJO', fontSize: 52, fontWeight: 900, fontFamily: DISPLAY, color: ink, start: 0.6, textAnimation: { in: 'rise', unit: 'word', stagger: 0.12, duration: 0.3, highlight: 'color', highlightColor: '#f87171' } },
    ],
  });
  await call(page, 'auto_captions', { look: 'word-pop' });
  await finish(page, total, [s3, s4], { vignette: 0.3, contrast: 0.06, temperature: 0.1 });
  await exportDemo(page, 'demo-story', s3 + 1.2, total);
});

test('demo video demo-reel (reel from text with stock footage)', async ({ page }) => {
  test.setTimeout(1_200_000);
  mkdirSync(OUT, { recursive: true });
  await openEditor(page, '9:16', 'Demo reel desde texto');
  // What the user's AI does with "Reel desde texto": one beat per sentence, footage searched in English.
  const beats = [
    { text: 'El océano produce más de la mitad del oxígeno que respiras.', query: 'ocean waves', headline: 'Tu oxígeno viene del mar', accentColor: '#22d3ee' },
    { text: 'Y lo hacen unas algas tan pequeñas que no puedes verlas.', query: 'plankton microscope' },
    { text: 'Un solo litro de mar tiene millones de ellas.', query: 'underwater' },
    { text: 'Cuida el mar. Comparte este dato.', query: 'beach sunset', headline: 'Cuida el mar', accentColor: '#facc15' },
  ];
  const placed: Array<{ start: number; end: number }> = [];
  for (const beat of beats) {
    placed.push((await call(page, 'add_reel_beat', beat)).data as { start: number; end: number });
  }
  const total = placed[placed.length - 1].end;
  const project = (await call(page, 'get_project')).data as { clips: Array<{ id: string; kind: string; start: number; end: number }> };
  for (const clip of project.clips.filter((entry) => entry.kind === 'video')) {
    // get_project rounds times: stay a little inside the clip.
    await push(page, clip.id, clip.start + 0.02, clip.end - 0.03, 0.08);
  }
  for (const clip of project.clips.filter((entry) => entry.kind === 'audio')) {
    await call(page, 'normalize_audio', { clipId: clip.id, target: '-14' });
  }
  await call(page, 'auto_captions', { look: 'word-pop' });
  await call(page, 'add_motion', { template: 'progress', start: 0, duration: total, accentColor: '#22d3ee' });
  await finish(page, total, placed.slice(1).map((beat) => beat.start), { vignette: 0.4, contrast: 0.12, saturation: 0.1 });
  const credits = (await call(page, 'get_credits')).data as { credits: string[] };
  writeFileSync(join(OUT, 'demo-reel.credits.json'), `${JSON.stringify(credits.credits, null, 2)}\n`);
  console.log(`demo-reel credits: ${JSON.stringify(credits.credits)}`);
  await exportDemo(page, 'demo-reel', 1.6, total);
});

test('demo video demo-3d (3D explainer from text)', async ({ page }) => {
  test.setTimeout(1_500_000);
  mkdirSync(OUT, { recursive: true });
  await openEditor(page, '9:16', 'Demo explicativo 3D');
  // What the user's AI writes with "3D estudio": one world, a beat per sentence, the camera and the events following the voice.
  const beats: Array<Record<string, unknown>> = [
    {
      "text": "¿Sabías que un incendio en un data center se puede apagar sin una gota de agua?",
      "voice": "es_MX-ald-medium",
      "headline": "Apagar fuego sin agua",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "establish"
          }
        ],
        "events": [
          {
            "t": 0.5,
            "event": "highlight",
            "target": "rack-5"
          }
        ]
      }
    },
    {
      "text": "Todo empieza con una falla eléctrica dentro de un rack.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "detail",
            "target": "rack-5"
          }
        ],
        "events": [
          {
            "t": 0.2,
            "event": "spark",
            "target": "rack-5"
          },
          {
            "t": 0.45,
            "event": "smoke",
            "target": "rack-5"
          },
          {
            "t": 0.5,
            "event": "label",
            "target": "rack-5",
            "text": "Falla eléctrica"
          }
        ]
      }
    },
    {
      "text": "En segundos, los detectores de humo lo notan.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "detail",
            "target": "detector-1"
          }
        ],
        "events": [
          {
            "t": 0,
            "event": "smoke",
            "target": "rack-5"
          },
          {
            "t": 0,
            "event": "fire",
            "target": "rack-5"
          },
          {
            "t": 0.2,
            "event": "highlight",
            "target": "detector-1"
          },
          {
            "t": 0.3,
            "event": "label",
            "target": "detector-1",
            "text": "Detección"
          }
        ]
      }
    },
    {
      "text": "Suena la alarma y el panel cuenta treinta segundos para que todos salgan.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "detail",
            "target": "panel"
          },
          {
            "t": 0.6,
            "shot": "wide",
            "target": "person-1"
          }
        ],
        "events": [
          {
            "t": 0,
            "event": "smoke",
            "target": "rack-5"
          },
          {
            "t": 0,
            "event": "fire",
            "target": "rack-5"
          },
          {
            "t": 0.05,
            "event": "alarm"
          },
          {
            "t": 0.2,
            "event": "label",
            "target": "panel",
            "text": "30 s para salir",
            "end": 0.6
          },
          {
            "t": 0.55,
            "event": "walk",
            "target": "person-1",
            "to": "door"
          }
        ]
      }
    },
    {
      "text": "Entonces el agente FK-5-1-12 viaja desde los cilindros por la red de tuberías.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "orbit",
            "target": "cylinder-2"
          }
        ],
        "events": [
          {
            "t": 0,
            "event": "smoke",
            "target": "rack-5"
          },
          {
            "t": 0,
            "event": "fire",
            "target": "rack-5"
          },
          {
            "t": 0,
            "event": "alarm"
          },
          {
            "t": 0.15,
            "event": "highlight",
            "target": "cylinder-2"
          },
          {
            "t": 0.25,
            "event": "label",
            "target": "cylinder-2",
            "text": "FK-5-1-12"
          },
          {
            "t": 0.4,
            "event": "flow"
          }
        ]
      }
    },
    {
      "text": "Sale por las boquillas como un gas y llena la sala en menos de diez segundos.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "wide",
            "target": "nozzle-2"
          },
          {
            "t": 0.55,
            "shot": "establish"
          }
        ],
        "events": [
          {
            "t": 0,
            "event": "smoke",
            "target": "rack-5",
            "end": 0.8
          },
          {
            "t": 0,
            "event": "fire",
            "target": "rack-5",
            "end": 0.6
          },
          {
            "t": 0,
            "event": "alarm"
          },
          {
            "t": 0,
            "event": "flow",
            "end": 0.2
          },
          {
            "t": 0.1,
            "event": "discharge"
          },
          {
            "t": 0.3,
            "event": "label",
            "target": "nozzle-2",
            "text": "Menos de 10 s"
          }
        ]
      }
    },
    {
      "text": "El fuego se apaga, y los servidores quedan secos, sin residuos y sin daños.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "detail",
            "target": "rack-5"
          }
        ],
        "events": [
          {
            "t": 0,
            "event": "discharge",
            "end": 0.5
          },
          {
            "t": 0.3,
            "event": "highlight",
            "target": "rack-5"
          },
          {
            "t": 0.35,
            "event": "label",
            "target": "rack-5",
            "text": "Sin residuos"
          }
        ]
      }
    },
    {
      "text": "Protege tu data center con un agente limpio. Escríbenos y te asesoramos.",
      "voice": "es_MX-ald-medium",
      "accentColor": "#fbbf24",
      "cta": "Cotiza tu sistema",
      "explainer": {
        "world": "datacenter",
        "shots": [
          {
            "t": 0,
            "shot": "establish"
          }
        ],
        "events": [
          {
            "t": 0.2,
            "event": "celebrate",
            "target": "person-2"
          }
        ]
      }
    }
  ];
  const placed: Array<{ start: number; end: number }> = [];
  for (const beat of beats) {
    placed.push((await call(page, 'add_reel_beat', beat)).data as { start: number; end: number });
  }
  const total = placed[placed.length - 1].end;
  const project = (await call(page, 'get_project')).data as { clips: Array<{ id: string; kind: string }> };
  for (const clip of project.clips.filter((entry) => entry.kind === 'audio')) {
    await call(page, 'normalize_audio', { clipId: clip.id, target: '-14' });
  }
  await call(page, 'auto_captions', { look: 'word-pop', position: 'top', autoKeywords: true, keywords: ['FK-5-1-12', 'diez segundos', 'sin residuos'] });
  await call(page, 'auto_sfx', { density: 'light' });
  await call(page, 'check_layout', { fix: true });
  await call(page, 'add_adjustment_layer', { name: 'Acabado', start: 0, duration: total, color: { vignette: 0.3, contrast: 0.06 } });
  await exportDemo(page, 'demo-3d', 18.2, total);
});

test('demo video demo-2d (premium 2D explainer from text)', async ({ page }) => {
  test.setTimeout(1_200_000);
  mkdirSync(OUT, { recursive: true });
  await openEditor(page, '9:16', 'Demo explicativo 2D');
  // What the user's AI writes with "Animado 2D": a scene per sentence, never the same template twice in a row.
  const voice = 'es_MX-ald-medium';
  const accentColor = '#22d3ee';
  const beats: Array<Record<string, unknown>> = [
    { text: '¿Sabes a dónde se va tu sueldo cada mes?', voice, accentColor, scene: { template: 'icon-hero', title: '¿A dónde va tu sueldo?', subtitle: 'La regla que lo ordena', icons: ['wallet'] } },
    { text: 'La regla cincuenta, treinta, veinte lo divide en tres partes.', voice, accentColor, scene: { template: 'diagram', title: '50/30/20', items: ['Necesidades', 'Gustos', 'Ahorro'], icons: ['house', 'heart', 'piggy-bank', 'wallet'] } },
    { text: 'La mitad va a lo que necesitas: arriendo, comida y transporte.', voice, accentColor, scene: { template: 'icon-cards', title: '50 % necesidades', items: ['Arriendo', 'Comida', 'Transporte'], icons: ['house', 'utensils', 'car'] } },
    { text: 'Un treinta por ciento es para tus gustos, sin culpa.', voice, accentColor, scene: { template: 'stat', title: 'Para tus gustos', value: 30, suffix: ' %', subtitle: 'salidas, viajes y caprichos', icons: ['heart'] } },
    { text: 'Y el veinte por ciento se ahorra antes de gastar, no lo que sobra.', voice, accentColor, scene: { template: 'split', title: 'El orden importa', items: ['Ahorrar lo que sobra', 'Ahorrar primero'], icons: ['trending-down', 'piggy-bank'] } },
    { text: 'En un año, ese ahorro ya es tu fondo de emergencia.', voice, accentColor, scene: { template: 'timeline', title: 'Tu primer año', items: ['Mes 1: Empiezas', 'Mes 6: Medio fondo', 'Mes 12: Fondo listo'] } },
    { text: 'Empieza este mes. Guarda este video para no olvidarlo.', voice, accentColor, cta: 'Guárdalo', scene: { template: 'presenter', title: 'Empieza este mes', subtitle: 'Necesidades, gustos y ahorro' } },
  ];
  const placed: Array<{ start: number; end: number }> = [];
  for (const beat of beats) {
    placed.push((await call(page, 'add_reel_beat', beat)).data as { start: number; end: number });
  }
  const total = placed[placed.length - 1].end;
  const project = (await call(page, 'get_project')).data as { clips: Array<{ id: string; kind: string }> };
  for (const clip of project.clips.filter((entry) => entry.kind === 'audio')) {
    await call(page, 'normalize_audio', { clipId: clip.id, target: '-14' });
  }
  await call(page, 'apply_video_style', { style: 'futurista' });
  await call(page, 'auto_captions', { look: 'word-pop', position: 'top', autoKeywords: true, keywords: ['50/30/20', 'treinta', 'veinte'] });
  await call(page, 'auto_sfx', { density: 'normal' });
  const layout = (await call(page, 'check_layout', { fix: true })).data as { issues: Array<{ kind: string; fixed: boolean }> };
  expect(layout.issues.filter((issue) => !issue.fixed)).toEqual([]);
  await exportDemo(page, 'demo-2d', placed[1].start + 2.2, total);
});
