import { t } from '../../../i18n';
import { SFX_SOUNDS, sfxWav, type SfxSound } from '../../../core/audio/sfx-synth';

let preview: HTMLAudioElement | null = null;

/** Plays a sound effect once (hover-free preview with the play button). */
function playSound(sound: SfxSound) {
  preview?.pause();
  const url = URL.createObjectURL(sfxWav(sound));
  preview = new Audio(url);
  preview.onended = () => URL.revokeObjectURL(url);
  void preview.play().catch(() => URL.revokeObjectURL(url));
}

/** Sound effects synthesized in the browser: add at the playhead, or all at once on cuts and graphics. */
export function SfxPanel({ onAdd, onAuto, busy }: { onAdd: (sound: SfxSound) => void; onAuto: (density: 'light' | 'normal' | 'none') => void; busy: boolean }) {
  return (
    <div className="space-y-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] p-4">
      <p className="text-sm font-semibold text-white">{t('Efectos de sonido')}</p>
      <p className="text-xs text-slate-500">{t('Sonidos creados en tu navegador: gratis, sin creditos ni descargas. Escucha con ▶ y agrega en el cabezal con el nombre.')}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {SFX_SOUNDS.map((sound) => (
          <div key={sound.id} className="flex overflow-hidden rounded-md border border-white/[0.07]">
            <button type="button" className="px-1.5 text-[11px] text-zinc-400 hover:bg-white/[0.06] hover:text-white" onClick={() => playSound(sound.id)} title={t('Escuchar {label}', { label: sound.label })} aria-label={t('Escuchar {label}', { label: sound.label })}>
              ▶
            </button>
            <button type="button" className="flex-1 truncate px-1.5 py-1.5 text-left text-[11px] text-zinc-200 hover:bg-white/[0.06] disabled:opacity-50" onClick={() => onAdd(sound.id)} disabled={busy} title={t('{hint}. Se agrega en el cabezal.', { hint: sound.hint })}>
              {sound.label}
            </button>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <button type="button" className="ui-btn ui-btn-sm" onClick={() => onAuto('normal')} disabled={busy} title={t('Pone un whoosh en cada corte, un golpe en el gancho, una campana en la llamada a la accion y pops cuando aparecen iconos y tarjetas. Reemplaza los efectos automaticos anteriores.')}>
          {t('Poner efectos automaticos')}
        </button>
        <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() => onAuto('none')} disabled={busy} title={t('Quita los efectos de sonido automaticos (los que agregaste a mano quedan)')}>
          {t('Quitar')}
        </button>
      </div>
    </div>
  );
}
