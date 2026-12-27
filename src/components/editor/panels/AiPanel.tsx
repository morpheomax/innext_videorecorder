import { getLocale, t } from '../../../i18n';
/**
 * "Editar con IA": two ways to let Claude, Gemini or ChatGPT edit the project (the user chooses).
 * - Your chat (free): copy the instructions, paste them in claude.ai, gemini.google.com or chatgpt.com, paste the
 *   answer back, review the steps and run the ones you want.
 * - Your API key (optional, paid by the user to the provider): an agent runs the tools itself.
 * Every step is one undo step either way.
 */
import { VIDEO_STYLES } from '../../../features/editor/model/motion/video-styles';
import { VOICES } from '../../../core/speech/voices';
import { buildReelRequest, REEL_VISUALS, type ReelVisual } from '../../../features/agent/reel-request';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { useEffect, useRef, useState } from 'react';
import { extractScript, parseScript, type ScriptReport, type ScriptStep } from '../../../features/agent/bridge';
import { AgentStopped, buildTaskMessage, LLM_PROVIDERS, runEditingAgent, type AgentEvent, type AgentFocus, type FrameRegion, type LlmProvider, type LlmSettings } from '../../../features/agent/llm';
import { buildAgentPrompt } from '../../../features/agent/prompt';
import { AGENT_TOOLS, type AgentState } from '../../../features/agent/tools';

/** What the user can point at for the request: selected clips, the in/out range, a frame region. */
export interface AiPointer {
  clips: Array<{ id: string; name: string }>;
  range: { start: number; end: number } | null;
  region: FrameRegion | null;
  regionTime?: number;
  picking: boolean;
}

interface AiPanelProps {
  getState: () => AgentState | null;
  notify: (message: string) => void;
  pointer?: AiPointer;
  onPickRegion?: () => void;
  onClearRegion?: () => void;
}

const clock = (value: number) => `${Math.floor(value / 60)}:${(value % 60).toFixed(1).padStart(4, '0')}`;


const SUGGESTIONS = [
  { label: t('Subtitulos de reel'), text: t('Transcribe la voz y agrega subtitulos estilo karaoke.') },
  { label: t('Limpiar la voz'), text: t('Quita las muletillas y las pausas de mas de un segundo.') },
  { label: t('Estructura de reel'), text: t('Agrega un gancho al inicio, una llamada a la accion al final y una barra de progreso.') },
  { label: t('Titulo animado'), text: t('Agrega al inicio un titulo animado con el tema del video.') },
  { label: t('Video animado'), text: t('Crea un video animado de 15 segundos solo con motion graphics: elige un estilo con list_video_styles (o el que te indique), arma 4 escenas con formas, texto cinetico y un contador siguiendo ese estilo, unidas con sus transiciones, un cierre con llamada a la accion, y al final aplica apply_video_style.') },
  { label: t('Cambiar estilo'), text: t('Muestrame los estilos de video disponibles (list_video_styles) y aplica el que mejor calce con el tema de este video con apply_video_style.') },
  { label: t('Short de historia'), text: t('Sigue la receta get_story_guide (kind "animated") y escribe un guion de 60 segundos sobre un dato curioso de historia. Crea una escena 3D por cada parte, con cortes, destellos y personajes que reaccionan. Pon la voz en off con el guion (add_voiceover) y subtitulos palabra por palabra (auto_captions, look "word-pop").') },
  { label: t('Mejores momentos'), text: t('Deja solo los 30 segundos mas interesantes de lo que se dice, para un short.') },
];

const SETTINGS_KEY = 'studio-recorder:ai-settings';

/** Chats the copy/paste mode can open; the user picks one, none is preferred. */
const CHAT_TARGETS = {
  claude: { label: t('Claude'), host: 'claude.ai', url: 'https://claude.ai/new' },
  gemini: { label: t('Gemini'), host: 'gemini.google.com', url: 'https://gemini.google.com/app' },
  chatgpt: { label: t('ChatGPT'), host: 'chatgpt.com', url: 'https://chatgpt.com/' },
} as const;
type ChatTarget = keyof typeof CHAT_TARGETS;

interface StoredSettings {
  provider: LlmProvider;
  model: string;
  remember: boolean;
  apiKey?: string;
}

function loadSettings(): StoredSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as StoredSettings | null;
    if (stored?.provider && LLM_PROVIDERS[stored.provider]) {
      return stored;
    }
  } catch {
    // Ignore a broken entry.
  }
  return { provider: 'claude', model: LLM_PROVIDERS.claude.models[0].id, remember: false };
}

const toolTitle = (name: string) => AGENT_TOOLS.find((tool) => tool.name === name)?.title ?? name;

function describeArgs(args: Record<string, unknown> | undefined) {
  const text = JSON.stringify(args ?? {});
  return text === '{}' ? '' : text.length > 140 ? `${text.slice(0, 140)}...` : text;
}

/** A numbered step of the create flow. */
function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-2 text-[12px] font-semibold text-white">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-400/20 text-[11px] text-sky-200" aria-hidden="true">
          {number}
        </span>
        {title}
      </p>
      {children}
    </div>
  );
}

export function AiPanel({ getState, notify, pointer, onPickRegion, onClearRegion }: AiPanelProps) {
  const [task, setTask] = useState<'create' | 'edit'>('create');
  const [mode, setMode] = useState<'chat' | 'api'>('chat');
  const [request, setRequest] = useState('');
  const [reelIdea, setReelIdea] = useState('');
  const [reelSeconds, setReelSeconds] = useState(30);
  const [reelStyle, setReelStyle] = useState('');
  const [reelFormat, setReelFormat] = useState<StudioFormat>('9:16');
  const [reelVoice, setReelVoice] = useState(VOICES[0].id);
  const [reelVisual, setReelVisual] = useState<ReelVisual>('illustrated');
  const [answer, setAnswer] = useState('');
  const [steps, setSteps] = useState<ScriptStep[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set());
  const [parseError, setParseError] = useState('');
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<ScriptReport | null>(null);
  /** Step indices that ran, in order (report results follow this order). */
  const [ran, setRan] = useState<number[]>([]);

  const [settings, setSettings] = useState<StoredSettings>(() => ({ provider: 'claude', model: LLM_PROVIDERS.claude.models[0].id, remember: false }));
  const [apiKey, setApiKey] = useState('');
  const [log, setLog] = useState<AgentEvent[]>([]);
  const controllerRef = useRef<AbortController | null>(null);
  const [useClips, setUseClips] = useState(true);
  const [useRange, setUseRange] = useState(true);

  const reelRequest = reelIdea.trim() ? buildReelRequest({ idea: reelIdea, seconds: reelSeconds, format: reelFormat, style: reelStyle || undefined, voice: reelVoice, visual: reelVisual }) : '';
  const creating = task === 'create';
  /** What the AI is asked: the built request when creating, the typed one when editing. */
  const ask = creating ? reelRequest : request;

  const focus: AgentFocus | undefined = !creating && pointer
    ? {
        clipIds: useClips ? pointer.clips.map((clip) => clip.id) : [],
        range: useRange ? pointer.range : null,
        region: pointer.region,
        time: pointer.regionTime,
      }
    : undefined;

  useEffect(() => {
    const stored = loadSettings();
    setSettings(stored);
    setApiKey(stored.remember ? stored.apiKey ?? '' : '');
  }, []);

  useEffect(() => {
    const value: StoredSettings = { ...settings, ...(settings.remember && apiKey ? { apiKey } : {}) };
    if (!settings.remember) {
      delete value.apiKey;
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  }, [settings, apiKey]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function copyPrompt(open?: ChatTarget) {
    const state = getState();
    if (!state) {
      return;
    }
    // Open the tab first, inside the click, so popup blockers allow it.
    const tab = open ? window.open(CHAT_TARGETS[open].url, '_blank', 'noopener') : null;
    try {
      await navigator.clipboard.writeText(buildAgentPrompt(state, ask, focus));
      notify(open ? t('Instrucciones copiadas. Pegalas en {label} y trae su respuesta.', { label: CHAT_TARGETS[open].label }) : t('Instrucciones copiadas. Pegalas en tu asistente de IA y trae su respuesta.'));
    } catch {
      tab?.close();
      notify(t('No se pudo copiar al portapapeles.'));
    }
  }

  function review(text = answer) {
    setReport(null);
    try {
      const parsed = parseScript(extractScript(text));
      setSteps(parsed);
      setChosen(new Set(parsed.map((_, index) => index)));
      setParseError('');
    } catch (error) {
      setSteps(null);
      setParseError(error instanceof Error ? error.message : String(error));
    }
  }

  async function pasteAnswer() {
    try {
      const text = await navigator.clipboard.readText();
      setAnswer(text);
      review(text);
    } catch {
      notify(t('El navegador no dejo leer el portapapeles. Pega la respuesta con Ctrl/Cmd + V.'));
    }
  }

  async function runSteps() {
    const api = window.studioRecorder;
    if (!api || !steps) {
      return;
    }
    const indices = steps.map((_, index) => index).filter((index) => chosen.has(index));
    if (indices.length === 0) {
      return;
    }
    const selected = indices.map((index) => steps[index]);
    setRan(indices);
    setRunning(true);
    try {
      const result = await api.run(selected);
      setReport(result);
      notify(result.ok ? t('Listo: {completed} paso(s). Cada uno se deshace con Ctrl/Cmd + Z.', { completed: result.completed }) : t('Se detuvo en el paso {v0}.', { v0: result.completed + 1 }));
    } finally {
      setRunning(false);
    }
  }

  async function runAgent() {
    const api = window.studioRecorder;
    const state = getState();
    if (!api || !state || !ask.trim()) {
      notify(creating ? t('Escribe primero de que trata tu video.') : t('Escribe primero que quieres cambiar.'));
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setRunning(true);
    setLog([]);
    const llm: LlmSettings = { provider: settings.provider, model: settings.model, apiKey };
    try {
      const done = await runEditingAgent(llm, buildTaskMessage(state, ask, focus), (name, args) => api.call(name, args), (event) => setLog((current) => [...current, event]), controller.signal);
      notify(t('La IA termino: {done} paso(s). Cada uno se deshace con Ctrl/Cmd + Z.', { done }));
    } catch (error) {
      const stopped = error instanceof AgentStopped || controller.signal.aborted;
      const message = stopped ? t('Detenido. Los pasos ya hechos quedan y se pueden deshacer.') : error instanceof Error ? error.message : String(error);
      setLog((current) => [...current, { type: 'error', message }]);
      notify(message);
    } finally {
      setRunning(false);
      controllerRef.current = null;
    }
  }

  const provider = LLM_PROVIDERS[settings.provider];

  return (
    <section className="space-y-3" aria-labelledby="ai-panel-title">
      <p id="ai-panel-title" className="text-sm font-semibold text-white">
        {t('Editar con IA')}
      </p>
      <p className="rounded-md border border-emerald-400/20 bg-emerald-400/[0.05] px-2 py-1.5 text-[11px] leading-4 text-emerald-100">
        {t('Usas tu propia IA (tu chat o tu API key): cada uso corre por tu cuenta, nunca por la nuestra. No tenemos servidores de IA ni guardamos tus datos.')}
      </p>
      <div className="ui-segmented w-full" role="radiogroup" aria-label={t('Que hacer con la IA')}>
        <button type="button" role="radio" aria-checked={task === 'create'} className="ui-segment flex-1" data-active={task === 'create'} onClick={() => setTask('create')} title={t('Un video nuevo solo con tu idea: guion, voz, escenas animadas o videos de stock, subtitulos, sonidos y portada')}>
          {t('Crear un video')}
        </button>
        <button type="button" role="radio" aria-checked={task === 'edit'} className="ui-segment flex-1" data-active={task === 'edit'} onClick={() => setTask('edit')} title={t('Pide cambios sobre lo que ya esta en la timeline')}>
          {t('Editar este video')}
        </button>
      </div>
      {task === 'create' ? (
        <>
      <div className="space-y-3">
        <Step number={1} title={t('De que trata tu video')}>
          <textarea
            className="ui-input min-h-[64px] w-full resize-y py-2 text-xs"
            placeholder={t('Ej: 3 errores al tomar cafe en la manana, para mi cafeteria en Santiago')}
            value={reelIdea}
            onChange={(event) => setReelIdea(event.target.value)}
            aria-label={t('Idea del video')}
            title={t('El tema, para quien es y cualquier dato que quieras incluir. La IA escribe el guion')}
          />
        </Step>
        <Step number={2} title={t('Como se ve')}>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t('Imagen del video')}>
            {REEL_VISUALS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={reelVisual === entry.id}
                className={['rounded-md border px-1.5 py-2 text-[11px] leading-4 transition-colors', reelVisual === entry.id ? 'border-sky-400/60 bg-sky-400/10 text-white' : 'border-white/[0.07] text-zinc-300 hover:bg-white/[0.05]'].join(' ')}
                onClick={() => setReelVisual(entry.id)}
                title={entry.hint}
              >
                {entry.short}
              </button>
            ))}
          </div>
          <p className="text-[10px] leading-4 text-zinc-500">{REEL_VISUALS.find((entry) => entry.id === reelVisual)?.hint}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <select className="ui-select h-8 w-full text-xs" value={reelStyle} onChange={(event) => setReelStyle(event.target.value)} aria-label={t('Estilo visual del video')} title={t('Colores, tipografia, animaciones y acabado')}>
              <option value="">{t('Estilo: que elija la IA')}</option>
              {VIDEO_STYLES.map((style) => (
                <option key={style.id} value={style.id}>
                  {t('Estilo:')} {style.label}
                </option>
              ))}
            </select>
            <select className="ui-select h-8 w-full text-xs" value={reelFormat} onChange={(event) => setReelFormat(event.target.value as StudioFormat)} aria-label={t('Formato del video')} title={t('9:16 para Reels, TikTok y Shorts; 4:5 o 1:1 para el feed; 16:9 para YouTube')}>
              {(['9:16', '4:5', '1:1', '16:9'] as const).map((value) => (
                <option key={value} value={value}>
                  {t('Formato')} {value}
                </option>
              ))}
            </select>
            <select className="ui-select h-8 w-full text-xs" value={reelSeconds} onChange={(event) => setReelSeconds(Number(event.target.value))} aria-label={t('Duracion del video')} title={t('Duracion aproximada')}>
              {[15, 30, 45, 60].map((value) => (
                <option key={value} value={value}>
                  {value} {t('segundos')}
                </option>
              ))}
            </select>
            <select className="ui-select h-8 w-full text-xs" value={reelVoice} onChange={(event) => setReelVoice(event.target.value)} aria-label={t('Voz del video')} title={t('Voz natural que lee el guion (se genera en tu navegador, gratis)')}>
              {VOICES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {t('Voz:')} {entry.label}
                </option>
              ))}
            </select>
          </div>
          {getLocale() === 'en' ? <p className="text-[11px] leading-4 text-amber-200/80">The voices speak Spanish only for now, so the script will be in Spanish.</p> : null}
          {reelRequest ? (
            <details className="text-[11px] text-zinc-400">
              <summary className="cursor-pointer" title={t('El pedido que recibe la IA, con todo lo que elegiste')}>{t('Ver el pedido para la IA')}</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 font-mono text-[10px] leading-4 text-zinc-300">{reelRequest}</pre>
            </details>
          ) : null}
        </Step>
      </div>
        </>
      ) : (
        <>
      <label className="sr-only" htmlFor="agent-request">
        {t('Que quieres cambiar')}
      </label>
      <textarea
        id="agent-request"
        className="ui-input min-h-[68px] w-full resize-y py-2 text-xs"
        placeholder={t('Ej: agrega un titulo al inicio y quita el silencio del segundo 12 al 15')}
        value={request}
        onChange={(event) => setRequest(event.target.value)}
        title={t('Lo que quieres que haga la IA')}
        rows={3}
      />
      {pointer ? (
        <div className="space-y-1.5 rounded-lg border border-white/[0.07] p-2" role="group" aria-label={t('Senalar para la IA')}>
          <p className="text-[11px] text-zinc-400">{t('Señalar (opcional): la IA aplica tu pedido a esto.')}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {pointer.clips.length > 0 ? (
              <label className="flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-zinc-200" title={t('Incluir el clip seleccionado en el pedido')}>
                <input type="checkbox" checked={useClips} onChange={(event) => setUseClips(event.target.checked)} />
                {pointer.clips.length === 1 ? t('Clip: {v0}', { v0: pointer.clips[0].name.slice(0, 22) }) : `${pointer.clips.length} clips`}
              </label>
            ) : null}
            {pointer.range ? (
              <label className="flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-zinc-200" title={t('Incluir el rango de entrada y salida (I / O) en el pedido')}>
                <input type="checkbox" checked={useRange} onChange={(event) => setUseRange(event.target.checked)} />
                {t('Rango')} {clock(pointer.range.start)}–{clock(pointer.range.end)}
              </label>
            ) : null}
            {pointer.region ? (
              <span className="flex items-center gap-1 rounded-full border border-amber-300/40 px-2 py-0.5 text-amber-200">
                {t('Zona marcada')}
                <button type="button" className="text-amber-200 hover:text-white" onClick={onClearRegion} title={t('Quitar la zona marcada')} aria-label={t('Quitar la zona marcada')}>×</button>
              </span>
            ) : null}
            <button type="button" className="ui-btn ui-btn-sm px-2 text-[11px]" onClick={onPickRegion} disabled={pointer.picking} title={t('Arrastra un rectangulo sobre la vista previa para indicar donde (por ejemplo: destaca esto, pon el texto aqui, desenfoca esta zona)')}>
              {pointer.picking ? t('Marcando en la vista previa...') : pointer.region ? t('Marcar otra zona') : t('Marcar zona en la vista previa')}
            </button>
          </div>
          {pointer.clips.length === 0 && !pointer.range ? <p className="text-[10px] text-zinc-500">{t('Selecciona un clip o marca entrada y salida (I / O) para señalarlos.')}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((suggestion) => (
          <button key={suggestion.label} type="button" className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.06]" onClick={() => setRequest(suggestion.text)} title={suggestion.text}>
            {suggestion.label}
          </button>
        ))}
      </div>

        </>
      )}
      {creating ? (
        <Step number={3} title={t('Elige tu IA')}>
          <span className="sr-only">{t('Tu chat gratis o tu API key')}</span>
        </Step>
      ) : null}
      <div className="ui-segmented w-full" role="radiogroup" aria-label={t('Como usar la IA')}>
        <button type="button" role="radio" aria-checked={mode === 'chat'} className="ui-segment flex-1" data-active={mode === 'chat'} onClick={() => setMode('chat')} title={t('Gratis: usa tu cuenta de Claude, Gemini o ChatGPT copiando y pegando')}>
          {t('Tu chat (gratis)')}
        </button>
        <button type="button" role="radio" aria-checked={mode === 'api'} className="ui-segment flex-1" data-active={mode === 'api'} onClick={() => setMode('api')} title={t('Opcional: la IA edita sola con tu propia API key de Anthropic u OpenAI')}>
          {t('Tu API key')}
        </button>
      </div>

      {mode === 'chat' ? (
        <div className="space-y-2">
          <p className="ui-hint">{creating ? t('Toca tu chat: se copia el pedido y se abre en otra pestana. Pegalo alli (Ctrl/Cmd + V), espera la respuesta y copiala completa.') : t('1. Copia las instrucciones y pegalas en tu chat. 2. Copia su respuesta y traela aqui. 3. Revisa los pasos y ejecutalos.')}</p>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(CHAT_TARGETS) as ChatTarget[]).map((id) => (
              <button key={id} type="button" className="ui-btn" onClick={() => void copyPrompt(id)} disabled={creating && !ask} title={creating && !ask ? t('Escribe primero de que trata tu video (paso 1)') : t('Copia las instrucciones y el proyecto, y abre {host} en otra pestana', { host: CHAT_TARGETS[id].host })}>
                {CHAT_TARGETS[id].label}
              </button>
            ))}
          </div>
          <button type="button" className="ui-btn ui-btn-ghost w-full" onClick={() => void copyPrompt()} disabled={creating && !ask} title={t('Copia instrucciones y el estado del proyecto para pegarlos en cualquier otro asistente')}>
            {t('Copiar instrucciones para otra IA')}
          </button>
          {creating ? <Step number={4} title={t('Pega la respuesta y crea el video')}><span className="sr-only">{t('Respuesta del chat')}</span></Step> : null}
          <label className="sr-only" htmlFor="agent-script">
            {t('Respuesta JSON de la IA')}
          </label>
          <textarea
            id="agent-script"
            className="ui-input h-24 w-full resize-y font-mono text-[11px]"
            placeholder={t('Pega aqui la respuesta del chat (puede venir con texto alrededor)')}
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value);
              setSteps(null);
            }}
            spellCheck={false}
            title={t('Pega aqui la respuesta del asistente')}
          />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="ui-btn ui-btn-ghost" onClick={() => void pasteAnswer()} title={t('Lee la respuesta del portapapeles y muestra sus pasos')}>
              {t('Pegar respuesta')}
            </button>
            <button type="button" className="ui-btn" onClick={() => review()} disabled={!answer.trim()} title={t('Muestra los pasos de la respuesta antes de ejecutarlos')}>
              {t('Revisar pasos')}
            </button>
          </div>
          {parseError ? <p className="text-[11px] text-orange-200">{parseError}</p> : null}
          {steps && creating ? (
            <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => void runSteps()} disabled={running || chosen.size === 0} title={t('Crea el video con todos los pasos de la respuesta. Cada paso se deshace con Ctrl/Cmd + Z')}>
              {running ? t('Creando el video... (la voz tarda unos segundos por frase)') : t('Crear el video ({size} pasos)', { size: chosen.size })}
            </button>
          ) : null}
          {steps ? (
            <details className="space-y-2" open={!creating}>
              <summary className={creating ? 'cursor-pointer text-[11px] text-zinc-400' : 'sr-only'} title={t('Revisa o desmarca pasos antes de crear el video')}>
                {t('Ver los pasos (')}{steps.length})
              </summary>
              <ol className="max-h-56 space-y-1 overflow-auto" aria-label={t('Pasos de la IA')}>
                {steps.map((step, index) => {
                  const position = ran.indexOf(index);
                  const result = position >= 0 ? report?.results[position] : undefined;
                  return (
                    <li key={index} className={['flex items-start gap-2 rounded-md border px-2 py-1.5 text-[11px]', result ? (result.ok ? 'border-emerald-400/30' : 'border-orange-400/40') : 'border-white/[0.06]'].join(' ')}>
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={chosen.has(index)}
                        onChange={() =>
                          setChosen((current) => {
                            const next = new Set(current);
                            if (next.has(index)) {
                              next.delete(index);
                            } else {
                              next.add(index);
                            }
                            return next;
                          })
                        }
                        title={t('Incluir este paso')}
                        aria-label={t('Incluir paso {v0}: {v1}', { v0: index + 1, v1: toolTitle(step.tool) })}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-zinc-100">
                          {index + 1}. {toolTitle(step.tool)}
                        </span>{' '}
                        <span className="break-all font-mono text-zinc-500">{describeArgs(step.args)}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
              {creating ? null : (
                <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => void runSteps()} disabled={running || chosen.size === 0} title={t('Ejecuta los pasos marcados en orden; se detiene en el primer error')}>
                  {running ? t('Ejecutando...') : t('Ejecutar {size} paso(s)', { size: chosen.size })}
                </button>
              )}
            </details>
          ) : null}
          {report && creating ? (
            <p className={['rounded-md border px-2 py-1.5 text-[11px] leading-4', report.ok ? 'border-emerald-400/30 text-emerald-100' : 'border-orange-400/40 text-orange-100'].join(' ')} role="status">
              {report.ok ? t('Listo: el video esta en la timeline. Dale ▶ para verlo y usa Exportar para descargarlo. La portada y el texto para redes se descargaron aparte.') : t('Se detuvo en el paso {v0}: {v1} Lo hecho hasta ahi quedo en la timeline; puedes pedirle a tu chat que corrija ese paso.', { v0: report.completed + 1, v1: report.results[report.results.length - 1]?.message ?? '' })}
            </p>
          ) : null}
          {report ? (
            <ol className="max-h-40 space-y-1 overflow-auto text-[11px]" aria-label={t('Resultado del script')}>
              {report.results.map((step, index) => (
                <li key={index} className={step.ok ? 'text-emerald-200' : 'text-orange-200'}>
                  {index + 1}. {step.tool}: {step.message}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="ui-label">{t('Proveedor')}</span>
              <select
                className="ui-select h-8 w-full text-xs"
                value={settings.provider}
                disabled={running}
                onChange={(event) => {
                  const next = event.target.value as LlmProvider;
                  setSettings({ ...settings, provider: next, model: LLM_PROVIDERS[next].models[0].id });
                  setApiKey('');
                }}
                title={t('Con que IA editar')}
              >
                {(Object.keys(LLM_PROVIDERS) as LlmProvider[]).map((id) => (
                  <option key={id} value={id}>
                    {LLM_PROVIDERS[id].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="ui-label">{t('Modelo')}</span>
              <input className="ui-input h-8 w-full text-xs" list="ai-models" value={settings.model} disabled={running} onChange={(event) => setSettings({ ...settings, model: event.target.value })} title={t('Modelo a usar; puedes escribir otro de tu cuenta')} />
              <datalist id="ai-models">
                {provider.models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </datalist>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="ui-label">{t('API key')}</span>
            <input type="password" autoComplete="off" className="ui-input h-8 w-full font-mono text-xs" placeholder={provider.keyHint} value={apiKey} disabled={running} onChange={(event) => setApiKey(event.target.value)} title={t('Tu API key: se usa solo desde este navegador para hablar con el proveedor')} />
          </label>
          <label className="flex items-center gap-2 text-[11px] text-zinc-400" title={t('Guarda la key en este navegador para no escribirla otra vez. No la actives en un equipo compartido')}>
            <input type="checkbox" checked={settings.remember} onChange={(event) => setSettings({ ...settings, remember: event.target.checked })} />
            {t('Recordar la key en este navegador')}
          </label>
          {running ? (
            <button type="button" className="ui-btn w-full" onClick={() => controllerRef.current?.abort()} title={t('Detiene a la IA; los pasos ya hechos se pueden deshacer')}>
              {t('Detener')}
            </button>
          ) : (
            <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => void runAgent()} disabled={!apiKey.trim() || !ask.trim()} title={creating ? t('La IA crea el video sola con las herramientas del editor') : t('La IA lee el proyecto y hace los cambios con las herramientas del editor')}>
              {creating ? t('Crear el video con') : t('Editar con')} {({ claude: 'Claude', gemini: 'Gemini', openai: 'ChatGPT' } as const)[settings.provider]}
            </button>
          )}
          {log.length ? (
            <ol className="max-h-56 space-y-1 overflow-auto text-[11px]" aria-label={t('Lo que hizo la IA')} aria-live="polite">
              {log.map((event, index) => (
                <li key={index} className={event.type === 'error' ? 'text-orange-200' : event.type === 'tool' ? (event.ok ? 'text-emerald-200' : 'text-orange-200') : 'text-zinc-300'}>
                  {event.type === 'text' ? event.text : event.type === 'tool' ? `${toolTitle(event.name)}: ${event.message}` : event.type === 'done' ? t('Listo ({steps} paso(s)).', { steps: event.steps }) : event.message}
                </li>
              ))}
            </ol>
          ) : null}
          <p className="text-[11px] leading-4 text-zinc-500">
            {t('Opcional y de pago en tu cuenta del proveedor (la suscripcion de Claude.ai, Gemini o ChatGPT Plus no incluye la API; Gemini tiene un nivel gratuito con limites). La key y el proyecto van directo de tu navegador al proveedor; tus videos y audio no se envian, solo la descripcion del proyecto, la transcripcion y los fotogramas que la IA pida.')}{' '}
            <a className="underline" href={provider.keyUrl} target="_blank" rel="noopener noreferrer">
              {t('Crear una key')}
            </a>
          </p>
        </div>
      )}
    </section>
  );
}
