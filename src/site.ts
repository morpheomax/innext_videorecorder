/** Public site metadata, shared by the layout, the pages and the structured data (JSON-LD). */
export const SITE = {
  name: 'Studio Recorder',
  shortDescription: 'Grabador de pantalla y cámara con editor de video multipista, gratis y 100 % en tu navegador.',
  description:
    'Studio Recorder es un grabador de pantalla, cámara y micrófono con editor de video multipista que funciona completo en el navegador: gratis, sin registro, sin marca de agua y sin subir tus videos a ningún servidor.',
  locale: 'es_CL',
  language: 'es',
  themeColor: '#07111f',
  ogImage: '/og-image.png',
  ogImageAlt: 'Studio Recorder: graba pantalla y cámara y edita el video en tu navegador',
  publisher: {
    name: 'Innext Solutions',
    url: 'https://innext.cl',
  },
  /**
   * Google Tag Manager + Google Analytics 4. Nothing loads until the visitor accepts the notice
   * (Consent Mode v2, basic mode), and only on the production host.
   */
  analytics: {
    gtmId: 'GTM-PDV9CBT7',
    ga4Id: 'G-LGBM8WMVJ6',
    consentKey: 'sr-analytics-consent',
  },
  keywords: [
    'grabador de pantalla',
    'grabar pantalla y cámara',
    'grabador de pantalla gratis',
    'editor de video online',
    'editor de video en el navegador',
    'grabar tutoriales',
    'grabar clases',
    'screen recorder',
    'sin marca de agua',
    'sin registro',
  ],
} as const;

/** Things the app does, used in the SoftwareApplication schema and the home page. */
export const FEATURE_LIST = [
  'Grabación de pantalla, ventana o pestaña con cámara superpuesta',
  'Micrófono y audio del sistema mezclados en vivo',
  'Formatos 16:9, 9:16 vertical, 1:1 y 4:5',
  'Editor de video multipista con precisión de fotograma',
  'Transiciones superponiendo clips',
  'Keyframes con curvas bezier, presets de animación, máscaras y recorte',
  'Efectos con GPU: croma, LUT .cube, curvas RGB, ruedas de color, glitch, grano y más',
  'Audio: línea de volumen, normalizar a LUFS, ecualizador, compresor y ducking',
  'Textos, títulos y subtítulos SRT/VTT',
  'Subtítulos automáticos desde la voz (Whisper en tu navegador, gratis y privado) y edición por texto',
  'Motion graphics: títulos animados, tercios inferiores, contadores, texto cinético y videos 100% animados',
  'Zoom automático en grabaciones de pantalla y congelar cuadro',
  'Edición con IA (Claude o ChatGPT): gratis con tu chat o con tu API key, señalando clips, rangos o zonas del cuadro',
  'Exportación MP4 o WebM hasta 4K y 60 fps',
  'Proyectos guardados en el navegador o en archivos .srproj',
];

export interface FaqEntry {
  question: string;
  answer: string;
}

export const FAQ: FaqEntry[] = [
  {
    question: '¿Studio Recorder es gratis?',
    answer: 'Sí. Es gratis, no pide registro ni tarjeta y los videos se exportan sin marca de agua.',
  },
  {
    question: '¿Mis videos se suben a algún servidor?',
    answer:
      'No. La grabación, la edición y la exportación ocurren en tu navegador. Los archivos se guardan en el almacenamiento privado del navegador en tu equipo y nunca se envían a un servidor.',
  },
  {
    question: '¿Qué navegador necesito?',
    answer:
      'Recomendamos Chrome o Edge en un computador: exportan más rápido que el tiempo real y pueden grabar el audio del sistema. Firefox y Safari también graban y editan, pero exportan en tiempo real y algunas funciones de captura dependen del navegador.',
  },
  {
    question: '¿Puedo grabar el audio del computador además del micrófono?',
    answer:
      'Sí, en Chrome y Edge. Al elegir qué compartir, activa la opción de compartir el audio. Con una pestaña funciona en todos los sistemas; con la pantalla completa depende del sistema operativo.',
  },
  {
    question: '¿En qué formatos puedo exportar?',
    answer:
      'MP4 (H.264 + AAC), compatible con redes sociales y reproductores, o WebM (VP9 + Opus) para la web. En Chrome y Edge eliges 720p, 1080p o 4K y 24, 30 o 60 fotogramas por segundo, en formato horizontal, vertical o cuadrado.',
  },
  {
    question: '¿Puedo editar videos que no grabé con la herramienta?',
    answer: 'Sí. El editor importa videos, audios e imágenes de tu equipo y los combina con tus grabaciones en la misma timeline.',
  },
  {
    question: '¿Hay un límite de duración?',
    answer:
      'No hay un límite fijo: lo pone el espacio que el navegador puede usar en tu disco. La barra de almacenamiento de la biblioteca muestra cuánto queda.',
  },
  {
    question: '¿Qué pasa si borro los datos del navegador?',
    answer:
      'Se borran también tus grabaciones y proyectos, porque viven en el navegador. Descarga los videos importantes y exporta los proyectos como archivo .srproj para guardarlos o abrirlos en otro equipo.',
  },
  {
    question: '¿Puedo editar con un asistente de IA como Claude o ChatGPT?',
    answer:
      'Sí. En el panel Proyectos del editor, «Editar con IA» copia instrucciones para cualquier chat y ejecuta la respuesta. Los agentes que controlan el navegador usan la API window.studioRecorder (y WebMCP donde existe). Solo se comparte la descripción del proyecto, nunca tus videos, y cada cambio se puede deshacer.',
  },
  {
    question: '¿Usan cookies o analítica?',
    answer:
      'Solo si lo aceptas. Al entrar te preguntamos si podemos medir visitas con Google Analytics; si rechazas, no se carga ningún script de Google ni se guardan cookies de medición. Puedes cambiar tu elección en el pie de página o en la página de privacidad.',
  },
  {
    question: '¿Funciona en el celular?',
    answer:
      'Está pensado para computador. Los navegadores de celulares y tablets no permiten capturar la pantalla, así que la grabación de pantalla no está disponible ahí.',
  },
];
