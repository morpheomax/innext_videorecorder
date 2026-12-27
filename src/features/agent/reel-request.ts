import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { VOICES } from '../../core/speech/voices';

export interface ReelOptions {
  idea: string;
  seconds: number;
  format: StudioFormat;
  style?: string;
  voice?: string;
}

/**
 * Request for a reel made only from the user's idea (stock footage, voice, kinetic text, captions).
 * Every choice is spelled out with the tool argument it maps to, so it works the same pasted in a
 * chat (where the recipe and style travel in the prompt) and with an API key.
 */
export function buildReelRequest({ idea, seconds, format, style, voice }: ReelOptions) {
  const voiceInfo = VOICES.find((entry) => entry.id === voice);
  const lines = [
    `Crea un reel de unos ${seconds} segundos en formato ${format} solo a partir de esta idea (no tengo material propio):`,
    `"${idea.trim()}"`,
    '',
    `1. Sigue la receta get_story_guide (kind "footage"). Primer paso: set_project con format "${format}".`,
    `2. Escribe el guion por tramos (unos ${Math.max(4, Math.round(seconds / 3.5))} tramos de una frase) y usa un add_reel_beat por tramo, en orden: lo que dice la voz, un video de stock que muestre esa frase y un titular animado en el gancho.${voiceInfo ? ` Voz: voice "${voiceInfo.id}" (${voiceInfo.label}) en todos los tramos.` : ''}`,
    '3. El video explica el tema; no hay que crear archivos ni paginas web. Si el tema es tecnico (por ejemplo programacion), el video de stock es solo el fondo: muestra en pantalla el codigo real y correcto con el argumento code de add_reel_beat y, como grafico dentro del video, como se veria el resultado con el argumento result, como dice la receta.',
    '4. El ultimo tramo es la llamada a la accion: pasa el texto del boton en el argumento cta de ese add_reel_beat. Al final, auto_captions con look "word-pop".',
  ];
  if (style) {
    lines.push(`5. Estilo visual "${style}" (de list_video_styles): usa su paleta (accentColor en cada add_reel_beat) y termina con apply_video_style con style "${style}".`);
  }
  return lines.join('\n');
}
