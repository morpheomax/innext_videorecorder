# Studio Recorder

Studio Recorder is a free, privacy-first web studio for recording and editing tutorial-style videos directly in the browser.

It records screen, camera, microphone and, when available, system or tab audio. Everything runs locally: no accounts, no backend and no forced uploads.

## Why This Project Exists

Many teachers, creators, support teams and course builders need a simple way to create polished screen recordings without installing heavy software or learning complex tools.

Studio Recorder aims to be a lightweight open source alternative for:
- screen tutorials
- online courses
- product walkthroughs
- onboarding videos
- support clips
- short educational content

## Core Principles

- free to use
- local-first
- no registration
- no backend required
- privacy by default
- fast workflow from recording to editing

## Current Features

**Studio (recording)**

- Screen, camera and microphone capture, with system or tab audio where the browser supports it
- Real-time canvas composition: camera picture-in-picture (shapes, sizes, positions, smooth transitions)
- 16:9, 9:16, 1:1 and 4:5 formats
- Recording keeps running in background tabs (worker-driven frame clock)
- Chunks stream to the origin private file system (OPFS) while recording: bounded memory, and interrupted recordings are recovered on the next visit
- Seekable WebM output (duration patched), storage quota meter and clear errors when the disk is full

**Editor**

- Frame-exact multitrack timeline: free placement on any frame or timecode (`hh:mm:ss:ff`), optional magnet to clip edges, playhead and markers on every track, optional ripple mode
- Overlap = transition: dropping a clip over another on the same track turns the overlap into a cross-fade (type and length editable on the timeline), with equal-power audio crossfades
- Precision tools: blade, roll, slip, slide and hand; rectangle selection and multi-track moves; named color markers; in/out range to lift, extract or export; J/K/L shuttle and frame stepping
- Track volume, pan, mute, solo, lock and reordering; undo/redo covers clips, tracks and markers
- Media pool: each source file listed once, reusable after its clips are deleted, and saved with the project and `.srproj` files
- Animation: keyframes with bezier easing and a graph editor, entrance/exit/emphasis presets, anchor point, crop, animated rectangle/ellipse masks and motion blur
- Effects (same pipeline in preview and export, WebGL2 with a CPU fallback): chroma key with spill removal, `.cube` LUTs stored in the project, RGB curves, lift/gamma/gain wheels, sharpen, film grain, glitch/RGB split, pixelate, drop shadow, glow and stroke, with keyframeable parameters; blend modes and adjustment layers
- Color: brightness, contrast, saturation, temperature, hue, blur, vignette, presets and one-click looks
- Audio: rubber-band volume line with keyframes, normalize to peak or loudness (BS.1770, -14/-16/-23 LUFS), fade curves, 3-band EQ, compressor, high-pass noise filter and automatic ducking per clip or per track, identical in preview and export
- Speed from 0.25x to 4x, reverse playback and freeze frame (holds a frame and pushes what follows on every track)
- Auto zoom for screen recordings: zooms where the screen changes (clicks, typing) and back out, as editable scale/position keyframes
- Rich text: fonts, weight, alignment, stroke, shadow, wrapping, typewriter reveal, plus title templates
- Subtitles: type them, or import/export SRT and VTT
- Automatic captions from the voice with Whisper running in the browser (Transformers.js, WebGPU or WASM; free and private, only the model is downloaded once), three caption looks (plain, karaoke, word pop), key words marked in a colored box (picked automatically or chosen), and edit by text: click a word to seek, select words to cut them, remove filler words
- Voice-over: record your own voice with a teleprompter (noise reduction and leveling in the browser, also beat by beat over a reel), or generate it: Kokoro (the most natural, Apache-2.0, 3 Spanish and 4 English voices, one 92 MB model) and Piper voices in the browser with ONNX Runtime, or Gemini/OpenAI voices with the user's own key and a chosen tone. Pauses follow the punctuation and every voice is leveled to -16 LUFS. Our own phonemizers (rule-based Spanish, CMU Pronouncing Dictionary + rules for English; no espeak-ng/GPL code)
- Voice noise reduction in the browser (RNNoise wasm); the clean copy goes to a voice track and the original is muted
- Reels from text: the user's own AI writes the script; per beat the editor speaks it, finds stock footage (Wikimedia Commons and the NASA library without an account, Pixabay or Pexels with the user's own free key, all fetched directly from the browser; Pexels paused new keys in late 2026), trims it to the line and adds the headline; credits are collected for the post description
- Timeline export for other editors: FCPXML 1.10 (all tracks, trims, speed, volume, titles) and CMX 3600 EDL (main video track), optionally with the media files named as the timeline references them
- Color scopes: luma waveform, vectorscope with skin-tone line and RGB histogram of the preview frame, with clipping warnings
- 21 whole-video styles (collage, futuristic, neon, retro VHS, vaporwave, editorial, comic, documentary, 8-bit...): palette, type, animations, transitions, captions, animated background and finishing pass in one click or one AI call
- Four voices for voice-over: Latin American (male), Argentina (female), Spain (female, male) with Castilian pronunciation; licenses Apache-2.0, CC BY-SA 4.0, CC BY 3.0 and CC0 (credits shown when required)
- Motion graphics: animated templates (title, lower third, reel hook, counter, call to action, steps, callout, progress bar), illustrated explainer scenes (icon hero, icon cards with check/cross marks, phone chat, checklist, flow, before/after, cartoon presenter that talks and points) with 150 Lucide line icons (ISC), custom scenes of shapes/text/counters, kinetic text per letter/word/line, reel structure and social safe zones; whole videos can be made of motion graphics only
- Animated 3D story scenes (three.js, loaded on demand): a toon world with ink outlines (town, park, room), props, 2D cartoon characters that walk and change expression, and a keyframed camera with glides, cuts, white flashes, push-in holds and shakes
- Projects saved in the browser with autosave drafts, and portable `.srproj` files (project + media) for backup or moving to another computer
- Every control explains itself in a tooltip; `?` opens the keyboard shortcuts in the studio and the editor

**Export**

- WebCodecs engine (Chrome/Edge): frame-accurate, faster than real time, no editor overlays, MP4 (H.264/AAC) or WebM (VP9/Opus) at 720p, 1080p or 4K and 24/30/60 fps
- Real-time fallback (MediaRecorder + optional `ffmpeg.wasm` MP4 conversion) for browsers without WebCodecs

## Privacy

Studio Recorder is designed around local-first processing.

- No backend
- No user accounts
- No cloud uploads by default
- Recordings stay in your browser
- Projects are stored locally in IndexedDB
- You can delete all local data from the app
- Visitor analytics (Google Tag Manager `GTM-PDV9CBT7` + GA4 `G-LGBM8WMVJ6`, configured in `src/site.ts`) load only after the visitor accepts the consent notice (Consent Mode v2, ad storage always denied), and only on the production host. Force it elsewhere with `localStorage.setItem('sr-analytics-force', '1')`.

## Editing with AI (Claude, Gemini or ChatGPT)

The **IA** panel in the editor offers two ways, both optional:

- **Your chat (free):** copies instructions plus the project summary (and transcript), opens claude.ai, gemini.google.com or chatgpt.com (the user picks), and runs the JSON steps the assistant answers with after you review them.
- **Your API key:** the browser talks straight to Anthropic, Google Gemini or OpenAI (no backend) and the model edits with the tools itself; the key stays on the device. Usage is billed to the user's provider account.
- **Point and ask:** the selected clip, the in/out range and a region drawn on the preview are sent with the request.

While the editor is open, the page also exposes `window.studioRecorder` (code in `src/features/agent/`):

```js
studioRecorder.tools;                         // name, description and JSON Schema of each tool
await studioRecorder.call('get_project');     // tracks, clips (ids, times), markers, media pool
await studioRecorder.call('add_text', { text: 'Hola', start: 0, template: 'title' });
await studioRecorder.call('get_frame', { time: 2 }); // { image: 'data:image/jpeg;base64,...' }
await studioRecorder.run([{ tool: 'remove_range', args: { start: 12, end: 15 } }]);
```

- Each edit is one undo step and uses the same model operations as the UI (locked tracks, source limits and overlap rules apply). `list_capabilities` describes templates, effects, transitions and formats.
- About 50 tools: reading (`get_project`, `get_frame`, `find_silences`, `get_transcript`), sound effects (`add_sfx`, `auto_sfx`), publishing (`export_cover`, `export_post_copy`), speech (`transcribe`, `auto_captions`, `highlight_keywords`, `remove_words`, `remove_ranges`), motion graphics (`add_motion`, `add_motion_element`, `update_motion_element`, `set_text_animation`, `add_reel_kit`), animated 3D story scenes (`add_story_scene`, `update_story_scene`, `get_story_guide`), 3D explainer dioramas in a studio look in 8 worlds with people and labels (`add_explainer_scene`, or `add_reel_beat` with `explainer`), safe-zone review (`check_layout`), voice-over (`add_voiceover`, four voices), video styles (`list_video_styles`, `apply_video_style`), noise reduction (`denoise_voice`), reels from text with stock footage (`add_reel_beat`, `search_stock_video`, `add_stock_video`, `get_credits`), sequences (`list_sequences`, `create_sequence`, `open_sequence`, `rename_sequence`, `delete_sequence`), editing (`split_clip`, `freeze_frame`, `auto_zoom`, `trim_clip`, `move_clip`, `set_keyframe`, `add_effect`, `add_adjustment_layer`, `set_transition`...), transport and output (`export_video`, `export_timeline`, `save_project`).
- With WebMCP (`navigator.modelContext`, experimental) the same tools are registered as `studio_*`.

See `docs/SECURITY.md` for the current privacy and security notes.

## Tech Stack

- Astro
- React
- TypeScript
- Tailwind CSS
- Canvas 2D
- Web Audio API
- MediaRecorder
- IndexedDB
- `ffmpeg.wasm`
- `dnd-kit`

## Browser Support

Recommended: Chrome or Edge desktop (full feature set, WebCodecs export).

Reduced mode: Firefox and Safari record and edit; export runs in real time, and recording falls back to IndexedDB storage where OPFS writable streams are missing.

Notes:

- System audio capture depends on browser, OS and the source being shared.
- Everything requires HTTPS (or `localhost`).

## Local Development

Requirements:
- Node.js `>= 22.12.0`

Install and run:

```bash
npm install
npm run dev
```

Open:

```text
http://localhost:4321
```

Studio route:

```text
/studio
```

## Quality Checks

```bash
npm run lint        # ESLint
npm run check       # astro check (types)
npm test            # unit tests (Vitest)
npm run test:e2e    # end-to-end tests (Playwright, fake camera/mic/screen)
E2E_BASE_URL=https://video.innext.cl npm run test:e2e   # the same tests against the live site
npm run build       # production build in dist/
npm run test:speech # real local transcription and voice-over (downloads the Whisper and Piper models)
npm run demos       # rebuilds the demo videos in public/demos (see docs/DEMOS.md)
npm run tutorial    # rebuilds the AI video tutorial (public/demos/demo-tutorial-ia.mp4)
```

The first time, install the e2e browser with `npx playwright install chromium`.

CI (`.github/workflows/ci.yml`) runs lint, check, tests and build on every pull request. The project uses **npm** only.

## Deploy

The app is a static site: no server code, no database. Any static host with HTTPS works.

```bash
npm run build:hosting
```

This builds for `https://video.innext.cl` (override with `PUBLIC_SITE_URL=https://other-domain npm run build:hosting`) and writes:

```text
hosting/
  public_html/            contents to upload to the domain's web folder
  studio-recorder.zip     the same, for cPanel File Manager "Extract"
  LEEME.txt               step-by-step upload instructions (Spanish)
```

`public/.htaccess` (copied into the build) configures Apache: forces HTTPS (camera, microphone, screen capture and OPFS need a secure context), serves `.js`/`.mjs` as JavaScript and `.wasm` as `application/wasm`, sets long-term caching for hashed assets, `no-cache` for HTML, gzip, security headers and a `Permissions-Policy` that allows camera, microphone and display capture for the site itself.

On other hosts, replicate those rules: HTTPS, correct MIME types for workers and wasm, and no `Permissions-Policy` that blocks `camera`, `microphone` or `display-capture`.

## Project Structure

```text
src/
  components/
    editor/        StudioEditor (orchestrator), EditorSidebar, editor-helpers
      controller/  one factory per area (export, media, captions, timeline pointer, preview engine...)
      panels/      sidebar panels (AI, stock, stickers, voice, transcript, SFX, styles, scopes)
      inspector/   clip and motion inspectors, effects stack, graph editor
      dialogs/     export dialog, region picker
      chrome/      top bar, sequence tabs, icons, audio output
      timeline/    clips, track rows, ruler, markers and tool definitions
    studio/        StudioApp (recording studio and library)
    site/          public site header and footer
      pages/       Home, Help, Privacy and Studio pages (rendered per language)
    ui/            shared icons, app-wide tooltips, shortcuts dialog
  core/
    audio/         mixer, waveform peaks (worker), per-clip audio chain, noise reduction, synthesized SFX
    capture/       screen, camera and microphone
    compositor/    live studio canvas
    engine/        composition, motion graphics, 3D scenes and WebGL effects (shared by preview and export),
                   WebCodecs exporter, frame grab, screen activity (auto zoom), color scopes
    media/         preview proxies, sticker downloads
    speech/        local Whisper worker for captions; Piper and Kokoro voice workers, cloud voices (user's key), pauses and voice polish, Spanish and English phonemizers (CMU dictionary in public/speech)
    stock/         stock footage search (Wikimedia Commons, NASA, Pixabay, Pexels)
    export/        ffmpeg.wasm fallback (lazy loaded)
    platform/      capability detection
    recorder/      MediaRecorder pipeline, WebM duration fix
    storage/       OPFS media store, IndexedDB metadata, .srproj archives
    timing/        worker frame ticker
  features/
    editor/
      hooks/       history, playback (playhead store), project storage
      model/       pure editor logic: timeline/, motion/, audio/, captions/, look/
    agent/         AI tools (JSON Schema), window.studioRecorder bridge, prompts, Claude/Gemini/OpenAI loops
    publish/       FCPXML/EDL export, cover image, post copy
    shortcuts.ts   keyboard shortcuts (help page, in-app dialog and llms.txt)
  i18n/            t(), msg(), routes per language and en.ts (English for every Spanish UI string)
  layouts/         SiteLayout: meta tags, hreflang, Open Graph and JSON-LD
  pages/           routes only: Spanish at /, English under /en/; 404, robots.txt and llms.txt endpoints
  site.ts          site metadata, feature list and FAQ (pages + structured data)
public/            static files (icons, og-image, webmanifest), .htaccess, demos/ (videos on the home page)
scripts/           build-hosting
tests/e2e/         Playwright specs (studio, opt-in speech, demos and the AI tutorial)
docs/              current docs (index in docs/README.md; layers and conventions in docs/ARCHITECTURE.md)
archive/           history: first static prototype, old docs and a state backup (not built or linted)
```

## Architecture Notes

- Public pages are rendered with Astro; `/studio` loads the React app.
- The UI is in Spanish (source) and English: every visible string is `t('…')` in Spanish and `src/i18n/en.ts` holds the English. English pages live under `/en/`. See `docs/ARCHITECTURE.md`.
- SEO/GEO: every page has canonical, Open Graph/Twitter tags and a JSON-LD graph (WebSite, WebApplication, WebPage, plus FAQPage/HowTo on the home page and BreadcrumbList/DefinedTermSet on the guide). `robots.txt`, `llms.txt` and the sitemap are generated from `PUBLIC_SITE_URL`.
- Tooltips: `components/ui/TooltipLayer.tsx` turns any `title` attribute into a styled tooltip (SVG shapes use `data-tip`). Add a `title` to every new control.
- All media processing stays in the browser. Media files live in OPFS (IndexedDB fallback), metadata in IndexedDB.
- `core/engine/composition.ts` resolves the layers of a frame (keyframes, transitions, effects, text) and draws them. The editor preview and the exporter both use it, so the export matches the preview.
- The exporter decodes frames at exact media times with mediabunny (WebCodecs), mixes audio offline in 10-second segments and streams the file to OPFS.
- Pixel effects run in one shared WebGL2 context (`core/engine/effects-render.ts`) with ping-pong framebuffers; without WebGL2, or after a lost context, the same effects run on the CPU (`core/engine/effects-cpu.ts`). Adjustment layers re-process everything already drawn below them.
- Clip audio goes through the same node chain (`core/audio/clip-audio-chain.ts`) on the preview `AudioContext` and the export `OfflineAudioContext`; gain envelopes (volume keyframes, fades, crossfades, ducking) come from `clipAudioGain`.
- The playhead lives in an external store (`useSyncExternalStore`), so playback does not re-render the whole editor.

See `docs/README.md` for the documentation index.

## Project Memory

The project maintains a persistent implementation graph with architecture
nodes, decisions, completed work and pending tasks. Update it after every
implementation phase:

- `docs/PROJECT_MEMORY_GRAPH.md`
- `docs/SESSION_STATE.md`
- `docs/PRODUCT_DIRECTION.md`

## Roadmap

Done: robust recording, local media store, frame-exact editor, WebCodecs export, keyframes, transitions, effects, audio tools, motion graphics, local auto captions and edit by text, AI panel (free chat or own API key, point and ask), freeze frame, auto zoom, 4:5, demo videos, 3D story scenes, voice-over from text, noise reduction, reels from text with stock footage, 21 video styles, FCPXML/EDL export, color scopes, preview proxies, animated stickers (Noto emoji and Lottie), multiple sequences per project, Gemini as an AI provider, illustrated explainer scenes for reels from text (premium look: lit cards, duotone icons, spring motion, camera push, an illustrated presenter, big number, timeline, quote, split screen and diagram templates, a variety check), key word captions, synthesized sound effects, cartoon presenter, cover and post texts per network, step-by-step "create a video" flow in the AI panel, English UI, English narration voices, editor split into controllers, animated 3D stories from a written idea ("Story" in the create-a-video flow), a one-minute AI video tutorial made with the editor, e2e tests runnable against the live site.

Next: see `docs/ROADMAP.md`.

## Contributing

Contributions are welcome.

Good areas to help:
- bug reports
- browser compatibility testing
- UI and UX improvements
- accessibility
- timeline editing
- performance
- documentation
- translations

Suggested workflow:

1. Fork the repository.
2. Create a feature branch.
3. Run `npm install`.
4. Run `npm run lint`, `npm run check` and `npm test`.
5. Run `npm run build`.
6. Open a pull request with a clear description.

Please keep the main product principle intact: local-first, private and no backend required.

See `CONTRIBUTING.md` for the full contributor workflow.

## Good First Contribution Ideas

- Improve README screenshots or add GIFs
- Expand browser compatibility notes
- Improve issue templates and labels
- Refine Spanish and English copy
- Add small UI polish to timeline controls
- Expand the manual QA checklist
- Extract small editor components from `StudioEditor.tsx`
- Improve accessibility labels and keyboard support

## Security Expectations

Do not submit code that uploads recordings or project files to a remote service by default.

If a future feature needs network access, it should be:
- optional
- explicit
- documented
- disabled by default

## Archive

The original static prototype, old planning docs and a state backup are kept in `archive/` for reference. Nothing there is built, linted or deployed.

## License

This project is licensed under the MIT License.

## Status

Functional end to end: record, edit, export and move projects between computers, all inside the browser.
