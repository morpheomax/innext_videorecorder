import { describe, expect, it } from 'vitest';
import { normalizeDevices } from './capture-manager';

const device = (kind: MediaDeviceKind, deviceId: string, label: string, groupId = '') => ({ kind, deviceId, label, groupId });

describe('normalizeDevices', () => {
  it('hides the placeholders the browser returns before permission', () => {
    const list = normalizeDevices([device('audioinput', '', ''), device('videoinput', '', ''), device('audiooutput', '', '')]);
    expect(list.cameras).toEqual([]);
    expect(list.mics).toEqual([]);
    expect(list.needsPermission).toEqual({ camera: true, microphone: true });
  });

  it('drops the "default" alias, keeps virtual devices last (real macOS list)', () => {
    const list = normalizeDevices([
      device('audioinput', 'default', 'Predeterminado - Micrófono del MacBook Air (Built-in)', 'g1'),
      device('audioinput', 'mic-1', 'Micrófono del MacBook Air (Built-in)', 'g1'),
      device('audioinput', 'teams', 'Microsoft Teams Audio Device (Virtual)', 'g2'),
      device('videoinput', 'cam-1', 'Cámara FaceTime HD (5B00:3AA6)', 'g3'),
      device('audiooutput', 'default', 'Predeterminado - Altavoces del MacBook Air (Built-in)', 'g4'),
      device('audiooutput', 'spk-1', 'Altavoces del MacBook Air (Built-in)', 'g4'),
    ]);
    expect(list.mics.map((mic) => mic.label)).toEqual(['Micrófono del MacBook Air (Built-in)', 'Microsoft Teams Audio Device (Virtual)']);
    expect(list.mics[1].virtual).toBe(true);
    expect(list.cameras).toEqual([{ deviceId: 'cam-1', label: 'Cámara FaceTime HD (5B00:3AA6)', groupId: 'g3', virtual: false }]);
    expect(list.speakers.map((speaker) => speaker.deviceId)).toEqual(['spk-1']);
    expect(list.needsPermission).toEqual({ camera: false, microphone: false });
  });

  it('drops Windows "communications" aliases and sorts virtual cameras after real ones', () => {
    const list = normalizeDevices([
      device('videoinput', 'obs', 'OBS Virtual Camera', 'v'),
      device('videoinput', 'usb', 'Logitech BRIO (046d:085e)', 'u'),
      device('audioinput', 'default', 'Default - Micrófono (Logitech BRIO)', 'u'),
      device('audioinput', 'communications', 'Communications - Micrófono (Logitech BRIO)', 'u'),
      device('audioinput', 'brio', 'Micrófono (Logitech BRIO)', 'u'),
    ]);
    expect(list.cameras.map((camera) => camera.label)).toEqual(['Logitech BRIO (046d:085e)', 'OBS Virtual Camera']);
    expect(list.mics.map((mic) => mic.deviceId)).toEqual(['brio']);
  });

  it('keeps an alias whose device is not listed, without the prefix, and numbers unnamed devices', () => {
    const list = normalizeDevices([device('audioinput', 'default', 'Default - USB Mic', 'x'), device('videoinput', 'c1', '', 'y'), device('videoinput', 'c2', '', 'z')]);
    expect(list.mics).toEqual([{ deviceId: 'default', label: 'USB Mic', groupId: 'x', virtual: false }]);
    expect(list.cameras.map((camera) => camera.label)).toEqual(['Camara 1', 'Camara 2']);
  });
});
