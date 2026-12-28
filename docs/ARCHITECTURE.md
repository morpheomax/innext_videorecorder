# Arquitectura y convenciones

Guía para quien va a cambiar el código: dónde va cada cosa y qué reglas seguir.

## Capas

Las dependencias van en un solo sentido: `pages` → `components` → `features` → `core`. Nada en `core` importa de `features` ni de `components`.

| Carpeta | Qué contiene | Regla |
|---|---|---|
| `src/core/` | Motores sin React: captura, compositor, render y exportación, audio, voz, stock, almacenamiento. | Sin estado de UI. Lo que se puede probar sin navegador se prueba con Vitest. |
| `src/features/editor/model/` | Lógica pura del editor: funciones que reciben datos y devuelven datos nuevos. | Sin React y sin DOM. Cada función nueva lleva su test al lado. |
| `src/features/editor/hooks/` | Hooks de React del editor: historial, reproducción, proyectos. | Un hook por tema. |
| `src/features/agent/` | Herramientas para la IA (JSON Schema), puente `window.studioRecorder`, prompts y loops de Claude, Gemini y OpenAI. `script-check.ts` revisa una respuesta pegada contra esos mismos esquemas antes de ejecutarla (y propone correcciones); `rollbackScript` en `bridge.ts` deshace una ejecución a medias. | Los textos que lee la IA quedan en español y **no** se traducen. Un argumento nuevo va solo en el `inputSchema` de su herramienta: el prompt y la validación lo leen de ahí. |
| `src/features/publish/` | Intercambio con otros editores (FCPXML, EDL), portada y textos para publicar. | |
| `src/components/` | Interfaz React y componentes Astro del sitio. | |
| `src/i18n/` | Traducción de la interfaz. | Ver más abajo. |
| `src/pages/` | Solo rutas: cada archivo monta una página de `components/site/pages` con su idioma. | Sin contenido propio. |

### Modelo del editor (`features/editor/model/`)

| Subcarpeta | Temas |
|---|---|
| `timeline/` | Operaciones de edición, rangos, marcadores, imán, tiempo y timecode, congelar cuadro, secuencias, formato, zoom automático, pistas y borradores. |
| `motion/` | Motion graphics y plantillas, escenas ilustradas, presets de animación, keyframes, íconos, stickers, escenas 3D y estilos de video. |
| `audio/` | Volumen, sonoridad (LUFS) y plan de efectos de sonido. |
| `captions/` | Transcripción, subtítulos (SRT/VTT) y palabras clave. |
| `look/` | Efectos y looks de color. |

### Interfaz del editor (`components/editor/`)

| Carpeta | Contenido |
|---|---|
| `StudioEditor.tsx` | Orquestador: guarda el estado y conecta las piezas, y dibuja la vista previa, el inspector y la timeline. No debería crecer: la lógica nueva va a un controlador. |
| `EditorSidebar.tsx` | Barra lateral: el riel de secciones y el panel abierto. Recibe todo por props. |
| `controller/` | Una fábrica por área (`createExportActions`, `createTimelinePointer`, `createMediaActions`...). Ver más abajo. |
| `panels/` | Paneles de la barra lateral: IA, stock, stickers, voz, transcripción, efectos de sonido, estilos, scopes. |
| `inspector/` | Inspector del clip, motion graphics, pila de efectos y editor de curvas. |
| `dialogs/` | Exportar y selector de zona. |
| `chrome/` | Barra superior, pestañas de secuencias, íconos y salida de audio. |
| `timeline/` | Pistas, clips, regla y herramientas. |
| `editor-helpers.ts` | Tipos y utilidades compartidas por el editor (zoom, formatos, ids). |

### Controladores

Cada archivo de `controller/` exporta `createX(deps)`, que recibe lo que necesita del editor (estado, setters, refs y otras acciones) y devuelve funciones normales. `StudioEditor` los llama en cada render, en orden de dependencia.

- Un controlador **no** usa hooks (`useState`, `useEffect`...): el estado vive en `StudioEditor` o en un hook de `features/editor/hooks/`.
- Si un controlador necesita una función de otro que se crea después, recibe un envoltorio perezoso: `markerTimes: () => markerTimes()`.
- El tipo `CreateXDeps` documenta todo lo que usa. Si crece demasiado, es señal de que conviene partir el controlador.

## Idiomas

La interfaz está en español (fuente) e inglés.

- **Cada texto visible se escribe en español dentro de `t('…')`**, importado de `src/i18n`. Para variables usa marcadores: `t('Exportando {percent}%', { percent })`.
- `src/i18n/en.ts` tiene la traducción, con el texto en español como clave. Si falta una, se muestra el español.
- Los textos que se definen lejos de donde se muestran (por ejemplo las preguntas frecuentes de `site.ts`) se marcan con `msg('…')` y se traducen al mostrarlos con `t(texto)`.
- En el navegador, el idioma sale de `<html lang>`, así que las tablas a nivel de módulo también pueden usar `t()`. En Node y en las pruebas es español.
- En las páginas Astro: `const t = translator(locale)`, y los enlaces con `routeFor('help', locale)`.
- El test `src/i18n/i18n.test.ts` falla si un texto no tiene traducción, si sobra una o si una traducción pierde un marcador `{…}`.

Para agregar un texto: escríbelo con `t('…')`, agrega la línea en `en.ts` y corre `npx vitest run src/i18n`.

No se traducen:
- los prompts, recetas y descripciones de herramientas que lee la IA (`features/agent`);
- los fonetizadores (`core/speech`).

### Voces

Hay voces Piper en español y en inglés (`core/speech/voices.ts`, campo `language`). El texto pasa a fonemas en el navegador, sin espeak-ng (GPL):
- español: reglas propias (`spanish-phonemes.ts`);
- inglés: el CMU Pronouncing Dictionary (`public/speech/cmudict-en.txt`, licencia en `cmudict-LICENSE.txt`, se descarga la primera vez) más raíz + sufijo, palabras compuestas y reglas de ortografía para lo que no está (`english-phonemes.ts`). Las voces `en_US-ljspeech` y `en_US-norman` se entrenaron con el juego de fonemas británico (`dialect: 'en-gb'`) aunque suenan estadounidenses.

Hay cuatro motores de voz (`VoiceInfo.engine`): **Piper** (`voice-worker.ts`) y **Kokoro** (`kokoro-worker.ts`, tokens en `kokoro-tokens.ts`) corren en el navegador con los mismos fonemas; **Gemini** y **OpenAI** (`cloud-voices.ts`) usan la clave que la persona puso en el panel IA (`features/agent/llm-settings.ts`). `synthesizeSpeech()` elige el motor por el id de la voz (`kokoro:ef_dora`, `gemini:Kore`, `openai:onyx:en`). Toda voz generada pasa por `pauses.ts` (pausa según la puntuación, la misma que usan los subtítulos) y `voice-polish.ts` (recorte de silencio, EQ, compresión, -16 LUFS). La voz grabada (`core/capture/voice-recorder.ts`) pasa por RNNoise y el mismo procesamiento; grabar sobre un tramo de reel usa `retimeSpan()` (`model/timeline/retime.ts`) para estirar el tramo y mover lo que sigue.

En la interfaz en inglés, la voz por defecto es inglesa y el pedido a la IA indica el idioma del guion según la voz elegida. `SPEECH_E2E=1 npx playwright test speech -g "English voices"` comprueba con Whisper que se entienden.

### Rutas

| Página | Español | Inglés |
|---|---|---|
| Inicio | `/` | `/en/` |
| Estudio | `/studio/` | `/en/studio/` |
| Guía | `/ayuda/` | `/en/help/` |
| Privacidad | `/privacidad/` | `/en/privacy/` |

Las rutas están en `ROUTES` (`src/i18n/index.ts`). El layout agrega los enlaces `hreflang`, y el encabezado del sitio y del estudio tienen el selector ES/EN. Los proyectos y grabaciones se comparten entre idiomas porque viven en el mismo navegador y dominio.

## Pruebas

- `npm test`: Vitest, solo bajo `src/**`.
- `npm run test:e2e`: Playwright contra el sitio construido (`npm run build` antes). Con `E2E_BASE_URL=https://video.innext.cl` corre las mismas pruebas contra el sitio publicado, sin servidor local.
- `npm run tutorial`: vuelve a generar el tutorial en video de la IA (ver [DEMOS.md](DEMOS.md)).
- `npx astro check` y `npm run lint` antes de cada commit.
