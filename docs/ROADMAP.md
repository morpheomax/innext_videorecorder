# Roadmap

Criterio que se mantiene: **gratis para quien usa la herramienta**. Todo corre en el navegador, sin backend; lo que tenga costo (API de Claude u OpenAI) es opcional y lo paga el usuario con su propia key.

## Hecho (2026-12)

- Motor de motion graphics propio (canvas): plantillas, escenas con formas, texto y contadores, texto cinético por letra, palabra o línea.
- Estructura de reel y zonas seguras de Reels/TikTok; formato 4:5.
- Subtítulos automáticos con Whisper local (Transformers.js) y edición por texto (cortar palabras, quitar muletillas).
- Panel de IA: chat gratis (copiar y pegar con revisión de pasos) o API key propia (Claude u OpenAI); "señalar y pedir" (clip, rango o zona del cuadro).
- Congelar cuadro y zoom automático en grabaciones de pantalla (por actividad de la imagen).
- Videos de ejemplo por formato y uno 100% animado, con voz neuronal (Piper).
- Short de historia guiado (`get_story_guide`) y estilos de escena (caricatura, 8-bit, noir).
- Voz desde texto en el navegador (Piper + fonemas en español propios, sin GPL), herramienta `add_voiceover`.
- Prototipo de escenas 3D animadas (three.js, carga bajo demanda): mundo estilo caricatura, personajes 2D con expresiones, cámara con tomas, cortes y destellos; herramientas `add_story_scene` y `update_story_scene`.
- Reducción de ruido de voz en el navegador (RNNoise wasm, `@shiguredo/rnnoise-wasm`, Apache-2.0), herramienta `denoise_voice`.
- Reel desde texto: la IA del usuario escribe el guion y por cada parte el editor genera voz, busca video de archivo (Wikimedia Commons y NASA sin cuenta; Pixabay o Pexels con la key gratuita del usuario; Pexels pausó las keys nuevas a fines de 2026), lo recorta y agrega el titular; créditos automáticos. Herramientas `search_stock_video`, `add_stock_video`, `add_reel_beat`, `get_credits`.
- Capa de ajuste para la IA (`add_adjustment_layer`) y demos con acabado de motion design (historia 3D y reel desde texto incluidos).
- Exportar la timeline a FCPXML 1.10 (todas las pistas) y EDL CMX 3600 (pista principal), con descarga opcional de los medios; herramienta `export_timeline`.
- Scopes de color (forma de onda, vectorscopio, histograma RGB) con aviso de blancos quemados y negros aplastados.
- Más voces: Argentina (mujer), España (mujer y hombre) con pronunciación castellana (θ, ʎ) en el conversor propio; selector en el panel y argumento `voice`.
- 21 estilos de video (collage, futurista, neón, retro VHS, vaporwave, editorial, cómic, documental, 8-bit, etc.): paleta, tipografía, animaciones, transiciones, subtítulos, fondo animado y acabado; galería en el panel Motion, selector en Reel desde texto, herramientas `list_video_styles` y `apply_video_style`.
- Stickers animados: los 881 emoji animados de Noto (Google, CC BY 4.0, crédito automático) y animaciones Lottie importadas (.json), como elementos de motion; lottie-web (MIT, build liviano sin expresiones) cargado bajo demanda. Herramientas `find_stickers` y `add_sticker`.
- Proxies de vista previa: los videos 4K, 1440p y 1080p de más de 40 fps reciben una copia 720p hecha en el navegador (mediabunny, keyframe cada 0,5 s para buscar rápido), guardada junto al medio; la exportación usa el original. Botón Proxy en la vista previa y herramienta `set_proxies`.
- Varias secuencias por proyecto (pestañas sobre la timeline): duplicar la abierta en el mismo formato o en otro (9:16, 1:1, 4:5, 16:9) o empezar una vacía; cada una con su formato e historial de deshacer; se guardan con el proyecto y en el .srproj. Herramientas `list_sequences`, `create_sequence`, `open_sequence`, `rename_sequence`, `delete_sequence`.
- Videos de archivo sin Pexels: Pexels pausó las keys nuevas, así que se suman Pixabay (key gratuita del usuario, búsquedas guardadas 24 h como piden sus términos) y la biblioteca de la NASA (sin key).
- Gemini como tercer proveedor de IA con API key (Google AI Studio, con nivel gratuito); el modo copiar y pegar abre Claude, Gemini o ChatGPT, a elección del usuario.
- Escenas ilustradas para videos explicativos (como los shorts hechos con IA): elemento `icon` con 150 iconos de Lucide (ISC) y plantillas icon-hero, icon-cards, chat, checklist, flow y versus; los tramos de Reel desde texto pueden usar una escena en vez de video de stock (`add_reel_beat` con `scene`), opción «Imagen» en el panel y subtítulos arriba (`auto_captions` con `position`).
- Palabras clave resaltadas en subtítulos y textos: una caja de color que se anima con la palabra (`keywords` en el texto animado, `auto_captions` con `keywords`/`autoKeywords`, herramienta `highlight_keywords`, casilla en Subtítulos automáticos y campo en Texto animado); toma el acento del estilo de video.

- Efectos de sonido sintetizados en el navegador (9 sonidos, sin licencias): panel en Audio, `add_sfx` y `auto_sfx` (whoosh en cortes, pops en íconos, tecleo en chats, campana en la llamada a la acción).
- Presentador en caricatura: elemento `character` (habla, señala, saluda, piensa, celebra) y plantilla de escena `presenter`.
- Portada (JPG 1080 sin subtítulos, con título) y texto para publicar en YouTube Shorts, TikTok e Instagram: `export_cover`, `export_post_copy` y botón en Exportar.
- Panel IA en dos pestañas: «Crear un video» (4 pasos numerados y un solo botón «Crear el video», en una secuencia nueva) y «Editar este video». Verificado de punta a punta pegando respuestas de chat (escenas animadas, videos reales y mixto).
- Respuesta de la IA revisada antes de ejecutar: todos los pasos contra el JSON Schema de cada herramienta, con «Corregir automáticamente» (claves un nivel más abajo, mayúsculas, números fuera de rango, escapes de Markdown) y «Copiar errores para el chat»; la timeline no se toca mientras haya errores, y una ejecución que falla a medias se deshace con un clic. El pedido de reel envía solo las 10 herramientas que usa (de ~73 KB a ~16 KB).
- Opción «Historia» en «Crear un video»: el usuario escribe su historia y la IA la cuenta con escenas 3D (personajes, cámara, expresiones) usando `add_reel_beat` con `story`, cuyos tiempos van en fracciones del tramo y el editor los ajusta a la voz. No hay que dibujar ni grabar nada.
- Tutorial en video de 1 minuto (`npm run tutorial`), hecho con el propio editor, en la página de inicio y la guía.

- Interfaz en inglés: sitio en `/en/` (inicio, estudio, guía y privacidad) con hreflang y selector ES/EN; toda la app traducida con `t()` y `src/i18n/en.ts`, y un test que exige traducción para cada texto.
- Estructura: `StudioEditor.tsx` bajó de 5.700 a unas 2.800 líneas, con 14 controladores en `components/editor/controller/`; paneles, inspector, diálogos y barra en subcarpetas; el modelo del editor en `timeline/`, `motion/`, `audio/`, `captions/` y `look/`. Convenciones en `docs/ARCHITECTURE.md`.

- Voces en inglés: 4 voces Piper sin crédito obligatorio (joe CC0; ljspeech, norman y cori de dominio público) con un fonetizador propio sobre el CMU Pronouncing Dictionary; Whisper entiende las frases de prueba completas.
- Barra lateral del editor en su propio componente (`EditorSidebar.tsx`); `StudioEditor.tsx` queda en unas 2.500 líneas.
- Narración natural: pausas según la puntuación, ambiente de sala, procesamiento de voz (EQ, compresión, -16 LUFS con limitador) y velocidad 1,0 por defecto; voces Kokoro locales (Apache-2.0, 3 en español y 4 en inglés, sin espeak) que Whisper entiende mejor que Piper; voces de Gemini y OpenAI con la clave del usuario y tono; «Grabar mi voz» con teleprompter y limpieza de ruido, también tramo por tramo sobre un reel (el video se ajusta a lo que dure cada grabación).
- Zonas seguras de verdad: área útil única (`safeArea`), subtítulos anclados por su borde (arriba cuelgan bajo la fila de la cuenta, abajo se apoyan sobre la descripción, al medio quedan a la izquierda de los botones), plantillas que se ajustan solas al área libre y revisión automática `check_layout` que corre al terminar un guion de la IA y corrige textos en zonas o subtítulos que tapan un gráfico. Degradados en las formas de motion; el estilo documental en vertical deja las franjas de cine.
- Prototipo del estudio 3D explicativo (`add_explainer_scene`): diorama isométrico de una sala de servidores con materiales realistas, luz de estudio con reflejos, sombras suaves, brillo y partículas (humo, fuego, descarga de agente que llena la sala, alarma con estrobo). La IA dirige con planos (`establish`, `wide`, `detail`, `orbit`, `top`) y eventos sobre objetos con nombre, sin coordenadas.

- Estudio 3D completo: 8 mundos con objetos con nombre (data center, oficina, fábrica, laboratorio, casa, tienda, ciudad y un escenario neutro que muestra solo los objetos que se nombran), personas procedurales con oficio (caminan, señalan, saludan, hablan y celebran), etiquetas con línea guía dentro del área segura y eventos nuevos (chispas, flujo por tuberías, aparecer y crecer). La IA lo usa con `add_reel_beat` + `explainer` (tiempos en fracciones del tramo, la cámara sigue de un tramo al siguiente) y la receta `get_story_guide` kind «explainer»; «3D estudio» es la opción por defecto en «Crear un video».
- Rediseño 2D premium de las escenas ilustradas: luz de acento detrás de cada escena, tarjetas iluminadas, íconos duotono en blanco sobre degradado, entrada con resorte, empuje lento de cámara, presentador ilustrado (vector propio, sin licencias) y cinco plantillas nuevas: dato grande, línea de tiempo, cita, pantalla dividida y diagrama. `check_layout` avisa si una plantilla se repite 3 veces seguidas.
- Demos de referencia en la portada: explicativo 3D de estudio y explicativo 2D premium.
- Plantilla de mapa (pines que caen sobre cada lugar, ruta que los une y etiquetas que no se tocan) y personas 3D más variadas: seis peinados, barba, lentes, polera, polerón o suéter, corbata en oficina y audífonos con micrófono en técnicos; corregido que todas salieran con la misma polera.

## Siguiente

Otras funciones del editor (por definir con Maximiliano). Del plan de calidad solo queda una opción: modelos glTF CC0 si hiciera falta más detalle que el de las figuras procedurales.

Otras ideas: más idiomas de voz con el mismo enfoque (diccionario + reglas), y separar la timeline del editor cuando su estado se agrupe en un hook (hoy necesitaría más de 110 props).

## Descartado

- Remotion (licencia de pago para empresas de más de 3 personas) y GSAP (su licencia restringe constructores visuales que compiten).
- Backend propio que haga de proxy a la IA (costo por uso para nosotros).
