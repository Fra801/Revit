# Revit — notas para trabajar en el repo

App estática (GitHub Pages, sin build): un chat con Gemini que busca en Google (herramienta `google_search` de la API) y muestra las fuentes. Todo en español rioplatense (voseo) en la interfaz y la documentación.

## Reglas

- Sin dependencias de build ni CDN: HTML + módulos ES (`js/app.js`, `js/gemini.js`, `js/md.js`).
- La API key de Gemini vive solo en `localStorage` (`revit.settings`). Nunca agregar un servidor ni mandar la key a otro lado. Los chats van en `revit.chats`; los modelos con los que falló la búsqueda, en `revit.nosearch` (se olvidan a las 6 h).
- Cada vez que se cambie un archivo de la app: subir la versión de caché en `sw.js` (`revit-vN`) y `APP_VERSION` en `js/app.js`; si se agrega un archivo, sumarlo a la lista de `sw.js`.
- Búsqueda: si el pedido con `google_search` falla (la clave gratuita no la tiene en todos los modelos), `send()` en `js/app.js` responde igual sin búsqueda y deja un aviso en el mensaje. No quitar ese respaldo.
- Citas: `mergeGrounding` (`js/gemini.js`) junta las fuentes de todos los pedazos del stream; `withCitations` (`js/md.js`) ubica cada `segment.text` en la respuesta y agrega la marca. No usar `startIndex`/`endIndex`: cuentan bytes, no caracteres.
- Las sugerencias de búsqueda de Google (`searchEntryPoint.renderedContent`) se muestran tal cual, en un shadow root. Google exige mostrarlas cuando hay búsqueda.
- El markdown (`js/md.js`) escapa todo antes de dar formato: no meter HTML del modelo sin escapar.

## Probar

Servir la carpeta (`python3 -m http.server`) y abrirla con Playwright interceptando `generativelanguage.googleapis.com` con respuestas SSE simuladas: respuesta con `groundingMetadata` (fuentes, citas, consultas, sugerencias), un 429 con búsqueda que debe responder sin búsqueda y mostrar el aviso, un 400 de clave inválida, y «Probar los modelos» en Ajustes. Revisar también en 390 px de ancho.

## Commits

Commit y push a `main`.
