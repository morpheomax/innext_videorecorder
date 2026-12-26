import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Builds the demo videos shown on the site (public/demos), one per format, with the editor's
 * own tools: a synthetic voice (macOS `say`), automatic captions from that voice (local Whisper),
 * motion graphics templates and an animated background, exported to MP4.
 * Opt-in: DEMOS=1 npx playwright test demos  (downloads the speech model the first time).
 */
test.skip(!process.env.DEMOS, 'Set DEMOS=1 to rebuild the demo videos.');

const OUT = join(process.cwd(), 'public', 'demos');

type Call = [string, Record<string, unknown>];

interface Demo {
  slug: string;
  format: '16:9' | '9:16' | '1:1';
  voice: string;
  look: 'plain' | 'karaoke' | 'word-pop';
  background: { base: string; blobs: string[] };
  /** Seconds after the voice ends, for the closing graphic. */
  tail: number;
  /** Graphics, given the voice length and the total length. Each call gets its own track. */
  scenes: (voice: number, total: number) => Call[];
  posterAt: (voice: number, total: number) => number;
}

const DEMOS: Demo[] = [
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
    voice: 'Tres trucos para que tus reels se vean profesionales. Uno: subtítulos que siguen tu voz. Dos: textos animados palabra por palabra. Tres: un llamado a la acción al final.',
    look: 'karaoke',
    background: { base: '#1a0b2e', blobs: ['#f43f5e', '#6366f1'] },
    tail: 0.8,
    scenes: (voice) => [
      ['add_reel_kit', { hook: '3 trucos para tus reels', cta: 'Síguenos para más', accentColor: '#f43f5e' }],
      ['add_motion', { template: 'counter', value: 3, prefix: '', suffix: ' trucos', subtitle: 'en menos de 15 segundos', accentColor: '#f43f5e', start: 3.2, duration: Math.min(3.5, voice - 3.4) }],
    ],
    posterAt: (voice) => voice * 0.5,
  },
  {
    slug: 'demo-1x1',
    format: '1:1',
    voice: '¿Necesitas un video para tu feed? Graba, agrega gráficos animados y subtítulos, y exporta en formato cuadrado. Sin instalar nada.',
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
  test(`demo video ${demo.format}`, async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    mkdirSync(OUT, { recursive: true });
    const wav = testInfo.outputPath('voz.wav');
    execFileSync('say', ['-v', 'Paulina', '-r', '185', '-o', wav, '--data-format=LEI16@24000', demo.voice]);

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

    for (const [tool, args] of demo.scenes(voice, total)) {
      if (tool === 'add_motion') {
        const trackId = ((await call(page, 'add_track', { kind: 'overlay' })).data as { trackId: string }).trackId;
        await call(page, tool, { ...args, trackId });
      } else {
        await call(page, tool, args);
      }
    }

    await call(page, 'transcribe', { language: 'spanish', quality: 'accurate' });
    await call(page, 'auto_captions', { look: demo.look });
    const words = ((await call(page, 'get_transcript')).data as { words: Array<{ text: string }> }).words;
    console.log(`${demo.slug} words: ${JSON.stringify(words.map((word) => word.text))}`);

    const poster = await call(page, 'get_frame', { time: demo.posterAt(voice, total), maxWidth: 720 });
    writeFileSync(join(OUT, `${demo.slug}.jpg`), Buffer.from(poster.image!.split(',')[1], 'base64'));

    const download = page.waitForEvent('download', { timeout: 300_000 });
    await call(page, 'export_video', { format: 'mp4', resolution: 720, fps: 30 });
    const file = join(OUT, `${demo.slug}.mp4`);
    await (await download).saveAs(file);
    console.log(`${demo.slug}: ${total}s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);
  });
}
