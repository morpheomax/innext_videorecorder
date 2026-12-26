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
    title: 'Grabacion',
    shortcuts: [
      { action: 'Empezar o detener la grabacion', keys: 'Ctrl/Cmd + R' },
      { action: 'Pausar o reanudar mientras grabas', keys: 'Espacio' },
      { action: 'Mostrar u ocultar el panel de ajustes', keys: 'Tab' },
      { action: 'Mover la camara a una de las 8 posiciones', keys: 'Alt + 1 … 8' },
      { action: 'Ver esta lista de atajos', keys: '?' },
    ],
  },
];

export const EDITOR_SHORTCUTS: ShortcutGroup[] = [
  {
    id: 'reproduccion',
    title: 'Reproduccion y navegacion',
    shortcuts: [
      { action: 'Reproducir o pausar', keys: 'Espacio' },
      { action: 'Atras / pausa / adelante (x1, x2, x4)', keys: 'J / K / L' },
      { action: 'Fotograma anterior o siguiente', keys: '← / →' },
      { action: 'Saltar 10 fotogramas', keys: 'Shift + ← / →' },
      { action: 'Corte anterior o siguiente', keys: '↑ / ↓' },
      { action: 'Marcador anterior o siguiente', keys: 'Shift + ↑ / ↓' },
      { action: 'Inicio o final de la timeline', keys: 'Inicio / Fin' },
      { action: 'Acercar o alejar la timeline', keys: 'Ctrl/Cmd + + / -' },
    ],
  },
  {
    id: 'edicion',
    title: 'Edicion',
    shortcuts: [
      { action: 'Cortar el clip seleccionado en el playhead', keys: 'S' },
      { action: 'Congelar el cuadro del playhead (2 s)', keys: 'Shift + F' },
      { action: 'Mover el clip seleccionado 1 fotograma', keys: 'Alt + ← / →' },
      { action: 'Eliminar / eliminar y cerrar hueco', keys: 'Supr / Shift + Supr' },
      { action: 'Copiar / pegar / duplicar', keys: 'Ctrl/Cmd + C / V / D' },
      { action: 'Deshacer / rehacer', keys: 'Ctrl/Cmd + Z / Shift + Z' },
      { action: 'Activar o desactivar el iman', keys: 'N' },
      { action: 'Agregar marcador', keys: 'M' },
      { action: 'Agregar keyframe de volumen', keys: 'Alt + clic en la linea' },
    ],
  },
  {
    id: 'herramientas',
    title: 'Herramientas',
    shortcuts: [
      { action: 'Seleccion y mover', keys: 'V' },
      { action: 'Cuchilla (Shift + clic corta todas las pistas)', keys: 'C' },
      { action: 'Rodar corte', keys: 'B' },
      { action: 'Deslizar contenido', keys: 'Y' },
      { action: 'Deslizar clip', keys: 'U' },
      { action: 'Mano (desplazar la vista)', keys: 'H' },
      { action: 'Volver a seleccion', keys: 'Esc' },
    ],
  },
  {
    id: 'rango',
    title: 'Rango de entrada y salida',
    shortcuts: [
      { action: 'Marcar entrada o salida en el playhead', keys: 'I / O' },
      { action: 'Borrar entrada, salida o ambas', keys: 'Alt + I / O / X' },
      { action: 'Levantar el rango (deja el hueco)', keys: ';' },
      { action: 'Extraer el rango (cierra el hueco)', keys: "'" },
    ],
  },
  {
    id: 'vista',
    title: 'Vista',
    shortcuts: [
      { action: 'Editor en pantalla completa', keys: 'F11' },
      { action: 'Ver esta lista de atajos', keys: '?' },
    ],
  },
];
