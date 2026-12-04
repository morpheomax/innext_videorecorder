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

- Screen capture
- Camera capture
- Microphone capture
- Optional system or tab audio when supported by the browser
- Real-time Canvas preview
- Camera PiP with quick positions
- Camera shapes: circle, square and vertical
- Camera size controls including full-camera mode
- Smooth camera transitions for size changes
- 16:9, 9:16 and 1:1 formats
- Local WebM recording
- Local recording library using IndexedDB
- Multitrack editor
- Import video, audio and images
- Text overlays
- Timeline drag and drop
- Track reordering
- Clip trim, duplicate, copy/paste and split
- Clip volume and mute
- Track volume and pan
- Undo and redo
- Multi-clip selection with range selection and grouped movement/duplication
- Track mute, solo and lock controls
- Configurable timeline snapping
- Project save/load in local browser storage
- Automatic recovery draft saved locally while editing
- Editor selection and timeline utilities extracted into reusable modules
- Project state and refresh logic extracted into a reusable editor hook
- Undo/redo history extracted into a reusable editor hook
- Playback loop and seek controls extracted into a reusable editor hook
- Manual project save/load/delete extracted into a reusable editor hook
- Export WebM
- Export MP4 using `ffmpeg.wasm`
- Export quality presets and cancellable local MP4 conversion
- Automatic recovery prompt for local drafts

## Privacy

Studio Recorder is designed around local-first processing.

- No backend
- No user accounts
- No cloud uploads by default
- Recordings stay in your browser
- Projects are stored locally in IndexedDB
- You can delete all local data from the app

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

Recommended:
- Chrome desktop
- Edge desktop

Secondary:
- Firefox desktop, with possible limitations around codecs and system audio

Important notes:
- system audio capture depends on browser, OS and the source being shared
- MP4 export is local and heavier than WebM export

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

Run lint and type/diagnostics checks:

```bash
npm run lint
npm run check
```

Run automated tests:

```bash
npm test
```

Create a production build:

```bash
npm run build
```

The static output is generated in:

```text
dist/
```

Set `PUBLIC_SITE_URL` at build time so canonical URLs, Open Graph tags and the sitemap point to your real domain (defaults to `https://studio-recorder.example.com`):

```bash
PUBLIC_SITE_URL=https://your-domain.com npm run build
```

CI (`.github/workflows/ci.yml`) runs lint, check, tests and build on every pull request. The project uses **npm** only.

## Project Structure

```text
src/
  components/
    editor/
    studio/
  core/
    audio/
    capture/
    compositor/
    export/
    recorder/
    storage/
  features/
    editor/
  layouts/
  pages/
docs/
legacy/
```

## Architecture Notes

- Public pages are rendered with Astro.
- `/studio` loads the interactive app in React.
- Media processing remains in the browser.
- Storage is local through IndexedDB.
- The preview in the studio is intended to match the final composition.

See `docs/ARCH.md` for the current architecture overview.

## Project Memory

The project maintains a persistent implementation graph with architecture
nodes, decisions, completed work and pending tasks. Update it after every
implementation phase:

- `docs/PROJECT_MEMORY_GRAPH.md`
- `docs/SESSION_STATE.md`
- `docs/PRODUCT_DIRECTION.md`

## Roadmap

Near-term priorities:

- Evolve the editor toward an elegant professional NLE experience inspired by DaVinci Resolve and Filmora workflows
- Split the large editor file into focused components and hooks
- Improve timeline editing and multi-select workflows
- Add project auto-save and recovery
- Add real thumbnails for clips and projects
- Improve visual resize and rotation handles in preview
- Improve export quality options and performance messaging
- Strengthen contributor documentation and project onboarding

Detailed next steps live in:

- `docs/NEXT_IMPROVEMENTS.md`
- `docs/ROADMAP.md`
- `docs/HANDOFF_2026-05-17.md`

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

Active early-stage project.

Recording and editing are already functional, but the editor still needs refactoring before scaling into a larger community-driven codebase.
