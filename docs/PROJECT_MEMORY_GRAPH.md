# Project Memory Graph

This file is the persistent memory graph for Studio Recorder. Every meaningful
feature, improvement, decision, completed task and pending task must update
this graph before the phase is considered complete.

## Graph

```mermaid
flowchart TD
  product[Studio Recorder]
  principles[Local-first / private / no backend]
  capture[Capture studio]
  editor[Professional NLE editor]
  timeline[Multipista timeline]
  preview[Preview and inspector]
  storage[IndexedDB storage]
  export[WebM / MP4 export]
  quality[QA and accessibility]
  phase1[Phase 1: editor foundation]
  phase2[Phase 2: professional timeline]
  phase3[Phase 3: preview and inspector]
  phase4[Phase 4: autosave and recovery]
  phase5[Phase 5: export and hardening]

  product --> principles
  product --> capture
  product --> editor
  editor --> timeline
  editor --> preview
  editor --> storage
  editor --> export
  editor --> quality
  phase1 --> editor
  phase2 --> timeline
  phase3 --> preview
  phase4 --> storage
  phase5 --> export
```

## Current Nodes

| Node | Status | Evidence / next action |
| --- | --- | --- |
| Capture studio | Implemented | `src/components/studio/StudioApp.tsx` |
| Local library and projects | Implemented, manual save | Add auto-save, recovery and project import/export |
| Professional NLE direction | Active | `docs/PRODUCT_DIRECTION.md` |
| Timeline | Implemented, being hardened | Range selection, multi-clip movement and configurable snap |
| Preview and inspector | Implemented, partial | Composition presets and richer alignment constraints |
| Local project recovery | Implemented, partial | Recovery draft is saved automatically; add explicit recovery prompt |
| WebM / MP4 export | Implemented, partial | Quality presets, cancellation and memory safeguards |
| Automated QA | Pending | Add unit and end-to-end test coverage |

## Completed Work

- Recording screen, camera, microphone and supported system audio locally.
- Canvas preview, camera layouts and 16:9, 9:16 and 1:1 formats.
- IndexedDB recording library and local project persistence.
- Multipista editor with import, trim, split, ripple movement, waveforms and history.
- WebM export and local MP4 conversion with `ffmpeg.wasm`.
- Professional editor direction defined as elegant, minimal and inspired by NLE workflows.
- Timeline multi-selection with additive click using Shift/Cmd/Ctrl.
- Multi-clip deletion with protection for locked tracks.
- Track mute, solo and lock controls with visual states.
- Mute, solo and lock state persisted inside local projects.
- Locked tracks prevent clip drag, trim, insertion and destructive edits.
- Preview rotation handle, safe areas, center alignment guides and visibility toggle.
- Debounced automatic recovery draft in IndexedDB with a visible project-library state.
- Extracted editor selection state and range-selection behavior into `useEditorSelection`.
- Extracted pure timeline calculations into `timeline-utils.ts` for isolated testing.
- Extracted project list, active project state and refresh behavior into `useEditorProjects`.
- Extracted clip history transactions, undo/redo and history reset into `useEditorHistory`.
- Extracted playhead timing, playback loop, seek and play/pause controls into `useEditorPlayback`.
- Extracted manual project save, load and delete operations into `useEditorProjectStorage`.

## Active Work

- Phase 5-7 hardening: accessibility, responsive editor, thumbnails, export and test coverage.
- Keep this graph, `docs/SESSION_STATE.md` and `README.md` synchronized after each phase.

## Pending Work

- Continue extracting `StudioEditor.tsx` into focused components and hooks.
- Complete range selection and multi-clip movement/duplication.
- Add stronger track editing feedback and optional snap modes.
- Add explicit recovery prompt and draft cleanup after confirmed manual save.
- Add real thumbnails and project import/export.
- Improve preview handles, guides, safe areas and composition presets.
- Add export quality presets, cancellation and performance safeguards.
- Add automated tests, accessibility audit and responsive editor layouts.
- Add project file import/export with embedded or linked local assets.

## Latest Completed Work

- Explicit recovery prompt for the automatic IndexedDB draft.
- Export quality presets: draft, standard and high.
- Export cancellation for recorder and FFmpeg conversion using `AbortController`.
- `npm test` with Vitest and timeline utility coverage.
- Accessible status messaging for toasts and an accessible preview canvas label.

## Phase History

### Phase 1 — Editor foundation

- Completed: product direction, persistent memory graph, multi-selection base and track controls.
- Validation: `npm run check`, `npm run build`, `git diff --check`.

### Phase 2 — Professional timeline

- Completed: range selection with `Shift`, grouped movement and duplication, optional snap, and project persistence for snap state.
- Validation: `npm run check` passed before moving to the next phase.

### Phase 3 — Preview and inspector

- Completed: direct rotation handle, safe areas, center alignment guides and a persistent visibility preference.
- Partial: richer composition presets and multi-handle constraints remain pending.

### Phase 4 — Autosave and recovery

- Completed: debounced local recovery draft, persisted alongside project assets and visible in the project library.
- Completed: explicit recovery prompt when the editor opens without an active asset.
- Partial: draft lifecycle cleanup after confirmed manual save remains pending.

### Phase 1 continuation — Editor refactor

- Completed: extracted selection, pure timeline utilities, project state, history, playback and manual project storage without changing the editor workflow.
- Pending: extract timeline UI responsibilities and complete storage lifecycle refinements.
- Validation: `npm run check`, `npm run build`, `git diff --check`.

### Phase 5-7 hardening — current checkpoint

- Completed: export quality selection, MP4 cancellation, Vitest setup and timeline utility tests.
- Partial: accessibility and responsive work started but needs a full manual browser audit.
- Pending: thumbnails/posters, project file import/export, broader storage tests, responsive editor redesign, advanced effects/transitions/subtitles/keyframes and complete export QA.
- Validation: `npm test`, `npm run check`, `npm run build`, `git diff --check`.

### Editor v2 (A–G) — After Effects / DaVinci level (2026-12)

- Completed: frame-exact free placement and overlap transitions (A+B), precision tools, markers, I/O range and J/K/L (C), bezier keyframes, graph editor, presets, masks and motion blur (D), WebGL2 effects stack, LUTs, curves, wheels, blend modes and adjustment layers (E), volume line, normalize, ducking, EQ, compressor and high-pass (F), help, README and hosting (G).
- Files: `src/features/editor/model/` (time, edit-ops, snap, range, markers, keyframes, animation-presets, effects, audio), `src/core/engine/effects-render.ts`, `src/core/audio/clip-audio-chain.ts`, `src/components/editor/timeline/`, `GraphEditor.tsx`, `EffectsStack.tsx`.
- Decisions: same-track overlap = transition (max 50% of the shorter clip, never three clips); free move by default with optional magnet and ripple; preview and export share composition, effects and audio chain.
- Follow-up (2026-12-05): keyframed effect params, CPU fallback for pixel effects (`effects-cpu.ts`), BS.1770 loudness normalize (`model/loudness.ts`, `core/audio/loudness-measure.ts`), audio pre-roll per export segment, track ducking, media pool persisted with projects (`poolAssets`), selection reset fix.
- Pending: content-based voice detection for ducking; splitting `StudioEditor.tsx` further.
- Validation: `npm test` (116), `npm run lint`, `npm run check`, `npm run build`, `npx playwright test` (10), `npm run build:hosting`.

## Tomorrow Resume

1. Run `npm test`, `npm run check` and `npm run build` before new edits.
2. Complete draft cleanup and add project import/export.
3. Extract the timeline UI into `EditorTimeline` and smaller track/clip components.
4. Add real video thumbnails/posters and project thumbnails.
5. Continue accessibility and responsive browser validation.
6. Implement professional effects in order: transitions, subtitles, keyframes and presets.

## Update Protocol

For every implementation phase:

1. Update `docs/PROJECT_MEMORY_GRAPH.md` with completed and pending nodes.
2. Update `docs/SESSION_STATE.md` with the current runtime state and risks.
3. Update `README.md` when user-visible capabilities or priorities change.
4. Record the relevant files and validation commands.
