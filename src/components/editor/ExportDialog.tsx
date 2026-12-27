import { useEffect, useRef, useState } from 'react';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { exportFrameSize, type ExportContainer, type ExportQualityLevel, type ExportResolution } from '../../core/engine/exporter';
import { Icon } from '../ui/Icon';

export interface ExportSettings {
  container: ExportContainer;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQualityLevel;
}

interface ExportDialogProps {
  open: boolean;
  settings: ExportSettings;
  onChange: (settings: ExportSettings) => void;
  onStart: () => void;
  onCancel: () => void;
  onClose: () => void;
  projectFormat: StudioFormat;
  duration: number;
  /** WebCodecs available: faster than real time. Otherwise real-time capture. */
  fastEngine: boolean;
  exporting: boolean;
  progress: number;
  stage: string | null;
  result: { url: string; fileName: string; sizeBytes: number; seconds: number } | null;
  /** In/out range of the timeline, when one is marked. */
  range?: { label: string; duration: number } | null;
  rangeOnly?: boolean;
  /** Downloads the timeline as FCPXML or EDL for another editor, with or without the media files. */
  onExportInterchange?: (format: 'fcpxml' | 'edl', media: boolean) => void;
  onRangeOnlyChange?: (value: boolean) => void;
  /** Downloads a cover image (the frame at the playhead, with an optional title). */
  onCover?: (title: string) => void;
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  }
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: { label: string; value: T; options: Array<{ value: T; label: string; hint?: string }>; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="ui-label">{label}</p>
      <div className="ui-segmented w-full" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            className="ui-segment flex-1"
            data-active={value === option.value}
            onClick={() => onChange(option.value)}
            disabled={disabled}
            title={option.hint}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ExportDialog({ open, settings, onChange, onStart, onCancel, onClose, projectFormat, duration: fullDuration, fastEngine, exporting, progress, stage, result, range, rangeOnly, onRangeOnlyChange, onExportInterchange, onCover }: ExportDialogProps) {
  const [coverTitle, setCoverTitle] = useState('');
  const [withMedia, setWithMedia] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !exporting) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, exporting, onClose]);

  if (!open) {
    return null;
  }

  const size = exportFrameSize(projectFormat, settings.resolution);
  const duration = range && rangeOnly && fastEngine ? range.duration : fullDuration;
  const set = <K extends keyof ExportSettings>(key: K, value: ExportSettings[K]) => onChange({ ...settings, [key]: value });

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && !exporting && onClose()}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="export-dialog-title" className="ui-panel w-full max-w-[440px] p-5 shadow-2xl outline-none">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="export-dialog-title" className="text-base font-semibold text-white">
              Exportar video
            </h2>
            <p className="ui-hint">
              {fastEngine ? 'Render local acelerado (WebCodecs): mas rapido que la duracion del video.' : 'Este navegador exporta en tiempo real: la exportacion dura lo mismo que el video.'}
            </p>
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onClose} disabled={exporting} aria-label="Cerrar" title="Cerrar (Esc)">
            <Icon name="x" />
          </button>
        </div>

        {result && !exporting ? (
          <div className="space-y-4">
            <div className="ui-card flex items-center gap-3 p-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                <Icon name="check" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{result.fileName}</p>
                <p className="ui-hint">
                  {formatBytes(result.sizeBytes)} · listo en {result.seconds.toFixed(1)} s
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="ui-btn" onClick={onClose}>
                Cerrar
              </button>
              <a className="ui-btn ui-btn-primary" href={result.url} download={result.fileName} title="Vuelve a descargar el video exportado">
                <Icon name="download" />
                Descargar de nuevo
              </a>
            </div>
          </div>
        ) : exporting ? (
          <div className="space-y-3" aria-live="polite">
            <div className="flex items-center justify-between text-sm text-zinc-300">
              <span>{stage ?? 'Exportando'}</span>
              <span className="font-mono tabular-nums">{Math.round(progress * 100)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{ width: `${Math.max(2, progress * 100)}%` }} />
            </div>
            <p className="ui-hint">Puedes seguir en esta pestana; no cierres la ventana hasta que termine.</p>
            <div className="flex justify-end">
              <button type="button" className="ui-btn" onClick={onCancel} title="Detiene la exportacion en curso">
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Segmented
              label="Formato"
              value={settings.container}
              onChange={(value) => set('container', value)}
              options={[
                { value: 'mp4', label: 'MP4', hint: 'H.264 + AAC: compatible con redes sociales y reproductores' },
                { value: 'webm', label: 'WebM', hint: 'VP9 + Opus: ideal para la web' },
              ]}
            />
            {fastEngine ? (
              <>
                <Segmented
                  label="Resolucion"
                  value={settings.resolution}
                  onChange={(value) => set('resolution', value)}
                  options={[
                    { value: 720, label: '720p' },
                    { value: 1080, label: '1080p' },
                    { value: 2160, label: '4K' },
                  ]}
                />
                <Segmented
                  label="Cuadros por segundo"
                  value={settings.fps}
                  onChange={(value) => set('fps', value)}
                  options={[
                    { value: 24, label: '24' },
                    { value: 30, label: '30' },
                    { value: 60, label: '60' },
                  ]}
                />
              </>
            ) : null}
            {range && fastEngine ? (
              <Segmented
                label="Que exportar"
                value={rangeOnly ? 'range' : 'all'}
                onChange={(value) => onRangeOnlyChange?.(value === 'range')}
                options={[
                  { value: 'all', label: 'Todo' },
                  { value: 'range', label: `Rango I/O (${range.label})`, hint: 'Solo lo que esta entre la entrada (I) y la salida (O)' },
                ]}
              />
            ) : null}
            <Segmented
              label="Calidad"
              value={settings.quality}
              onChange={(value) => set('quality', value)}
              options={[
                { value: 'draft', label: 'Borrador' },
                { value: 'standard', label: 'Estandar' },
                { value: 'high', label: 'Alta' },
              ]}
            />
            <p className="ui-hint">
              {fastEngine ? `${size.width} x ${size.height} · ${settings.fps} fps · ` : ''}
              {Math.floor(duration / 60)}:{Math.floor(duration % 60)
                .toString()
                .padStart(2, '0')}{' '}
              min. Todo se procesa en este equipo; nada se sube a internet.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="ui-btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className="ui-btn ui-btn-primary" onClick={onStart} disabled={duration <= 0} title="Empieza a renderizar el video con estas opciones">
                <Icon name="export" />
                Exportar
              </button>
            </div>
            {onCover && (
              <div className="border-t border-white/10 pt-4">
                <p className="text-xs font-semibold text-slate-200">Portada para redes</p>
                <p className="ui-hint mt-1">Una imagen JPG del cuadro donde esta el cabezal, con un titulo grande opcional. Subela como miniatura en YouTube Shorts, TikTok o Reels.</p>
                <div className="mt-2 flex gap-2">
                  <input type="text" className="ui-input h-8 flex-1 text-xs" value={coverTitle} maxLength={60} placeholder="Titulo (opcional)" onChange={(event) => setCoverTitle(event.target.value)} title="Titulo grande sobre la portada: la ultima linea va en una caja de color" aria-label="Titulo de la portada" />
                  <button type="button" className="ui-btn" onClick={() => onCover(coverTitle)} disabled={duration <= 0} title="Descarga la portada del cuadro actual">
                    Descargar portada
                  </button>
                </div>
              </div>
            )}
            {onExportInterchange && (
              <div className="border-t border-white/10 pt-4">
                <p className="text-xs font-semibold text-slate-200">Abrir en otro editor</p>
                <p className="ui-hint mt-1">Descarga la timeline (cortes, pistas, velocidad, volumen y textos) para DaVinci Resolve, Final Cut Pro o Premiere. Los motion graphics y efectos no se incluyen.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="ui-btn" onClick={() => onExportInterchange('fcpxml', withMedia)} disabled={duration <= 0} title="FCPXML 1.10: todas las pistas, para DaVinci Resolve, Final Cut Pro y Premiere">
                    FCPXML
                  </button>
                  <button type="button" className="ui-btn" onClick={() => onExportInterchange('edl', withMedia)} disabled={duration <= 0} title="EDL CMX 3600: solo la pista de video principal, para Premiere, Avid y DaVinci">
                    EDL
                  </button>
                  <label className="flex items-center gap-2 text-xs text-slate-300" title="Descarga tambien cada archivo de video, audio e imagen con el nombre que usa la timeline, para volver a vincularlos">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-400" checked={withMedia} onChange={(event) => setWithMedia(event.target.checked)} />
                    Incluir los archivos de medios
                  </label>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
