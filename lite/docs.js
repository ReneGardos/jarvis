// Dokumenter: Jarvis laver rigtige dokumenter – guides, opskrifter, bøger, salgsopstillinger, tilbud, oplæg og analyser –
// med opsætning, billeder og kilder. De kan ses i et preview, printes (eller gemmes som PDF) og lægges i mapper.
// Denne fil er ren logik: typer, validering af AI'ens udkast og den færdige HTML. Ingen netværk og ingen DOM.
import { md } from "./md.js";

export const DOC_TYPES = {
  guide: { label: "Guide", plural: "Guides", icon: "compass", hint: "trin for trin" },
  opskrift: { label: "Opskrift", plural: "Opskrifter", icon: "book", hint: "ingredienser og fremgangsmåde" },
  bog: { label: "Bog", plural: "Bøger", icon: "book", hint: "forside, indhold og kapitler" },
  salgsopstilling: { label: "Salgsopstilling", plural: "Salgsopstillinger", icon: "home", hint: "billeder, fakta og beskrivelse" },
  tilbud: { label: "Tilbud", plural: "Tilbud", icon: "card", hint: "linjer, priser og vilkår" },
  oplaeg: { label: "Oplæg", plural: "Oplæg", icon: "megaphone", hint: "præsentation side for side" },
  analyse: { label: "Analyse", plural: "Analyser", icon: "chart", hint: "fakta, tal, vurdering og kilder" },
  rapport: { label: "Rapport", plural: "Rapporter", icon: "file", hint: "sammenfatning og afsnit" },
  metode: { label: "Bedre metode", plural: "Bedre metoder", icon: "bulb", hint: "nye måder at gøre tingene på" },
  klage: { label: "Klage", plural: "Klager", icon: "file", hint: "til nævn, myndighed eller firma" },
  indsigelse: { label: "Indsigelse", plural: "Indsigelser", icon: "file", hint: "mod krav, regning, bøde eller afgørelse" },
  anke: { label: "Anke", plural: "Anker", icon: "file", hint: "af en afgørelse eller dom" },
  juridisk_brev: { label: "Brev til modparten", plural: "Breve til modparten", icon: "file", hint: "krav, påkrav eller svar" },
  ansoegning: { label: "Ansøgning", plural: "Ansøgninger", icon: "send", hint: "job, uddannelse, fond, bolig m.m." },
  gdpr_indsigt: { label: "GDPR-indsigt", plural: "GDPR-indsigter", icon: "file", hint: "se hvad et firma har om dig" },
};
export const SECTION_KINDS = ["text", "steps", "list", "facts", "table", "quote", "image"];
/** Design-temaer til dokumenter (skrifttype, farve, forside). "klassisk" = det oprindelige udseende. */
export const DESIGNS = {
  klassisk: { label: "Klassisk", accent: "#1b1f24" },
  moderne: { label: "Moderne", accent: "#2563eb" },
  elegant: { label: "Elegant", accent: "#8a6d3b" },
  farverig: { label: "Farverig", accent: "#e1306c" },
  minimal: { label: "Minimal", accent: "#111111" },
};
/** Gyldigt design eller null. Ren funktion. */
export function cleanDesign(d) {
  if (!d || typeof d !== "object") return null;
  const tema = DESIGNS[d.tema] ? d.tema : DESIGNS[d.theme] ? d.theme : "klassisk";
  const farve = /^#[0-9a-f]{6}$/i.test(String(d.farve ?? d.accent ?? "")) ? String(d.farve ?? d.accent).toLowerCase() : DESIGNS[tema].accent;
  return { tema, farve, forside: d.forside === true || d.cover === true };
}
/** Ekstra CSS til et design (lægges efter grund-CSS'en). Ren funktion. */
export function designCss(d) {
  const x = cleanDesign(d); if (!x) return "";
  const a = x.farve;
  const base = `h2{color:${a}} .steps>li::before{background:${a}} blockquote{border-left-color:${a}} th{border-bottom-color:${a}} .totals .sum{border-top-color:${a}} a{color:${a}} .kicker{color:${a}}`;
  const theme = {
    klassisk: "",
    moderne: `body{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;font-size:16.5px} h1{font-weight:800;letter-spacing:-.02em} h2{font-weight:700;padding-bottom:6px;border-bottom:2px solid ${a}22} .meta li{background:${a}14}`,
    elegant: `body{font-family:Georgia,"Times New Roman",serif;font-size:17.5px;line-height:1.7} h1,h2,h3,.kicker{font-family:Georgia,"Times New Roman",serif;font-weight:400} h1{font-size:40px;letter-spacing:.01em} h2{font-style:italic} .kicker{text-transform:uppercase;letter-spacing:.18em;font-size:11px}`,
    farverig: `h1{color:${a};font-weight:800} h2{background:${a};color:#fff;display:inline-block;padding:4px 12px;border-radius:8px} .facts div{background:${a}12;border-color:${a}33} .meta li{background:${a}1c}`,
    minimal: `body{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;font-size:16px;color:#222} h1{font-weight:300;font-size:38px} h2{font-weight:500;font-size:18px;text-transform:uppercase;letter-spacing:.08em} .meta li{background:none;border:1px solid #ddd}`,
  }[x.tema];
  const cover = x.forside ? `.doc>header{min-height:82vh;display:flex;flex-direction:column;justify-content:flex-end;padding:28px;border-radius:14px;background:linear-gradient(160deg,${a},${a}aa);color:#fff;margin-bottom:28px} .doc>header .kicker,.doc>header .sub{color:#ffffffd0} .doc>header .meta li{background:#ffffff22}
@media print{.doc>header{min-height:250mm;break-after:page;border-radius:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}}` : "";
  return `${base}\n${theme}\n${cover}\n@media print{h2,.steps>li::before,.facts div{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const str = (v, max = 400) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max = 12000) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
const arr = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
let _n = 0;
export const docId = () => "d" + Date.now().toString(36) + (++_n).toString(36) + Math.random().toString(36).slice(2, 6);
/** Kun billeder fra https eller indlejrede billeder – aldrig javascript: eller andet. */
export const safeImg = (u) => (/^(https:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(String(u || "")) ? String(u) : "");
export const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "");

/** Gør AI'ens udkast (vilkårlig JSON) til et gyldigt dokument. Alt ukendt smides væk; intet HTML slipper igennem. Ren funktion. */
export function normalizeDoc(raw, { type, now = Date.now() } = {}) {
  const r = raw && typeof raw === "object" ? raw : {};
  const t = DOC_TYPES[type] ? type : DOC_TYPES[r.type] ? r.type : "rapport";
  const meta = {};
  for (const [k, v] of Object.entries(r.meta && typeof r.meta === "object" ? r.meta : {}).slice(0, 14)) { const val = str(v, 200); if (val) meta[str(k, 40)] = val; }
  const sections = arr(r.sections).slice(0, 60).map((s) => {
    if (!s || typeof s !== "object") return null;
    const kind = SECTION_KINDS.includes(s.kind) ? s.kind : arr(s.items).length ? "list" : arr(s.rows).length ? "table" : "text";
    const out = { kind, title: str(s.title, 160) };
    if (kind === "text" || kind === "quote") out.md = text(s.md ?? s.text);
    if (kind === "steps" || kind === "list") out.items = arr(s.items).slice(0, 60).map((x) => text(typeof x === "object" ? x?.text ?? x?.md : x, 1500)).filter(Boolean);
    if (kind === "facts") out.items = arr(s.items).slice(0, 40).map((x) => (Array.isArray(x) ? [str(x[0], 80), str(x[1], 300)] : x && typeof x === "object" ? [str(x.label ?? x.navn, 80), str(x.value ?? x.vaerdi, 300)] : null)).filter((x) => x && x[0] && x[1]);
    if (kind === "table") { out.head = arr(s.head).slice(0, 8).map((x) => str(x, 80)); out.rows = arr(s.rows).slice(0, 80).map((row) => arr(row).slice(0, 8).map((x) => str(x, 240))).filter((row) => row.length); }
    if (s.md && kind !== "text" && kind !== "quote") out.md = text(s.md, 4000);
    const q = str(s.image_query ?? s.billede, 80); if (q) out.imageQuery = q;
    const img = safeImg(s.image?.url ?? s.image); if (img) out.image = { url: img, credit: str(s.image?.credit, 200), source: safeUrl(s.image?.source) };
    const empty = !out.md && !(out.items || []).length && !(out.rows || []).length && !out.image && !out.imageQuery;
    return empty ? null : out;
  }).filter(Boolean);
  const cover = safeImg(r.cover?.url ?? r.cover);
  return {
    id: str(r.id, 40) || docId(), type: t, title: str(r.title ?? r.titel, 160) || DOC_TYPES[t].label, subtitle: str(r.subtitle ?? r.undertitel, 240),
    folder: str(r.folder ?? r.mappe, 60), meta, sections,
    lines: t === "tilbud" ? arr(r.lines ?? r.linjer).slice(0, 60).map((l) => ({ tekst: str(l?.tekst ?? l?.text, 200), antal: +l?.antal || 0, enhed: str(l?.enhed, 12), pris: +l?.pris || 0 })).filter((l) => l.tekst) : undefined,
    cover: cover ? { url: cover, credit: str(r.cover?.credit, 200), source: safeUrl(r.cover?.source) } : null,
    coverQuery: str(r.cover_query ?? r.forsidebillede, 80),
    sources: arr(r.sources ?? r.kilder).slice(0, 30).map((s) => ({ title: str(s?.title ?? s, 160), url: safeUrl(s?.url) })).filter((s) => s.title),
    createdAt: +r.createdAt || now, updatedAt: now,
    ...(cleanDesign(r.design) ? { design: cleanDesign(r.design) } : {}),
  };
}

/** Find JSON-objektet i et AI-svar (med eller uden kodeblok). Ren funktion. */
export function parseDocJson(answer) {
  const s = String(answer || "");
  const block = /```(?:json)?\s*([\s\S]*?)```/.exec(s)?.[1] ?? s;
  const a = block.indexOf("{"), b = block.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(block.slice(a, b + 1)); } catch {}
  try { return JSON.parse(block.slice(a, b + 1).replace(/,\s*([}\]])/g, "$1")); } catch { return null; }
}

const kr = (n) => (Math.round(n * 100) / 100).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Tilbuddets summer. Ren funktion. */
export function offerTotals(lines = [], momsPct = 25) {
  const sub = lines.reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0), moms = sub * momsPct / 100;
  return { sub, moms, total: sub + moms };
}

const figure = (im, cls = "") => (im?.url ? `<figure class="${cls}"><img src="${esc(im.url)}" alt="" loading="lazy"/>${im.credit ? `<figcaption>Foto: ${esc(im.credit)}${im.source ? ` · <a href="${esc(im.source)}">kilde</a>` : ""}</figcaption>` : ""}</figure>` : "");
function sectionHtml(s, i, doc) {
  const h = s.title ? `<h2>${esc(s.title)}</h2>` : "";
  const body = s.md ? `<div class="md">${md(s.md)}</div>` : "";
  let core = "";
  if (s.kind === "steps") core = `<ol class="steps">${s.items.map((x) => `<li><div>${md(x)}</div></li>`).join("")}</ol>`;
  else if (s.kind === "list") core = `<ul class="${doc.type === "opskrift" ? "ingredients" : "list"}">${s.items.map((x) => `<li>${md(x)}</li>`).join("")}</ul>`;
  else if (s.kind === "facts") core = `<dl class="facts">${s.items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
  else if (s.kind === "table") core = `<table>${s.head?.length ? `<thead><tr>${s.head.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead>` : ""}<tbody>${s.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  else if (s.kind === "quote") return `<section class="sec quote">${h}<blockquote>${md(s.md || "")}</blockquote></section>`;
  const brk = doc.type === "bog" || doc.type === "oplaeg" ? " page" : "";
  return `<section class="sec ${s.kind}${brk}" id="s${i}">${h}${figure(s.image, "inline")}${s.kind === "text" ? body : core + body}</section>`;
}

const CSS = `
*{box-sizing:border-box} html{-webkit-text-size-adjust:100%}
body{margin:0;background:#fff;color:#1b1f24;font:16px/1.6 Georgia,"Iowan Old Style","Times New Roman",serif}
.doc{max-width:780px;margin:0 auto;padding:36px 28px 60px}
h1,h2,h3,.kicker,.meta,dt,th,figcaption,.toc,.totals,.foot{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
.kicker{font-size:12.5px;letter-spacing:.04em;color:#5b6570;margin:0 0 6px}
h1{font-size:34px;line-height:1.15;margin:0 0 8px;letter-spacing:-.01em} .sub{font-size:18px;color:#48515b;margin:0 0 14px}
h2{font-size:21px;line-height:1.25;margin:30px 0 10px} h3{font-size:17px;margin:20px 0 6px}
p{margin:0 0 12px} a{color:#1456a8} ul,ol{padding-left:22px;margin:0 0 12px} li{margin:4px 0}
.meta{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 18px;padding:0;list-style:none}
.meta li{background:#f2f4f6;border-radius:999px;padding:5px 12px;font-size:13.5px;margin:0} .meta b{font-weight:600}
figure{margin:0 0 18px} figure img{display:block;width:100%;border-radius:10px;max-height:min(460px,52vh);object-fit:cover}
figure.inline img{max-height:320px} figcaption{font-size:11.5px;color:#6b7480;margin-top:5px}
.steps{list-style:none;padding:0;counter-reset:s} .steps>li{counter-increment:s;display:grid;grid-template-columns:38px 1fr;gap:10px;margin:0 0 12px}
.steps>li::before{content:counter(s);width:30px;height:30px;border-radius:50%;background:#1b1f24;color:#fff;display:grid;place-items:center;font:600 14px -apple-system,"Segoe UI",Arial,sans-serif;margin-top:2px}
.ingredients{list-style:none;padding:14px 18px;background:#f7f5ef;border-radius:12px;columns:2;column-gap:28px} .ingredients li{break-inside:avoid;padding:3px 0;border-bottom:1px dotted #d9d4c6}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:0 0 14px} .facts div{border:1px solid #e3e6ea;border-radius:10px;padding:10px 12px}
dt{font-size:12px;color:#5b6570} dd{margin:2px 0 0;font:600 17px -apple-system,"Segoe UI",Arial,sans-serif}
table{width:100%;border-collapse:collapse;margin:0 0 14px;font:14px/1.45 -apple-system,"Segoe UI",Arial,sans-serif} th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #e3e6ea;vertical-align:top} th{font-size:12.5px;color:#48515b;border-bottom:2px solid #1b1f24}
td.n,th.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
blockquote{margin:16px 0;padding:6px 0 6px 18px;border-left:3px solid #1b1f24;font-size:19px;font-style:italic}
.toc{margin:22px 0;padding:16px 20px;background:#f2f4f6;border-radius:12px} .toc ol{margin:6px 0 0} .toc a{color:inherit;text-decoration:none}
.totals{margin:8px 0 18px auto;width:min(320px,100%);font-size:14.5px} .totals div{display:flex;justify-content:space-between;padding:5px 0} .totals .sum{border-top:2px solid #1b1f24;font-weight:700;font-size:17px;margin-top:4px;padding-top:8px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:14px 0 20px;font:14px/1.5 -apple-system,"Segoe UI",Arial,sans-serif} .parties small{display:block;color:#5b6570}
.sources{font:13px/1.5 -apple-system,"Segoe UI",Arial,sans-serif;color:#48515b} .foot{margin-top:34px;padding-top:12px;border-top:1px solid #e3e6ea;font-size:11.5px;color:#7a838d}
.cover{min-height:70vh;display:flex;flex-direction:column;justify-content:center} .t-bog .cover h1,.t-oplaeg .cover h1{font-size:44px}
.t-salgsopstilling .hero img{max-height:520px} .t-salgsopstilling .price{font:700 26px -apple-system,"Segoe UI",Arial,sans-serif;margin:4px 0 12px}
.t-oplaeg .sec{min-height:60vh;display:flex;flex-direction:column;justify-content:center} .t-oplaeg h2{font-size:30px}
@media (max-width:560px){.doc{padding:22px 16px 40px} h1{font-size:27px} .ingredients{columns:1} .parties{grid-template-columns:1fr}}
@page{size:A4;margin:18mm 16mm}
@media print{.doc{max-width:none;padding:0} h2{break-after:avoid} figure,.steps>li,.facts div,tr,blockquote{break-inside:avoid} .page{break-before:page} .cover{min-height:240mm;break-after:page} a{color:inherit;text-decoration:none}}
`;

/** Det færdige dokument som én selvstændig HTML-side (til preview, print og download). Ren funktion. */
export function docHtml(doc, { company = null, customer = null } = {}) {
  const T = DOC_TYPES[doc.type] || DOC_TYPES.rapport;
  const date = new Date(doc.createdAt || Date.now()).toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" });
  const meta = Object.entries(doc.meta || {});
  const metaHtml = meta.length ? `<ul class="meta">${meta.map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join("")}</ul>` : "";
  const long = doc.type === "bog" || (doc.sections.length > 5 && ["guide", "analyse", "rapport", "metode"].includes(doc.type));
  const toc = long ? `<nav class="toc"><b>Indhold</b><ol>${doc.sections.map((s, i) => (s.title ? `<li><a href="#s${i}">${esc(s.title)}</a></li>` : "")).join("")}</ol></nav>` : "";
  const head = `<p class="kicker">${esc(T.label)} · ${esc(date)}</p><h1>${esc(doc.title)}</h1>${doc.subtitle ? `<p class="sub">${esc(doc.subtitle)}</p>` : ""}`;
  let top;
  if (doc.type === "bog" || doc.type === "oplaeg") top = `<header class="cover">${figure(doc.cover)}${head}${metaHtml}</header>${toc}`;
  else if (doc.type === "salgsopstilling") top = `<header>${figure(doc.cover, "hero")}${head}${doc.meta?.Pris ? `<p class="price">${esc(doc.meta.Pris)}</p>` : ""}${metaHtml}</header>`;
  else if (doc.type === "tilbud") {
    const c = company || {}, k = customer || {};
    top = `<header>${head}<div class="parties"><div><small>Fra</small><b>${esc(c.navn || "")}</b><br>${esc(c.adresse || "")}${c.cvr ? `<br>CVR ${esc(c.cvr)}` : ""}${c.tlf ? `<br>${esc(c.tlf)}` : ""}${c.email ? `<br>${esc(c.email)}` : ""}</div>
      <div><small>Til</small><b>${esc(k.navn || doc.meta?.Kunde || "")}</b><br>${esc(k.adresse || "")}${k.email ? `<br>${esc(k.email)}` : ""}</div></div>${metaHtml}</header>`;
  } else top = `<header>${head}${metaHtml}${figure(doc.cover)}</header>${toc}`;
  let offer = "";
  if (doc.type === "tilbud" && doc.lines?.length) {
    const t = offerTotals(doc.lines);
    offer = `<table><thead><tr><th>Beskrivelse</th><th class="n">Antal</th><th class="n">Pris</th><th class="n">Beløb</th></tr></thead><tbody>${doc.lines.map((l) => `<tr><td>${esc(l.tekst)}</td><td class="n">${esc(String(l.antal).replace(".", ","))} ${esc(l.enhed || "")}</td><td class="n">${kr(l.pris)}</td><td class="n">${kr(l.antal * l.pris)}</td></tr>`).join("")}</tbody></table>
      <div class="totals"><div><span>I alt ekskl. moms</span><span>${kr(t.sub)} kr.</span></div><div><span>Moms 25 %</span><span>${kr(t.moms)} kr.</span></div><div class="sum"><span>I alt</span><span>${kr(t.total)} kr.</span></div></div>`;
  }
  const src = doc.sources?.length ? `<section class="sec sources"><h2>Kilder</h2><ol>${doc.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}">${esc(s.title)}</a>` : esc(s.title)}</li>`).join("")}</ol></section>` : "";
  return `<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)}</title><style>${CSS}</style>${doc.design ? `<style>${designCss(doc.design)}</style>` : ""}</head>
<body><article class="doc t-${esc(doc.type)}">${top}${offer}${doc.sections.map((s, i) => sectionHtml(s, i, doc)).join("")}${src}<p class="foot">Lavet med Jarvis · ${esc(date)}</p></article></body></html>`;
}

/** Kort beskrivelse til kortet i chatten og listen. Ren funktion. */
export function docSummary(doc) {
  const words = doc.sections.reduce((n, s) => n + [s.md, ...(s.items || []).flat(), ...(s.rows || []).flat()].join(" ").split(/\s+/).filter(Boolean).length, 0);
  const imgs = doc.sections.filter((s) => s.image).length + (doc.cover ? 1 : 0);
  return `${(DOC_TYPES[doc.type] || DOC_TYPES.rapport).label} · ${doc.sections.length} afsnit · ca. ${Math.max(1, Math.round(words / 250))} ${Math.round(words / 250) > 1 ? "sider" : "side"}${imgs ? ` · ${imgs} ${imgs > 1 ? "billeder" : "billede"}` : ""}`;
}

/** Hvilken dokumenttype beder brugeren om? null = ikke et dokument. Ren funktion. */
export function guessDocType(textIn) {
  const t = String(textIn || "").toLowerCase();
  if (/\bopskrift/.test(t)) return "opskrift";
  if (/\b(e-?bog|bog|kapitler)\b/.test(t)) return "bog";
  if (/salgsopstilling|boligannonce|salgsannonce/.test(t)) return "salgsopstilling";
  if (/\bindsigelse/.test(t)) return "indsigelse";
  if (/\b(anke|anker|ankeskrift)\b/.test(t)) return "anke";
  if (/\bklage\b|\bklagen\b/.test(t)) return "klage";
  if (/indsigtsanmodning|gdpr.?indsigt|indsigt i (mine|hvad)/.test(t)) return "gdpr_indsigt";
  if (/påkrav|brev til (udlejer|arbejdsgiver|modpart|sælger|firma)/.test(t)) return "juridisk_brev";
  if (/\btilbud\b/.test(t) && !/tilbudsavis/.test(t)) return "tilbud";
  if (/\b(oplæg|præsentation|pitch|slides)\b/.test(t)) return "oplaeg";
  if (/\b(guide|vejledning|manual|sådan gør|trin for trin|tjekliste)\b/.test(t)) return "guide";
  if (/\banalyse/.test(t)) return "analyse";
  if (/\b(rapport|notat|redegørelse)\b/.test(t)) return "rapport";
  return null;
}
