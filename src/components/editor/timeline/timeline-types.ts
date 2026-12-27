import { t } from '../../../i18n';
import type { EditorTrackId } from '../../../features/editor/types';

export const TIMELINE_LABEL_WIDTH = 168;

export type DropIndicator = {
  trackId: EditorTrackId;
  startTime: number;
  endTime: number;
  duration: number;
  deltaSeconds: number;
  snapped: boolean;
  valid: boolean;
  reason?: string;
};

/**
 * Timeline tools: select/move (V), blade (C), roll (B: moves a cut), slip (Y: media inside the
 * clip), slide (U: clip between its neighbors) and hand (H: pans the view).
 */
export type TimelineTool = 'select' | 'blade' | 'roll' | 'slip' | 'slide' | 'hand';

export const TIMELINE_TOOLS: Array<{ id: TimelineTool; key: string; label: string; hint: string }> = [
  { id: 'select', key: 'V', label: t('Seleccion'), hint: t('Seleccionar y mover clips. Arrastra en un espacio vacio para seleccionar con un rectangulo.') },
  { id: 'blade', key: 'C', label: t('Cuchilla'), hint: t('Clic en un clip para cortarlo en ese fotograma. Shift + clic corta todas las pistas.') },
  { id: 'roll', key: 'B', label: t('Rodar corte'), hint: t('Arrastra el borde entre dos clips: uno se alarga y el otro se acorta.') },
  { id: 'slip', key: 'Y', label: t('Deslizar contenido'), hint: t('Arrastra un clip para cambiar que parte del video muestra, sin moverlo.') },
  { id: 'slide', key: 'U', label: t('Deslizar clip'), hint: t('Arrastra un clip entre sus vecinos: ellos se ajustan y la duracion total no cambia.') },
  { id: 'hand', key: 'H', label: t('Mano'), hint: t('Arrastra para desplazar la vista de la timeline.') },
];

export const TOOL_CURSOR: Record<TimelineTool, string> = {
  select: 'cursor-grab active:cursor-grabbing',
  blade: 'cursor-crosshair',
  roll: 'cursor-col-resize',
  slip: 'cursor-ew-resize',
  slide: 'cursor-ew-resize',
  hand: 'cursor-grab active:cursor-grabbing',
};
