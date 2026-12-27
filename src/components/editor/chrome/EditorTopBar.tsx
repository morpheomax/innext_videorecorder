import { t } from '../../../i18n';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { Icon } from '../../ui/Icon';

interface EditorTopBarProps {
  onBackToStudio: () => void;
  projectName: string;
  onProjectNameChange: (value: string) => void;
  projectFormat: StudioFormat;
  exporting: boolean;
  savingProject: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveProject: () => void;
  onExport: () => void;
  sidebarExpanded: boolean;
  inspectorOpen: boolean;
  editorFullscreen: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onToggleEditorFullscreen: () => void;
  onOpenShortcuts: () => void;
}

export function EditorTopBar({
  onBackToStudio,
  projectName,
  onProjectNameChange,
  projectFormat,
  exporting,
  savingProject,
  onUndo,
  onRedo,
  onSaveProject,
  onExport,
  sidebarExpanded,
  inspectorOpen,
  editorFullscreen,
  onToggleSidebar,
  onToggleInspector,
  onToggleEditorFullscreen,
  onOpenShortcuts,
}: EditorTopBarProps) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#0e1013] px-3 text-[13px]">
      <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onBackToStudio} title={t('Volver al estudio')} aria-label={t('Volver al estudio')}>
        <Icon name="chevron-left" />
      </button>
      <div className="ui-divider" />
      <label className="sr-only" htmlFor="editor-project-name">
        {t('Nombre del proyecto')}
      </label>
      <input
        id="editor-project-name"
        value={projectName}
        onChange={(event) => onProjectNameChange(event.target.value)}
        title={t('Nombre del proyecto: haz clic para cambiarlo')}
        className="h-8 w-[clamp(140px,24vw,320px)] truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-white outline-none transition-colors hover:border-white/10 focus:border-emerald-400/50 focus:bg-black/30"
      />
      <span className="ui-badge hidden bg-white/[0.06] text-zinc-400 md:inline-flex" title={t('Formato del proyecto (relacion de aspecto del video final)')}>
        {projectFormat}
      </span>

      <div className="ml-auto flex items-center gap-1">
        <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onUndo} title={t('Deshacer (Ctrl/Cmd + Z)')} aria-label={t('Deshacer')}>
          <Icon name="undo" />
        </button>
        <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onRedo} title={t('Rehacer (Shift + Ctrl/Cmd + Z)')} aria-label={t('Rehacer')}>
          <Icon name="redo" />
        </button>
        <div className="ui-divider mx-1" />
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-icon-btn"
          data-active={sidebarExpanded}
          onClick={onToggleSidebar}
          title={sidebarExpanded ? t('Ocultar panel de medios') : t('Mostrar panel de medios')}
          aria-pressed={sidebarExpanded}
        >
          <Icon name="panel-left" />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-icon-btn"
          data-active={inspectorOpen}
          onClick={onToggleInspector}
          title={inspectorOpen ? t('Ocultar inspector') : t('Mostrar inspector')}
          aria-pressed={inspectorOpen}
        >
          <Icon name="panel-right" />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-icon-btn"
          data-active={editorFullscreen}
          onClick={onToggleEditorFullscreen}
          title={editorFullscreen ? t('Salir de pantalla completa (F11)') : t('Pantalla completa (F11)')}
          aria-pressed={editorFullscreen}
        >
          <Icon name="maximize" />
        </button>
        <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onOpenShortcuts} title={t('Atajos de teclado y ayuda (?)')} aria-label={t('Atajos de teclado')}>
          <Icon name="help" />
        </button>
        <div className="ui-divider mx-1" />
        <button
          type="button"
          className="ui-btn"
          title={t('Guarda el proyecto en este navegador para seguir editandolo despues (tambien se guarda solo un borrador)')}
          onClick={onSaveProject} disabled={savingProject}>
          <Icon name="save" />
          {savingProject ? t('Guardando...') : t('Guardar')}
        </button>
        <button type="button" className="ui-btn ui-btn-primary ml-1" onClick={onExport} disabled={exporting} title={t('Renderiza la timeline como video MP4 o WebM y lo descarga')}>
          <Icon name="export" />
          {exporting ? t('Exportando...') : t('Exportar')}
        </button>
      </div>
    </header>
  );
}
