# Revit

Buscador de **enlaces de descarga** con Gemini: escribí qué querés descargar (programa, app, driver, archivo) y Revit lo busca en Google y te da hasta 10 enlaces de cualquier sitio, primero el oficial y marcando los que no lo son. Funciona en el navegador, sin servidor, y se puede instalar en el celular como app.

**Abrir:** https://fra801.github.io/Revit/

## Cómo usarla

1. Conseguí una API key gratis en [Google AI Studio](https://aistudio.google.com/apikey).
2. Abrí la app, pegá la key en **Ajustes** y tocá **Guardar**.
3. En Ajustes, tocá **Probar los modelos**: te dice con cuáles tu clave puede buscar en Google («busca ✓») y con cuáles solo chatea. Elegí uno que busque.
4. Escribí qué querés descargar. Revit solo busca enlaces de descarga: no responde otras preguntas ni da software pirateado.

## Sobre la clave gratuita

Google no habilita la búsqueda en Google en todos los modelos con la clave gratuita. Si tu clave no puede buscar, Revit da los enlaces oficiales que conoce y te avisa que no están verificados. Si activás la facturación en AI Studio, Google da 5.000 búsquedas gratis por mes con los modelos Gemini 3 y la búsqueda anda sin cambiar nada.

## Privacidad

La key y los chats se guardan solo en tu dispositivo (`localStorage`). Los mensajes viajan únicamente a la API de Google.
