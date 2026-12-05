import { expect, test, type Page } from '@playwright/test';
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
