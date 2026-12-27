import { t } from '../../../i18n';
/**
 * Speech panels: the auto captions box (inside Subtitulos) and the transcript, where the video
 * is edited by text: click a word to go there, select words and remove them, remove fillers.
 */
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { SPEECH_LANGUAGES, SPEECH_MODELS, type SpeechQuality } from '../../../core/speech/models';
import { usePlayheadTime, type PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { CAPTION_LOOKS, findFillers, groupCaptions, transcriptText, type CaptionLook, type TimelineWord } from '../../../features/editor/model/captions/transcript';

export interface SpeechOptions {
  language: string;
  quality: SpeechQuality;
  look: CaptionLook;
  /** Mark one key word per caption in a yellow box (explainer shorts). */
  keywords?: boolean;
}

export interface SpeechJob {
  label: string;
  progress: number | null;
}

const wordKey = (word: TimelineWord) => `${word.clipId}:${word.index}`;

function formatClock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function SpeechSettings({ options, onChange, disabled }: { options: SpeechOptions; onChange: (options: SpeechOptions) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="space-y-1">
        <span className="ui-label">{t('Idioma')}</span>
        <select className="ui-select h-8 w-full text-xs" value={options.language} disabled={disabled} onChange={(event) => onChange({ ...options, language: event.target.value })} title={t('Idioma que se habla en el video. Elegirlo da mejores resultados que detectarlo')}>
          {SPEECH_LANGUAGES.map((language) => (
            <option key={language.value} value={language.value}>
              {language.label}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1">
        <span className="ui-label">{t('Calidad')}</span>
        <select className="ui-select h-8 w-full text-xs" value={options.quality} disabled={disabled} onChange={(event) => onChange({ ...options, quality: event.target.value as SpeechQuality })} title={t('Rapido descarga un modelo mas liviano; Preciso reconoce mejor pero pesa y tarda mas')}>
          {(Object.keys(SPEECH_MODELS) as SpeechQuality[]).map((quality) => (
            <option key={quality} value={quality}>
              {SPEECH_MODELS[quality].label} (~{SPEECH_MODELS[quality].sizeMb} {t('MB)')}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function JobStatus({ job, onCancel }: { job: SpeechJob; onCancel: () => void }) {
  return (
    <div className="space-y-2 rounded-md border border-emerald-300/20 bg-emerald-400/[0.06] p-2.5" role="status">
      <p className="text-xs text-emerald-100">{job.label}</p>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        {job.progress === null ? <div className="h-full w-1/3 animate-pulse rounded-full bg-emerald-400/70" /> : <div className="h-full rounded-full bg-emerald-400" style={{ width: `${Math.round(job.progress * 100)}%` }} />}
      </div>
      <button type="button" className="ui-btn ui-btn-ghost w-full" onClick={onCancel} title={t('Detiene la transcripcion. Lo descargado del modelo queda guardado')}>
        {t('Cancelar')}
      </button>
    </div>
  );
}

const PRIVACY_NOTE = t('Gratis y privado: el audio no sale de tu equipo. La primera vez se descarga el modelo de voz desde Hugging Face y queda guardado en el navegador.');

interface AutoCaptionsBoxProps {
  options: SpeechOptions;
  onOptionsChange: (options: SpeechOptions) => void;
  job: SpeechJob | null;
  hasTranscript: boolean;
  hasAutoCaptions: boolean;
  onRun: () => void;
  onCancel: () => void;
}

export function AutoCaptionsBox({ options, onOptionsChange, job, hasTranscript, hasAutoCaptions, onRun, onCancel }: AutoCaptionsBoxProps) {
  return (
    <div className="space-y-3 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
      <p className="ui-section-title">{t('Subtitulos automaticos')}</p>
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t('Estilo de subtitulos')}>
        {CAPTION_LOOKS.map((look) => (
          <button
            key={look.id}
            type="button"
            role="radio"
            aria-checked={options.look === look.id}
            className={['rounded-md border px-2 py-2 text-[11px] leading-4 transition-colors', options.look === look.id ? 'border-emerald-400/50 bg-emerald-400/10 text-white' : 'border-white/[0.07] text-zinc-300 hover:bg-white/[0.05]'].join(' ')}
            onClick={() => onOptionsChange({ ...options, look: look.id })}
            title={look.hint}
          >
            {look.label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[11px] text-zinc-300" title={t('Marca en una caja amarilla la palabra clave de cada subtitulo (un numero, o su palabra mas importante), como en los shorts explicativos. Se cambian luego en Texto animado.')}>
        <input type="checkbox" checked={options.keywords === true} onChange={(event) => onOptionsChange({ ...options, keywords: event.target.checked })} title={t('Resaltar la palabra clave de cada subtitulo')} />
        {t('Resaltar palabras clave')}
      </label>
      <SpeechSettings options={options} onChange={onOptionsChange} disabled={Boolean(job)} />
      {job ? (
        <JobStatus job={job} onCancel={onCancel} />
      ) : (
        <button type="button" className="ui-btn ui-btn-primary w-full" onClick={onRun} title={hasTranscript ? t('Crea los subtitulos desde la transcripcion que ya existe') : t('Reconoce la voz del video en tu equipo y crea los subtitulos sincronizados')}>
          {hasAutoCaptions ? t('Rehacer subtitulos automaticos') : hasTranscript ? t('Crear subtitulos desde la transcripcion') : t('Generar subtitulos desde la voz')}
        </button>
      )}
      <p className="text-[11px] leading-4 text-zinc-500">{PRIVACY_NOTE}</p>
    </div>
  );
}

const Paragraph = memo(function Paragraph({
  words,
  activeKey,
  selected,
  fillers,
  onWord,
}: {
  words: TimelineWord[];
  activeKey: string | null;
  selected: Set<string>;
  fillers: Set<string>;
  onWord: (word: TimelineWord, extend: boolean) => void;
}) {
  return (
    <p className="text-[13px] leading-6 text-zinc-300">
      <span className="mr-1.5 font-mono text-[10px] text-zinc-600">{formatClock(words[0].start)}</span>
      {words.map((word) => {
        const key = wordKey(word);
        return (
          <span key={key}>
            <button
              type="button"
              data-word={key}
              className={[
                'rounded px-0.5 transition-colors hover:bg-white/10',
                selected.has(key) ? 'bg-rose-500/30 text-white line-through decoration-rose-300/70' : '',
                key === activeKey ? 'bg-emerald-400/25 text-white' : '',
                fillers.has(key) && !selected.has(key) ? 'text-amber-200 underline decoration-amber-300/60 decoration-dotted underline-offset-4' : '',
              ].join(' ')}
              onClick={(event) => onWord(word, event.shiftKey)}
              title={t('{v0} · clic para ir, Mayus + clic para seleccionar un tramo{v1}', { v0: formatClock(word.start), v1: fillers.has(key) ? ' · posible muletilla' : '' })}
            >
              {word.text}
            </button>{' '}
          </span>
        );
      })}
    </p>
  );
});

interface TranscriptPanelProps {
  words: TimelineWord[];
  playhead: PlayheadStore;
  options: SpeechOptions;
  onOptionsChange: (options: SpeechOptions) => void;
  job: SpeechJob | null;
  onTranscribe: () => void;
  onCancel: () => void;
  onSeek: (time: number) => void;
  onRemove: (words: TimelineWord[]) => boolean;
  onRemoveFillers: () => void;
  onCopied: () => void;
}

export function TranscriptPanel({ words, playhead: playheadStore, options, onOptionsChange, job, onTranscribe, onCancel, onSeek, onRemove, onRemoveFillers, onCopied }: TranscriptPanelProps) {
  const playhead = usePlayheadTime(playheadStore);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const paragraphs = useMemo(() => groupCaptions(words, { maxChars: 90, maxDuration: 9, maxGap: 1.2 }), [words]);
  const fillers = useMemo(() => new Set(findFillers(words).map(wordKey)), [words]);
  const positions = useMemo(() => new Map(words.map((word, index) => [wordKey(word), index])), [words]);
  const active = words.find((word) => word.start <= playhead && playhead < word.end + 0.05);
  const activeKey = active ? wordKey(active) : null;
  // Words that no longer exist (after a cut) drop out of the selection.
  const selection = words.filter((word) => selected.has(wordKey(word)));

  function handleWord(word: TimelineWord, extend: boolean) {
    const position = positions.get(wordKey(word)) ?? 0;
    if (extend && anchor !== null) {
      const [from, to] = anchor < position ? [anchor, position] : [position, anchor];
      setSelected(new Set(words.slice(from, to + 1).map(wordKey)));
    } else {
      setAnchor(position);
      setSelected((current) => (current.size === 1 && current.has(wordKey(word)) ? new Set() : new Set([wordKey(word)])));
      onSeek(word.start);
    }
  }

  // Stable callback so paragraphs that did not change are not redrawn while playing.
  const handleRef = useRef(handleWord);
  handleRef.current = handleWord;
  const onWord = useCallback((word: TimelineWord, extend: boolean) => handleRef.current(word, extend), []);

  if (words.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-xs leading-5 text-zinc-400">{t('Transcribe la voz para editar el video como un texto: haz clic en una palabra para ir a ese momento, selecciona palabras y quitalas, o limpia las muletillas de una vez.')}</p>
        <SpeechSettings options={options} onChange={onOptionsChange} disabled={Boolean(job)} />
        {job ? (
          <JobStatus job={job} onCancel={onCancel} />
        ) : (
          <button type="button" className="ui-btn ui-btn-primary w-full" onClick={onTranscribe} title={t('Reconoce la voz del clip seleccionado (o del video principal) en tu equipo')}>
            {t('Transcribir la voz')}
          </button>
        )}
        <p className="text-[11px] leading-4 text-zinc-500">{PRIVACY_NOTE}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="ui-btn"
          disabled={selection.length === 0}
          onClick={() => {
            if (onRemove(selection)) {
              setSelected(new Set());
            }
          }}
          title={t('Corta del video el tiempo de las palabras seleccionadas y junta lo que queda (tambien en las otras pistas)')}
        >
          {t('Quitar seleccion')}{selection.length ? ` (${selection.length})` : ''}
        </button>
        <button type="button" className="ui-btn" disabled={fillers.size === 0} onClick={onRemoveFillers} title={t('Corta los eh, em, mm y los \'este\' o \'bueno\' dichos entre pausas (marcados en amarillo)')}>
          {t('Quitar muletillas')}{fillers.size ? ` (${fillers.size})` : ''}
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-ghost"
          onClick={() => {
            void navigator.clipboard?.writeText(transcriptText(words)).then(onCopied);
          }}
          title={t('Copia el texto de la transcripcion, por ejemplo para pedirle a Claude o ChatGPT un titulo o un resumen')}
        >
          {t('Copiar texto')}
        </button>
        <button type="button" className="ui-btn ui-btn-ghost" disabled={Boolean(job)} onClick={onTranscribe} title={t('Vuelve a reconocer la voz con el idioma y la calidad elegidos')}>
          {t('Transcribir de nuevo')}
        </button>
      </div>
      {job ? <JobStatus job={job} onCancel={onCancel} /> : null}
      <p className="text-[11px] leading-4 text-zinc-500">
        {words.length} {t('palabras. Clic en una palabra para ir a ese momento; Mayus + clic para seleccionar un tramo.')}
      </p>
      <div className="max-h-[52vh] space-y-2 overflow-y-auto pr-1">
        {paragraphs.map((paragraph) => {
          const keys = paragraph.words.map(wordKey);
          const paragraphActive = activeKey && keys.includes(activeKey) ? activeKey : null;
          const paragraphSelected = keys.some((key) => selected.has(key)) ? selected : EMPTY;
          return <Paragraph key={keys[0]} words={paragraph.words} activeKey={paragraphActive} selected={paragraphSelected} fillers={fillers} onWord={onWord} />;
        })}
      </div>
    </div>
  );
}

const EMPTY = new Set<string>();
