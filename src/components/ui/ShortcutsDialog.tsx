import { t } from '../../i18n';
import { useEffect, useRef } from 'react';
import type { ShortcutGroup } from '../../features/shortcuts';
import { Icon } from './Icon';

interface ShortcutsDialogProps {
  open: boolean;
  title: string;
  groups: ShortcutGroup[];
  onClose: () => void;
}

/** Keyboard shortcuts overlay (opened with "?" or the help button). */
export function ShortcutsDialog({ open, title, groups, onClose }: ShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === '?') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        className="ui-panel flex max-h-[85vh] w-full max-w-[760px] flex-col p-5 shadow-2xl outline-none"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="shortcuts-dialog-title" className="text-base font-semibold text-white">
              {title}
            </h2>
            <p className="ui-hint">{t('Pasa el puntero sobre cualquier boton para ver que hace. Pulsa ? para abrir o cerrar esta lista.')}</p>
          </div>
          <button type="button" className="ui-btn ui-btn-ghost ui-icon-btn" onClick={onClose} aria-label={t('Cerrar')} title={t('Cerrar (Esc)')}>
            <Icon name="x" />
          </button>
        </div>
        <div className="grid min-h-0 gap-x-8 gap-y-5 overflow-y-auto pr-1 md:grid-cols-2">
          {groups.map((group) => (
            <section key={group.id}>
              <h3 className="ui-section-title mb-2">{group.title}</h3>
              <dl className="space-y-1">
                {group.shortcuts.map((shortcut) => (
                  <div key={shortcut.action} className="flex items-center justify-between gap-4 border-b border-white/[0.05] py-1.5 text-[13px]">
                    <dt className="text-zinc-300">{shortcut.action}</dt>
                    <dd>
                      <kbd className="whitespace-nowrap rounded border border-white/10 bg-black/40 px-1.5 py-0.5 font-mono text-[11px] text-zinc-100">{shortcut.keys}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
          <a href="/ayuda/" target="_blank" rel="noopener" className="text-[13px] text-sky-300 hover:underline">
            {t('Guia completa en la ayuda')}
          </a>
          <button type="button" className="ui-btn" onClick={onClose}>
            {t('Entendido')}
          </button>
        </div>
      </div>
    </div>
  );
}
