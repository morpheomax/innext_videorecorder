import { t } from '../../i18n';
export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  /** groupId from the browser: the camera and microphone of one webcam share it. */
  groupId?: string;
  /** Software device (OBS, Teams, Zoom, BlackHole...) rather than real hardware. */
  virtual?: boolean;
}

export interface DeviceAccessState {
  camera: PermissionState | 'unsupported';
  microphone: PermissionState | 'unsupported';
}

export interface DeviceList {
  cameras: MediaDeviceOption[];
  mics: MediaDeviceOption[];
  /** Audio outputs (speakers, headphones). Chrome and Edge only list them. */
  speakers: MediaDeviceOption[];
  /** The browser hides this kind of device until the site gets permission. */
  needsPermission: { camera: boolean; microphone: boolean };
}

type DeviceInfoLike = Pick<MediaDeviceInfo, 'deviceId' | 'kind' | 'label' | 'groupId'>;

const VIRTUAL_DEVICE = /virtual|obs|teams|zoom|blackhole|loopback|soundflower|camo|snap camera|nvidia broadcast|krisp|vb-audio|voicemeeter|ndi|droidcam|epoccam|manycam|mmhmm|elgato virtual/i;
/** Chrome adds alias entries ("default" and, on Windows, "communications") for the system choice. */
const ALIAS_IDS = new Set(['default', 'communications']);
const ALIAS_PREFIX = /^(predeterminado|default|comunicaciones|communications)\s*-\s*/i;

function listKind(devices: DeviceInfoLike[], kind: MediaDeviceKind, fallback: string): { options: MediaDeviceOption[]; hidden: boolean } {
  const ofKind = devices.filter((device) => device.kind === kind);
  // Before permission the browser returns placeholder entries with no id and no label.
  const visible = ofKind.filter((device) => device.deviceId);
  const real = visible.filter((device) => !ALIAS_IDS.has(device.deviceId));
  const options = visible
    // An alias is redundant when the device it points to is also listed.
    .filter((device) => !ALIAS_IDS.has(device.deviceId) || !real.some((other) => other.groupId && other.groupId === device.groupId && other.label === device.label.replace(ALIAS_PREFIX, '')))
    .map((device, index) => {
      const label = device.label.replace(ALIAS_PREFIX, '').trim() || `${fallback} ${index + 1}`;
      return { deviceId: device.deviceId, label, groupId: device.groupId || undefined, virtual: VIRTUAL_DEVICE.test(device.label) };
    })
    // Real hardware first; the browser order is kept otherwise.
    .sort((a, b) => Number(a.virtual) - Number(b.virtual));
  return { options, hidden: ofKind.length > 0 && visible.length === 0 };
}

/** Turns `enumerateDevices()` output into clean lists for the device pickers. */
export function normalizeDevices(devices: DeviceInfoLike[]): DeviceList {
  const cameras = listKind(devices, 'videoinput', 'Camara');
  const mics = listKind(devices, 'audioinput', 'Microfono');
  const speakers = listKind(devices, 'audiooutput', t('Salida de audio'));
  return {
    cameras: cameras.options,
    mics: mics.options,
    speakers: speakers.options,
    needsPermission: { camera: cameras.hidden, microphone: mics.hidden },
  };
}

type DisplayCursorMode = 'always' | 'motion' | 'never';
type DisplayTrackConstraints = MediaTrackConstraints & { cursor?: DisplayCursorMode };

export class CaptureManager {
  screenStream: MediaStream | null = null;
  cameraStream: MediaStream | null = null;
  micStream: MediaStream | null = null;

  private async queryPermission(name: 'camera' | 'microphone'): Promise<PermissionState | 'unsupported'> {
    if (!('permissions' in navigator) || !navigator.permissions?.query) {
      return 'unsupported';
    }

    try {
      const status = await navigator.permissions.query({ name } as PermissionDescriptor);
      return status.state;
    } catch {
      return 'unsupported';
    }
  }

  async getDeviceAccessState(): Promise<DeviceAccessState> {
    const [camera, microphone] = await Promise.all([
      this.queryPermission('camera'),
      this.queryPermission('microphone'),
    ]);

    return { camera, microphone };
  }

  async requestDeviceAccess() {
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    probe.getTracks().forEach((track) => track.stop());
    return await this.enumerateDevices();
  }

  async requestCameraAccess() {
    const probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    probe.getTracks().forEach((track) => track.stop());
    return await this.enumerateDevices();
  }

  async requestMicrophoneAccess() {
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    probe.getTracks().forEach((track) => track.stop());
    return await this.enumerateDevices();
  }

  async enumerateDevices(): Promise<DeviceList> {
    return normalizeDevices(await navigator.mediaDevices.enumerateDevices());
  }

  async getScreenStream(cursor: DisplayCursorMode) {
    this.stopStream(this.screenStream);

    const videoConstraints: DisplayTrackConstraints = {
      cursor,
      frameRate: 30,
    };

    this.screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: videoConstraints,
      audio: true,
      // Chrome/Edge hints: offer system audio for full screens, hide this tab from the list
      // (recording the studio inside itself is never wanted) and allow switching the shared tab.
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
    } as DisplayMediaStreamOptions);

    return this.screenStream;
  }

  async getCameraStream(deviceId: string) {
    this.stopStream(this.cameraStream);

    this.cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: { exact: deviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });

    return this.cameraStream;
  }

  async getMicStream(deviceId: string) {
    this.stopStream(this.micStream);

    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: deviceId },
        echoCancellation: true,
        noiseSuppression: true,
      },
      video: false,
    });

    return this.micStream;
  }

  stopStream(stream: MediaStream | null) {
    stream?.getTracks().forEach((track) => track.stop());
  }

  stopAll() {
    this.stopStream(this.screenStream);
    this.stopStream(this.cameraStream);
    this.stopStream(this.micStream);

    this.screenStream = null;
    this.cameraStream = null;
    this.micStream = null;
  }
}
