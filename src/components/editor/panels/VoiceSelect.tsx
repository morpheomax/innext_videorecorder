import { t } from '../../../i18n';
import { useEffect, useRef, useState } from 'react';
import { isLocalVoice, VOICES, voiceInfo, type VoiceInfo } from '../../../core/speech/voices';
import { cloudVoiceReady, getVoiceTone, setVoiceTone, VOICE_TONES, type VoiceTone } from '../../../core/speech/cloud-voices';
import { onSettingsChange } from '../../../features/agent/llm-settings';

/** Value of the "my own voice" option, where a panel offers it. */
export const OWN_VOICE = 'self';

const SAMPLE_TEXT = { es: 'Hola, así suena esta voz. ¿Te gusta cómo queda en tu video?', en: 'Hi, this is how this voice sounds. Do you like it for your video?' };

function sizeNote(voice: VoiceInfo) {
  if (voice.engine === 'kokoro') {
    return t('{v0} MB, una vez', { v0: voice.sizeMb });
  }
  if (voice.engine === 'piper') {
    return t('{v0} MB', { v0: voice.sizeMb });
  }
  return t('con tu clave');
}

/** Re-renders when the AI panel key changes (cloud voices turn on or off). */
function useAiKeyVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => onSettingsChange(() => setVersion((value) => value + 1)), []);
  return version;
}

/**
 * Voice picker shared by the voice panel and the reel assistant: free voices in the browser
 * (Kokoro, the most natural, and Piper), voices from the user's own AI (need its key), and
 * optionally "my own voice". A ▶ button plays a short sample; cloud voices also take a tone.
 */
export function VoiceSelect({ value, onChange, disabled, allowOwnVoice, label }: { value: string; onChange: (voice: string) => void; disabled?: boolean; allowOwnVoice?: boolean; label?: string }) {
  useAiKeyVersion();
  const [tone, setTone] = useState<VoiceTone>(() => getVoiceTone());
  const [preview, setPreview] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => {
    abort.current?.abort();
    audio.current?.pause();
  }, []);
  const own = value === OWN_VOICE;
  const chosen = own ? null : voiceInfo(value);
  const groups: Array<{ label: string; voices: VoiceInfo[] }> = [
    { label: t('En tu navegador, gratis · más natural (Kokoro)'), voices: VOICES.filter((voice) => voice.engine === 'kokoro') },
    { label: t('En tu navegador, gratis (Piper)'), voices: VOICES.filter((voice) => voice.engine === 'piper') },
    { label: t('Con tu IA: Gemini (usa tu clave)'), voices: VOICES.filter((voice) => voice.engine === 'gemini') },
    { label: t('Con tu IA: OpenAI (usa tu clave, de pago)'), voices: VOICES.filter((voice) => voice.engine === 'openai') },
  ];

  async function listen() {
    if (!chosen) {
      return;
    }
    abort.current?.abort();
    audio.current?.pause();
    const controller = new AbortController();
    abort.current = controller;
    setPreview(t('Preparando la muestra...'));
    try {
      const { synthesizeSpeech } = await import('../../../core/speech/text-to-speech');
      const { blob } = await synthesizeSpeech(
        SAMPLE_TEXT[chosen.language],
        { voice: chosen.id, tone },
        (progress) => setPreview(progress.phase === 'download' ? t('Descargando la voz (solo la primera vez): {v0}%', { v0: Math.round((progress.loaded / Math.max(1, progress.total)) * 100) }) : t('Preparando la muestra...')),
        controller.signal,
      );
      const url = URL.createObjectURL(blob);
      audio.current = new Audio(url);
      audio.current.onended = () => URL.revokeObjectURL(url);
      setPreview(null);
      await audio.current.play();
    } catch (error) {
      setPreview(controller.signal.aborted ? null : error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <div className="space-y-1">
      <span className="ui-label mb-1.5 block">{label ?? t('Voz')}</span>
      <div className="flex gap-1.5">
        <select className="ui-select h-8 min-w-0 flex-1 text-xs" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} aria-label={label ?? t('Voz')} title={t('Quien lee el texto: elige hombre o mujer, en tu navegador gratis o con tu IA')}>
          {allowOwnVoice ? <option value={OWN_VOICE}>{t('Mi voz (la grabo yo)')}</option> : null}
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.voices.map((voice) => (
                <option key={voice.id} value={voice.id} disabled={!isLocalVoice(voice) && !cloudVoiceReady(voice) && voice.id !== value}>
                  {voice.label} · {sizeNote(voice)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {chosen ? (
          <button type="button" className="ui-btn h-8 px-2.5 text-xs" onClick={() => void listen()} disabled={disabled || (!isLocalVoice(chosen) && !cloudVoiceReady(chosen))} aria-label={t('Escuchar una muestra de la voz')} title={t('Escuchar una muestra de la voz')}>
            ▶
          </button>
        ) : null}
      </div>
      {preview ? <span className="block text-[11px] leading-4 text-violet-200" role="status">{preview}</span> : null}
      {chosen && !isLocalVoice(chosen) ? (
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            {t('Tono')}
            <select
              className="ui-select h-7 flex-1 text-xs"
              value={tone}
              onChange={(event) => {
                const next = event.target.value as VoiceTone;
                setTone(next);
                setVoiceTone(next);
              }}
              disabled={disabled}
              title={t('Como lee la voz de tu IA')}
            >
              {VOICE_TONES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <span className="block text-[11px] leading-4 text-slate-500">
            {cloudVoiceReady(chosen)
              ? chosen.engine === 'gemini'
                ? t('El texto se envia a Gemini con tu clave. Puede entrar en el nivel gratuito de tu cuenta; si no, lo cobra Google.')
                : t('El texto se envia a OpenAI con tu clave y lo cobra OpenAI (es de pago).')
              : t('Para usar esta voz, elige {provider} en el panel IA y pon tu clave.', { provider: chosen.engine === 'gemini' ? 'Gemini' : 'ChatGPT (OpenAI)' })}
          </span>
        </div>
      ) : null}
      {own ? <span className="block text-[11px] leading-4 text-slate-500">{t('El video se arma con una voz guia y luego grabas la tuya tramo por tramo; el video se ajusta a lo que dures.')}</span> : null}
    </div>
  );
}
