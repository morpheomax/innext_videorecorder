import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { Icon } from '../ui/Icon';

type ExportFormat = 'webm' | 'mp4';

interface EditorTopBarProps {
  onBackToStudio: () => void;
  projectName: string;
  onProjectNameChange: (value: string) => void;
  projectFormat: StudioFormat;
  exportFormat: ExportFormat;
  exporting: boolean;
  savingProject: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveProject: () => void;
  onSetExportFormat: (format: ExportFormat) => void;
  onExport: () => void;
  sidebarExpanded: boolean;
  inspectorOpen: boolean;
  editorFullscreen: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onToggleEditorFullscreen: () => void;
}

export function EditorTopBar({
  onBackToStudio,
  projectName,
  onProjectNameChange,
  projectFormat,
  exportFormat,
  exporting,
  savingProject,
  onUndo,
  onRedo,
  onSaveProject,
  onSetExportFormat,
  onExport,
  sidebarExpanded,
  inspectorOpen,
  editorFullscreen,
  onToggleSidebar,
  onToggleInspector,
  onToggleEditorFullscreen,
}: EditorTopBarProps) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#0e1013] px-3 text-[13px]">
      <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onBackToStudio} title="Volver al estudio" aria-label="Volver al estudio">
        <Icon name="chevron-left" />
      </button>
      <div className="ui-divider" />
      <label className="sr-only" htmlFor="editor-project-name">
        Nombre del proyecto
      </label>
      <input
        id="editor-project-name"
        value={projectName}
        onChange={(event) => onProjectNameChange(event.target.value)}
        className="h-8 w-[clamp(140px,24vw,320px)] truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-white outline-none transition-colors hover:border-white/10 focus:border-emerald-400/50 focus:bg-black/30"
      />
      <span className="ui-badge hidden bg-white/[0.06] text-zinc-400 md:inline-flex">{projectFormat}</span>

      <div className="ml-auto flex items-center gap-1">
        <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onUndo} title="Deshacer (Ctrl/Cmd + Z)" aria-label="Deshacer">
          <Icon name="undo" />
        </button>
        <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onRedo} title="Rehacer (Shift + Ctrl/Cmd + Z)" aria-label="Rehacer">
          <Icon name="redo" />
        </button>
        <div className="ui-divider mx-1" />
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-icon-btn"
          data-active={sidebarExpanded}
          onClick={onToggleSidebar}
          title={sidebarExpanded ? 'Ocultar panel de medios' : 'Mostrar panel de medios'}
          aria-pressed={sidebarExpanded}
        >
          <Icon name="panel-left" />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-icon-btn"
          data-active={inspectorOpen}
          onClick={onToggleInspector}
          title={inspectorOpen ? 'Ocultar inspector' : 'Mostrar inspector'}
          aria-pressed={inspectorOpen}
        >
          <Icon name="panel-right" />
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-ghost ui-icon-btn"
          data-active={editorFullscreen}
          onClick={onToggleEditorFullscreen}
          title={editorFullscreen ? 'Salir de pantalla completa (F11)' : 'Pantalla completa (F11)'}
          aria-pressed={editorFullscreen}
        >
          <Icon name="maximize" />
        </button>
        <div className="ui-divider mx-1" />
        <button type="button" className="ui-btn" onClick={onSaveProject} disabled={savingProject}>
          <Icon name="save" />
          {savingProject ? 'Guardando...' : 'Guardar'}
        </button>
        <div className="ui-segmented ml-1" role="radiogroup" aria-label="Formato de exportacion">
          {(['webm', 'mp4'] as const).map((format) => (
            <button
              key={format}
              type="button"
              role="radio"
              aria-checked={exportFormat === format}
              className="ui-segment"
              data-active={exportFormat === format}
              onClick={() => onSetExportFormat(format)}
              disabled={exporting}
            >
              {format.toUpperCase()}
            </button>
          ))}
        </div>
        <button type="button" className="ui-btn ui-btn-primary ml-1" onClick={onExport} disabled={exporting}>
          <Icon name="export" />
          {exporting ? 'Exportando...' : 'Exportar'}
        </button>
      </div>
    </header>
  );
}
