// Herramientas para los enlaces de descarga: comprobar que funcionen y revisarlos en VirusTotal.

const FILE_TYPES = /^(application\/(octet-stream|x-msdownload|x-msdos-program|x-msi|x-ms-installer|vnd\.android\.package-archive|zip|x-zip-compressed|x-7z-compressed|x-rar|vnd\.rar|x-rar-compressed|gzip|x-gzip|x-tar|x-xz|x-bzip2|x-apple-diskimage|x-iso9660-image|pdf|epub\+zip|java-archive|x-debian-package|x-redhat-package-manager|x-executable|vnd\.|msword)|audio\/|video\/|image\/|font\/)/i;

function size(n) {
  if (!n || isNaN(n)) return "";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)) + " " + u[i];
}

function fileName(res, url) {
  const cd = res.headers.get("content-disposition") || "";
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
  try { return decodeURIComponent(new URL(res.url || url).pathname.split("/").pop()); } catch { return ""; }
}

async function withTimeout(p, ms, ctrl) {
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await p; } finally { clearTimeout(t); }
}

/**
 * Comprueba un enlace desde el navegador.
 * Devuelve { state: "ok" | "page" | "maybe" | "bad" | "unknown", text, detail }.
 * - Si el servidor deja leer la respuesta (CORS), se ve el estado, el tamaño y si es un archivo.
 * - Si no deja, solo se sabe si el servidor responde o no.
 */
export async function checkLink(url) {
  let u;
  try { u = new URL(url); } catch { return { state: "bad", text: "Enlace inválido" }; }
  if (u.protocol === "http:" && location.protocol === "https:") {
    return { state: "unknown", text: "No se puede comprobar (http)", detail: "El enlace no es seguro (http): el navegador no deja comprobarlo desde acá." };
  }

  // 1) Lectura completa: solo funciona si el servidor permite CORS.
  for (const method of ["HEAD", "GET"]) {
    const ctrl = new AbortController();
    try {
      const res = await withTimeout(fetch(url, { method, signal: ctrl.signal, redirect: "follow", cache: "no-store" }), 12000, ctrl);
      ctrl.abort(); // con GET no se baja el archivo: se corta apenas llegan los encabezados
      if (method === "HEAD" && (res.status === 405 || res.status === 501)) continue;
      if (res.status === 404 || res.status === 410) return { state: "bad", text: `No existe (${res.status})` };
      if (res.status === 401 || res.status === 403) return { state: "maybe", text: `Acceso denegado (${res.status})`, detail: "El servidor pide permiso o bloquea las comprobaciones: puede que igual baje desde el navegador." };
      if (res.status >= 400) return { state: "bad", text: `Error del servidor (${res.status})` };
      const type = (res.headers.get("content-type") || "").split(";")[0].trim();
      const len = +res.headers.get("content-length");
      const name = fileName(res, url);
      const isFile = FILE_TYPES.test(type) || /attachment/i.test(res.headers.get("content-disposition") || "");
      if (!isFile && /text\/html/i.test(type)) {
        return { state: "page", text: "Funciona, pero es una página", detail: "Abre una página web, no un archivo: el archivo se baja desde ahí." };
      }
      return { state: "ok", text: ["Funciona", size(len), name && name.length < 60 ? name : ""].filter(Boolean).join(" · "), detail: type };
    } catch {
      break; // CORS, red o tiempo agotado: se prueba de la otra forma
    }
  }

  // 2) Sin CORS: no se ve la respuesta, pero sí si el servidor contesta.
  const ctrl = new AbortController();
  try {
    await withTimeout(fetch(url, { method: "HEAD", mode: "no-cors", signal: ctrl.signal, cache: "no-store" }), 12000, ctrl);
    return { state: "maybe", text: "El servidor responde", detail: "El sitio no deja ver el tamaño ni si el archivo existe; el servidor está en línea." };
  } catch {
    if (ctrl.signal.aborted) return { state: "bad", text: "No responde (tardó demasiado)" };
    return { state: "bad", text: "No responde", detail: "No se pudo conectar con el servidor: el enlace puede estar caído o el sitio no existe." };
  }
}

/** Página de VirusTotal para revisar el enlace (la búsqueda de VirusTotal lleva la URL codificada dos veces). */
export function virusTotalUrl(url) {
  return "https://www.virustotal.com/gui/search/" + encodeURIComponent(encodeURIComponent(url));
}
