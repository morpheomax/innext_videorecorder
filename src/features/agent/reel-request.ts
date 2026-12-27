import { getLocale, t } from '../../i18n';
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
  { id: 'illustrated', label: t('Animado con iconos y escenas'), short: t('Animado'), hint: t('Escenas ilustradas que se animan solas (iconos, tarjetas, chat, listas, flujos), como los shorts explicativos; no usa videos de stock') },
  { id: 'footage', label: t('Videos de stock'), short: t('Videos reales'), hint: t('Videos reales de bibliotecas gratis cortados a cada frase') },
  { id: 'mixed', label: t('Mixto'), short: t('Mixto'), hint: t('Escenas ilustradas para ideas y conceptos, videos de stock para lo que se puede filmar') },
];

/**
 * Request for a reel made only from the user's idea. Every choice is spelled out with the tool
 * argument it maps to, so it works the same pasted in a chat (where the recipe and style travel in
 * the prompt) and with an API key. Numbered, short steps: the user reads it too. Written in the
 * interface language; the script goes in the language of the chosen voice.
 */
export function buildReelRequest({ idea, seconds, format, style, voice, visual = 'illustrated' }: ReelOptions) {
  const voiceInfo = VOICES.find((entry) => entry.id === voice);
  const voiceArg = voiceInfo ? t(' con voice "{voice}"', { voice: voiceInfo.id }) : '';
  const beats = Math.max(4, Math.round(seconds / 3.5));
  const scenes = t('scene (escena animada: icon-hero para el gancho y las ideas clave, icon-cards, chat, checklist, flow, versus o presenter para que un personaje lo explique; textos de 1 a 3 palabras e iconos que correspondan; varia las plantillas)');
  const look =
    visual === 'illustrated'
      ? t('En cada tramo usa {scenes}. No uses query: este reel no lleva videos de stock.', { scenes })
      : visual === 'mixed'
        ? t('Para ideas, datos y conceptos usa {scenes}; para lo que se puede filmar usa query (un video de stock que muestre la frase) y un titular corto en headline.', { scenes })
        : t('En cada tramo usa query (un video de stock que muestre lo que se dice) y en el gancho un titular corto en headline.');
  const captions = visual === 'footage' ? t('auto_captions con look "word-pop" y autoKeywords true') : t('auto_captions con look "word-pop", position "top" y autoKeywords true');
  const styleStep = style
    ? t('Estilo "{style}": usa su color de acento (accentColor) en los tramos y aplica apply_video_style con style "{style}".', { style })
    : t('Elige en list_video_styles el estilo que mejor calce con el tema, usa su color de acento (accentColor) en los tramos y aplica apply_video_style con ese estilo.');
  const lines = [
    t('Crea un video de unos {seconds} segundos en formato {format} sobre esta idea (no tengo material propio):', { seconds, format }),
    `"${idea.trim()}"`,
    ...(voiceInfo?.language === 'en'
      ? ['', t('Escribe el guion, los titulares y los textos en pantalla en ingles: la voz elegida habla ingles.')]
      : getLocale() === 'en'
        ? ['', t('Escribe el guion, los titulares y los textos en pantalla en espanol: la voz elegida habla espanol.')]
        : []),
    '',
    t('Pasos:'),
    t('1. create_sequence con from "empty", format "{format}" y un nombre corto del tema (asi no se toca lo que ya esta en la timeline). Sigue la receta de get_story_guide (kind "footage").', { format }),
    t('2. Escribe el guion en unos {beats} tramos de una frase: gancho, desarrollo y cierre.', { beats }),
    t('3. Un add_reel_beat por tramo, en orden, con el texto de la voz{voiceArg}. {look}', { voiceArg, look }),
    t('4. Si el tema es tecnico (por ejemplo programacion), en esos tramos muestra el codigo real con code y como se ve el resultado con result. Es un video que explica el tema: no crees archivos ni paginas web.'),
    t('5. El ultimo tramo es la llamada a la accion: pon el texto del boton en cta.'),
    t('6. {captions}; en keywords pasa las cifras y nombres que importan.', { captions }),
    `7. ${styleStep}`,
    t('8. auto_sfx para los efectos de sonido (whoosh en los cortes, pops en los iconos).'),
    t('9. export_cover con un titulo de 2 a 5 palabras en un cuadro donde la escena ya aparecio, y export_post_copy con titulo, descripcion y hashtags para las redes.'),
  ];
  return lines.join('\n');
}
