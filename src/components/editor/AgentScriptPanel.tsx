import { useState } from 'react';
import type { ScriptReport } from '../../features/agent/bridge';
import { buildAgentPrompt } from '../../features/agent/prompt';
import type { AgentState } from '../../features/agent/tools';

interface AgentScriptPanelProps {
  getState: () => AgentState | null;
  notify: (message: string) => void;
}

/**
 * Lets any chat assistant edit the project: copy the instructions (with the current project),
 * paste the assistant's JSON answer and run it. Every step is one undo step.
 */
export function AgentScriptPanel({ getState, notify }: AgentScriptPanelProps) {
  const [request, setRequest] = useState('');
  const [script, setScript] = useState('');
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<ScriptReport | null>(null);

  async function copyPrompt() {
    const state = getState();
    if (!state) {
      return;
    }
    try {
      await navigator.clipboard.writeText(buildAgentPrompt(state, request));
      notify('Instrucciones copiadas. Pegalas en tu asistente de IA y trae su respuesta JSON.');
    } catch {
      notify('No se pudo copiar al portapapeles.');
    }
  }

  async function runScript() {
    const api = window.studioRecorder;
    if (!api || !script.trim()) {
      return;
    }
    setRunning(true);
    try {
      const result = await api.run(script);
      setReport(result);
      notify(result.ok ? `Script ejecutado: ${result.completed} paso(s).` : `El script se detuvo en el paso ${result.completed + 1}.`);
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="space-y-2 rounded-lg border border-violet-300/20 bg-violet-400/[0.04] p-3" aria-labelledby="agent-script-title">
      <p id="agent-script-title" className="text-sm font-semibold text-white">Editar con IA</p>
      <p className="ui-hint">1. Describe el cambio y copia las instrucciones. 2. Pegalas en tu asistente (Claude, ChatGPT...). 3. Pega aqui su respuesta JSON y ejecutala. Cada paso se puede deshacer.</p>
      <label className="sr-only" htmlFor="agent-request">Que quieres cambiar</label>
      <input id="agent-request" className="ui-input w-full text-xs" placeholder="Ej: agrega un titulo al inicio y quita el silencio del segundo 12 al 15" value={request} onChange={(event) => setRequest(event.target.value)} title="Lo que quieres que haga la IA" />
      <button type="button" className="ui-btn w-full" onClick={() => void copyPrompt()} title="Copia instrucciones y el estado del proyecto para pegarlos en un asistente de IA">
        Copiar instrucciones para la IA
      </button>
      <label className="sr-only" htmlFor="agent-script">Respuesta JSON de la IA</label>
      <textarea
        id="agent-script"
        className="ui-input h-28 w-full resize-y font-mono text-[11px]"
        placeholder='[{"tool": "add_text", "args": {"text": "Hola", "start": 0}}]'
        value={script}
        onChange={(event) => setScript(event.target.value)}
        spellCheck={false}
        title="Pega aqui la respuesta JSON del asistente"
      />
      <button type="button" className="ui-btn ui-btn-primary w-full" onClick={() => void runScript()} disabled={running || !script.trim()} title="Ejecuta los pasos en orden; se detiene en el primer error">
        {running ? 'Ejecutando...' : 'Ejecutar script'}
      </button>
      {report ? (
        <ol className="max-h-40 space-y-1 overflow-auto text-[11px]" aria-label="Resultado del script">
          {report.results.map((step, index) => (
            <li key={index} className={step.ok ? 'text-emerald-200' : 'text-orange-200'}>
              {index + 1}. {step.tool}: {step.message}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
