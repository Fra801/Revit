// Cliente de la API de Gemini que corre directamente en el navegador.
// La API key se guarda solo en este dispositivo (localStorage) y viaja únicamente a Google.

const API = "https://generativelanguage.googleapis.com/v1beta";

export const MODELS = [
  ["gemini-flash-latest", "Gemini Flash (último)"],
  ["gemini-flash-lite-latest", "Gemini Flash-Lite (último)"],
  ["gemini-2.5-flash", "Gemini 2.5 Flash"],
  ["gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite"],
  ["gemini-pro-latest", "Gemini Pro (último)"],
];

export class GeminiError extends Error {
  constructor(message, { code = 0, kind = "other", retryAfterMs = 0 } = {}) {
    super(message);
    this.code = code;
    this.kind = kind; // "overloaded" | "quota" | "auth" | "notfound" | "badrequest" | "blocked" | "aborted" | "other"
    this.retryAfterMs = retryAfterMs;
  }
  /** ¿El error parece venir de la búsqueda en Google (no habilitada o sin cupo para esta clave)? */
  get aboutSearch() {
    return /ground|google_search|search/i.test(this.message);
  }
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); rej(new GeminiError("Cancelado", { kind: "aborted" })); }, { once: true });
});

function retryDelay(data) {
  for (const d of data?.error?.details || []) {
    if (d["@type"]?.includes("RetryInfo") && d.retryDelay) {
      const s = parseFloat(d.retryDelay);
      if (!isNaN(s)) return s * 1000;
    }
  }
  return 0;
}

function classify(code, data) {
  const msg = data?.error?.message || `HTTP ${code}`;
  const status = data?.error?.status || "";
  if (code === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg + status)) {
    return new GeminiError(msg, { code, kind: "quota", retryAfterMs: retryDelay(data) });
  }
  if ([500, 502, 503, 504].includes(code) || /overloaded|high demand|unavailable|try again later/i.test(msg)) {
    return new GeminiError(msg, { code, kind: "overloaded", retryAfterMs: retryDelay(data) });
  }
  if (code === 401 || code === 403 || /API key/i.test(msg)) return new GeminiError(msg, { code, kind: "auth" });
  if (code === 404) return new GeminiError(msg, { code, kind: "notfound" });
  if (code === 400) return new GeminiError(msg, { code, kind: "badrequest" });
  return new GeminiError(msg, { code });
}

/**
 * Junta los metadatos de búsqueda de todos los pedazos del stream en una sola lista de fuentes.
 * Cada pedazo puede traer su propia lista de groundingChunks; los índices de sus groundingSupports
 * se pasan a la lista global (sin repetir fuentes).
 */
function mergeGrounding(acc, gm) {
  if (!gm) return;
  const map = [];
  for (const ch of gm.groundingChunks || []) {
    const w = ch.web || ch.retrievedContext || {};
    if (!w.uri) { map.push(-1); continue; }
    let i = acc.sources.findIndex(s => s.uri === w.uri);
    if (i < 0) { acc.sources.push({ uri: w.uri, title: w.title || w.domain || hostOf(w.uri) }); i = acc.sources.length - 1; }
    map.push(i);
  }
  for (const sp of gm.groundingSupports || []) {
    const idx = (sp.groundingChunkIndices || []).map(k => map[k]).filter(k => k >= 0);
    if (sp.segment?.text && idx.length) acc.supports.push({ text: sp.segment.text, idx });
  }
  for (const q of gm.webSearchQueries || []) if (q && !acc.queries.includes(q)) acc.queries.push(q);
  if (gm.searchEntryPoint?.renderedContent) acc.suggest = gm.searchEntryPoint.renderedContent;
}

export function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
}

/**
 * Manda la conversación y va devolviendo el texto a medida que llega (onText).
 * Devuelve { text, sources, supports, queries, suggest, finish }.
 */
export async function chatStream({ key, model, contents, system, search, readPages, signal, onText }) {
  const body = {
    contents,
    systemInstruction: { parts: [{ text: system }] },
    generationConfig: { temperature: 1 },
  };
  // google_search busca; url_context deja que el modelo abra las páginas para sacar el enlace real de descarga.
  if (search) body.tools = readPages ? [{ google_search: {} }, { url_context: {} }] : [{ google_search: {} }];

  let resp;
  try {
    resp = await fetch(`${API}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw new GeminiError("Cancelado", { kind: "aborted" });
    throw new GeminiError("Sin conexión con Gemini (" + e.message + ")", { kind: "overloaded" });
  }
  if (!resp.ok) {
    const t = await resp.text();
    let data = null;
    try { data = JSON.parse(t); } catch { /* no JSON */ }
    if (Array.isArray(data)) data = data[0];
    throw classify(resp.status, data);
  }

  const acc = { text: "", sources: [], supports: [], queries: [], suggest: "", finish: "" };
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const handle = (json) => {
    let d;
    try { d = JSON.parse(json); } catch { return; }
    if (d.error) throw classify(d.error.code || 500, d);
    if (d.promptFeedback?.blockReason) throw new GeminiError("Gemini bloqueó el mensaje (" + d.promptFeedback.blockReason + ")", { kind: "blocked" });
    const c = d.candidates?.[0];
    if (!c) return;
    for (const p of c.content?.parts || []) {
      if (p.text && !p.thought) { acc.text += p.text; onText?.(acc.text); }
    }
    mergeGrounding(acc, c.groundingMetadata);
    if (c.finishReason) acc.finish = c.finishReason;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
        const ev = buf.slice(0, i);
        buf = buf.slice(i).replace(/^\r?\n\r?\n/, "");
        const data = ev.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("");
        if (data) handle(data);
      }
    }
    const rest = buf.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("");
    if (rest) handle(rest);
  } catch (e) {
    if (signal?.aborted) { acc.finish = "ABORTED"; return acc; }
    throw e instanceof GeminiError ? e : new GeminiError("Se cortó la respuesta (" + e.message + ")", { kind: "overloaded" });
  }
  if (!acc.text && /SAFETY|PROHIBITED|BLOCKLIST|RECITATION/.test(acc.finish)) {
    throw new GeminiError("Gemini no quiso responder esto (" + acc.finish + ")", { kind: "blocked" });
  }
  return acc;
}

/** Igual que chatStream, pero reintenta si Gemini está saturado (503 y parecidos). */
export async function chatWithRetry(opts) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await chatStream(opts);
    } catch (e) {
      if (e.kind !== "overloaded" || attempt >= 3 || opts.signal?.aborted) throw e;
      opts.onWait?.(attempt);
      await sleep(e.retryAfterMs ? Math.min(e.retryAfterMs + 500, 20000) : 1500 * attempt, opts.signal);
    }
  }
}

/** Prueba rápida: ¿la clave anda con este modelo, y con búsqueda? */
export async function probe(key, model) {
  const contents = [{ role: "user", parts: [{ text: "¿Qué día es hoy? Respondé solo la fecha." }] }];
  const system = "Respondé en una línea.";
  const out = { model, chat: false, search: false, note: "" };
  try {
    const r = await chatStream({ key, model, contents, system, search: true });
    out.chat = true;
    out.search = r.queries.length > 0 || r.sources.length > 0 || !!r.suggest;
    if (!out.search) out.note = "respondió sin buscar";
    return out;
  } catch (e) {
    out.note = e.message;
    if (e.kind === "auth") { out.auth = true; return out; }
    if (e.kind === "notfound") return out;
  }
  try {
    await chatStream({ key, model, contents, system, search: false });
    out.chat = true;
  } catch (e) {
    out.note = e.message;
    if (e.kind === "auth") out.auth = true;
  }
  return out;
}
