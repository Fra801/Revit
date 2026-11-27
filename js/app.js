// Revit: chat con Gemini que busca en Google y muestra las fuentes.
import { MODELS, chatWithRetry, probe, hostOf } from "./gemini.js";
import { md, withCitations, esc } from "./md.js";
import { checkLink, virusTotalUrl } from "./links.js";

export const APP_VERSION = "7";

const $ = s => document.querySelector(s);
const SKEY = "revit.settings", CKEY = "revit.chats", NKEY = "revit.nosearch";
const MAX_CHATS = 60, MAX_TURNS = 24, NOSEARCH_TTL = 6 * 3600e3;

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch { return false; }
};

const S = Object.assign({ key: "", model: MODELS[0][0] }, load(SKEY, {}));
delete S.search;
let chats = load(CKEY, []);
const noSearch = load(NKEY, {}); // modelo → fecha en que falló la búsqueda
let cur = null;      // chat abierto
let busy = null;     // AbortController del pedido en curso

const ICON = {
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 5v6h-6"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
};

/* ---------------- guardado ---------------- */

function persist() {
  chats.sort((a, b) => b.updated - a.updated);
  chats = chats.slice(0, MAX_CHATS);
  // Si no entra en el almacenamiento, se sacan las sugerencias de búsqueda y después los chats más viejos.
  while (!save(CKEY, chats)) {
    const withSuggest = chats.flatMap(c => c.messages).filter(m => m.suggest);
    if (withSuggest.length) { withSuggest.forEach(m => delete m.suggest); continue; }
    if (chats.length <= 1) break;
    chats.pop();
  }
}

const searchBlocked = m => !!noSearch[m] && Date.now() - noSearch[m] < NOSEARCH_TTL;

/* ---------------- encabezado y ajustes ---------------- */

function modelName(id) {
  return (MODELS.find(m => m[0] === id) || [id, id])[1];
}

function refreshTop() {
  $("#keyDot").classList.toggle("ok", !!S.key);
  $("#modelLabel").textContent = S.key ? modelName(S.model) : "Cargar API key";
  $("#nokey").hidden = !!S.key;
}

function fillModels() {
  const sel = $("#modelSel");
  sel.innerHTML = MODELS.map(([id, n]) => `<option value="${id}">${n}</option>`).join("") + '<option value="__custom">Otro…</option>';
  const known = MODELS.some(m => m[0] === S.model);
  sel.value = known ? S.model : "__custom";
  $("#modelCustom").hidden = known;
  $("#modelCustom").value = known ? "" : S.model;
}

function openSettings() {
  $("#keyIn").value = S.key;
  fillModels();
  $("#settings").showModal();
  if (!S.key) $("#keyIn").focus();
}

$("#setBtn").onclick = openSettings;
$("#nokeyBtn").onclick = openSettings;
$("#keyShow").onclick = () => { const i = $("#keyIn"); i.type = i.type === "password" ? "text" : "password"; };
$("#modelSel").onchange = e => { $("#modelCustom").hidden = e.target.value !== "__custom"; if (!$("#modelCustom").hidden) $("#modelCustom").focus(); };

function readSettingsForm() {
  const sel = $("#modelSel").value;
  return {
    key: $("#keyIn").value.trim(),
    model: sel === "__custom" ? ($("#modelCustom").value.trim() || MODELS[0][0]) : sel,
  };
}

$("#settings").addEventListener("close", () => {
  if ($("#settings").returnValue !== "save") return;
  Object.assign(S, readSettingsForm());
  save(SKEY, S);
  refreshTop();
  toast("Ajustes guardados");
});

$("#probeBtn").onclick = async () => {
  const { key } = readSettingsForm();
  const list = $("#probeList");
  if (!key) { list.innerHTML = '<li><span class="why">Primero pegá tu API key arriba.</span></li>'; return; }
  const btn = $("#probeBtn");
  btn.disabled = true;
  btn.textContent = "Probando…";
  const models = MODELS.map(m => m[0]);
  const custom = $("#modelSel").value === "__custom" && $("#modelCustom").value.trim();
  if (custom && !models.includes(custom)) models.push(custom);
  list.innerHTML = models.map(m => `<li data-m="${esc(m)}"><code>${esc(m)}</code><em class="half">probando…</em></li>`).join("");
  let authFail = false;
  for (const m of models) {
    const li = list.querySelector(`li[data-m="${CSS.escape(m)}"]`);
    if (authFail) { li.querySelector("em").textContent = "—"; continue; }
    const r = await probe(key, m);
    if (r.auth) authFail = true;
    const [cls, label] = r.search ? ["yes", "busca ✓"] : r.chat ? ["half", "solo chat"] : ["no", "no anda"];
    if (r.search) delete noSearch[m]; else if (r.chat) noSearch[m] = Date.now();
    li.innerHTML = `<code>${esc(m)}</code><em class="${cls}">${label}</em>` +
      (r.chat ? `<button type="button" data-use="${esc(m)}">Usar</button>` : "") +
      (r.note && !r.search ? `<span class="why">${esc(shorten(r.note, 140))}</span>` : "");
  }
  save(NKEY, noSearch);
  if (authFail) list.insertAdjacentHTML("afterbegin", '<li><span class="why">La API key no es válida: revisala.</span></li>');
  btn.disabled = false;
  btn.textContent = "Probar de nuevo";
};

$("#probeList").onclick = e => {
  const m = e.target.closest("[data-use]")?.dataset.use;
  if (!m) return;
  const known = MODELS.some(x => x[0] === m);
  $("#modelSel").value = known ? m : "__custom";
  $("#modelCustom").hidden = known;
  if (!known) $("#modelCustom").value = m;
  toast("Elegido: " + m + ". Tocá Guardar.");
};

$("#wipeBtn").onclick = () => {
  if (!confirm("¿Borrar todos los chats de este dispositivo?")) return;
  chats = [];
  persist();
  newChat();
  $("#settings").close();
};

/* ---------------- lista de chats ---------------- */

function renderList() {
  const ul = $("#chatList");
  if (!chats.length) { ul.innerHTML = '<li class="none">Todavía no hay chats.</li>'; return; }
  ul.innerHTML = chats.map(c => `<li class="${c === cur ? "cur" : ""}" data-id="${c.id}">
    <button class="open">${esc(c.title || "Chat")}</button>
    <button class="icon del" title="Borrar">${ICON.trash}</button></li>`).join("");
}

$("#chatList").onclick = e => {
  const li = e.target.closest("li[data-id]");
  if (!li) return;
  const c = chats.find(x => x.id === li.dataset.id);
  if (e.target.closest(".del")) {
    chats = chats.filter(x => x !== c);
    persist();
    if (c === cur) newChat(); else renderList();
    return;
  }
  openChat(c);
  closeDrawer();
};

const openDrawer = () => { $("#drawer").classList.add("open"); $("#scrim").hidden = false; };
const closeDrawer = () => { $("#drawer").classList.remove("open"); $("#scrim").hidden = true; };
$("#menuBtn").onclick = openDrawer;
$("#drawerClose").onclick = closeDrawer;
$("#scrim").onclick = closeDrawer;

function newChat() {
  stop();
  cur = null;
  renderThread();
  renderList();
  closeDrawer();
  $("#input").focus({ preventScroll: true });
}
$("#newChat").onclick = newChat;
$("#newChat2").onclick = newChat;
$("#brand").onclick = newChat;

function openChat(c) {
  stop();
  cur = c;
  renderThread();
  renderList();
  scrollEnd(true);
}

/* ---------------- conversación ---------------- */

const thread = $("#thread");

function renderThread() {
  thread.querySelectorAll(".msg").forEach(n => n.remove());
  $("#empty").hidden = !!cur?.messages.length;
  if (!cur) return;
  cur.messages.forEach((m, i) => thread.appendChild(msgNode(m, i === cur.messages.length - 1)));
}

function msgNode(m, last) {
  const el = document.createElement("div");
  el.className = "msg " + (m.role === "user" ? "user" : "bot");
  if (m.role === "user") {
    el.innerHTML = `<div class="bubble"></div>`;
    el.firstChild.textContent = m.text;
  } else {
    fillBot(el, m, last);
  }
  return el;
}

function fillBot(el, m, last) {
  let h = "";
  if (m.queries?.length) {
    h += `<div class="queries">${ICON.search}${m.queries.map(q => `<span>${esc(q)}</span>`).join("")}</div>`;
  }
  if (m.pending && !m.text) {
    h += `<div class="status"><span class="spin"></span>${m.searching ? "Buscando enlaces de descarga…" : "Armando la respuesta…"}</div>`;
  }
  if (m.text) h += `<div class="body${m.pending ? " cursor" : ""}">${md(withCitations(m.text, m.supports), m.sources)}</div>`;
  if (m.sources?.length && !m.pending) {
    h += `<div class="sources"><p class="sources-h">Páginas consultadas</p><div class="src-list">${m.sources.map((s, i) =>
      `<a class="src" href="${esc(s.uri)}" target="_blank" rel="noopener" title="${esc(s.title)}"><b>${i + 1}</b><span>${esc(s.title || hostOf(s.uri))}</span></a>`).join("")}</div></div>`;
  }
  if (m.suggest && !m.pending) h += `<div class="suggest"></div>`;
  if (m.nosearch === "unavailable") {
    h += `<div class="note">${ICON.warn}<span>Tu API key no pudo buscar en Google con <b>${esc(m.model || "")}</b>, así que estos enlaces salen de lo que sabe el modelo y no están verificados. <button data-act="settings">Probá otro modelo</button> o activá la facturación en AI Studio.</span></div>`;
  } else if (m.nosearch === "failed") {
    h += `<div class="note">${ICON.warn}<span>La búsqueda falló esta vez: estos enlaces no están verificados. Probá de nuevo.</span></div>`;
  }
  if (m.stopped) h += `<div class="note">${ICON.warn}<span>Respuesta detenida.</span></div>`;
  if (m.error) {
    h += `<div class="note err">${ICON.warn}<span>${esc(m.error)}${m.errorAct ? ` <button data-act="${m.errorAct}">${m.errorAct === "settings" ? "Abrir ajustes" : ""}</button>` : ""}</span></div>`;
  }
  if (!m.pending) {
    const nDl = (m.text.match(/\]\(https?:\/\//g) || []).length;
    h += `<div class="actions">${nDl > 1 ? `<button class="lk all" data-act="checkall">${ICON.check}Verificar todos</button>` : ""}${m.text ? `<button class="icon" data-act="copy" title="Copiar">${ICON.copy}</button>` : ""}${last ? `<button class="icon" data-act="redo" title="Volver a responder">${ICON.redo}</button>` : ""}</div>`;
  }
  el.innerHTML = h;
  // Las sugerencias de búsqueda de Google traen su propio HTML y CSS: van aisladas en un shadow root.
  const sg = el.querySelector(".suggest");
  if (sg) {
    const root = sg.attachShadow({ mode: "open" });
    root.innerHTML = m.suggest;
    root.querySelectorAll("a").forEach(a => { a.target = "_blank"; a.rel = "noopener"; });
  }
  el._m = m;
}

thread.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const m = b.closest(".msg")?._m;
  const act = b.dataset.act;
  if (act === "settings") openSettings();
  else if (act === "check") checkOne(b);
  else if (act === "vt") {
    const url = b.dataset.url;
    try { await navigator.clipboard.writeText(url); } catch { /* sin portapapeles */ }
    window.open(virusTotalUrl(url), "_blank", "noopener");
    toast("Abriendo VirusTotal. Si no aparece, pegá el enlace (ya está copiado).");
  }
  else if (act === "checkall") b.closest(".msg").querySelectorAll('[data-act="check"]').forEach(x => checkOne(x));
  else if (act === "copy" && m) {
    try { await navigator.clipboard.writeText(m.text); toast("Copiado"); } catch { toast("No se pudo copiar"); }
  } else if (act === "redo" && cur && !busy) {
    if (cur.messages.at(-1)?.role === "model") cur.messages.pop();
    const u = cur.messages.at(-1);
    if (u?.role === "user") { cur.messages.pop(); send(u.text); }
  }
});

const checked = new Map(); // URL → resultado (para no repetir la comprobación)

async function checkOne(btn) {
  const url = btn.dataset.url;
  const out = btn.parentElement.querySelector(".lk-res");
  if (btn.disabled) return;
  btn.disabled = true;
  out.className = "lk-res wait";
  out.textContent = "Comprobando…";
  let r = checked.get(url);
  if (!r) { r = await checkLink(url); checked.set(url, r); }
  out.className = "lk-res " + r.state;
  out.textContent = r.text;
  out.title = r.detail || "";
  btn.disabled = false;
  btn.textContent = "Volver a verificar";
  btn.onclick = () => checked.delete(url);
}

function nearBottom() {
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140;
}
function scrollEnd(force) {
  if (force || nearBottom()) thread.scrollTop = thread.scrollHeight;
}
thread.addEventListener("scroll", () => $(".top").classList.toggle("scrolled", thread.scrollTop > 4), { passive: true });

function systemPrompt(search) {
  const hoy = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return [
    "Sos Revit, un asistente de chat especializado en encontrar enlaces de descarga. Cuando el usuario pide descargar algo, buscás dónde y le das los enlaces. Puede ser cualquier tipo de archivo: programas, apps y APK, drivers, firmware, actualizaciones, versiones viejas, libros y documentos libres, música o videos de uso libre, ROMs y juegos de dominio público, fuentes tipográficas, plantillas, datasets, etc.",
    `Hoy es ${hoy}.`,
    "Respondé en español rioplatense (voseo), salvo que el usuario te escriba en otro idioma.",
    "Reglas:",
    "- Si el mensaje no es un pedido de descarga (una pregunta, una duda, una charla), respondé normalmente en el chat, claro y directo, sin el formato de lista de descargas. Usá la búsqueda si la respuesta depende de datos actuales.",
    search
      ? "- Para los pedidos de descarga, buscá SIEMPRE en Google antes de responder y abrí las páginas de descarga para sacar el enlace final y la versión actual."
      : "- Ahora no podés buscar en la web: da solo la página oficial de descarga que conozcas con certeza y avisá en una línea que no pudiste verificar el enlace.",
    "- Buscá en cualquier sitio de descargas, no solo en los oficiales: páginas del fabricante, tiendas, GitHub, repositorios, espejos, Softonic, Uptodown, APKMirror, Archive.org, foros, Google Drive, Mega, MediaFire, etc. Poné primero la fuente oficial si existe, y después las alternativas. Marcá cada sitio como «oficial» o «no oficial».",
    "- Si en los sitios comunes no aparece lo que piden (o es algo raro, viejo o difícil de conseguir), hacé búsquedas dirigidas en lugares públicos que el buscador no muestra primero, usando operadores como site: — por ejemplo site:reddit.com, site:t.me/s (canales públicos de Telegram), site:archive.org, site:sourceforge.net, site:github.com, site:gitlab.com, site:forum.xda-developers.com, foros del fabricante o del programa, descripciones de YouTube y publicaciones públicas de X o Facebook. Abrí esas páginas para sacar los enlaces que comparte la gente y aplicá las mismas reglas: enlace directo, nada pirateado, nada inventado. No podés entrar a grupos privados, Discord ni nada que pida iniciar sesión.",
    "- Si el usuario pide una versión vieja, un formato o un sistema en particular, buscá exactamente eso.",
    "- No des enlaces de software crackeado, pirateado o con la licencia salteada. Si piden eso, ofrecé la descarga oficial o una alternativa gratuita.",
    "- Enlace final y directo: da la URL que descarga el archivo directamente (la que termina en .exe, .msi, .apk, .zip, .dmg, .pdf, etc., o la del botón de descarga del sitio, como los releases de GitHub o el enlace directo del servidor del fabricante). No des páginas intermedias, acortadores ni enlaces con publicidad o cuentas regresivas que te llevan de un lado a otro (adf.ly, ouo.io, Linkvertise, shrinkme y parecidos). Si un sitio no muestra el enlace directo sin pasar por esas páginas, descartalo y buscá otra fuente; si no hay otra, da la página de descarga y aclarala como «página, no enlace directo».",
    "- Nunca inventes un enlace: escribí solo URLs completas que hayas visto en los resultados o en las páginas que abriste.",
    "Formato para los pedidos de descarga, sin introducción ni cierre:",
    "Por cada resultado (hasta 30, el mejor primero; da todos los distintos que encuentres que sirvan), un ítem de lista así:",
    "- **Nombre y versión** — [Descargar](URL directa) · sistema o formato · oficial / no oficial",
    "Si hace falta, una línea corta debajo con el dato clave (por ejemplo, qué versión elegir). Nada más.",
  ].join("\n");
}

function friendly(e) {
  switch (e.kind) {
    case "auth": return ["La API key no es válida o no tiene permiso. Revisala en Ajustes.", "settings"];
    case "notfound": return ["Ese modelo no existe o tu clave no lo tiene. Elegí otro en Ajustes.", "settings"];
    case "quota": return ["Llegaste al límite de pedidos de tu clave con este modelo. Esperá un rato o elegí otro modelo en Ajustes.", "settings"];
    case "overloaded": return ["Gemini está saturado o no hay conexión. Probá de nuevo en unos segundos.", ""];
    case "blocked": return [e.message, ""];
    default: return ["Error de Gemini: " + shorten(e.message, 220), ""];
  }
}

async function send(text) {
  text = text.trim();
  if (!text || busy) return;
  if (!S.key) { openSettings(); return; }
  if (!cur) {
    cur = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: shorten(text, 60), created: Date.now(), updated: Date.now(), messages: [] };
    chats.unshift(cur);
  }
  cur.messages.push({ role: "user", text });
  const contents = cur.messages.filter(m => m.text && !m.error).slice(-MAX_TURNS)
    .map(m => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text }] }));
  const bot = { role: "model", text: "", pending: true, model: S.model };
  cur.messages.push(bot);
  cur.updated = Date.now();
  persist();
  renderThread();
  renderList();
  scrollEnd(true);

  const node = thread.lastElementChild;
  let raf = 0;
  const paint = () => { raf = 0; fillBot(node, bot, true); scrollEnd(); };
  const onText = t => { bot.text = t; if (!raf) raf = requestAnimationFrame(paint); };

  busy = new AbortController();
  setBusy(true);
  const chat = cur;
  const model = S.model;
  const base = { key: S.key, model, contents, signal: busy.signal, onText };
  // Siempre se busca. Primero búsqueda + lectura de páginas; si la clave no deja leer páginas, solo búsqueda;
  // y si tampoco deja buscar, se responde igual sin búsqueda (con aviso).
  const urlKey = "url:" + model;
  const tries = [];
  if (!searchBlocked(urlKey)) tries.push({ search: true, readPages: true });
  tries.push({ search: true, readPages: false }, { search: false, readPages: false });
  try {
    let r, firstErr = null;
    for (const t of tries) {
      bot.text = "";
      bot.searching = t.search;
      paint();
      try {
        r = await chatWithRetry({ ...base, system: systemPrompt(t.search), search: t.search, readPages: t.readPages });
        if (t.search) delete noSearch[model];
        if (t.readPages) delete noSearch[urlKey];
        break;
      } catch (e) {
        if (["auth", "notfound", "aborted"].includes(e.kind) || busy.signal.aborted || !t.search) throw e;
        const unavailable = e.aboutSearch || e.kind === "quota" || e.kind === "badrequest";
        if (t.readPages) { if (unavailable) noSearch[urlKey] = Date.now(); continue; }
        firstErr = e;
        if (unavailable) noSearch[model] = Date.now();
      }
    }
    save(NKEY, noSearch);
    if (firstErr) bot.nosearch = (firstErr.aboutSearch || firstErr.kind === "quota" || firstErr.kind === "badrequest") ? "unavailable" : "failed";
    Object.assign(bot, { text: r.text, sources: r.sources, supports: r.supports, queries: r.queries, suggest: r.suggest });
    if (r.finish === "ABORTED") bot.stopped = true;
    else if (r.finish === "MAX_TOKENS") bot.error = "La respuesta quedó cortada por ser muy larga.";
    else if (!r.text) bot.error = "Gemini no devolvió texto. Probá de nuevo.";
  } catch (e) {
    if (e.kind === "aborted" || busy?.signal.aborted) {
      bot.stopped = true;
    } else {
      const [msg, act] = friendly(e);
      bot.error = msg;
      bot.errorAct = act;
    }
  } finally {
    if (raf) cancelAnimationFrame(raf);
    delete bot.pending;
    delete bot.searching;
    busy = null;
    setBusy(false);
    chat.updated = Date.now();
    persist();
    if (chat === cur) { fillBot(node, bot, true); scrollEnd(); }
    refreshTop();
  }
}

function stop() {
  busy?.abort();
}

function setBusy(on) {
  $("#sendBtn").hidden = on;
  $("#stopBtn").hidden = !on;
  syncSend();
}
$("#stopBtn").onclick = stop;

/* ---------------- caja de texto ---------------- */

const input = $("#input");
const syncSend = () => { $("#sendBtn").disabled = !input.value.trim(); };
function grow() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 180) + "px";
  syncSend();
}
input.addEventListener("input", grow);
input.addEventListener("keydown", e => {
  const touch = matchMedia("(pointer:coarse)").matches;
  if (e.key === "Enter" && !e.shiftKey && !touch && !e.isComposing) {
    e.preventDefault();
    $("#composer").requestSubmit();
  }
});
$("#composer").addEventListener("submit", e => {
  e.preventDefault();
  const t = input.value;
  if (!t.trim() || busy) return;
  input.value = "";
  grow();
  send(t);
});
$("#starters").onclick = e => {
  const b = e.target.closest("button");
  if (b) send(b.textContent);
};

/* ---------------- varios ---------------- */

function shorten(s, n) {
  s = String(s).replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

let toastT = 0;
function toast(t) {
  const el = $("#toast");
  el.textContent = t;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, 2600);
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

refreshTop();
cur = null;
renderThread();
renderList();
syncSend();
if (!S.key) openSettings();
