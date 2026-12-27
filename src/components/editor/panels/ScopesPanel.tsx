import { t } from '../../../i18n';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { computeScopes, drawHistogram, drawVectorscope, drawWaveform } from '../../../core/engine/scopes';

/** Width of the downscaled copy of the preview the scopes measure. */
const SAMPLE_WIDTH = 240;
const REFRESH_MS = 250;

/**
 * Waveform, vectorscope and RGB histogram of the frame in the preview, refreshed a few times a
 * second while the panel is open (also during playback). Measures the composed picture, so it
 * shows the result of every grade and effect.
 */
export function ScopesPanel({ source }: { source: RefObject<HTMLCanvasElement | null> }) {
  const waveformRef = useRef<HTMLCanvasElement | null>(null);
  const vectorRef = useRef<HTMLCanvasElement | null>(null);
  const histogramRef = useRef<HTMLCanvasElement | null>(null);
  const [clipped, setClipped] = useState({ blacks: 0, whites: 0 });

  useEffect(() => {
    const sample = document.createElement('canvas');
    const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
    let last = '';
    const tick = () => {
      const canvas = source.current;
      if (!canvas || !sampleCtx || document.hidden || canvas.width === 0) {
        return;
      }
      const height = Math.max(1, Math.round((SAMPLE_WIDTH * canvas.height) / canvas.width));
      if (sample.width !== SAMPLE_WIDTH || sample.height !== height) {
        sample.width = SAMPLE_WIDTH;
        sample.height = height;
      }
      sampleCtx.drawImage(canvas, 0, 0, SAMPLE_WIDTH, height);
      const pixels = sampleCtx.getImageData(0, 0, SAMPLE_WIDTH, height).data;
      const data = computeScopes(pixels, SAMPLE_WIDTH, height);
      const waveform = waveformRef.current?.getContext('2d');
      const vector = vectorRef.current?.getContext('2d');
      const histogram = histogramRef.current?.getContext('2d');
      if (waveform) drawWaveform(waveform, data);
      if (vector) drawVectorscope(vector, data);
      if (histogram) drawHistogram(histogram, data);
      const key = `${data.clipped.blacks.toFixed(3)}|${data.clipped.whites.toFixed(3)}`;
      if (key !== last) {
        last = key;
        setClipped(data.clipped);
      }
    };
    tick();
    const timer = window.setInterval(tick, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [source]);

  const warn = (share: number) => share >= 0.02;
  return (
    <div className="space-y-2" data-testid="color-scopes">
      <p className="ui-hint">{t('Miden el cuadro de la vista previa, con todos los efectos y el color aplicados.')}</p>
      <figure>
        <figcaption className="mb-1 text-[11px] text-zinc-400" title={t('Brillo (luma) de cada columna del cuadro: 0 = negro, 100 = blanco')}>{t('Forma de onda')}</figcaption>
        <canvas ref={waveformRef} width={256} height={120} className="w-full rounded border border-white/10" aria-label={t('Forma de onda de luma')} />
      </figure>
      <div className="grid grid-cols-2 gap-2">
        <figure>
          <figcaption className="mb-1 text-[11px] text-zinc-400" title={t('Tono y saturacion: el centro es gris; la linea amarilla marca el tono de piel')}>{t('Vectorscopio')}</figcaption>
          <canvas ref={vectorRef} width={128} height={128} className="w-full rounded border border-white/10" aria-label={t('Vectorscopio')} />
        </figure>
        <figure>
          <figcaption className="mb-1 text-[11px] text-zinc-400" title={t('Cuantos pixeles hay en cada nivel de rojo, verde y azul')}>{t('Histograma RGB')}</figcaption>
          <canvas ref={histogramRef} width={128} height={128} className="w-full rounded border border-white/10" aria-label={t('Histograma RGB')} />
        </figure>
      </div>
      {warn(clipped.blacks) || warn(clipped.whites) ? (
        <p className="text-[11px] leading-4 text-amber-300" data-testid="scopes-clipping">
          {warn(clipped.whites) ? t('{v0}% de blancos quemados. ', { v0: Math.round(clipped.whites * 100) }) : ''}
          {warn(clipped.blacks) ? t('{v0}% de negros aplastados.', { v0: Math.round(clipped.blacks * 100) }) : ''}
        </p>
      ) : null}
    </div>
  );
}
