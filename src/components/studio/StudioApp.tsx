import { getLocale, routeFor, t } from '../../i18n';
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
import { Icon, type AppIconName } from '../ui/Icon';
import { ShortcutsDialog } from '../ui/ShortcutsDialog';
import { TooltipLayer } from '../ui/TooltipLayer';
import { STUDIO_SHORTCUTS } from '../../features/shortcuts';

type RecorderState = 'inactive' | 'recording' | 'paused';
type Toast = { id: number; message: string; tone: 'success' | 'error' | 'info' };
type StudioView = 'studio' | 'editor';
type AudioSourceMode = 'both' | 'mic' | 'system';
type CameraSizePreset = 'small' | 'medium' | 'large' | 'full';

const formatOptions: Array<{ value: StudioFormat; label: string; hint: string }> = [
  { value: '16:9', label: '16:9', hint: t('YouTube y cursos horizontales') },
  { value: '9:16', label: '9:16', hint: t('Reels, Shorts y vertical') },
  { value: '1:1', label: '1:1', hint: t('Miniaturas y promos cuadradas') },
  { value: '4:5', label: '4:5', hint: t('Feed de Instagram y Facebook') },
];

const shapeOptions: Array<{ value: CameraShape; label: string }> = [
  { value: 'circle', label: t('Circular') },
  { value: 'square', label: t('Cuadrada') },
  { value: 'vertical', label: t('Vertical') },
];

const audioSourceOptions: Array<{ value: AudioSourceMode; label: string; hint: string }> = [
  { value: 'both', label: t('Mic + sistema'), hint: t('Mezcla voz y audio compartido si existe') },
  { value: 'mic', label: t('Solo microfono'), hint: t('Usa solo tu voz o dispositivo externo') },
  { value: 'system', label: t('Solo sistema'), hint: t('Usa solo audio de pantalla/pestana') },
];

const hotkeyLabels = STUDIO_SHORTCUTS.flatMap((group) => group.shortcuts).map((shortcut) => ({ combo: shortcut.keys, action: shortcut.action }));

const cameraSizeOptions: Array<{ value: CameraSizePreset; label: string; shortLabel: string; scale: number }> = [
  { value: 'small', label: t('Achicar'), shortLabel: '-', scale: 0.8 },
  { value: 'medium', label: t('Normal'), shortLabel: '1x', scale: 1 },
  { value: 'large', label: t('Agrandar'), shortLabel: '+', scale: 1.35 },
  { value: 'full', label: t('Completa'), shortLabel: t('Full'), scale: 1 },
];

const cameraBackgroundOptions: Array<{ value: CameraBackgroundMode; label: string; hint: string }> = [
  { value: 'none', label: t('Real'), hint: t('Usa la camara sin escenario extra') },
  { value: 'blur', label: t('Difuso'), hint: t('Fondo difuso basado en la camara') },
  { value: 'corporate', label: t('Corporativo'), hint: t('Escenario grafico para presentaciones') },
  { value: 'solid', label: t('Color'), hint: t('Fondo solido personalizable') },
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
  '4:5': 5_000_000,
};

/** Small JPEG data URL of the current composition, used as a library poster. */
function captureThumbnail(source: HTMLCanvasElement | null) {
  if (!source || source.width === 0) {
    return null;
  }

  try {
    const width = 320;
    const height = Math.round((source.height / source.width) * width);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.drawImage(source, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}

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
          {t('Almacenamiento local:')} <strong className="text-slate-200">{formatBytes(info.usageBytes)}</strong> {t('de')} {formatBytes(info.quotaBytes)} {t('disponibles')}
        </span>
        {info.persisted ? (
          <span className="text-emerald-300">{t('Persistente')}</span>
        ) : (
          <button type="button" className="rounded-full border border-white/10 px-3 py-1 text-slate-200" onClick={onRequestPersistence} title={t('Pide al navegador que no borre tus grabaciones cuando falte espacio en el disco')}>
            {t('Evitar que el navegador lo borre')}
          </button>
        )}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-label={t('Uso de almacenamiento local')}>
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
  const startingRef = useRef(false);
  const activeRecordingRef = useRef<{ id: string; name: string; mimeType: string; format: StudioFormat; writer: AssetWriter | null } | null>(null);
  const lastCheckpointRef = useRef(0);
  const hotkeyHandlersRef = useRef({
    startRecording: async () => {},
    stopRecording: async () => {},
    togglePause: (_notify: boolean) => {},
    moveCameraTo: (_position: PositionPreset) => {},
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceOption[]>([]);
  const [mics, setMics] = useState<MediaDeviceOption[]>([]);
  const [selectedCamera, setSelectedCamera] = useState('');
  const [selectedMic, setSelectedMic] = useState('');
  const [speakers, setSpeakers] = useState<MediaDeviceOption[]>([]);
  const [devicesHidden, setDevicesHidden] = useState({ camera: false, microphone: false });
  // Read by device events (unplug, permission change), which outlive a render.
  const selectedDevicesRef = useRef({ camera: '', mic: '' });
  selectedDevicesRef.current = { camera: selectedCamera, mic: selectedMic };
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
  const viewRef = useRef<StudioView>('studio');
  viewRef.current = view;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const [studioTab, setStudioTab] = useState<'set' | 'library'>('set');
  const [screenReady, setScreenReady] = useState(false);
  const [editorAsset, setEditorAsset] = useState<EditorAsset | null>(null);
  const [editorSessionKey, setEditorSessionKey] = useState(0);
  const [recordings, setRecordings] = useState<RecordingMeta[]>([]);
  const [deviceAccess, setDeviceAccess] = useState<DeviceAccessState>({ camera: 'unsupported', microphone: 'unsupported' });
  const [probingDevices, setProbingDevices] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo | null>(null);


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
    compositor.getCanvas().setAttribute('aria-label', t('Vista previa de la composicion'));
    if (previewContainerRef.current) {
      compositor.mount(previewContainerRef.current, PREVIEW_CANVAS_CLASS);
    }

    const onDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    // Granting or blocking access in the browser's site settings updates the lists right away.
    const permissionWatchers: PermissionStatus[] = [];
    for (const name of ['camera', 'microphone']) {
      navigator.permissions
        ?.query({ name } as PermissionDescriptor)
        .then((status) => {
          status.onchange = () => {
            void refreshDevices();
            void refreshDeviceAccess();
          };
          permissionWatchers.push(status);
        })
        .catch(() => undefined);
    }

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
      permissionWatchers.forEach((status) => {
        status.onchange = null;
      });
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

      if (!isEditable && event.key === '?' && viewRef.current === 'studio') {
        event.preventDefault();
        setShortcutsOpen(true);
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
      setSpeakers(devices.speakers);
      setDevicesHidden(devices.needsPermission);
      // A device in use that disappeared from the list was unplugged.
      const selected = selectedDevicesRef.current;
      if (selected.camera && devices.cameras.length > 0 && !devices.cameras.some((camera) => camera.deviceId === selected.camera)) {
        disconnectDevice('camera');
      }
      if (selected.mic && devices.mics.length > 0 && !devices.mics.some((mic) => mic.deviceId === selected.mic)) {
        disconnectDevice('mic');
      }
    } catch {
      addToast(t('No fue posible listar dispositivos del navegador.'), 'error');
    }
  }

  /** Turns off a camera or microphone that stopped (unplugged, or taken by another app). */
  function disconnectDevice(kind: 'camera' | 'mic') {
    const capture = captureRef.current;
    if (kind === 'camera') {
      if (!selectedDevicesRef.current.camera) {
        return;
      }
      capture?.stopStream(capture.cameraStream);
      compositorRef.current?.setCameraStream(null);
      selectedDevicesRef.current.camera = '';
      setSelectedCamera('');
      addToast(t('La camara se desconecto. Vuelve a elegirla cuando este lista.'), 'error');
    } else {
      if (!selectedDevicesRef.current.mic) {
        return;
      }
      capture?.stopStream(capture.micStream);
      mixerRef.current?.setMicStream(null);
      selectedDevicesRef.current.mic = '';
      setSelectedMic('');
      addToast(recordingStateRef.current !== 'inactive' ? t('El microfono se desconecto: la grabacion sigue sin el.') : t('El microfono se desconecto.'), 'error');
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
      addToast(t('Permisos de camara y microfono listos. Ya puedes seleccionar dispositivos.'), 'success');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      if (name === 'NotAllowedError') {
        addToast(t('El navegador bloqueo camara o microfono. Debes conceder permisos para listar dispositivos.'), 'error');
      } else {
        addToast(t('No fue posible detectar camara y microfono.'), 'error');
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
      addToast(t('Permiso de camara listo. Ya puedes elegir una camara.'), 'success');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      addToast(name === 'NotAllowedError' ? t('El navegador bloqueo la camara.') : t('No fue posible detectar la camara.'), 'error');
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
      addToast(t('Permiso de microfono listo. Ya puedes elegir entrada de audio.'), 'success');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      addToast(name === 'NotAllowedError' ? t('El navegador bloqueo el microfono.') : t('No fue posible detectar el microfono.'), 'error');
    } finally {
      setProbingDevices(false);
    }
  }

  async function refreshRecordings() {
    try {
      setRecordings(await studioStorage.listRecordings());
    } catch {
      addToast(t('No fue posible leer la biblioteca local.'), 'error');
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

  /** Asks for a screen. Resolves with whether system audio came with it, or null if none was chosen. */
  async function handleScreenSelection(): Promise<{ systemAudio: boolean } | null> {
    try {
      const capture = captureRef.current;
      const compositor = compositorRef.current;
      const mixer = mixerRef.current;

      if (!capture || !compositor || !mixer) {
        return null;
      }

      const stream = await capture.getScreenStream(cursorMode);
      compositor.setScreenStream(stream);

      const connectedSystemAudio = mixer.setSystemStream(stream);
      setHasSystemAudio(connectedSystemAudio);
      setScreenReady(true);

      mixer.setSystemGain(audioSourceMode === 'mic' ? 0 : systemGain);

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        compositor.setScreenStream(null);
        mixer.setSystemStream(null);
        setHasSystemAudio(false);
        setScreenReady(false);

        if (recordingStateRef.current !== 'inactive') {
          addToast(t('Se dejo de compartir la pantalla. Guardando la grabacion...'), 'info');
          void hotkeyHandlersRef.current.stopRecording();
          return;
        }

        addToast(t('La captura de pantalla se detuvo.'), 'info');
      });

      addToast(
        connectedSystemAudio
          ? t('Pantalla conectada con audio de sistema disponible.')
          : t('Pantalla conectada. Si el navegador no entrega audio de sistema, seguiremos con el microfono.'),
        'success',
      );
      void refreshDevices();
      return { systemAudio: connectedSystemAudio };
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'Error';
      if (name !== 'NotAllowedError') {
        addToast(t('No fue posible capturar la pantalla.'), 'error');
      }
      return null;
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
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (capture.cameraStream === stream) {
          disconnectDevice('camera');
        }
      });
      addToast(t('Camara conectada al set.'), 'success');
      await refreshDevices();
    } catch {
      setSelectedCamera('');
      addToast(t('No fue posible encender la camara.'), 'error');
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
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (capture.micStream === stream) {
          disconnectDevice('mic');
        }
      });
      addToast('Microfono conectado.', 'success');
      await refreshDevices();
    } catch {
      setSelectedMic('');
      addToast(t('No fue posible activar el microfono.'), 'error');
    }
  }

  async function startRecording() {
    const capture = captureRef.current;
    const compositor = compositorRef.current;
    const mixer = mixerRef.current;
    const recorder = recorderRef.current;

    if (!capture || !compositor || !mixer || !recorder || startingRef.current) {
      return;
    }

    startingRef.current = true;
    try {
      const hadScreen = Boolean(capture.screenStream);
      // Grabar with no screen yet opens the picker (still inside the click gesture) and then records.
      const selection = hadScreen ? null : await handleScreenSelection();
      if (hadScreen || selection) {
        await beginRecording(selection);
      }
    } finally {
      startingRef.current = false;
    }
  }

  /**
   * `selection` is the screen just chosen from the Grabar button (null when one was already
   * connected or the picker was cancelled).
   */
  async function beginRecording(selection: { systemAudio: boolean } | null) {
    const capture = captureRef.current;
    const compositor = compositorRef.current;
    const mixer = mixerRef.current;
    const recorder = recorderRef.current;

    if (!capture?.screenStream || !compositor || !mixer || !recorder) {
      addToast(t('No fue posible preparar la captura de pantalla.'), 'error');
      return;
    }

    // State from a screen chosen in this same click has not re-rendered yet.
    const systemAudioAvailable = selection ? selection.systemAudio : hasSystemAudio;

    if (audioSourceMode === 'system' && !systemAudioAvailable) {
      addToast(t('La fuente actual no entrega audio de sistema. Comparte una pestana con audio o cambia a microfono.'), 'error');
      return;
    }

    if (audioSourceMode !== 'system' && !selectedMic) {
      addToast(t('No hay microfono activo. La grabacion continuara sin voz.'), 'info');
    }

    if (audioSourceMode === 'both' && !systemAudioAvailable) {
      addToast(t('Audio de sistema no disponible en esta fuente. Se grabara el microfono si esta activo.'), 'info');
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
      addToast(t('Grabando en memoria: no se pudo preparar el almacenamiento local ({error}).', { error: describeStorageError(error) }), 'info');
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
          addToast(t('Error del grabador: {error}. Guardando lo grabado...', { error: error.message }), 'error');
          void hotkeyHandlersRef.current.stopRecording();
        },
      });
      setSecondsRecorded(0);
      setRecordingState('recording');
      addToast('Grabacion iniciada.', 'success');
    } catch {
      activeRecordingRef.current = null;
      await writer?.abort().catch(() => undefined);
      addToast(t('No fue posible iniciar la grabacion.'), 'error');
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
      addToast(t('La grabacion tuvo un problema al guardarse: {error}', { error: describeStorageError(error) }), 'error');
    } finally {
      stoppingRef.current = false;
      setRecordingState('inactive');
    }

    const thumbnail = captureThumbnail(compositorRef.current?.getCanvas() ?? null);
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
      addToast(t('No fue posible cerrar el archivo local: {error}. Se intentara recuperar al recargar.', { error: describeStorageError(error) }), 'error');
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
          thumbnail: thumbnail ?? undefined,
        });
        await refreshRecordings();
      } catch (error) {
        addToast(t('No fue posible guardar la grabacion en la biblioteca local: {error}', { error: describeStorageError(error) }), 'error');
      }
    }

    setEditorAsset({ blob, assetId: assetId ?? undefined, name: active.name, format: active.format, durationSeconds: durationMs / 1000 });
    setEditorSessionKey((current) => current + 1);
    setStudioTab('library');
    addToast(t('Grabacion guardada. Revisala o abrela en el editor.'), 'success');
  }

  async function openRecordingInEditor(recordingId: string) {
    try {
      const recording = await studioStorage.getRecording(recordingId);
      if (!recording) {
        addToast(t('La grabacion solicitada ya no existe.'), 'error');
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
      addToast(t('Grabacion cargada desde la biblioteca local.'), 'success');
    } catch {
      addToast(t('No fue posible abrir la grabacion guardada.'), 'error');
    }
  }

  async function deleteRecording(recordingId: string) {
    try {
      await studioStorage.deleteRecording(recordingId);
      await refreshRecordings();
      addToast(t('Grabacion eliminada de la biblioteca local.'), 'success');
    } catch {
      addToast(t('No fue posible eliminar la grabacion.'), 'error');
    }
  }

  async function clearLocalData() {
    const confirmed = window.confirm(t('Esto borrara grabaciones y proyectos guardados localmente en este navegador.'));
    if (!confirmed) {
      return;
    }

    try {
      await studioStorage.clearAll();
      setRecordings([]);
      setStorageInfo(await mediaStore.estimate().catch(() => null));
      addToast(t('Biblioteca local borrada por completo.'), 'success');
    } catch {
      addToast(t('No fue posible borrar los datos locales.'), 'error');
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
      if (notify) addToast(t('Grabacion en pausa.'), 'info');
    } else if (recorder.state === 'paused') {
      recorder.resume();
      setRecordingState('recording');
      if (notify) addToast('Grabacion reanudada.', 'success');
    }
  }

  // Window listeners read the latest handlers through this ref (no stale closures).
  hotkeyHandlersRef.current = { startRecording, stopRecording, togglePause, moveCameraTo };



  const permissionLabel = useMemo(() => {
    const words: Record<DeviceAccessState['camera'], string> = { granted: t('permitida'), denied: t('bloqueada'), prompt: t('sin autorizar'), unsupported: t('sin datos') };
    const parts = [t('Camara: {state}', { state: words[deviceAccess.camera] }), t('Microfono: {state}', { state: words[deviceAccess.microphone] })];
    if (deviceAccess.camera === 'denied' || deviceAccess.microphone === 'denied') {
      parts.push(t('Para desbloquear, usa el icono de la barra de direcciones o la configuracion del sitio'));
    }
    if (speakers.length > 0) {
      parts.push(speakers.length === 1 ? t('1 salida de audio') : t('{count} salidas de audio', { count: speakers.length }));
    }
    return parts.join(' · ');
  }, [deviceAccess, speakers.length]);



  const isRecording = recordingState !== 'inactive';
  const audioReady = audioSourceMode === 'system' ? hasSystemAudio : Boolean(selectedMic) || hasSystemAudio;
  const audioHint = hasSystemAudio
    ? t('La fuente compartida entrega audio del sistema.')
    : audioSourceMode === 'system'
      ? t('La fuente actual no entrega audio del sistema. Comparte una pestana con audio.')
      : t('Sin audio del sistema en esta fuente; se usara el microfono.');

  const toastStack = (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={[
            'flex items-start gap-2.5 rounded-lg border bg-[#181b20]/95 px-3.5 py-2.5 text-[13px] text-zinc-100 shadow-2xl shadow-black/40 backdrop-blur',
            toast.tone === 'error' ? 'border-red-400/30' : 'border-white/10',
          ].join(' ')}
        >
          <span
            className={[
              'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
              toast.tone === 'success' ? 'bg-emerald-400' : toast.tone === 'error' ? 'bg-red-400' : 'bg-sky-400',
            ].join(' ')}
          />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );

  if (view === 'editor') {
    return (
      <>
        <StudioEditor initialAsset={editorAsset} sessionKey={editorSessionKey} onBackToStudio={() => setView('studio')} />
        {toastStack}
        <TooltipLayer />
      </>
    );
  }

  async function downloadRecording(recordingId: string) {
    const entry = await studioStorage.getRecording(recordingId);
    if (!entry) {
      addToast(t('La grabacion ya no existe.'), 'error');
      await refreshRecordings();
      return;
    }
    const downloadUrl = URL.createObjectURL(entry.blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = entry.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }

  return (
    <div className="app-root flex h-screen flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.07] bg-[#0e1013] px-3 sm:px-4">
        <a href={routeFor('home')} className="flex items-center gap-2 text-sm font-semibold text-white" title={t('Volver al sitio')}>
          <img src="/favicon.svg" alt="" className="h-5 w-5" />
          <span className="hidden sm:inline">{t('Studio Recorder')}</span>
        </a>
        <div className="ui-divider hidden sm:block" />
        <nav className="ui-segmented" aria-label={t('Secciones')}>
          <button type="button" className="ui-segment" data-active={studioTab === 'set'} onClick={() => setStudioTab('set')} title={t('Set de grabacion: fuentes, camara, fondo y vista previa')}>
            <Icon name="layout" className="h-3.5 w-3.5" />
            {t('Estudio')}
          </button>
          <button type="button" className="ui-segment" data-active={studioTab === 'library'} onClick={() => setStudioTab('library')} title={t('Grabaciones guardadas en este navegador')}>
            <Icon name="library" className="h-3.5 w-3.5" />
            {t('Biblioteca')}
            {recordings.length > 0 ? <span className="text-zinc-500">{recordings.length}</span> : null}
          </button>
          <button type="button" className="ui-segment" onClick={() => setView('editor')} disabled={isRecording} title={isRecording ? t('Deten la grabacion para abrir el editor') : t('Editor multipista: corta, une, anima y exporta tus videos')}>
            <Icon name="film" className="h-3.5 w-3.5" />
            {t('Editor')}
          </button>
        </nav>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <div className="hidden items-center gap-3 md:flex" aria-label={t('Estado de fuentes')}>
            <StatusDot label={t('Pantalla')} ready={screenReady} />
            <StatusDot label={t('Camara')} ready={Boolean(selectedCamera)} />
            <StatusDot label={t('Audio')} ready={audioReady} />
          </div>
          {isRecording ? null : (
            <a
              href={routeFor('studio', getLocale() === 'en' ? 'es' : 'en')}
              hrefLang={getLocale() === 'en' ? 'es' : 'en'}
              className="ui-btn ui-btn-ghost text-xs font-semibold uppercase"
              title={getLocale() === 'en' ? 'Ver el estudio en español' : 'Open the studio in English'}
            >
              {getLocale() === 'en' ? 'ES' : 'EN'}
            </a>
          )}
          <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={() => setShortcutsOpen(true)} title={t('Atajos de teclado y ayuda (?)')} aria-label={t('Atajos de teclado')}>
            <Icon name="help" />
          </button>
          <div className="ui-divider hidden md:block" />
          <span
            className={[
              'inline-flex h-8 items-center gap-2 rounded-md px-2.5 font-mono text-[13px] tabular-nums',
              recordingState === 'recording' ? 'bg-red-500/10 text-red-200' : recordingState === 'paused' ? 'bg-amber-400/10 text-amber-200' : 'text-zinc-400',
            ].join(' ')}
            aria-label={t('Tiempo grabado')}
          >
            {recordingState === 'recording' ? <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> : null}
            {formatSeconds(secondsRecorded)}
          </span>
          <button
            type="button"
            className="ui-btn ui-icon-btn"
            disabled={!isRecording}
            onClick={() => togglePause(false)}
            aria-label={recordingState === 'paused' ? t('Reanudar grabacion') : t('Pausar grabacion')}
            title={recordingState === 'paused' ? t('Reanudar (Espacio)') : t('Pausar (Espacio)')}
          >
            <Icon name={recordingState === 'paused' ? 'play' : 'pause'} />
          </button>
          <button
            type="button"
            className={['ui-btn ui-btn-lg', isRecording ? '' : 'ui-btn-record'].join(' ')}
            onClick={() => {
              if (recordingState === 'inactive') {
                void startRecording();
              } else {
                void stopRecording();
              }
            }}
            title={isRecording ? t('Detener y guardar la grabacion en la biblioteca (Ctrl/Cmd + R)') : t('Empezar a grabar; si no elegiste pantalla, se abre el selector (Ctrl/Cmd + R)')}
          >
            <Icon name={isRecording ? 'stop' : 'record'} />
            {isRecording ? t('Detener') : t('Grabar')}
          </button>
        </div>
      </header>

      {studioTab === 'set' ? (
        <div className="flex min-h-0 flex-1">
          <aside
            className={[
              'ui-scroll w-full shrink-0 overflow-y-auto border-r border-white/[0.07] bg-[#0e1013] sm:w-80',
              sidebarOpen ? 'block' : 'hidden lg:block',
            ].join(' ')}
            aria-label={t('Configuracion del set')}
          >
            <div className="flex justify-end border-b border-white/[0.07] px-4 py-2 lg:hidden">
              <button type="button" className="ui-btn ui-btn-sm" onClick={() => setSidebarOpen(false)} title={t('Cierra el panel y muestra la vista previa (Tab)')}>
                {t('Ver vista previa')}
              </button>
            </div>
            <PanelSection title={t('Fuentes')}>
              <div className="flex items-center gap-2">
                <button type="button" className={['ui-btn flex-1', screenReady ? '' : 'ui-btn-primary'].join(' ')} onClick={handleScreenSelection} title={t('Elige que compartir: pantalla completa, una ventana o una pestana del navegador')}>
                  <Icon name="monitor" />
                  {screenReady ? t('Cambiar pantalla') : t('Elegir pantalla')}
                </button>
              </div>

              <Field label={t('Camara')} icon="camera">
                <select value={selectedCamera} onChange={(event) => void handleCameraChange(event.target.value)} disabled={cameras.length === 0} className="ui-select" title={t('Camara que aparece en el recuadro sobre la pantalla')}>
                  <option value="">{t('Desactivada')}</option>
                  {cameras.map((camera) => (
                    <option key={camera.deviceId} value={camera.deviceId}>
                      {camera.virtual && !/virtual/i.test(camera.label) ? `${camera.label} (virtual)` : camera.label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label={t('Microfono')} icon="mic">
                <select value={selectedMic} onChange={(event) => void handleMicChange(event.target.value)} disabled={mics.length === 0} className="ui-select" title={t('Microfono que se graba junto con el video')}>
                  <option value="">{t('Desactivado')}</option>
                  {mics.map((mic) => (
                    <option key={mic.deviceId} value={mic.deviceId}>
                      {mic.virtual && !/virtual/i.test(mic.label) ? `${mic.label} (virtual)` : mic.label}
                    </option>
                  ))}
                </select>
              </Field>

              {cameras.length === 0 || mics.length === 0 || devicesHidden.camera || devicesHidden.microphone ? (
                <div className="space-y-2 rounded-lg border border-dashed border-white/10 p-3">
                  <p className="ui-hint">{t('El navegador muestra tus dispositivos despues de autorizar el acceso.')}</p>
                  <button type="button" className="ui-btn ui-btn-sm w-full" onClick={() => void probeDevices()} disabled={probingDevices} title={t('Pide permiso al navegador para ver tus camaras y microfonos')}>
                    {probingDevices ? t('Detectando...') : t('Permitir camara y microfono')}
                  </button>
                  <div className="flex gap-2">
                    <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm flex-1" onClick={() => void probeCameraOnly()} disabled={probingDevices} title={t('Pide permiso solo para la camara')}>
                      {t('Solo camara')}
                    </button>
                    <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm flex-1" onClick={() => void probeMicOnly()} disabled={probingDevices} title={t('Pide permiso solo para el microfono')}>
                      {t('Solo microfono')}
                    </button>
                  </div>
                </div>
              ) : null}
              <p className="ui-hint">{permissionLabel}</p>
            </PanelSection>

            <PanelSection title={t('Audio')}>
              <div className="ui-segmented flex w-full" role="radiogroup" aria-label={t('Fuente de audio')}>
                {audioSourceOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={audioSourceMode === option.value}
                    className="ui-segment"
                    data-active={audioSourceMode === option.value}
                    title={option.hint}
                    onClick={() => setAudioSourceMode(option.value)}
                  >
                    {option.value === 'both' ? t('Mic + sistema') : option.value === 'mic' ? t('Microfono') : t('Sistema')}
                  </button>
                ))}
              </div>
              <RangeField label={t('Microfono')} value={micGain} onChange={setMicGain} disabled={audioSourceMode === 'system'} />
              <RangeField label={t('Sistema')} value={systemGain} onChange={setSystemGain} disabled={audioSourceMode === 'mic'} />
              <p className={['text-xs leading-5', hasSystemAudio ? 'text-emerald-300/80' : 'text-zinc-500'].join(' ')}>{audioHint}</p>
            </PanelSection>

            <PanelSection title={t('Camara')}>
              <Field label={t('Forma')}>
                <div className="ui-segmented flex w-full">
                  {shapeOptions.map((option) => (
                    <button key={option.value} type="button" className="ui-segment" data-active={shape === option.value} onClick={() => setShape(option.value)} title={t('Recuadro de camara con forma {v0}', { v0: option.label.toLowerCase() })}>
                      {option.label}
                    </button>
                  ))}
                </div>
              </Field>
              <div className="flex items-center justify-between gap-3">
                <span className="ui-label">{t('Color de borde')}</span>
                <input
                  type="color"
                  value={borderColor}
                  onChange={(event) => setBorderColor(event.target.value)}
                  className="h-7 w-12 cursor-pointer rounded border border-white/10 bg-transparent p-0.5"
                  aria-label={t('Color de borde de la camara')}
                  title={t('Color del borde alrededor de la camara')}
                />
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="ui-label">{t('Espejo')}</span>
                <input type="checkbox" checked={mirrorCamera} onChange={(event) => setMirrorCamera(event.target.checked)} className="h-4 w-4 accent-emerald-400" title={t('Invierte la camara horizontalmente, como un espejo')} />
              </label>
            </PanelSection>

            <PanelSection title={t('Salida')}>
              <Field label={t('Formato')}>
                <div className="ui-segmented flex w-full">
                  {formatOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className="ui-segment"
                      data-active={format === option.value}
                      onClick={() => setFormat(option.value)}
                      disabled={isRecording}
                      title={isRecording ? t('No se puede cambiar el formato durante la grabacion') : option.hint}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="ui-hint mt-1.5">{formatOptions.find((option) => option.value === format)?.hint}</p>
              </Field>
              <Field label={t('Cursor')} icon="cursor">
                <select value={cursorMode} onChange={(event) => setCursorMode(event.target.value as 'always' | 'motion' | 'never')} className="ui-select" title={t('Cuando se ve el puntero del mouse en la grabacion')}>
                  <option value="always">{t('Siempre visible')}</option>
                  <option value="motion">{t('Solo al moverlo')}</option>
                  <option value="never">{t('Oculto')}</option>
                </select>
              </Field>
            </PanelSection>

            <PanelSection title={t('Atajos')}>
              <ul className="space-y-2">
                {hotkeyLabels.map((entry) => (
                  <li key={entry.combo} className="flex items-center justify-between gap-3">
                    <span className="text-xs text-zinc-400">{entry.action}</span>
                    <kbd className="ui-kbd">{entry.combo}</kbd>
                  </li>
                ))}
              </ul>
            </PanelSection>
          </aside>

          <main className={['ui-scroll min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-4 lg:p-6', sidebarOpen ? 'hidden lg:flex' : 'flex'].join(' ')}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white">{t('Vista previa')}</h2>
                <p className="ui-hint">{t('Lo que ves es exactamente lo que se graba. Arrastra la camara para moverla.')}</p>
              </div>
              <button type="button" className="ui-btn ui-btn-sm lg:hidden" onClick={() => setSidebarOpen(true)} title={t('Abre el panel de fuentes, camara y salida (Tab)')}>
                <Icon name="sliders" className="h-3.5 w-3.5" />
                {t('Ajustes')}
              </button>
            </div>

            <div className="flex min-h-0 justify-center">
              <div className="w-full" style={{ maxWidth: 'calc((100vh - 24rem) * 16 / 9)', minWidth: 'min(100%, 420px)' }}>
                <div ref={mountPreview} className="aspect-video w-full overflow-hidden rounded-xl border border-white/[0.07] bg-black" />
              </div>
            </div>

            <div className="ui-panel grid gap-x-6 gap-y-4 p-4 xl:grid-cols-[auto_minmax(0,1fr)]">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="ui-section-title">{t('Posicion')}</span>
                  <kbd className="ui-kbd">{t('Alt + 1..8')}</kbd>
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {POSITION_PRESETS.map((preset, index) => (
                    <button
                      key={preset.value}
                      type="button"
                      className="ui-btn ui-icon-btn"
                      data-active={activePosition === preset.value}
                      onClick={() => moveCameraTo(preset.value)}
                      title={`${preset.label} · Alt + ${index + 1}`}
                      aria-label={`${preset.label}. Atajo Alt + ${index + 1}`}
                      aria-pressed={activePosition === preset.value}
                    >
                      <CameraPresetIcon position={preset.value} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="ui-section-title">{t('Tamano')}</span>
                <div className="ui-segmented flex w-full">
                  {cameraSizeOptions.map((option) => (
                    <button key={option.value} type="button" className="ui-segment" data-active={cameraSize === option.value} onClick={() => setCameraSize(option.value)} title={option.label}>
                      <CameraSizeIcon preset={option.value} />
                      {option.value === 'small' ? t('Pequena') : option.value === 'medium' ? t('Normal') : option.value === 'large' ? t('Grande') : t('Completa')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 xl:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="ui-section-title">{t('Fondo de camara')}</span>
                  {cameraSize !== 'full' ? <span className="text-[11px] text-zinc-500">{t('Se aplica en tamano Completa')}</span> : null}
                </div>
                <div className="flex items-center gap-2">
                  <div className="ui-segmented flex flex-1">
                    {cameraBackgroundOptions.map((option) => (
                      <button key={option.value} type="button" className="ui-segment" data-active={cameraBackgroundMode === option.value} onClick={() => setCameraBackgroundMode(option.value)} title={option.hint}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                  {cameraBackgroundMode === 'solid' ? (
                    <input
                      type="color"
                      value={cameraBackgroundColor}
                      onChange={(event) => setCameraBackgroundColor(event.target.value)}
                      className="h-8 w-10 shrink-0 cursor-pointer rounded border border-white/10 bg-transparent p-0.5"
                      aria-label={t('Color de fondo')}
                      title={t('Color de fondo detras de la camara')}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </main>
        </div>
      ) : (
        <main className="ui-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-6xl space-y-6 p-4 lg:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-white">{t('Biblioteca local')}</h2>
                <p className="ui-hint mt-1">{t('Tus grabaciones se guardan solo en este navegador. Nada se sube a un servidor.')}</p>
              </div>
              <button type="button" className="ui-btn ui-btn-sm ui-btn-danger" onClick={() => void clearLocalData()} title={t('Borra todas las grabaciones y proyectos guardados en este navegador')}>
                <Icon name="trash" className="h-3.5 w-3.5" />
                {t('Borrar todo')}
              </button>
            </div>

            {storageInfo && storageInfo.quotaBytes > 0 ? (
              <StorageMeter
                info={storageInfo}
                onRequestPersistence={async () => {
                  const granted = await mediaStore.requestPersistence();
                  addToast(granted ? t('El navegador conservara tus datos locales.') : t('El navegador no concedio almacenamiento persistente.'), granted ? 'success' : 'info');
                  setStorageInfo(await mediaStore.estimate().catch(() => null));
                }}
              />
            ) : null}

            {latestRecordingUrl ? (
              <section className="ui-panel grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(220px,280px)]">
                <video src={latestRecordingUrl} controls className="aspect-video max-h-[340px] w-full rounded-lg bg-black object-contain" />
                <div className="flex flex-col gap-3">
                  <span className="ui-section-title">{t('Ultima grabacion')}</span>
                  <p className="text-sm text-zinc-300">{t('Lista para revisar, descargar o editar en la timeline.')}</p>
                  <p className="ui-hint">{t('Formato:')} {latestRecordingMime}</p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <button type="button" className="ui-btn ui-btn-primary" onClick={() => setView('editor')} title={t('Abre la ultima grabacion en el editor para cortarla y exportarla')}>
                      <Icon name="film" />
                      {t('Editar')}
                    </button>
                    <a href={latestRecordingUrl} download={createDownloadName(latestRecordingMime)} className="ui-btn" title={t('Descarga la grabacion tal como salio, sin editar')}>
                      <Icon name="download" />
                      {t('Descargar')}
                    </a>
                  </div>
                </div>
              </section>
            ) : null}

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="ui-section-title">{t('Grabaciones')}</span>
                <span className="text-xs text-zinc-500">{recordings.length} {t('guardadas')}</span>
              </div>

              {recordings.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/10 px-6 py-14 text-center">
                  <Icon name="library" className="h-6 w-6 text-zinc-600" />
                  <p className="text-sm text-zinc-400">{t('Todavia no hay grabaciones en este navegador.')}</p>
                  <button type="button" className="ui-btn ui-btn-sm" onClick={() => setStudioTab('set')} title={t('Vuelve al set para grabar')}>
                    {t('Ir al estudio')}
                  </button>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {recordings.map((recording) => (
                    <article key={recording.id} className="ui-panel group flex flex-col overflow-hidden">
                      <button
                        type="button"
                        className="relative flex aspect-video items-center justify-center bg-gradient-to-br from-zinc-800/60 to-zinc-900 text-zinc-500 transition-colors hover:text-zinc-200"
                        onClick={() => void openRecordingInEditor(recording.id)}
                        aria-label={t('Abrir {name} en el editor', { name: recording.name })}
                        title={t('Abrir en el editor')}
                      >
                        {recording.thumbnail ? (
                          <img src={recording.thumbnail} alt="" className="absolute inset-0 h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100" />
                        ) : (
                          <Icon name="film" className="h-7 w-7" />
                        )}
                        <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200">
                          {formatSeconds(recording.durationMs / 1000)}
                        </span>
                        <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-zinc-300">{recording.format ?? '16:9'}</span>
                      </button>
                      <div className="flex flex-1 flex-col gap-1 p-3">
                        <strong className="truncate text-[13px] font-medium text-white" title={recording.name}>
                          {recording.name}
                        </strong>
                        <span className="text-xs text-zinc-500">
                          {new Date(recording.createdAt).toLocaleString()} · {formatBytes(recording.sizeBytes)}
                        </span>
                        <div className="mt-2 flex items-center gap-1.5">
                          <button type="button" className="ui-btn ui-btn-sm flex-1" onClick={() => void openRecordingInEditor(recording.id)} title={t('Abre esta grabacion en el editor multipista')}>
                            {t('Abrir en editor')}
                          </button>
                          <button type="button" className="ui-btn ui-btn-sm ui-icon-btn" onClick={() => void downloadRecording(recording.id)} aria-label={t('Descargar')} title={t('Descargar el archivo original')}>
                            <Icon name="download" className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" className="ui-btn ui-btn-sm ui-icon-btn ui-btn-danger" onClick={() => void deleteRecording(recording.id)} aria-label={t('Eliminar')} title={t('Eliminar esta grabacion del navegador')}>
                            <Icon name="trash" className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </main>
      )}

      {toastStack}
      <ShortcutsDialog open={shortcutsOpen} title={t('Atajos del estudio')} groups={STUDIO_SHORTCUTS} onClose={closeShortcuts} />
      <TooltipLayer />
    </div>
  );
}

function PanelSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-b border-white/[0.07] px-4 py-4 last:border-b-0">
      <h3 className="ui-section-title">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, icon, children }: { label: string; icon?: AppIconName; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <span className="ui-label flex items-center gap-1.5">
        {icon ? <Icon name={icon} className="h-3.5 w-3.5 text-zinc-500" /> : null}
        {label}
      </span>
      {children}
    </div>
  );
}

function RangeField({ label, value, onChange, disabled }: { label: string; value: number; onChange: (value: number) => void; disabled?: boolean }) {
  return (
    <label className={['block space-y-1', disabled ? 'opacity-40' : ''].join(' ')}>
      <span className="flex items-center justify-between">
        <span className="ui-label">{label}</span>
        <span className="font-mono text-[11px] tabular-nums text-zinc-500">{Math.round(value * 100)}%</span>
      </span>
      <input type="range" min="0" max="2" step="0.05" value={value} onChange={(event) => onChange(Number(event.target.value))} disabled={disabled} className="ui-range" title={t('Volumen de {v0} en la grabacion', { v0: label.toLowerCase() })} />
    </label>
  );
}

function StatusDot({ label, ready }: { label: string; ready: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
      <span className={['h-1.5 w-1.5 rounded-full', ready ? 'bg-emerald-400' : 'bg-zinc-600'].join(' ')} />
      {label}
      <span className="sr-only">{ready ? 'lista' : 'pendiente'}</span>
    </span>
  );
}
