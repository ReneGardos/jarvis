// Blokke: byggestenene i de sider Jarvis laver (Studio).
// AI'en beskriver en side som JSON-blokke; her bliver de valideret og tegnet af appen selv.
// AI'en kan aldrig indsætte HTML eller script – al tekst escapes, og markdown går gennem den sikre renderer.
import { esc, uid } from "./core.js";
import { md } from "./md.js";

export const BLOCK_TYPES = {
  text: "Tekst", stats: "Nøgletal", checklist: "Tjekliste", table: "Tabel", chart: "Graf",
  links: "Links", callout: "Fremhævet", timeline: "Tidslinje", progress: "Fremdrift",
  heading: "Overskrift", divider: "Skillelinje", image: "Billede", live: "Live data",
};

/** Live-kilder: data der hentes fra appen, hver gang siden vises (ikke en kopi). */
export const LIVE_SOURCES = {
  firma_kpi: ["Firma-nøgletal", "Omsætning, udestående, forfald og opgaver"],
  firma_omsaetning: ["Omsætning pr. måned", "Graf over de seneste 6 måneder"],
  firma_ubetalte: ["Ubetalte fakturaer", "Sendt og ikke betalt"],
  firma_kunder: ["Største kunder", "Kunder efter omsætning"],
  firma_opgaver: ["Kommende besøg", "Planlagte opgaver de næste 14 dage"],
  firma_tilbud: ["Åbne tilbud", "Sendte tilbud der venter på svar"],
  opgaver: ["Mine opgaver", "Åbne opgaver fra Opgaver"],
};

/** Paletten i Studio: grupper af blokke, der kan trækkes ind på siden. */
export const PALETTE = [
  ["Indhold", [["heading", "H", "Stor overskrift til en sektion"], ["text", "¶", "Tekst med markdown"], ["callout", "!", "Fremhævet besked"], ["image", "▣", "Billede fra nettet eller din enhed"], ["divider", "—", "Luft mellem sektioner"], ["links", "↗", "Knapper til sider og links"]]],
  ["Tal og data", [["stats", "#", "Store nøgletal"], ["table", "▦", "Tabel med kolonner"], ["chart", "▮", "Søjle- eller linjegraf"], ["progress", "▰", "Fremdriftsbjælker"]]],
  ["Planlægning", [["checklist", "☑", "Tjekliste med fremdrift"], ["timeline", "⋮", "Tidslinje"]]],
  ["Live fra appen", Object.entries(LIVE_SOURCES).map(([k, [n, d]]) => ["live:" + k, "●", d, n])],
];
const TONES = ["info", "ok", "warn", "bad"];
const LIMIT = { blocks: 40, items: 60, rows: 120, cols: 8, points: 24, text: 12000, cell: 200 };

const str = (v, n = LIMIT.cell) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const num = (v) => { const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
const split = (s) => String(s).split("|").map((x) => x.trim());

/** Sikre links: kun https eller en side i appen ("page:ID" eller et sidenavn). Ren funktion. */
export function safeUrl(u) {
  const s = String(u || "").trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^page:[\w-]{1,40}$/.test(s)) return s;
  if (/^[a-z]{2,20}$/.test(s)) return "go:" + s;
  return "";
}

/** Sikre billeder: https eller et lille billede fra enheden (data-URL, maks ~400 kB). Ren funktion. */
export function safeImage(u) {
  const s = String(u || "").trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 560000) return s;
  return "";
}

/** Ét element → objekt. Tager både "a|b|c" og objekter. */
function item(type, x) {
  if (x == null) return null;
  const o = typeof x === "object" && !Array.isArray(x) ? x : null;
  const p = o ? null : split(x);
  switch (type) {
    case "stats": { const label = str(o ? o.label : p[0], 60), value = str(o ? o.value : p[1], 40), delta = str(o ? o.delta : p[2], 20);
      return label || value ? { label, value, delta } : null; }
    case "checklist": { let t = o ? o.text : String(x); let done = o ? !!o.done : false;
      const m = String(t).match(/^\s*\[(x| )\]\s*(.*)$/i); if (m) { done = m[1].toLowerCase() === "x"; t = m[2]; }
      t = str(t, 300); return t ? { text: t, done } : null; }
    case "links": { const name = str(o ? o.name : p[0], 80), url = safeUrl(o ? o.url : p[1] ?? p[0]); return name && url ? { name, url } : null; }
    case "timeline": { const when = str(o ? o.when : p.length > 1 ? p[0] : "", 40), text = str(o ? o.text : p.length > 1 ? p.slice(1).join(" | ") : p[0], 300);
      return text ? { when, text } : null; }
    case "progress": { const label = str(o ? o.label : p[0], 80); const v = num(o ? o.value : p[1]);
      return label ? { label, value: Math.max(0, Math.min(100, v ?? 0)) } : null; }
    case "chart": { const label = str(o ? o.label : p[0], 30); const v = num(o ? o.value : p[1]); return label && v != null ? { label, value: v } : null; }
  }
  return null;
}

/** Validér én blok. Returnerer null hvis den ikke kan bruges. Ren funktion. */
export function normalizeBlock(b) {
  if (!b || typeof b !== "object") return null;
  const type = BLOCK_TYPES[b.type] ? b.type : null;
  if (!type) return null;
  const out = { id: /^[\w-]{1,40}$/.test(b.id || "") ? b.id : uid(), type, w: b.w === "half" ? "half" : "full" };
  if (b.title) out.title = str(b.title, 80);
  const items = (arr, max = LIMIT.items) => (Array.isArray(arr) ? arr : typeof arr === "string" ? arr.split("\n") : []).map((x) => item(type, x)).filter(Boolean).slice(0, max);
  switch (type) {
    case "text": out.md = String(b.md ?? b.text ?? b.content ?? "").slice(0, LIMIT.text); if (!out.md.trim()) return null; break;
    case "callout": out.tone = TONES.includes(b.tone) ? b.tone : "info"; out.text = String(b.text ?? b.md ?? "").slice(0, 2000); if (!out.text.trim()) return null; break;
    case "table": {
      const cols = (Array.isArray(b.columns) ? b.columns : []).map((c) => str(c, 60)).slice(0, LIMIT.cols);
      let rows = (Array.isArray(b.rows) ? b.rows : []).map((r) => (Array.isArray(r) ? r : typeof r === "string" ? split(r) : Object.values(r || {})).map((c) => str(c)).slice(0, LIMIT.cols)).slice(0, LIMIT.rows);
      if (!cols.length && rows.length) { out.columns = rows[0]; rows = rows.slice(1); } else out.columns = cols;
      if (!out.columns.length) return null;
      out.rows = rows.map((r) => out.columns.map((_, i) => r[i] ?? ""));
      break;
    }
    case "heading": out.text = str(b.text ?? b.title, 120); out.sub = str(b.sub, 200); delete out.title; out.w = "full"; if (!out.text) return null; break;
    case "divider": delete out.title; out.w = "full"; break;
    case "image": out.src = safeImage(b.src ?? b.url); out.caption = str(b.caption, 200); if (!out.src) return null; break;
    case "live": out.source = LIVE_SOURCES[b.source] ? b.source : null; if (!out.source) return null; if (/^[\w-]{1,40}$/.test(b.firm || "")) out.firm = b.firm; break;
    case "chart": out.kind = b.kind === "line" ? "line" : "bar"; out.unit = str(b.unit, 12);
      out.items = items(b.items ?? (Array.isArray(b.labels) ? b.labels.map((l, i) => ({ label: l, value: b.values?.[i] })) : []), LIMIT.points);
      if (!out.items.length) return null; break;
    default: out.items = items(b.items); if (!out.items.length) return null;
  }
  return out;
}

/** Validér en hel liste. Har siden kun markdown (gamle sider), bliver det én tekstblok. Ren funktion. */
export function normalizeBlocks(blocks, fallbackMd = "") {
  const out = (Array.isArray(blocks) ? blocks : []).map(normalizeBlock).filter(Boolean).slice(0, LIMIT.blocks);
  if (!out.length && String(fallbackMd).trim()) out.push({ id: uid(), type: "text", w: "full", md: String(fallbackMd).slice(0, LIMIT.text) });
  return out;
}

/** Sidens blokke (gamle sider uden blokke får én tekstblok). */
export const blocksOf = (page) => normalizeBlocks(page?.blocks, page?.content || "");

/** Ren tekst af en side – til søgning, synk og som markdown-reserve. Ren funktion. */
export function pageText(blocks) {
  return (blocks || []).map((b) => {
    const h = b.title ? `## ${b.title}\n` : "";
    switch (b.type) {
      case "text": return h + b.md;
      case "heading": return `# ${b.text}${b.sub ? "\n" + b.sub : ""}`;
      case "divider": return "---";
      case "image": return h + `![${b.caption || "billede"}](${b.src.startsWith("data:") ? "billede" : b.src})`;
      case "live": return h + `(live: ${(LIVE_SOURCES[b.source] || [b.source])[0]})`;
      case "callout": return h + "> " + b.text;
      case "table": return h + [b.columns.join(" | "), b.columns.map(() => "---").join(" | "), ...b.rows.map((r) => r.join(" | "))].map((l) => `| ${l} |`).join("\n");
      default: return h + toLines(b).split("\n").map((l) => "- " + l).join("\n");
    }
  }).join("\n\n");
}

/** Blok → redigérbar tekst (én linje pr. element, felter adskilt med |). Ren funktion. */
export function toLines(b) {
  switch (b.type) {
    case "text": return b.md;
    case "heading": return b.sub ? `${b.text} | ${b.sub}` : b.text;
    case "divider": return "";
    case "image": return b.src.startsWith("data:") ? (b.caption || "") : [b.src, b.caption].filter(Boolean).join(" | ");
    case "live": return b.source;
    case "callout": return b.text;
    case "stats": return b.items.map((i) => [i.label, i.value, i.delta].filter((x, k) => k < 2 || x).join(" | ")).join("\n");
    case "checklist": return b.items.map((i) => `[${i.done ? "x" : " "}] ${i.text}`).join("\n");
    case "table": return [b.columns, ...b.rows].map((r) => r.join(" | ")).join("\n");
    case "chart": return b.items.map((i) => `${i.label} | ${i.value}`).join("\n");
    case "links": return b.items.map((i) => `${i.name} | ${i.url.replace(/^go:/, "")}`).join("\n");
    case "timeline": return b.items.map((i) => (i.when ? `${i.when} | ${i.text}` : i.text)).join("\n");
    case "progress": return b.items.map((i) => `${i.label} | ${i.value}`).join("\n");
  }
  return "";
}

/** Redigeret tekst → blok (beholder id, bredde, titel og graftype). Ren funktion. */
export function fromLines(b, text) {
  const t = String(text || "");
  const base = { id: b.id, type: b.type, w: b.w, title: b.title };
  if (b.type === "text") return normalizeBlock({ ...base, md: t });
  if (b.type === "heading") { const [a, ...rest] = split(t.replace(/\n/g, " ")); return normalizeBlock({ ...base, text: a, sub: rest.join(" | ") }); }
  if (b.type === "divider" || b.type === "live") return normalizeBlock({ ...b, title: b.title });
  if (b.type === "image") { if (b.src.startsWith("data:")) return normalizeBlock({ ...base, src: b.src, caption: t.trim() }); const [u, ...c] = split(t.replace(/\n/g, " ")); return normalizeBlock({ ...base, src: u, caption: c.join(" | ") }); }
  if (b.type === "callout") return normalizeBlock({ ...base, tone: b.tone, text: t });
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  if (b.type === "table") return normalizeBlock({ ...base, rows: lines.map(split) });
  return normalizeBlock({ ...base, kind: b.kind, unit: b.unit, items: lines });
}

/** Ny tom blok af en type, med eksempelindhold så man kan se formatet. */
export function blankBlock(type) {
  const ex = {
    text: { md: "Skriv her…" }, callout: { tone: "info", text: "Vigtigt at huske…" },
    stats: { items: ["Omsætning | 0 kr", "Kunder | 0"] }, checklist: { items: ["[ ] Første punkt"] },
    table: { columns: ["Navn", "Pris"], rows: [["", ""]] }, chart: { kind: "bar", items: ["Jan | 10", "Feb | 14", "Mar | 12"] },
    links: { items: ["Chat | chat"] }, timeline: { items: ["I dag | Start"] }, progress: { items: ["Projekt | 25"] },
    heading: { text: "Ny sektion", sub: "" }, divider: {}, image: { src: "https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200", caption: "Skift billedet med ✎ eller slip dit eget" },
  };
  if (type === "live") type = "live:opgaver";
  if (String(type).startsWith("live:")) return normalizeBlock({ type: "live", source: type.slice(5), title: (LIVE_SOURCES[type.slice(5)] || [""])[0] });
  return normalizeBlock({ type, ...(ex[type] || ex.text) }) || normalizeBlock({ type: "text", md: "…" });
}

/** CSV/TSV → tabelblok (+ graf hvis anden kolonne er tal). Bruges når du slipper en fil i Studio. Ren funktion. */
export function csvToBlocks(text, name = "") {
  const lines = String(text).replace(/\r/g, "").split("\n").filter((l) => l.trim()).slice(0, LIMIT.rows + 1);
  if (!lines.length) return [];
  const sep = [";", "\t", ","].map((s) => [s, lines[0].split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const parse = (l) => { const out = []; let cur = "", q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out.map((c) => c.trim()); };
  const rows = lines.map(parse);
  const table = normalizeBlock({ type: "table", title: name ? name.replace(/\.[^.]+$/, "") : "", columns: rows[0], rows: rows.slice(1) });
  const out = table ? [table] : [];
  const body = rows.slice(1);
  if (rows[0].length >= 2 && body.length >= 2 && body.every((r) => num(r[1]) != null)) {
    const ch = normalizeBlock({ type: "chart", kind: body.length > 8 ? "line" : "bar", title: rows[0][1], items: body.slice(0, LIMIT.points).map((r) => ({ label: r[0], value: num(r[1]) })) });
    if (ch) out.push(ch);
  }
  return out;
}

// ---------------- Tegning ----------------

function chartSvg(b) {
  const W = 320, H = 150, pad = 22, vals = b.items.map((i) => i.value);
  const max = Math.max(...vals, 0), min = Math.min(...vals, 0), span = max - min || 1;
  const y = (v) => H - pad - ((v - min) / span) * (H - pad * 2);
  const fmt = (v) => (Math.abs(v) >= 1000 ? v.toLocaleString("da-DK", { maximumFractionDigits: 0 }) : String(+v.toFixed(2)).replace(".", ","));
  const n = b.items.length, step = (W - pad * 2) / n;
  let g = `<line x1="${pad}" x2="${W - pad}" y1="${y(0)}" y2="${y(0)}" class="ax"/>`;
  if (b.kind === "line") {
    const pts = b.items.map((it, i) => [pad + step * (i + 0.5), y(it.value)]);
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    g += `<path class="area" d="${d} L${pts[pts.length - 1][0].toFixed(1)} ${y(min)} L${pts[0][0].toFixed(1)} ${y(min)} Z"/><path class="line" d="${d}" pathLength="1"/>`;
    g += pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" style="--i:${i}"><title>${esc(b.items[i].label)}: ${esc(fmt(b.items[i].value))}</title></circle>`).join("");
  } else {
    const bw = Math.max(4, step * 0.62);
    g += b.items.map((it, i) => { const x = pad + step * i + (step - bw) / 2, top = Math.min(y(it.value), y(0)), h = Math.max(1, Math.abs(y(it.value) - y(0)));
      return `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" style="--i:${i}"><title>${esc(it.label)}: ${esc(fmt(it.value))}</title></rect>`
        + (n <= 12 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(top - 4).toFixed(1)}" class="v">${esc(fmt(it.value))}</text>` : ""); }).join("");
  }
  const every = Math.ceil(n / 8);
  g += b.items.map((it, i) => (i % every ? "" : `<text x="${(pad + step * (i + 0.5)).toFixed(1)}" y="${H - 6}" class="lbl">${esc(it.label.slice(0, 8))}</text>`)).join("");
  return `<svg class="chart ${b.kind}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(b.title || "Graf")}${b.unit ? " (" + esc(b.unit) + ")" : ""}">${g}</svg>`;
}

function linkHtml(i) {
  if (i.url.startsWith("https://")) return `<a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.name)} ↗</a>`;
  if (i.url.startsWith("page:")) return `<button type="button" class="blk-link" data-open-page="${esc(i.url.slice(5))}">${esc(i.name)} →</button>`;
  return `<button type="button" class="blk-link" data-go="${esc(i.url.slice(3))}">${esc(i.name)} →</button>`;
}

// Live-blokke tegnes af appen (studio.js registrerer en funktion, der laver live-data om til en almindelig blok).
let liveResolver = null;
export function setLiveResolver(fn) { liveResolver = fn; }

/** Selve indholdet af en blok som HTML (escapet). Ren funktion (live-blokke bruger den registrerede kilde). */
export function blockBody(b) {
  switch (b.type) {
    case "heading": return `<div class="hd"><div class="hd-t">${esc(b.text)}</div>${b.sub ? `<div class="hd-s">${esc(b.sub)}</div>` : ""}</div>`;
    case "divider": return `<hr class="blk-hr"/>`;
    case "image": return `<figure class="blk-img"><img src="${esc(b.src)}" alt="${esc(b.caption || b.title || "Billede")}" loading="lazy" referrerpolicy="no-referrer"/>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>`;
    case "live": {
      let inner = null;
      try { inner = liveResolver ? normalizeBlock(liveResolver(b)) : null; } catch { inner = null; }
      return `<div class="live-tag"><i></i>LIVE · ${esc((LIVE_SOURCES[b.source] || [b.source])[0])}</div>` + (inner ? blockBody(inner) : `<p class="muted">Ingen data endnu.</p>`);
    }
    case "text": return `<div class="content">${md(b.md)}</div>`;
    case "callout": return `<div class="callout ${b.tone}"><div class="content">${md(b.text)}</div></div>`;
    case "stats": return `<div class="stats">${b.items.map((i, k) => `<div class="stat" style="--i:${k}"><div class="sv" data-count="${esc(i.value)}">${esc(i.value)}</div><div class="sl">${esc(i.label)}</div>${i.delta ? `<div class="sd ${/^[-−]/.test(i.delta) ? "neg" : "pos"}">${esc(i.delta)}</div>` : ""}</div>`).join("")}</div>`;
    case "checklist": { const done = b.items.filter((i) => i.done).length;
      return `<div class="cl-meter"><span style="width:${Math.round((done / b.items.length) * 100)}%"></span></div><ul class="cl">${b.items.map((i, k) => `<li class="${i.done ? "done" : ""}"><label><input type="checkbox" data-check="${k}" ${i.done ? "checked" : ""}/> <span>${esc(i.text)}</span></label></li>`).join("")}</ul>`; }
    case "table": return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${b.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    case "chart": return chartSvg(b) + (b.unit ? `<div class="muted chart-unit">${esc(b.unit)}</div>` : "");
    case "links": return `<div class="links">${b.items.map(linkHtml).join("")}</div>`;
    case "timeline": return `<ol class="tl">${b.items.map((i, k) => `<li style="--i:${k}">${i.when ? `<b>${esc(i.when)}</b>` : ""}<span>${esc(i.text)}</span></li>`).join("")}</ol>`;
    case "progress": return `<div class="prog">${b.items.map((i, k) => `<div class="pr" style="--i:${k}"><div class="pl"><span>${esc(i.label)}</span><b>${i.value}%</b></div><div class="pb"><span style="--v:${i.value}%"></span></div></div>`).join("")}</div>`;
  }
  return "";
}

// ---------------- AI ----------------

/** Hvordan AI'en skal beskrive en side. Kort, så små modeller kan følge den. */
export const BLOCK_HELP = `Blokke (vælg dem der passer; "w":"half" = halv bredde, så to står ved siden af hinanden):
{"type":"text","md":"markdown"} · {"type":"stats","items":["Label|værdi|+5%"]} · {"type":"checklist","items":["[ ] punkt"]} ·
{"type":"table","columns":["A","B"],"rows":[["…","…"]]} · {"type":"chart","kind":"bar|line","unit":"kr","items":["Jan|120"]} ·
{"type":"links","items":["Navn|https://… eller chat/tasks/mail"]} · {"type":"callout","tone":"info|ok|warn|bad","text":"…"} ·
{"type":"timeline","items":["Uge 1|Hvad sker"]} · {"type":"progress","items":["Label|0-100"]} ·
{"type":"heading","text":"Sektion","sub":"undertekst"} · {"type":"divider"} · {"type":"image","src":"https://…","caption":"…"} (kun billeder brugeren har givet) ·
{"type":"live","source":"${Object.keys(LIVE_SOURCES).join("|")}"} (rigtige data fra appen, opdateres selv – brug dem når siden skal vise firmaets eller brugerens egne tal). Alle blokke kan have "title".`;

/** Prompt til at bygge eller ændre en side. Ren funktion. */
export function pagePrompt(page, instruction, profile = "") {
  const cur = page ? JSON.stringify({ title: page.title, blocks: blocksOf(page).map(({ id, ...b }) => b) }).slice(0, 9000) : "";
  return [
    { role: "system", content: `Du er Jarvis' side-designer. Du bygger visuelle sider af blokke til en dansk bruger.
${BLOCK_HELP}
Lav sider der er overskuelige og flotte: start gerne med nøgletal eller en kort intro, brug tabeller til lister med flere felter, grafer når der er tal over tid, tjeklister til opgaver. Brug KUN rigtige tal fra brugeren eller siden – opfind aldrig data; mangler der tal, så lav felterne tomme eller skriv hvad der skal udfyldes.
${profile ? "Om brugeren: " + profile + "\n" : ""}Svar KUN med JSON: {"title":"…","blocks":[…]}` },
    { role: "user", content: page ? `Nuværende side:\n${cur}\n\nÆndring: ${instruction}\nReturnér HELE den opdaterede side.` : `Lav en side: ${instruction}` },
  ];
}

/** Læs AI'ens svar (tåler ```json-hegn og tekst omkring). Ren funktion. */
export function parsePageJson(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(s.slice(a, b + 1));
    const blocks = normalizeBlocks(j.blocks);
    if (!blocks.length) return null;
    return { title: str(j.title || "Ny side", 80), blocks };
  } catch { return null; }
}

/**
 * Læs de blokke, der allerede er skrevet færdigt i et svar, mens det stadig streamer.
 * Så kan siden bygge sig op blok for blok, mens Jarvis skriver. Ren funktion.
 * Returnerer { title, blocks } eller null, hvis svaret ikke (endnu) indeholder en side.
 */
export function partialPage(text) {
  const s = String(text || "");
  const at = s.search(/"tool"\s*:\s*"page_create"/);
  if (at < 0) return null;
  return scanPage(s.slice(s.lastIndexOf("{", at)));
}

/** Som partialPage, men for Studio-chattens svar ({"reply","title","blocks"}) uden "tool". Ren funktion. */
export function partialStudio(text) {
  const s = String(text || "");
  const a = s.indexOf("{"); if (a < 0) return { reply: "", title: "", blocks: [], hasBlocks: false };
  const seg = s.slice(a);
  const out = scanPage(seg);
  const m = seg.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)/);
  let reply = "";
  if (m) { const raw = m[1].replace(/\\$/, ""); try { reply = JSON.parse(`"${raw}"`); } catch { reply = raw.replace(/\\n/g, "\n").replace(/\\"/g, '"'); } }
  return { ...out, reply, hasBlocks: /"blocks"\s*:\s*\[/.test(seg) };
}

/** Læs Studio-chattens færdige svar. Svar uden blokke = kun et svar (siden ændres ikke). Ren funktion. */
export function parseStudioReply(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return s.trim() ? { reply: s.trim().slice(0, 1500), page: null } : null;
  try {
    const j = JSON.parse(s.slice(a, b + 1));
    const reply = String(j.reply || "").slice(0, 1500);
    if (!Array.isArray(j.blocks)) return { reply: reply || "OK", page: null };
    const blocks = normalizeBlocks(j.blocks);
    return { reply: reply || "Siden er opdateret.", page: { title: str(j.title || "", 80), blocks } };
  } catch {
    const p = partialStudio(s);
    return p.blocks.length ? { reply: p.reply || "Siden er opdateret.", page: { title: p.title, blocks: p.blocks } } : null;
  }
}

function scanPage(seg) {
  const title = (seg.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1];
  const bi = seg.search(/"blocks"\s*:\s*\[/);
  const blocks = [];
  if (bi >= 0) {
    let i = seg.indexOf("[", bi) + 1, depth = 0, start = -1, inStr = false, esc = false;
    for (; i < seg.length; i++) {
      const c = seg[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === "{") { if (depth === 0) start = i; depth++; }
      else if (c === "}") { depth--; if (depth === 0 && start >= 0) { try { const b = normalizeBlock(JSON.parse(seg.slice(start, i + 1))); if (b) blocks.push(b); } catch {} start = -1; } }
      else if (c === "]" && depth === 0) break;
    }
  }
  let t = "";
  try { t = title ? JSON.parse(`"${title}"`) : ""; } catch { t = title || ""; }
  return { title: str(t, 80), blocks };
}

/** Prompt til Studio-chatten: samtale om siden. Jarvis svarer kort og returnerer hele siden, når den skal ændres. Ren funktion. */
export function studioChatPrompt(page, history, message, profile = "", context = "") {
  const cur = JSON.stringify({ title: page.title, blocks: blocksOf(page).map(({ id, ...b }) => b) }).slice(0, 9000);
  return [
    { role: "system", content: `Du er Jarvis' side-designer og arbejder sammen med brugeren på en side lige nu. Brugeren ser siden ved siden af chatten og kan selv trække blokke rundt.
${BLOCK_HELP}
Regler: Brug KUN rigtige tal fra brugeren, siden eller live-blokke – opfind aldrig data. Lav overskuelige, flotte sider: overskrift, nøgletal, så detaljer. "w":"half" sætter to blokke side om side.
${profile ? "Om brugeren: " + profile + "\n" : ""}${context ? context + "\n" : ""}Svar KUN med JSON i denne rækkefølge: {"reply":"kort svar på dansk (1-2 sætninger om hvad du gjorde)","title":"…","blocks":[…HELE siden…]}.
Er det kun et spørgsmål, eller skal siden ikke ændres, så svar {"reply":"…"} uden blocks.` },
    ...history.slice(-8).map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: String(m.text || "").slice(0, 800) })),
    { role: "user", content: `Siden nu:\n${cur}\n\n${message}` },
  ];
}
