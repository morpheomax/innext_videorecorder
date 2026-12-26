import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * Local Whisper transcription, auto captions and edit by text with real speech.
 * Opt-in: downloads the speech model (~80 MB) from Hugging Face and needs macOS `say`.
 * Run with SPEECH_E2E=1 npx playwright test speech.
 */
test.skip(!process.env.SPEECH_E2E, 'Set SPEECH_E2E=1 to run (downloads the speech model).');

test('transcribes speech locally, makes auto captions and removes words by text', async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  const wav = testInfo.outputPath('voz.wav');
  execFileSync('say', ['-v', 'Eddy (Español (México))', '-o', wav, '--data-format=LEI16@22050', 'Hola a todos. Eh, bienvenidos al canal. Hoy vamos a probar los subtítulos automáticos del editor.']);
  expect(existsSync(wav)).toBe(true);

  // Only the speech model comes from outside (Hugging Face); audio and the runtime stay local.
  const hosts = new Set<string>();
  page.on('request', (request) => hosts.add(new URL(request.url()).hostname));
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(wav);
  await expect(page.getByText(/1 archivo cargado/)).toBeVisible({ timeout: 15_000 });

  const transcribed = await page.evaluate(() => window.studioRecorder!.call('transcribe', { language: 'spanish', quality: 'fast' }));
  expect(transcribed.ok, transcribed.message).toBe(true);
  const transcript = (await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}))).data as { text: string; words: Array<{ text: string; start: number; end: number; filler?: boolean }> };
  console.log('Transcript:', transcript.text);
  expect(transcript.text.toLowerCase()).toMatch(/bienvenidos/);
  expect(transcript.text.toLowerCase()).toMatch(/subt[ií]tulos/);

  const captions = await page.evaluate(() => window.studioRecorder!.call('auto_captions', { look: 'karaoke' }));
  expect(captions.ok, captions.message).toBe(true);
  const firstWord = transcript.words[0];
  const frame = await page.evaluate((at) => window.studioRecorder!.call('get_frame', { time: at, maxWidth: 960 }), firstWord.start + 0.2);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(testInfo.outputPath('captions.jpg'), Buffer.from(frame.image!.split(',')[1], 'base64'));

  // Edit by text in the panel: remove a word and see the transcript shrink.
  await page.getByRole('button', { name: 'Transcripcion', exact: true }).click();
  const before = transcript.words.length;
  const target = transcript.words.find((word) => /canal/i.test(word.text)) ?? transcript.words[1];
  await page.getByRole('button', { name: target.text, exact: true }).first().click();
  await page.getByRole('button', { name: /^Quitar seleccion/ }).click();
  const after = (await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}))).data as { words: unknown[] };
  expect(after.words.length).toBe(before - 1);
  await page.screenshot({ path: testInfo.outputPath('transcript-panel.png') });
  const external = [...hosts].filter((host) => host !== '127.0.0.1' && host !== 'localhost' && host !== '');
  console.log('External hosts:', external.join(', '));
  external.forEach((host) => expect(host).toMatch(/(^|\.)(huggingface\.co|hf\.co)$/));
});
