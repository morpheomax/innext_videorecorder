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

export const REEL_VISUALS: Array<{ id: ReelVisual; label: string; short: string; hint: string }> = [
  { id: 'illustrated', label: 'Animado con iconos y escenas', short: 'Animado', hint: 'Escenas ilustradas que se animan solas (iconos, tarjetas, chat, listas, flujos), como los shorts explicativos; no usa videos de stock' },
  { id: 'footage', label: 'Videos de stock', short: 'Videos reales', hint: 'Videos reales de bibliotecas gratis cortados a cada frase' },
  { id: 'mixed', label: 'Mixto', short: 'Mixto', hint: 'Escenas ilustradas para ideas y conceptos, videos de stock para lo que se puede filmar' },
];

/**
 * Request for a reel made only from the user's idea. Every choice is spelled out with the tool
 * argument it maps to, so it works the same pasted in a chat (where the recipe and style travel in
 * the prompt) and with an API key. Numbered, short steps: the user reads it too.
 */
export function buildReelRequest({ idea, seconds, format, style, voice, visual = 'illustrated' }: ReelOptions) {
  const voiceInfo = VOICES.find((entry) => entry.id === voice);
  const voiceArg = voiceInfo ? ` con voice "${voiceInfo.id}"` : '';
  const beats = Math.max(4, Math.round(seconds / 3.5));
  const scenes = 'scene (escena animada: icon-hero para el gancho y las ideas clave, icon-cards, chat, checklist, flow, versus o presenter para que un personaje lo explique; textos de 1 a 3 palabras e iconos que correspondan; varia las plantillas)';
  const look =
    visual === 'illustrated'
      ? `En cada tramo usa ${scenes}. No uses query: este reel no lleva videos de stock.`
      : visual === 'mixed'
        ? `Para ideas, datos y conceptos usa ${scenes}; para lo que se puede filmar usa query (un video de stock que muestre la frase) y un titular corto en headline.`
        : 'En cada tramo usa query (un video de stock que muestre lo que se dice) y en el gancho un titular corto en headline.';
  const captions = visual === 'footage' ? 'auto_captions con look "word-pop" y autoKeywords true' : 'auto_captions con look "word-pop", position "top" y autoKeywords true';
  const styleStep = style
    ? `Estilo "${style}": usa su color de acento (accentColor) en los tramos y aplica apply_video_style con style "${style}".`
    : 'Elige en list_video_styles el estilo que mejor calce con el tema, usa su color de acento (accentColor) en los tramos y aplica apply_video_style con ese estilo.';
  const lines = [
    `Crea un video de unos ${seconds} segundos en formato ${format} sobre esta idea (no tengo material propio):`,
    `"${idea.trim()}"`,
    '',
    'Pasos:',
    `1. create_sequence con from "empty", format "${format}" y un nombre corto del tema (asi no se toca lo que ya esta en la timeline). Sigue la receta de get_story_guide (kind "footage").`,
    `2. Escribe el guion en unos ${beats} tramos de una frase: gancho, desarrollo y cierre.`,
    `3. Un add_reel_beat por tramo, en orden, con el texto de la voz${voiceArg}. ${look}`,
    '4. Si el tema es tecnico (por ejemplo programacion), en esos tramos muestra el codigo real con code y como se ve el resultado con result. Es un video que explica el tema: no crees archivos ni paginas web.',
    '5. El ultimo tramo es la llamada a la accion: pon el texto del boton en cta.',
    `6. ${captions}; en keywords pasa las cifras y nombres que importan.`,
    `7. ${styleStep}`,
    '8. auto_sfx para los efectos de sonido (whoosh en los cortes, pops en los iconos).',
    '9. export_cover con un titulo de 2 a 5 palabras en un cuadro donde la escena ya aparecio, y export_post_copy con titulo, descripcion y hashtags para las redes.',
  ];
  return lines.join('\n');
}
