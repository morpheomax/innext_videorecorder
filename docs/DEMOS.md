# Videos de ejemplo

Los videos de `public/demos/` (los que se ven en la sección **Ejemplos** de la página de inicio) se generan con el propio editor: `tests/e2e/demos.spec.ts` abre el estudio, importa una voz, transcribe con Whisper local, arma los gráficos con las herramientas del agente y exporta a MP4 720p.

| Archivo | Formato | Qué muestra |
|---|---|---|
| `demo-motion` | 16:9 | Video 100% animado: escenas, texto cinético, contadores y transiciones sincronizadas con la voz. |
| `demo-9x16` | 9:16 | Reel: gancho, subtítulos karaoke, contador, barra de progreso y llamada a la acción. |
| `demo-16x9` | 16:9 | Título, pasos animados y subtítulos clásicos. |
| `demo-1x1` | 1:1 | Feed: gancho, subtítulos palabra por palabra, contador y llamada a la acción. |
| `demo-story` | 9:16 | Historia animada en 3D (`add_story_scene`): mundo, personajes, cámara con cortes y destellos, voz y subtítulos. |
| `demo-reel` | 9:16 | Reel solo con texto (`add_reel_beat`): voz Piper en el navegador, video de archivo de Wikimedia Commons recortado a cada frase, titulares y subtítulos. Necesita internet; los créditos quedan en `demo-reel.credits.json` y se muestran en la página de inicio. |
| `demo-tutorial-ia` | 16:9 | Tutorial de 1 minuto de **Crear un video con IA** (`tests/e2e/tutorial.spec.ts`): capturas del editor real paso a paso, con acercamientos de cámara (keyframes de escala y posición), marcos que resaltan cada control, clics animados, tarjetas «Paso N», voz Piper en el navegador, subtítulos desde el guion, efectos de sonido y, al final, el video que crea la IA. Se muestra en la página de inicio y en la guía (solo en español, porque la narración es en español). |

Todos llevan el acabado de un editor de motion: fondo con cuadrícula que se dibuja, empuje lento de cámara en cada escena (keyframes de escala), resplandor en los titulares, golpes de glitch en los cortes y una capa de ajuste final con viñeta y contraste (`add_adjustment_layer`). No llevan grano de película porque multiplica el peso del MP4.

## Voz natural (Piper, gratis y sin conexión)

Se usa [Piper](https://github.com/OHF-Voice/piper1-gpl) con la voz `es_MX-claude-high` (licencia Apache-2.0). Sin Piper, el script usa la voz `say` de macOS, que suena robótica.

```bash
python3 -m venv ~/.piper && ~/.piper/bin/pip install piper-tts
mkdir -p ~/.piper/voices && cd ~/.piper/voices
for f in es_MX-claude-high.onnx es_MX-claude-high.onnx.json; do
  curl -LO "https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/claude/high/$f"
done
```

## Generar

```bash
npm run build
PIPER_BIN=~/.piper/bin/piper PIPER_MODEL=~/.piper/voices/es_MX-claude-high.onnx npm run demos
# solo uno: ... npm run demos -- -g demo-motion
```

## Tutorial de IA

```bash
npm run build
npm run tutorial
```

Primero captura el flujo en el editor: escribe la idea, elige el aspecto, pega la respuesta de ejemplo de `tests/e2e/fixtures/tutorial-answer.json` (una respuesta como la que da un chat para «Map en JavaScript»), crea el video y lo exporta. Después arma el tutorial con esas capturas y lo exporta en 1080p a `public/demos/demo-tutorial-ia.mp4`.

- `TUTORIAL_REUSE=1`: vuelve a armar el video con las capturas ya hechas (en `test-results/tutorial-shots`, o en `TUTORIAL_SHOTS`).
- `TUTORIAL_CHECKS=14 TUTORIAL_NO_EXPORT=1`: guarda 14 cuadros para revisar y no exporta.
- Los nombres de las IAs se escriben en el guion como se pronuncian («Clod», «Yémini», «Chat yi pi tí»); los subtítulos los muestran bien escritos (campo `show`).

Si Chromium de Playwright no está instalado, usa tu Chrome: `PW_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`.

Revisa la transcripción que imprime cada demo: si Whisper entiende mal una palabra, aparece mal en los subtítulos; cambia la frase en `demos.spec.ts` por otra más clara.
