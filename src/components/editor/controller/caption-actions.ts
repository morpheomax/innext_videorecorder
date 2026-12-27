import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { type SidebarSection } from '../chrome/EditorIcons';
import { parseSubtitles, toSrt, toVtt } from '../../../features/editor/model/captions/subtitles';
import { CAPTION_STYLE } from '../../../features/editor/model/look/presets';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import type {
  ClipTransition,
  EditorClip,
  EditorTrackDefinition,
  EditorTrackId,
  TransitionType,
} from '../../../features/editor/types';
import { insertClipsWithoutOverlap } from '../../../features/editor/model/timeline/timeline-ops';
import {
  createTransitionAtCut,
  MIN_CLIP_LENGTH,
  listCuts,
  overlapAfter,
  overlapBefore,
  removeTransition,
} from '../../../features/editor/model/timeline/edit-ops';
import { type ProjectFps } from '../../../features/editor/model/timeline/time';
import {
  buildCaptionClips,
  captionGroupsFor,
  findFillers,
  freeCaptionTrack,
  isAutoCaption,
  timelineWords,
  transcriptForClip,
  wordRanges,
  type CaptionLook,
  type TimelineWord,
} from '../../../features/editor/model/captions/transcript';
import { removeRanges } from '../../../features/editor/model/timeline/range';
import type { SpeechQuality } from '../../../core/speech/models';
import type { TranscribeProgress } from '../../../core/speech/transcriber';
import { clipDuration, clipEnd, isVisualClip, sortClips } from '../../../features/editor/model/timeline/timeline-utils';
import { createClipId } from '../editor-helpers';

export interface CreateCaptionActionsDeps {
  captionDraft: string;
  clips: EditorClip[];
  clipsRef: RefObject<EditorClip[]>;
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  ensureToast: (message: string) => void;
  exportFileName: (extension: string) => string;
  getDefaultTrackId: (kind: EditorClip['kind']) => string;
  isTrackLocked: (trackId: EditorTrackId) => boolean;
  lockedTrackIds: Set<string>;
  playhead: PlayheadStore;
  projectFormat: StudioFormat;
  projectFps: ProjectFps;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  sanitizeText: (value: string) => string;
  selectedClip: EditorClip | null;
  setActiveSidebarSection: Dispatch<SetStateAction<SidebarSection>>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSpeechJob: Dispatch<
    SetStateAction<{ label: string; progress: number | null; controller: AbortController } | null>
  >;
  setTracks: Dispatch<SetStateAction<EditorTrackDefinition[]>>;
  speechJob: { label: string; progress: number | null; controller: AbortController } | null;
  speechOptions: { language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean };
  tracks: EditorTrackDefinition[];
  updateClip: (clipId: string, patch: Partial<EditorClip>, options?: { commitHistory?: boolean }) => void;
}

export function createCaptionActions(deps: CreateCaptionActionsDeps) {
  const {
    captionDraft,
    clips,
    clipsRef,
    endHistoryTransaction,
    ensureToast,
    exportFileName,
    getDefaultTrackId,
    isTrackLocked,
    lockedTrackIds,
    playhead,
    projectFormat,
    projectFps,
    pushHistorySnapshot,
    sanitizeText,
    selectedClip,
    setActiveSidebarSection,
    setClips,
    setSelectedClipId,
    setSpeechJob,
    setTracks,
    speechJob,
    speechOptions,
    tracks,
    updateClip,
  } = deps;

  function ensureSubtitleTrack(rangeStart: number, rangeEnd: number) {
    const free = tracks.find(
      (track) =>
        track.kind === 'overlay' &&
        track.label.startsWith('Subtitulos') &&
        !clips.some((clip) => clip.trackId === track.id && clip.startTime < rangeEnd && clipEnd(clip) > rangeStart),
    );
    if (free) {
      return free.id;
    }
    const count = tracks.filter((track) => track.label.startsWith('Subtitulos')).length;
    const track: EditorTrackDefinition = {
      id: `overlay-sub-${Date.now()}`,
      label: count ? t('Subtitulos {v0}', { v0: count + 1 }) : t('Subtitulos'),
      kind: 'overlay',
    };
    setTracks((current) => [track, ...current]);
    return track.id;
  }

  async function importSubtitles(file: File) {
    const cues = parseSubtitles(await file.text());
    if (cues.length === 0) {
      ensureToast(t('No se encontraron subtitulos validos en el archivo.'));
      return;
    }
    const trackId = ensureSubtitleTrack(cues[0].start, cues[cues.length - 1].end);
    const imported = cues.map<EditorClip>((cue, index) => {
      // Overlapping cues would stack on one track: cut each at the next cue.
      const end = Math.min(cue.end, cues[index + 1]?.start ?? cue.end);
      const length = Math.max(MIN_CLIP_LENGTH, end - cue.start);
      return {
        ...(CAPTION_STYLE as EditorClip),
        id: createClipId() + index,
        name: cue.text.split('\n')[0].slice(0, 24),
        kind: 'text',
        trackId,
        startTime: cue.start,
        trimStart: 0,
        trimEnd: length,
        duration: length,
        volume: 1,
        muted: false,
        text: cue.text,
        scale: 1,
        opacity: 1,
        rotation: 0,
      };
    });
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips((current) => [...current, ...imported].sort(sortClips));
    setActiveSidebarSection('captions');
    ensureToast(t('{length} subtitulos importados de {name}.', { length: imported.length, name: file.name }));
  }

  /**
   * Transcribes speech locally (Whisper in a worker): the selected media clip's source, or the
   * source with the most time on the timeline. The transcript is stored on every clip that uses
   * that source, as one undo step. Returns the number of words, or null when it did not run.
   */
  async function transcribeSpeech(
    target?: EditorClip | null,
    options = speechOptions,
  ): Promise<{ words: number; clipIds: string[] } | null> {
    if (speechJob) {
      ensureToast(t('Ya hay una transcripcion en curso.'));
      return null;
    }
    const withAudio = clipsRef.current.filter(
      (clip) => (clip.kind === 'video' || clip.kind === 'audio') && clip.blob && !clip.reversed,
    );
    let source = target && withAudio.some((clip) => clip.id === target.id) ? target.blob : null;
    if (!source) {
      const totals = new Map<Blob, number>();
      withAudio
        .filter((clip) => !clip.muted)
        .forEach((clip) => clip.blob && totals.set(clip.blob, (totals.get(clip.blob) ?? 0) + clipDuration(clip)));
      source = [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    }
    if (!source) {
      ensureToast(t('No hay video ni audio con voz para transcribir.'));
      return null;
    }
    const users = withAudio.filter((clip) => clip.blob === source);
    const from = Math.min(...users.map((clip) => clip.trimStart));
    const to = Math.max(...users.map((clip) => clip.trimEnd));
    const controller = new AbortController();
    const label = (progress: TranscribeProgress) =>
      progress.phase === 'decoding'
        ? t('Extrayendo el audio...')
        : progress.phase === 'download'
          ? t('Descargando el modelo (solo la primera vez): {loaded} de {total} MB', { loaded: Math.round(progress.loaded / 1e6), total: Math.round(progress.total / 1e6) })
          : progress.phase === 'loading'
            ? t('Preparando el modelo...')
            : progress.device === 'webgpu' ? t('Transcribiendo con la GPU...') : t('Transcribiendo con el procesador...');
    setSpeechJob({ label: t('Extrayendo el audio...'), progress: null, controller });
    try {
      const { transcribeMedia, SPEECH_MODELS } = await import('../../../core/speech/transcriber');
      const result = await transcribeMedia(
        source,
        from,
        to,
        options,
        (progress) => {
          setSpeechJob(
            (current) =>
              current && {
                ...current,
                label: label(progress),
                progress: progress.phase === 'download' && progress.total > 0 ? progress.loaded / progress.total : null,
              },
          );
        },
        controller.signal,
      );
      if (!result) {
        ensureToast(t('Este medio no tiene audio que se pueda leer.'));
        return null;
      }
      if (result.words.length === 0) {
        ensureToast(t('No se reconocio voz en el audio.'));
        return { words: 0, clipIds: [] };
      }
      const transcript = {
        model: SPEECH_MODELS[options.quality].name,
        language: options.language === 'auto' ? undefined : options.language,
        words: result.words,
      };
      const ids = new Set(users.map((clip) => clip.id));
      endHistoryTransaction();
      pushHistorySnapshot(clipsRef.current);
      const next = clipsRef.current.map((clip) =>
        ids.has(clip.id) ? { ...clip, transcript: transcriptForClip(clip, transcript) } : clip,
      );
      clipsRef.current = next;
      setClips(next);
      ensureToast(t('Transcripcion lista: {length} palabras.', { length: result.words.length }));
      return { words: result.words.length, clipIds: [...ids] };
    } catch (error) {
      if (controller.signal.aborted) {
        ensureToast(t('Transcripcion cancelada.'));
        return null;
      }
      ensureToast(t('No se pudo transcribir: {v0}', { v0: error instanceof Error ? error.message : String(error) }));
      throw error;
    } finally {
      setSpeechJob(null);
    }
  }

  /** Captions from the transcript (transcribing first if needed). Replaces earlier auto captions. */
  async function addAutoCaptions(look: CaptionLook = speechOptions.look) {
    if (timelineWords(clipsRef.current).length === 0) {
      const done = await transcribeSpeech(selectedClip).catch(() => null);
      if (!done?.words) {
        return 0;
      }
    }
    const current = clipsRef.current;
    const groups = captionGroupsFor(current, look, projectFormat);
    if (groups.length === 0) {
      ensureToast(t('La transcripcion no tiene palabras dentro de los clips.'));
      return 0;
    }
    const kept = current.filter((clip) => !isAutoCaption(clip) || isTrackLocked(clip.trackId));
    const start = groups[0].start;
    const end = groups[groups.length - 1].end;
    let trackId = freeCaptionTrack(
      tracks,
      kept,
      start,
      end,
      Array.from(lockedTrackIds),
      current.find(isAutoCaption)?.trackId,
    );
    if (!trackId) {
      const count = tracks.filter((track) => track.label.startsWith('Subtitulos')).length;
      const track: EditorTrackDefinition = {
        id: `overlay-sub-${Date.now()}`,
        label: count ? t('Subtitulos {v0}', { v0: count + 1 }) : t('Subtitulos'),
        kind: 'overlay',
      };
      setTracks((list) => [track, ...list]);
      trackId = track.id;
    }
    const captions = buildCaptionClips(
      groups,
      look,
      projectFormat,
      trackId,
      createClipId,
      projectFps,
      undefined,
      speechOptions.keywords ? { auto: true } : undefined,
    );
    endHistoryTransaction();
    pushHistorySnapshot(current);
    const next = [...kept, ...captions].sort(sortClips);
    clipsRef.current = next;
    setClips(next);
    setActiveSidebarSection('captions');
    ensureToast(t('{length} subtitulos creados desde la voz.', { length: captions.length }));
    return captions.length;
  }

  /** Cuts the time of these transcript words on all unlocked tracks and closes the gaps. */
  function removeTranscriptWords(words: TimelineWord[], message?: string) {
    if (words.length === 0) {
      return false;
    }
    const all = timelineWords(clipsRef.current);
    const trackIds = new Set(tracks.filter((track) => !isTrackLocked(track.id)).map((track) => track.id));
    const result = removeRanges(clipsRef.current, wordRanges(words, all), trackIds, createClipId, projectFps);
    if (!result) {
      ensureToast(t('Uno de los cortes pasa por una transicion. Quitala o ajusta la seleccion.'));
      return false;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clipsRef.current);
    clipsRef.current = result.clips;
    setClips(result.clips);
    ensureToast(message ?? `${words.length} palabra(s) quitadas (${result.removed.toFixed(1)} s).`);
    return true;
  }

  function removeFillerWords() {
    const fillers = findFillers(timelineWords(clipsRef.current));
    if (fillers.length === 0) {
      ensureToast(t('No se encontraron muletillas.'));
      return;
    }
    removeTranscriptWords(fillers, `${fillers.length} muletilla(s) quitadas.`);
  }

  function exportSubtitles(format: 'srt' | 'vtt') {
    const cues = clips
      .filter((clip) => clip.kind === 'text' && clip.caption && clip.text)
      .sort(sortClips)
      .map((clip) => ({ start: clip.startTime, end: clipEnd(clip), text: clip.text ?? '' }));
    if (cues.length === 0) {
      ensureToast(t('No hay subtitulos para exportar.'));
      return;
    }
    const content = format === 'srt' ? toSrt(cues) : toVtt(cues);
    const url = URL.createObjectURL(
      new Blob([content], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName(format);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function applyCaptionStyleToAll(source: EditorClip) {
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips((current) =>
      current.map((clip) =>
        clip.kind === 'text' && clip.caption && clip.id !== source.id
          ? {
              ...clip,
              fontSize: source.fontSize,
              color: source.color,
              background: source.background,
              x: source.x,
              y: source.y,
              scale: source.scale,
              textStyle: source.textStyle ? { ...source.textStyle } : undefined,
            }
          : clip,
      ),
    );
    ensureToast(t('Estilo aplicado a todos los subtitulos.'));
  }

  /** Turns every cut of the track into a transition (overlap) of `duration` seconds. */
  function applyDissolveToTrack(source: EditorClip, duration: number, type: TransitionType = 'dissolve') {
    if (isTrackLocked(source.trackId)) {
      ensureToast(t('La pista esta bloqueada.'));
      return;
    }
    const pairs = listCuts(clips, source.trackId).map((cut) => [cut.left.id, cut.right.id] as const);
    if (pairs.length === 0) {
      ensureToast(t('No hay cortes en esta pista. Junta dos clips (o superponlos) para crear una transicion.'));
      return;
    }
    let next = clips;
    let count = 0;
    for (const [leftId, rightId] of pairs) {
      const result = createTransitionAtCut(next, leftId, rightId, duration, type, projectFps);
      if (result) {
        next = result;
        count += 1;
      }
    }
    if (count === 0) {
      ensureToast(t('Los clips son demasiado cortos para una transicion de esa duracion.'));
      return;
    }
    endHistoryTransaction();
    pushHistorySnapshot(clips);
    setClips(next);
    ensureToast(t('Transicion aplicada en {count} corte{v1}.', { count, v1: count === 1 ? '' : 's' }));
  }

  /**
   * Transition from the panel or the inspector. Next to a cut it becomes an overlap with the
   * neighbor clip; on a free edge it animates the clip in or out (e.g. from black).
   */
  function applyClipTransition(
    clip: EditorClip,
    side: 'transitionIn' | 'transitionOut',
    value: ClipTransition | undefined,
  ) {
    if (isTrackLocked(clip.trackId)) {
      ensureToast(t('La pista esta bloqueada.'));
      return;
    }
    const current = clipsRef.current;
    const live = current.find((entry) => entry.id === clip.id) ?? clip;

    if (side === 'transitionIn') {
      const outgoing = overlapBefore(current, live);
      if (outgoing) {
        if (!value) {
          endHistoryTransaction();
          pushHistorySnapshot(current);
          setClips(removeTransition(current, live.id, projectFps));
          return;
        }
        updateClip(live.id, { transitionIn: { type: value.type, duration: clipEnd(outgoing) - live.startTime } });
        return;
      }
      const cut = value ? listCuts(current, live.trackId).find((entry) => entry.right.id === live.id) : null;
      if (cut && value && isVisualClip(cut.left) && isVisualClip(live)) {
        const next = createTransitionAtCut(current, cut.left.id, live.id, value.duration, value.type, projectFps);
        if (next) {
          endHistoryTransaction();
          pushHistorySnapshot(current);
          setClips(next);
          ensureToast(t('Transicion creada: los clips ahora se superponen.'));
          return;
        }
      }
    } else {
      const incoming = overlapAfter(current, live);
      if (incoming) {
        applyClipTransition(incoming, 'transitionIn', value);
        return;
      }
      const cut = value ? listCuts(current, live.trackId).find((entry) => entry.left.id === live.id) : null;
      if (cut && value && isVisualClip(cut.right) && isVisualClip(live)) {
        applyClipTransition(cut.right, 'transitionIn', value);
        return;
      }
    }
    updateClip(live.id, { [side]: value });
  }

  function addCaptionClip() {
    const cleanText = sanitizeText(captionDraft) || 'Nuevo subtitulo';
    const trackId = tracks.find((track) => track.kind === 'overlay')?.id ?? getDefaultTrackId('text');
    const clip: EditorClip = {
      id: createClipId(),
      name: `Sub: ${cleanText.slice(0, 18)}`,
      kind: 'text',
      trackId,
      startTime: playhead.get(),
      trimStart: 0,
      trimEnd: 3.5,
      duration: 3.5,
      volume: 1,
      muted: false,
      text: cleanText,
      fontSize: 34,
      color: '#ffffff',
      background: 'rgba(2, 6, 23, 0.74)',
      x: 0.5,
      y: 0.88,
      scale: 1,
      opacity: 1,
      rotation: 0,
      fadeIn: 0.12,
      fadeOut: 0.18,
      filter: 'none',
      ...CAPTION_STYLE,
    };

    setClips((current) => {
      endHistoryTransaction();
      pushHistorySnapshot(current);
      return insertClipsWithoutOverlap(current, [clip]);
    });
    setSelectedClipId(clip.id);
    setActiveSidebarSection('captions');
    ensureToast(t('Subtitulo agregado en el playhead.'));
  }

  return {
    ensureSubtitleTrack,
    importSubtitles,
    transcribeSpeech,
    addAutoCaptions,
    removeTranscriptWords,
    removeFillerWords,
    exportSubtitles,
    applyCaptionStyleToAll,
    applyDissolveToTrack,
    applyClipTransition,
    addCaptionClip,
  };
}
