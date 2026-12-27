import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { parseLottie } from '../../../core/engine/lottie-runtime';
import { NOTO_EMOJI_CREDIT, notoEmojiList } from '../../../features/editor/model/motion/noto-emoji';
import { stickerElement } from '../../../features/editor/model/motion/stickers';
import { fetchNotoSticker } from '../../../core/media/sticker-fetch';
import { type SidebarSection } from '../chrome/EditorIcons';
import { getAssetPeaks, waveformKeyFor } from '../../../core/audio/waveform-generator';
import { normalizeGainDb } from '../../../features/editor/model/audio/audio';
import { loudnessGainDb, type LoudnessTarget } from '../../../features/editor/model/audio/loudness';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { describeStorageError, mediaStore } from '../../../core/storage/media-store';
import { insertTrack, overlayTracksOnTop } from '../../../features/editor/model/timeline/tracks';
import type { EditorClip, EditorTrackDefinition, EditorTrackId, EffectType } from '../../../features/editor/types';
import { createEffect, effectDefinition } from '../../../features/editor/model/look/effects';
import {
  buildReelKit,
  createMotionClip,
  createScene3DClip,
} from '../../../features/editor/model/motion/motion-templates';
import {
  clipDuration,
  clipEnd,
  isOverlayClip,
  isVisualClip,
  sortClips,
} from '../../../features/editor/model/timeline/timeline-utils';
import { createClipId } from '../editor-helpers';

export interface CreateMediaActionsDeps {
  clips: EditorClip[];
  clipsRef: RefObject<EditorClip[]>;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  getDefaultTrackId: (kind: EditorClip['kind']) => string;
  getTopCompatibleTrackId: (kind: EditorClip['kind']) => string;
  getTrackDefinition: (trackId: EditorTrackId) => EditorTrackDefinition;
  getTrackEnd: (trackId: EditorTrackId) => number;
  lockedTrackIds: Set<string>;
  playhead: PlayheadStore;
  projectFormat: StudioFormat;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  sanitizeText: (value: string) => string;
  selectedClip: EditorClip | null;
  setActiveSidebarSection: Dispatch<SetStateAction<SidebarSection>>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setStickerBusy: Dispatch<SetStateAction<boolean>>;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  textDraft: string;
  tracks: EditorTrackDefinition[];
  updateClip: (clipId: string, patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) => void;
}

export function createMediaActions(deps: CreateMediaActionsDeps) {
  const {
    clips,
    clipsRef,
    endHistoryTransaction,
    ensureToast,
    getDefaultTrackId,
    getTopCompatibleTrackId,
    getTrackDefinition,
    getTrackEnd,
    lockedTrackIds,
    playhead,
    projectFormat,
    pushHistorySnapshot,
    sanitizeText,
    selectedClip,
    setActiveSidebarSection,
    setClips,
    setSelectedClipId,
    setStickerBusy,
    setTracks,
    textDraft,
    tracks,
    updateClip,
  } = deps;

  async function registerAsset(blob: Blob, name: string, knownAssetId?: string) {
    if (knownAssetId) {
      return knownAssetId;
    }

    try {
      return (await mediaStore.putBlob(blob, { name })).id;
    } catch (error) {
      ensureToast(t('El clip se usara, pero no se pudo guardar localmente: {v0}', { v0: describeStorageError(error) }));
      return undefined;
    }
  }

  async function createClipFromBlob(
    blob: Blob,
    name: string,
    kind: 'video' | 'audio' | 'image',
    insertAtStart = false,
    knownDuration?: number,
    knownAssetId?: string,
  ) {
    const assetId = await registerAsset(blob, name, knownAssetId);
    const url = URL.createObjectURL(blob);

    if (kind === 'image') {
      const imageTrackId = getTopCompatibleTrackId('image');
      return {
        id: createClipId(),
        name,
        kind,
        trackId: imageTrackId,
        startTime: insertAtStart ? 0 : getTrackEnd(imageTrackId),
        trimStart: 0,
        trimEnd: 5,
        duration: 5,
        volume: 1,
        muted: false,
        fontSize: undefined,
        blob,
        assetId,
        url,
        x: 0.5,
        y: 0.5,
        scale: 1,
        opacity: 1,
        rotation: 0,
      } satisfies EditorClip;
    }

    let duration = knownDuration && Number.isFinite(knownDuration) && knownDuration > 0 ? knownDuration : 0;

    if (duration <= 0) {
      const element = document.createElement(kind === 'video' ? 'video' : 'audio');
      element.preload = 'metadata';
      element.src = url;

      duration = await new Promise<number>((resolve, reject) => {
        element.onloadedmetadata = () => {
          if (Number.isFinite(element.duration) && element.duration > 0) {
            resolve(element.duration);
            return;
          }

          element.currentTime = 24 * 60 * 60;
        };
        element.ondurationchange = () => {
          if (Number.isFinite(element.duration) && element.duration > 0) {
            resolve(element.duration);
          }
        };
        element.onseeked = () =>
          resolve(
            Number.isFinite(element.duration) && element.duration > 0 ? element.duration : element.currentTime || 5,
          );
        element.onerror = () => reject(new Error(t('No fue posible leer la metadata del archivo.')));
      });
    }

    const trackId = getDefaultTrackId(kind);
    return {
      id: createClipId(),
      name,
      kind,
      trackId,
      startTime: insertAtStart ? 0 : getTrackEnd(trackId),
      trimStart: 0,
      trimEnd: duration,
      duration,
      volume: 1,
      muted: false,
      fontSize: undefined,
      blob,
      assetId,
      url,
      x: kind === 'video' ? 0.5 : undefined,
      y: kind === 'video' ? 0.5 : undefined,
      scale: kind === 'video' ? 1 : undefined,
      opacity: kind === 'video' ? 1 : undefined,
      rotation: kind === 'video' ? 0 : undefined,
      reversed: false,
    } satisfies EditorClip;
  }

  async function importBlobAsClip(
    blob: Blob,
    name: string,
    kind: 'video' | 'audio' | 'image',
    insertAtStart = false,
    knownDuration?: number,
    knownAssetId?: string,
  ) {
    try {
      const clip = await createClipFromBlob(blob, name, kind, insertAtStart, knownDuration, knownAssetId);
      setClips((current) => {
        endHistoryTransaction();
        pushHistorySnapshot(current);
        return [...current, clip].sort(sortClips);
      });
      setSelectedClipId(clip.id);
      ensureToast(t('Clip agregado a {v0}.', { v0: getTrackDefinition(clip.trackId).label }));
    } catch {
      ensureToast(t('No fue posible importar ese archivo.'));
    }
  }

  async function handleImportFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    await importFiles(files);

    event.target.value = '';
  }

  async function importFiles(files: File[]) {
    for (const file of files) {
      if (file.type.startsWith('video/')) {
        await importBlobAsClip(file, file.name, 'video');
      } else if (file.type.startsWith('audio/')) {
        await importBlobAsClip(file, file.name, 'audio');
      } else if (file.type.startsWith('image/')) {
        await importBlobAsClip(file, file.name, 'image');
      }
    }

    if (files.length > 0) {
      setActiveSidebarSection('media');
      ensureToast(
        t('{length} archivo{v1} cargado{v2} al proyecto.', { length: files.length, v1: files.length === 1 ? '' : 's', v2: files.length === 1 ? '' : 's' }),
      );
    }
  }

  function handleEditorDrop(event: React.DragEvent<HTMLElement>) {
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) {
      return;
    }

    event.preventDefault();
    void importFiles(files);
  }

  /**
   * Overlay track where a new graphic stays visible over [start, start + length]: a free track
   * above whatever already shows then, or a new track on top. Returns the next track list too.
   */
  function overlayTrackOnTop(start: number, length: number, exclude: string[] = [], current = tracks) {
    const found = overlayTracksOnTop(current, clipsRef.current, start, start + Math.max(length, 1e-3), [
      ...lockedTrackIds,
      ...exclude,
    ])[0];
    if (found) {
      return { trackId: found, tracks: current };
    }
    const id = `overlay-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const label = `T${current.filter((track) => track.kind === 'overlay').length + 1} Texto`;
    return { trackId: id, tracks: insertTrack(current, { id, label, kind: 'overlay' }) };
  }

  /** Adds overlay clips (one undo step), creating the track they need. */
  function commitOverlayClips(added: EditorClip[], nextTracks: EditorTrackDefinition[]) {
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    if (nextTracks !== tracks) {
      setTracks(nextTracks);
    }
    setClips((current) => [...current, ...added].sort(sortClips));
    setSelectedClipId(added[0].id);
  }

  function addTextClip(templatePatch?: Partial<EditorClip>, sample?: string) {
    const cleanText = sample ?? (sanitizeText(textDraft) || 'Nuevo texto');
    const startTime = playhead.get();
    const length = templatePatch?.duration ?? 4;
    const placement = overlayTrackOnTop(startTime, length);
    const clip: EditorClip = {
      id: createClipId(),
      name: cleanText.split('\n')[0].slice(0, 24) || 'Texto',
      kind: 'text',
      startTime,
      trimStart: 0,
      trimEnd: 4,
      duration: 4,
      volume: 1,
      muted: false,
      text: cleanText,
      fontSize: 42,
      color: '#ffffff',
      background: 'rgba(2, 6, 23, 0.55)',
      x: 0.5,
      y: 0.82,
      scale: 1,
      opacity: 1,
      rotation: 0,
      ...templatePatch,
      trackId: placement.trackId,
    };
    commitOverlayClips([clip], placement.tracks);
    ensureToast(t('Texto agregado en el playhead.'));
  }

  /**
   * Clip gain for a target: peak at -1 dB (from the asset peaks) or integrated loudness in
   * LUFS (BS.1770, decoded in chunks), never above a -1 dB peak.
   */
  async function normalizeClip(clip: EditorClip, target: LoudnessTarget) {
    if (!clip.blob) {
      ensureToast(t('Este clip no tiene medio para analizar.'));
      return;
    }
    let gainDb: number | null = null;
    let detail = '';
    if (target === 'peak') {
      const peaks = await getAssetPeaks(waveformKeyFor(clip.blob, clip.assetId), clip.blob);
      gainDb = peaks ? normalizeGainDb(peaks, clip) : null;
    } else {
      ensureToast(t('Midiendo la sonoridad del clip...'));
      const { measureLoudness } = await import('../../../core/audio/loudness-measure');
      const measured = await measureLoudness(clip.blob, clip.trimStart, clip.trimEnd).catch(() => null);
      if (measured) {
        gainDb = loudnessGainDb(measured.lufs, measured.peak, Number(target));
        detail = Number.isFinite(measured.lufs) ? ` (medido ${measured.lufs.toFixed(1)} LUFS)` : '';
      }
    }
    if (gainDb === null) {
      ensureToast(t('No se encontro audio para normalizar en este clip.'));
      return;
    }
    const current = clipsRef.current.find((entry) => entry.id === clip.id);
    if (current) {
      updateClip(clip.id, { audio: { ...current.audio, gainDb } });
      ensureToast(t('Normalizado: ganancia {v0}{v1} dB{detail}.', { v0: gainDb > 0 ? '+' : '', v1: gainDb.toFixed(1), detail }));
    }
  }

  /** Adjustment layer: applies its effects to everything below it while it lasts. */
  function addAdjustmentLayer() {
    const startTime = playhead.get();
    const placement = overlayTrackOnTop(startTime, 5);
    const clip: EditorClip = {
      id: createClipId(),
      name: t('Capa de ajuste'),
      kind: 'adjustment',
      trackId: placement.trackId,
      startTime,
      trimStart: 0,
      trimEnd: 5,
      duration: 5,
      volume: 1,
      muted: false,
      opacity: 1,
    };
    commitOverlayClips([clip], placement.tracks);
    ensureToast(t('Capa de ajuste agregada en el playhead. Agrega efectos desde el inspector.'));
  }

  /** Motion graphics template at the playhead, on the top free overlay track. */
  function addMotionClip(templateId: string) {
    const startTime = playhead.get();
    const draft = createMotionClip(templateId, {}, projectFormat, { id: createClipId(), trackId: '', startTime });
    if (!draft) {
      return;
    }
    const placement = overlayTrackOnTop(startTime, clipDuration(draft));
    const clip = { ...draft, trackId: placement.trackId };
    commitOverlayClips([clip], placement.tracks);
    ensureToast(t('{name} agregado en el playhead. Edita textos y colores en el inspector.', { name: clip.name }));
  }

  /** A motion clip holding one Lottie sticker, at the playhead on a free overlay track. */
  function addStickerClip(data: string, name: string, extra: { emoji?: string; credit?: string } = {}) {
    const startTime = playhead.get();
    const length = 2.5;
    const draft: EditorClip = {
      id: createClipId(),
      name,
      kind: 'motion',
      trackId: '',
      startTime,
      trimStart: 0,
      trimEnd: length,
      duration: length,
      volume: 1,
      muted: false,
      x: 0.5,
      y: 0.5,
      scale: 1,
      opacity: 1,
      rotation: 0,
      motion: { elements: [stickerElement({ id: 'sticker-1', format: projectFormat, data, ...extra })] },
    };
    const placement = overlayTrackOnTop(startTime, length);
    commitOverlayClips([{ ...draft, trackId: placement.trackId }], placement.tracks);
  }

  async function addNotoSticker(code: string) {
    const emoji = notoEmojiList().find((entry) => entry.code === code);
    setStickerBusy(true);
    try {
      const data = await fetchNotoSticker(code);
      addStickerClip(data, `Sticker ${emoji?.char ?? ''}`.trim(), { emoji: code, credit: NOTO_EMOJI_CREDIT });
      ensureToast(t('Sticker agregado en el playhead. Arrastralo en la vista previa para moverlo.'));
    } catch {
      ensureToast(t('No se pudo descargar el sticker. Revisa tu conexion e intenta de nuevo.'));
    } finally {
      setStickerBusy(false);
    }
  }

  async function importLottieFile(file: File) {
    const data = file.size <= 8 * 1024 * 1024 ? await file.text().catch(() => '') : '';
    if (!parseLottie(data)) {
      ensureToast(t('Ese archivo no es una animacion Lottie (.json) valida, o pesa mas de 8 MB.'));
      return;
    }
    addStickerClip(data, file.name.replace(/\.json$/i, ''));
    ensureToast(t('Animacion Lottie agregada en el playhead. Recuerda respetar su licencia.'));
  }

  function addScene3DClip() {
    const startTime = playhead.get();
    const draft = createScene3DClip(projectFormat, { id: createClipId(), trackId: '', startTime });
    const placement = overlayTrackOnTop(startTime, clipDuration(draft));
    const clip = { ...draft, trackId: placement.trackId };
    commitOverlayClips([clip], placement.tracks);
    ensureToast(t('Escena 3D agregada en el playhead. Pidele cambios a la IA: mundo, luz, personajes y camara.'));
  }

  /** Hook at the start, call to action at the end and a progress bar over the whole video. */
  function addReelKit() {
    const length = clips.filter((clip) => !isOverlayClip(clip)).reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
    if (length < 2) {
      ensureToast(t('Agrega primero tu video a la timeline: la estructura se ajusta a su duracion.'));
      return;
    }
    const kit = buildReelKit(projectFormat, length, {}, createClipId);
    const span = (ranges: EditorClip[]) => {
      const start = Math.min(...ranges.map((clip) => clip.startTime));
      return [start, Math.max(...ranges.map(clipEnd)) - start] as const;
    };
    const titles = overlayTrackOnTop(...span(kit.titles));
    const progress = overlayTrackOnTop(...span([kit.progress]), [titles.trackId], titles.tracks);
    const added = [
      ...kit.titles.map((clip) => ({ ...clip, trackId: titles.trackId })),
      { ...kit.progress, trackId: progress.trackId },
    ];
    commitOverlayClips(added, progress.tracks);
    ensureToast(
      t('Estructura de reel agregada: gancho{v0} y barra de progreso. Cambia los textos en el inspector.', { v0: kit.titles.length > 1 ? ', llamada a la accion' : '' }),
    );
  }

  function addEffectToSelected(type: EffectType) {
    if (!selectedClip || !isVisualClip(selectedClip)) {
      return;
    }
    const effect = createEffect(type, `fx-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`);
    updateClip(selectedClip.id, { effects: [...(selectedClip.effects ?? []), effect] });
    ensureToast(t('{v0} agregado. Ajustalo en el inspector, seccion Efectos.', { v0: effectDefinition(type).label }));
  }

  /** Overlay track for subtitles: an existing empty "Subtitulos" track or a new one on top. */

  return {
    registerAsset,
    createClipFromBlob,
    importBlobAsClip,
    handleImportFiles,
    importFiles,
    handleEditorDrop,
    overlayTrackOnTop,
    commitOverlayClips,
    addTextClip,
    normalizeClip,
    addAdjustmentLayer,
    addMotionClip,
    addStickerClip,
    addNotoSticker,
    importLottieFile,
    addScene3DClip,
    addReelKit,
    addEffectToSelected,
  };
}
