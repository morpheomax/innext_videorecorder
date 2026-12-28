import { getLocale, t } from '../../../i18n';
import { useEffect, useRef, useState } from 'react';
import { startVoiceRecording, type VoiceRecording } from '../../../core/capture/voice-recorder';
import { voiceInfo, defaultVoiceFor } from '../../../core/speech/voices';
import { VoiceSelect } from './VoiceSelect';

const SPEEDS = [
  { value: 0.9, label: t('Pausada') },
  { value: 1, label: t('Normal') },
  { value: 1.1, label: t('Rapida (shorts)') },
];

/** Voice-over from text: a natural Spanish or English voice generated in the browser. */
type RecordState = { phase: 'idle' } | { phase: 'countdown'; left: number } | { phase: 'recording'; since: number } | { phase: 'error'; message: string };

/** Records the user's own voice with the script as a teleprompter (3 s countdown, level meter). */
function RecordVoice({ text, busy, onRecorded, label }: { text: string; busy: boolean; onRecorded: (recording: Blob) => Promise<boolean>; label?: string }) {
  const [state, setState] = useState<RecordState>({ phase: 'idle' });
  const [level, setLevel] = useState(0);
  const [now, setNow] = useState(0);
  const recording = useRef<VoiceRecording | null>(null);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };
  useEffect(() => () => {
    clearTimers();
    recording.current?.cancel();
  }, []);
  useEffect(() => {
    if (state.phase !== 'recording') {
      return undefined;
    }
    let frame = 0;
    const tick = () => {
      setLevel(recording.current?.level() ?? 0);
      setNow(Date.now());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state.phase]);

  async function start() {
    try {
      // The microphone is asked for first, so the countdown starts once it is allowed.
      recording.current = await startVoiceRecording();
    } catch (error) {
      setState({ phase: 'error', message: error instanceof DOMException && error.name === 'NotAllowedError' ? t('El navegador no dio permiso para usar el microfono.') : t('No se pudo abrir el microfono: {message}', { message: error instanceof Error ? error.message : String(error) }) });
      return;
    }
    // The first seconds (the countdown) are recorded too and trimmed later with the silence.
    [3, 2, 1].forEach((left, index) => timers.current.push(window.setTimeout(() => setState({ phase: 'countdown', left }), index * 1000)));
    timers.current.push(window.setTimeout(() => setState({ phase: 'recording', since: Date.now() }), 3000));
    setState({ phase: 'countdown', left: 3 });
  }

  async function finish() {
    clearTimers();
    const current = recording.current;
    recording.current = null;
    setState({ phase: 'idle' });
    if (current) {
      await onRecorded(await current.stop());
    }
  }

  function cancel() {
    clearTimers();
    recording.current?.cancel();
    recording.current = null;
    setState({ phase: 'idle' });
  }

  if (state.phase === 'countdown' || state.phase === 'recording') {
    const seconds = state.phase === 'recording' ? Math.max(0, (now - state.since) / 1000) : 0;
    return (
      <div className="space-y-2" data-testid="voice-recorder">
        <div className="max-h-48 overflow-y-auto rounded-md border border-white/10 bg-black/40 p-3 text-[15px] leading-6 text-white" aria-label={t('Teleprompter')}>
          {text.trim() ? text : <span className="text-slate-500">{t('Habla con naturalidad, como si se lo contaras a alguien.')}</span>}
        </div>
        {state.phase === 'countdown' ? (
          <p className="text-center text-2xl font-bold text-violet-200" role="status">{t('Empieza en {v0}...', { v0: state.left })}</p>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-rose-200" role="status">
              <span>{t('Grabando')} · {seconds.toFixed(0)} s</span>
              <span className="text-slate-500">{level < 0.25 ? t('Muy bajo: acercate al microfono') : level > 0.92 ? t('Muy alto: alejate un poco') : t('Buen nivel')}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded bg-white/10" aria-hidden="true">
              <div className="h-full bg-emerald-400 transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="ui-btn" onClick={cancel} title={t('Descarta la grabacion')}>
            {t('Descartar')}
          </button>
          <button type="button" className="ui-btn ui-btn-primary" onClick={() => void finish()} disabled={state.phase !== 'recording'} title={t('Termina y agrega tu voz en la pista A3 Voz, en el playhead')}>
            {t('Terminar')}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <button type="button" className="ui-btn w-full" onClick={() => void start()} disabled={busy} title={t('Graba tu voz con el microfono; el texto de arriba aparece como teleprompter')}>
        {label ?? t('Grabar mi voz')}
      </button>
      <p className="text-[11px] leading-4 text-slate-500">{t('Lo mas natural es tu propia voz: el texto se muestra mientras grabas, y al terminar se quita el ruido de fondo y se ajusta el volumen.')}</p>
      {state.phase === 'error' ? <p className="text-[11px] leading-4 text-rose-300" role="alert">{state.message}</p> : null}
    </div>
  );
}

export interface GuideBeat {
  id: string;
  text: string;
  start: number;
  duration: number;
}

/**
 * The beats of a reel made with a guide voice: the user records each one with its text as a
 * teleprompter, and the video adjusts to how long they take. Then the captions are made again.
 */
function RecordOverReel({ beats, recorded, language, busy, onRecordBeat, onRecaption }: { beats: GuideBeat[]; recorded: number; language: 'es' | 'en'; busy: boolean; onRecordBeat: (id: string, recording: Blob) => Promise<boolean>; onRecaption: (language: 'spanish' | 'english') => Promise<void> }) {
  const [current, setCurrent] = useState(0);
  const beat = beats[Math.min(current, beats.length - 1)];
  if (!beat && recorded === 0) {
    return null;
  }
  return (
    <div className="space-y-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.04] p-3" data-testid="record-over-reel">
      <p className="text-sm font-semibold text-white">{t('Grabar mi voz sobre el reel')}</p>
      {beat ? (
        <>
          <p className="text-[11px] leading-4 text-slate-400">{t('Quedan {v0} tramos con la voz guia. Graba cada uno: el video se alarga o acorta a lo que dures.', { v0: beats.length })}</p>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            {t('Tramo')}
            <select className="ui-select h-7 flex-1 text-xs" value={beat.id} onChange={(event) => setCurrent(beats.findIndex((entry) => entry.id === event.target.value))} disabled={busy} aria-label={t('Tramo a grabar')}>
              {beats.map((entry, index) => (
                <option key={entry.id} value={entry.id}>
                  {index + 1}. {entry.text.slice(0, 40)}
                </option>
              ))}
            </select>
          </label>
          <RecordVoice key={beat.id} text={beat.text} busy={busy} onRecorded={(recording) => onRecordBeat(beat.id, recording)} label={t('Grabar este tramo')} />
        </>
      ) : (
        <p className="text-[11px] leading-4 text-emerald-200">{t('Todos los tramos tienen tu voz.')}</p>
      )}
      {recorded > 0 ? (
        <button type="button" className="ui-btn w-full" onClick={() => void onRecaption(language === 'en' ? 'english' : 'spanish')} disabled={busy} title={t('Transcribe tu voz en el navegador (Whisper) y rehace los subtitulos palabra por palabra')}>
          {t('Rehacer subtitulos con mi voz')}
        </button>
      ) : null}
    </div>
  );
}

/** Voice-over from text: a natural Spanish or English voice generated in the browser, or the user's own voice. */
export function VoiceoverPanel({ status, onGenerate, onCancel, onRecorded, beats = [], recordedBeats = 0, onRecordBeat, onRecaption }: { status: string | null; onGenerate: (text: string, speed: number, voice: string) => void; onCancel: () => void; onRecorded: (recording: Blob) => Promise<boolean>; beats?: GuideBeat[]; recordedBeats?: number; onRecordBeat?: (id: string, recording: Blob) => Promise<boolean>; onRecaption?: (language: 'spanish' | 'english') => Promise<void> }) {
  const [text, setText] = useState('');
  const [speed, setSpeed] = useState(1);
  const [voice, setVoice] = useState(() => defaultVoiceFor(getLocale()));
  const chosen = voiceInfo(voice);
  const busy = status !== null;
  return (
    <div className="space-y-2">
    {onRecordBeat && onRecaption ? <RecordOverReel beats={beats} recorded={recordedBeats} language={chosen.language} busy={busy} onRecordBeat={onRecordBeat} onRecaption={onRecaption} /> : null}
    <div className="space-y-2 rounded-lg border border-violet-400/20 bg-violet-400/[0.04] p-4">
      <p className="text-sm font-semibold text-white">{t('Voz desde texto')}</p>
      <p className="text-xs text-slate-500">{t('Escribe un guion y una voz lo lee. Las voces del navegador son gratis y el texto no sale de tu equipo (cada modelo se descarga una sola vez); las de tu IA usan tu clave. O graba tu propia voz.')}</p>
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
      <div>
        <VoiceSelect value={voice} onChange={setVoice} disabled={busy} />
        <span className="mt-1 block text-[11px] leading-4 text-slate-500">{chosen.language === 'en' ? t('Esta voz habla ingles: escribe el texto en ingles.') : t('Esta voz habla espanol: escribe el texto en espanol.')}</span>
        {chosen.credit ? <span className="mt-1 block text-[11px] leading-4 text-slate-500">{t('Licencia')} {chosen.license}{t(': si publicas el audio, da credito:')} {chosen.credit}.</span> : null}
      </div>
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
      <div className="border-t border-white/10 pt-2">
        <RecordVoice text={text} busy={busy} onRecorded={onRecorded} />
      </div>
    </div>
    </div>
  );
}
