import { t } from '../../../i18n';
import { VIDEO_STYLES } from '../../../features/editor/model/motion/video-styles';

/**
 * Gallery of whole-video styles (collage, futuristic, neon...): one click restyles the edit, adds
 * the style's animated background (when there is no footage) and its finishing pass.
 */
export function StylesPanel({ onApply, disabled }: { onApply: (styleId: string) => void; disabled: boolean }) {
  return (
    <div className="space-y-2 rounded-lg border border-fuchsia-400/20 bg-fuchsia-400/[0.04] p-3" data-testid="video-styles">
      <p className="text-[13px] font-medium text-zinc-100">{t('Estilo del video')}</p>
      <p className="ui-hint">{t('Cambia de una vez colores, tipografia, animaciones, transiciones, subtitulos, fondo y acabado. Se deshace con Ctrl/Cmd + Z. La IA tambien los usa al crear videos.')}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {VIDEO_STYLES.map((style) => (
          <button
            key={style.id}
            type="button"
            className="group flex items-center gap-2 rounded-md border border-white/10 p-1.5 text-left hover:border-white/30 disabled:opacity-50"
            onClick={() => onApply(style.id)}
            disabled={disabled}
            title={`${style.label}: ${style.hint}`}
            aria-label={t('Aplicar estilo {label}', { label: style.label })}
          >
            <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded" style={{ background: style.palette.background }} aria-hidden="true">
              <span className="absolute left-1 top-1 h-3 w-3 rounded-full" style={{ background: style.palette.accent }} />
              <span className="absolute bottom-1 right-1 h-2.5 w-4 rounded-sm" style={{ background: style.palette.accent2 }} />
              <span className="absolute bottom-1 left-1 text-[9px] font-black leading-none" style={{ color: style.palette.ink, fontFamily: style.font.display }}>
                {t('Aa')}
              </span>
            </span>
            <span className="min-w-0 truncate text-[11px] text-zinc-200">{style.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
