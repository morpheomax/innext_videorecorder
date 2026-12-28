import { getLocale, t } from '../../i18n';
import type { StudioFormat } from '../../core/compositor/stream-compositor';
import { VOICES } from '../../core/speech/voices';

export interface ReelOptions {
  idea: string;
  seconds: number;
  format: StudioFormat;
  style?: string;
  voice?: string;
  /** studio3d: 3D explainer dioramas (default); illustrated: icon scenes; footage: stock videos; mixed: both; story: a story told with 3D cartoon characters. */
  visual?: ReelVisual;
}

export type ReelVisual = 'studio3d' | 'illustrated' | 'footage' | 'mixed' | 'story';

export const REEL_VISUALS: Array<{ id: ReelVisual; label: string; short: string; hint: string }> = [
  { id: 'studio3d', label: t('Animación 3D de estudio'), short: t('3D estudio'), hint: t('Escenas 3D como de agencia: un data center, oficina, fábrica, laboratorio, casa, tienda, ciudad o un escenario, con personas que caminan y señalan, y una cámara que viaja por el lugar. No necesitas material') },
  { id: 'illustrated', label: t('Animado con iconos y escenas'), short: t('Animado 2D'), hint: t('Escenas ilustradas que se animan solas (iconos, tarjetas, chat, listas, flujos), como los shorts explicativos; no usa videos de stock') },
  { id: 'footage', label: t('Videos de stock'), short: t('Videos reales'), hint: t('Videos reales de bibliotecas gratis cortados a cada frase') },
  { id: 'mixed', label: t('Mixto'), short: t('Mixto'), hint: t('Escenas ilustradas para ideas y conceptos, videos de stock para lo que se puede filmar') },
  { id: 'story', label: t('Historia animada en 3D'), short: t('Historia'), hint: t('Cuenta tu historia con personajes animados en 3D: mundo, cámara y expresiones que siguen la voz. No necesitas dibujar ni grabar nada') },
];

/**
 * Request for a reel made only from the user's idea. Every choice is spelled out with the tool
 * argument it maps to, so it works the same pasted in a chat (where the recipe and style travel in
 * the prompt) and with an API key. Numbered, short steps: the user reads it too. Written in the
 * interface language; the script goes in the language of the chosen voice.
 */
export function buildReelRequest({ idea, seconds, format, style, voice, visual = 'studio3d' }: ReelOptions) {
  const voiceInfo = VOICES.find((entry) => entry.id === voice);
  const voiceArg = voiceInfo ? t(' con voice "{voice}"', { voice: voiceInfo.id }) : '';
  if (visual === 'story') {
    return buildStoryRequest({ idea, seconds, format, style, voiceInfo, voiceArg });
  }
  if (visual === 'studio3d') {
    return buildExplainerRequest({ idea, seconds, format, style, voiceInfo, voiceArg });
  }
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
    ? t('Estilo "{style}": pon su color de acento en accentColor de cada add_reel_beat (al nivel de text, no dentro de scene) y aplica apply_video_style con style "{style}".', { style })
    : t('Elige en list_video_styles el estilo que mejor calce con el tema, pon su color de acento en accentColor de cada add_reel_beat (al nivel de text, no dentro de scene) y aplica apply_video_style con ese estilo.');
  const lines = [
    t('Crea un video de unos {seconds} segundos en formato {format} sobre esta idea (no tengo material propio):', { seconds, format }),
    `"${idea.trim()}"`,
    ...languageLines(voiceInfo),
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

function languageLines(voiceInfo: (typeof VOICES)[number] | undefined) {
  return voiceInfo?.language === 'en'
    ? ['', t('Escribe el guion, los titulares y los textos en pantalla en ingles: la voz elegida habla ingles.')]
    : getLocale() === 'en'
      ? ['', t('Escribe el guion, los titulares y los textos en pantalla en espanol: la voz elegida habla espanol.')]
      : [];
}

/**
 * Request for a story told with 3D cartoon characters (add_reel_beat with story): the user only
 * writes the story; the AI writes the narration, stages each beat and the editor animates it.
 */
function buildStoryRequest({ idea, seconds, format, style, voiceInfo, voiceArg }: { idea: string; seconds: number; format: StudioFormat; style?: string; voiceInfo: (typeof VOICES)[number] | undefined; voiceArg: string }) {
  const beats = Math.max(4, Math.round(seconds / 5));
  const styleStep = style
    ? t('Estilo "{style}": aplica apply_video_style con style "{style}" para los subtitulos y el acabado.', { style })
    : t('Si un estilo de list_video_styles calza con la historia (por ejemplo noir para misterio), aplicalo con apply_video_style.');
  return [
    t('Crea una historia animada en 3D de unos {seconds} segundos en formato {format} a partir de esta idea (no se dibujar ni tengo material):', { seconds, format }),
    `"${idea.trim()}"`,
    ...languageLines(voiceInfo),
    '',
    t('Pasos:'),
    t('1. create_sequence con from "empty", format "{format}" y el titulo de la historia. Sigue la receta de get_story_guide (kind "animated"): gancho, contexto, escalada, giro y remate.', { format }),
    t('2. Escribe la narracion en unos {beats} tramos de una o dos frases. Dale nombre a los personajes y decide su aspecto una sola vez.', { beats }),
    t('3. Un add_reel_beat por tramo, en orden, con el texto de la voz{voiceArg} y story: la escena 3D de ese momento (world town, park, room o empty; light; props que muestren el lugar; los personajes con el mismo id, colores, pelo y sombrero en todos los tramos; faces que reaccionen a lo que se dice y "talking" para quien habla; moves cuando alguien camina; una camara desde otro angulo en cada tramo, de plano general a primer plano, sin props entre la camara y los personajes; flashes en el gancho y en el giro). No uses query ni scene.', { voiceArg }),
    t('4. En story todos los tiempos (camera t, moves t, faces t, flashes) van de 0 a 1: son fracciones del tramo, porque el editor los ajusta a lo que dura la voz.'),
    t('5. Solo en el primer tramo, un headline de 2 a 5 palabras con el gancho.'),
    t('6. auto_captions con look "word-pop" y autoKeywords true; en keywords pasa los nombres y cifras que importan.'),
    `7. ${styleStep}`,
    t('8. auto_sfx con density "light".'),
    t('9. export_cover con el titulo de la historia en un cuadro con los personajes en primer plano, y export_post_copy con titulo, descripcion y hashtags.'),
  ].join('\n');
}

/**
 * Request for a 3D explainer video (add_reel_beat with explainer): one studio world for the whole
 * video, a beat per sentence, the camera and the events following what the voice says.
 */
function buildExplainerRequest({ idea, seconds, format, style, voiceInfo, voiceArg }: { idea: string; seconds: number; format: StudioFormat; style?: string; voiceInfo: (typeof VOICES)[number] | undefined; voiceArg: string }) {
  const beats = Math.max(5, Math.round(seconds / 4));
  const styleStep = style
    ? t('Estilo "{style}": pon su color de acento en accentColor de cada add_reel_beat (al nivel de text) y aplica apply_video_style con style "{style}".', { style })
    : t('Elige en list_video_styles el estilo que mejor calce con el tema, pon su color de acento en accentColor de cada add_reel_beat (al nivel de text) y aplica apply_video_style con ese estilo.');
  return [
    t('Crea un video explicativo animado en 3D de unos {seconds} segundos en formato {format} sobre esta idea (no tengo material propio):', { seconds, format }),
    `"${idea.trim()}"`,
    ...languageLines(voiceInfo),
    '',
    t('Pasos:'),
    t('1. create_sequence con from "empty", format "{format}" y un nombre corto del tema. Sigue la receta de get_story_guide (kind "explainer").', { format }),
    t('2. Elige un solo mundo de list_capabilities.explainer3d que muestre el tema (datacenter, office, factory, lab, home, store, city o stage para ideas abstractas) y usalo en todo el video.'),
    t('3. Escribe el guion en unos {beats} tramos de una frase: gancho, desarrollo en el orden en que pasan las cosas y cierre.', { beats }),
    t('4. Un add_reel_beat por tramo, en orden, con el texto de la voz{voiceArg} y explainer: el mundo, los planos (establish en el gancho; despues detail, wide u orbit sobre lo que nombra la voz) y los eventos de ese momento (highlight y label con 2 a 4 palabras para lo que se nombra; walk, point, talk o celebrate para las personas; smoke, fire, alarm o discharge si el tema los tiene). Los tiempos van de 0 a 1: son fracciones del tramo. Lo que sigue pasando se repite en t 0 del tramo siguiente. No uses query ni scene.', { voiceArg }),
    t('5. Solo en el primer tramo, un headline de 2 a 5 palabras con el gancho. El ultimo tramo es la llamada a la accion: pon el texto del boton en cta.'),
    t('6. auto_captions con look "word-pop", position "top" y autoKeywords true; en keywords pasa las cifras y nombres que importan.'),
    `7. ${styleStep}`,
    t('8. auto_sfx con density "light".'),
    t('9. export_cover con un titulo de 2 a 5 palabras en un cuadro donde la escena ya aparecio, y export_post_copy con titulo, descripcion y hashtags para las redes.'),
  ].join('\n');
}
