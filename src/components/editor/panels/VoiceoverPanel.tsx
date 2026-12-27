import { getLocale, t } from '../../../i18n';
import { useState } from 'react';
import { VOICES, defaultVoiceFor } from '../../../core/speech/voices';

const SPEEDS = [
  { value: 0.9, label: t('Pausada') },
  { value: 1, label: t('Normal') },
  { value: 1.1, label: t('Rapida (shorts)') },
];

/** Voice-over from text: a natural Spanish or English voice generated in the browser. */
export function VoiceoverPanel({ status, onGenerate, onCancel }: { status: string | null; onGenerate: (text: string, speed: number, voice: string) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [speed, setSpeed] = useState(1);
  const [voice, setVoice] = useState(() => defaultVoiceFor(getLocale()));
  const chosen = VOICES.find((entry) => entry.id === voice) ?? VOICES[0];
  const busy = status !== null;
  return (
    <div className="space-y-2 rounded-lg border border-violet-400/20 bg-violet-400/[0.04] p-4">
      <p className="text-sm font-semibold text-white">{t('Voz desde texto')}</p>
      <p className="text-xs text-slate-500">{t('Escribe un guion y una voz natural en espanol lo lee. Se genera en tu navegador, gratis y sin subir el texto; cada voz (de 63 a 114 MB) se descarga solo la primera vez.')}</p>
      <textarea
        className="ui-input min-h-[96px] w-full resize-y text-[13px]"
        value={text}
        maxLength={5000}
        placeholder={t('En 1883 un volcan tino de rojo el cielo de todo el mundo...')}
        onChange={(event) => setText(event.target.value)}
        disabled={busy}
        aria-label={t('Texto para la voz')}
        title={t('El texto que leera la voz. Los numeros se leen en palabras.')}
      />
      <label className="block">
        <span className="ui-label mb-1.5 block">{t('Voz')}</span>
        <select className="ui-select h-8 w-full text-xs" value={voice} onChange={(event) => setVoice(event.target.value)} disabled={busy} title={t('Acento y voz que leera el texto')}>
          {VOICES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label} ({option.sizeMb} {t('MB)')}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-[11px] leading-4 text-slate-500">{chosen.language === 'en' ? t('Esta voz habla ingles: escribe el texto en ingles.') : t('Esta voz habla espanol: escribe el texto en espanol.')}</span>
        {chosen.credit ? <span className="mt-1 block text-[11px] leading-4 text-slate-500">{t('Licencia')} {chosen.license}{t(': si publicas el audio, da credito:')} {chosen.credit}.</span> : null}
      </label>
      <label className="block">
        <span className="ui-label mb-1.5 block">{t('Velocidad')}</span>
        <select className="ui-select h-8 w-full text-xs" value={speed} onChange={(event) => setSpeed(Number(event.target.value))} disabled={busy} title={t('Que tan rapido habla la voz')}>
          {SPEEDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {busy ? (
        <div className="space-y-2">
          <p className="text-xs text-violet-200" role="status">{status}</p>
          <button type="button" className="ui-btn w-full" onClick={onCancel} title={t('Detiene la generacion de la voz')}>
            {t('Cancelar')}
          </button>
        </div>
      ) : (
        <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => onGenerate(text, speed, voice)} disabled={!text.trim()} title={t('Genera la voz y la agrega en la pista A3 Voz, en el playhead')}>
          {t('Generar voz en el playhead')}
        </button>
      )}
    </div>
  );
}
