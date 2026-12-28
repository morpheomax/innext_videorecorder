import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Captures the real "Create a video with AI" flow of the editor, one screenshot per step, with
 * the boxes of the controls each step talks about (frame fractions). The tutorial video is then
 * built from these shots with the editor's own tools (see buildTutorial below).
 *
 * Opt-in: DEMOS=1 npm run tutorial (see docs/DEMOS.md). TUTORIAL_REUSE=1 skips the capture and
 * rebuilds from the saved shots; TUTORIAL_CHECKS=n saves n frames to check; TUTORIAL_NO_EXPORT=1
 * stops before the export.
 */
test.skip(!process.env.DEMOS, 'Set DEMOS=1 to rebuild the tutorial video.');

const SHOTS = process.env.TUTORIAL_SHOTS ?? join(process.cwd(), 'test-results', 'tutorial-shots');
/** What the AI answers in the tutorial: an answer like a chat gives for the idea typed in step 1. */
const ANSWER = process.env.TUTORIAL_ANSWER ?? join(process.cwd(), 'tests', 'e2e', 'fixtures', 'tutorial-answer.json');
/** The video that answer creates, exported by the capture and shown near the end. */
const REEL = join(SHOTS, 'resultado-reel.mp4');
const VIEW = { width: 1600, height: 900 };

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function box(locator: Locator): Promise<Box> {
  const rect = (await locator.boundingBox())!;
  return { x: rect.x / VIEW.width, y: rect.y / VIEW.height, width: rect.width / VIEW.width, height: rect.height / VIEW.height };
}

async function shot(page: Page, name: string, boxes: Record<string, Box>, all: Record<string, Record<string, Box>>) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(VIEW.width * 0.75, VIEW.height * 0.3);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  all[name] = boxes;
}

test.use({ viewport: VIEW, deviceScaleFactor: 2 });

test('capture the AI video flow', async ({ page }) => {
  test.skip(Boolean(process.env.TUTORIAL_REUSE), 'Reusing the screenshots already captured.');
  test.setTimeout(600_000);
  mkdirSync(SHOTS, { recursive: true });
  const answer = readFileSync(ANSWER, 'utf8');
  const all: Record<string, Record<string, Box>> = {};

  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const consent = page.getByRole('button', { name: 'Rechazar' });
  if (await consent.isVisible().catch(() => false)) {
    await consent.click();
  }
  const aiButton = page.getByRole('button', { name: 'IA', exact: true });
  await shot(page, '1-editor', { ai: await box(aiButton) }, all);

  await aiButton.click();
  await page.getByRole('radio', { name: 'Crear un video' }).click();
  const panel = page.getByRole('radio', { name: 'Crear un video' }).locator('xpath=ancestor::div[contains(@class,"space-y")][1]');
  await shot(page, '2-panel', { create: await box(page.getByRole('radio', { name: 'Crear un video' })), panel: await box(panel) }, all);

  const idea = page.getByLabel('Idea del video');
  await idea.fill('Cómo crear un Map en JavaScript y mostrar el resultado en HTML y CSS, para estudiantes que empiezan a programar');
  await shot(page, '3-idea', { idea: await box(idea) }, all);

  await page.getByRole('radio', { name: 'Animado 2D' }).click();
  const style = page.getByLabel('Estilo visual del video');
  await style.selectOption({ label: 'Estilo: Futurista' });
  await page.getByLabel('Formato del video').selectOption({ label: 'Formato 9:16' });
  await page.getByLabel('Duracion del video').selectOption({ label: '30 segundos' });
  await page.getByLabel('Voz del video').selectOption({ label: 'Voz: México · mujer' });
  const looks = page.getByRole('radiogroup', { name: 'Imagen del video' });
  const voice = page.getByLabel('Voz del video');
  await voice.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const lookBox = await box(looks);
  const voiceBox = await box(voice);
  const options = { x: lookBox.x, y: lookBox.y, width: lookBox.width, height: voiceBox.y + voiceBox.height - lookBox.y };
  await shot(page, '4-look', { looks: lookBox, animated: await box(page.getByRole('radio', { name: 'Animado 2D' })), options }, all);

  const chats = page.getByRole('button', { name: 'Claude', exact: true }).locator('xpath=..');
  await chats.scrollIntoViewIfNeeded();
  await shot(page, '5-chat', { chats: await box(chats), claude: await box(page.getByRole('button', { name: 'Claude', exact: true })) }, all);

  const field = page.getByLabel('Respuesta JSON de la IA');
  await field.fill(answer);
  await page.getByRole('button', { name: 'Revisar pasos' }).click();
  const create = page.getByRole('button', { name: /^Crear el video \(\d+ pasos\)$/ });
  await create.scrollIntoViewIfNeeded();
  await shot(page, '6-answer', { field: await box(field), create: await box(create) }, all);

  await create.click();
  await expect(page.getByText(/Listo: el video esta en la timeline/)).toBeVisible({ timeout: 400_000 });
  await page.evaluate(() => window.studioRecorder!.call('seek', { time: 6 }));
  const timeline = page.getByRole('region', { name: /timeline/i }).first();
  const preview = page.locator('canvas').first();
  await shot(page, '7-result', { timeline: (await timeline.count()) ? await box(timeline) : { x: 0, y: 0.6, width: 1, height: 0.4 }, preview: await box(preview) }, all);

  const exportButton = page.getByRole('button', { name: 'Exportar', exact: true }).first();
  await shot(page, '8-export', { export: await box(exportButton) }, all);
  writeFileSync(join(SHOTS, 'boxes.json'), `${JSON.stringify(all, null, 2)}\n`);

  const download = page.waitForEvent('download', { timeout: 600_000 });
  await page.evaluate(() => window.studioRecorder!.call('export_video', { format: 'mp4', resolution: 720, fps: 30 }));
  await (await download).saveAs(REEL);
});

// ----- the tutorial video, built with the editor's own tools -----

const OUT = join(process.cwd(), 'public', 'demos');
const ACCENT = '#38bdf8';
const INK = '#f8fafc';
const DISPLAY = 'Inter, system-ui, sans-serif';
const VOICE = 'es_MX-claude-high';
/** Circle height (frame fraction) for a width in a 16:9 frame. */
const round = (width: number) => width * (16 / 9);

interface Focus {
  /** Box (from the capture) the camera frames and the outline marks. */
  box: string;
  /** Zoom. */
  s: number;
  /** When it starts, as a fraction of the segment. */
  at?: number;
  /** A click on this box (or on `click` when it names another box). */
  click?: boolean | string;
  /** No outline (wide views). */
  plain?: boolean;
}

interface Segment {
  id: string;
  /** What the voice says (brand names spelled as they sound). */
  say?: string;
  /** Caption text, when it differs from `say`. */
  show?: string;
  shot?: string;
  step?: [number, string];
  focus?: Focus[];
  /** Seconds of the finished reel shown, with its own sound. */
  reel?: number;
}

const SEGMENTS: Segment[] = [
  { id: 'hook', say: 'Crea videos con inteligencia artificial en cuatro pasos. Gratis, desde tu navegador.' },
  { id: 'open', shot: '1-editor', say: 'Abre el editor y toca el botón IA.', focus: [{ box: 'ai', s: 2.4, click: true }] },
  { id: 'create', shot: '2-panel', say: 'Elige: crear un video.', focus: [{ box: 'create', s: 2.6, click: true }] },
  { id: 'idea', shot: '3-idea', step: [1, 'Tu idea'], say: 'Paso uno: escribe de qué trata tu video y para quién es. La IA escribe el guion.', focus: [{ box: 'idea', s: 2.6 }] },
  {
    id: 'look',
    shot: '4-look',
    step: [2, 'Cómo se ve'],
    say: 'Paso dos: elige cómo se ve: animado, con videos reales o mixto. Y también el estilo, el formato, la duración y la voz.',
    focus: [{ box: 'looks', s: 2.6, click: 'animated' }, { box: 'options', s: 2.6, at: 0.45 }],
  },
  {
    id: 'chat',
    shot: '5-chat',
    step: [3, 'Tu IA'],
    say: 'Paso tres: toca tu chat: Clod, Yémini o Chat yi pi tí. El pedido se copia solo. Pégalo allí y copia la respuesta.',
    show: 'Paso tres: toca tu chat: Claude, Gemini o ChatGPT. El pedido se copia solo. Pégalo allí y copia la respuesta.',
    focus: [{ box: 'chats', s: 2.6 }, { box: 'claude', s: 2.6, at: 0.3, click: true }],
  },
  { id: 'answer', shot: '6-answer', step: [4, 'Crea el video'], say: 'Paso cuatro: pega la respuesta y toca crear el video.', focus: [{ box: 'field', s: 2.6 }, { box: 'create', s: 2.6, at: 0.5, click: true }] },
  {
    id: 'result',
    shot: '7-result',
    say: 'En segundos tienes la voz, las escenas, los subtítulos y la portada, listos en la línea de tiempo.',
    focus: [{ box: 'preview', s: 1.7, plain: true }, { box: 'timeline', s: 1.25, at: 0.55, plain: true }],
  },
  { id: 'showcase', reel: 5.6 },
  { id: 'export', shot: '8-export', say: 'Revísalo, ajusta lo que quieras y toca exportar. Usas tu propia IA, sin costo para ti.', focus: [{ box: 'export', s: 2.4, click: true }] },
  { id: 'cta', say: 'Pruébalo gratis en video punto innext punto ce ele.', show: 'Pruébalo gratis en video.innext.cl' },
];

interface Cam {
  s: number;
  x: number;
  y: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Camera that frames a box: the screenshot scaled by s, moved so the box sits near the center but never past the screenshot's edges. */
function camFor(target: Box, s: number): Cam {
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  return { s, x: clamp(0.5 - (cx - 0.5) * s, 1 - s / 2, s / 2), y: clamp(0.5 - (cy - 0.5) * s, 1 - s / 2, s / 2) };
}

/** Where a box of the screenshot lands in the frame for a camera. */
const toFrame = (cam: Cam, target: Box) => ({
  x: cam.x + (target.x + target.width / 2 - 0.5) * cam.s,
  y: cam.y + (target.y + target.height / 2 - 0.5) * cam.s,
  width: target.width * cam.s,
  height: target.height * cam.s,
});

async function call(page: Page, name: string, args: Record<string, unknown> = {}) {
  const result = await page.evaluate(([tool, input]) => window.studioRecorder!.call(tool as string, input as Record<string, unknown>), [name, args] as const);
  expect(result.ok, `${name}: ${result.message}`).toBe(true);
  return result;
}

async function overlayTrack(page: Page) {
  return ((await call(page, 'add_track', { kind: 'overlay' })).data as { trackId: string }).trackId;
}

/** Captions for a segment: one per sentence, timed by length. */
function captionsFor(text: string, start: number, end: number) {
  // One caption per sentence; a long one splits at the colon or comma nearest its middle.
  const parts = text.split(/(?<=[.?!])\s+/).filter(Boolean).flatMap((sentence) => {
    if (sentence.length <= 64) {
      return [sentence];
    }
    const cuts = [...sentence.matchAll(/[:,]\s/g)].map((match) => match.index! + 1);
    const cut = cuts.sort((a, b) => Math.abs(a - sentence.length / 2) - Math.abs(b - sentence.length / 2))[0];
    return cut ? [sentence.slice(0, cut), sentence.slice(cut + 1)] : [sentence];
  });
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  let at = start;
  return parts.map((part) => {
    const length = ((end - start) * part.length) / total;
    const caption = { text: part, start: Math.round(at * 100) / 100, end: Math.round((at + length) * 100) / 100 };
    at += length;
    return caption;
  });
}

test('build the tutorial video', async ({ page }) => {
  test.setTimeout(1_500_000);
  mkdirSync(OUT, { recursive: true });
  const boxes = JSON.parse(readFileSync(join(SHOTS, 'boxes.json'), 'utf8')) as Record<string, Record<string, Box>>;
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await call(page, 'set_project', { format: '16:9', fps: 30, name: 'Tutorial: videos con IA' });

  const shots = [...new Set(SEGMENTS.flatMap((segment) => (segment.shot ? [segment.shot] : [])))];
  const files = [...shots.map((name) => join(SHOTS, `${name}.png`)), REEL];
  await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(files);
  await expect.poll(async () => ((await call(page, 'get_project')).data as { media: unknown[] }).media.length, { timeout: 60_000 }).toBe(files.length);
  const media = ((await call(page, 'get_project')).data as { media: Array<{ id: string; name: string }> }).media;
  // Importing also drops the files on the timeline: start from an empty one.
  const imported = ((await call(page, 'get_project')).data as { clips: Array<{ id: string }> }).clips.map((clip) => clip.id);
  if (imported.length) {
    await call(page, 'delete_clips', { clipIds: imported, closeGap: false });
  }
  const mediaId = (file: string) => media.find((entry) => entry.name === file.split('/').pop())!.id;

  // 1. The voice, segment by segment: it sets the timing of everything else.
  const times: Array<{ start: number; end: number }> = [];
  let at = 0.4;
  for (const segment of SEGMENTS) {
    if (segment.reel) {
      times.push({ start: at, end: at + segment.reel });
      at += segment.reel + 0.2;
      continue;
    }
    const voice = (await call(page, 'add_voiceover', { text: segment.say, start: at, voice: VOICE, trackId: 'audio-3' })).data as { start: number; duration: number };
    const lead = segment.shot ? 0.15 : 0.4;
    times.push({ start: Math.max(0, at - lead), end: voice.start + voice.duration + 0.25 });
    at = voice.start + voice.duration + 0.45;
  }
  // Segments touch: each one ends where the next starts.
  for (let index = 0; index < times.length - 1; index += 1) {
    times[index].end = times[index + 1].start;
  }
  times[times.length - 1].end += 1.2;
  // Clips start and end on frames.
  const frameOf = (time: number) => Math.round(time * 30) / 30;
  for (const entry of times) {
    entry.start = frameOf(entry.start);
    entry.end = frameOf(entry.end);
  }
  const total = times[times.length - 1].end;
  console.log('segments', JSON.stringify(SEGMENTS.map((segment, index) => [segment.id, times[index].start.toFixed(2), times[index].end.toFixed(2)])));

  const highlightTrack = await overlayTrack(page);
  const clickTrack = await overlayTrack(page);
  const cardTrack = await overlayTrack(page);
  const sceneTrack = await overlayTrack(page);
  const sfx: Record<string, number[]> = { whoosh: [], click: [], pop: [], ding: [] };

  let cam: Cam = { s: 1, x: 0.5, y: 0.5 };
  for (const [index, segment] of SEGMENTS.entries()) {
    const { start, end } = times[index];
    const length = end - start;

    if (segment.shot) {
      const shotBoxes = boxes[segment.shot];
      const clipId = ((await call(page, 'add_media', { mediaId: mediaId(`${segment.shot}.png`), start, trackId: 'video-1' })).data as { clipId: string }).clipId;
      const placed = ((await call(page, 'get_project')).data as { clips: Array<{ id: string; end: number }> }).clips.find((clip) => clip.id === clipId)!;
      if (Math.abs(placed.end - end) > 1 / 30) {
        await call(page, 'trim_clip', { clipId, edge: 'end', time: end });
      }
      // A screenshot after a motion scene starts wide; one after another screenshot keeps the camera.
      if (index > 0 && !SEGMENTS[index - 1].shot) {
        cam = { s: 1, x: 0.5, y: 0.5 };
      }
      const key = async (time: number, value: Cam, easing = 'ease-in-out') => {
        for (const property of ['scale', 'x', 'y'] as const) {
          await call(page, 'set_keyframe', { clipId, property, time, value: property === 'scale' ? value.s : value[property], easing });
        }
      };
      await key(start, cam);
      const focuses = segment.focus ?? [];
      for (const [focusIndex, focus] of focuses.entries()) {
        const begin = frameOf(start + (focus.at ?? 0) * length + (focusIndex === 0 ? 0.05 : 0));
        const settled = frameOf(begin + 0.75);
        const next = focuses[focusIndex + 1];
        const until = next ? start + (next.at ?? 0) * length : end;
        const target = camFor(shotBoxes[focus.box], focus.s);
        if (focusIndex > 0) {
          await key(begin, cam);
        }
        await key(settled, target);
        cam = target;
        sfx.whoosh.push(begin + 0.1);
        if (!focus.plain) {
          const frame = toFrame(target, shotBoxes[focus.box]);
          await call(page, 'add_motion', {
            name: 'Resaltado',
            start: settled - 0.05,
            duration: Math.max(0.4, until - settled),
            trackId: highlightTrack,
            elements: [
              { type: 'rect', x: frame.x, y: frame.y, width: frame.width + 0.018, height: frame.height + 0.03, color: 'transparent', strokeColor: ACCENT, strokeWidth: 5, radius: 14, in: 'zoom', out: 'fade', animDuration: 0.3, shadow: true },
            ],
          });
        }
        if (focus.click) {
          const clickBox = toFrame(target, shotBoxes[typeof focus.click === 'string' ? focus.click : focus.box]);
          const clickAt = settled + 0.35;
          await call(page, 'add_motion', {
            name: 'Clic',
            start: clickAt,
            duration: 0.9,
            trackId: clickTrack,
            elements: [
              { type: 'ellipse', x: clickBox.x, y: clickBox.y, width: 0.07, height: round(0.07), color: 'transparent', strokeColor: INK, strokeWidth: 4, in: 'zoom', out: 'fade', animDuration: 0.45 },
              { type: 'ellipse', x: clickBox.x, y: clickBox.y, width: 0.022, height: round(0.022), color: INK, opacity: 0.9, in: 'pop', out: 'fade', animDuration: 0.2 },
            ],
          });
          sfx.click.push(clickAt + 0.05);
        }
      }
    }

    if (segment.step) {
      const [number, title] = segment.step;
      await call(page, 'add_motion', {
        name: `Paso ${number}`,
        start: start + 0.5,
        duration: length - 0.6,
        trackId: cardTrack,
        elements: [
          { type: 'rect', x: 0.83, y: 0.5, width: 0.4, height: 1.02, color: '#05070f', opacity: 0.95, in: 'fade', out: 'fade', animDuration: 0.4 },
          { type: 'rect', x: 0.8, y: 0.5, width: 0.3, height: 0.36, color: '#0b1220', opacity: 0.92, radius: 28, strokeColor: '#1e3a5f', strokeWidth: 2, in: 'slide-left', out: 'fade', animDuration: 0.45, shadow: true },
          { type: 'ellipse', x: 0.8, y: 0.4, width: 0.075, height: round(0.075), color: ACCENT, start: 0.2, in: 'pop', out: 'fade' },
          { type: 'text', x: 0.8, y: 0.4, width: 0.07, height: 0.1, text: String(number), fontSize: 64, fontWeight: 900, fontFamily: DISPLAY, color: '#04121f', start: 0.3, in: 'pop', out: 'fade' },
          { type: 'text', x: 0.8, y: 0.53, width: 0.28, height: 0.05, text: `PASO ${number}`, fontSize: 26, fontWeight: 700, fontFamily: DISPLAY, color: ACCENT, start: 0.4, textAnimation: { in: 'rise', unit: 'letter', stagger: 0.03, duration: 0.3 } },
          { type: 'text', x: 0.8, y: 0.6, width: 0.28, height: 0.08, text: title, fontSize: 48, fontWeight: 900, fontFamily: DISPLAY, color: INK, start: 0.5, textAnimation: { in: 'rise', unit: 'word', stagger: 0.12, duration: 0.35 } },
        ],
      });
      sfx.pop.push(start + 0.75);
    }

    if (segment.reel) {
      const reel = mediaId(REEL);
      const back = ((await call(page, 'add_media', { mediaId: reel, start, trackId: 'video-1', sourceIn: 0, sourceOut: length })).data as { clipId: string }).clipId;
      await call(page, 'update_clip', { clipId: back, set: { scale: 3.2, volume: 0 }, color: { brightness: -0.45, saturation: -0.2 } });
      await call(page, 'set_keyframe', { clipId: back, property: 'blur', time: start, value: 28, easing: 'hold' });
      const front = ((await call(page, 'add_media', { mediaId: reel, start, trackId: 'video-2', sourceIn: 0, sourceOut: length })).data as { clipId: string }).clipId;
      await call(page, 'set_keyframe', { clipId: front, property: 'scale', time: start, value: 0.7, easing: 'ease-out' });
      await call(page, 'set_keyframe', { clipId: front, property: 'scale', time: start + 0.6, value: 0.9, easing: 'linear' });
      await call(page, 'set_keyframe', { clipId: front, property: 'scale', time: end - 0.05, value: 0.94, easing: 'linear' });
      await call(page, 'add_effect', { clipId: front, type: 'shadow' });
      const label = (text: string, x: number, y: number, delay: number) => [
        { type: 'rect', x, y, width: 0.24, height: 0.075, color: '#0b1220', opacity: 0.9, radius: 40, strokeColor: ACCENT, strokeWidth: 2, start: delay, in: 'pop', out: 'fade' },
        { type: 'text', x, y, width: 0.23, height: 0.06, text, fontSize: 28, fontWeight: 800, fontFamily: DISPLAY, color: INK, start: delay + 0.08, in: 'pop', out: 'fade' },
      ];
      await call(page, 'add_motion', {
        name: 'Resultado',
        start,
        duration: length,
        trackId: sceneTrack,
        elements: [
          { type: 'text', x: 0.2, y: 0.17, width: 0.3, height: 0.07, text: 'Así queda tu video', fontSize: 40, fontWeight: 900, fontFamily: DISPLAY, color: INK, textAnimation: { in: 'rise', unit: 'word', stagger: 0.1, duration: 0.35 } },
          ...label('Voz natural', 0.2, 0.32, 0.5),
          ...label('Escenas animadas', 0.2, 0.5, 0.9),
          ...label('Subtítulos', 0.2, 0.68, 1.3),
          { type: 'text', x: 0.8, y: 0.17, width: 0.3, height: 0.07, text: 'y además', fontSize: 40, fontWeight: 900, fontFamily: DISPLAY, color: INK, start: 1.5, textAnimation: { in: 'rise', unit: 'word', stagger: 0.1, duration: 0.35 } },
          ...label('Portada', 0.8, 0.32, 1.7),
          ...label('Texto para redes', 0.8, 0.5, 2.1),
        ],
      });
      sfx.pop.push(start + 0.5, start + 0.9, start + 1.3, start + 1.7, start + 2.1);
      sfx.whoosh.push(start);
    }

    if (segment.id === 'hook') {
      await call(page, 'add_motion', {
        name: 'Gancho',
        start,
        duration: length,
        trackId: sceneTrack,
        elements: [
          { type: 'rect', x: 0.5, y: 0.5, width: 1.02, height: 1.02, color: '#05070f', in: 'none', out: 'none' },
          { type: 'ellipse', x: 0.2, y: 0.25, width: 0.6, height: round(0.6), color: '#6366f1', opacity: 0.22, loop: 'float', in: 'fade', out: 'none', animDuration: 1 },
          { type: 'ellipse', x: 0.82, y: 0.8, width: 0.7, height: round(0.7), color: ACCENT, opacity: 0.18, loop: 'float', in: 'fade', out: 'none', animDuration: 1.2 },
          { type: 'text', x: 0.5, y: 0.36, width: 0.9, height: 0.16, text: 'Crea videos con IA', fontSize: 96, fontWeight: 900, fontFamily: DISPLAY, color: INK, start: 0.15, textAnimation: { in: 'zoom', unit: 'word', stagger: 0.16, duration: 0.3, highlight: 'color', highlightColor: ACCENT } },
          { type: 'text', x: 0.5, y: 0.5, width: 0.9, height: 0.08, text: 'en 4 pasos · gratis · en tu navegador', fontSize: 40, fontWeight: 600, fontFamily: DISPLAY, color: '#cbd5e1', start: 1.1, textAnimation: { in: 'rise', unit: 'word', stagger: 0.09, duration: 0.3 } },
          ...['Claude', 'Gemini', 'ChatGPT'].flatMap((name, chip) => [
            { type: 'rect', x: 0.32 + chip * 0.18, y: 0.68, width: 0.15, height: 0.08, color: '#0f172a', radius: 40, strokeColor: '#334155', strokeWidth: 2, start: 2.2 + chip * 0.25, in: 'pop', out: 'fade' },
            { type: 'text', x: 0.32 + chip * 0.18, y: 0.68, width: 0.14, height: 0.06, text: name, fontSize: 32, fontWeight: 800, fontFamily: DISPLAY, color: INK, start: 2.28 + chip * 0.25, in: 'pop', out: 'fade' },
          ]),
        ],
      });
      sfx.pop.push(start + 2.2, start + 2.45, start + 2.7);
    }

    if (segment.id === 'cta') {
      await call(page, 'add_motion', {
        name: 'Cierre',
        start,
        duration: length,
        trackId: sceneTrack,
        elements: [
          { type: 'rect', x: 0.5, y: 0.5, width: 1.02, height: 1.02, color: '#05070f', in: 'fade', out: 'none', animDuration: 0.3 },
          { type: 'ellipse', x: 0.5, y: 0.45, width: 0.8, height: round(0.8), color: ACCENT, opacity: 0.14, loop: 'pulse', in: 'zoom', out: 'none', animDuration: 0.8 },
          { type: 'text', x: 0.5, y: 0.38, width: 0.9, height: 0.16, text: 'Pruébalo gratis', fontSize: 104, fontWeight: 900, fontFamily: DISPLAY, color: INK, start: 0.1, textAnimation: { in: 'rise', unit: 'letter', stagger: 0.03, duration: 0.4 } },
          { type: 'rect', x: 0.5, y: 0.52, width: 0.3, height: 0.012, color: ACCENT, radius: 4, start: 0.6, in: 'wipe-right', out: 'none', animDuration: 0.5 },
          { type: 'text', x: 0.5, y: 0.62, width: 0.9, height: 0.09, text: 'video.innext.cl', fontSize: 54, fontWeight: 800, fontFamily: DISPLAY, color: ACCENT, start: 0.8, textAnimation: { in: 'pop', unit: 'word', stagger: 0.1, duration: 0.3 } },
          { type: 'text', x: 0.5, y: 0.74, width: 0.9, height: 0.06, text: 'Studio Recorder · sin registro · sin instalar', fontSize: 28, fontWeight: 600, fontFamily: DISPLAY, color: '#94a3b8', start: 1.2, textAnimation: { in: 'rise', unit: 'word', stagger: 0.06, duration: 0.3 } },
        ],
      });
      sfx.ding.push(start + 0.85);
      sfx.whoosh.push(start);
    }
  }

  // 2. Captions from the script (brand names written right), sound effects and a light finish.
  await call(page, 'add_captions', {
    captions: SEGMENTS.flatMap((segment, index) => (segment.say ? captionsFor(segment.show ?? segment.say, times[index].start + 0.2, times[index].end - 0.15) : [])),
  });
  for (const [sound, list] of Object.entries(sfx)) {
    if (list.length) {
      await call(page, 'add_sfx', { sound, times: list.map((time) => Math.round(time * 100) / 100), ...(sound === 'whoosh' ? { volume: 0.25 } : sound === 'click' ? { volume: 0.5 } : {}) });
    }
  }
  const voices = ((await call(page, 'get_project')).data as { clips: Array<{ id: string; track: string }> }).clips.filter((clip) => clip.track === 'audio-3');
  expect(voices.length).toBe(SEGMENTS.filter((segment) => segment.say).length);
  for (const clip of voices) {
    await call(page, 'normalize_audio', { clipId: clip.id, target: '-14' });
  }
  await call(page, 'add_adjustment_layer', { name: 'Acabado', start: 0, duration: total, color: { vignette: 0.18, contrast: 0.05 } });

  // 3. Frames to check, poster and export.
  const checks = Number(process.env.TUTORIAL_CHECKS ?? 0);
  for (let index = 0; index < checks; index += 1) {
    const time = (total * (index + 0.5)) / checks;
    const frame = await call(page, 'get_frame', { time, maxWidth: 960 });
    writeFileSync(join(SHOTS, `frame-${String(index).padStart(2, '0')}.jpg`), Buffer.from(frame.image!.split(',')[1], 'base64'));
  }
  const slug = process.env.TUTORIAL_SLUG ?? 'demo-tutorial-ia';
  const poster = await call(page, 'get_frame', { time: times[3].start + 1.6, maxWidth: 1280 });
  writeFileSync(join(OUT, `${slug}.jpg`), Buffer.from(poster.image!.split(',')[1], 'base64'));
  if (process.env.TUTORIAL_NO_EXPORT) {
    return;
  }
  const download = page.waitForEvent('download', { timeout: 900_000 });
  await call(page, 'export_video', { format: 'mp4', resolution: 1080, fps: 30 });
  await (await download).saveAs(join(OUT, `${slug}.mp4`));
  console.log(`${slug}: ${total.toFixed(1)} s`);
});
