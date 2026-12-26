# Videos de ejemplo

Los videos de `public/demos/` (los que se ven en la sección **Ejemplos** de la página de inicio) se generan con el propio editor: `tests/e2e/demos.spec.ts` abre el estudio, importa una voz, transcribe con Whisper local, arma los gráficos con las herramientas del agente y exporta a MP4 720p.

| Archivo | Formato | Qué muestra |
|---|---|---|
| `demo-motion` | 16:9 | Video 100% animado: escenas, texto cinético, contadores y transiciones sincronizadas con la voz. |
| `demo-9x16` | 9:16 | Reel: gancho, subtítulos karaoke, contador, barra de progreso y llamada a la acción. |
| `demo-16x9` | 16:9 | Título, pasos animados y subtítulos clásicos. |
| `demo-1x1` | 1:1 | Feed: gancho, subtítulos palabra por palabra, contador y llamada a la acción. |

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

Si Chromium de Playwright no está instalado, usa tu Chrome: `PW_CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`.

Revisa la transcripción que imprime cada demo: si Whisper entiende mal una palabra, aparece mal en los subtítulos; cambia la frase en `demos.spec.ts` por otra más clara.
