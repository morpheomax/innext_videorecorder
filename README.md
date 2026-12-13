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
- 16:9, 9:16 and 1:1 formats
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
- Speed from 0.25x to 4x and reverse playback
- Rich text: fonts, weight, alignment, stroke, shadow, wrapping, typewriter reveal, plus title templates
- Subtitles: type them, or import/export SRT and VTT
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

## Editing with AI agents

While the editor is open, the page exposes `window.studioRecorder` (code in `src/features/agent/`):

```js
studioRecorder.tools;                         // name, description and JSON Schema of each tool
await studioRecorder.call('get_project');     // tracks, clips (ids, times), markers, media pool
await studioRecorder.call('add_text', { text: 'Hola', start: 0, template: 'title' });
await studioRecorder.call('get_frame', { time: 2 }); // { image: 'data:image/jpeg;base64,...' }
await studioRecorder.run([{ tool: 'remove_range', args: { start: 12, end: 15 } }]);
```

- Each edit is one undo step and uses the same model operations as the UI (locked tracks, source limits and overlap rules apply).
- Tools: read (`get_project`, `list_capabilities`, `get_frame`, `find_silences`), edit (`add_media`, `add_text`, `add_captions`, `split_clip`, `trim_clip`, `move_clip`, `delete_clips`, `remove_range`, `update_clip`, `set_keyframe`, `apply_animation`, `add_effect`, `remove_effect`, `set_transition`, `add_marker`, `add_track`, `normalize_audio`, `set_project`), transport (`seek`, `playback`, `undo`, `redo`) and output (`save_project`, `export_video`).
- With WebMCP (`navigator.modelContext`, experimental) the same tools are registered as `studio_*`.
- Chat assistants: *Proyectos › Editar con IA* copies instructions plus the project summary and runs the JSON script the assistant answers with.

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
npm run build       # production build in dist/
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
    editor/        StudioEditor (orchestrator), ClipInspector, GraphEditor, EffectsStack, ExportDialog, SidebarPanels
      timeline/    clips, track rows, ruler, markers and tool definitions
    studio/        StudioApp (recording studio and library)
    site/          public site header and footer
    ui/            shared icons, app-wide tooltips, shortcuts dialog
  core/
    audio/         mixer, waveform peaks (worker) and the per-clip audio chain (EQ, compressor, high-pass)
    capture/       screen, camera and microphone
    compositor/    live studio canvas
    engine/        composition and WebGL effects (shared by preview and export), WebCodecs exporter
    export/        ffmpeg.wasm fallback (lazy loaded)
    platform/      capability detection
    recorder/      MediaRecorder pipeline, WebM duration fix
    storage/       OPFS media store, IndexedDB metadata, .srproj archives
    timing/        worker frame ticker
  features/
    editor/        history, playback (playhead store, shuttle), project hooks
      model/       time/timecode, edit ops, snapping, ranges, markers, keyframes, animation presets,
                   effects (LUT/curves/wheels), audio (normalize, ducking), subtitles, presets
    shortcuts.ts   keyboard shortcuts (help page, in-app dialog and llms.txt)
  layouts/         SiteLayout: meta tags, Open Graph and JSON-LD
  pages/           home, help guide, privacy, studio, 404, robots.txt and llms.txt endpoints
  site.ts          site metadata, feature list and FAQ (pages + structured data)
public/            static files (icons, og-image, webmanifest), .htaccess
scripts/           build-hosting
tests/e2e/         Playwright specs
```

## Architecture Notes

- Public pages are rendered with Astro; `/studio` loads the React app.
- SEO/GEO: every page has canonical, Open Graph/Twitter tags and a JSON-LD graph (WebSite, WebApplication, WebPage, plus FAQPage/HowTo on the home page and BreadcrumbList/DefinedTermSet on the guide). `robots.txt`, `llms.txt` and the sitemap are generated from `PUBLIC_SITE_URL`.
- Tooltips: `components/ui/TooltipLayer.tsx` turns any `title` attribute into a styled tooltip (SVG shapes use `data-tip`). Add a `title` to every new control.
- All media processing stays in the browser. Media files live in OPFS (IndexedDB fallback), metadata in IndexedDB.
- `core/engine/composition.ts` resolves the layers of a frame (keyframes, transitions, effects, text) and draws them. The editor preview and the exporter both use it, so the export matches the preview.
- The exporter decodes frames at exact media times with mediabunny (WebCodecs), mixes audio offline in 10-second segments and streams the file to OPFS.
- Pixel effects run in one shared WebGL2 context (`core/engine/effects-render.ts`) with ping-pong framebuffers; without WebGL2, or after a lost context, the same effects run on the CPU (`core/engine/effects-cpu.ts`). Adjustment layers re-process everything already drawn below them.
- Clip audio goes through the same node chain (`core/audio/clip-audio-chain.ts`) on the preview `AudioContext` and the export `OfflineAudioContext`; gain envelopes (volume keyframes, fades, crossfades, ducking) come from `clipAudioGain`.
- The playhead lives in an external store (`useSyncExternalStore`), so playback does not re-render the whole editor.

See `docs/ARCH.md` for the architecture overview.

## Project Memory

The project maintains a persistent implementation graph with architecture
nodes, decisions, completed work and pending tasks. Update it after every
implementation phase:

- `docs/PROJECT_MEMORY_GRAPH.md`
- `docs/SESSION_STATE.md`
- `docs/PRODUCT_DIRECTION.md`

## Roadmap

Done: robust recording, local media store, editor fixes, WebCodecs export, keyframes, transitions, color, speed, subtitles, media pool, `.srproj` projects, Apache deployment.

Next:

- Move the timeline state to a single store with undo/redo for tracks and settings (today undo covers clips)
- Keep the playhead outside React state to avoid re-rendering the editor on every frame
- Split the remaining timeline code out of `StudioEditor.tsx`
- Chroma key, masks and LUT import (WebGL compositor)
- Graph editor for keyframe curves
- Scenes/layouts in the studio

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

## Legacy Prototype

The original static prototype is preserved at:

```text
legacy/static-prototype-20260517/
```

## License

This project is licensed under the MIT License.

## Status

Functional end to end: record, edit, export and move projects between computers, all inside the browser.
