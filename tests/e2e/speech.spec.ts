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

test('voice-over from text: a Piper voice speaks in the browser and Whisper understands it', async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  const hosts = new Set<string>();
  page.on('request', (request) => hosts.add(new URL(request.url()).hostname));
  page.on('console', (message) => {
    if (message.type() === 'error') console.log('console:', message.text());
  });
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));

  // From the Audio panel.
  await page.getByRole('button', { name: 'Audio', exact: true }).click();
  const script = 'En mil ochocientos ochenta y tres, un volcán pintó de rojo el cielo de todo el mundo. Nadie entendía por qué los atardeceres duraban horas.';
  await page.getByLabel('Texto para la voz').fill(script);
  const started = Date.now();
  await page.getByRole('button', { name: 'Generar voz en el playhead' }).click();
  await expect(page.getByText(/Voz agregada \(/)).toBeVisible({ timeout: 600_000 });
  console.log(`Voice generated in ${((Date.now() - started) / 1000).toFixed(1)} s (includes the first download).`);

  const state = (await page.evaluate(() => window.studioRecorder!.getState())) as { clips: Array<{ id: string; kind: string; track: string; end: number; start: number }> };
  const voice = state.clips.find((clip) => clip.kind === 'audio')!;
  console.log('Voice clip:', JSON.stringify(voice));
  expect(voice.end - voice.start).toBeGreaterThan(5);

  // Again from the agent: cached voice, faster.
  const again = Date.now();
  const second = await page.evaluate(() => window.studioRecorder!.call('add_voiceover', { text: 'Hoy sabemos que fue el ruido más fuerte de la historia.', start: 20, speed: 1.1 }));
  expect(second.ok, second.message).toBe(true);
  console.log(`Second voice-over in ${((Date.now() - again) / 1000).toFixed(1)} s.`);

  const transcribed = await page.evaluate((clipId) => window.studioRecorder!.call('transcribe', { clipId, language: 'spanish', quality: 'fast' }), voice.id);
  expect(transcribed.ok, transcribed.message).toBe(true);
  const transcript = (await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}))).data as { text: string };
  console.log('Whisper heard:', transcript.text);
  const heard = transcript.text.toLowerCase();
  for (const word of ['volcán', 'rojo', 'cielo', 'mundo', 'atardeceres', 'horas']) {
    expect(heard, word).toContain(word);
  }

  const external = [...hosts].filter((host) => host !== '127.0.0.1' && host !== 'localhost' && host !== '');
  console.log('External hosts:', external.join(', '));
  external.forEach((host) => expect(host).toMatch(/(^|\.)(huggingface\.co|hf\.co|xethub\.hf\.co)$/));
  await page.screenshot({ path: testInfo.outputPath('voiceover-panel.png') });
});
