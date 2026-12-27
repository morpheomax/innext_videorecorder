import { t } from '../i18n';
/**
 * Keyboard shortcuts, shared by the help page and the in-app shortcuts dialog so the two never
 * drift apart. Keep in sync with the keydown handlers in StudioApp and StudioEditor.
 */
export interface Shortcut {
  action: string;
  keys: string;
}

export interface ShortcutGroup {
  id: string;
  title: string;
  shortcuts: Shortcut[];
}

export const STUDIO_SHORTCUTS: ShortcutGroup[] = [
  {
    id: 'grabacion',
    title: t('Grabacion'),
    shortcuts: [
      { action: t('Empezar o detener la grabacion'), keys: t('Ctrl/Cmd + R') },
      { action: t('Pausar o reanudar mientras grabas'), keys: t('Espacio') },
      { action: t('Mostrar u ocultar el panel de ajustes'), keys: 'Tab' },
      { action: t('Mover la camara a una de las 8 posiciones'), keys: 'Alt + 1 … 8' },
      { action: t('Ver esta lista de atajos'), keys: '?' },
    ],
  },
];

export const EDITOR_SHORTCUTS: ShortcutGroup[] = [
  {
    id: 'reproduccion',
    title: t('Reproduccion y navegacion'),
    shortcuts: [
      { action: t('Reproducir o pausar'), keys: t('Espacio') },
      { action: t('Atras / pausa / adelante (x1, x2, x4)'), keys: 'J / K / L' },
      { action: t('Fotograma anterior o siguiente'), keys: '← / →' },
      { action: t('Saltar 10 fotogramas'), keys: t('Shift + ← / →') },
      { action: t('Corte anterior o siguiente'), keys: '↑ / ↓' },
      { action: t('Marcador anterior o siguiente'), keys: t('Shift + ↑ / ↓') },
      { action: t('Inicio o final de la timeline'), keys: t('Inicio / Fin') },
      { action: t('Acercar o alejar la timeline'), keys: t('Ctrl/Cmd + + / -') },
    ],
  },
  {
    id: 'edicion',
    title: t('Edicion'),
    shortcuts: [
      { action: t('Cortar el clip seleccionado en el playhead'), keys: 'S' },
      { action: t('Congelar el cuadro del playhead (2 s)'), keys: t('Shift + F') },
      { action: t('Mover el clip seleccionado 1 fotograma'), keys: 'Alt + ← / →' },
      { action: t('Eliminar / eliminar y cerrar hueco'), keys: t('Supr / Shift + Supr') },
      { action: t('Copiar / pegar / duplicar'), keys: t('Ctrl/Cmd + C / V / D') },
      { action: t('Deshacer / rehacer'), keys: t('Ctrl/Cmd + Z / Shift + Z') },
      { action: t('Activar o desactivar el iman'), keys: 'N' },
      { action: t('Agregar marcador'), keys: 'M' },
      { action: t('Agregar keyframe de volumen'), keys: t('Alt + clic en la linea') },
    ],
  },
  {
    id: 'herramientas',
    title: t('Herramientas'),
    shortcuts: [
      { action: t('Seleccion y mover'), keys: 'V' },
      { action: t('Cuchilla (Shift + clic corta todas las pistas)'), keys: 'C' },
      { action: t('Rodar corte'), keys: 'B' },
      { action: t('Deslizar contenido'), keys: 'Y' },
      { action: t('Deslizar clip'), keys: 'U' },
      { action: t('Mano (desplazar la vista)'), keys: 'H' },
      { action: t('Volver a seleccion'), keys: 'Esc' },
    ],
  },
  {
    id: 'rango',
    title: t('Rango de entrada y salida'),
    shortcuts: [
      { action: t('Marcar entrada o salida en el playhead'), keys: 'I / O' },
      { action: t('Borrar entrada, salida o ambas'), keys: t('Alt + I / O / X') },
      { action: t('Levantar el rango (deja el hueco)'), keys: ';' },
      { action: t('Extraer el rango (cierra el hueco)'), keys: "'" },
    ],
  },
  {
    id: 'vista',
    title: t('Vista'),
    shortcuts: [
      { action: t('Editor en pantalla completa'), keys: 'F11' },
      { action: t('Ver esta lista de atajos'), keys: '?' },
    ],
  },
];
