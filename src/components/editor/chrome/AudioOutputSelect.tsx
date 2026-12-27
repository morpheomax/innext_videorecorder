import { t } from '../../../i18n';
import { useEffect, useRef, useState } from 'react';
import { normalizeDevices, type MediaDeviceOption } from '../../../core/capture/capture-manager';

const STORAGE_KEY = 'sr-editor-audio-output';

type SinkAudioContext = AudioContext & { setSinkId?: (sinkId: string) => Promise<void> };

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Chooses the speakers or headphones the editor preview plays through (AudioContext.setSinkId,
 * Chrome and Edge). Hidden where the browser cannot route audio or lists no outputs.
 * Exported files are not affected.
 */
export function AudioOutputSelect({ getContext, notify }: { getContext: () => AudioContext | null; notify: (message: string) => void }) {
  const supported = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  const [outputs, setOutputs] = useState<MediaDeviceOption[]>([]);
  const [selected, setSelected] = useState(readStored);
  /** Output actually in use, to tell an unplugged choice from a stale one. */
  const appliedRef = useRef('');

  async function apply(sinkId: string, announce: boolean) {
    const context = getContext() as SinkAudioContext | null;
    if (!context?.setSinkId) {
      return;
    }
    try {
      await context.setSinkId(sinkId);
      appliedRef.current = sinkId;
      setSelected(sinkId);
      try {
        localStorage.setItem(STORAGE_KEY, sinkId);
      } catch {
        // Private mode: the choice lasts for this session only.
      }
      if (announce) {
        notify(t('Salida de audio del editor cambiada.'));
      }
    } catch {
      notify(t('No se pudo usar esa salida de audio. Se usa la del sistema.'));
      setSelected('');
      await context.setSinkId('').catch(() => undefined);
    }
  }

  useEffect(() => {
    if (!supported || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    let active = true;
    const refresh = async () => {
      const list = await navigator.mediaDevices.enumerateDevices().then(normalizeDevices).catch(() => null);
      if (!active || !list) {
        return;
      }
      setOutputs(list.speakers);
      const wanted = readStored();
      if (wanted && !list.speakers.some((output) => output.deviceId === wanted)) {
        // The chosen output was unplugged: fall back to the system default.
        if (appliedRef.current === wanted) {
          notify(t('La salida de audio elegida se desconecto. Se usa la del sistema.'));
        }
        await apply('', false);
      } else if (wanted && appliedRef.current !== wanted) {
        await apply(wanted, false);
      }
    };
    void refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
    // Runs once: refresh reads the stored choice itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported]);

  if (!supported || outputs.length === 0) {
    return null;
  }

  return (
    <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-500" htmlFor="editor-audio-output" title={t('Parlantes o audifonos por los que suena la vista previa (no cambia el video exportado)')}>
      <span aria-hidden="true">🔈</span>
      <span className="sr-only">{t('Salida de audio')}</span>
      <select id="editor-audio-output" title={t('Salida de audio de la vista previa')} className="ui-select h-7 max-w-[9rem] px-1.5 text-[11px]" value={selected} onChange={(event) => void apply(event.target.value, true)}>
        <option value="">{t('Salida del sistema')}</option>
        {outputs.map((output) => (
          <option key={output.deviceId} value={output.deviceId}>
            {output.label}
            {output.virtual && !/virtual/i.test(output.label) ? ' (virtual)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
