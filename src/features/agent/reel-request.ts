import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { VOICES } from '../../core/speech/voices';

export interface ReelOptions {
  idea: string;
  seconds: number;
  format: StudioFormat;
  style?: string;
  voice?: string;
  /** illustrated: icon scenes, no stock footage (default); footage: stock videos; mixed: both. */
  visual?: ReelVisual;
}

export type ReelVisual = 'illustrated' | 'footage' | 'mixed';

export const REEL_VISUALS: Array<{ id: ReelVisual; label: string; hint: string }> = [
  { id: 'illustrated', label: 'Animado con iconos y escenas', hint: 'Escenas ilustradas que se animan solas (iconos, tarjetas, chat, listas, flujos), como los shorts explicativos; no usa videos de stock' },
  { id: 'footage', label: 'Videos de stock', hint: 'Videos reales de bibliotecas gratis cortados a cada frase' },
  { id: 'mixed', label: 'Mixto', hint: 'Escenas ilustradas para ideas y conceptos, videos de stock para lo que se puede filmar' },
];

/**
 * Request for a reel made only from the user's idea (stock footage, voice, kinetic text, captions).
 * Every choice is spelled out with the tool argument it maps to, so it works the same pasted in a
 * chat (where the recipe and style travel in the prompt) and with an API key.
 */
export function buildReelRequest({ idea, seconds, format, style, voice, visual = 'illustrated' }: ReelOptions) {
  const voiceInfo = VOICES.find((entry) => entry.id === voice);
  const voiceLine = voiceInfo ? ` Voz: voice "${voiceInfo.id}" (${voiceInfo.label}) en todos los tramos.` : '';
  const beats = Math.max(4, Math.round(seconds / 3.5));
  const scenes = 'el argumento scene (escena ilustrada que se anima sola): elige en cada tramo la plantilla que mejor muestre la frase (icon-hero para el gancho y las ideas clave, icon-cards, chat, checklist, flow, versus), con textos de 1 a 3 palabras e iconos que correspondan, y varia las plantillas';
  const visualLine =
    visual === 'illustrated'
      ? `2. Escribe el guion por tramos (unos ${beats} tramos de una frase) y usa un add_reel_beat por tramo, en orden, con lo que dice la voz y ${scenes}. No uses query: este reel no lleva videos de stock.${voiceLine}`
      : visual === 'mixed'
        ? `2. Escribe el guion por tramos (unos ${beats} tramos de una frase) y usa un add_reel_beat por tramo, en orden, con lo que dice la voz y: para ideas, datos y conceptos ${scenes}; para lo que se puede filmar, un query de video de stock que muestre esa frase. Titular animado (headline) solo en tramos con video de stock.${voiceLine}`
        : `2. Escribe el guion por tramos (unos ${beats} tramos de una frase) y usa un add_reel_beat por tramo, en orden: lo que dice la voz, un video de stock que muestre esa frase y un titular animado en el gancho.${voiceLine}`;
  const captions = visual === 'footage' ? 'auto_captions con look "word-pop"' : 'auto_captions con look "word-pop", position "top" (arriba, para no tapar las escenas) y autoKeywords true (la palabra clave de cada subtitulo en una caja de color; pasa en keywords las cifras y nombres que importan)';
  const lines = [
    `Crea un reel de unos ${seconds} segundos en formato ${format} solo a partir de esta idea (no tengo material propio):`,
    `"${idea.trim()}"`,
    '',
    `1. Sigue la receta get_story_guide (kind "footage"). Primer paso: set_project con format "${format}".`,
    visualLine,
    '3. El video explica el tema; no hay que crear archivos ni paginas web. Si el tema es tecnico (por ejemplo programacion), muestra en pantalla el codigo real y correcto con el argumento code de add_reel_beat y, como grafico dentro del video, como se veria el resultado con el argumento result, como dice la receta (en esos tramos no hace falta scene ni query).',
    `4. El ultimo tramo es la llamada a la accion: pasa el texto del boton en el argumento cta de ese add_reel_beat. Al final, ${captions}.`,
  ];
  if (style) {
    lines.push(`5. Estilo visual "${style}" (de list_video_styles): usa su paleta (accentColor en cada add_reel_beat) y termina con apply_video_style con style "${style}".`);
  } else if (visual !== 'footage') {
    lines.push('5. Termina con apply_video_style con el estilo de list_video_styles que mejor combine con el tema (pone el fondo animado bajo las escenas) y usa su color de acento en los tramos.');
  }
  return lines.join('\n');
}
