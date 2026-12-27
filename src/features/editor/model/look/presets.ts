import { t } from '../../../../i18n';
import type { ClipAdjustments, EditorClip } from '../../types';

/** Ready-made text styles. Each returns the clip fields to apply on top of a new text clip. */
export const TEXT_TEMPLATES: Array<{ id: string; label: string; hint: string; sample: string; patch: Partial<EditorClip> }> = [
  {
    id: 'title',
    label: t('Titulo'),
    hint: t('Grande y centrado'),
    sample: t('Titulo principal'),
    patch: { fontSize: 76, color: '#ffffff', x: 0.5, y: 0.45, textStyle: { fontWeight: 800, box: false, shadow: true, maxWidth: 0.9 }, transitionIn: { type: 'zoom-in', duration: 0.5 }, transitionOut: { type: 'fade', duration: 0.4 } },
  },
  {
    id: 'lower-third',
    label: t('Tercio inferior'),
    hint: t('Nombre y cargo'),
    sample: t('Nombre Apellido\nCargo o descripcion'),
    patch: {
      fontSize: 30,
      color: '#ffffff',
      background: 'rgba(9, 12, 18, 0.82)',
      x: 0.28,
      y: 0.8,
      textStyle: { fontWeight: 600, align: 'left', box: true, maxWidth: 0.45 },
      transitionIn: { type: 'slide-right', duration: 0.45 },
      transitionOut: { type: 'fade', duration: 0.3 },
    },
  },
  {
    id: 'quote',
    label: t('Cita'),
    hint: t('Serif con sombra'),
    sample: t('"Una idea clara cabe en una frase."'),
    patch: { fontSize: 46, color: '#f8fafc', x: 0.5, y: 0.5, textStyle: { fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 400, box: false, shadow: true, maxWidth: 0.75 }, transitionIn: { type: 'fade', duration: 0.6 }, transitionOut: { type: 'fade', duration: 0.6 } },
  },
  {
    id: 'outline',
    label: t('Contorno'),
    hint: t('Estilo redes sociales'),
    sample: t('MIRA ESTO'),
    patch: { fontSize: 68, color: '#ffffff', x: 0.5, y: 0.3, textStyle: { fontFamily: 'Impact, "Arial Black", sans-serif', fontWeight: 800, box: false, strokeColor: '#000000', strokeWidth: 0.14, maxWidth: 0.9 }, transitionIn: { type: 'zoom-out', duration: 0.35 } },
  },
  {
    id: 'badge',
    label: t('Etiqueta'),
    hint: t('Destacado de color'),
    sample: 'NUEVO',
    patch: { fontSize: 28, color: '#052e1c', background: 'rgba(52, 211, 153, 0.95)', x: 0.16, y: 0.12, textStyle: { fontWeight: 800, box: true }, transitionIn: { type: 'slide-down', duration: 0.35 }, transitionOut: { type: 'fade', duration: 0.3 } },
  },
];

/** Default look for subtitles (imported or typed). */
export const CAPTION_STYLE: Partial<EditorClip> = {
  fontSize: 34,
  color: '#ffffff',
  background: 'rgba(2, 6, 23, 0.74)',
  x: 0.5,
  y: 0.88,
  caption: true,
  textStyle: { fontWeight: 600, box: true, maxWidth: 0.8 },
};

/** Color looks: whole sets of adjustments in one click. */
export const COLOR_LOOKS: Array<{ id: string; label: string; filter?: EditorClip['filter']; adjustments: ClipAdjustments; swatch: string }> = [
  { id: 'cinematic', label: t('Cinematico'), adjustments: { contrast: 0.15, saturation: -0.12, temperature: 0.12, vignette: 0.35 }, swatch: 'linear-gradient(135deg,#1f3b4d,#c98b4b)' },
  { id: 'vivid', label: t('Vivo'), adjustments: { saturation: 0.35, contrast: 0.1, brightness: 0.03 }, swatch: 'linear-gradient(135deg,#ff4d6d,#4dd2ff)' },
  { id: 'vintage', label: t('Vintage'), adjustments: { contrast: -0.1, saturation: -0.3, temperature: 0.35, vignette: 0.4 }, swatch: 'linear-gradient(135deg,#8a6d3b,#d9c08c)' },
  { id: 'cold', label: t('Frio'), adjustments: { temperature: -0.4, saturation: -0.05, contrast: 0.05 }, swatch: 'linear-gradient(135deg,#1e3a8a,#93c5fd)' },
  { id: 'noir', label: t('Noir'), filter: 'mono', adjustments: { contrast: 0.3, vignette: 0.5 }, swatch: 'linear-gradient(135deg,#0a0a0a,#d4d4d4)' },
  { id: 'dream', label: t('Sueno'), adjustments: { blur: 1.5, brightness: 0.08, saturation: 0.1 }, swatch: 'linear-gradient(135deg,#f0abfc,#fde68a)' },
];
