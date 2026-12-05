import type { APIRoute } from 'astro';
import { FAQ, FEATURE_LIST, SITE } from '../site';
import { EDITOR_SHORTCUTS, STUDIO_SHORTCUTS } from '../features/shortcuts';

/**
 * llms.txt (https://llmstxt.org): a plain summary of the product for AI assistants and
 * answer engines, generated from the same data as the pages so it never goes stale.
 */
export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => new URL(path, site).toString();
  const shortcuts = [...STUDIO_SHORTCUTS, ...EDITOR_SHORTCUTS]
    .flatMap((group) => group.shortcuts.map((shortcut) => `- ${shortcut.keys}: ${shortcut.action}`))
    .filter((line, index, all) => all.indexOf(line) === index);

  const body = `# ${SITE.name}

> ${SITE.description}

${SITE.name} es una aplicación web gratuita en español para grabar la pantalla, la cámara y el micrófono (y el audio del sistema en Chrome y Edge) y editar el video en una timeline multipista. Todo el procesamiento ocurre en el navegador del usuario: no hay cuentas, no hay analítica y los archivos no se suben a ningún servidor. Exporta MP4 (H.264 + AAC) o WebM (VP9 + Opus) hasta 4K y 60 fps, sin marca de agua.

## Páginas

- [Inicio](${url('/')}): qué es, funciones y preguntas frecuentes.
- [Abrir el estudio](${url('/studio/')}): la aplicación (grabador, biblioteca y editor).
- [Guía de uso](${url('/ayuda/')}): cómo grabar, editar, animar, aplicar efectos, mejorar el audio y exportar; atajos, glosario y solución de problemas.
- [Privacidad](${url('/privacidad/')}): qué datos se usan y dónde quedan.

## Funciones

${FEATURE_LIST.map((feature) => `- ${feature}`).join('\n')}

## Requisitos

- Computador con Windows, macOS, Linux o ChromeOS. Los navegadores móviles no permiten capturar la pantalla.
- Recomendado: Chrome o Edge (exportación acelerada con WebCodecs y audio del sistema). Firefox y Safari graban y editan, pero exportan en tiempo real.
- Las grabaciones se guardan en el almacenamiento privado del navegador (IndexedDB y OPFS).

## Preguntas frecuentes

${FAQ.map((entry) => `### ${entry.question}\n\n${entry.answer}`).join('\n\n')}

## Atajos de teclado

${shortcuts.join('\n')}

## Editor

- Publicado por ${SITE.publisher.name} (${SITE.publisher.url}).
- Idioma: español.
- Precio: gratis.
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
