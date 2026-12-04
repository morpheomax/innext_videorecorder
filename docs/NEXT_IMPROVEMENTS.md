# Next Improvements

## Goal

Turn Studio Recorder into a more maintainable, contributor-friendly local-first recording and editing tool without losing the current working flow.

## Product Direction

The editor should evolve toward a professional non-linear editing experience
inspired by the workflows of DaVinci Resolve and Filmora, without copying their
visual identity. The target is an elegant, minimal interface with professional
timeline, preview, inspector and export capabilities. Advanced controls should
be discoverable through progressive disclosure instead of permanently adding
visual density.

See `docs/PRODUCT_DIRECTION.md` for the product principles and evolution order.

## Current Technical Reality

- The product is already functional end-to-end for recording and editing basic streaming-style tutorials.
- The main technical bottleneck is `src/components/editor/StudioEditor.tsx`, which currently concentrates too many responsibilities.
- Browser-dependent features such as system audio and MP4 export already work, but they need clearer UX, documentation and performance safeguards.

## Priority 1 — Stabilize The Editor Architecture

### Objective
Reduce complexity and make the editor easier to understand, test and extend.

### Steps
1. Split `StudioEditor.tsx` into focused UI components.
2. Extract editor hooks for stateful logic.
3. Centralize shared timeline utilities.
4. Keep existing behavior stable while refactoring.
5. Validate after each extraction with `npm run check` and `npm run build`.

### Suggested component split
- `EditorPreview`
- `EditorInspector`
- `EditorTimeline`
- `TimelineTrackRow`
- `TimelineClipItem`
- `MediaLibraryPanel`
- `ProjectLibraryPanel`
- `EditorPlaybackToolbar`

### Suggested hook split
- `useEditorPlayback`
- `useTimelineDragDrop`
- `useEditorHistory`
- `useEditorStorage`
- `useEditorMediaNodes`
- `useTimelineTracks`

## Priority 2 — Improve Timeline Workflow

### Objective
Make the editor feel closer to a real NLE while keeping it easy to use.

### Steps
1. Improve multi-clip workflows.
2. Add selection rectangle or range selection.
3. Add multi-clip move and delete.
4. Add track locking.
5. Add solo and mute per track.
6. Add optional snap strength or snap toggle modes.
7. Improve drag previews and insertion indicators.

### Validation
- move clips forward and backward by several seconds
- move clips across compatible tracks
- verify no overlap inside the same track
- verify overlays stay above lower tracks according to track order

## Priority 3 — Improve Visual Editing In Preview

### Objective
Make preview interactions more direct and expressive.

### Steps
1. Add corner resize handles.
2. Add direct rotation handle.
3. Add alignment guides.
4. Add safe areas for `16:9`, `9:16` and `1:1`.
5. Add visual constraints and snapping for overlays.
6. Add layout presets for presenter + screen compositions.

## Priority 4 — Improve Library And Project Management

### Objective
Make projects safer to resume and easier to manage.

### Steps
1. Add project auto-save.
2. Add session recovery.
3. Add real thumbnails for projects.
4. Add posters or thumbnails for imported videos.
5. Add local export/import of project files.
6. Improve local storage usage messaging.

## Priority 5 — Export And Performance Hardening

### Objective
Make exports clearer and more reliable on modest hardware.

### Steps
1. Add export quality presets.
2. Add performance messaging before MP4 export.
3. Show expected cost of MP4 vs WebM.
4. Optimize waveform generation for long media.
5. Consider Web Workers for heavier local tasks.
6. Review memory cleanup paths around blobs, canvases and ffmpeg usage.

## Priority 6 — Open Source Readiness

### Objective
Make the repository easier for the community to understand and contribute to.

### Steps
1. Keep `README.md` current.
2. Maintain `CONTRIBUTING.md`.
3. Maintain issue templates.
4. Add labels for GitHub issues:
   - `good first issue`
   - `help wanted`
   - `bug`
   - `feature`
   - `docs`
   - `performance`
   - `accessibility`
5. Add screenshots or GIFs of the recording studio and editor.
6. Expand architecture notes as refactors land.

## Recommended Execution Order

1. Refactor `StudioEditor.tsx` before adding large new editor features.
2. Harden timeline UX.
3. Improve preview manipulation.
4. Add project auto-save and recovery.
5. Optimize export and long-media performance.
6. Continue improving contributor onboarding.

## Manual Validation Checklist

Run after meaningful editor or recording changes:

```bash
npm run check
npm run build
```

Manual scenarios:
- capture screen + mic
- capture screen + camera + mic
- test camera quick positions and size modes
- record and save locally
- open recording in editor
- import video, audio and image
- add text overlay
- move clips between tracks
- reorder tracks
- export WebM
- export MP4 on supported hardware

## Risks To Watch

- System audio depends on browser, OS and shared source type.
- MP4 export with `ffmpeg.wasm` may be memory-heavy.
- Waveform generation uses `decodeAudioData()` and can be expensive for long files.
- `StudioEditor.tsx` should not continue growing before it is split.
- IndexedDB usage needs good UX around persistence and storage limits.

## Resume Notes

If the project is resumed later, the most sensible next technical move is:

1. split `StudioEditor.tsx`
2. stabilize timeline internals
3. improve preview manipulation
4. add project auto-save and recovery
5. continue open source onboarding and documentation
