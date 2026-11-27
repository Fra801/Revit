// Markdown mínimo y seguro (todo se escapa antes de dar formato) con marcas de citas.

const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Las citas se marcan en el texto crudo con estos caracteres de control y se cambian por <sup> al final.
const C0 = "\u0001", C1 = "\u0002";

/** Agrega marcas de cita al final de cada fragmento respaldado por fuentes. */
export function withCitations(text, supports) {
  if (!supports?.length) return text;
  const at = new Map(); // posición → índices de fuentes
  let from = 0;
  for (const s of supports) {
    const seg = s.text.trim();
    if (!seg) continue;
    let p = text.indexOf(seg, from);
    if (p < 0) p = text.indexOf(seg);
    if (p < 0) continue;
    let end = p + seg.length;
    from = end;
    // No partir una marca de formato (**negrita**, `código`) ni dejar la cita antes del punto.
    while (/[*_`)]/.test(text[end] || "")) end++;
    const set = at.get(end) || new Set();
    s.idx.forEach(i => set.add(i));
    at.set(end, set);
  }
  const pos = [...at.keys()].sort((a, b) => b - a);
  for (const p of pos) {
    const mark = C0 + [...at.get(p)].sort((a, b) => a - b).join(",") + C1;
    text = text.slice(0, p) + mark + text.slice(p);
  }
  return text;
}

// Extensiones de archivos descargables: el enlace va directo al archivo.
const FILE_RE = /\.(exe|msi|msix|appx|dmg|pkg|zip|rar|7z|tar|gz|tgz|bz2|xz|apk|xapk|aab|deb|rpm|appimage|flatpak|snap|iso|img|pdf|epub|docx?|xlsx?|pptx?|jar|bin|run|sh)$/i;

// Acortadores y páginas de publicidad que hacen saltar de un lado a otro antes de la descarga.
const SHORT_RE = /(^|\.)(adf\.ly|ouo\.(io|press)|linkvertise\.com|link-to\.net|shrinkme\.io|shrinkearn\.com|exe\.io|bc\.vc|sh\.st|shorte\.st|cutt\.ly|bit\.ly|tinyurl\.com|t\.co|is\.gd|ow\.ly|clk\.sh|droplink\.co|gplinks\.(co|in)|lootlabs\.gg|work\.ink|boost\.ink)$/i;

function hostOf(u) {
  try { return new URL(u.replace(/&amp;/g, "&")).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/** Enlace del modelo: los de descarga se ven como botón, con el sitio y si es un archivo directo. */
function link(t, u) {
  const plain = u.replace(/&amp;/g, "&");
  let path = "";
  try { path = new URL(plain).pathname; } catch { /* URL rara */ }
  const ext = (path.match(FILE_RE) || [])[1];
  const dl = ext || /descarg|download|bajar/i.test(t);
  if (!dl) return `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  const host = hostOf(u);
  // Archivo directo: muestra la extensión. Acortador o página con publicidad: lo avisa. Si no, es una página de descarga.
  const tag = ext ? `<span class="file">.${ext.toLowerCase()}</span>`
    : SHORT_RE.test(host) ? `<span class="file bad">intermedio</span>`
    : `<span class="file page">página</span>`;
  return `<span class="dlwrap"><a class="dl" href="${u}" target="_blank" rel="noopener" title="${u}">${t}</a>` + tag +
    (host ? `<span class="host">${host}</span>` : "") +
    `<span class="lk-tools"><button type="button" class="lk" data-act="check" data-url="${u}">Verificar</button>` +
    `<button type="button" class="lk" data-act="vt" data-url="${u}">VirusTotal</button><span class="lk-res"></span></span></span>`;
}

// Los botones Verificar / VirusTotal van al final del ítem, no en medio del texto.
const TOOLS_RE = /<span class="lk-tools">.*?<span class="lk-res"><\/span><\/span>/g;
function toolsLast(h) {
  const tools = h.match(TOOLS_RE);
  return tools ? h.replace(TOOLS_RE, "") + tools.join("") : h;
}

function inline(s, sources) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0003${codes.length - 1}\u0004`; });
  s = esc(s);
  const links = [];
  const keep = h => { links.push(h); return `\u0005${links.length - 1}\u0006`; };
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => keep(link(t, u)));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_, a, u) => a + keep(`<a href="${u}" target="_blank" rel="noopener">${u}</a>`));
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\s][^_]*?)_(?![_\w])/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/\u0003(\d+)\u0004/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
  s = s.replace(/\u0005(\d+)\u0006/g, (_, i) => links[+i]);
  s = s.replace(new RegExp(C0 + "([\\d,]+)" + C1, "g"), (_, list) => {
    const links = list.split(",").map(n => {
      const src = sources?.[+n];
      if (!src) return "";
      return `<a class="cite" href="${esc(src.uri)}" target="_blank" rel="noopener" title="${esc(src.title)}">${+n + 1}</a>`;
    }).join("");
    return links ? `<sup class="cites">${links}</sup>` : "";
  });
  return s;
}

/** Convierte markdown en HTML. sources: lista de fuentes para las marcas de cita. */
export function md(text, sources) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;
  const isTableSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join("\n").replace(new RegExp(C0 + "[\\d,]+" + C1, "g"), ""))}</code></pre>`);
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const n = Math.min(h[1].length + 1, 5); out.push(`<h${n}>${inline(h[2], sources)}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)) { out.push("<hr>"); i++; continue; }
    if (l.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<div class="table"><table><thead><tr>${head.map(c => `<th>${inline(c, sources)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c, sources)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${md(buf.join("\n"), sources)}</blockquote>`);
      continue;
    }
    const li = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) {
          items.push({ depth: m[1].length >= 2 ? 1 : 0, text: m[3] });
          i++;
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) {
          items[items.length - 1].text += "\n" + lines[i].trim();
          i++;
        } else break;
      }
      const tag = ordered ? "ol" : "ul";
      let html = `<${tag}>`, open = false;
      for (const it of items) {
        if (it.depth && !open) { html += "<ul>"; open = true; }
        if (!it.depth && open) { html += "</ul>"; open = false; }
        html += `<li>${toolsLast(it.text.split("\n").map(t => inline(t, sources)).join("<br>"))}</li>`;
      }
      if (open) html += "</ul>";
      out.push(html + `</${tag}>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]))) buf.push(lines[i++]);
    if (!buf.length) { buf.push(lines[i++]); }
    out.push(`<p>${buf.map(b => inline(b, sources)).join("<br>")}</p>`);
  }
  return out.join("\n");
}

export { esc };
