import { t } from '../../../i18n';
import { useEffect, useRef, useState } from 'react';
import type { StudioFormat } from '../../../core/compositor/stream-compositor';
import { MAX_SEQUENCES } from '../../../features/editor/model/timeline/sequences';

export interface SequenceTab {
  id: string;
  name: string;
  active: boolean;
  format: StudioFormat;
  duration: number;
}

export type NewSequenceMode = { kind: 'empty'; format?: StudioFormat } | { kind: 'duplicate'; format?: StudioFormat };

const NEW_OPTIONS: Array<{ label: string; title: string; mode: NewSequenceMode }> = [
  { label: t('Duplicar la actual'), title: t('Copia la secuencia abierta con sus clips, efectos y mezcla'), mode: { kind: 'duplicate' } },
  { label: t('Duplicar como 9:16 (Shorts, Reels)'), title: t('Copia la secuencia abierta en formato vertical 9:16'), mode: { kind: 'duplicate', format: '9:16' } },
  { label: t('Duplicar como 1:1'), title: t('Copia la secuencia abierta en formato cuadrado'), mode: { kind: 'duplicate', format: '1:1' } },
  { label: t('Duplicar como 4:5'), title: t('Copia la secuencia abierta en formato 4:5 (feed de Instagram)'), mode: { kind: 'duplicate', format: '4:5' } },
  { label: t('Duplicar como 16:9'), title: t('Copia la secuencia abierta en formato horizontal 16:9'), mode: { kind: 'duplicate', format: '16:9' } },
  { label: t('Secuencia vacia'), title: t('Una timeline nueva y vacia, con el mismo formato'), mode: { kind: 'empty' } },
];

function formatLength(seconds: number) {
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Tabs over the timeline: one per sequence of the project, plus the menu to make a new one. */
export function SequenceTabs({
  sequences,
  onOpen,
  onCreate,
  onRename,
  onDelete,
}: {
  sequences: SequenceTab[];
  onOpen: (id: string) => void;
  onCreate: (mode: NewSequenceMode) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuOpen]);
  const full = sequences.length >= MAX_SEQUENCES;

  return (
    <div className="flex h-8 shrink-0 items-end gap-1 border-b border-white/[0.07] bg-[#0b0d10] px-2" role="tablist" aria-label={t('Secuencias del proyecto')} data-testid="sequence-tabs">
      {sequences.map((sequence) => (
        <div
          key={sequence.id}
          className={[
            'group flex h-7 max-w-[220px] items-center gap-1 rounded-t-md border border-b-0 px-2 text-[11px]',
            sequence.active ? 'border-white/[0.12] bg-[#0e1013] text-white' : 'border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200',
          ].join(' ')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={sequence.active}
            aria-label={sequence.name}
            className="truncate"
            onClick={() => !sequence.active && onOpen(sequence.id)}
            onDoubleClick={() => {
              const name = window.prompt(t('Nombre de la secuencia'), sequence.name)?.trim();
              if (name) {
                onRename(sequence.id, name);
              }
            }}
            title={`${sequence.name} · ${sequence.format} · ${formatLength(sequence.duration)}. ${sequence.active ? t('Doble clic para cambiar el nombre.') : t('Clic para abrirla; doble clic para cambiar el nombre.')}`}
          >
            {sequence.name}
            <span className="ml-1 text-[10px] text-zinc-500">{sequence.format}</span>
          </button>
          {sequences.length > 1 ? (
            <button
              type="button"
              className="rounded px-0.5 text-zinc-500 opacity-0 hover:text-rose-300 focus:opacity-100 group-hover:opacity-100"
              onClick={() => {
                if (window.confirm(t('¿Eliminar la secuencia "{name}"? Sus clips se quitan del proyecto (los medios siguen en la biblioteca).', { name: sequence.name }))) {
                  onDelete(sequence.id);
                }
              }}
              aria-label={t('Eliminar la secuencia {name}', { name: sequence.name })}
              title={t('Eliminar la secuencia "{name}"', { name: sequence.name })}
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
      <div className="relative mb-0.5" ref={menuRef}>
        <button
          type="button"
          className="ui-btn ui-btn-sm h-6 px-2 text-[11px]"
          disabled={full}
          onClick={() => setMenuOpen((open) => !open)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={full ? t('Maximo {MAX_SEQUENCES} secuencias por proyecto', { MAX_SEQUENCES }) : t('Nueva secuencia: una version larga, otra para Shorts, otra cuadrada... en el mismo proyecto')}
        >
          {t('+ Secuencia')}
        </button>
        {menuOpen ? (
          <div className="absolute left-0 top-7 z-40 w-60 rounded-lg border border-white/[0.1] bg-[#15181d] p-1 shadow-xl" role="menu">
            {NEW_OPTIONS.map((option) => (
              <button
                key={option.label}
                type="button"
                role="menuitem"
                className="block w-full rounded px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.06]"
                onClick={() => {
                  setMenuOpen(false);
                  onCreate(option.mode);
                }}
                title={option.title}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
