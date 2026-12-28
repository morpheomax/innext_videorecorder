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
  const external = [...hosts].filter((host) => host !== '127.0.0.1' && host !== 'localhost' && host !== '' && host !== new URL(test.info().project.use.baseURL!).hostname);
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

  const external = [...hosts].filter((host) => host !== '127.0.0.1' && host !== 'localhost' && host !== '' && host !== new URL(test.info().project.use.baseURL!).hostname);
  console.log('External hosts:', external.join(', '));
  external.forEach((host) => expect(host).toMatch(/(^|\.)(huggingface\.co|hf\.co|xethub\.hf\.co)$/));
  await page.screenshot({ path: testInfo.outputPath('voiceover-panel.png') });
});

test('voice noise reduction cleans a noisy recording so its pauses become silent', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  // A voice with steady background noise (like a fan), mixed here as 16-bit PCM.
  const clean = testInfo.outputPath('voz-limpia.wav');
  execFileSync('say', ['-v', 'Eddy (Español (México))', '-o', clean, '--data-format=LEI16@48000', 'Hola. Este audio tiene ruido de fondo. Vamos a limpiarlo. Ahora debería escucharse mejor.']);
  const { readFileSync, writeFileSync } = await import('node:fs');
  const wav = readFileSync(clean);
  const dataAt = wav.indexOf('data') + 8;
  let seed = 7;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  for (let offset = dataAt; offset + 1 < wav.length; offset += 2) {
    const value = wav.readInt16LE(offset) + Math.round(noise() * 2600);
    wav.writeInt16LE(Math.max(-32768, Math.min(32767, value)), offset);
  }
  const noisy = testInfo.outputPath('voz-ruido.wav');
  writeFileSync(noisy, wav);

  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  await page.locator('input[type=file][accept="video/*,audio/*,image/*"]').setInputFiles(noisy);
  await expect(page.getByText(/1 archivo cargado/)).toBeVisible({ timeout: 15_000 });

  const result = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    const state = api.getState() as { clips: Array<{ id: string; kind: string }> };
    const source = state.clips.find((clip) => clip.kind === 'audio')!;
    const before = ((await api.call('find_silences', { clipId: source.id, thresholdDb: -38, minDuration: 0.3 })).data as { silences: unknown[] }).silences;
    const cleaned = await api.call('denoise_voice', { clipId: source.id });
    const cleanId = (cleaned.data as { clipId: string } | undefined)?.clipId;
    const after = cleanId ? ((await api.call('find_silences', { clipId: cleanId, thresholdDb: -38, minDuration: 0.3 })).data as { silences: unknown[] }).silences : [];
    const next = api.getState() as { clips: Array<{ id: string; muted: boolean }> };
    return { ok: cleaned.ok, message: cleaned.message, before: before.length, after: after.length, sourceMuted: next.clips.find((clip) => clip.id === source.id)?.muted };
  });
  console.log('Denoise:', JSON.stringify(result));
  expect(result.ok, result.message).toBe(true);
  expect(result.sourceMuted).toBe(true);
  expect(result.before).toBe(0);
  expect(result.after).toBeGreaterThan(1);
});

test('reel from text: voice, stock footage from Wikimedia Commons and headlines in sync', async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const results = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    await api.call('set_project', { format: '9:16' });
    const beats = [
      { text: 'El océano produce más de la mitad del oxígeno que respiras.', query: 'ocean waves', headline: 'Tu oxígeno viene del mar' },
      { text: 'Y lo hacen unas algas tan pequeñas que no puedes verlas.', query: 'plankton microscope' },
      { text: 'Cuida el mar. Comparte este dato.', query: 'beach sunset' },
    ];
    const out = [];
    for (const beat of beats) {
      out.push(await api.call('add_reel_beat', beat));
    }
    const captions = await api.call('auto_captions', { look: 'word-pop' });
    const credits = await api.call('get_credits', {});
    return { beats: out.map((result) => ({ ok: result.ok, message: result.message, data: result.data })), captions: captions.ok ? 'ok' : captions.message, credits: credits.data };
  });
  console.log(JSON.stringify(results, null, 1));
  results.beats.forEach((beat) => expect(beat.ok, beat.message).toBe(true));
  const ends = results.beats.map((beat) => (beat.data as { start: number; end: number }));
  expect(ends[1].start).toBeCloseTo(ends[0].end, 1);
  const { writeFileSync } = await import('node:fs');
  expect(results.captions).toBe('ok');
  for (const [index, beat] of ends.entries()) {
    const frame = await page.evaluate((at) => window.studioRecorder!.call('get_frame', { time: at, maxWidth: 540 }), beat.start + 1.2);
    writeFileSync(testInfo.outputPath(`reel-${index}.jpg`), Buffer.from(frame.image!.split(',')[1], 'base64'));
  }
});

test('more voices: Argentina and Spain (θ, ʎ) speak in the browser and Whisper understands each', async ({ page }) => {
  test.setTimeout(1_200_000);
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const lines: Record<string, { text: string; words: string[] }> = {
    'es_AR-daniela-high': { text: 'La plaza estaba llena de gente que miraba el cielo rojo.', words: ['plaza', 'llena', 'gente', 'cielo', 'rojo'] },
    'es_ES-sharvard-medium-F': { text: 'En la ciudad, las calles se llenaron de luz al atardecer.', words: ['ciudad', 'calles', 'luz', 'tarde'] },
    'es_ES-davefx-medium': { text: 'El volcán estaba a doce horas de distancia en barco.', words: ['volcán', 'horas', 'distancia', 'barco'] },
  };
  let start = 0;
  for (const [voice, line] of Object.entries(lines)) {
    const began = Date.now();
    const spoken = await page.evaluate(([text, id, at]) => window.studioRecorder!.call('add_voiceover', { text, voice: id, start: at }), [line.text, voice, start] as const);
    expect(spoken.ok, spoken.message).toBe(true);
    const { clipId, duration } = spoken.data as { clipId: string; duration: number };
    console.log(`${voice}: ${duration.toFixed(1)} s of voice in ${((Date.now() - began) / 1000).toFixed(1)} s`);
    const transcribed = await page.evaluate((id) => window.studioRecorder!.call('transcribe', { clipId: id, language: 'spanish', quality: 'fast' }), clipId);
    expect(transcribed.ok, transcribed.message).toBe(true);
    const words = ((await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}))).data as { words: Array<{ text: string; start: number }> }).words;
    const heard = words.filter((word) => word.start >= start - 0.05 && word.start < start + duration + 0.5).map((word) => word.text).join(' ').toLowerCase();
    console.log(`${voice} heard: ${heard}`);
    // Piper varies a little on each run (noise): most key words, not every one.
    const found = line.words.filter((word) => heard.includes(word));
    expect(found.length, `${voice} understood ${found.join(', ')}`).toBeGreaterThanOrEqual(Math.ceil(line.words.length * 0.75));
    start += Math.ceil(duration) + 2;
  }
});

test('English voices: US and British voices speak in the browser and Whisper understands each', async ({ page }) => {
  test.setTimeout(1_500_000);
  await page.goto('/en/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const lines: Record<string, { text: string; words: string[] }> = {
    'en_US-joe-medium': { text: 'Create a map in JavaScript and show the result on the page.', words: ['map', 'javascript', 'result', 'page'] },
    'en_US-ljspeech-high': { text: 'The weather was warm, so we walked to the river after lunch.', words: ['weather', 'warm', 'walked', 'river', 'lunch'] },
    'en_US-norman-medium': { text: 'In 2026, our team grew by 15 percent.', words: ['team', 'grew', 'fifteen', 'percent'] },
    'en_GB-cori-high': { text: 'The garden behind the old house was full of flowers.', words: ['garden', 'house', 'full', 'flowers'] },
  };
  let start = 0;
  for (const [voice, line] of Object.entries(lines)) {
    const began = Date.now();
    const spoken = await page.evaluate(([text, id, at]) => window.studioRecorder!.call('add_voiceover', { text, voice: id, start: at }), [line.text, voice, start] as const);
    expect(spoken.ok, spoken.message).toBe(true);
    const { clipId, duration } = spoken.data as { clipId: string; duration: number };
    console.log(`${voice}: ${duration.toFixed(1)} s of voice in ${((Date.now() - began) / 1000).toFixed(1)} s`);
    const transcribed = await page.evaluate((id) => window.studioRecorder!.call('transcribe', { clipId: id, language: 'english', quality: 'fast' }), clipId);
    expect(transcribed.ok, transcribed.message).toBe(true);
    const words = ((await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}))).data as { words: Array<{ text: string; start: number }> }).words;
    const heard = words.filter((word) => word.start >= start - 0.05 && word.start < start + duration + 0.5).map((word) => word.text).join(' ').toLowerCase().replace(/15/g, 'fifteen').replace(/%/g, ' percent');
    console.log(`${voice} heard: ${heard}`);
    const found = line.words.filter((word) => heard.replace(/[^a-z ]/g, '').replace(/java script/g, 'javascript').includes(word));
    expect(found.length, `${voice} understood ${found.join(', ')}`).toBeGreaterThanOrEqual(Math.ceil(line.words.length * 0.75));
    start += Math.ceil(duration) + 2;
  }
});

test('Kokoro voices: the most natural local voices speak Spanish and English and Whisper understands each', async ({ page }) => {
  test.setTimeout(1_500_000);
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const lines: Record<string, { text: string; words: string[]; language: 'spanish' | 'english' }> = {
    'kokoro:ef_dora': { text: 'El océano produce más de la mitad del oxígeno que respiras.', words: ['océano', 'mitad', 'oxígeno', 'respiras'], language: 'spanish' },
    'kokoro:em_alex': { text: 'No son los bosques: son algas diminutas, invisibles a simple vista.', words: ['bosques', 'algas', 'diminutas', 'invisibles'], language: 'spanish' },
    'kokoro:af_heart': { text: 'The weather was warm, so we walked to the river after lunch.', words: ['weather', 'warm', 'walked', 'river', 'lunch'], language: 'english' },
    'kokoro:am_michael': { text: 'Create a map in JavaScript and show the result on the page.', words: ['map', 'result', 'page'], language: 'english' },
  };
  let start = 0;
  for (const [voice, line] of Object.entries(lines)) {
    const began = Date.now();
    const spoken = await page.evaluate(([text, id, at]) => window.studioRecorder!.call('add_voiceover', { text, voice: id, start: at }), [line.text, voice, start] as const);
    expect(spoken.ok, spoken.message).toBe(true);
    const { clipId, duration } = spoken.data as { clipId: string; duration: number };
    console.log(`${voice}: ${duration.toFixed(1)} s of voice in ${((Date.now() - began) / 1000).toFixed(1)} s`);
    const transcribed = await page.evaluate(([id, language]) => window.studioRecorder!.call('transcribe', { clipId: id, language, quality: 'fast' }), [clipId, line.language] as const);
    expect(transcribed.ok, transcribed.message).toBe(true);
    const words = ((await page.evaluate(() => window.studioRecorder!.call('get_transcript', {}))).data as { words: Array<{ text: string; start: number }> }).words;
    const heard = words.filter((word) => word.start >= start - 0.05 && word.start < start + duration + 0.5).map((word) => word.text).join(' ').toLowerCase();
    console.log(`${voice} heard: ${heard}`);
    const found = line.words.filter((word) => heard.includes(word));
    expect(found.length, `${voice} understood ${found.join(', ')}`).toBeGreaterThanOrEqual(Math.ceil(line.words.length * 0.75));
    start += Math.ceil(duration) + 2;
  }
});

test('my voice over a reel: a beat recorded with the microphone replaces the guide voice and the next beats move', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/studio/');
  await page.getByRole('button', { name: 'Editor', exact: true }).first().click();
  await page.waitForFunction(() => Boolean(window.studioRecorder));
  const beats = await page.evaluate(async () => {
    const api = window.studioRecorder!;
    await api.call('set_project', { format: '9:16' });
    const out = [];
    for (const text of ['Hoy te cuento un dato curioso sobre el mar.', 'Las algas producen el oxígeno que respiras.']) {
      out.push(await api.call('add_reel_beat', { text, scene: { template: 'icon-hero', title: 'Mar', icons: ['star'] } }));
    }
    return out.map((result) => ({ ok: result.ok, message: result.message }));
  });
  beats.forEach((beat) => expect(beat.ok, beat.message).toBe(true));
  const voices = async () => ((await page.evaluate(() => window.studioRecorder!.getState())) as { clips: Array<{ id: string; kind: string; track: string; start: number; end: number }> }).clips.filter((clip) => clip.kind === 'audio' && clip.track === 'audio-3').sort((a, b) => a.start - b.start);
  const before = await voices();
  expect(before).toHaveLength(2);

  await page.getByRole('button', { name: 'Audio', exact: true }).click();
  const panel = page.getByTestId('record-over-reel');
  await expect(panel.getByText('Quedan 2 tramos con la voz guia.', { exact: false })).toBeVisible();
  await panel.getByRole('button', { name: 'Grabar este tramo' }).click();
  await expect(panel.getByLabel('Teleprompter')).toContainText('dato curioso');
  await expect(panel.getByText(/Grabando/)).toBeVisible({ timeout: 6000 });
  await page.waitForTimeout(4000);
  await panel.getByRole('button', { name: 'Terminar' }).click();
  await expect(page.getByText(/Tu voz reemplazo ese tramo/)).toBeVisible({ timeout: 60_000 });
  const after = await voices();
  expect(after).toHaveLength(2);
  // The first beat now has the recorded length; the second beat starts right where it ends.
  expect(after[1].start).toBeCloseTo(after[0].end, 1);
  expect(after[1].end - after[1].start).toBeCloseTo(before[1].end - before[1].start, 1);
  await expect(panel.getByText('Quedan 1 tramos con la voz guia.', { exact: false })).toBeVisible();
});
