import type { ClipTransition, EffectType, TransitionType } from '../../features/editor/types';
import type { PlayheadStore } from '../../features/editor/hooks/playhead-store';
import type { ProjectRecord } from '../../core/storage/studio-storage';
import type { TimelineWord } from '../../features/editor/model/captions/transcript';


import type { SfxSound } from '../../core/audio/sfx-synth';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import type { SpeechQuality } from '../../core/speech/models';
import type { FrameRegion } from '../../features/agent/llm';
import type { AgentEnv } from '../../features/agent/tools';
import type { CaptionLook } from '../../features/editor/model/captions/transcript';
import { isAutoCaption } from '../../features/editor/model/captions/transcript';
import { isDraftProject } from '../../features/editor/model/timeline/project-drafts';
import { clipDuration, sortClips } from '../../features/editor/model/timeline/timeline-utils';
import type { EditorClip, EditorTrackDefinition, EditorTrackId } from '../../features/editor/types';
import { t } from '../../i18n';
import { Icon } from '../ui/Icon';
import type { SidebarSection } from './chrome/EditorIcons';
import { SidebarSectionIcon } from './chrome/EditorIcons';
import type { MediaPoolEntry } from './editor-helpers';
import { formatSeconds } from './editor-helpers';
import { AiPanel } from './panels/AiPanel';
import type { AiPointer } from './panels/AiPanel';
import { ScopesPanel } from './panels/ScopesPanel';
import { SfxPanel } from './panels/SfxPanel';
import { CaptionsPanel, EffectsPanel, MotionPanel, TextPanel, TransitionsPanel } from './panels/SidebarPanels';
import { StickersPanel } from './panels/StickersPanel';
import { StockPanel } from './panels/StockPanel';
import { StylesPanel } from './panels/StylesPanel';
import { AutoCaptionsBox, TranscriptPanel } from './panels/TranscriptPanel';
import { VoiceoverPanel } from './panels/VoiceoverPanel';
import type { Dispatch, RefObject, SetStateAction } from 'react';

export interface EditorSidebarProps {
  activeSidebarSection: SidebarSection;
  addAdjustmentLayer: () => void;
  addAutoCaptions: (look?: CaptionLook) => Promise<number>;
  addCaptionClip: () => void;
  addEffectToSelected: (type: EffectType) => void;
  addMotionClip: (templateId: string) => void;
  addNotoSticker: (code: string) => Promise<void>;
  addReelKit: () => void;
  addScene3DClip: () => void;
  addSoundEffect: (sound: SfxSound) => Promise<void>;
  addTextClip: (templatePatch?: Partial<EditorClip>, sample?: string) => void;
  agentEnvRef: RefObject<AgentEnv | null>;
  aiPointer: AiPointer;
  applyCaptionStyleToAll: (source: EditorClip) => void;
  applyClipTransition: (clip: EditorClip, side: "transitionIn" | "transitionOut", value: ClipTransition | undefined) => void;
  applyDissolveToTrack: (source: EditorClip, duration: number, type?: TransitionType) => void;
  applyVideoStyle: (styleId: string) => Promise<void>;
  autoSoundEffects: (density: "light" | "normal" | "none") => Promise<void>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  captionDraft: string;
  clearDropIndicator: () => void;
  clips: EditorClip[];
  deleteProject: (projectId: string) => Promise<void>;
  draggedLibraryClipIdRef: RefObject<string | null>;
  ensureToast: (message: string) => void;
  exportProjectFile: () => Promise<void>;
  exportSubtitles: (format: "srt" | "vtt") => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  generateVoiceover: (text: string, speed: number, voice: string) => Promise<void>;
  addRecordedVoice: (recording: Blob) => Promise<boolean>;
  recordOverBeat: (voiceClipId: string, recording: Blob) => Promise<boolean>;
  recaptionVoices: (language: 'spanish' | 'english') => Promise<void>;
  getTrackDefinition: (trackId: EditorTrackId) => EditorTrackDefinition;
  importLottieFile: (file: File) => Promise<void>;
  importProjectFile: (file: File) => Promise<void>;
  importSubtitles: (file: File) => Promise<void>;
  insertPoolEntryAtPlayhead: (entry: MediaPoolEntry) => void;
  loadProject: (projectId: string) => Promise<void>;
  mediaPool: MediaPoolEntry[];
  openSidebarSection: (sectionId: SidebarSection) => void;
  playhead: PlayheadStore;
  poolUsage: Map<string, EditorClip[]>;
  projectFileInputRef: RefObject<HTMLInputElement | null>;
  projectFormat: StudioFormat;
  projects: ProjectRecord[];
  removeFillerWords: () => void;
  removePoolEntry: (entry: MediaPoolEntry) => void;
  removeTranscriptWords: (words: TimelineWord[], message?: string) => boolean;
  savingProject: boolean;
  scopesOpen: boolean;
  seekTo: (time: number) => void;
  selectedClip: EditorClip | null;
  selectedClipId: string | null;
  selectedClipIds: Set<string>;
  setAiRegion: Dispatch<SetStateAction<{ region: FrameRegion; time: number; } | null>>;
  setCaptionDraft: Dispatch<SetStateAction<string>>;
  setPickingRegion: Dispatch<SetStateAction<boolean>>;
  setScopesOpen: Dispatch<SetStateAction<boolean>>;
  setSelectedClipId: Dispatch<SetStateAction<string | null>>;
  setSidebarExpanded: Dispatch<SetStateAction<boolean>>;
  setSpeechOptions: Dispatch<SetStateAction<{ language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean; }>>;
  setTextDraft: Dispatch<SetStateAction<string>>;
  sfxBusy: boolean;
  sidebarExpanded: boolean;
  sidebarSections: { id: SidebarSection; label: string; shortLabel: string; hint: string; }[];
  speechJob: { label: string; progress: number | null; controller: AbortController; } | null;
  speechOptions: { language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean; };
  stickerBusy: boolean;
  textDraft: string;
  toggleClipReverse: (target: EditorClip) => void;
  transcribeSpeech: (target?: EditorClip | null, options?: { language: string; quality: SpeechQuality; look: CaptionLook; keywords?: boolean; }) => Promise<{ words: number; clipIds: string[]; } | null>;
  transcriptWords: TimelineWord[];
  updateClip: (clipId: string, patch: Partial<EditorClip>, options?: { commitHistory?: boolean; }) => void;
  voiceAbortRef: RefObject<AbortController | null>;
  voiceStatus: string | null;
}

/** Left side of the editor: the section rail and the open panel (media, audio, text, motion, captions, transcript, transitions, effects, AI, projects). */
export function EditorSidebar(props: EditorSidebarProps) {
  const { activeSidebarSection, addAdjustmentLayer, addRecordedVoice, recordOverBeat, recaptionVoices, addAutoCaptions, addCaptionClip, addEffectToSelected, addMotionClip, addNotoSticker, addReelKit, addScene3DClip, addSoundEffect, addTextClip, agentEnvRef, aiPointer, applyCaptionStyleToAll, applyClipTransition, applyDissolveToTrack, applyVideoStyle, autoSoundEffects, canvasRef, captionDraft, clearDropIndicator, clips, deleteProject, draggedLibraryClipIdRef, ensureToast, exportProjectFile, exportSubtitles, fileInputRef, generateVoiceover, getTrackDefinition, importLottieFile, importProjectFile, importSubtitles, insertPoolEntryAtPlayhead, loadProject, mediaPool, openSidebarSection, playhead, poolUsage, projectFileInputRef, projectFormat, projects, removeFillerWords, removePoolEntry, removeTranscriptWords, savingProject, scopesOpen, seekTo, selectedClip, selectedClipId, selectedClipIds, setAiRegion, setCaptionDraft, setPickingRegion, setScopesOpen, setSelectedClipId, setSidebarExpanded, setSpeechOptions, setTextDraft, sfxBusy, sidebarExpanded, sidebarSections, speechJob, speechOptions, stickerBusy, textDraft, toggleClipReverse, transcribeSpeech, transcriptWords, updateClip, voiceAbortRef, voiceStatus } = props;
  // Reel beats still spoken by a generated guide voice (A3 Voz), and the ones the user recorded.
  const voiceClips = clips.filter((clip) => clip.kind === 'audio' && clip.trackId === 'audio-3').sort(sortClips);
  const guideBeats = voiceClips.filter((clip) => clip.transcript?.model === 'voice-text').map((clip) => ({ id: clip.id, text: clip.transcript!.words.map((word) => word.text).join(' '), start: clip.startTime, duration: clipDuration(clip) }));
  // Recorded voices have no transcript yet: they can be captioned again once transcribed.
  const recordedBeats = voiceClips.filter((clip) => !clip.transcript).length;
  return (
    <aside className="flex min-h-0 shrink-0 border-r border-white/[0.07] bg-[#0e1013]">
      <div className="flex w-12 flex-col items-center gap-1 border-r border-white/[0.07] bg-[#0e1013] py-2">
        {sidebarSections.map((section) => (
          <button
            key={section.id}
            type="button"
            title={`${section.label}: ${section.hint}`}
            aria-label={section.label}
            aria-pressed={activeSidebarSection === section.id}
            className={[
              'flex h-9 w-9 items-center justify-center rounded-md transition-colors [&_svg]:h-[18px] [&_svg]:w-[18px]',
              activeSidebarSection === section.id && sidebarExpanded
                ? 'bg-white/[0.08] text-white'
                : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200',
            ].join(' ')}
            onClick={() => openSidebarSection(section.id)}
          >
            <SidebarSectionIcon section={section.id} />
          </button>
        ))}
        <button
          type="button"
          aria-label={sidebarExpanded ? t('Ocultar panel lateral') : t('Mostrar panel lateral')}
          title={sidebarExpanded ? t('Ocultar panel lateral') : t('Mostrar panel lateral')}
          className="mt-auto flex h-9 w-9 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.05] hover:text-zinc-200"
          onClick={() => setSidebarExpanded((value) => !value)}
        >
          <Icon name="panel-left" />
        </button>
      </div>

      {sidebarExpanded ? (
        <div className="flex min-h-0 w-[300px] flex-col bg-[#121418]">
          <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-4">
            <div className="min-w-0">
              <h3 className="truncate text-[13px] font-semibold text-white">{sidebarSections.find((section) => section.id === activeSidebarSection)?.label}</h3>
              <p className="truncate text-[11px] text-zinc-500">{sidebarSections.find((section) => section.id === activeSidebarSection)?.hint}</p>
            </div>
            <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm ui-icon-btn" onClick={() => setSidebarExpanded(false)} aria-label={t('Ocultar panel')} title={t('Ocultar panel')}>
              <Icon name="x" className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="ui-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
      {activeSidebarSection === 'media' ? (
        <div className="space-y-4">
          <StockPanel credits={[...new Set(clips.flatMap((clip) => (clip.credit ? [clip.credit] : [])))]} onNotify={ensureToast} />
          <button
            type="button"
            className="flex w-full flex-col items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-4 py-5 text-center transition-colors hover:border-emerald-400/50 hover:bg-emerald-400/[0.04]"
            onClick={() => fileInputRef.current?.click()}
            title={t('Agrega videos, audios o imagenes de tu equipo al proyecto. Tambien puedes soltarlos aqui o en la timeline.')}
          >
            <Icon name="download" className="h-5 w-5 rotate-180 text-zinc-400" />
            <span className="text-[13px] font-medium text-zinc-200">{t('Importar medios')}</span>
            <span className="text-[11px] text-zinc-500">{t('Video, audio o imagen · o suelta archivos aqui')}</span>
          </button>

          {mediaPool.length === 0 ? (
            <p className="px-1 text-xs leading-5 text-zinc-500">{t('Aun no hay medios. Importa archivos para comenzar.')}</p>
          ) : (
            <div className="space-y-2">
              <p className="px-1 text-[11px] text-zinc-500">{t('Arrastra a la timeline o usa + para insertar en el playhead')}</p>
              <div className="grid grid-cols-2 gap-2">
              {mediaPool.map((entry) => {
                const template = entry.template;
                const usage = poolUsage.get(entry.key) ?? [];
                const selected = usage.some((clip) => selectedClipIds.has(clip.id));
                return (
                <div
                  key={entry.key}
                  draggable
                  role="button"
                  tabIndex={0}
                  aria-label={t('{name}, {length} usos en la timeline', { name: template.name, length: usage.length })}
                  className={[
                    'group relative min-w-0 cursor-grab overflow-hidden rounded-lg border bg-[#181b20] text-left transition-colors active:cursor-grabbing',
                    selected ? 'border-emerald-400/50' : 'border-white/[0.07] hover:border-white/20',
                  ].join(' ')}
                  onClick={() => {
                    const first = usage[0];
                    if (first) {
                      setSelectedClipId(first.id);
                      seekTo(first.startTime);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      insertPoolEntryAtPlayhead(entry);
                    }
                  }}
                  onDragStart={(event) => {
                    draggedLibraryClipIdRef.current = template.id;
                    event.dataTransfer.effectAllowed = 'copy';
                    event.dataTransfer.setData('text/plain', template.id);
                  }}
                  onDragEnd={() => {
                    draggedLibraryClipIdRef.current = null;
                    clearDropIndicator();
                  }}
                >
                  <div className="relative aspect-video overflow-hidden bg-black">
                    {template.kind === 'image' && template.url ? (
                      <img src={template.url} alt="" className="h-full w-full object-cover" draggable={false} />
                    ) : template.kind === 'video' && template.url ? (
                      <video src={`${template.url}#t=0.5`} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-gradient-to-br from-teal-900/40 to-zinc-900 text-zinc-400">
                        <Icon name="volume" className="h-6 w-6" />
                      </div>
                    )}
                    <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10px] text-zinc-200">{clipDuration(template).toFixed(1)}s</span>
                    <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <button type="button" className="flex h-6 w-6 items-center justify-center rounded bg-black/75 text-sm text-white hover:bg-emerald-500 hover:text-black" title={t('Insertar en el playhead')} aria-label={t('Insertar {name} en el playhead', { name: template.name })} onClick={(event) => { event.stopPropagation(); insertPoolEntryAtPlayhead(entry); }}>+</button>
                      {usage.length === 0 ? (
                        <button type="button" className="flex h-6 w-6 items-center justify-center rounded bg-black/75 text-white hover:bg-rose-500" title={t('Quitar del proyecto')} aria-label={t('Quitar {name} del proyecto', { name: template.name })} onClick={(event) => { event.stopPropagation(); removePoolEntry(entry); }}><Icon name="x" className="h-3 w-3" /></button>
                      ) : null}
                    </div>
                  </div>
                  <div className="min-w-0 px-2 py-1.5">
                    <strong className="block truncate text-xs font-medium text-zinc-100" title={template.name}>{template.name}</strong>
                    <span className="block truncate text-[11px] text-zinc-500">{usage.length === 0 ? t('Sin usar') : usage.length === 1 ? t('1 clip en timeline') : t('{length} clips en timeline', { length: usage.length })}</span>
                  </div>
                </div>
                );
              })}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {activeSidebarSection === 'audio' ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <p className="text-sm font-semibold text-white">{t('Audio del proyecto')}</p>
            <p className="mt-1 text-xs text-slate-500">{t('Importa musica, fx o voz y ubicalos en A1, A2 o A3.')}</p>
            <button type="button" className="mt-4 rounded-md border border-white/10 px-3 py-1.5 text-[13px] text-slate-200" onClick={() => fileInputRef.current?.click()} title={t('Agrega musica, locucion o efectos de sonido')}>{t('Importar audio')}</button>
          </div>
          <VoiceoverPanel status={voiceStatus} onGenerate={(text, speed, voice) => void generateVoiceover(text, speed, voice)} onRecorded={addRecordedVoice} beats={guideBeats} recordedBeats={recordedBeats} onRecordBeat={recordOverBeat} onRecaption={recaptionVoices} onCancel={() => voiceAbortRef.current?.abort()} />
          <SfxPanel busy={sfxBusy} onAdd={(sound) => void addSoundEffect(sound)} onAuto={(density) => void autoSoundEffects(density)} />
          <div className="grid gap-3">
            {clips.filter((clip) => clip.kind === 'audio').map((clip) => (
              <button key={clip.id} type="button" className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4 text-left text-sm text-slate-300" onClick={() => setSelectedClipId(clip.id)} title={t('Seleccionar este clip de audio en la timeline')}>
                <strong className="block text-white">{clip.name}</strong>
                <span className="mt-1 block text-xs text-slate-500">{getTrackDefinition(clip.trackId).label} · {Math.round(clip.volume * 100)}%</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {activeSidebarSection === 'text' ? (
        <TextPanel
          draft={textDraft}
          onDraftChange={setTextDraft}
          onAdd={addTextClip}
          clips={clips.filter((clip) => clip.kind === 'text' && !clip.caption)}
          selectedId={selectedClipId}
          onSelect={(clip) => {
            setSelectedClipId(clip.id);
            seekTo(clip.startTime);
          }}
        />
      ) : null}

      {activeSidebarSection === 'motion' ? (
        <div className="mb-4 space-y-4">
          <StylesPanel onApply={(styleId) => void applyVideoStyle(styleId)} disabled={clips.length === 0} />
          <StickersPanel onAdd={(code) => void addNotoSticker(code)} onImport={(file) => void importLottieFile(file)} busy={stickerBusy} />
        </div>
      ) : null}
      {activeSidebarSection === 'motion' ? (
        <MotionPanel
          format={projectFormat}
          onAdd={addMotionClip}
          onScene3D={addScene3DClip}
          onReelKit={addReelKit}
          clips={clips.filter((clip) => clip.kind === 'motion')}
          selectedId={selectedClipId}
          onSelect={(clip) => {
            setSelectedClipId(clip.id);
            seekTo(clip.startTime);
          }}
        />
      ) : null}

      {activeSidebarSection === 'projects' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white">{t('Proyectos locales')}</p>
            <span className="rounded-full border border-white/10 bg-white/[0.02] px-3 py-1 text-xs text-slate-400">{projects.length}</span>
          </div>
          <input
            ref={projectFileInputRef}
            type="file"
            accept=".srproj,application/x-tar"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void importProjectFile(file);
              }
              event.target.value = '';
            }}
          />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="ui-btn" onClick={() => void exportProjectFile()} disabled={savingProject || clips.length === 0} title={t('Descarga el proyecto con todos sus medios para abrirlo en otro equipo')}>
              <Icon name="download" />
              {t('Exportar .srproj')}
            </button>
            <button type="button" className="ui-btn" onClick={() => projectFileInputRef.current?.click()} disabled={savingProject} title={t('Abre un proyecto exportado desde otro navegador o equipo')}>
              <Icon name="upload" />
              {t('Importar')}
            </button>
          </div>
          <p className="ui-hint">{t('Todo se guarda en este navegador. Exporta un archivo .srproj como respaldo o para moverlo a otro equipo. El borrador se guarda solo mientras trabajas.')}</p>
          {projects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 bg-slate-950/25 px-4 py-8 text-sm text-slate-400">{t('Aun no hay proyectos guardados en este navegador.')}</div>
          ) : (
            projects.map((project) => (
              <article key={project.id} className={[ 'rounded-lg border bg-white/[0.02] p-4 text-sm text-slate-300', isDraftProject(project) ? 'border-sky-300/35' : 'border-white/[0.07]' ].join(' ')}>
                <strong className="block text-white">{project.name}</strong>
                {isDraftProject(project) ? <span className="mt-1 inline-block rounded-full border border-sky-300/25 bg-sky-400/10 px-2 py-1 text-[10px] uppercase tracking-[0.08em] text-sky-100">{t('Borrador recuperable')}</span> : null}
                <p className="mt-2 text-xs text-slate-500">{new Date(project.updatedAt).toLocaleString()}</p>
                <p className="mt-1 text-xs text-slate-500">{formatSeconds(project.duration)} · {project.format ?? '16:9'}</p>
                <div className="mt-4 flex gap-2">
                  <button type="button" className="rounded-md border border-emerald-300/20 bg-emerald-400/10 px-2.5 py-1.5 text-xs text-emerald-100" onClick={() => void loadProject(project.id)} title={t('Abre este proyecto y reemplaza la timeline actual')}>{t('Cargar')}</button>
                  <button type="button" className="rounded-md border border-orange-300/20 px-2.5 py-1.5 text-xs text-orange-200" onClick={() => void deleteProject(project.id)} title={t('Borra este proyecto del navegador')}>{t('Eliminar')}</button>
                </div>
              </article>
            ))
          )}
        </div>
      ) : null}

      {activeSidebarSection === 'captions' ? (
        <CaptionsPanel
          draft={captionDraft}
          onDraftChange={setCaptionDraft}
          onAdd={addCaptionClip}
          captions={clips.filter((clip) => clip.kind === 'text' && clip.caption).sort(sortClips)}
          selected={selectedClip}
          onSelect={(clip) => {
            setSelectedClipId(clip.id);
            seekTo(clip.startTime);
          }}
          onImport={(file) => void importSubtitles(file)}
          onExport={exportSubtitles}
          onApplyStyleToAll={applyCaptionStyleToAll}
          autoCaptions={
            <AutoCaptionsBox
              options={speechOptions}
              onOptionsChange={setSpeechOptions}
              job={speechJob}
              hasTranscript={transcriptWords.length > 0}
              hasAutoCaptions={clips.some(isAutoCaption)}
              onRun={() => void addAutoCaptions()}
              onCancel={() => speechJob?.controller.abort()}
            />
          }
        />
      ) : null}

      {activeSidebarSection === 'ai' ? (
        <AiPanel
          getState={() => agentEnvRef.current?.getState() ?? null}
          notify={ensureToast}
          pointer={aiPointer}
          onPickRegion={() => setPickingRegion(true)}
          onClearRegion={() => setAiRegion(null)}
        />
      ) : null}

      {activeSidebarSection === 'transcript' ? (
        <TranscriptPanel
          words={transcriptWords}
          playhead={playhead}
          options={speechOptions}
          onOptionsChange={setSpeechOptions}
          job={speechJob}
          onTranscribe={() => void transcribeSpeech(selectedClip).catch(() => undefined)}
          onCancel={() => speechJob?.controller.abort()}
          onSeek={seekTo}
          onRemove={(words) => removeTranscriptWords(words)}
          onRemoveFillers={removeFillerWords}
          onCopied={() => ensureToast(t('Texto de la transcripcion copiado.'))}
        />
      ) : null}

      {activeSidebarSection === 'transitions' ? (
        <TransitionsPanel
          selected={selectedClip}
          onApply={(side, value) => selectedClip && applyClipTransition(selectedClip, side, value)}
          onDissolveTrack={applyDissolveToTrack}
        />
      ) : null}

      {activeSidebarSection === 'effects' ? (
        <>
          <EffectsPanel selected={selectedClip} onUpdate={(patch) => selectedClip && updateClip(selectedClip.id, patch)} onToggleReverse={() => selectedClip && toggleClipReverse(selectedClip)} onAddAdjustmentLayer={addAdjustmentLayer} onAddEffect={addEffectToSelected} />
          <div className="mt-4 border-t border-white/10 pt-3">
            <button type="button" className="ui-btn w-full justify-between" aria-expanded={scopesOpen} onClick={() => setScopesOpen((open) => !open)} title={t('Forma de onda, vectorscopio e histograma del cuadro actual, para corregir color con precision')}>
              {t('Scopes de color')}
              <span aria-hidden="true">{scopesOpen ? '▾' : '▸'}</span>
            </button>
            {scopesOpen ? <div className="mt-3"><ScopesPanel source={canvasRef} /></div> : null}
          </div>
        </>
      ) : null}

          </div>
        </div>
      ) : null}

    </aside>

  );
}
