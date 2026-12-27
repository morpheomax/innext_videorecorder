import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { flushSync } from 'react-dom';
import { ensureScene3D } from '../../../core/engine/scene3d/runtime';
import { prepareLottie } from '../../../core/engine/lottie-runtime';
import { fetchNotoSticker } from '../../../core/media/sticker-fetch';
import { SpeakCancelled } from '../../../core/speech/text-to-speech';
import { denoiseMedia } from '../../../core/audio/denoise';
import { SFX_SOUNDS, sfxWav, type SfxSound } from '../../../core/audio/sfx-synth';
import { downloadStockFile, searchStockVideos, STOCK_LIBRARY_NAMES, stockCredit } from '../../../core/stock/stock';
import { type NewSequenceMode } from '../chrome/SequenceTabs';
import { findSequence, type EditorSequence } from '../../../features/editor/model/timeline/sequences';
import { renderCover } from '../../../features/publish/cover';
import { type AgentEnv } from '../../../features/agent/tools';
import { analyzeActivity } from '../../../core/engine/activity';
import { type ExportSettings } from '../dialogs/ExportDialog';
import { type TimelineMarker } from '../../../features/editor/model/timeline/markers';
import { getAssetPeaks, waveformKeyFor } from '../../../core/audio/waveform-generator';
import { type LoudnessTarget } from '../../../features/editor/model/audio/loudness';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import type { EditorClip, EditorTrackDefinition } from '../../../features/editor/types';
import { normalizeFps, type ProjectFps } from '../../../features/editor/model/timeline/time';
import { type CaptionLook } from '../../../features/editor/model/captions/transcript';
import { grabVideoFrame } from '../../../core/engine/frame-grab';
import type { SpeechQuality } from '../../../core/speech/models';
import { clipEnd } from '../../../features/editor/model/timeline/timeline-utils';
import { type RenderLayer } from '../../../core/engine/composition';
import { type MediaNodeEntry, type MediaPoolEntry } from '../editor-helpers';

export interface CreateAgentEnvDeps {
  addTrack: (kind: EditorTrackDefinition['kind'], position?: 'top' | 'bottom' | 'lowest') => string;
  agentEnvRef: RefObject<AgentEnv | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cleanFrameRef: RefObject<boolean>;
  clipsRef: RefObject<EditorClip[]>;
  createClipFromBlob: (
    blob: Blob,
    name: string,
    kind: 'video' | 'audio' | 'image',
    insertAtStart?: boolean,
    knownDuration?: number,
    knownAssetId?: string,
  ) => Promise<EditorClip>;
  createSequence: (mode: NewSequenceMode, name?: string) => EditorSequence | null;
  deleteSequence: (id: string) => boolean;
  describeSequences: () => {
    id: string;
    name: string;
    active: boolean;
    format: StudioFormat;
    duration: number;
    clips: number;
  }[];
  endHistoryTransaction: (latestClips?: EditorClip[]) => void;
  exportTimeline: (request?: {
    settings: ExportSettings;
    range: { start: number; end: number } | null;
  }) => Promise<{ url: string; fileName: string; sizeBytes: number; seconds: number } | null | undefined>;
  getMediaNode: (clip: EditorClip) => MediaNodeEntry | null;
  getPreviewLayers: (time?: number) => RenderLayer[];
  isPlaying: boolean;
  lockedTrackIds: Set<string>;
  markersRef: RefObject<TimelineMarker[]>;
  mediaPoolRef: RefObject<MediaPoolEntry[]>;
  noCaptionsRef: RefObject<boolean>;
  normalizeClip: (clip: EditorClip, target: LoudnessTarget) => Promise<void>;
  openSequence: (ref: string) => EditorSequence | null;
  pausePlayback: () => void;
  playhead: PlayheadStore;
  projectFormat: StudioFormat;
  projectFps: ProjectFps;
  projectName: string;
  proxyStatus: Record<string, number | 'ready' | 'none' | 'failed'>;
  pushHistorySnapshot: (source: EditorClip[]) => void;
  redoLastChange: () => boolean;
  registerAsset: (blob: Blob, name: string, knownAssetId?: string) => Promise<string | undefined>;
  renameSequence: (id: string, name: string) => string | null;
  renderPreview: () => void;
  revokeClipResources: (targetClips: EditorClip[], remainingClips?: EditorClip[]) => void;
  saveProject: (presetName?: string) => Promise<boolean>;
  seekTo: (time: number) => void;
  selectedClipId: string | null;
  selectedClipIds: Set<string>;
  sequencesRef: RefObject<EditorSequence[]>;
  setClips: Dispatch<SetStateAction<EditorClip[]>>;
  setInPoint: Dispatch<SetStateAction<number | null>>;
  setMarkers: Dispatch<SetStateAction<TimelineMarker[]>>;
  setOutPoint: Dispatch<SetStateAction<number | null>>;
  setProjectFormat: Dispatch<SetStateAction<StudioFormat>>;
  setProjectFps: Dispatch<SetStateAction<ProjectFps>>;
  setProjectName: Dispatch<SetStateAction<string>>;
  setProxiesEnabled: (next: boolean) => void;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSelectedClipIds: Dispatch<SetStateAction<Set<string>>>;
  sfxAssetsRef: RefObject<Map<SfxSound, string>>;
  speakToClip: (text: string, speed?: number, voice?: string) => Promise<EditorClip>;
  speechOptions: { language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean };
  togglePlayback: () => void;
  totalDuration: number;
  tracksRef: RefObject<EditorTrackDefinition[]>;
  transcribeSpeech: (
    target?: EditorClip | null,
    options?: { language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean },
  ) => Promise<{ words: number; clipIds: string[] } | null>;
  undoLastChange: () => boolean;
  inPoint: number | null;
  outPoint: number | null;
}

export function createAgentEnv(deps: CreateAgentEnvDeps) {
  const {
    addTrack,
    agentEnvRef,
    canvasRef,
    cleanFrameRef,
    clipsRef,
    createClipFromBlob,
    createSequence,
    deleteSequence,
    describeSequences,
    endHistoryTransaction,
    exportTimeline,
    getMediaNode,
    getPreviewLayers,
    isPlaying,
    lockedTrackIds,
    markersRef,
    mediaPoolRef,
    noCaptionsRef,
    normalizeClip,
    openSequence,
    pausePlayback,
    playhead,
    projectFormat,
    projectFps,
    projectName,
    proxyStatus,
    pushHistorySnapshot,
    redoLastChange,
    registerAsset,
    renameSequence,
    renderPreview,
    revokeClipResources,
    saveProject,
    seekTo,
    selectedClipId,
    selectedClipIds,
    sequencesRef,
    setClips,
    setInPoint,
    setMarkers,
    setOutPoint,
    setProjectFormat,
    setProjectFps,
    setProjectName,
    setProxiesEnabled,
    setSelectedClipId,
    setSelectedClipIds,
    sfxAssetsRef,
    speakToClip,
    speechOptions,
    togglePlayback,
    totalDuration,
    tracksRef,
    transcribeSpeech,
    undoLastChange,
    inPoint,
    outPoint,
  } = deps;

  async function waitForPreviewFrame(time: number) {
    const deadline = performance.now() + 3000;
    for (;;) {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      await new Promise((resolve) => setTimeout(resolve, 60));
      const pending = getPreviewLayers(time).some((layer) => {
        if (layer.clip.kind !== 'video') {
          return false;
        }
        const video = getMediaNode(layer.clip)?.element as HTMLVideoElement | undefined;
        return !video || video.seeking || video.readyState < 2;
      });
      if (!pending || performance.now() > deadline) {
        return;
      }
    }
  }

  function buildAgentEnv(): AgentEnv {
    return {
      getState: () => {
        const current = clipsRef.current;
        return {
          name: projectName,
          format: projectFormat,
          fps: projectFps,
          playhead: playhead.get(),
          duration: current.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0),
          isPlaying,
          clips: current,
          tracks: tracksRef.current,
          lockedTrackIds: Array.from(lockedTrackIds),
          markers: markersRef.current,
          inPoint,
          outPoint,
          media: mediaPoolRef.current.flatMap((entry) =>
            entry.template.kind === 'video' || entry.template.kind === 'audio' || entry.template.kind === 'image'
              ? [
                  {
                    id: entry.template.id,
                    name: entry.template.name,
                    kind: entry.template.kind,
                    duration: Math.round(entry.template.duration * 1000) / 1000,
                  },
                ]
              : [],
          ),
          selectedClipIds:
            selectedClipIds.size > 0 ? Array.from(selectedClipIds) : selectedClipId ? [selectedClipId] : [],
          sequences: describeSequences(),
        };
      },
      commit: (changes) => {
        // flushSync: the next tool call must see this change in clipsRef.
        flushSync(() => {
          const current = clipsRef.current;
          endHistoryTransaction();
          pushHistorySnapshot(current);
          if (changes.clips) {
            const next = changes.clips;
            const kept = new Set(next.map((clip) => clip.id));
            revokeClipResources(
              current.filter((clip) => !kept.has(clip.id)),
              next,
            );
            setClips(next);
            clipsRef.current = next;
          }
          if (changes.markers) {
            setMarkers(changes.markers);
            markersRef.current = changes.markers;
          }
          if (changes.inPoint !== undefined) {
            setInPoint(changes.inPoint);
          }
          if (changes.outPoint !== undefined) {
            setOutPoint(changes.outPoint);
          }
          if (changes.select) {
            setSelectedClipIds(new Set(changes.select));
            setSelectedClipId(changes.select[0] ?? null);
          }
        });
      },
      makeId: (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      mediaTemplate: (mediaId) => {
        const template = mediaPoolRef.current.find((entry) => entry.template.id === mediaId)?.template;
        if (!template) {
          return null;
        }
        return { ...template, url: template.blob ? URL.createObjectURL(template.blob) : template.url };
      },
      seek: (time) => flushSync(() => seekTo(time)),
      play: () => {
        if (!isPlaying) {
          togglePlayback();
        }
      },
      pause: () => pausePlayback(),
      undo: () => {
        let done = false;
        flushSync(() => {
          done = undoLastChange();
        });
        return done;
      },
      redo: () => {
        let done = false;
        flushSync(() => {
          done = redoLastChange();
        });
        return done;
      },
      normalize: async (clipId, target) => {
        const clip = clipsRef.current.find((entry) => entry.id === clipId);
        if (!clip) {
          throw new Error(t('No clip "{clipId}".', { clipId }));
        }
        await normalizeClip(clip, target as LoudnessTarget);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const gainDb = clipsRef.current.find((entry) => entry.id === clipId)?.audio?.gainDb;
        if (gainDb === undefined) {
          throw new Error(t('No audio found to normalize in this clip.'));
        }
        return `Gain set to ${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)} dB (target ${target}).`;
      },
      exportVideo: async (options) => {
        const range =
          options.start !== undefined || options.end !== undefined
            ? { start: options.start ?? 0, end: options.end ?? totalDuration }
            : null;
        if (range && range.end - range.start < 0.1) {
          throw new Error('end must be after start.');
        }
        const result = await exportTimeline({
          settings: {
            container: options.format,
            resolution: options.resolution,
            fps: options.fps,
            quality: 'standard',
          },
          range,
        });
        if (!result) {
          throw new Error(t('The export did not finish.'));
        }
        return {
          fileName: result.fileName,
          sizeBytes: result.sizeBytes,
          seconds: Math.round(result.seconds * 10) / 10,
        };
      },
      download: (fileName, content, type) => {
        const url = URL.createObjectURL(
          typeof content === 'string' ? new Blob([content], { type: type ?? 'text/plain' }) : content,
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      },
      saveProject: async (name) => {
        const finalName = (name ?? projectName).trim() || t('Proyecto sin titulo');
        if (!(await saveProject(finalName))) {
          throw new Error(t('The project could not be saved (is the timeline empty?).'));
        }
        return `Project saved as "${finalName}" in this browser.`;
      },
      sequences: {
        create: ({ name, from, format }) => {
          const created = createSequence(
            from === 'empty' ? { kind: 'empty', format } : { kind: 'duplicate', format },
            name,
          );
          return created ? (describeSequences().find((sequence) => sequence.id === created.id) ?? null) : null;
        },
        open: (ref) => {
          const target = openSequence(ref);
          return target ? (describeSequences().find((sequence) => sequence.id === target.id) ?? null) : null;
        },
        rename: (ref, name) => {
          const target = findSequence(sequencesRef.current, ref);
          if (!target || !renameSequence(target.id, name)) {
            return null;
          }
          return describeSequences().find((sequence) => sequence.id === target.id) ?? null;
        },
        remove: (ref) => {
          const target = findSequence(sequencesRef.current, ref);
          return target ? deleteSequence(target.id) : false;
        },
      },
      setProject: (patch) => {
        flushSync(() => {
          if (patch.name !== undefined) {
            setProjectName(patch.name.trim() || projectName);
          }
          if (patch.format) {
            setProjectFormat(patch.format);
          }
          if (patch.fps !== undefined) {
            setProjectFps(normalizeFps(patch.fps));
          }
        });
      },
      captureFrame: async (time, maxWidth) => {
        flushSync(() => seekTo(time));
        await waitForPreviewFrame(time);
        if (clipsRef.current.some((clip) => clip.motion?.scene3d)) {
          await ensureScene3D();
        }
        const stickers = clipsRef.current
          .flatMap((clip) => clip.motion?.elements ?? [])
          .flatMap((element) => (element.type === 'lottie' && element.lottie ? [element.lottie.data] : []));
        if (stickers.length) {
          await prepareLottie(stickers);
        }
        const canvas = canvasRef.current;
        if (!canvas) {
          throw new Error(t('The preview is not available.'));
        }
        cleanFrameRef.current = true;
        try {
          renderPreview();
        } finally {
          cleanFrameRef.current = false;
        }
        const width = Math.min(maxWidth, canvas.width);
        const height = Math.round((canvas.height * width) / canvas.width);
        const output = document.createElement('canvas');
        output.width = width;
        output.height = height;
        output.getContext('2d')?.drawImage(canvas, 0, 0, width, height);
        renderPreview();
        return output.toDataURL('image/jpeg', 0.82);
      },
      getPeaks: async (clipId) => {
        const clip = clipsRef.current.find((entry) => entry.id === clipId);
        return clip?.blob ? getAssetPeaks(waveformKeyFor(clip.blob, clip.assetId), clip.blob) : null;
      },
      loadSticker: (code) => fetchNotoSticker(code),
      setProxies: (enabled) => {
        flushSync(() => setProxiesEnabled(enabled));
        const values = Object.values(proxyStatus);
        return {
          enabled,
          ready: values.filter((value) => value === 'ready').length,
          pending: values.filter((value) => typeof value === 'number').length,
          failed: values.filter((value) => value === 'failed').length,
        };
      },
      addTrack: (kind, position) => {
        let id = '';
        flushSync(() => {
          id = addTrack(kind, position);
        });
        return id;
      },
      analyzeActivity: async (clipId) => {
        const clip = clipsRef.current.find((entry) => entry.id === clipId);
        return clip?.blob ? analyzeActivity(clip.blob, clip.trimStart, clip.trimEnd) : null;
      },
      grabFrame: async (clipId, mediaTime) => {
        const clip = clipsRef.current.find((entry) => entry.id === clipId);
        if (!clip?.blob) {
          throw new Error(t('That clip has no media.'));
        }
        const png = await grabVideoFrame(clip.blob, mediaTime);
        return {
          blob: png,
          url: URL.createObjectURL(png),
          assetId: await registerAsset(png, `congelado-${Math.round(mediaTime * 1000)}.png`),
        };
      },
      searchStock: (search) => searchStockVideos(search),
      importStock: async (video) => {
        const blob = await downloadStockFile(video);
        const extension = /webm/.test(blob.type || video.fileUrl) ? 'webm' : 'mp4';
        const name = `${STOCK_LIBRARY_NAMES[video.provider].split(' ')[0]}: ${video.title}`.slice(0, 48);
        const clip = await createClipFromBlob(
          new File([blob], `${name}.${extension}`, { type: blob.type || `video/${extension}` }),
          name,
          'video',
          false,
          video.duration || undefined,
        );
        return { ...clip, credit: stockCredit(video) };
      },
      denoise: async (clipId, strength) => {
        const clip = clipsRef.current.find((entry) => entry.id === clipId);
        if (!clip?.blob) {
          throw new Error(t('That clip has no media.'));
        }
        const result = await denoiseMedia(clip.blob, clip.trimStart, clip.trimEnd, strength);
        if (!result) {
          throw new Error(t('That clip has no audio.'));
        }
        const name = `Voz limpia: ${clip.name}`.slice(0, 40);
        return createClipFromBlob(
          new File([result.blob], `${name}.wav`, { type: 'audio/wav' }),
          name,
          'audio',
          false,
          result.duration,
        );
      },
      renderCover: async (time, options) => {
        noCaptionsRef.current = true;
        try {
          return await renderCover(await agentEnvRef.current!.captureFrame(time, 1080), options);
        } finally {
          noCaptionsRef.current = false;
          renderPreview();
        }
      },
      makeSfx: async (sound) => {
        const info = SFX_SOUNDS.find((entry) => entry.id === sound)!;
        const blob = sfxWav(sound);
        // Stored once per sound: every use shares the same media.
        const known = sfxAssetsRef.current.get(sound);
        const clip = await createClipFromBlob(
          new File([blob], `sfx-${sound}.wav`, { type: 'audio/wav' }),
          `SFX: ${info.label}`,
          'audio',
          false,
          info.duration,
          known,
        );
        if (clip.assetId) {
          sfxAssetsRef.current.set(sound, clip.assetId);
        }
        return clip;
      },
      speak: async (text, options) => {
        try {
          return await speakToClip(text, options.speed, options.voice);
        } catch (error) {
          throw error instanceof SpeakCancelled ? new Error(t('Voz cancelada.')) : error;
        }
      },
      transcribe: async ({ clipId, language, quality }) => {
        const target = clipId ? (clipsRef.current.find((clip) => clip.id === clipId) ?? null) : null;
        const result = await transcribeSpeech(target, {
          ...speechOptions,
          language: language ?? speechOptions.language,
          quality: quality ?? speechOptions.quality,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
        return result;
      },
    };
  }

  return { waitForPreviewFrame, buildAgentEnv };
}
