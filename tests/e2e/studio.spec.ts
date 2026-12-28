import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

async function recordClip(page: Page, seconds: number) {
  await page.goto('/studio/');
  // Grabar with no screen chosen opens the picker and starts right after.
  await page.getByRole('button', { name: 'Grabar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Detener', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(seconds * 1000);
  await page.getByRole('button', { name: 'Detener', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Editar', exact: true }).first()).toBeVisible({ timeout: 15_000 });
}

async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Editar', exact: true }).first().click();
  await expect(page.locator('button[aria-label="Recortar inicio"]').first()).toBeVisible({ timeout: 15_000 });
}

test('records and keeps the recording in the local library', async ({ page }) => {
  await recordClip(page, 3);
  await page.getByRole('button', { name: /^Biblioteca/ }).click();
  await expect(page.getByText('Biblioteca local')).toBeVisible();
  await expect(page.getByText(/studio-recorder-.*\.(webm|mp4)/).first()).toBeVisible();
});

test('edits with title, subtitles and exports an MP4', async ({ page }, testInfo) => {
  await recordClip(page, 4);
  await openEditor(page);

  await page.getByRole('button', { name: 'Texto', exact: true }).click();
  await page.getByRole('button', { name: /^Titulo/ }).click();
  await expect(page.getByRole('button', { name: 'Agregar keyframe de Posicion X' })).toBeVisible();

  const srt = testInfo.outputPath('subs.srt');
  writeFileSync(srt, '1\n00:00:00,500 --> 00:00:02,000\nHola\n\n2\n00:00:02,200 --> 00:00:03,500\nChao\n');
  await page.getByRole('button', { name: 'Subtitulos', exact: true }).click();
  await page.locator('input[type=file][accept*=".srt"]').setInputFiles(srt);
  await expect(page.getByText('2 subtitulos', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'MP4' }).click();
  await dialog.getByRole('radio', { name: '720p' }).click();
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await dialog.getByRole('button', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.mp4$/);
  await expect(dialog.getByText(/listo en/)).toBeVisible();
});

test('round-trips a project through a .srproj file', async ({ page }, testInfo) => {
  await recordClip(page, 3);
  await openEditor(page);
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar .srproj' }).click();
  const archive = testInfo.outputPath('project.srproj');
  await (await download).saveAs(archive);

  await page.reload();
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await page.locator('input[type=file][accept*=".srproj"]').setInputFiles(archive);
  await expect(page.locator('button[aria-label="Recortar inicio"]')).toHaveCount(1, { timeout: 15_000 });
});

test('overlapping clips on one track creates a transition, frame nudges and export', async ({ page }) => {
  await recordClip(page, 4);
  await openEditor(page);

  // Split at 2s: two clips that share the recording, with spare media on both sides of the cut.
  const timeInput = page.locator('#timeline-time-input');
  await timeInput.fill('2');
  await timeInput.press('Enter');
  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  await page.keyboard.press('s');
  await expect(clipsOnTimeline).toHaveCount(2);

  // The second piece is selected: move it 0.5 s earlier by typing its start time -> overlap.
  const startField = page.getByLabel('Inicio', { exact: true });
  await expect(startField).toHaveValue('00:00:02:00');
  await startField.fill('00:00:01:15');
  await startField.press('Enter');
  await expect(page.getByRole('button', { name: /^Transicion / })).toBeVisible();
  await expect(startField).toHaveValue('00:00:01:15');

  // One frame later with Alt + Right.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Alt+ArrowRight');
  await expect(startField).toHaveValue('00:00:01:16');

  // Change the transition type from the block menu.
  await page.getByRole('button', { name: /^Transicion / }).dblclick();
  await page.getByRole('menuitemradio', { name: 'Deslizar a la izquierda' }).click();
  await expect(page.getByRole('button', { name: 'Transicion Empujar ←' })).toBeVisible();

  // Undo restores the previous type.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByRole('button', { name: 'Transicion Disolver' })).toBeVisible();

  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: '720p' }).click();
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await dialog.getByRole('button', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  // Optional: keep the export to inspect frames (E2E_SAVE_DIR=/some/dir).
  if (process.env.E2E_SAVE_DIR) {
    await file.saveAs(`${process.env.E2E_SAVE_DIR}/${file.suggestedFilename()}`);
  }
});

test('precision tools: blade, rectangle selection, markers, in/out extract and J/K/L', async ({ page }) => {
  await recordClip(page, 4);
  await openEditor(page);

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  const blur = () => page.locator('body').click({ position: { x: 5, y: 5 } });
  const totalFrames = async () => {
    const text = (await page.getByTestId('transport-timecode').textContent()) ?? '';
    const [, hh, mm, ss, ff] = /\/\s*(\d+):(\d+):(\d+):(\d+)/.exec(text) ?? [];
    return ((Number(hh) * 60 + Number(mm)) * 60 + Number(ss)) * 30 + Number(ff);
  };

  // Blade (C): click in the middle of the clip cuts it there.
  await blur();
  await page.keyboard.press('c');
  await expect(page.getByRole('radio', { name: 'Herramienta cuchilla' })).toHaveAttribute('aria-checked', 'true');
  const box = (await clipsOnTimeline.first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(clipsOnTimeline).toHaveCount(2);

  // Roll (B): dragging the cut makes the left piece longer and the right one shorter.
  await page.keyboard.press('b');
  const widths = () => clipsOnTimeline.evaluateAll((elements) => elements.map((element) => Math.round(element.getBoundingClientRect().width)));
  const [leftBefore, rightBefore] = await widths();
  const handle = (await clipsOnTimeline.first().locator('button[aria-label="Recortar final"]').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 40, handle.y + handle.height / 2, { steps: 5 });
  await page.mouse.up();
  const [leftAfter, rightAfter] = await widths();
  expect(leftAfter).toBeGreaterThan(leftBefore + 20);
  expect(rightAfter).toBeLessThan(rightBefore - 20);
  expect(Math.abs(leftAfter + rightAfter - leftBefore - rightBefore)).toBeLessThanOrEqual(2);

  // Back to select (V) and drag a rectangle from the empty lane over both clips.
  await page.keyboard.press('v');
  const pieces = await clipsOnTimeline.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
  const rightmost = Math.max(...pieces.map((rect) => rect.right));
  const y = pieces[0].top + pieces[0].height / 2;
  await page.mouse.move(rightmost + 60, y);
  await page.mouse.down();
  await page.mouse.move(rightmost - 20, y + 4, { steps: 4 });
  await page.mouse.move(pieces[0].left + 10, y + 6, { steps: 6 });
  await expect(page.getByTestId('marquee')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('2 seleccionados')).toBeVisible();

  // Marker at the playhead (M).
  await page.keyboard.press('m');
  await expect(page.getByRole('button', { name: 'Marcador Marcador 1' })).toBeVisible();

  // In at 1 s, out at 2 s, extract (') closes the gap: one second shorter.
  const before = await totalFrames();
  const timeInput = page.locator('#timeline-time-input');
  await timeInput.fill('1');
  await timeInput.press('Enter');
  await blur();
  await page.keyboard.press('i');
  await timeInput.fill('2');
  await timeInput.press('Enter');
  await blur();
  await page.keyboard.press('o');
  await expect(page.getByTestId('timeline-range')).toBeVisible();
  await page.keyboard.press("'");
  await expect.poll(totalFrames).toBe(before - 30);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(totalFrames).toBe(before);

  // Shuttle: L twice plays at 2x, K stops.
  await page.keyboard.press('Home');
  await page.keyboard.press('l');
  await page.keyboard.press('l');
  await expect(page.getByTestId('shuttle-rate')).toHaveText('2x ▶');
  await page.keyboard.press('k');
  await expect(page.getByTestId('shuttle-rate')).toHaveCount(0);
});

test('animation: presets, curve editor, draggable keyframes, mask and export', async ({ page }) => {
  await recordClip(page, 3);
  await openEditor(page);

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();

  // Entrance preset: keyframes appear on the clip.
  await page.locator('summary', { hasText: 'Animacion' }).click();
  await page.getByRole('button', { name: 'Desde la izquierda' }).click();
  await expect(page.getByRole('button', { name: 'Keyframe en 0.00 s', exact: true })).toBeVisible();
  const second = page.getByRole('button', { name: 'Keyframe en 0.60 s', exact: true });
  await expect(second).toBeVisible();

  // Curve editor: overshoot curve on the first segment.
  await page.locator('summary', { hasText: 'Curvas' }).click();
  await expect(page.getByTestId('graph-editor')).toBeVisible();
  await page.getByRole('img', { name: /^Curva de / }).getByRole('button').first().click();
  await page.getByTestId('graph-editor').getByRole('button', { name: 'Rebote', exact: true }).click();
  await expect(page.getByText('cubic-bezier(0.34, 1.56, 0.64, 1)')).toBeVisible();

  // Drag the second keyframe later on the timeline.
  const box = (await second.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 42, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Keyframe en 0.60 s', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Keyframe en 1\.(0|1)\d s$/ })).toBeVisible();

  // Undo puts it back.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByRole('button', { name: 'Keyframe en 0.60 s', exact: true })).toBeVisible();

  // Elliptical mask and motion blur, then export.
  await clipsOnTimeline.first().click();
  await page.locator('summary', { hasText: 'Mascara' }).click();
  await page.getByLabel('Forma de la mascara').selectOption('ellipse');
  await expect(page.getByText('Suavizado del borde')).toBeVisible();
  await page.getByLabel('Desenfoque de movimiento').check();

  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: '720p' }).click();
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await dialog.getByRole('button', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  if (process.env.E2E_SAVE_DIR) {
    await file.saveAs(`${process.env.E2E_SAVE_DIR}/anim-${file.suggestedFilename()}`);
  }
});

test('effects: stack, LUT import, curves, adjustment layer, blend mode and export', async ({ page }, testInfo) => {
  await recordClip(page, 3);
  await openEditor(page);

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();

  // Quick add from the sidebar, then tune it in the inspector.
  await page.getByRole('button', { name: 'Efectos', exact: true }).click();
  await page.getByRole('button', { name: '+ Glitch', exact: true }).click();
  const stack = page.getByTestId('effects-stack');
  await expect(stack.getByRole('group', { name: 'Efecto Glitch' })).toBeVisible();
  await stack.getByRole('slider', { name: 'Glitch: Intensidad', exact: true }).fill('0.8');

  // Add then remove an effect; undo brings it back.
  await stack.getByLabel('Agregar efecto').selectOption('grain');
  await expect(stack.getByRole('group', { name: 'Efecto Grano de pelicula' })).toBeVisible();
  await stack.getByRole('button', { name: 'Quitar Grano de pelicula' }).click();
  await expect(stack.getByRole('group', { name: 'Efecto Grano de pelicula' })).toHaveCount(0);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await clipsOnTimeline.first().click();
  await expect(page.getByTestId('effects-stack').getByRole('group', { name: 'Efecto Grano de pelicula' })).toBeVisible();

  await page.getByLabel('Modo de fusion').selectOption('screen');
  await expect(page.getByLabel('Modo de fusion')).toHaveValue('screen');

  // Adjustment layer over the clip: an inverting LUT, a curve and pixelation.
  await page.getByRole('button', { name: 'Agregar capa de ajuste' }).click();
  await expect(clipsOnTimeline.filter({ hasText: 'Ajuste' })).toHaveCount(1);
  // Only the new layer is selected (Delete must not take the video clip with it).
  await expect(page.getByText(/\d+ seleccionados/)).toHaveCount(0);
  await page.keyboard.press('Home');
  const adjustment = page.getByTestId('effects-stack');
  await adjustment.getByLabel('Agregar efecto').selectOption('lut');
  const rows = ['TITLE "Invert"', 'LUT_3D_SIZE 2'];
  for (let b = 0; b < 2; b += 1) for (let g = 0; g < 2; g += 1) for (let r = 0; r < 2; r += 1) rows.push(`${1 - r} ${1 - g} ${1 - b}`);
  const lutPath = testInfo.outputPath('invert.cube');
  writeFileSync(lutPath, rows.join('\n'));
  await adjustment.getByLabel('Archivo LUT .cube').setInputFiles(lutPath);
  await expect(adjustment.getByText('Invert · 2³')).toBeVisible();

  await adjustment.getByLabel('Agregar efecto').selectOption('curves');
  const midtone = adjustment.getByRole('button', { name: 'Medios Maestro' });
  await midtone.scrollIntoViewIfNeeded();
  const point = (await midtone.boundingBox())!;
  await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
  await page.mouse.down();
  await page.mouse.move(point.x + point.width / 2, point.y - 25, { steps: 5 });
  await page.mouse.up();
  await expect(adjustment.getByRole('group', { name: 'Efecto Curvas RGB' })).toBeVisible();

  await adjustment.getByLabel('Agregar efecto').selectOption('pixelate');
  await adjustment.getByRole('slider', { name: 'Pixelado: Tamano del bloque', exact: true }).fill('40');
  await adjustment.getByRole('button', { name: 'Subir Pixelado' }).click();
  await expect(adjustment.getByRole('group').nth(1)).toHaveAttribute('aria-label', 'Efecto Pixelado');

  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: '720p' }).click();
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await dialog.getByRole('button', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  if (process.env.E2E_SAVE_DIR) {
    await file.saveAs(`${process.env.E2E_SAVE_DIR}/fx-${file.suggestedFilename()}`);
  }
});

test('audio: volume line and keyframes, EQ, compressor, ducking, normalize and export', async ({ page }) => {
  await recordClip(page, 3);
  await openEditor(page);

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  const readout = page.getByTestId('clip-volume-readout');
  await expect(readout).toHaveText('100%');

  // Drag the volume line down.
  const line = clipsOnTimeline.first().locator('[data-volume-line]');
  const box = (await line.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.6, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y + box.height / 4, { steps: 5 });
  await page.mouse.up();
  await expect(readout).toHaveText(/^(4\d|5\d)%$/);

  // Undo restores it.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await clipsOnTimeline.first().click();
  await expect(readout).toHaveText('100%');

  // Alt + click adds a volume keyframe (and pins both ends).
  await page.keyboard.down('Alt');
  await page.mouse.move(box.x + box.width * 0.5, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, y + box.height / 4, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(page.getByRole('button', { name: /^Keyframe de volumen/ })).toHaveCount(3);
  await expect(page.getByRole('button', { name: /^Keyframe de volumen (4\d|5\d)% en/ })).toHaveCount(1);

  // Processing in the inspector.
  await page.locator('summary', { hasText: 'Ecualizador y dinamica' }).click();
  await page.getByLabel('Compresor').check();
  await expect(page.getByText('Proporcion')).toBeVisible();
  await page.getByLabel('Ducking').check();
  await expect(page.getByText('Cuanto baja')).toBeVisible();
  await page.getByLabel('Curva de los fundidos').selectOption('smooth');

  // Track-level ducking from the track volume control.
  await page.getByRole('button', { name: /^100%$/ }).first().click();
  await page.getByRole('checkbox', { name: /^Ducking automatico de / }).first().check();
  await expect(page.getByRole('button', { name: '100% ↓' }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox', { name: /^Ducking automatico de / })).toHaveCount(0);
  await page.getByLabel('Objetivo de normalizacion').selectOption('-16');
  await page.getByRole('button', { name: 'Normalizar', exact: true }).click();
  await expect(page.getByText(/Normalizado: ganancia .* dB \(medido -?\d+\.\d LUFS\)/)).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: '720p' }).click();
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await dialog.getByRole('button', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  if (process.env.E2E_SAVE_DIR) {
    await file.saveAs(`${process.env.E2E_SAVE_DIR}/audio-${file.suggestedFilename()}`);
  }
});

test('a .srproj keeps effects, blend mode, adjustment layers and audio settings', async ({ page }, testInfo) => {
  await recordClip(page, 3);
  await openEditor(page);

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  await page.locator('summary').filter({ hasText: /^Efectos/ }).click();
  await page.getByTestId('effects-stack').getByLabel('Agregar efecto').selectOption('pixelate');
  await page.getByLabel('Modo de fusion').selectOption('multiply');
  await page.locator('summary', { hasText: 'Ecualizador y dinamica' }).click();
  await page.getByLabel('Ducking').check();
  await page.getByRole('button', { name: 'Efectos', exact: true }).click();
  await page.getByRole('button', { name: 'Agregar capa de ajuste' }).click();
  await expect(clipsOnTimeline).toHaveCount(2);

  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar .srproj' }).click();
  const archive = testInfo.outputPath('effects.srproj');
  await (await download).saveAs(archive);

  await page.reload();
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await page.locator('input[type=file][accept*=".srproj"]').setInputFiles(archive);
  await expect(clipsOnTimeline).toHaveCount(2, { timeout: 15_000 });
  await expect(clipsOnTimeline.filter({ hasText: 'Ajuste' })).toHaveCount(1);

  await clipsOnTimeline.filter({ hasNotText: 'Ajuste' }).first().click();
  await expect(page.getByTestId('effects-stack').getByRole('group', { name: 'Efecto Pixelado' })).toBeVisible();
  await expect(page.getByLabel('Modo de fusion')).toHaveValue('multiply');
  await page.locator('summary', { hasText: 'Ecualizador y dinamica' }).click();
  await expect(page.getByLabel('Ducking')).toBeChecked();
});

test('help page explains the tool and lists the shortcuts', async ({ page }) => {
  await page.goto('/ayuda/');
  await expect(page.getByRole('heading', { name: 'Cómo usar Studio Recorder' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Atajos de teclado' })).toBeVisible();
  await expect(page.getByText('Atras / pausa / adelante (x1, x2, x4)')).toBeVisible();
  await expect(page.getByText('Empezar o detener la grabacion')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Transiciones', exact: true })).toBeVisible();
});

test('site is ready for search engines and AI assistants', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Graba tu pantalla y cámara');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/$/);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /og-image\.png$/);
  const schema = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
  const types = schema['@graph'].map((node: { '@type': string }) => node['@type']);
  expect(types).toEqual(expect.arrayContaining(['WebSite', 'WebApplication', 'FAQPage', 'HowTo']));
  for (const path of ['/robots.txt', '/llms.txt', '/sitemap-index.xml', '/og-image.png', '/site.webmanifest', '/apple-touch-icon.png']) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: ');
  expect(await (await request.get('/llms.txt')).text()).toContain('## Preguntas frecuentes');
});

test('buttons show a tooltip on hover and ? opens the shortcuts', async ({ page }) => {
  await page.goto('/studio/');
  const help = page.getByRole('button', { name: 'Atajos de teclado' });
  await help.hover();
  await expect(page.getByTestId('app-tooltip')).toHaveText('Atajos de teclado y ayuda (?)');
  await page.mouse.move(5, 400);
  await expect(page.getByTestId('app-tooltip')).toHaveCount(0);
  // The title comes back after the tooltip hides, so it keeps working.
  await expect(help).toHaveAttribute('title', 'Atajos de teclado y ayuda (?)');

  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Atajos del estudio' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Atajos del estudio' })).toHaveCount(0);

  await recordClip(page, 2);
  await openEditor(page);
  await page.getByRole('button', { name: 'Agregar marcador' }).hover();
  await expect(page.getByTestId('app-tooltip')).toContainText('Agregar marcador en el playhead (M)');
  await page.getByRole('button', { name: 'Atajos de teclado' }).click();
  const dialog = page.getByRole('dialog', { name: 'Atajos del editor' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Rodar corte')).toBeVisible();
  await dialog.getByRole('button', { name: 'Entendido' }).click();
  await expect(dialog).toHaveCount(0);
});

test('effects without WebGL2 run on the CPU, and effect params animate with keyframes', async ({ page }) => {
  // Simulate a browser without WebGL2 (both canvas kinds).
  await page.addInitScript(() => {
    for (const proto of [HTMLCanvasElement.prototype, OffscreenCanvas.prototype] as Array<{ getContext: (...args: unknown[]) => unknown }>) {
      const original = proto.getContext;
      proto.getContext = function (this: unknown, type: unknown, ...rest: unknown[]) {
        return type === 'webgl2' ? null : original.call(this, type, ...rest);
      };
    }
  });
  await recordClip(page, 3);
  await openEditor(page);

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  await page.locator('summary').filter({ hasText: /^Efectos/ }).click();
  const stack = page.getByTestId('effects-stack');
  await stack.getByLabel('Agregar efecto').selectOption('pixelate');
  await expect(stack.getByText(/se calculan con el procesador/)).toBeVisible();

  // Key the block size at 0 s, then a bigger size later: two keys on the clip.
  await page.keyboard.press('Home');
  await stack.getByRole('button', { name: 'Agregar keyframe de Pixelado: Tamano del bloque' }).click();
  await expect(page.getByRole('button', { name: 'Keyframe en 0.00 s', exact: true })).toBeVisible();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press('Shift+ArrowRight');
  }
  await clipsOnTimeline.first().click({ position: { x: 4, y: 4 } });
  await page.getByTestId('effects-stack').getByRole('slider', { name: 'Pixelado: Tamano del bloque', exact: true }).fill('60');
  await expect(page.getByRole('button', { name: 'Keyframe en 2.00 s', exact: true })).toBeVisible();
  await expect(page.getByTestId('effects-stack').getByRole('button', { name: 'Quitar keyframe de Pixelado: Tamano del bloque' })).toBeVisible();

  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: '720p' }).click();
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await dialog.getByRole('button', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  if (process.env.E2E_SAVE_DIR) {
    await file.saveAs(`${process.env.E2E_SAVE_DIR}/cpu-${file.suggestedFilename()}`);
  }
});

/** Short mono 16-bit WAV with a 440 Hz tone. */
function toneWav(seconds: number) {
  const rate = 16000;
  const samples = Math.round(seconds * rate);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * index) / rate) * 8000), 44 + index * 2);
  }
  return buffer;
}

test('media pool keeps unused media in saved projects and .srproj files', async ({ page }, testInfo) => {
  await recordClip(page, 3);
  await openEditor(page);

  // Import an audio file, then remove its clip: it stays in the pool.
  const wavPath = testInfo.outputPath('tono.wav');
  writeFileSync(wavPath, toneWav(2));
  await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(wavPath);
  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await expect(clipsOnTimeline).toHaveCount(2, { timeout: 15_000 });
  await clipsOnTimeline.filter({ hasText: 'tono' }).click();
  await page.keyboard.press('Delete');
  await expect(clipsOnTimeline).toHaveCount(1);
  await page.getByRole('button', { name: 'Medios', exact: true }).click();
  await expect(page.getByRole('button', { name: /^tono.*, 0 usos en la timeline$/ })).toBeVisible();

  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar .srproj' }).click();
  const archive = testInfo.outputPath('pool.srproj');
  await (await download).saveAs(archive);

  await page.reload();
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await page.locator('input[type=file][accept*=".srproj"]').setInputFiles(archive);
  await expect(clipsOnTimeline).toHaveCount(1, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Medios', exact: true }).click();
  await expect(page.getByRole('button', { name: /^tono.*, 0 usos en la timeline$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /, 1 usos en la timeline$/ })).toHaveCount(1);
});

test('an AI agent edits through window.studioRecorder and the script panel', async ({ page }) => {
  await recordClip(page, 4);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));

  const project = await page.evaluate(() => window.studioRecorder!.call('get_project'));
  expect(project.ok).toBe(true);
  const data = project.data as { clips: Array<{ id: string; kind: string; duration: number }>; media: Array<{ id: string }> };
  const video = data.clips.find((clip) => clip.kind === 'video')!;
  expect(video.duration).toBeGreaterThan(2);
  expect(data.media.length).toBeGreaterThan(0);

  const steps = await page.evaluate(async (clipId) => {
    const api = window.studioRecorder!;
    return [
      await api.call('add_text', { text: 'Hecho por IA', start: 0, duration: 2, template: 'title' }),
      await api.call('split_clip', { clipId, time: 1.5 }),
      await api.call('add_effect', { clipId, type: 'grain' }),
      await api.call('update_clip', { clipId, set: { fadeIn: 0.5 } }),
      await api.call('add_marker', { time: 1, label: 'Inicio' }),
      await api.call('split_clip', { clipId: 'no-existe', time: 1 }),
    ];
  }, video.id);
  expect(steps.slice(0, 5).map((step) => step.ok)).toEqual([true, true, true, true, true]);
  expect(steps[5]).toMatchObject({ ok: false });
  expect(steps[5].message).toMatch(/No clip/);

  // The edits are real: the text is on the timeline and undo reverts the last one.
  await expect(page.getByText('Hecho por IA').first()).toBeVisible();
  const before = await page.evaluate(() => window.studioRecorder!.getState()!.markers.length);
  await page.evaluate(() => window.studioRecorder!.call('undo'));
  expect(await page.evaluate(() => window.studioRecorder!.getState()!.markers.length)).toBe(before - 1);

  const frame = await page.evaluate(() => window.studioRecorder!.call('get_frame', { time: 0.5, maxWidth: 320 }));
  expect(frame.image).toMatch(/^data:image\/jpeg;base64,/);

  // A chat assistant's answer (with prose around the JSON), pasted in the IA panel, reviewed step by step.
  await page.getByRole('button', { name: 'IA', exact: true }).click();
  await page.getByRole('radio', { name: 'Editar este video' }).click();
  await page
    .getByLabel('Respuesta JSON de la IA')
    .fill('Claro, aqui va:\n```json\n[{"tool":"add_text","args":{"text":"Desde el chat","start":2}},{"tool":"add_text","args":{"text":"Paso descartado","start":3}},{"tool":"add_marker","args":{"time":2.5,"label":"Chat"}}]\n```\nSuerte!');
  await page.getByRole('button', { name: 'Revisar pasos' }).click();
  await page.getByRole('checkbox', { name: /Incluir paso 2/ }).uncheck();
  await page.getByRole('button', { name: 'Ejecutar 2 paso(s)' }).click();
  await expect(page.getByLabel('Resultado del script')).toContainText('2. add_marker');
  const texts = await page.evaluate(() => (window.studioRecorder!.getState()?.clips ?? []).map((clip) => (clip as { text?: string }).text ?? ''));
  expect(texts).toContain('Desde el chat');
  expect(texts).not.toContain('Paso descartado');
  // The optional API mode needs the user's own key before it can run.
  await page.getByRole('radio', { name: 'Tu API key' }).click();
  await expect(page.getByRole('button', { name: 'Editar con Claude' })).toBeDisabled();
  await expect(page.getByText('Desde el chat').first()).toBeVisible();

  const download = page.waitForEvent('download', { timeout: 90_000 });
  const exported = await page.evaluate(() => window.studioRecorder!.call('export_video', { format: 'mp4', resolution: 720 }));
  expect(exported.ok, exported.message).toBe(true);
  expect((await download).suggestedFilename()).toMatch(/\.mp4$/);
});

test('record my voice: the script shows as a teleprompter and the cleaned take lands on A3 Voz at the playhead', async ({ page }) => {
  test.setTimeout(120_000);
  await recordClip(page, 3);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await page.evaluate(() => window.studioRecorder!.call('seek', { time: 1 }));
  await page.getByRole('button', { name: 'Audio', exact: true }).click();
  await page.getByLabel('Texto para la voz').fill('Hola, esta es mi propia voz para el video.');
  await page.getByRole('button', { name: 'Grabar mi voz' }).click();
  const recorder = page.getByTestId('voice-recorder');
  await expect(recorder.getByLabel('Teleprompter')).toContainText('mi propia voz');
  await expect(recorder.getByText(/Empieza en/)).toBeVisible();
  await expect(recorder.getByText(/Grabando/)).toBeVisible({ timeout: 6000 });
  await page.waitForTimeout(2500);
  await recorder.getByRole('button', { name: 'Terminar' }).click();
  await expect(page.getByText(/Tu voz quedo en A3 Voz/)).toBeVisible({ timeout: 60_000 });
  const state = (await page.evaluate(() => window.studioRecorder!.getState())) as { clips: Array<{ kind: string; track: string; start: number; end: number; name?: string }> };
  const voice = state.clips.find((clip) => clip.kind === 'audio' && clip.track === 'audio-3')!;
  expect(voice).toBeTruthy();
  expect(voice.start).toBeCloseTo(1, 1);
  // Chrome's fake microphone beeps; noise reduction keeps only part of it.
  expect(voice.end - voice.start).toBeGreaterThan(0.3);
});

test('a pasted AI answer is checked before it runs, fixed in one click and taken back after a failure', async ({ page }) => {
  await recordClip(page, 3);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const texts = () => page.evaluate(() => (window.studioRecorder!.getState()?.clips ?? []).map((clip) => (clip as { text?: string }).text ?? '').filter(Boolean));
  const before = await texts();

  await page.getByRole('button', { name: 'IA', exact: true }).click();
  await page.getByRole('radio', { name: 'Editar este video' }).click();
  // As chats copy it: Markdown escapes, a key one level too deep, a value in the wrong case, a number out of range.
  const answer = String.raw`\[{"tool":"add\_text","args":{"text":"Titulo IA","start":0.5,"template":"Title","fontSize":900}},{"tool":"add_marker","args":{"time":1,"label":"Uno","colour":"red"}},{"tool":"get_project","args":{}}\]`;
  await page.getByLabel('Respuesta JSON de la IA').fill(answer);
  await page.getByRole('button', { name: 'Revisar pasos' }).click();
  const check = page.getByTestId('script-check');
  await expect(check).toContainText('3 pasos revisados: 1 listos y 2 con errores');
  await expect(check).toContainText('Se arreglaron caracteres');
  await expect(check).toContainText('quitar "colour"');
  await expect(page.getByRole('button', { name: /^Ejecutar \d+ paso/ })).toBeDisabled();
  expect(await texts()).toEqual(before);

  await page.getByRole('button', { name: 'Corregir automaticamente' }).click();
  await expect(check).toContainText('2 pasos revisados: todos listos');
  await page.getByRole('button', { name: 'Ejecutar 2 paso(s)' }).click();
  await expect(page.getByLabel('Resultado del script')).toContainText('2. add_marker');
  expect(await texts()).toContain('Titulo IA');

  // A step that fails while running: what ran before it can be taken back in one click.
  await page.getByLabel('Respuesta JSON de la IA').fill('[{"tool":"add_text","args":{"text":"Uno IA","start":1}},{"tool":"add_text","args":{"text":"Dos IA","start":1.5}},{"tool":"split_clip","args":{"clipId":"no-existe","time":1}}]');
  await page.getByRole('button', { name: 'Revisar pasos' }).click();
  await page.getByRole('button', { name: 'Ejecutar 3 paso(s)' }).click();
  await expect(page.getByLabel('Resultado del script')).toContainText('3. split_clip');
  expect(await texts()).toEqual(expect.arrayContaining(['Uno IA', 'Dos IA']));
  await page.getByRole('button', { name: 'Deshacer lo que se alcanzo a hacer' }).click();
  await expect.poll(texts).not.toContain('Uno IA');
  expect(await texts()).not.toContain('Dos IA');
  expect(await texts()).toContain('Titulo IA');
});

test('cameras and microphones are listed, and an unplugged device is reported', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    (window as unknown as { __streams: MediaStream[] }).__streams = [];
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      (window as unknown as { __streams: MediaStream[] }).__streams.push(stream);
      return stream;
    };
  });
  await page.goto('/studio/');
  const camera = page.locator('select').filter({ has: page.locator('option', { hasText: 'Desactivada' }) }).first();
  await expect(camera).toBeVisible();
  // Fake devices have real ids once permission is granted: one camera besides "Desactivada".
  await expect.poll(async () => camera.locator('option').count(), { timeout: 10_000 }).toBeGreaterThan(1);
  const value = await camera.locator('option').nth(1).getAttribute('value');
  expect(value).toBeTruthy();
  await camera.selectOption(value!);
  await page.waitForFunction(() => (window as unknown as { __streams: MediaStream[] }).__streams.some((stream) => stream.getVideoTracks().length > 0));

  // Simulate unplugging the camera: its track ends.
  await page.evaluate(() => {
    const stream = (window as unknown as { __streams: MediaStream[] }).__streams.findLast((entry) => entry.getVideoTracks().length > 0)!;
    const track = stream.getVideoTracks()[0];
    track.stop();
    track.dispatchEvent(new Event('ended'));
  });
  await expect(page.getByText(/camara se desconecto/i).first()).toBeVisible();
  await expect(camera).toHaveValue('');
});

test('analytics load only after consent, and never off the production host', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_BASE_URL), 'Checks the behavior off the production host.');
  const google: string[] = [];
  await page.route('**://www.googletagmanager.com/**', (route) => {
    google.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
  });

  // Local host: no notice and no Google requests.
  await page.goto('/');
  await expect(page.locator('[data-analytics-banner]')).toHaveCount(0);

  // Forced (as on the production host): the notice shows; rejecting loads nothing.
  await page.evaluate(() => localStorage.setItem('sr-analytics-force', '1'));
  await page.reload();
  const banner = page.getByRole('region', { name: 'Aviso de analítica' });
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Rechazar' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(banner).toHaveCount(0);
  expect(google).toEqual([]);
  expect(await page.evaluate(() => ((window as unknown as { dataLayer: unknown[][] }).dataLayer).some((entry) => entry[0] === 'consent' && entry[1] === 'default'))).toBe(true);

  // Changing the choice from the footer and accepting loads GA4 and GTM.
  await page.getByRole('button', { name: 'Preferencias de analítica' }).click();
  await banner.getByRole('button', { name: 'Aceptar' }).click();
  await expect.poll(() => google.length).toBe(2);
  expect(google.some((url) => url.includes('gtag/js?id=G-LGBM8WMVJ6'))).toBe(true);
  expect(google.some((url) => url.includes('gtm.js?id=GTM-PDV9CBT7'))).toBe(true);
  await page.reload();
  await expect(banner).toHaveCount(0);
  await expect.poll(() => google.length).toBe(4);
});

test('the editor preview can play through another audio output', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { __sinks: string[]; __headphones: boolean };
    state.__sinks = [];
    state.__headphones = true;
    const original = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => {
      const devices = await original();
      const extra = state.__headphones ? [{ kind: 'audiooutput', deviceId: 'spk-test', groupId: 'g-test', label: 'Audifonos de prueba', toJSON: () => ({}) } as MediaDeviceInfo] : [];
      return [...devices, ...extra];
    };
    (AudioContext.prototype as unknown as { setSinkId: (id: string) => Promise<void> }).setSinkId = async function (id: string) {
      state.__sinks.push(id);
    };
  });
  await recordClip(page, 2);
  await openEditor(page);
  const output = page.getByLabel('Salida de audio');
  await expect(output).toBeVisible();
  await output.selectOption({ label: 'Audifonos de prueba' });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sinks: string[] }).__sinks.at(-1))).toBe('spk-test');

  // Unplug the headphones: the preview falls back to the system output.
  await page.evaluate(() => {
    (window as unknown as { __headphones: boolean }).__headphones = false;
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
  });
  await expect(page.getByText(/salida de audio elegida se desconecto/i).first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sinks: string[] }).__sinks.at(-1))).toBe('');
});

test('motion graphics: templates panel, kinetic text, agent tools and export', async ({ page }, testInfo) => {
  await recordClip(page, 4);
  await openEditor(page);

  // Panel: hovering a card plays it, clicking adds it at the playhead with its inspector.
  await page.getByRole('button', { name: 'Motion', exact: true }).click();
  const counterCard = page.getByRole('button', { name: /^Contador/ });
  await counterCard.hover();
  await counterCard.click();
  await expect(page.getByText('Plantilla: Contador')).toBeVisible();
  await page.getByRole('button', { name: 'Agregar estructura de reel' }).click();
  await expect(page.getByText(/Estructura de reel agregada/)).toBeVisible();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');

  // Agents build graphics and kinetic text.
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const results = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    // Different overlay tracks: clips overlapping on one track would become a transition.
    const lowerTrack = (await api.call('add_track', { kind: 'overlay' })).data as { trackId: string };
    const lower = await api.call('add_motion', { template: 'lower-third', title: 'Ana Perez', subtitle: 'Fundadora', start: 0, trackId: lowerTrack.trackId });
    const textTrack = (await api.call('add_track', { kind: 'overlay' })).data as { trackId: string };
    const text = await api.call('add_text', { text: 'Esto es texto animado', start: 0, duration: 3.5, trackId: textTrack.trackId, y: 0.15 });
    const textId = (text.data as { clipId: string }).clipId;
    const animated = await api.call('set_text_animation', { clipId: textId, style: 'karaoke' });
    return [lower, text, animated];
  });
  expect(results.map((result) => result.ok), JSON.stringify(results)).toEqual([true, true, true]);

  for (const time of [0.3, 1.2, 2.5]) {
    const frame = await page.evaluate((at) => window.studioRecorder!.call('get_frame', { time: at, maxWidth: 960 }), time);
    expect(frame.image).toMatch(/^data:image\/jpeg;base64,/);
    writeFileSync(testInfo.outputPath(`motion-${time}.jpg`), Buffer.from(frame.image!.split(',')[1], 'base64'));
  }
  await page.screenshot({ path: testInfo.outputPath('motion-editor.png') });

  const download = page.waitForEvent('download', { timeout: 90_000 });
  const exported = await page.evaluate(() => window.studioRecorder!.call('export_video', { format: 'mp4', resolution: 720 }));
  expect(exported.ok, exported.message).toBe(true);
  expect((await download).suggestedFilename()).toMatch(/\.mp4$/);
});

test('speech panels: auto captions box and transcript panel without a transcript', async ({ page }) => {
  await recordClip(page, 2);
  await openEditor(page);
  await page.getByRole('button', { name: 'Subtitulos', exact: true }).click();
  await expect(page.getByText('Subtitulos automaticos', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Palabra por palabra' }).click();
  await expect(page.getByRole('button', { name: 'Generar subtitulos desde la voz' })).toBeVisible();
  await page.getByRole('button', { name: 'Transcripcion', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Transcribir la voz' })).toBeVisible();
  const transcript = await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}));
  expect(transcript.message).toMatch(/transcribe/);
});

test('freeze frame and 4:5 format: still image, later clips moved, agent tool', async ({ page }) => {
  await recordClip(page, 3);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));

  const timeInput = page.locator('#timeline-time-input');
  await timeInput.fill('1');
  await timeInput.press('Enter');
  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  await page.keyboard.press('Shift+F');
  await expect(page.getByText(/Cuadro congelado 2\.0 s/)).toBeVisible({ timeout: 20_000 });

  const clips = () => page.evaluate(() => window.studioRecorder!.getState()!.clips as { id: string; kind: string; start: number; sourceIn?: number }[]);
  let current = await clips();
  expect(current.find((clip) => clip.kind === 'image')?.start).toBeCloseTo(1, 2);
  const videos = current.filter((clip) => clip.kind === 'video').sort((a, b) => a.start - b.start);
  expect(videos).toHaveLength(2);
  expect(videos[1].start).toBeCloseTo(3, 2);
  expect(videos[1].sourceIn).toBeCloseTo(1, 2);

  // The agent tool does the same; undo removes the whole freeze in one step.
  const result = await page.evaluate((clipId) => window.studioRecorder!.call('freeze_frame', { clipId, time: 3.5, seconds: 1 }), videos[1].id);
  expect(result.ok, result.message).toBe(true);
  current = await clips();
  expect(current.filter((clip) => clip.kind === 'image')).toHaveLength(2);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await clips()).filter((clip) => clip.kind === 'image').length).toBe(1);

  // 4:5 project format.
  const set = await page.evaluate(() => window.studioRecorder!.call('set_project', { format: '4:5' }));
  expect(set.ok, set.message).toBe(true);
  await expect.poll(() => page.evaluate(() => window.studioRecorder!.getState()!.format)).toBe('4:5');
});

test('point and ask: selected clip and a region marked on the preview go into the AI instructions', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await recordClip(page, 2);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));

  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  await page.getByRole('button', { name: 'IA', exact: true }).click();
  await page.getByRole('radio', { name: 'Editar este video' }).click();
  const pointer = page.getByRole('group', { name: 'Senalar para la IA' });
  await expect(pointer.getByText(/^Clip: /)).toBeVisible();

  await pointer.getByRole('button', { name: 'Marcar zona en la vista previa' }).click();
  const picker = page.getByTestId('region-picker');
  const box = (await picker.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 5 });
  await page.mouse.up();
  await expect(pointer.getByText('Zona marcada')).toBeVisible();
  await expect(page.getByText('Zona para la IA')).toBeVisible();
  if (process.env.E2E_SAVE_DIR) {
    await page.screenshot({ path: `${process.env.E2E_SAVE_DIR}/point-and-ask.png` });
  }

  await page.locator('#agent-request').fill('Destaca esta zona');
  await page.getByRole('button', { name: 'Copiar instrucciones para otra IA' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('# REQUEST FROM THE USER (do exactly this)\nDestaca esta zona');
  expect(copied).toContain('The user is pointing at');
  expect(copied).toMatch(/Selected clip\(s\): \S+ \(video/);
  expect(copied).toMatch(/x 0\.1\d*\.\.0\.5\d*, y 0\.[12]\d*\.\.0\.[56]\d*/);

  await pointer.getByRole('button', { name: 'Quitar la zona marcada' }).click();
  await expect(page.getByText('Zona para la IA')).toHaveCount(0);
});

test('auto zoom analyses a real recording and adds editable zoom keyframes', async ({ page }) => {
  test.setTimeout(150_000);
  await recordClip(page, 4);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await clipsOnTimeline.first().click();
  await page.getByRole('button', { name: 'Zoom automatico', exact: true }).click();
  // The analysis decodes the video: wait for the zoom keyframes rather than the (short-lived) notice.
  await expect
    .poll(() => page.evaluate(() => ((window.studioRecorder!.getState()!.clips as { kind: string; animated?: string[] }[]).find((clip) => clip.kind === 'video')?.animated ?? []).includes('scale')), { timeout: 90_000 })
    .toBe(true);
  const result = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    const clip = (api.getState()!.clips as { id: string; kind: string }[]).find((entry) => entry.kind === 'video')!;
    return api.call('auto_zoom', { clipId: clip.id, strength: 2 });
  });
  expect(result.ok, result.message).toBe(true);
  console.log(`auto zoom: ${result.message}`);
});

test('3D scene: panel button, agent tools, frames with the world drawn, and export', async ({ page }, testInfo) => {
  await recordClip(page, 2);
  await openEditor(page);

  await page.getByRole('button', { name: 'Motion', exact: true }).click();
  await page.getByRole('button', { name: 'Agregar escena 3D' }).click();
  await expect(page.getByText(/Escena 3D agregada/)).toBeVisible();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');

  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const results = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    const added = await api.call('add_story_scene', { start: 0, duration: 4.5 });
    const clipId = (added.data as { clipId: string }).clipId;
    const updated = await api.call('update_story_scene', { clipId, set: { light: 'golden', shakes: [3.6] } });
    const bad = await api.call('update_story_scene', { clipId: 'nope', set: {} });
    const state = api.getState() as { clips: Array<{ id: string; motion?: { scene3d?: { light: string } } }> };
    return { added: added.ok, updated: updated.ok, bad: bad.ok, light: state.clips.find((clip) => clip.id === clipId)?.motion?.scene3d?.light };
  });
  expect(results).toEqual({ added: true, updated: true, bad: false, light: 'golden' });

  for (const time of [0.2, 1.5, 2.6, 3.42, 4.2]) {
    const frame = await page.evaluate((at) => window.studioRecorder!.call('get_frame', { time: at, maxWidth: 960 }), time);
    expect(frame.image).toMatch(/^data:image\/jpeg;base64,/);
    const bytes = Buffer.from(frame.image!.split(',')[1], 'base64');
    // A drawn world is a detailed picture, not a flat frame.
    expect(bytes.length).toBeGreaterThan(20_000);
    writeFileSync(testInfo.outputPath(`scene3d-${time}.jpg`), bytes);
  }

  const download = page.waitForEvent('download', { timeout: 120_000 });
  const exported = await page.evaluate(() => window.studioRecorder!.call('export_video', { format: 'mp4', resolution: 720 }));
  expect(exported.ok, exported.message).toBe(true);
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.mp4$/);
  await file.saveAs(testInfo.outputPath('scene3d.mp4'));

  // Vertical format: the same scene fills the 9:16 frame.
  const vertical = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    await api.call('set_project', { format: '9:16' });
    // The scene is placed for the new format with a fresh sample (portrait camera).
    await api.call('add_story_scene', { start: 10, duration: 4.5 });
    return api.call('get_frame', { time: 12.6, maxWidth: 720 });
  });
  writeFileSync(testInfo.outputPath('scene3d-vertical.jpg'), Buffer.from(vertical.image!.split(',')[1], 'base64'));

  // One-click restyle: 8-bit and noir.
  for (const style of ['pixel', 'noir']) {
    const frame = await page.evaluate(async (look) => {
      const api = window.studioRecorder!;
      const state = api.getState() as { clips: Array<{ id: string; start: number; motion?: { scene3d?: unknown } }> };
      const clip = state.clips.find((entry) => entry.motion?.scene3d && entry.start === 10)!;
      const result = await api.call('update_story_scene', { clipId: clip.id, set: { style: look } });
      if (!result.ok) throw new Error(result.message);
      return api.call('get_frame', { time: 12.6, maxWidth: 720 });
    }, style);
    writeFileSync(testInfo.outputPath(`scene3d-${style}.jpg`), Buffer.from(frame.image!.split(',')[1], 'base64'));
  }
});

test('timeline export for other editors: FCPXML from the export dialog, EDL and media from the agent tool', async ({ page }, testInfo) => {
  await recordClip(page, 3);
  await openEditor(page);
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await page.evaluate(() => window.studioRecorder!.call('add_text', { text: 'Hola', start: 0.5 }));

  await page.getByRole('button', { name: /^Exportar/ }).first().click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'FCPXML', exact: true }).click();
  const file = testInfo.outputPath('timeline.fcpxml');
  await (await download).saveAs(file);
  const { readFileSync } = await import('node:fs');
  const xml = readFileSync(file, 'utf8');
  expect(xml).toContain('<fcpxml version="1.10">');
  expect(xml).toMatch(/<asset id="r2" name="studio-recorder-[^"]+\.(webm|mp4)"/);
  expect(xml).toContain('<asset-clip ref="r2" lane="1" offset="0s"');
  expect(xml).toContain('<text-style ref="ts1">Hola</text-style>');
  await expect(page.getByText(/FCPXML descargado/)).toBeVisible();
  await page.keyboard.press('Escape');

  const names: string[] = [];
  page.on('download', (event) => names.push(event.suggestedFilename()));
  const result = await page.evaluate(() => window.studioRecorder!.call('export_timeline', { format: 'edl', media: true }));
  expect(result.ok, result.message).toBe(true);
  await expect.poll(() => names.length).toBe(2);
  expect(names[0]).toMatch(/\.edl$/);
  expect(names[1]).toMatch(/^studio-recorder-.*\.(webm|mp4)$/);
});

test('color scopes measure the preview frame', async ({ page }) => {
  await recordClip(page, 2);
  await openEditor(page);
  await page.getByRole('button', { name: 'Efectos', exact: true }).click();
  await page.getByRole('button', { name: 'Scopes de color' }).click();
  const scopes = page.getByTestId('color-scopes');
  await expect(scopes).toBeVisible();
  // The waveform has light pixels drawn from the frame (not just the empty background).
  await expect
    .poll(() =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Forma de onda de luma"]')!;
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        let lit = 0;
        for (let index = 0; index < data.length; index += 4) if (data[index + 1] > 60) lit += 1;
        return lit;
      }),
    )
    .toBeGreaterThan(50);
});

test('video styles: the Motion panel gallery restyles the edit with background and finish', async ({ page }) => {
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await page.evaluate(() => window.studioRecorder!.call('add_motion', { template: 'title-card', title: 'Hola', start: 0, duration: 3 }));
  await page.getByRole('button', { name: 'Motion', exact: true }).click();
  await page.getByRole('button', { name: 'Aplicar estilo Vaporwave' }).click();
  await expect(page.getByText('Estilo aplicado.', { exact: false })).toBeVisible();
  const names = await page.evaluate(() => (window.studioRecorder!.getState()!.clips as { name: string }[]).map((clip) => clip.name));
  expect(names).toEqual(expect.arrayContaining(['Fondo de estilo: Vaporwave', 'Acabado de estilo: Vaporwave']));
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => page.evaluate(() => (window.studioRecorder!.getState()!.clips as { name: string }[]).some((clip) => clip.name.startsWith('Fondo de estilo')))).toBe(false);
});

/** ffmpeg makes test media; FFMPEG_PATH points to one when the PATH copy is missing or broken. */
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

function hasFfmpeg() {
  try {
    execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('preview proxies: a 1440p video gets a 720p copy saved with the media', async ({ page }, testInfo) => {
  test.skip(!hasFfmpeg(), 'needs ffmpeg to make a 1440p test video');
  test.setTimeout(180_000);
  const heavy = testInfo.outputPath('pesado-1440p.mp4');
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=2560x1440:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', heavy]);

  await recordClip(page, 2);
  await openEditor(page);
  await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(heavy);
  const clipsOnTimeline = page.locator('div[aria-roledescription="draggable"]').filter({ has: page.locator('button[aria-label="Recortar inicio"]') });
  await expect(clipsOnTimeline).toHaveCount(2, { timeout: 15_000 });

  const toggle = page.getByTestId('proxy-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // The 1440p clip gets a proxy; the small recording does not need one.
  await expect.poll(async () => page.evaluate(async () => {
    const api = (window as unknown as { studioRecorder: { call: (name: string, args: unknown) => Promise<{ data: { ready: number } }> } }).studioRecorder;
    return (await api.call('set_proxies', { enabled: true })).data.ready;
  }), { timeout: 120_000 }).toBe(1);
  await expect(toggle).toHaveText('Proxy');
  await expect(toggle).toHaveAttribute('title', /1 listo/);

  // The proxy is saved with the media, so a reload does not transcode again.
  const saved = await page.evaluate(async () => {
    const request = indexedDB.open('studio-recorder-db');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const store = 'assets';
    const all = await new Promise<Array<{ id: string; name: string; mimeType: string; backend?: string; extra?: { proxyOf?: string } }>>((resolve) => {
      const get = db.transaction(store, 'readonly').objectStore(store).getAll();
      get.onsuccess = () => resolve(get.result);
    });
    const proxies = all.filter((asset) => asset.extra?.proxyOf);
    const sizes = [];
    for (const proxy of proxies) {
      let blob: Blob;
      if (proxy.backend === 'opfs') {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('media');
        blob = await (await dir.getFileHandle(proxy.id)).getFile();
      } else {
        const chunks = await new Promise<Array<{ blob: Blob }>>((resolve) => {
          const get = db.transaction('asset-chunks', 'readonly').objectStore('asset-chunks').getAll(IDBKeyRange.bound([proxy.id, 0], [proxy.id, Number.MAX_SAFE_INTEGER]));
          get.onsuccess = () => resolve(get.result);
        });
        blob = new Blob(chunks.map((chunk) => chunk.blob), { type: proxy.mimeType });
      }
      const video = document.createElement('video');
      video.src = URL.createObjectURL(blob);
      await new Promise((resolve) => (video.onloadedmetadata = resolve));
      sizes.push({ name: proxy.name, width: video.videoWidth, height: video.videoHeight, seconds: Math.round(video.duration) });
    }
    return sizes;
  });
  expect(saved).toEqual([{ name: 'proxy-pesado-1440p.mp4', width: 1280, height: 720, seconds: 4 }]);

  // Turning proxies off and on keeps the preview drawing.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
});

/** A minimal Lottie animation: one square of `color` (RGB 0..1) that slides right over 1 s. */
function squareLottie(color: [number, number, number]) {
  return JSON.stringify({
    v: '5.7.0',
    fr: 30,
    ip: 0,
    op: 30,
    w: 200,
    h: 200,
    layers: [
      {
        ty: 4,
        ind: 1,
        ip: 0,
        op: 30,
        st: 0,
        ks: {
          o: { a: 0, k: 100 },
          r: { a: 0, k: 0 },
          p: { a: 1, k: [{ t: 0, s: [90, 100, 0], i: { x: [0.5], y: [0.5] }, o: { x: [0.5], y: [0.5] } }, { t: 30, s: [110, 100, 0] }] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [100, 100, 100] },
        },
        shapes: [
          { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [150, 150] }, r: { a: 0, k: 0 } },
          { ty: 'fl', c: { a: 0, k: [...color, 1] }, o: { a: 0, k: 100 } },
        ],
      },
    ],
  });
}

/** Share of pixels of an image (data URL) close to a pure color: red or blue. */
async function colorShare(page: Page, dataUrl: string, channel: 'red' | 'blue') {
  return page.evaluate(
    async ({ dataUrl, channel }) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let hits = 0;
      for (let index = 0; index < data.length; index += 4) {
        const [r, g, b] = [data[index], data[index + 1], data[index + 2]];
        if (channel === 'red' ? r > 170 && g < 90 && b < 90 : b > 170 && r < 90 && g < 110) hits += 1;
      }
      return hits / (data.length / 4);
    },
    { dataUrl, channel },
  );
}

test('animated stickers: a Noto emoji from the gallery and an imported Lottie file draw and export', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  // Google's emoji CDN is replaced by a local animation so the test does not need the network.
  let fetched = '';
  await page.route('**://fonts.gstatic.com/s/e/notoemoji/**', (route) => {
    fetched = route.request().url();
    return route.fulfill({ contentType: 'application/json', body: squareLottie([1, 0, 0]) });
  });
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await page.getByRole('button', { name: 'Motion', exact: true }).click();
  const stickers = page.getByTestId('stickers-panel');
  await stickers.getByLabel('Buscar stickers').fill('fire');
  await stickers.getByRole('button', { name: 'Agregar sticker fire', exact: true }).click();
  await expect(page.getByText('Sticker agregado en el playhead', { exact: false })).toBeVisible();
  expect(fetched).toContain('/1f525/lottie.json');

  // Past its pop-in the red square shows: the sticker is ~28% of the short side and the square 75% of it (~2.5% of a 16:9 frame).
  const frame = await page.evaluate(() => window.studioRecorder!.call('get_frame', { time: 1, maxWidth: 480 }));
  expect(await colorShare(page, frame.image as string, 'red')).toBeGreaterThan(0.018);

  // An imported .json is added as its own clip.
  const lottiePath = testInfo.outputPath('cuadrado-azul.json');
  writeFileSync(lottiePath, squareLottie([0, 0, 1]));
  await stickers.getByLabel('Archivo Lottie .json').setInputFiles(lottiePath);
  await expect(page.getByText('Animacion Lottie agregada', { exact: false })).toBeVisible();
  const state = await page.evaluate(() => (window.studioRecorder!.getState()!.clips as unknown as Array<{ kind: string; name: string }>).filter((clip) => clip.kind === 'motion'));
  expect(state.map((clip) => clip.name)).toEqual(expect.arrayContaining(['Sticker 🔥', 'cuadrado-azul']));
  // get_frame left the playhead at 1 s, so the imported one starts there; at 2 s it is fully in.
  const both = await page.evaluate(() => window.studioRecorder!.call('get_frame', { time: 2, maxWidth: 480 }));
  expect(await colorShare(page, both.image as string, 'blue')).toBeGreaterThan(0.018);

  const credits = await page.evaluate(() => window.studioRecorder!.call('get_credits', {}));
  expect((credits.data as { credits: string[] }).credits).toEqual([expect.stringContaining('Noto')]);

  // The export draws the same frames (it waits for the Lottie player).
  const download = page.waitForEvent('download', { timeout: 90_000 });
  const exported = await page.evaluate(() => window.studioRecorder!.call('export_video', { format: 'mp4', resolution: 720 }));
  expect(exported.ok, exported.message).toBe(true);
  const videoPath = testInfo.outputPath('stickers.mp4');
  await (await download).saveAs(videoPath);
  const { readFileSync } = await import('node:fs');
  const exportedFrame = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const video = document.createElement('video');
    video.muted = true;
    video.src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
    await new Promise((resolve) => (video.onloadeddata = resolve));
    video.currentTime = 2;
    await new Promise((resolve) => (video.onseeked = resolve));
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    return canvas.toDataURL('image/png');
  }, readFileSync(videoPath).toString('base64'));
  expect(await colorShare(page, exportedFrame, 'blue')).toBeGreaterThan(0.018);
});

test('sequences: a 9:16 cut edited apart from the main timeline survives a .srproj round trip', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await recordClip(page, 3);
  await openEditor(page);
  const tabs = page.getByTestId('sequence-tabs');
  await tabs.getByRole('button', { name: '+ Secuencia' }).click();
  await page.getByRole('menuitem', { name: 'Duplicar como 9:16 (Shorts, Reels)' }).click();
  await expect(tabs.getByRole('tab', { selected: true })).toHaveAccessibleName('Principal 9:16');

  // The cut gets its own edit: two clips there, one in the main sequence.
  const clipId = await page.evaluate(() => (window.studioRecorder!.getState()!.clips as unknown as Array<{ id: string }>)[0].id);
  const split = await page.evaluate((id) => window.studioRecorder!.call('split_clip', { clipId: id, time: 1.5 }), clipId);
  expect(split.ok, split.message).toBe(true);
  await expect(page.locator('button[aria-label="Recortar inicio"]')).toHaveCount(2);
  await tabs.getByRole('tab', { name: 'Principal', exact: true }).click();
  await expect(page.locator('button[aria-label="Recortar inicio"]')).toHaveCount(1);
  const state = await page.evaluate(() => window.studioRecorder!.getState() as unknown as { format: string; sequences: Array<{ name: string; format: string; clips: number; active: boolean }> });
  expect(state.format).toBe('16:9');
  expect(state.sequences.map((sequence) => [sequence.format, sequence.clips, sequence.active])).toEqual([['16:9', 1, true], ['9:16', 2, false]]);

  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar .srproj' }).click();
  const archive = testInfo.outputPath('sequences.srproj');
  await (await download).saveAs(archive);

  await page.reload();
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.getByRole('button', { name: 'Proyectos', exact: true }).click();
  await page.locator('input[type=file][accept*=".srproj"]').setInputFiles(archive);
  await expect(page.locator('button[aria-label="Recortar inicio"]')).toHaveCount(1, { timeout: 15_000 });
  const reopened = page.getByTestId('sequence-tabs');
  await expect(reopened.getByRole('tab')).toHaveCount(2);
  await reopened.getByRole('tab', { name: 'Principal 9:16', exact: true }).click();
  await expect(page.locator('button[aria-label="Recortar inicio"]')).toHaveCount(2);
  // The cut's media came back with it: its frame draws.
  const frame = await page.evaluate(() => window.studioRecorder!.call('get_frame', { time: 0.5, maxWidth: 320 }));
  expect(frame.ok, frame.message).toBe(true);
  expect(await page.evaluate(() => window.studioRecorder!.getState()!.format)).toBe('9:16');
});

test('studio quality scenes: a 3D world, premium 2D templates and a varied layout that exports', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const results = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    const steps: Array<[string, Record<string, unknown>]> = [
      ['create_sequence', { from: 'empty', format: '9:16', name: 'Calidad de estudio' }],
      // A world alone plays its sample: people walk, the camera travels, labels show.
      ['add_explainer_scene', { start: 0, duration: 4, scene: { world: 'office' } }],
      ['add_motion', { template: 'stat', start: 4, duration: 3, title: 'Ahorro', value: 80, suffix: ' %', subtitle: 'menos tiempo editando' }],
      ['add_motion', { template: 'timeline', start: 7, duration: 3, title: 'Tu primer año', items: ['Mes 1: Empiezas', 'Mes 12: Listo'] }],
      ['add_motion', { template: 'diagram', start: 10, duration: 3, title: 'Tu video', items: ['Guion', 'Voz', 'Escenas'] }],
      ['apply_video_style', { style: 'futurista' }],
    ];
    const out: Array<{ ok: boolean; message: string }> = [];
    for (const [tool, args] of steps) {
      out.push(await api.call(tool, args));
    }
    return out;
  });
  for (const result of results) {
    expect(result.ok, result.message).toBe(true);
  }
  for (const time of [2, 5.5, 8.5, 11.5]) {
    let frame = await page.evaluate((at) => window.studioRecorder!.call('get_frame', { time: at, maxWidth: 360 }), time);
    // The 3D studio loads three.js on first use.
    for (let i = 0; i < 20 && (!frame.image || frame.image.length < 20_000); i += 1) {
      await page.waitForTimeout(500);
      frame = await page.evaluate((at) => window.studioRecorder!.call('get_frame', { time: at, maxWidth: 360 }), time);
    }
    expect(frame.ok, frame.message).toBe(true);
    expect(frame.image!.length, `frame at ${time}`).toBeGreaterThan(20_000);
  }
  const layout = await page.evaluate(() => window.studioRecorder!.call('check_layout', { fix: true }));
  expect(layout.ok, layout.message).toBe(true);
  expect((layout.data as { issues: Array<{ fixed: boolean }> }).issues.filter((issue) => !issue.fixed)).toEqual([]);
  const download = page.waitForEvent('download', { timeout: 180_000 });
  const exported = await page.evaluate(() => window.studioRecorder!.call('export_video', { format: 'mp4', resolution: 720, start: 0, end: 6 }));
  expect(exported.ok, exported.message).toBe(true);
  expect((await download).suggestedFilename()).toMatch(/\.mp4$/);
  expect(errors).toEqual([]);
});
