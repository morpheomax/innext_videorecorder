import { useState } from 'react';

const SPEEDS = [
  { value: 0.9, label: 'Pausada' },
  { value: 1, label: 'Normal' },
  { value: 1.1, label: 'Rapida (shorts)' },
];

/** Voice-over from text: a natural Spanish voice generated in the browser. */
export function VoiceoverPanel({ status, onGenerate, onCancel }: { status: string | null; onGenerate: (text: string, speed: number) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [speed, setSpeed] = useState(1);
  const busy = status !== null;
  return (
    <div className="space-y-2 rounded-lg border border-violet-400/20 bg-violet-400/[0.04] p-4">
      <p className="text-sm font-semibold text-white">Voz desde texto</p>
      <p className="text-xs text-slate-500">Escribe un guion y una voz natural en espanol lo lee. Se genera en tu navegador, gratis y sin subir el texto; la voz (unos 63 MB) se descarga solo la primera vez.</p>
      <textarea
        className="ui-input min-h-[96px] w-full resize-y text-[13px]"
        value={text}
        maxLength={5000}
        placeholder="En 1883 un volcan tino de rojo el cielo de todo el mundo..."
        onChange={(event) => setText(event.target.value)}
        disabled={busy}
        aria-label="Texto para la voz"
        title="El texto que leera la voz. Los numeros se leen en palabras."
      />
      <label className="block">
        <span className="ui-label mb-1.5 block">Velocidad</span>
        <select className="ui-select h-8 w-full text-xs" value={speed} onChange={(event) => setSpeed(Number(event.target.value))} disabled={busy} title="Que tan rapido habla la voz">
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
          <button type="button" className="ui-btn w-full" onClick={onCancel} title="Detiene la generacion de la voz">
            Cancelar
          </button>
        </div>
      ) : (
        <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => onGenerate(text, speed)} disabled={!text.trim()} title="Genera la voz y la agrega en la pista A3 Voz, en el playhead">
          Generar voz en el playhead
        </button>
      )}
    </div>
  );
}
