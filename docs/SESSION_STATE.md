# Estado de Sesion — Studio Recorder

Fecha: 2026-12-13

## Fase actual
- Roadmap por fases 0-5 completado en la rama `improvements/phase-0-1`.
- Despliegue: sitio estatico en https://video.innext.cl (Apache/cPanel). `npm run build:hosting` genera `hosting/` listo para subir.
- Grafo de memoria: `docs/PROJECT_MEMORY_GRAPH.md`.

## Entregado en esta ronda (2026-12)
- Fase 0: ESLint, Prettier, Vitest, CI, solo npm.
- Fase 1: grabacion con reloj en worker (no se congela en segundo plano), escritura en streaming a OPFS con respaldo IndexedDB, recuperacion de grabaciones interrumpidas, WebM con duracion, borradores separados del proyecto guardado, correcciones de historial, insercion y waveforms.
- Fase 2: pool de medios por archivo, archivos de proyecto `.srproj` (tar con project.json + medios), inspector y paneles laterales como componentes propios.
- Fase 3: motor de composicion compartido por preview y exportacion (`src/core/engine/composition.ts`) y exportador WebCodecs con mediabunny (`src/core/engine/exporter.ts`): MP4/WebM, 720p-4K, 24/30/60 fps, mas rapido que tiempo real. Respaldo en tiempo real con MediaRecorder + ffmpeg.wasm (carga diferida).
- Fase 4: keyframes con curvas, transiciones (incluida disolvencia cruzada), color y looks, velocidad 0.25x-4x, texto enriquecido con plantillas, subtitulos SRT/VTT.
- Fase 5: `.htaccess` para Apache, pagina 404, pruebas e2e con Playwright (`npm run test:e2e`), README y ayuda actualizados, aviso en pantallas angostas.

## Editor v2 (2026-12): nivel After Effects / DaVinci
- A+B: posicionamiento libre exacto al fotograma (timecode `hh:mm:ss:ff`, fps del proyecto), iman a todas las pistas, ripple opcional; superponer dos clips en la misma pista crea la transicion (maximo 50% del clip mas corto, nunca tres a la vez) con crossfade de audio equal-power. Historial con clips, pistas y marcadores.
- C: herramientas cuchilla/rodar/deslizar contenido/deslizar clip/mano, seleccion con rectangulo, marcadores, rango I/O (quitar, extraer, exportar solo el rango), J/K/L, playhead fuera de React.
- D: keyframes bezier y editor de curvas, presets de animacion, anclaje, recorte, mascaras animadas, desenfoque de movimiento, maquina de escribir.
- E: pila de efectos WebGL2 (croma, LUT .cube, curvas RGB, ruedas, nitidez, grano, glitch, pixelado) + sombra/resplandor/contorno en Canvas2D, modos de fusion y capas de ajuste.
- F: linea de volumen con keyframes, normalizar, curvas de fundido, EQ 3 bandas, compresor, pasa altos y ducking automatico, igual en preview y exportacion.
- G: ayuda (`/ayuda`) con funciones y atajos, README, e2e por bloque (9 pruebas) y `hosting/` regenerado.

## Seguimiento (2026-12-05)
- Parametros de efectos animables con keyframes (rombo por parametro); siguen al cortar, recortar y arrastrar keyframes en la timeline.
- Sin WebGL2 (o si se pierde el contexto) los efectos de pixel corren en CPU (`core/engine/effects-cpu.ts`); el contexto perdido se reintenta cada 3 s.
- Normalizar por sonoridad BS.1770 (-14/-16/-23 LUFS) o por pico, con techo de -1 dB; decodifica por partes con mediabunny. Verificado contra los casos de EBU Tech 3341.
- La exportacion mezcla cada segmento de audio con 0,5 s de pre-roll: compresor y filtros no se reinician.
- Ducking por pista (menu de volumen de la pista), guardado en el proyecto.
- El pool de medios se guarda con el proyecto y el .srproj (tambien los medios sin usar) y se reconstruye al abrir otro proyecto.
- Correcciones: seleccionar un clip nuevo ya no deja seleccionados los anteriores (Supr borraba ambos); el menu de volumen/paneo de pista se cierra con Esc o clic fuera; editor de curvas a ancho completo.

## Ayuda, sitio y SEO (2026-12-05)
- Tooltips propios en toda la app (`components/ui/TooltipLayer.tsx`, lee los `title`); cada control del estudio y del editor explica lo que hace. Secciones del inspector con descripcion y ayuda por slider/parametro de efecto.
- `?` o el boton de ayuda abre los atajos (estudio y editor), desde `features/shortcuts.ts`, la misma fuente que /ayuda y llms.txt.
- Portada nueva (hero, pasos, funciones, casos de uso, privacidad, FAQ), guia /ayuda completa (como funciona, cada herramienta, atajos, glosario, problemas), privacidad reescrita, 404 noindex.
- SEO/GEO: canonical, Open Graph con og-image.png, JSON-LD (WebSite, WebApplication, FAQPage, HowTo, BreadcrumbList, DefinedTermSet), robots.txt y llms.txt generados, sitemap sin 404, webmanifest e iconos PNG.

## Pendiente conocido
- La deteccion de voz del ducking es por nivel, no por contenido.
- Los efectos por CPU son mas lentos: el preview puede bajar de fps en 1080p con varios efectos.
- `StudioEditor.tsx` sigue siendo grande; la timeline ya esta en `components/editor/timeline/`.

## Estado funcional
- Sitio publico Astro en `/` con entrada a `/studio`.
- Studio React en `/studio` para grabar pantalla, camara y audio localmente.
- Editor multipista integrado con biblioteca local, importacion de medios, timeline, inspector, waveforms, export WebM/MP4 y proyectos en IndexedDB.

## Cambios recientes implementados
- Carga de medios mas intuitiva en editor: boton destacado, drop global de archivos y tarjetas de biblioteca mas claras.
- Reversa visual por clip de video/audio desde toolbar, efectos e inspector.
- Fondos de camara: real, difuso, corporativo y color solido.
- Permisos separados para camara o microfono, ademas del boton combinado.
- Nombre de grabacion consistente entre biblioteca, descarga y asset de editor.
- Guardado de proyecto existente sin duplicados automaticos.
- Copy publico actualizado para no describir el editor como futuro.
- Fix de carga en dev: se limpio `node_modules/.vite`, se agrego `dev:force`, `clean:vite`, dedupe de `react/react-dom` y `optimizeDeps.include` para `@dnd-kit` y `ffmpeg`.
- Editor en pantalla completa real: boton `Editor full` en top bar y atajo `F11` sobre el contenedor completo de la herramienta.
- Drag/drop de timeline mas preciso: calcula el offset real del puntero dentro del clip, busca el hueco mas cercano y muestra ghost con inicio/fin/duracion al soltar.
- Preview externo para segundo monitor: boton `Preview 2da pantalla` abre una ventana sincronizada que se puede mover a otro display y poner en pantalla completa.
- Reordenamiento tipo ripple: al mover o insertar clips en una pista, los clips siguientes se desplazan para abrir espacio automaticamente.
- Se agrego la direccion de producto para evolucionar hacia un NLE profesional elegante y minimalista.
- Seleccion multiple aditiva en timeline con Shift/Cmd/Ctrl y eliminacion multiple.
- Controles profesionales por pista: mute, solo y lock, persistidos en proyectos locales.
- Las pistas bloqueadas protegen clips contra drag, trim, insercion y eliminacion accidental.
- Seleccion por rango con `Shift` dentro de una misma pista.
- Movimiento y duplicacion de grupos de clips seleccionados.
- Snap configurable desde la toolbar y persistido en proyectos.
- Handle directo de rotacion en preview, safe areas y guias de alineacion central.
- Auto-save con debounce a un borrador recuperable en IndexedDB y estado visible en la biblioteca de proyectos.
- Refactor inicial: seleccion y seleccion por rango extraidas a `useEditorSelection`.
- Refactor inicial: calculos puros de timeline extraidos a `src/features/editor/timeline-utils.ts`.
- Refactor inicial: estado y refresh de proyectos extraidos a `useEditorProjects`.
- Refactor inicial: transacciones de historial, undo/redo y reset extraidos a `useEditorHistory`.
- Refactor inicial: playhead, loop de reproduccion, seek y play/pause extraidos a `useEditorPlayback`.
- Refactor inicial: guardado, carga y eliminacion manual de proyectos extraidos a `useEditorProjectStorage`.
- Prompt explicito para recuperar el borrador automatico cuando se abre el editor sin un asset activo.
- Presets de exportacion MP4: rapida, estandar y alta calidad.
- Cancelacion de exportacion durante la grabacion WebM base o conversion FFmpeg.
- Suite inicial Vitest con pruebas de utilidades del timeline.
- Mensajes toast accesibles con `role=status` y Canvas con etiqueta accesible.

## Riesgos conocidos
- Reversa: el video se invierte por seeking del media element; puede requerir hardening adicional para exportaciones largas o equipos lentos.
- Reversa: audio se silencia para evitar desincronizacion.
- Fondos de camara: no hay segmentacion real de persona; son escenarios visuales locales.
- MP4 local puede consumir mucha memoria/CPU.
- `StudioEditor.tsx` sigue siendo el principal punto de complejidad y debe refactorizarse antes de features grandes.
- Si aparece `504 Outdated Optimize Dep`, detener `astro dev` y correr `npm run clean:vite && npm run dev:force`.
- El preview externo depende de ventanas emergentes; si el navegador bloquea popups, hay que permitirlas para el sitio local.
- La cancelacion FFmpeg termina el worker y requiere una nueva carga para la siguiente exportacion.

## Siguiente orden recomendado
1. Limpiar borradores despues de un guardado manual confirmado y agregar import/export de proyectos.
2. Extraer la UI del timeline a componentes independientes.
3. Implementar miniaturas/posters reales de medios y proyectos.
4. Auditar responsive y accesibilidad en Chrome/Edge/Firefox.
5. Implementar transiciones, subtitulos, keyframes y presets de composicion.

## Protocolo de continuidad
- Cada fase debe actualizar `docs/PROJECT_MEMORY_GRAPH.md`, este archivo y `README.md` cuando cambien las capacidades o prioridades.

## Cierre de jornada
- Estado actualizado en `docs/PROJECT_MEMORY_GRAPH.md`.
- Proxima sesion: comenzar por el bloque `Tomorrow Resume` del grafo.

## Dispositivos, IA y analitica (2026-12-13)
- Dispositivos: `normalizeDevices` (capture-manager) oculta los placeholders sin permiso (antes salia "Camara 1" falsa y escondia el aviso de permisos), quita los alias "Predeterminado/Comunicaciones" de Chrome, marca camaras/microfonos virtuales (OBS, Teams, Zoom, BlackHole...) y los ordena al final, y lista las salidas de audio. El estudio detecta desconexiones (`devicechange` y track `ended`): libera el dispositivo y avisa, y si se desconecta el micro grabando la grabacion sigue. Estado de permisos en espanol y reactivo (`permissions.query` onchange).
- IA: `src/features/agent/` (schema, tools, bridge, prompt). 27 herramientas con JSON Schema sobre las mismas operaciones del modelo; cada edicion es un paso de deshacer (`flushSync`). Publicadas en `window.studioRecorder` (call/run/getState/tools) y en WebMCP `navigator.modelContext` si existe. Panel Proyectos > "Editar con IA" para chats: copia instrucciones + proyecto y ejecuta el JSON de respuesta. `get_frame` devuelve JPEG del fotograma; `find_silences` usa los peaks.
- Analitica: GTM-PDV9CBT7 + GA4 G-LGBM8WMVJ6 (en `src/site.ts`), solo en el host de produccion y solo tras aceptar el aviso (Consent Mode v2 basico, publicidad siempre denegada). Preferencias en el pie y en /privacidad#analitica. Forzar en local: `localStorage.setItem('sr-analytics-force','1')`.
- Pruebas: 152 unitarias, 17 e2e (nuevas: API de IA + panel de script + export, desconexion de camara, consentimiento de analitica).
- Salida de audio del editor seleccionable (`AudioOutputSelect`, `AudioContext.setSinkId`, Chrome/Edge), recordada en localStorage y con vuelta a la del sistema al desconectarse.
- Limites: WebMCP es experimental; en Firefox/Safari no se puede elegir la salida de audio.
- Pruebas: 152 unitarias, 18 e2e.
