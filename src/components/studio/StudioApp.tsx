import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioMixer } from '../../core/audio/audio-mixer';
import StudioEditor from '../editor/StudioEditor';
import { CaptureManager, type DeviceAccessState, type MediaDeviceOption } from '../../core/capture/capture-manager';
import {
  POSITION_PRESETS,
  type CameraBackgroundMode,
  type CameraShape,
  type PositionPreset,
  type StudioFormat,
  StreamCompositor,
} from '../../core/compositor/stream-compositor';
import { RecorderPipeline, extensionForMime, pickMimeType } from '../../core/recorder/recorder-pipeline';
import { studioStorage, type RecordingMeta } from '../../core/storage/studio-storage';
import { describeStorageError, mediaStore, type AssetWriter, type StorageEstimateInfo } from '../../core/storage/media-store';
import type { EditorAsset } from '../../features/editor/types';

type RecorderState = 'inactive' | 'recording' | 'paused';
type Toast = { id: number; message: string; tone: 'success' | 'error' | 'info' };
type StudioView = 'studio' | 'editor';
type DeviceStatusTone = 'ready' | 'warning' | 'idle';
type AudioSourceMode = 'both' | 'mic' | 'system';
type CameraSizePreset = 'small' | 'medium' | 'large' | 'full';

const formatOptions: Array<{ value: StudioFormat; label: string; hint: string }> = [
  { value: '16:9', label: '16:9', hint: 'YouTube y cursos horizontales' },
  { value: '9:16', label: '9:16', hint: 'Reels, Shorts y vertical' },
  { value: '1:1', label: '1:1', hint: 'Miniaturas y promos cuadradas' },
];

const shapeOptions: Array<{ value: CameraShape; label: string }> = [
  { value: 'circle', label: 'Circular' },
  { value: 'square', label: 'Cuadrada' },
  { value: 'vertical', label: 'Vertical' },
];

const audioSourceOptions: Array<{ value: AudioSourceMode; label: string; hint: string }> = [
  { value: 'both', label: 'Mic + sistema', hint: 'Mezcla voz y audio compartido si existe' },
  { value: 'mic', label: 'Solo microfono', hint: 'Usa solo tu voz o dispositivo externo' },
  { value: 'system', label: 'Solo sistema', hint: 'Usa solo audio de pantalla/pestana' },
];

const hotkeyLabels: Array<{ combo: string; action: string }> = [
  { combo: 'Ctrl/Cmd + R', action: 'Iniciar o detener la grabacion' },
  { combo: 'Espacio', action: 'Pausar o reanudar' },
  { combo: 'Tab', action: 'Abrir o cerrar el panel' },
  { combo: 'Alt + 1..8', action: 'Mover la camara entre esquinas y centros de borde' },
];

const cameraSizeOptions: Array<{ value: CameraSizePreset; label: string; shortLabel: string; scale: number }> = [
  { value: 'small', label: 'Achicar', shortLabel: '-', scale: 0.8 },
  { value: 'medium', label: 'Normal', shortLabel: '1x', scale: 1 },
  { value: 'large', label: 'Agrandar', shortLabel: '+', scale: 1.35 },
  { value: 'full', label: 'Completa', shortLabel: 'Full', scale: 1 },
];

const cameraBackgroundOptions: Array<{ value: CameraBackgroundMode; label: string; hint: string }> = [
  { value: 'none', label: 'Real', hint: 'Usa la camara sin escenario extra' },
  { value: 'blur', label: 'Difuso', hint: 'Fondo difuso basado en la camara' },
  { value: 'corporate', label: 'Corporativo', hint: 'Escenario grafico para presentaciones' },
  { value: 'solid', label: 'Color', hint: 'Fondo solido personalizable' },
];

function CameraPresetIcon({ position }: { position: PositionPreset }) {
  const dotByPreset: Record<PositionPreset, string> = {
    'top-left': 'translate(5 5)',
    'top-center': 'translate(12 5)',
    'top-right': 'translate(19 5)',
    'center-left': 'translate(5 12)',
    'center-right': 'translate(19 12)',
    'bottom-left': 'translate(5 19)',
    'bottom-center': 'translate(12 19)',
    'bottom-right': 'translate(19 19)',
  };

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <circle cx="0" cy="0" r="2.4" fill="currentColor" stroke="none" transform={dotByPreset[position]} />
    </svg>
  );
}

function CameraSizeIcon({ preset }: { preset: CameraSizePreset }) {
  if (preset === 'small') {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d="M7 12h10" /><path d="M8 8h8v8H8z" /></svg>;
  }

  if (preset === 'large') {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d="M7 12h10" /><path d="M12 7v10" /><path d="M6 6h12v12H6z" /></svg>;
  }

  if (preset === 'full') {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d="M8 4H4v4" /><path d="M16 4h4v4" /><path d="M20 16v4h-4" /><path d="M8 20H4v-4" /></svg>;
  }

  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
}

function createDownloadName(mimeType = pickMimeType() || 'video/webm') {
  return `studio-recorder-${new Date().toISOString().replace(/[:.]/g, '-')}.${extensionForMime(mimeType)}`;
}

const PREVIEW_CANVAS_CLASS = 'h-full w-full rounded-[24px] bg-slate-950 object-contain';

// Bitrate tuned per output size; keeps 1h recordings around 1.5-2.5 GB.
const VIDEO_BITRATE_BY_FORMAT: Record<StudioFormat, number> = {
  '16:9': 4_000_000,
  '9:16': 4_000_000,
  '1:1': 4_500_000,
};

function formatSeconds(seconds: number) {
  const hrs = Math.floor(seconds / 3600)
    .toString()
    .padStart(2, '0');
  const mins = Math.floor((seconds % 3600) / 60)
    .toString()
    .padStart(2, '0');
  const secs = Math.floor(seconds % 60)
    .toString()
    .padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }

  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function detectMediaDuration(blob: Blob) {
  return new Promise<number>((resolve) => {
    const url = URL.createObjectURL(blob);
    const element = document.createElement(blob.type.startsWith('audio') ? 'audio' : 'video');

    const cleanup = () => URL.revokeObjectURL(url);
    element.preload = 'metadata';
    element.onloadedmetadata = () => {
      const duration = Number.isFinite(element.duration) ? element.duration : 0;
      cleanup();
      resolve(duration);
    };
    element.onerror = () => {
      cleanup();
      resolve(0);
    };
    element.src = url;
  });
}

function StorageMeter({ info, onRequestPersistence }: { info: StorageEstimateInfo; onRequestPersistence: () => void }) {
  const ratio = Math.min(1, info.usageBytes / info.quotaBytes);
  const tone = ratio > 0.9 ? 'bg-orange-400' : ratio > 0.7 ? 'bg-amber-300' : 'bg-emerald-400';

  return (
    <div className="mb-4 rounded-2xl border border-white/8 bg-slate-950/35 px-4 py-3 text-xs text-slate-400">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          Almacenamiento local: <strong className="text-slate-200">{formatBytes(info.usageBytes)}</strong> de {formatBytes(info.quotaBytes)} disponibles
        </span>
        {info.persisted ? (
          <span className="text-emerald-300">Persistente</span>
        ) : (
          <button type="button" className="rounded-full border border-white/10 px-3 py-1 text-slate-200" onClick={onRequestPersistence}>
            Evitar que el navegador lo borre
          </button>
        )}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-label="Uso de almacenamiento local">
        <div className={`h-full ${tone}`} style={{ width: `${Math.max(1, ratio * 100)}%` }} />
      </div>
    </div>
  );
}

export default function StudioApp() {
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const captureRef = useRef<CaptureManager | null>(null);
  const mixerRef = useRef<AudioMixer | null>(null);
  const compositorRef = useRef<StreamCompositor | null>(null);
  const recorderRef = useRef<RecorderPipeline | null>(null);
  const toastIdRef = useRef(0);
  const latestUrlRef = useRef<string | null>(null);
  const recordingStateRef = useRef<RecorderState>('inactive');
  const stoppingRef = useRef(false);
  const activeRecordingRef = useRef<{ id: string; name: string; mimeType: string; format: StudioFormat; writer: AssetWriter | null } | null>(null);
  const lastCheckpointRef = useRef(0);
  const hotkeyHandlersRef = useRef({
    startRecording: async () => {},
    stopRecording: async () => {},
    togglePause: (_notify: boolean) => {},
    moveCameraTo: (_position: PositionPreset) => {},
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [cameras, setCameras] = useState<MediaDeviceOption[]>([]);
  const [mics, setMics] = useState<MediaDeviceOption[]>([]);
  const [selectedCamera, setSelectedCamera] = useState('');
  const [selectedMic, setSelectedMic] = useState('');
  const [recordingState, setRecordingState] = useState<RecorderState>('inactive');
  const [secondsRecorded, setSecondsRecorded] = useState(0);
  const [format, setFormat] = useState<StudioFormat>('16:9');
  const [shape, setShape] = useState<CameraShape>('circle');
  const [borderColor, setBorderColor] = useState('#22c55e');
  const [mirrorCamera, setMirrorCamera] = useState(true);
  const [cursorMode, setCursorMode] = useState<'always' | 'motion' | 'never'>('always');
  const [micGain, setMicGain] = useState(1);
  const [systemGain, setSystemGain] = useState(1);
  const [audioSourceMode, setAudioSourceMode] = useState<AudioSourceMode>('both');
  const [hasSystemAudio, setHasSystemAudio] = useState(false);
  const [activePosition, setActivePosition] = useState<PositionPreset>('bottom-right');
  const [cameraSize, setCameraSize] = useState<CameraSizePreset>('medium');
  const [cameraBackgroundMode, setCameraBackgroundMode] = useState<CameraBackgroundMode>('none');
  const [cameraBackgroundColor, setCameraBackgroundColor] = useState('#0f172a');
  const [latestRecordingUrl, setLatestRecordingUrl] = useState<string | null>(null);
  const [latestRecordingMime, setLatestRecordingMime] = useState('video/webm');
  const [view, setView] = useState<StudioView>('studio');
  const [editorAsset, setEditorAsset] = useState<EditorAsset | null>(null);
  const [editorSessionKey, setEditorSessionKey] = useState(0);
  const [recordings, setRecordings] = useState<RecordingMeta[]>([]);
  const [deviceAccess, setDeviceAccess] = useState<DeviceAccessState>({ camera: 'unsupported', microphone: 'unsupported' });
  const [probingDevices, setProbingDevices] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo | null>(null);

  const activePositionLabel = useMemo(
    () => POSITION_PRESETS.find((entry) => entry.value === activePosition)?.label ?? 'Inferior derecha',
    [activePosition],
  );

  // The compositor canvas lives outside React so it survives studio <-> editor switches.
  const mountPreview = useCallback((node: HTMLDivElement | null) => {
    previewContainerRef.current = node;
    if (node) {
      compositorRef.current?.mount(node, PREVIEW_CANVAS_CLASS);
    }
  }, []);

  useEffect(() => {
    const capture = new CaptureManager();
    const mixer = new AudioMixer();
    const compositor = new StreamCompositor();
    const recorder = new RecorderPipeline();

    captureRef.current = capture;
    mixerRef.current = mixer;
    compositorRef.current = compositor;
    recorderRef.current = recorder;

    compositor.setFormat(format);
    compositor.setCameraShape(shape);
    compositor.setBorderColor(borderColor);
    compositor.setMirror(mirrorCamera);
    compositor.setPositionPreset(activePosition);
    compositor.setCameraScale(1);
    compositor.setCameraDisplayMode('pip');
    compositor.setCameraBackground('none', cameraBackgroundColor);
    compositor.getCanvas().setAttribute('aria-label', 'Vista previa de la composicion');
    if (previewContainerRef.current) {
      compositor.mount(previewContainerRef.current, PREVIEW_CANVAS_CLASS);
    }

    const onDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    void refreshDevices();
    void refreshDeviceAccess();
    void (async () => {
      try {
        const recovered = await studioStorage.recoverInterruptedRecordings();
        if (recovered.length > 0) {
          addToast(`Se recupero ${recovered.length === 1 ? 'una grabacion interrumpida' : `${recovered.length} grabaciones interrumpidas`}.`, 'success');
        }
        await studioStorage.collectGarbage();
      } catch {
        // Recovery is best-effort.
      }
      await refreshRecordings();
    })();

    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      capture.stopAll();
      mixer.dispose();
      compositor.dispose();
      recorder.dispose();

      if (latestUrlRef.current) {
        URL.revokeObjectURL(latestUrlRef.current);
        latestUrlRef.current = null;
      }
    };
    // Mount-once: engines are created a single time; later changes flow through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const compositor = compositorRef.current;
    if (!compositor) {
      return;
    }

    if (recorderRef.current?.state !== 'inactive' && recorderRef.current?.state !== undefined) {
      return;
    }

    compositor.setFormat(format);
  }, [format]);

  useEffect(() => {
    const compositor = compositorRef.current;
    if (!compositor) {
      return;
    }

    compositor.setCameraShape(shape);
    compositor.setPositionPreset(activePosition);
  }, [shape, activePosition]);

  useEffect(() => {
    const nextScale = cameraSizeOptions.find((option) => option.value === cameraSize)?.scale ?? 1;
    const compositor = compositorRef.current;
    if (!compositor) {
      return;
    }

    compositor.setCameraDisplayMode(cameraSize === 'full' ? 'full' : 'pip');
    compositor.setCameraScale(nextScale);
  }, [cameraSize]);

  useEffect(() => {
    compositorRef.current?.setBorderColor(borderColor);
  }, [borderColor]);

  useEffect(() => {
    compositorRef.current?.setMirror(mirrorCamera);
  }, [mirrorCamera]);

  useEffect(() => {
    compositorRef.current?.setCameraBackground(cameraBackgroundMode, cameraBackgroundColor);
  }, [cameraBackgroundMode, cameraBackgroundColor]);

  useEffect(() => {
    mixerRef.current?.setMicGain(audioSourceMode === 'system' ? 0 : micGain);
  }, [audioSourceMode, micGain]);

  useEffect(() => {
    mixerRef.current?.setSystemGain(audioSourceMode === 'mic' ? 0 : systemGain);
  }, [audioSourceMode, systemGain]);

  useEffect(() => {
    if (recordingState !== 'recording') {
      return;
    }

    // Read the real elapsed time from the recorder; interval drift does not accumulate.
    const timer = window.setInterval(() => {
      const elapsedMs = recorderRef.current?.getElapsedMs() ?? 0;
      setSecondsRecorded(Math.floor(elapsedMs / 1000));

      // Persist progress so a crash can be recovered with a correct duration.
      const writer = activeRecordingRef.current?.writer;
      if (writer && performance.now() - lastCheckpointRef.current > 5000) {
        lastCheckpointRef.current = performance.now();
        void writer.checkpoint(Math.round(elapsedMs)).catch(() => undefined);
      }
    }, 250);

    return () => {
      window.clearInterval(timer);
    };
  }, [recordingState]);

  useEffect(() => {
    recordingStateRef.current = recordingState;
    if (recordingState === 'inactive') {
      return;
    }

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recordingState]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { startRecording, stopRecording, togglePause, moveCameraTo } = hotkeyHandlersRef.current;
      const recordingState = recordingStateRef.current;
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        if (recordingState === 'inactive') {
          void startRecording();
        } else {
          void stopRecording();
        }
      }

      // Only toggle the panel when nothing is focused, so Tab keeps working for keyboard navigation.
      const nothingFocused = !target || target === document.body || target === document.documentElement;
      if (event.key === 'Tab' && nothingFocused) {
        event.preventDefault();
        setSidebarOpen((current) => !current);
      }

      if (!isEditable && event.code === 'Space' && recordingState !== 'inactive') {
        event.preventDefault();
        togglePause(true);
      }

      if (event.altKey) {
        const index = Number.parseInt(event.key, 10);
        if (index >= 1 && index <= POSITION_PRESETS.length) {
          event.preventDefault();
          moveCameraTo(POSITION_PRESETS[index - 1].value);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function refreshDevices() {
    try {
      const capture = captureRef.current;
      if (!capture) {
        return;
      }

      const devices = await capture.enumerateDevices();
      setCameras(devices.cameras);
      setMics(devices.mics);
    } catch {
      addToast('No fue posible listar dispositivos del navegador.', 'error');
    }
  }

  async function refreshDeviceAccess() {
    try {
      const capture = captureRef.current;
      if (!capture) {
        return;
      }

      setDeviceAccess(await capture.getDeviceAccessState());
    } catch {
      setDeviceAccess({ camera: 'unsupported', microphone: 'unsupported' });
    }
  }

  async function probeDevices() {
    const capture = captureRef.current;
    if (!capture) {
      return;
    }

    try {
      setProbingDevices(true);
      await capture.requestDeviceAccess();
      await refreshDevices();
      await refreshDeviceAccess();
      addToast('Permisos de camara y microfono listos. Ya puedes seleccionar dispositivos.', 'success');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      if (name === 'NotAllowedError') {
        addToast('El navegador bloqueo camara o microfono. Debes conceder permisos para listar dispositivos.', 'error');
      } else {
        addToast('No fue posible detectar camara y microfono.', 'error');
      }
    } finally {
      setProbingDevices(false);
    }
  }

  async function probeCameraOnly() {
    const capture = captureRef.current;
    if (!capture) {
      return;
    }

    try {
      setProbingDevices(true);
      await capture.requestCameraAccess();
      await refreshDevices();
      await refreshDeviceAccess();
      addToast('Permiso de camara listo. Ya puedes elegir una camara.', 'success');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      addToast(name === 'NotAllowedError' ? 'El navegador bloqueo la camara.' : 'No fue posible detectar la camara.', 'error');
    } finally {
      setProbingDevices(false);
    }
  }

  async function probeMicOnly() {
    const capture = captureRef.current;
    if (!capture) {
      return;
    }

    try {
      setProbingDevices(true);
      await capture.requestMicrophoneAccess();
      await refreshDevices();
      await refreshDeviceAccess();
      addToast('Permiso de microfono listo. Ya puedes elegir entrada de audio.', 'success');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      addToast(name === 'NotAllowedError' ? 'El navegador bloqueo el microfono.' : 'No fue posible detectar el microfono.', 'error');
    } finally {
      setProbingDevices(false);
    }
  }

  async function refreshRecordings() {
    try {
      setRecordings(await studioStorage.listRecordings());
    } catch {
      addToast('No fue posible leer la biblioteca local.', 'error');
    }

    setStorageInfo(await mediaStore.estimate().catch(() => null));
  }

  function addToast(message: string, tone: Toast['tone']) {
    const id = ++toastIdRef.current;
    setToasts((current) => [...current, { id, message, tone }]);

    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3200);
  }

  function moveCameraTo(position: PositionPreset) {
    compositorRef.current?.setPositionPreset(position);
    setActivePosition(position);
  }

  async function handleScreenSelection() {
    try {
      const capture = captureRef.current;
      const compositor = compositorRef.current;
      const mixer = mixerRef.current;

      if (!capture || !compositor || !mixer) {
        return;
      }

      const stream = await capture.getScreenStream(cursorMode);
      compositor.setScreenStream(stream);

      const connectedSystemAudio = mixer.setSystemStream(stream);
      setHasSystemAudio(connectedSystemAudio);

      mixer.setSystemGain(audioSourceMode === 'mic' ? 0 : systemGain);

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        compositor.setScreenStream(null);
        mixer.setSystemStream(null);
        setHasSystemAudio(false);

        if (recordingStateRef.current !== 'inactive') {
          addToast('Se dejo de compartir la pantalla. Guardando la grabacion...', 'info');
          void hotkeyHandlersRef.current.stopRecording();
          return;
        }

        addToast('La captura de pantalla se detuvo.', 'info');
      });

      addToast(
        connectedSystemAudio
          ? 'Pantalla conectada con audio de sistema disponible.'
          : 'Pantalla conectada. Si el navegador no entrega audio de sistema, seguiremos con el microfono.',
        'success',
      );
      await refreshDevices();
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      if (name !== 'NotAllowedError') {
        addToast('No fue posible capturar la pantalla.', 'error');
      }
    }
  }

  async function handleCameraChange(deviceId: string) {
    setSelectedCamera(deviceId);

    try {
      const capture = captureRef.current;
      const compositor = compositorRef.current;

      if (!capture || !compositor) {
        return;
      }

      if (!deviceId) {
        compositor.setCameraStream(null);
        return;
      }

      const stream = await capture.getCameraStream(deviceId);
      compositor.setCameraStream(stream);
      addToast('Camara conectada al set.', 'success');
      await refreshDevices();
    } catch {
      setSelectedCamera('');
      addToast('No fue posible encender la camara.', 'error');
    }
  }

  async function handleMicChange(deviceId: string) {
    setSelectedMic(deviceId);

    try {
      const capture = captureRef.current;
      const mixer = mixerRef.current;

      if (!capture || !mixer) {
        return;
      }

      if (!deviceId) {
        mixer.setMicStream(null);
        return;
      }

      const stream = await capture.getMicStream(deviceId);
      mixer.setMicStream(stream);
      addToast('Microfono conectado.', 'success');
      await refreshDevices();
    } catch {
      setSelectedMic('');
      addToast('No fue posible activar el microfono.', 'error');
    }
  }

  async function startRecording() {
    const capture = captureRef.current;
    const compositor = compositorRef.current;
    const mixer = mixerRef.current;
    const recorder = recorderRef.current;

    if (!capture?.screenStream || !compositor || !mixer || !recorder) {
      addToast('Selecciona primero una pantalla para grabar.', 'error');
      return;
    }

    if (audioSourceMode === 'system' && !hasSystemAudio) {
      addToast('La fuente actual no entrega audio de sistema. Comparte una pestana con audio o cambia a microfono.', 'error');
      return;
    }

    if (audioSourceMode !== 'system' && !selectedMic) {
      addToast('No hay microfono activo. La grabacion continuara sin voz.', 'info');
    }

    if (audioSourceMode === 'both' && !hasSystemAudio) {
      addToast('Audio de sistema no disponible en esta fuente. Se grabara el microfono si esta activo.', 'info');
    }

    const mimeType = pickMimeType() || 'video/webm';
    const recordingId = `rec-${Date.now()}`;
    const recordingName = createDownloadName(mimeType);
    let writer: AssetWriter | null = null;

    try {
      void mediaStore.requestPersistence();
      // Stream chunks straight to disk: bounded memory and crash recovery.
      writer = await mediaStore.createWriter({
        name: recordingName,
        mimeType,
        extra: { kind: 'recording', recordingId, format },
      });
    } catch (error) {
      addToast(`Grabando en memoria: no se pudo preparar el almacenamiento local (${describeStorageError(error)}).`, 'info');
    }

    try {
      await mixer.resume();
      activeRecordingRef.current = { id: recordingId, name: recordingName, mimeType, format, writer };
      lastCheckpointRef.current = performance.now();
      const activeWriter = writer;
      recorder.start(compositor.getStream(30), mixer.getMixedTrack(), {
        videoBitsPerSecond: VIDEO_BITRATE_BY_FORMAT[format],
        audioBitsPerSecond: 128_000,
        timesliceMs: 1000,
        onChunk: activeWriter ? (chunk) => activeWriter.write(chunk) : undefined,
        onError: (error) => {
          addToast(`Error del grabador: ${error.message}. Guardando lo grabado...`, 'error');
          void hotkeyHandlersRef.current.stopRecording();
        },
      });
      setSecondsRecorded(0);
      setRecordingState('recording');
      addToast('Grabacion iniciada.', 'success');
    } catch {
      activeRecordingRef.current = null;
      await writer?.abort().catch(() => undefined);
      addToast('No fue posible iniciar la grabacion.', 'error');
    }
  }

  async function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder) {
      return;
    }

    if (stoppingRef.current) {
      return;
    }

    const active = activeRecordingRef.current;
    if (!active) {
      return;
    }

    stoppingRef.current = true;
    activeRecordingRef.current = null;
    let result: Awaited<ReturnType<RecorderPipeline['stop']>> = null;
    try {
      result = await recorder.stop();
    } catch (error) {
      addToast(`La grabacion tuvo un problema al guardarse: ${describeStorageError(error)}`, 'error');
    } finally {
      stoppingRef.current = false;
      setRecordingState('inactive');
    }

    let durationMs = result?.durationMs ?? Math.round(recorder.getElapsedMs());
    let blob: Blob | null = null;
    let assetId: string | null = null;

    try {
      if (active.writer) {
        const asset = await active.writer.finish({ durationMs });
        assetId = asset.id;
        blob = await mediaStore.getFile(asset.id);
      } else if (result?.blob) {
        blob = result.blob;
        assetId = (await mediaStore.putBlob(blob, { name: active.name, durationMs, extra: { kind: 'recording', recordingId: active.id, format: active.format } })).id;
      }
    } catch (error) {
      addToast(`No fue posible cerrar el archivo local: ${describeStorageError(error)}. Se intentara recuperar al recargar.`, 'error');
      blob ??= result?.blob ?? null;
    }

    if (!blob) {
      return;
    }

    if (durationMs <= 0) {
      durationMs = Math.round((await detectMediaDuration(blob)) * 1000);
    }

    if (latestUrlRef.current) {
      URL.revokeObjectURL(latestUrlRef.current);
    }

    const url = URL.createObjectURL(blob);
    latestUrlRef.current = url;
    setLatestRecordingUrl(url);
    setLatestRecordingMime(blob.type || active.mimeType);
    setSecondsRecorded(Math.floor(durationMs / 1000));

    if (assetId) {
      try {
        await studioStorage.saveRecording({
          id: active.id,
          name: active.name,
          createdAt: new Date().toISOString(),
          durationMs,
          mimeType: blob.type || active.mimeType,
          sizeBytes: blob.size,
          format: active.format,
          assetId,
        });
        await refreshRecordings();
      } catch (error) {
        addToast(`No fue posible guardar la grabacion en la biblioteca local: ${describeStorageError(error)}`, 'error');
      }
    }

    setEditorAsset({ blob, assetId: assetId ?? undefined, name: active.name, format: active.format, durationSeconds: durationMs / 1000 });
    setEditorSessionKey((current) => current + 1);
    addToast('Grabacion lista. Puedes revisarla o abrirla en el editor.', 'success');
  }

  async function openRecordingInEditor(recordingId: string) {
    try {
      const recording = await studioStorage.getRecording(recordingId);
      if (!recording) {
        addToast('La grabacion solicitada ya no existe.', 'error');
        await refreshRecordings();
        return;
      }

      if (latestUrlRef.current) {
        URL.revokeObjectURL(latestUrlRef.current);
      }

      const url = URL.createObjectURL(recording.blob);
      latestUrlRef.current = url;
      setLatestRecordingUrl(url);
      setLatestRecordingMime(recording.mimeType);
      setEditorAsset({
        blob: recording.blob,
        assetId: recording.assetId,
        name: recording.name,
        format: recording.format ?? '16:9',
        durationSeconds: recording.durationMs / 1000,
      });
      setEditorSessionKey((current) => current + 1);
      setView('editor');
      addToast('Grabacion cargada desde la biblioteca local.', 'success');
    } catch {
      addToast('No fue posible abrir la grabacion guardada.', 'error');
    }
  }

  async function deleteRecording(recordingId: string) {
    try {
      await studioStorage.deleteRecording(recordingId);
      await refreshRecordings();
      addToast('Grabacion eliminada de la biblioteca local.', 'success');
    } catch {
      addToast('No fue posible eliminar la grabacion.', 'error');
    }
  }

  async function clearLocalData() {
    const confirmed = window.confirm('Esto borrara grabaciones y proyectos guardados localmente en este navegador.');
    if (!confirmed) {
      return;
    }

    try {
      await studioStorage.clearAll();
      setRecordings([]);
      setStorageInfo(await mediaStore.estimate().catch(() => null));
      addToast('Biblioteca local borrada por completo.', 'success');
    } catch {
      addToast('No fue posible borrar los datos locales.', 'error');
    }
  }

  function togglePause(notify: boolean) {
    const recorder = recorderRef.current;
    if (!recorder) {
      return;
    }

    if (recorder.state === 'recording') {
      recorder.pause();
      setRecordingState('paused');
      if (notify) addToast('Grabacion en pausa.', 'info');
    } else if (recorder.state === 'paused') {
      recorder.resume();
      setRecordingState('recording');
      if (notify) addToast('Grabacion reanudada.', 'success');
    }
  }

  // Window listeners read the latest handlers through this ref (no stale closures).
  hotkeyHandlersRef.current = { startRecording, stopRecording, togglePause, moveCameraTo };

  const recordButtonLabel =
    recordingState === 'inactive' ? 'Grabar' : recordingState === 'recording' ? 'Detener' : 'Detener';

  const deviceSummary = useMemo(() => {
    const cameraReady = cameras.length > 0;
    const micReady = mics.length > 0;
    const tone: DeviceStatusTone = cameraReady || micReady ? 'ready' : probingDevices ? 'warning' : 'idle';
    const text = cameraReady || micReady
      ? `${cameras.length} camaras · ${mics.length} microfonos detectados`
      : 'Autoriza camara y microfono para ver dispositivos reales';
    return { tone, text };
  }, [cameras.length, mics.length, probingDevices]);

  const permissionLabel = useMemo(() => {
    const parts = [
      `Camara: ${deviceAccess.camera}`,
      `Microfono: ${deviceAccess.microphone}`,
    ];
    return parts.join(' · ');
  }, [deviceAccess]);

  const audioModeLabel = useMemo(() => {
    return audioSourceOptions.find((option) => option.value === audioSourceMode)?.label ?? 'Mic + sistema';
  }, [audioSourceMode]);

  const cameraSizeLabel = useMemo(() => {
    return cameraSizeOptions.find((option) => option.value === cameraSize)?.label ?? 'Normal';
  }, [cameraSize]);

  if (view === 'editor') {
    return (
      <>
        <StudioEditor initialAsset={editorAsset} sessionKey={editorSessionKey} onBackToStudio={() => setView('studio')} />

        <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-3">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={[
                'rounded-2xl border px-4 py-3 text-sm shadow-xl backdrop-blur',
                toast.tone === 'success'
                  ? 'border-emerald-300/20 bg-emerald-400/14 text-emerald-50'
                  : toast.tone === 'error'
                    ? 'border-orange-300/25 bg-orange-400/14 text-orange-50'
                    : 'border-sky-300/20 bg-sky-400/14 text-sky-50',
              ].join(' ')}
            >
              {toast.message}
            </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="relative grid min-h-[calc(100vh-8rem)] gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
      <aside
        className={[
          'glass rounded-[28px] border px-5 py-5 transition duration-300',
          sidebarOpen ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-6 opacity-0 lg:pointer-events-auto lg:translate-x-0 lg:opacity-100',
        ].join(' ')}
      >
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-emerald-300">Streaming Studio</p>
            <h2 className="mt-2 text-xl font-semibold text-white">Set de grabacion local</h2>
          </div>
          <button
            type="button"
            className="rounded-full border border-white/10 px-3 py-2 text-xs text-slate-200 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          >
            Cerrar
          </button>
        </div>

        <div className="space-y-5">
          <section className="rounded-3xl border border-white/8 bg-white/3 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Fuentes</h3>
              <span className="text-xs text-slate-400">3 pasos para grabar</span>
            </div>
            <div className="grid gap-3">
              <button type="button" className="btn-primary w-full" onClick={handleScreenSelection}>
                Elegir pantalla
              </button>
              <button
                type="button"
                className="rounded-full border border-white/12 bg-slate-950/45 px-4 py-3 text-sm font-semibold text-slate-100 transition hover:border-sky-300/40 hover:text-white disabled:opacity-50"
                onClick={() => void probeDevices()}
                disabled={probingDevices}
              >
                {probingDevices ? 'Detectando dispositivos...' : 'Detectar camara y microfono'}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="rounded-full border border-white/10 bg-slate-950/35 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-300/40 disabled:opacity-50"
                  onClick={() => void probeCameraOnly()}
                  disabled={probingDevices}
                >
                  Solo camara
                </button>
                <button
                  type="button"
                  className="rounded-full border border-white/10 bg-slate-950/35 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-sky-300/40 disabled:opacity-50"
                  onClick={() => void probeMicOnly()}
                  disabled={probingDevices}
                >
                  Solo microfono
                </button>
              </div>
            </div>
            <div
              className={[
                'mt-4 rounded-2xl border px-3 py-3 text-sm',
                deviceSummary.tone === 'ready'
                  ? 'border-emerald-300/20 bg-emerald-400/10 text-emerald-100'
                  : deviceSummary.tone === 'warning'
                    ? 'border-amber-300/20 bg-amber-400/10 text-amber-100'
                    : 'border-white/8 bg-slate-950/35 text-slate-300',
              ].join(' ')}
            >
              <strong className="block text-white">Estado de dispositivos</strong>
              <span className="mt-1 block">{deviceSummary.text}</span>
              <span className="mt-2 block text-xs text-slate-400">{permissionLabel}</span>
            </div>
            <div className="mt-4 space-y-4 text-sm">
              <label className="block">
                <span className="mb-2 block text-slate-300">Camara</span>
                <select
                  value={selectedCamera}
                  onChange={(event) => void handleCameraChange(event.target.value)}
                  disabled={cameras.length === 0}
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3 text-slate-100 outline-none"
                >
                  <option value="">Desactivada</option>
                  {cameras.map((camera) => (
                    <option key={camera.deviceId} value={camera.deviceId}>
                      {camera.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-2 block text-slate-300">Microfono</span>
                <select
                  value={selectedMic}
                  onChange={(event) => void handleMicChange(event.target.value)}
                  disabled={mics.length === 0}
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3 text-slate-100 outline-none"
                >
                  <option value="">Desactivado</option>
                  {mics.map((mic) => (
                    <option key={mic.deviceId} value={mic.deviceId}>
                      {mic.label}
                    </option>
                  ))}
                </select>
              </label>

              {cameras.length === 0 || mics.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-white/10 bg-slate-950/20 px-3 py-3 text-xs leading-6 text-slate-400">
                  Si no ves los nombres del equipo, pulsa <strong className="text-slate-200">Detectar camara y microfono</strong>.
                  Algunos navegadores no exponen dispositivos hasta que autorizas permisos.
                </p>
              ) : null}

              <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/8 bg-slate-950/35 px-3 py-3 text-slate-200">
                <span>Espejo de camara</span>
                <input
                  type="checkbox"
                  checked={mirrorCamera}
                  onChange={(event) => setMirrorCamera(event.target.checked)}
                  className="h-4 w-4 accent-emerald-400"
                />
              </label>
            </div>
          </section>

          <section className="rounded-3xl border border-white/8 bg-white/3 p-4">
            <h3 className="text-sm font-semibold text-white">Formato y estilo</h3>
            <div className="mt-4 grid gap-3">
              <div className="grid grid-cols-3 gap-2">
                {formatOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setFormat(option.value)}
                    disabled={recordingState !== 'inactive'}
                    title={recordingState !== 'inactive' ? 'No se puede cambiar el formato durante la grabacion' : undefined}
                    className={[
                      'rounded-2xl border px-3 py-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
                      format === option.value
                        ? 'border-emerald-300/60 bg-emerald-400/12 text-white'
                        : 'border-white/10 bg-slate-950/35 text-slate-300 hover:border-white/20',
                    ].join(' ')}
                  >
                    <span className="block font-semibold">{option.label}</span>
                    <span className="mt-1 block text-xs text-slate-400">{option.hint}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {shapeOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setShape(option.value)}
                    className={[
                      'rounded-2xl border px-3 py-3 text-sm transition',
                      shape === option.value
                        ? 'border-sky-300/60 bg-sky-400/12 text-white'
                        : 'border-white/10 bg-slate-950/35 text-slate-300 hover:border-white/20',
                    ].join(' ')}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <label className="block">
                <span className="mb-2 block text-sm text-slate-300">Color de borde</span>
                <input
                  type="color"
                  value={borderColor}
                  onChange={(event) => setBorderColor(event.target.value)}
                  className="h-12 w-full rounded-2xl border border-white/10 bg-slate-950/70 p-2"
                />
              </label>
            </div>
          </section>

          <section className="rounded-3xl border border-white/8 bg-white/3 p-4">
            <h3 className="text-sm font-semibold text-white">Audio y cursor</h3>
            <div className="mt-4 space-y-3 text-sm">
              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-slate-300">Fuente de audio</span>
                  <span className="text-[11px] text-slate-500">{audioModeLabel}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {audioSourceOptions.map((option) => {
                    const unavailableSystemOnly = option.value === 'system' && !hasSystemAudio;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setAudioSourceMode(option.value)}
                        title={option.hint}
                        className={[
                          'rounded-2xl border px-2 py-2 text-center text-xs font-medium transition',
                          audioSourceMode === option.value
                            ? 'border-emerald-300/60 bg-emerald-400/12 text-white'
                            : 'border-white/10 bg-slate-950/35 text-slate-300 hover:border-white/20',
                          unavailableSystemOnly ? 'opacity-70' : '',
                        ].join(' ')}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="rounded-2xl border border-white/8 bg-slate-950/35 px-3 py-3">
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
                    <span>Mic</span>
                    <span>{Math.round(micGain * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.1"
                    value={micGain}
                    onChange={(event) => setMicGain(Number(event.target.value))}
                    disabled={audioSourceMode === 'system'}
                    className="w-full accent-emerald-400"
                  />
                </label>

                <label className="rounded-2xl border border-white/8 bg-slate-950/35 px-3 py-3">
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
                    <span>Sistema</span>
                    <span>{Math.round(systemGain * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.1"
                    value={systemGain}
                    onChange={(event) => setSystemGain(Number(event.target.value))}
                    disabled={audioSourceMode === 'mic'}
                    className="w-full accent-sky-400"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
                <div className="rounded-2xl border border-white/8 bg-slate-950/35 px-3 py-3 text-xs text-slate-300">
                  <strong className="block text-sm text-white">Audio activo: {audioModeLabel}</strong>
                  <span className={hasSystemAudio ? 'text-emerald-300' : 'text-amber-300'}>
                    {hasSystemAudio
                      ? 'Disponible en la fuente actual.'
                      : audioSourceMode === 'system'
                        ? 'La fuente actual no entrega audio de sistema.'
                        : 'Si no existe audio del sistema, se usara el microfono activo.'}
                  </span>
                </div>

                <label className="rounded-2xl border border-white/8 bg-slate-950/35 px-3 py-3">
                  <span className="mb-2 block text-xs text-slate-300">Cursor</span>
                  <select
                    value={cursorMode}
                    onChange={(event) => setCursorMode(event.target.value as 'always' | 'motion' | 'never')}
                    className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none"
                  >
                    <option value="always">Siempre visible</option>
                    <option value="motion">Solo al moverlo</option>
                    <option value="never">Oculto</option>
                  </select>
                </label>
              </div>
            </div>
          </section>
        </div>
      </aside>

      <section className="space-y-5">
        <div className="glass rounded-[30px] border px-4 py-4 sm:px-6 sm:py-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-sky-300">Preview = export final</p>
              <h1 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">Estudio streaming sin registro</h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="rounded-full border border-white/10 px-4 py-2 text-sm text-slate-200 lg:hidden"
                onClick={() => setSidebarOpen((current) => !current)}
              >
                Ajustes
              </button>

              <span className="rounded-full border border-white/10 bg-slate-950/45 px-4 py-2 text-sm text-slate-200">
                {formatSeconds(secondsRecorded)}
              </span>
              <button
                type="button"
                className={[
                  'inline-flex items-center justify-center rounded-full px-5 py-3 text-sm font-semibold transition',
                  recordingState === 'inactive'
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-amber-400 text-slate-950 hover:bg-amber-300',
                ].join(' ')}
                onClick={() => {
                  if (recordingState === 'inactive') {
                    void startRecording();
                  } else {
                    void stopRecording();
                  }
                }}
              >
                {recordButtonLabel}
              </button>
              <button
                type="button"
                className="rounded-full border border-white/10 px-4 py-3 text-sm font-semibold text-slate-200 disabled:opacity-40"
                disabled={recordingState === 'inactive'}
                onClick={() => togglePause(false)}
              >
                {recordingState === 'paused' ? 'Reanudar' : 'Pausar'}
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-[28px] border border-white/8 bg-[#020617] p-3 shadow-[0_25px_120px_rgba(0,0,0,0.45)]">
            <div ref={mountPreview} className="aspect-video w-full" />
          </div>

          <div className="mt-4 grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
            <div className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">Camara junto al preview</h2>
                  <p className="mt-1 text-xs text-slate-400">Posicion activa: {activePositionLabel} · Tamano: {cameraSizeLabel}</p>
                </div>
                <span className="rounded-full border border-white/8 px-3 py-1 text-[11px] text-slate-400">Alt + 1..8</span>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2">
                {POSITION_PRESETS.map((preset, index) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => moveCameraTo(preset.value)}
                    title={`${preset.label} · Alt + ${index + 1}`}
                    aria-label={`${preset.label}. Atajo Alt + ${index + 1}`}
                    className={[
                      'flex items-center justify-center rounded-2xl border px-3 py-3 transition',
                      activePosition === preset.value
                        ? 'border-emerald-300/60 bg-emerald-400/12 text-white'
                        : 'border-white/10 bg-slate-950/35 text-slate-300 hover:border-white/20',
                    ].join(' ')}
                  >
                    <CameraPresetIcon position={preset.value} />
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">Tamano de camara</h2>
                  <p className="mt-1 text-xs text-slate-400">Achica, agranda o deja la camara casi completa para enfocar mejor.</p>
                  <p className="mt-1 text-[11px] text-slate-500">En completa se oculta la forma para simular una segunda camara en vivo.</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                {cameraSizeOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setCameraSize(option.value)}
                    className={[
                      'flex items-center gap-2 rounded-2xl border px-3 py-3 text-left text-sm transition',
                      cameraSize === option.value
                        ? 'border-sky-300/60 bg-sky-400/12 text-white'
                        : 'border-white/10 bg-slate-950/35 text-slate-300 hover:border-white/20',
                    ].join(' ')}
                  >
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-black/20">
                      <CameraSizeIcon preset={option.value} />
                    </span>
                    <span>
                      <span className="block font-medium">{option.label}</span>
                      <span className="block text-xs text-slate-400">{option.shortLabel}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4 xl:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">Fondo de camara</h2>
                  <p className="mt-1 text-xs text-slate-400">Pensado para presentarte en camara completa: fondo real, difuso, corporativo o color solido.</p>
                </div>
                {cameraSize !== 'full' ? (
                  <span className="rounded-full border border-amber-300/20 bg-amber-400/10 px-3 py-1 text-[11px] text-amber-100">Activa mejor con Completa</span>
                ) : null}
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-4">
                {cameraBackgroundOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    title={option.hint}
                    onClick={() => setCameraBackgroundMode(option.value)}
                    className={[
                      'rounded-2xl border px-3 py-3 text-left text-sm transition',
                      cameraBackgroundMode === option.value
                        ? 'border-emerald-300/60 bg-emerald-400/12 text-white'
                        : 'border-white/10 bg-slate-950/35 text-slate-300 hover:border-white/20',
                    ].join(' ')}
                  >
                    <span className="block font-medium">{option.label}</span>
                    <span className="mt-1 block text-xs text-slate-500">{option.hint}</span>
                  </button>
                ))}
              </div>

              {cameraBackgroundMode === 'solid' ? (
                <label className="mt-4 block max-w-xs">
                  <span className="mb-2 block text-xs text-slate-300">Color de fondo</span>
                  <input
                    type="color"
                    value={cameraBackgroundColor}
                    onChange={(event) => setCameraBackgroundColor(event.target.value)}
                    className="h-12 w-full rounded-2xl border border-white/10 bg-slate-950/70 p-2"
                  />
                </label>
              ) : null}
            </div>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4">
              <h2 className="text-sm font-semibold text-white">Atajos del set</h2>
              <ul className="mt-3 grid gap-3 text-sm text-slate-300 md:grid-cols-2">
                {hotkeyLabels.map((entry) => (
                  <li key={entry.combo} className="rounded-2xl border border-white/6 bg-white/3 px-3 py-3">
                    <strong className="block text-white">{entry.combo}</strong>
                    <span className="mt-1 block text-slate-400">{entry.action}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4">
              <h2 className="text-sm font-semibold text-white">Estado del flujo</h2>
              <ul className="mt-3 space-y-3 text-sm text-slate-300">
                <li className="flex items-center justify-between rounded-2xl border border-white/6 bg-white/3 px-3 py-3">
                  <span>Pantalla</span>
                  <strong className="text-white">{captureRef.current?.screenStream ? 'Lista' : 'Pendiente'}</strong>
                </li>
                <li className="flex items-center justify-between rounded-2xl border border-white/6 bg-white/3 px-3 py-3">
                  <span>Camara</span>
                  <strong className="text-white">{selectedCamera ? 'Activa' : cameras.length > 0 ? 'Lista para elegir' : 'Sin permisos'}</strong>
                </li>
                <li className="flex items-center justify-between rounded-2xl border border-white/6 bg-white/3 px-3 py-3">
                  <span>Audio</span>
                  <strong className="text-white">
                    {audioSourceMode === 'system'
                      ? hasSystemAudio ? 'Sistema listo' : 'Sistema no disponible'
                      : selectedMic || hasSystemAudio ? audioModeLabel : mics.length > 0 ? 'Mic disponible' : 'Sin permisos'}
                  </strong>
                </li>
                <li className="flex items-center justify-between rounded-2xl border border-white/6 bg-white/3 px-3 py-3">
                  <span>Grabacion</span>
                  <strong className="text-white">
                    {recordingState === 'inactive'
                      ? 'Lista para iniciar'
                      : recordingState === 'paused'
                        ? 'En pausa'
                        : 'Grabando'}
                  </strong>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="glass rounded-[30px] border px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-emerald-300">Biblioteca local</p>
              <h2 className="mt-2 text-xl font-semibold text-white">Grabacion lista para entrar a timeline</h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-400">
                Al detener el set, podras revisar la grabacion y decidir si quieres abrirla en el editor multipista. Desde ahi ya puedes sumar pistas,
                ordenar clips, recortar, mezclar audio, importar imagenes y exportar WebM o MP4.
              </p>
            </div>
            <button type="button" className="rounded-full border border-orange-300/20 px-4 py-2 text-sm text-orange-200" onClick={() => void clearLocalData()}>
              Borrar todo local
            </button>
          </div>

          {latestRecordingUrl ? (
            <div className="mt-5 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
              <div className="overflow-hidden rounded-[24px] border border-white/8 bg-black">
                <video src={latestRecordingUrl} controls className="aspect-video w-full" />
              </div>
              <div className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4 text-sm text-slate-300">
                <h3 className="text-base font-semibold text-white">Ultima grabacion</h3>
                <p className="mt-3">Se genero localmente en el navegador. No se envio a ningun servidor.</p>
                <p className="mt-2 text-slate-400">Formato detectado: {latestRecordingMime}</p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <a href={latestRecordingUrl} download={createDownloadName(latestRecordingMime)} className="btn-primary">
                    Descargar de nuevo
                  </a>
                  <button type="button" className="btn-secondary" onClick={() => setView('editor')}>
                    Editar en timeline
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 rounded-[24px] border border-dashed border-white/12 bg-slate-950/25 px-4 py-8 text-sm text-slate-400">
              Tu grabacion aparecera aqui apenas detengas el set. Podras revisarla, descargarla o abrirla en el editor.
            </div>
          )}

          <div className="mt-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-white">Biblioteca local de grabaciones</h3>
              <span className="rounded-full border border-white/10 bg-slate-950/35 px-4 py-2 text-sm text-slate-300">
                {recordings.length} guardadas
              </span>
            </div>
            {storageInfo && storageInfo.quotaBytes > 0 ? (
              <StorageMeter info={storageInfo} onRequestPersistence={async () => {
                const granted = await mediaStore.requestPersistence();
                addToast(granted ? 'El navegador conservara tus datos locales.' : 'El navegador no concedio almacenamiento persistente.', granted ? 'success' : 'info');
                setStorageInfo(await mediaStore.estimate().catch(() => null));
              }} />
            ) : null}

            {recordings.length === 0 ? (
              <div className="rounded-[24px] border border-dashed border-white/12 bg-slate-950/20 px-4 py-8 text-sm text-slate-400">
                Todavia no hay grabaciones guardadas en este navegador.
              </div>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {recordings.map((recording) => (
                  <article key={recording.id} className="rounded-[24px] border border-white/8 bg-slate-950/35 p-4 text-sm text-slate-300">
                    <strong className="block text-base text-white">{recording.name}</strong>
                    <p className="mt-2 text-slate-400">{new Date(recording.createdAt).toLocaleString()}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-400">
                      <span>{formatSeconds(recording.durationMs / 1000)}</span>
                      <span>{formatBytes(recording.sizeBytes)}</span>
                      <span>{recording.mimeType}</span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button type="button" className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-2 text-xs text-emerald-100" onClick={() => void openRecordingInEditor(recording.id)}>
                        Abrir en editor
                      </button>
                      <button type="button" className="rounded-full border border-white/10 px-3 py-2 text-xs text-slate-200" onClick={async () => {
                        const entry = await studioStorage.getRecording(recording.id);
                        if (!entry) {
                          addToast('La grabacion ya no existe.', 'error');
                          await refreshRecordings();
                          return;
                        }
                        const downloadUrl = URL.createObjectURL(entry.blob);
                        const link = document.createElement('a');
                        link.href = downloadUrl;
                        link.download = entry.name;
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
                      }}>
                        Descargar
                      </button>
                      <button type="button" className="rounded-full border border-orange-300/20 px-3 py-2 text-xs text-orange-200" onClick={() => void deleteRecording(recording.id)}>
                        Eliminar
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-3">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={[
              'rounded-2xl border px-4 py-3 text-sm shadow-xl backdrop-blur',
              toast.tone === 'success'
                ? 'border-emerald-300/20 bg-emerald-400/14 text-emerald-50'
                : toast.tone === 'error'
                  ? 'border-orange-300/25 bg-orange-400/14 text-orange-50'
                  : 'border-sky-300/20 bg-sky-400/14 text-sky-50',
            ].join(' ')}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}
