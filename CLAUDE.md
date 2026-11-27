# Revit — notas para trabajar en el repo

App estática (GitHub Pages, sin build): un buscador de enlaces de descarga con Gemini. Busca siempre en Google (herramienta `google_search`) y, si la clave lo permite, abre las páginas (`url_context`) para sacar el enlace exacto. También responde preguntas comunes en el chat. Todo en español rioplatense (voseo) en la interfaz y la documentación.

## Reglas

- Sin dependencias de build ni CDN: HTML + módulos ES (`js/app.js`, `js/gemini.js`, `js/md.js`).
- La API key de Gemini vive solo en `localStorage` (`revit.settings`). Nunca agregar un servidor ni mandar la key a otro lado. Los chats van en `revit.chats`; los modelos con los que falló la búsqueda, en `revit.nosearch` (se olvidan a las 6 h).
- Cada vez que se cambie un archivo de la app: subir la versión de caché en `sw.js` (`revit-vN`) y `APP_VERSION` en `js/app.js`; si se agrega un archivo, sumarlo a la lista de `sw.js`.
- Propósito: el prompt de `systemPrompt()` en `js/app.js` da enlaces de descarga de cualquier tipo de archivo y de cualquier sitio (oficial primero, los demás marcados «no oficial», hasta 30 resultados) con un formato de lista fijo: siempre el enlace final directo al archivo, nunca acortadores ni páginas intermedias, sin software pirateado ni URLs inventadas. Si no lo encuentra en los sitios comunes, hace búsquedas dirigidas con `site:` en lugares públicos (Reddit, canales públicos de Telegram `t.me/s`, Archive.org, SourceForge, GitHub/GitLab, XDA, foros, YouTube, X, Facebook). Los mensajes que no son pedidos de descarga se responden como chat normal.
- Búsqueda: `send()` prueba en orden búsqueda + `url_context`, solo búsqueda y, por último, sin búsqueda con aviso (la clave gratuita no tiene todo en todos los modelos). Los modelos que no dejan leer páginas quedan en `revit.nosearch` como `url:<modelo>`. No quitar ese respaldo.
- Enlaces: `link()` en `js/md.js` muestra como botón los enlaces de descarga (texto con «descargar» o URL que termina en una extensión de archivo), con el sitio y una etiqueta: la extensión si es un archivo directo, «intermedio» si es un acortador (`SHORT_RE`) o «página» si no.
- Verificar y VirusTotal: cada enlace de descarga trae los botones «Verificar» y «VirusTotal» (`js/links.js`). `checkLink()` intenta leer la respuesta (HEAD y, si no, GET cortado apenas llegan los encabezados) para ver estado, tamaño y si es archivo o página; si el sitio no permite CORS, cae a `no-cors` y solo informa si el servidor responde. VirusTotal se abre con la URL codificada dos veces en `/gui/search/` y además se copia el enlace.
- Citas: `mergeGrounding` (`js/gemini.js`) junta las fuentes de todos los pedazos del stream; `withCitations` (`js/md.js`) ubica cada `segment.text` en la respuesta y agrega la marca. No usar `startIndex`/`endIndex`: cuentan bytes, no caracteres.
- Las sugerencias de búsqueda de Google (`searchEntryPoint.renderedContent`) se muestran tal cual, en un shadow root. Google exige mostrarlas cuando hay búsqueda.
- El markdown (`js/md.js`) escapa todo antes de dar formato: no meter HTML del modelo sin escapar.

## Probar

Servir la carpeta (`python3 -m http.server`) y abrirla con Playwright interceptando `generativelanguage.googleapis.com` con respuestas SSE simuladas: respuesta con `groundingMetadata` (fuentes, citas, consultas, sugerencias), un 400 con `url_context` que debe reintentar solo con búsqueda, un 429 con búsqueda que debe responder sin búsqueda y mostrar el aviso, un 400 de clave inválida, «Probar los modelos» en Ajustes, y los botones «Verificar» (archivo con CORS, página HTML, 404, servidor sin CORS, servidor caído) y «VirusTotal». Revisar también en 390 px de ancho.

## Commits

Commit y push a `main`.
