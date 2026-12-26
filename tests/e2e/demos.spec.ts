import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Builds the demo videos shown on the site (public/demos) with the editor's own tools: a voice,
 * automatic captions from that voice (local Whisper), motion graphics (templates, custom scenes,
 * transitions) and an animated background, exported to MP4.
 *
 * Opt-in: DEMOS=1 npx playwright test demos  (downloads the speech model the first time).
 * Voice: a natural neural voice with Piper (free, offline) when PIPER_MODEL points to a voice
 * (.onnx, e.g. es_MX-claude-high, Apache-2.0) and PIPER_BIN to the piper command; otherwise
 * macOS `say`.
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

/** A tool call. `track` puts motion clips that share a name on one track, in order; `transition` blends a clip in from the previous one. */
type Call = [string, Record<string, unknown>, { track?: string; transition?: string }?];

interface Demo {
  slug: string;
  format: '16:9' | '9:16' | '1:1';
  voice: string;
  /** Captions from the voice; none for pure motion graphics. */
  look?: 'plain' | 'karaoke' | 'word-pop';
  background: { base: string; blobs: string[] };
  /** Seconds after the voice ends, for the closing graphic. */
  tail: number;
  /** Graphics, given the voice length, the total length and when each spoken sentence starts. */
  scenes: (voice: number, total: number, sentences: number[]) => Call[];
  posterAt: (voice: number, total: number) => number;
}

const ink = '#f8fafc';
const DISPLAY = 'Inter, system-ui, sans-serif';

const DEMOS: Demo[] = [
  {
    // Pure motion graphics: no recording, every frame is an animated scene made in the editor.
    slug: 'demo-motion',
    format: '16:9',
    voice: 'Esto no es un video grabado. Cada forma, cada palabra y cada número se animó en el editor. Con plantillas, texto cinético y transiciones. Todo en tu navegador, y gratis.',
    background: { base: '#070b18', blobs: ['#6366f1', '#22d3ee'] },
    tail: 2.6,
    scenes: (voice, total, [s1 = 0, s2 = 2.4, s3 = 6.8, s4 = 10]) => {
      const scene = (start: number, end: number, elements: Record<string, unknown>[], transition?: string): Call => [
        'add_motion',
        { name: 'Escena', start, duration: Math.max(1, end - start), elements },
        { track: 'scenes', transition },
      ];
      return [
        scene(0, s2, [
          { type: 'ellipse', x: 0.5, y: 0.5, width: 0.62, height: 1.1, color: 'transparent', strokeColor: '#22d3ee', strokeWidth: 5, opacity: 0.45, in: 'zoom', out: 'none', loop: 'pulse', animDuration: 0.6 },
          { type: 'text', x: 0.5, y: 0.5, width: 0.9, height: 0.3, text: 'Esto no es un video grabado', fontSize: 66, fontWeight: 900, fontFamily: DISPLAY, color: ink, start: s1 + 0.1, textAnimation: { in: 'zoom', unit: 'word', stagger: 0.2, duration: 0.25, highlight: 'color', highlightColor: '#22d3ee' } },
          { type: 'rect', x: 0.2, y: 0.24, width: 0.04, height: 0.07, color: '#f472b6', rotation: 18, radius: 6, start: 0.5, in: 'pop', loop: 'spin' },
          { type: 'rect', x: 0.82, y: 0.74, width: 0.05, height: 0.09, color: '#facc15', rotation: -12, radius: 6, start: 0.8, in: 'pop', loop: 'spin' },
          { type: 'ellipse', x: 0.84, y: 0.22, width: 0.03, height: 0.053, color: '#a78bfa', start: 1, in: 'pop', loop: 'float' },
        ]),
        scene(s2, s3, [
          { type: 'rect', x: 0.3, y: 0.38, width: 0.12, height: 0.21, color: '#f472b6', radius: 22, start: 0.2, in: 'pop', loop: 'wiggle', animDuration: 0.5 },
          { type: 'ellipse', x: 0.5, y: 0.38, width: 0.12, height: 0.21, color: '#facc15', start: 0.7, in: 'pop', loop: 'float', animDuration: 0.5 },
          { type: 'counter', x: 0.7, y: 0.38, width: 0.2, height: 0.22, from: 0, to: 123, countDuration: 1.6, fontSize: 64, fontWeight: 900, fontFamily: DISPLAY, color: '#22d3ee', start: 1.4, in: 'pop' },
          { type: 'text', x: 0.5, y: 0.72, width: 0.9, height: 0.16, text: 'cada forma · cada palabra · cada número', fontSize: 40, fontWeight: 800, fontFamily: DISPLAY, color: ink, start: 0.3, textAnimation: { in: 'rise', unit: 'word', stagger: 0.28, duration: 0.35, highlight: 'color', highlightColor: '#facc15' } },
        ], 'zoom-in'),
        ['add_motion', { template: 'steps', title: 'Así se hizo', items: ['Plantillas', 'Texto cinético', 'Transiciones'], accentColor: '#22d3ee', start: s3, duration: Math.max(2, s4 - s3) }, { track: 'scenes', transition: 'slide-left' }],
        ['add_motion', { template: 'counter', value: 100, prefix: '', suffix: '%', subtitle: 'en tu navegador', accentColor: '#a78bfa', start: s4, duration: Math.max(2, voice - s4 + 0.2) }, { track: 'scenes', transition: 'wipe-right' }],
        scene(voice + 0.2, total, [
          { type: 'text', x: 0.5, y: 0.42, width: 0.9, height: 0.2, text: 'Studio Recorder', fontSize: 84, fontWeight: 900, fontFamily: DISPLAY, color: ink, textAnimation: { in: 'rise', unit: 'letter', stagger: 0.035, duration: 0.4 } },
          { type: 'rect', x: 0.5, y: 0.54, width: 0.3, height: 0.012, color: '#22d3ee', radius: 4, start: 0.5, in: 'wipe-right', out: 'none', animDuration: 0.5 },
          { type: 'text', x: 0.5, y: 0.64, width: 0.9, height: 0.1, text: 'Gratis · sin instalar · en tu navegador', fontSize: 30, fontWeight: 600, fontFamily: DISPLAY, color: '#cbd5e1', start: 0.8, textAnimation: { in: 'pop', unit: 'word', stagger: 0.08, duration: 0.3 } },
        ], 'blur'),
      ];
    },
    posterAt: () => 4.6,
  },
  {
    slug: 'demo-16x9',
    format: '16:9',
    voice: 'Graba tu pantalla y tu cámara en un clic. Edita en el navegador, con subtítulos automáticos y gráficos animados. Y exporta en alta calidad, sin marca de agua.',
    look: 'plain',
    background: { base: '#0b1220', blobs: ['#34d399', '#8b5cf6'] },
    tail: 3,
    scenes: (voice, total) => [
      ['add_motion', { template: 'title-card', title: 'Studio Recorder', subtitle: 'Graba · Edita · Exporta', start: 0, duration: 3.2 }],
      ['add_motion', { template: 'steps', title: 'Así de simple', items: ['Graba', 'Edita', 'Exporta'], start: 3.4, duration: Math.max(4, voice - 4.4) }],
      ['add_motion', { template: 'cta', title: 'Pruébalo gratis', subtitle: 'Sin registro', start: voice - 0.2, duration: total - voice + 0.2 }],
    ],
    posterAt: () => 5.5,
  },
  {
    slug: 'demo-9x16',
    format: '9:16',
    voice: 'Tres trucos para que tus reels se vean profesionales. Uno: subtítulos que acompañan tu voz. Dos: textos animados palabra por palabra. Tres: un llamado a la acción al final.',
    look: 'karaoke',
    background: { base: '#1a0b2e', blobs: ['#f43f5e', '#6366f1'] },
    // The reel kit ends with the voice: no empty tail.
    tail: 0,
    scenes: (voice) => [
      ['add_reel_kit', { hook: '3 trucos para tus reels', cta: 'Síguenos para más', accentColor: '#f43f5e' }],
      ['add_motion', { template: 'counter', value: 3, prefix: '', suffix: ' trucos', subtitle: 'en menos de 15 segundos', accentColor: '#f43f5e', start: 3.2, duration: Math.min(3.5, voice - 3.4) }],
    ],
    posterAt: (voice) => voice * 0.5,
  },
  {
    slug: 'demo-1x1',
    format: '1:1',
    voice: '¿Necesitas contenido para tus redes? Graba, agrega gráficos animados y subtítulos, y exporta en formato cuadrado. Sin instalar nada.',
    look: 'word-pop',
    background: { base: '#042f2e', blobs: ['#2dd4bf', '#facc15'] },
    tail: 3,
    scenes: (voice, total) => [
      ['add_motion', { template: 'hook', title: 'Videos para tu feed', accentColor: '#facc15', start: 0, duration: 3 }],
      ['add_motion', { template: 'counter', value: 100, prefix: '', suffix: '%', subtitle: 'en tu navegador', accentColor: '#2dd4bf', start: voice * 0.42, duration: 3.5 }],
      ['add_motion', { template: 'cta', title: 'Crea el tuyo', subtitle: 'studio recorder', accentColor: '#facc15', start: voice - 0.2, duration: total - voice + 0.2 }],
    ],
    posterAt: (voice) => voice * 0.55,
  },
];

async function call(page: Page, name: string, args: Record<string, unknown> = {}) {
  const result = await page.evaluate(([tool, input]) => window.studioRecorder!.call(tool as string, input as Record<string, unknown>), [name, args] as const);
  expect(result.ok, `${name}: ${result.message}`).toBe(true);
  return result;
}

for (const demo of DEMOS) {
  test(`demo video ${demo.slug}`, async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(OUT, { recursive: true });
    const wav = testInfo.outputPath('voz.wav');
    speak(demo.voice, wav);

    await page.goto('/studio/');
    await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
    await page.waitForFunction(() => Boolean(window.studioRecorder));
    await call(page, 'set_project', { format: demo.format, name: `Demo ${demo.format}` });
    await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(wav);
    await expect(page.getByText(/1 archivo cargado/)).toBeVisible({ timeout: 15_000 });

    const project = (await call(page, 'get_project')).data as { duration: number };
    const voice = project.duration;
    const total = Math.round((voice + demo.tail) * 10) / 10;

    // Animated background on the lowest overlay track (tracks added later draw on top of it).
    const bgTrack = ((await call(page, 'add_track', { kind: 'overlay' })).data as { trackId: string }).trackId;
    const [blobA, blobB] = demo.background.blobs;
    await call(page, 'add_motion', {
      name: 'Fondo',
      start: 0,
      duration: total,
      trackId: bgTrack,
      elements: [
        { type: 'rect', x: 0.5, y: 0.5, width: 1.02, height: 1.02, color: demo.background.base, in: 'none', out: 'none' },
        { type: 'ellipse', x: 0.22, y: 0.28, width: 0.7, height: 0.7 * (demo.format === '9:16' ? 0.5625 : demo.format === '1:1' ? 1 : 1.78), color: blobA, opacity: 0.22, loop: 'float', in: 'fade', out: 'none', animDuration: 1 },
        { type: 'ellipse', x: 0.8, y: 0.78, width: 0.8, height: 0.8 * (demo.format === '9:16' ? 0.5625 : demo.format === '1:1' ? 1 : 1.78), color: blobB, opacity: 0.2, loop: 'float', in: 'fade', out: 'none', animDuration: 1.4 },
      ],
    });

    // The words first, so scenes can follow what is said.
    await call(page, 'transcribe', { language: 'spanish', quality: 'accurate' });
    const words = ((await call(page, 'get_transcript')).data as { words: Array<{ text: string; start: number }> }).words;
    console.log(`${demo.slug} words: ${JSON.stringify(words.map((word) => word.text))}`);
    const sentences = words.filter((word, index) => index === 0 || /[.!?]$/.test(words[index - 1].text)).map((word) => Math.max(0, word.start - 0.15));

    const tracks = new Map<string, string>();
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
      if (meta?.transition) {
        await call(page, 'set_transition', { clipId: (added.data as { clipId: string }).clipId, side: 'in', type: meta.transition, duration: 0.5 });
      }
    }

    if (demo.look) {
      await call(page, 'auto_captions', { look: demo.look });
    }

    const poster = await call(page, 'get_frame', { time: demo.posterAt(voice, total), maxWidth: 720 });
    writeFileSync(join(OUT, `${demo.slug}.jpg`), Buffer.from(poster.image!.split(',')[1], 'base64'));

    const download = page.waitForEvent('download', { timeout: 300_000 });
    await call(page, 'export_video', { format: 'mp4', resolution: 720, fps: 30 });
    const file = join(OUT, `${demo.slug}.mp4`);
    await (await download).saveAs(file);
    console.log(`${demo.slug}: ${total}s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);
  });
}
