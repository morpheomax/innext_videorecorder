import { t } from '../../../i18n';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PlayheadStore } from '../../../features/editor/hooks/playhead-store';
import { synthesizeSpeech, type SpeakProgress } from '../../../core/speech/text-to-speech';
import { type SfxSound } from '../../../core/audio/sfx-synth';
import { placeVoiceClip, runTool, type AgentEnv } from '../../../features/agent/tools';
import { cleanRecording } from '../../../core/capture/voice-recorder';
import { snapToFrame } from '../../../features/editor/model/timeline/time';
import { retimeSpan } from '../../../features/editor/model/timeline/retime';
import { clipEnd } from '../../../features/editor/model/timeline/timeline-utils';
import type { EditorClip } from '../../../features/editor/types';

export interface CreateGenerateActionsDeps {
  agentEnvRef: RefObject<AgentEnv | null>;
  createClipFromBlob: (
    blob: Blob,
    name: string,
    kind: 'video' | 'audio' | 'image',
    insertAtStart?: boolean,
    knownDuration?: number,
    knownAssetId?: string,
  ) => Promise<EditorClip>;
  ensureToast: (message: string) => void;
  playhead: PlayheadStore;
  setSfxBusy: Dispatch<SetStateAction<boolean>>;
  setVoiceStatus: Dispatch<SetStateAction<string | null>>;
  voiceAbortRef: RefObject<AbortController | null>;
}

export function createGenerateActions(deps: CreateGenerateActionsDeps) {
  const { agentEnvRef, createClipFromBlob, ensureToast, playhead, setSfxBusy, setVoiceStatus, voiceAbortRef } = deps;

  function describeVoiceProgress(progress: SpeakProgress) {
    if (progress.phase === 'download') {
      return t('Descargando la voz (solo la primera vez): {v0}%', { v0: Math.round((progress.loaded / Math.max(1, progress.total)) * 100) });
    }
    if (progress.phase === 'loading') {
      return t('Preparando la voz...');
    }
    return t('Generando la voz: frase {v0} de {total}', { v0: progress.done + 1, total: progress.total });
  }

  /** Spoken audio as a new clip (not placed). Used by the add_voiceover tool. */
  async function speakToClip(text: string, speed?: number, voice?: string) {
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    setVoiceStatus(t('Preparando la voz...'));
    try {
      const { blob, duration } = await synthesizeSpeech(
        text,
        { speed, voice },
        (progress) => setVoiceStatus(describeVoiceProgress(progress)),
        controller.signal,
      );
      const name = `Voz: ${text.replace(/\s+/g, ' ').trim().slice(0, 28)}`;
      return await createClipFromBlob(
        new File([blob], `${name}.wav`, { type: 'audio/wav' }),
        name,
        'audio',
        false,
        duration,
      );
    } finally {
      voiceAbortRef.current = null;
      setVoiceStatus(null);
    }
  }

  async function generateVoiceover(text: string, speed: number, voice: string) {
    const env = agentEnvRef.current;
    if (!env || !text.trim()) {
      return;
    }
    const result = await runTool('add_voiceover', { text, speed, voice }, env);
    if (result.ok) {
      const duration = (result.data as { duration?: number } | undefined)?.duration ?? 0;
      ensureToast(t('Voz agregada ({v0} s). Para subtitularla usa Subtitulos automaticos.', { v0: duration.toFixed(1) }));
    } else if (!/cancel/i.test(result.message)) {
      ensureToast(t('No fue posible generar la voz: {message}', { message: result.message }));
    }
  }

  /** The user's own recorded voice: cleaned, evened out and placed on A3 Voz at the playhead. */
  async function addRecordedVoice(recording: Blob) {
    const env = agentEnvRef.current;
    if (!env) {
      return false;
    }
    setVoiceStatus(t('Limpiando tu voz...'));
    try {
      const { blob, duration } = await cleanRecording(recording, (done) => setVoiceStatus(t('Limpiando tu voz: {v0}%', { v0: Math.round(done * 100) })));
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const name = t('Mi voz {v0}', { v0: stamp });
      const clip = await createClipFromBlob(new File([blob], `${name}.wav`, { type: 'audio/wav' }), name, 'audio', false, duration);
      const start = snapToFrame(playhead.get(), env.getState().fps);
      const { placed } = placeVoiceClip(env, clip, start);
      ensureToast(t('Tu voz quedo en {track} ({v0} s). Para subtitularla usa Subtitulos automaticos.', { track: placed.trackId === 'audio-3' ? 'A3 Voz' : placed.trackId, v0: duration.toFixed(1) }));
      return true;
    } catch (error) {
      ensureToast(t('No fue posible agregar tu voz: {message}', { message: error instanceof Error ? error.message : String(error) }));
      return false;
    } finally {
      setVoiceStatus(null);
    }
  }

  /**
   * The user's voice recorded over one beat made with a guide voice: it replaces that voice, and
   * the beat (footage, graphics) stretches or shrinks to the new length; later beats move. One undo step.
   */
  async function recordOverBeat(voiceClipId: string, recording: Blob) {
    const env = agentEnvRef.current;
    if (!env) {
      return false;
    }
    setVoiceStatus(t('Limpiando tu voz...'));
    try {
      const { blob, duration } = await cleanRecording(recording, (done) => setVoiceStatus(t('Limpiando tu voz: {v0}%', { v0: Math.round(done * 100) })));
      const guide = env.getState().clips.find((clip) => clip.id === voiceClipId);
      if (!guide) {
        throw new Error(t('Ese tramo ya no esta en la timeline.'));
      }
      const name = t('Mi voz: {v0}', { v0: (guide.transcript?.words.map((word) => word.text).join(' ') ?? '').slice(0, 24) });
      const recorded = await createClipFromBlob(new File([blob], `${name}.wav`, { type: 'audio/wav' }), name, 'audio', false, duration);
      const state = env.getState();
      const old = state.clips.find((clip) => clip.id === voiceClipId);
      if (!old) {
        throw new Error(t('Ese tramo ya no esta en la timeline.'));
      }
      const span = { start: old.startTime, end: clipEnd(old) };
      const others = retimeSpan(state.clips.filter((clip) => clip.id !== old.id), span, duration);
      const voice: EditorClip = { ...recorded, startTime: span.start, trackId: old.trackId, volume: old.volume, transcript: undefined };
      env.commit({ clips: [...others, voice], select: [voice.id] });
      ensureToast(t('Tu voz reemplazo ese tramo ({v0} s) y el video se ajusto.', { v0: duration.toFixed(1) }));
      return true;
    } catch (error) {
      ensureToast(t('No fue posible agregar tu voz: {message}', { message: error instanceof Error ? error.message : String(error) }));
      return false;
    } finally {
      setVoiceStatus(null);
    }
  }

  /** Captions again from the recorded voices: each one is transcribed (Whisper, local), then auto captions. */
  async function recaptionVoices(language: 'spanish' | 'english') {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const pending = env.getState().clips.filter((clip) => clip.kind === 'audio' && clip.trackId === 'audio-3' && !clip.transcript);
    for (const [index, clip] of pending.entries()) {
      setVoiceStatus(t('Transcribiendo tu voz: tramo {v0} de {total}', { v0: index + 1, total: pending.length }));
      const result = await runTool('transcribe', { clipId: clip.id, language }, env);
      if (!result.ok) {
        setVoiceStatus(null);
        ensureToast(t('No fue posible transcribir tu voz: {message}', { message: result.message }));
        return;
      }
    }
    setVoiceStatus(null);
    const captions = await runTool('auto_captions', { look: 'word-pop' }, env);
    ensureToast(captions.ok ? t('Subtitulos rehechos con tu voz.') : t('No fue posible hacer los subtitulos: {message}', { message: captions.message }));
  }

  async function denoiseClip(clipId: string) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    ensureToast(t('Limpiando la voz...'));
    const result = await runTool('denoise_voice', { clipId }, env);
    ensureToast(
      result.ok
        ? t('Voz limpia: el audio nuevo quedo en su lugar y el original en silencio. Deshaz con Ctrl/Cmd + Z.')
        : t('No fue posible limpiar la voz: {message}', { message: result.message }),
    );
  }

  /** Cover image of the frame at the playhead (Export dialog). */
  async function downloadCover(title: string) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const result = await runTool('export_cover', { time: playhead.get(), ...(title.trim() ? { title } : {}) }, env);
    ensureToast(result.ok ? t('Portada descargada.') : t('No se pudo crear la portada: {message}', { message: result.message }));
  }

  /** A sound effect at the playhead (Audio panel). */
  async function addSoundEffect(sound: SfxSound) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    setSfxBusy(true);
    const result = await runTool('add_sfx', { sound, times: [playhead.get()] }, env).finally(() => setSfxBusy(false));
    if (!result.ok) {
      ensureToast(t('No se pudo agregar el efecto: {message}', { message: result.message }));
    }
  }

  /** Sound effects on every cut and animated graphic, or none (Audio panel). */
  async function autoSoundEffects(density: 'light' | 'normal' | 'none') {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    setSfxBusy(true);
    const result = await runTool('auto_sfx', { density }, env).finally(() => setSfxBusy(false));
    ensureToast(
      result.ok
        ? density === 'none'
          ? t('Efectos automaticos quitados.')
          : t('Listo: {v0} efectos de sonido. Deshaz con Ctrl/Cmd + Z.', { v0: (result.data as { clipIds: string[] }).clipIds.length })
        : t('Agrega primero los videos o graficos: los efectos marcan sus cortes y apariciones.'),
    );
  }

  /** One visual style for the whole video (Motion panel). */
  async function applyVideoStyle(styleId: string) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const result = await runTool('apply_video_style', { style: styleId }, env);
    ensureToast(
      result.ok ? t('Estilo aplicado. Deshaz con Ctrl/Cmd + Z.') : t('No fue posible aplicar el estilo: {message}', { message: result.message }),
    );
  }

  /** FCPXML or EDL for DaVinci, Final Cut or Premiere (export dialog). */
  async function exportInterchange(format: 'fcpxml' | 'edl', media: boolean) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    const result = await runTool('export_timeline', { format, media }, env);
    if (!result.ok) {
      ensureToast(t('No fue posible exportar la timeline: {message}', { message: result.message }));
      return;
    }
    const { skipped } = result.data as { skipped: { generated: number; reversed: number; offMainTrack: number } };
    const notes = [
      skipped.generated ? t('{count} motion graphics o capas de ajuste no se incluyen', { count: skipped.generated }) : '',
      skipped.reversed ? t('{count} clip(s) en reversa no se incluyen', { count: skipped.reversed }) : '',
      skipped.offMainTrack ? t('{count} clip(s) fuera de la pista principal no van en el EDL', { count: skipped.offMainTrack }) : '',
    ].filter(Boolean);
    ensureToast(
      t('{v0} descargado. Abrelo en tu otro editor y vuelve a vincular los medios.{v1}', { v0: format.toUpperCase(), v1: notes.length ? ` ${notes.join('; ')}.` : '' }),
    );
  }

  async function autoZoom(clipId: string, strength: number | null) {
    const env = agentEnvRef.current;
    if (!env) {
      return;
    }
    if (strength !== null) {
      ensureToast(t('Buscando donde cambia la pantalla...'));
    }
    const result = await runTool('auto_zoom', strength === null ? { clipId, remove: true } : { clipId, strength }, env);
    const zooms = (result.data as { zooms?: unknown[] | number } | undefined)?.zooms;
    ensureToast(
      !result.ok
        ? t('No fue posible analizar este video.')
        : strength === null
          ? t('Zoom automatico quitado.')
          : Array.isArray(zooms)
            ? t('{length} zoom{v1} agregado{v2}. Ajustalos con los keyframes de escala y posicion.', { length: zooms.length, v1: zooms.length === 1 ? '' : 's', v2: zooms.length === 1 ? '' : 's' })
            : t('No hubo zonas de actividad para hacer zoom (la pantalla casi no cambia o solo hay desplazamiento).'),
    );
  }

  /** Moves the selected clips (or `clipId`) by a number of frames. */

  return {
    describeVoiceProgress,
    speakToClip,
    generateVoiceover,
    addRecordedVoice,
    recordOverBeat,
    recaptionVoices,
    denoiseClip,
    downloadCover,
    addSoundEffect,
    autoSoundEffects,
    applyVideoStyle,
    exportInterchange,
    autoZoom,
  };
}
