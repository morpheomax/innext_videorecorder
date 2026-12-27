import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { type ExportSettings } from '../dialogs/ExportDialog';
import { clipsInRange, resolveRange } from '../../../features/editor/model/timeline/range';
import {
  cleanupStaleExports,
  exportTimeline as runWebCodecsExport,
  supportsWebCodecsExport,
} from '../../../core/engine/exporter';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { RecorderPipeline } from '../../../core/recorder/recorder-pipeline';
import type { EditorClip, EditorTrackId } from '../../../features/editor/types';
import { type ProjectFps } from '../../../features/editor/model/timeline/time';
import { type ExportFormat, createClipId } from '../editor-helpers';

export interface CreateExportActionsDeps {
  audioDestinationRef: RefObject<MediaStreamAudioDestinationNode | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  clips: EditorClip[];
  ensureToast: (message: string) => void;
  exportAbortControllerRef: RefObject<AbortController | null>;
  exportFormat: ExportFormat;
  exportFormatRef: RefObject<ExportFormat>;
  exportRangeOnly: boolean;
  exportRecorderRef: RefObject<RecorderPipeline | null>;
  exportSettings: ExportSettings;
  exportStartedAtRef: RefObject<number>;
  exportUrlRef: RefObject<string | null>;
  exporting: boolean;
  getTrackOrder: (trackId: EditorTrackId) => number;
  getTrackPan: (trackId: EditorTrackId) => number;
  getTrackVolume: (trackId: EditorTrackId) => number;
  inPoint: number | null;
  mutedTrackIds: Set<string>;
  outPoint: number | null;
  pauseAllMedia: () => void;
  previewSize: { width: number; height: number };
  projectFormat: StudioFormat;
  projectFps: ProjectFps;
  projectName: string;
  setCurrentTime: Dispatch<SetStateAction<number>>;
  setExportProgress: Dispatch<SetStateAction<number>>;
  setExportResult: Dispatch<
    SetStateAction<{ url: string; fileName: string; sizeBytes: number; seconds: number } | null>
  >;
  setExportStage: Dispatch<SetStateAction<string | null>>;
  setExportUrl: Dispatch<SetStateAction<string | null>>;
  setExporting: Dispatch<SetStateAction<boolean>>;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  soloTrackIds: Set<string>;
  totalDuration: number;
  trackDucking: Record<string, number>;
}

export function createExportActions(deps: CreateExportActionsDeps) {
  const {
    audioDestinationRef,
    canvasRef,
    clips,
    ensureToast,
    exportAbortControllerRef,
    exportFormat,
    exportFormatRef,
    exportRangeOnly,
    exportRecorderRef,
    exportSettings,
    exportStartedAtRef,
    exportUrlRef,
    exporting,
    getTrackOrder,
    getTrackPan,
    getTrackVolume,
    inPoint,
    mutedTrackIds,
    outPoint,
    pauseAllMedia,
    previewSize,
    projectFormat,
    projectFps,
    projectName,
    setCurrentTime,
    setExportProgress,
    setExportResult,
    setExportStage,
    setExportUrl,
    setExporting,
    setIsPlaying,
    soloTrackIds,
    totalDuration,
    trackDucking,
  } = deps;

  function deliverExport(blob: Blob, fileName: string) {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    setExportUrl(url);
    const result = {
      url,
      fileName,
      sizeBytes: blob.size,
      seconds: (performance.now() - exportStartedAtRef.current) / 1000,
    };
    setExportResult(result);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    ensureToast(t('Exportacion lista. Descarga iniciada.'));
    return result;
  }

  function exportFileName(extension: string) {
    const safeName =
      projectName
        .trim()
        .replace(/[^a-z0-9-_ ]/gi, '')
        .replace(/\s+/g, '-')
        .toLowerCase() || 'studio-recorder';
    return `${safeName}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${extension}`;
  }

  /**
   * Renders the timeline to a file. Without `request` it uses the export dialog settings; the AI
   * tools pass their own settings and range, and get the result (or an error) back.
   */
  async function exportTimeline(request?: { settings: ExportSettings; range: { start: number; end: number } | null }) {
    if (totalDuration === 0) {
      ensureToast(t('No hay contenido en la timeline para exportar.'));
      if (request) {
        throw new Error(t('The timeline is empty.'));
      }
      return null;
    }
    if (exporting) {
      if (request) {
        throw new Error(t('An export is already running.'));
      }
      return null;
    }

    exportStartedAtRef.current = performance.now();
    setExportResult(null);

    const settings = request?.settings ?? exportSettings;
    const range = request
      ? request.range
      : exportRangeOnly
        ? resolveRange(inPoint, outPoint, totalDuration, projectFps)
        : null;
    if (!supportsWebCodecsExport()) {
      if (request) {
        throw new Error(
          t('This browser cannot export in the background (needs WebCodecs: Chrome, Edge or Safari 17+). Export from the editor instead.'),
        );
      }
      if (range) {
        ensureToast(t('Este navegador exporta la timeline completa: el rango I/O necesita WebCodecs.'));
      }
      exportTimelineRealtime();
      return;
    }

    pauseAllMedia();
    setIsPlaying(false);
    // The previous export file is no longer offered for download.
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
    await cleanupStaleExports();
    const controller = new AbortController();
    exportAbortControllerRef.current = controller;
    setExporting(true);
    setExportProgress(0);
    setExportStage('Preparando');

    const hasSolo = soloTrackIds.size > 0;
    try {
      const result = await runWebCodecsExport({
        clips: range ? clipsInRange(clips, range, createClipId) : clips,
        duration: range ? range.end - range.start : totalDuration,
        format: projectFormat,
        baseWidth: previewSize.width,
        resolution: settings.resolution,
        fps: settings.fps,
        container: settings.container,
        quality: settings.quality,
        getBlob: (clip) => clip.blob ?? null,
        trackOrder: getTrackOrder,
        trackMix: (trackId) => ({
          gain: getTrackVolume(trackId),
          pan: getTrackPan(trackId),
          audible: !mutedTrackIds.has(trackId) && (!hasSolo || soloTrackIds.has(trackId)),
          duck: trackDucking[trackId] ?? null,
        }),
        signal: controller.signal,
        onProgress: (progress, stage) => {
          setExportProgress(progress);
          setExportStage(stage);
        },
      });
      if (!controller.signal.aborted) {
        return deliverExport(result.blob, exportFileName(result.extension));
      }
      if (request) {
        throw new Error(t('The export was cancelled.'));
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error);
        ensureToast(t('No se pudo exportar: {message}', { message }));
      }
      if (request) {
        throw error;
      }
    } finally {
      if (exportAbortControllerRef.current === controller) {
        exportAbortControllerRef.current = null;
      }
      setExporting(false);
      setExportStage(null);
      setExportProgress(0);
    }
  }

  /** Fallback without WebCodecs: plays the timeline and records the preview canvas. */
  function exportTimelineRealtime() {
    const canvas = canvasRef.current;
    const destination = audioDestinationRef.current;
    if (!canvas) {
      return;
    }

    const recorder = new RecorderPipeline();
    exportRecorderRef.current = recorder;
    exportAbortControllerRef.current = new AbortController();
    exportFormatRef.current = exportFormat;
    recorder.start(canvas.captureStream(30), destination?.stream.getAudioTracks()[0] ?? null);
    setCurrentTime(0);
    setExporting(true);
    setExportProgress(0.1);
    setExportStage(
      exportFormat === 'mp4'
        ? t('Grabando la timeline (luego se convierte a MP4)')
        : t('Grabando la timeline en tiempo real'),
    );
    setIsPlaying(true);
  }

  function cancelExport() {
    exportAbortControllerRef.current?.abort();
    exportAbortControllerRef.current = null;
    exportRecorderRef.current?.dispose();
    exportRecorderRef.current = null;
    pauseAllMedia();
    setIsPlaying(false);
    setExporting(false);
    setExportStage(null);
    setExportProgress(0);
    ensureToast(t('Exportacion cancelada.'));
  }

  // ----- AI agent tools (window.studioRecorder and WebMCP; see src/features/agent) -----

  return { deliverExport, exportFileName, exportTimeline, exportTimelineRealtime, cancelExport };
}
