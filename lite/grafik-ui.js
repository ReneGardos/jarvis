// Siden "Design-studie" (som Canva): skabeloner, formater, frit placerede elementer, flere sider, billeder, fortryd,
// eksport til rigtig PDF og PNG – og Jarvis designer og retter med stemmen, mens du taler (live-voice.js).
import { ic } from "./icons.js";
import { guessFormat } from "./bord-design.js";
import { esc, generate } from "./core.js";
import { ANIMS, FONTS, FORMATS, ICONS, SHAPES, alignEls, applyBrand, applyOps, boundsOf, cleanDesign, corners, designIntent, designPrompt, distributeEls, dragEl, findEl, groupIds, moveLayer, newEl, newId, pageDur, parseJson, partialEls, pick, reformat, removeBg, safeLink, wantsDesign } from "./grafik.js";
import { PALETTES, TEMPLATES, docToDesign, fromTemplate, recolor } from "./grafik-templates.js";
import { drawEl, drawPage, textHeight } from "./grafik-render.js";
import { register, queue } from "./live-voice.js";

export { wantsDesign };
const KEY = "jarvis_grafik", CUR = "jarvis_grafik_cur";
let root = null, deps = { voiceTap: () => {}, voiceOn: () => false, stopVoice: () => {} };
let all = null, cur = null, pageIdx = 0, sel = "", undoS = [], redoS = [], mode = "gallery", palette = "hav", preview = null, status = "", pending = 0;
let multi = new Set(), multiMode = false, tab = "props", brandOpen = false;   // flere valgt · "Vælg flere" på telefon · panel: props | elements | layers
const BRAND = "jarvis_brand";
const loadBrand = () => { try { return JSON.parse(localStorage.getItem(BRAND) || "null") || { colors: [], head: "", body: "", logo: "" }; } catch { return { colors: [], head: "", body: "", logo: "" }; } };
let brand = loadBrand();
const saveBrand = () => { try { localStorage.setItem(BRAND, JSON.stringify(brand)); } catch { setStatus("⚠️ Logoet er for stort til at gemme på enheden"); } };
/** Det valgte: ét element, dets gruppe eller flere. */
const selIds = () => (multi.size ? [...multi] : sel ? [sel] : []);
function selectOne(id) { sel = id || ""; multi = new Set(id && cur ? groupIds(cur.pages[pageIdx], id) : []); if (multi.size <= 1) multi.clear(); }
const images = new Map(), loading = new Map();
const q = queue();

const R = () => (root && root.isConnected ? root : (root = document.querySelector(".gfx")));
export const live = () => !!R();
register({ name: "grafik", live, hear: (t) => { hear(t); }, phase: () => micState(),
  vocab: () => `Vi designer i Design-studiet. Lav en plakat til julefrokosten, en flyer, et Instagram-opslag. Gør titlen større og guld, skift baggrunden, tilføj et billede, et logo, en QR-kode. Lav en side mere. Gem som PDF, gem som video.${cur?.title ? " Designet hedder " + cur.title + "." : ""}` });

// ---------- Lager (på enheden) ----------
function load() {
  if (all) return all;
  try { all = (JSON.parse(localStorage.getItem(KEY) || "[]") || []).map((d) => cleanDesign(d, d.updatedAt)); } catch { all = []; }
  let id = ""; try { id = localStorage.getItem(CUR) || ""; } catch {}
  cur = all.find((d) => d.id === id) || null;
  return all;
}
let saveT = 0;
// Nyt fra et fælles projekt (projekt.js har skrevet i lageret): læs igen, men behold det, der er rettet her og ikke gemt endnu
if (typeof window !== "undefined") addEventListener("jarvis:designs-synced", () => { if (!all) return; const c = saveT ? cur : null; all = null; load(); if (c) { cur = c; persist(); } else if (R()) { try { cur && mode === "edit" ? (fetchImages(), paint()) : gallery(); } catch {} } });
function persist() {
  if (!cur) return;
  load();
  const i = all.findIndex((d) => d.id === cur.id);
  if (i >= 0) all[i] = cur; else all.unshift(cur);
  all.sort((a, b) => b.updatedAt - a.updatedAt); all.length = Math.min(all.length, 30);
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    saveT = 0;
    try { localStorage.setItem(KEY, JSON.stringify(all)); localStorage.setItem(CUR, cur.id); dispatchEvent(new Event("jarvis:design-changed")); }
    catch { setStatus("⚠️ Der er ikke mere plads på enheden – slet et gammelt design"); }
  }, 250);
}
function commit(next, { keepRedo = false } = {}) {
  if (cur) { undoS.push(JSON.stringify(cur)); if (undoS.length > 60) undoS.shift(); }
  if (!keepRedo) redoS = [];
  cur = { ...next, updatedAt: Date.now() }; persist(); fetchImages(); paint();
}

// ---------- Billeder ----------
function loadImg(src) {
  if (!src) return Promise.resolve(null);
  if (images.has(src)) return Promise.resolve(images.get(src));
  if (loading.has(src)) return loading.get(src);
  const p = new Promise((res) => {
    const im = new Image();
    if (/^https:/.test(src)) im.crossOrigin = "anonymous";
    im.onload = () => { images.set(src, im); loading.delete(src); res(im); draw(); };
    im.onerror = () => { loading.delete(src); res(null); };
    im.src = src;
  });
  loading.set(src, p); return p;
}
/** Find gratis fotos til elementer med søgeord (og indlæs alle billeder). */
async function fetchImages() {
  if (!cur) return;
  const todo = [];
  for (const p of cur.pages) for (const e of p.els) if (e.type === "image") { if (e.src) loadImg(e.src); else if (e.query && !e._asked) todo.push(e); }
  if (!todo.length) return;
  const { findImage } = await import("./docs-make.js");
  for (const e of todo) e._asked = true;
  await Promise.all(todo.map(async (e) => {
    const im = await findImage(e.query);
    if (!im || !cur) return;
    const hit = findEl(cur, e.id); if (!hit) return;
    hit.el.src = im.url; hit.el.credit = im.credit; persist(); loadImg(im.url);
  }));
}
function shrink(file, max = 1600) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = () => rej(new Error("Kunne ikke læse billedet"));
    fr.onload = () => { const im = new Image(); im.onerror = () => rej(new Error("Ikke et billede")); im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height)), cv = document.createElement("canvas");
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
      res({ src: cv.toDataURL("image/jpeg", 0.86), w: cv.width, h: cv.height });
    }; im.src = fr.result; };
    fr.readAsDataURL(file);
  });
}

// ---------- Side ----------
export function renderGrafik(view, d = {}) {
  deps = { ...deps, ...d };
  load();
  view.innerHTML = `<section class="gfx" aria-label="Design-studie"><div id="gfxBody"></div>
    <div class="gfx-bar">
      <button type="button" class="sk-mic" id="gfxMic" aria-label="Tal til Jarvis">${ic("mic", 18)} <span>Tal</span></button>
      <span class="sk-status" id="gfxStatus" role="status"></span>
    </div>
    <form class="sk-say" id="gfxForm"><input id="gfxInput" autocomplete="off" placeholder="Sig eller skriv: lav en flyer til julefrokost · gør titlen større · brug rød · gem som pdf"><button type="submit">Design</button></form>
  </section>`;
  root = view.querySelector(".gfx");
  root.querySelector("#gfxMic").onclick = () => deps.voiceTap();
  root.querySelector("#gfxForm").onsubmit = (e) => { e.preventDefault(); const i = root.querySelector("#gfxInput"); const t = i.value.trim(); if (!t) return; i.value = ""; hear(t); };
  if (cur && mode !== "gallery") openEditor(); else gallery();
  micState(); setStatus(status);
  return root;
}
export function micState() { const b = R()?.querySelector("#gfxMic"); if (!b) return; const on = !!deps.voiceOn(); b.classList.toggle("on", on); b.querySelector("span").textContent = on ? "Lytter" : "Tal"; }
function setStatus(t) { status = t; const el = R()?.querySelector("#gfxStatus"); if (el) el.textContent = t; }

// ---------- Galleri ----------
function thumb(design, i = 0, w = 220) {
  const f = FORMATS[design.format], k = w / f.w, cv = document.createElement("canvas");
  cv.width = Math.round(f.w * k * 1.5); cv.height = Math.round(f.h * k * 1.5);
  const c = cv.getContext("2d"); c.scale(k * 1.5, k * 1.5); drawPage(c, design.pages[i], f.w, f.h, images);
  return cv;
}
function gallery() {
  mode = "gallery"; sel = ""; multi.clear();
  const body = R()?.querySelector("#gfxBody"); if (!body) return;
  body.innerHTML = `<div class="gfx-gal">
    <h2>Design-studie</h2>
    <p class="muted">Vælg en skabelon, start fra et format – eller sig/skriv hvad du vil lave, så designer Jarvis det.</p>
    <div class="gfx-chips" role="group" aria-label="Farver">${Object.entries(PALETTES).map(([k, p]) => `<button type="button" data-pal="${k}" class="${k === palette ? "on" : ""}"><i style="background:${p.main}"></i><i style="background:${p.accent}"></i>${esc(p.label)}</button>`).join("")}</div>
    <details class="gfx-brand" id="gbBox" ${brandOpen ? "open" : ""}><summary>Dit brand (farver, skrifter, logo)</summary>
      <div class="gfx-row">${[0, 1, 2, 3].map((i) => `<label>Farve ${i + 1}<input type="color" data-bc="${i}" value="${brand.colors[i] || ["#1e66f5", "#fbc02d", "#111111", "#ffffff"][i]}"></label>`).join("")}</div>
      <div class="gfx-row"><label>Overskrifter <select id="gbHead"><option value="">–</option>${Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${brand.head === k ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label>
        <label>Brødtekst <select id="gbBody"><option value="">–</option>${Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${brand.body === k ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label></div>
      <div class="gfx-row"><label class="gfx-file">${brand.logo ? "Skift logo" : "Upload logo"}<input type="file" accept="image/*" id="gbLogo" hidden></label>${brand.logo ? `<img src="${esc(brand.logo)}" alt="Logo" class="gfx-logo"><button type="button" id="gbLogoX">Fjern logo</button>` : ""}</div>
      <p class="muted small">Brug brandet i et design: tryk på tom plads i designet → “Brug dit brand”. Logoet findes under ✨ Elementer.</p>
    </details>
    <h3>Skabeloner</h3>
    <div class="gfx-grid" id="gfxTpl">${Object.entries(TEMPLATES).map(([k, t]) => `<button type="button" class="gfx-card" data-tpl="${k}"><span class="gfx-th" data-th="${k}"></span><b>${esc(t.label)}</b><small>${esc(FORMATS[t.format].label)}</small></button>`).join("")}</div>
    <h3>Tomt design i et format</h3>
    <div class="gfx-chips">${Object.entries(FORMATS).map(([k, f]) => `<button type="button" data-fmt="${k}">${esc(f.label)}</button>`).join("")}</div>
    ${all.length ? `<h3>Mine designs</h3><div class="gfx-grid" id="gfxMine">${all.map((d) => `<div class="gfx-card"><button type="button" class="gfx-open" data-open="${esc(d.id)}"><span class="gfx-th" data-mine="${esc(d.id)}"></span><b>${esc(d.title)}</b><small>${esc(FORMATS[d.format].label)} · ${d.pages.length} ${d.pages.length > 1 ? "sider" : "side"}</small></button><button type="button" class="gfx-del" data-del="${esc(d.id)}" aria-label="Slet ${esc(d.title)}">✕</button></div>`).join("")}</div>` : ""}
  </div>`;
  body.querySelectorAll("[data-th]").forEach((s) => s.appendChild(thumb(fromTemplate(s.dataset.th, palette))));
  body.querySelectorAll("[data-mine]").forEach((s) => { const d = all.find((x) => x.id === s.dataset.mine); if (d) { s.appendChild(thumb(d)); for (const p of d.pages) for (const e of p.els) if (e.src) loadImg(e.src); } });
  body.querySelectorAll("[data-pal]").forEach((b) => (b.onclick = () => { palette = b.dataset.pal; gallery(); }));
  body.querySelector("#gbBox").ontoggle = (e) => { brandOpen = e.currentTarget.open; };
  body.querySelectorAll("[data-bc]").forEach((inp) => (inp.onchange = () => { brand.colors = [...body.querySelectorAll("[data-bc]")].map((x) => x.value); saveBrand(); }));
  body.querySelector("#gbHead").onchange = (e) => { brand.head = e.target.value; saveBrand(); };
  body.querySelector("#gbBody").onchange = (e) => { brand.body = e.target.value; saveBrand(); };
  body.querySelector("#gbLogo").onchange = async (e) => { const f = e.target.files?.[0]; if (!f) return; try { brand.logo = (await shrink(f, 700)).src; saveBrand(); gallery(); } catch (err) { setStatus("⚠️ " + err.message); } };
  body.querySelector("#gbLogoX")?.addEventListener("click", () => { brand.logo = ""; saveBrand(); gallery(); });
  body.querySelectorAll("[data-tpl]").forEach((b) => (b.onclick = () => start(fromTemplate(b.dataset.tpl, palette))));
  body.querySelectorAll("[data-fmt]").forEach((b) => (b.onclick = () => start(cleanDesign({ format: b.dataset.fmt, title: "Uden titel", pages: [{ bg: "#ffffff", els: [] }] }))));
  body.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => { cur = all.find((d) => d.id === b.dataset.open); undoS = []; redoS = []; pageIdx = 0; openEditor(); }));
  body.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { if (!confirm("Slet designet?")) return; all = all.filter((d) => d.id !== b.dataset.del); if (cur?.id === b.dataset.del) cur = null; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {} gallery(); }));
}
function start(design) { cur = null; undoS = []; redoS = []; pageIdx = 0; commit(design); undoS = []; openEditor(); }

// ---------- Editor ----------
function openEditor() {
  mode = "edit";
  const body = R()?.querySelector("#gfxBody"); if (!body || !cur) return gallery();
  body.innerHTML = `<div class="gfx-ed">
    <header class="gfx-top">
      <button type="button" class="gfx-ghost" data-a="gallery" aria-label="Til galleriet">← Designs</button>
      <input id="gfxTitle" class="gfx-title" aria-label="Titel" value="${esc(cur.title)}">
      <select id="gfxFormat" aria-label="Format">${Object.entries(FORMATS).map(([k, f]) => `<option value="${k}" ${k === cur.format ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</select>
      <span class="sk-spacer"></span>
      <button type="button" data-a="undo" title="Fortryd" aria-label="Fortryd">${ic("undo", 19)}</button>
      <button type="button" data-a="redo" title="Gentag" aria-label="Gentag">↷</button>
      <button type="button" data-a="png">PNG</button>
      <button type="button" data-a="video" title="Gem som video (MP4/WebM) med sidernes animation">🎬 Video</button>
      <button type="button" data-a="pdf" class="gfx-pdf">Gem som PDF</button>
    </header>
    <div class="gfx-tools" role="toolbar" aria-label="Tilføj">
      <button type="button" data-add="heading">Aa Overskrift</button>
      <button type="button" data-add="text">¶ Tekst</button>
      <button type="button" data-add="rect">▭ Firkant</button>
      <button type="button" data-add="ellipse">◯ Cirkel</button>
      <button type="button" data-add="triangle">△ Trekant</button>
      <button type="button" data-add="line">— Streg</button>
      <label class="gfx-file">${ic("image", 17)} Billede<input type="file" accept="image/*" id="gfxFile" hidden></label>
      <button type="button" data-a="photo">${ic("search", 17)} Foto</button>
      <button type="button" data-a="elements">${ic("spark", 17)} Elementer</button>
      <button type="button" data-a="multi" aria-pressed="false">${ic("multi", 17)} Vælg flere</button>
      <button type="button" data-a="layers">${ic("layers", 17)} Lag</button>
    </div>
    <div class="gfx-work">
      <div class="gfx-stage" id="gfxStage"><canvas id="gfxCv" aria-label="Designet – tryk for at vælge, træk for at flytte"></canvas><textarea id="gfxEdit" class="gfx-edit" hidden aria-label="Ret tekst"></textarea></div>
      <aside class="gfx-props" id="gfxProps" aria-label="Egenskaber"></aside>
    </div>
    <div class="gfx-pages" id="gfxPages" aria-label="Sider"></div>
  </div>`;
  const $b = (s) => body.querySelector(s);
  $b('[data-a="gallery"]').onclick = () => { persist(); gallery(); };
  $b("#gfxTitle").onchange = (e) => commit({ ...cur, title: e.target.value.trim().slice(0, 80) || "Uden titel" });
  $b("#gfxFormat").onchange = (e) => commit(reformat(cur, e.target.value));
  $b('[data-a="undo"]').onclick = () => q(() => act("fortryd"));
  $b('[data-a="redo"]').onclick = () => q(() => act("gentag"));
  $b('[data-a="pdf"]').onclick = () => q(() => exportPdf());
  $b('[data-a="png"]').onclick = () => q(() => exportPng());
  $b('[data-a="video"]').onclick = () => q(() => exportVideo());
  $b('[data-a="photo"]').onclick = () => { const s = prompt("Hvilket foto? (fx 'strand solnedgang')"); if (s) addPhoto(s); };
  $b('[data-a="elements"]').onclick = () => { tab = tab === "elements" ? "props" : "elements"; props(); };
  $b('[data-a="layers"]').onclick = () => { tab = tab === "layers" ? "props" : "layers"; props(); };
  $b('[data-a="multi"]').onclick = (e) => { multiMode = !multiMode; e.currentTarget.setAttribute("aria-pressed", String(multiMode)); e.currentTarget.classList.toggle("on", multiMode); setStatus(multiMode ? "Tryk på flere ting for at vælge dem" : ""); };
  body.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => addKind(b.dataset.add)));
  $b("#gfxFile").onchange = async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { const im = await shrink(f); addImage(im); } catch (err) { setStatus("⚠️ " + err.message); } };
  wireCanvas($b("#gfxCv"));
  new ResizeObserver(() => draw()).observe($b("#gfxStage"));
  fetchImages(); paint();
}
function addKind(kind) {
  const e = newEl(kind, cur.format, { colors: brand.colors.length ? brand.colors : cur.brand?.colors });
  if (!e) return;
  if (e.type === "text" && brand.head && e.size >= 40) e.font = brand.head; else if (e.type === "text" && brand.body && !/^\p{Extended_Pictographic}/u.test(e.text)) e.font = brand.body;
  const r = applyOps(cur, { page: pageIdx + 1, add: [e] }); tab = "props"; selectOne(r.added[0]); commit(r.design);
}
function addImage({ src, w, h, logo = false }) {
  tab = "props";
  const f = FORMATS[cur.format], k = logo ? Math.min((f.w * 0.22) / w, (f.h * 0.12) / h) : Math.min((f.w * 0.6) / w, (f.h * 0.6) / h);
  const m = Math.min(f.w, f.h) * 0.05;   // logoet lægges lille nederst til højre, som i Canva
  const x = logo ? f.w - w * k - m : (f.w - w * k) / 2, y = logo ? f.h - h * k - m : (f.h - h * k) / 2;
  const r = applyOps(cur, { page: pageIdx + 1, add: [{ type: "image", src, x, y, w: w * k, h: h * k, ...(logo ? { name: "Logo" } : {}) }] });
  selectOne(r.added[0]); commit(r.design);
}
function addPhoto(query) {
  const f = FORMATS[cur.format];
  const r = applyOps(cur, { page: pageIdx + 1, add: [{ type: "image", query, x: f.w * 0.15, y: f.h * 0.2, w: f.w * 0.7, h: f.h * 0.4 }] });
  selectOne(r.added[0]); commit(r.design);
}

function paint() { if (mode !== "edit") return; draw(); props(); pages(); const t = R()?.querySelector("#gfxTitle"); if (t && document.activeElement !== t) t.value = cur?.title || ""; const fs = R()?.querySelector("#gfxFormat"); if (fs) fs.value = cur?.format; }

// Lærredets mål: designet skaleres til at passe i scenen.
let view = { k: 1, dpr: 1 };
function draw() {
  const cv = R()?.querySelector("#gfxCv"), stage = R()?.querySelector("#gfxStage"); if (!cv || !stage) return;
  const d = preview || cur; if (!d) return;
  pageIdx = Math.min(pageIdx, d.pages.length - 1);
  const f = FORMATS[d.format], maxW = stage.clientWidth || 600, maxH = Math.max(260, (innerHeight || 800) * (innerWidth < 760 ? 0.55 : 0.68));
  const k = Math.min(maxW / f.w, maxH / f.h), dpr = Math.min(2, devicePixelRatio || 1);
  view = { k, dpr };
  cv.style.width = Math.round(f.w * k) + "px"; cv.style.height = Math.round(f.h * k) + "px";
  const pw = Math.round(f.w * k * dpr), ph = Math.round(f.h * k * dpr);
  if (cv.width !== pw) cv.width = pw; if (cv.height !== ph) cv.height = ph;
  const c = cv.getContext("2d");
  c.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
  // Tekstbokse vokser med teksten, så rammen passer til det, man ser (ingen fortryd-trin for det)
  for (const e of d.pages[pageIdx].els) if (e.type === "text") { const need = Math.ceil(textHeight(c, e)); if (need > e.h + 1) e.h = need; }
  drawPage(c, d.pages[pageIdx], f.w, f.h, images, playing ? playing.t : undefined);
  if (!preview && multi.size > 1) {
    const u = 1 / k; c.save(); c.strokeStyle = "#1e88ff"; c.lineWidth = 1.5 * u;
    for (const id of multi) { const m = d.pages[pageIdx].els.find((x) => x.id === id); if (!m) continue; const pts = corners(m); c.setLineDash([4 * u, 3 * u]); c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke(); }
    const bb = boundsOf([...multi].map((id) => d.pages[pageIdx].els.find((x) => x.id === id)).filter(Boolean));
    if (bb) { c.setLineDash([]); c.lineWidth = 2 * u; c.strokeRect(bb.x - 4 * u, bb.y - 4 * u, bb.w + 8 * u, bb.h + 8 * u); }
    c.restore();
  }
  const e = sel && multi.size <= 1 && d.pages[pageIdx].els.find((x) => x.id === sel);
  if (e && !preview) {
    const pts = corners(e), u = 1 / k;
    c.save(); c.strokeStyle = "#1e88ff"; c.lineWidth = 1.5 * u; c.setLineDash([5 * u, 4 * u]);
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke(); c.setLineDash([]);
    const h = handles(e);
    c.fillStyle = "#fff"; c.lineWidth = 2 * u;
    c.beginPath(); c.rect(h.se[0] - 7 * u, h.se[1] - 7 * u, 14 * u, 14 * u); c.fill(); c.stroke();
    c.beginPath(); c.moveTo((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2); c.lineTo(h.rot[0], h.rot[1]); c.stroke();
    c.beginPath(); c.arc(h.rot[0], h.rot[1], 8 * u, 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
  }
  const ed = R()?.querySelector("#gfxEdit"); if (ed && !ed.hidden) placeEditor();
}
function handles(e) {
  const pts = corners(e), u = 1 / view.k, mx = (pts[0][0] + pts[1][0]) / 2, my = (pts[0][1] + pts[1][1]) / 2;
  const a = ((e.rot || 0) * Math.PI) / 180, off = 30 * u;
  return { se: pts[2], rot: [mx + Math.sin(a) * off, my - Math.cos(a) * off] };
}

function wireCanvas(cv) {
  let drag = null, lastTap = { t: 0, id: "" };
  const at = (ev) => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) / view.k, (ev.clientY - r.top) / view.k]; };
  cv.addEventListener("pointerdown", (ev) => {
    if (!cur || preview) return;
    const p = at(ev), page = cur.pages[pageIdx], tol = 14 / view.k;
    const e = sel && page.els.find((x) => x.id === sel);
    let handle = "";
    if (e) { const h = handles(e); if (Math.hypot(p[0] - h.se[0], p[1] - h.se[1]) < tol) handle = "se"; else if (Math.hypot(p[0] - h.rot[0], p[1] - h.rot[1]) < tol) handle = "rot"; }
    if (multi.size > 1) handle = "";                     // flere valgt: kun flyt
    let target = handle ? e : pick(page, p[0], p[1], 4 / view.k);
    if (!target) { if (!(ev.shiftKey || multiMode)) { sel = ""; multi.clear(); } closeEditor(); paint(); return; }
    if (!handle) handle = "move";
    if (ev.shiftKey || ev.metaKey || multiMode) {          // vælg flere: læg til / tag fra
      const ids = groupIds(page, target.id), on = multi.has(target.id) || (sel === target.id && !multi.size);
      if (!multi.size && sel) for (const id of groupIds(page, sel)) multi.add(id);
      for (const id of ids) on ? multi.delete(id) : multi.add(id);
      sel = multi.size ? [...multi].at(-1) : ""; if (multi.size === 1) multi.clear();
      paint(); return;
    }
    if (!(multi.size > 1 && multi.has(target.id))) selectOne(target.id);
    else sel = target.id;
    closeEditor();
    cv.setPointerCapture?.(ev.pointerId);
    const together = multi.size > 1 ? [...multi] : [target.id];
    drag = { start: { ...target }, starts: together.map((id) => ({ ...page.els.find((x) => x.id === id) })), p0: p, handle, moved: false, before: JSON.stringify(cur) };
    paint(); ev.preventDefault();
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const p = at(ev), dd = [p[0] - drag.p0[0], p[1] - drag.p0[1]];
    if (!drag.moved && Math.hypot(dd[0], dd[1]) * view.k < 3) return;
    drag.moved = true;
    const f = FORMATS[cur.format];
    const next = dragEl(drag.start, drag.handle, drag.handle === "rot" ? [dd[0] * view.k, 0] : dd, { keep: drag.start.type === "image" || drag.start.type === "text", snap: 8 / view.k, page: { w: f.w, h: f.h } });
    const pg = cur.pages[pageIdx];
    if (drag.handle === "move" && drag.starts.length > 1) {          // flyt alle valgte/gruppen lige meget
      const ddx = next.x - drag.start.x, ddy = next.y - drag.start.y;
      for (const st of drag.starts) { const j = pg.els.findIndex((x) => x.id === st.id); if (j >= 0) pg.els[j] = { ...pg.els[j], x: st.x + ddx, y: st.y + ddy }; }
    } else { const i = pg.els.findIndex((x) => x.id === drag.start.id); if (i >= 0) pg.els[i] = next; }
    draw();
  });
  const end = () => {
    if (!drag) return;
    // Dobbelttryk (to tryk uden at flytte) på en tekst: skriv direkte i den
    if (!drag.moved && drag.handle === "move") {
      const now = Date.now();
      if (drag.start.type === "text" && lastTap.id === drag.start.id && now - lastTap.t < 450) { lastTap = { t: 0, id: "" }; drag = null; openTextEditor(); return; }
      lastTap = { t: now, id: drag.start.id };
    }
    if (drag.moved) { undoS.push(drag.before); if (undoS.length > 60) undoS.shift(); redoS = []; cur.updatedAt = Date.now(); persist(); props(); pages(); }
    drag = null;
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  cv.addEventListener("dblclick", () => { const e = sel && cur.pages[pageIdx].els.find((x) => x.id === sel); if (e?.type === "text") openTextEditor(); });
  if (!wiredKeys) { wiredKeys = true; addEventListener("keydown", onKey); }
}
let wiredKeys = false;
function onKey(ev) {
  if (mode !== "edit" || !R() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
  const mod = ev.metaKey || ev.ctrlKey;
  if (mod && ev.key.toLowerCase() === "z") { ev.preventDefault(); q(() => act(ev.shiftKey ? "gentag" : "fortryd")); return; }
  if (!sel) return;
  if (ev.key === "Escape") { sel = ""; multi.clear(); paint(); return; }
  const pg = cur.pages[pageIdx], e = pg.els.find((x) => x.id === sel); if (!e) return;
  if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); commit(applyOps(cur, { page: pageIdx + 1, remove: selIds() }).design); sel = ""; multi.clear(); paint(); return; }
  const step = ev.shiftKey ? 10 : 1, mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
  if (mv) { ev.preventDefault(); commit(applyOps(cur, { update: selIds().map((id) => { const x = pg.els.find((q) => q.id === id); return { id, x: x.x + mv[0], y: x.y + mv[1] }; }) }).design); }
  if (mod && ev.key.toLowerCase() === "g") { ev.preventDefault(); groupSel(!ev.shiftKey); }
}

// Ret tekst direkte på lærredet
function openTextEditor() {
  const ed = R()?.querySelector("#gfxEdit"), e = cur.pages[pageIdx].els.find((x) => x.id === sel); if (!ed || !e) return;
  ed.hidden = false; ed.value = e.text; placeEditor(); ed.focus(); ed.select();
  const done = () => { if (ed.hidden) return; const v = ed.value.trim(); ed.hidden = true; if (v && v !== e.text) commit(applyOps(cur, { update: [{ id: e.id, text: v }] }).design); else paint(); };
  ed.onblur = done;
  ed.onkeydown = (ev) => { if (ev.key === "Escape") { ed.hidden = true; paint(); } if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) ed.blur(); };
}
function placeEditor() {
  const ed = R()?.querySelector("#gfxEdit"), cv = R()?.querySelector("#gfxCv"), e = cur?.pages[pageIdx].els.find((x) => x.id === sel); if (!ed || !cv || !e) return;
  const k = view.k;
  Object.assign(ed.style, { left: cv.offsetLeft + e.x * k + "px", top: cv.offsetTop + e.y * k + "px", width: Math.max(80, e.w * k) + "px", height: Math.max(40, e.h * k) + "px",
    font: `${e.italic ? "italic " : ""}${e.weight} ${Math.max(11, e.size * k)}px ${FONTS[e.font].css}`, textAlign: e.align, color: e.color, lineHeight: e.lineHeight });
}
function closeEditor() { const ed = R()?.querySelector("#gfxEdit"); if (ed && !ed.hidden) ed.blur(); }

// Egenskaber for det valgte element (eller siden)
function groupSel(on) {
  const ids = selIds(); if (!ids.length) return;
  const g = on && ids.length > 1 ? newId("g") : "";
  commit(applyOps(cur, { update: ids.map((id) => ({ id, group: g })) }).design);
  if (!on) { multi.clear(); } setStatus(on ? `${ids.length} ting er grupperet – de flyttes sammen` : "Gruppen er opløst");
}
const ALIGN = [["left", "⇤", "Venstre"], ["center", "↔", "Midt"], ["right", "⇥", "Højre"], ["top", "⤒", "Top"], ["middle", "↕", "Midte"], ["bottom", "⤓", "Bund"]];
function alignHtml(n) {
  return `<h4>Justér ${n > 1 ? "efter hinanden" : "på siden"}</h4><div class="gfx-row gfx-align">${ALIGN.map(([k, i, t]) => `<button type="button" data-align2="${k}" title="${t}" aria-label="${t}">${i}</button>`).join("")}</div>` +
    (n > 2 ? `<div class="gfx-row"><button type="button" data-dist="x">↔ Fordel vandret</button><button type="button" data-dist="y">↕ Fordel lodret</button></div>` : "");
}
function wireAlign(box) {
  const pg = cur.pages[pageIdx], f = FORMATS[cur.format], els = selIds().map((id) => pg.els.find((x) => x.id === id)).filter(Boolean);
  box.querySelectorAll("[data-align2]").forEach((b) => (b.onclick = () => commit(applyOps(cur, { update: alignEls(els, b.dataset.align2, { w: f.w, h: f.h }) }).design)));
  box.querySelectorAll("[data-dist]").forEach((b) => (b.onclick = () => commit(applyOps(cur, { update: distributeEls(els, b.dataset.dist) }).design)));
}
const back = `<button type="button" class="gfx-back" data-gtab="props">← Tilbage</button>`;
function elementsPanel(box) {
  box.innerHTML = `${back}<h4>Tekst</h4><div class="gfx-row"><button type="button" data-k="heading">Overskrift</button><button type="button" data-k="text">Brødtekst</button></div>
    <h4>Figurer</h4><div class="gfx-icons">${[["rect", "▭"], ["ellipse", "◯"], ["triangle", "△"], ["line", "—"]].map(([k, i]) => `<button type="button" data-k="${k}" aria-label="${k}">${i}</button>`).join("")}${Object.entries(SHAPES).map(([k, l]) => `<button type="button" data-k="shape:${k}" title="${esc(l)}" aria-label="${esc(l)}"><canvas width="36" height="36" data-shp="${k}"></canvas></button>`).join("")}</div>
    <h4>Ikoner</h4><div class="gfx-icons">${ICONS.map((i) => `<button type="button" data-k="icon:${i}" aria-label="Ikon ${i}">${i}</button>`).join("")}</div>
    <h4>QR-kode</h4><div class="gfx-row"><input id="gpQrNew" placeholder="https://din-side.dk" inputmode="url"><button type="button" id="gpQrAdd">Tilføj</button></div>
    ${brand.logo ? `<h4>Dit logo</h4><button type="button" id="gpLogo" class="gfx-logobtn"><img src="${esc(brand.logo)}" alt="Logo"></button>` : ""}`;
  box.querySelectorAll("[data-shp]").forEach((cv) => { const c = cv.getContext("2d"); drawEl(c, { type: "shape", shape: cv.dataset.shp, x: 4, y: 4, w: 28, h: 28, fill: "#9aa4b2", stroke: "none", rot: 0, opacity: 1 }); });
  box.querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => addKind(b.dataset.k)));
  box.querySelector("#gpQrAdd").onclick = () => { const v = box.querySelector("#gpQrNew").value.trim(); if (v) addKind("qr:" + v); };
  box.querySelector("#gpLogo")?.addEventListener("click", () => { const im = new Image(); im.onload = () => addImage({ src: brand.logo, w: im.width, h: im.height, logo: true }); im.src = brand.logo; });
}
function layersPanel(box) {
  const pg = cur.pages[pageIdx];
  const name = (e) => e.name || (e.type === "text" ? e.text.replace(/\s+/g, " ").slice(0, 22) : { rect: "Firkant", ellipse: "Cirkel", triangle: "Trekant", line: "Streg", image: "Billede", shape: SHAPES[e.shape] || "Figur", qr: "QR-kode" }[e.type]);
  box.innerHTML = `${back}<h4>Lag (øverst først)</h4><ol class="gfx-layers">${[...pg.els].reverse().map((e) => `<li class="${selIds().includes(e.id) ? "on" : ""}"><button type="button" class="gfx-lname" data-lsel="${esc(e.id)}">${esc(name(e))}${e.group ? " ⛓" : ""}</button>
    <button type="button" data-lup="${esc(e.id)}" aria-label="Op">▲</button><button type="button" data-ldown="${esc(e.id)}" aria-label="Ned">▼</button>
    <button type="button" data-lhide="${esc(e.id)}" aria-label="${e.hidden ? "Vis" : "Skjul"}">${e.hidden ? "🙈" : "👁"}</button><button type="button" data-llock="${esc(e.id)}" aria-label="${e.lock ? "Lås op" : "Lås"}">${e.lock ? "🔒" : "🔓"}</button></li>`).join("") || "<li class=muted>Ingen elementer endnu</li>"}</ol>`;
  const setEls = (els) => { const d = { ...cur, pages: cur.pages.map((p, i) => (i === pageIdx ? { ...p, els } : p)) }; commit(d); };
  box.querySelectorAll("[data-lsel]").forEach((b) => (b.onclick = () => { selectOne(b.dataset.lsel); paint(); }));
  box.querySelectorAll("[data-lup]").forEach((b) => (b.onclick = () => setEls(moveLayer(pg.els, b.dataset.lup, "up"))));
  box.querySelectorAll("[data-ldown]").forEach((b) => (b.onclick = () => setEls(moveLayer(pg.els, b.dataset.ldown, "down"))));
  box.querySelectorAll("[data-lhide]").forEach((b) => (b.onclick = () => { const e = pg.els.find((x) => x.id === b.dataset.lhide); commit(applyOps(cur, { update: [{ id: e.id, hidden: !e.hidden }] }).design); }));
  box.querySelectorAll("[data-llock]").forEach((b) => (b.onclick = () => { const e = pg.els.find((x) => x.id === b.dataset.llock); commit(applyOps(cur, { update: [{ id: e.id, lock: !e.lock }] }).design); }));
}

function props() {
  const box = R()?.querySelector("#gfxProps"); if (!box || !cur) return;
  const wireTabs = () => box.querySelectorAll("[data-gtab]").forEach((b) => (b.onclick = () => { tab = b.dataset.gtab; props(); }));
  if (tab === "elements") { elementsPanel(box); wireTabs(); return; }
  if (tab === "layers") { layersPanel(box); wireTabs(); return; }
  const pg = cur.pages[pageIdx], e = sel && pg.els.find((x) => x.id === sel);
  if (multi.size > 1) {
    const grouped = selIds().every((id) => { const x = pg.els.find((q) => q.id === id); return x?.group && x.group === pg.els.find((q) => q.id === sel)?.group; });
    box.innerHTML = `<h4>${multi.size} valgt</h4>${alignHtml(multi.size)}
      <div class="gfx-row"><button type="button" id="gpGroup">${grouped ? "⛓ Opløs gruppe" : "⛓ Gruppér"}</button><button type="button" id="gpDupM">${ic("copy", 16)} Kopiér</button><button type="button" id="gpDelM" class="danger">${ic("trash", 16)} Slet</button></div>
      <p class="muted small">Træk i en af dem for at flytte alle. Tryk på tom plads for at fravælge.</p>`;
    wireAlign(box);
    box.querySelector("#gpGroup").onclick = () => groupSel(!grouped);
    box.querySelector("#gpDelM").onclick = () => { commit(applyOps(cur, { page: pageIdx + 1, remove: selIds() }).design); sel = ""; multi.clear(); paint(); };
    box.querySelector("#gpDupM").onclick = () => { const g = newId("g"); const add = selIds().map((id) => { const { id: _, ...x } = pg.els.find((q) => q.id === id); return { ...x, x: x.x + 24, y: x.y + 24, ...(x.group ? { group: g } : {}) }; }); const r = applyOps(cur, { page: pageIdx + 1, add }); multi = new Set(r.added); sel = r.added.at(-1); commit(r.design); };
    return;
  }
  const up = (patch) => commit(applyOps(cur, { update: [{ id: e.id, ...patch }] }).design);
  if (!e) {
    box.innerHTML = `<h4>Side ${pageIdx + 1}</h4>
      <label>Baggrund <input type="color" id="gpBg" value="${toHex(pg.bg)}"></label>
      <label class="gfx-check"><input type="checkbox" id="gpGrad" ${pg.gradient ? "checked" : ""}> Farveforløb</label>
      ${pg.gradient ? `<label>Til <input type="color" id="gpGrad2" value="${toHex(pg.gradient.to)}"></label>` : ""}
      <h4>Farver</h4><div class="gfx-chips small">${Object.entries(PALETTES).map(([k, p]) => `<button type="button" data-recolor="${k}" title="${esc(p.label)}"><i style="background:${p.main}"></i><i style="background:${p.accent}"></i></button>`).join("")}</div>
      ${brand.colors.length || brand.head || brand.body ? `<button type="button" id="gpBrand">🎨 Brug dit brand</button>` : ""}
      <h4>Animation (video)</h4><div class="gfx-row"><select id="gpAnim" aria-label="Animation">${Object.entries(ANIMS).map(([k, l]) => `<option value="${k}" ${k === (pg.anim || "none") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>${pg.anim ? `<label>Sek. <input type="number" id="gpDur" min="1.5" max="15" step="0.5" value="${pg.dur || 4}"></label><button type="button" id="gpPlay">▶ Afspil</button>` : ""}</div>
      <h4>Lav i flere formater</h4><div class="gfx-row"><select id="gpCopyFmt">${Object.entries(FORMATS).filter(([k]) => k !== cur.format).map(([k, f]) => `<option value="${k}">${esc(f.label)}</option>`).join("")}</select><button type="button" id="gpCopy">Lav kopi</button></div>
      <p class="muted small">Tryk på noget i designet for at rette det. Dobbelttryk på en tekst for at skrive i den. Shift-klik (eller Vælg flere) for at vælge flere.</p>`;
    box.querySelector("#gpBg").onchange = (ev) => commit(applyOps(cur, { page: pageIdx + 1, bg: ev.target.value, ...(pg.gradient ? { gradient: { ...pg.gradient, from: ev.target.value } } : {}) }).design);
    box.querySelector("#gpGrad").onchange = (ev) => commit(applyOps(cur, { page: pageIdx + 1, gradient: ev.target.checked ? { from: pg.bg, to: "#ffffff", angle: 160 } : null }).design);
    box.querySelector("#gpGrad2")?.addEventListener("change", (ev) => commit(applyOps(cur, { page: pageIdx + 1, gradient: { ...pg.gradient, to: ev.target.value } }).design));
    box.querySelectorAll("[data-recolor]").forEach((b) => (b.onclick = () => { commit(recolor(cur, palette, b.dataset.recolor)); palette = b.dataset.recolor; }));
    box.querySelector("#gpAnim").onchange = (ev) => { commit(applyOps(cur, { page: pageIdx + 1, anim: ev.target.value }).design); if (ev.target.value !== "none") play(); };
    box.querySelector("#gpDur")?.addEventListener("change", (ev) => commit(applyOps(cur, { page: pageIdx + 1, anim: pg.anim, dur: +ev.target.value }).design));
    box.querySelector("#gpPlay")?.addEventListener("click", () => play());
    box.querySelector("#gpBrand")?.addEventListener("click", () => { commit(applyBrand(cur, brand)); setStatus("Dit brand er brugt på designet"); });
    box.querySelector("#gpCopy").onclick = () => { const fmt = box.querySelector("#gpCopyFmt").value; persist(); const copy = { ...reformat(cur, fmt), id: newId("d"), title: `${cur.title} (${FORMATS[fmt].label})`, createdAt: Date.now() }; cur = null; undoS = []; redoS = []; pageIdx = 0; commit(copy); undoS = []; setStatus(`Kopi i ${FORMATS[fmt].label} – ret det til, hvis noget skal flyttes`); };
    return;
  }
  const common = alignHtml(1) + `<label>Link <input id="gpLink" inputmode="url" placeholder="fx din-side.dk – kan klikkes i PDF'en" value="${esc(e.link || "")}"></label>
    <label>Gennemsigtighed <input type="range" id="gpOp" min="0.1" max="1" step="0.05" value="${e.opacity}"></label>
    <div class="gfx-row"><button type="button" data-p="front" title="Læg forrest">⤒ Forrest</button><button type="button" data-p="back" title="Læg bagerst">⤓ Bagerst</button></div>
    <div class="gfx-row"><button type="button" data-p="dup">${ic("copy", 16)} Kopiér</button><button type="button" data-p="lock">${e.lock ? ic("unlock", 16) + " Lås op" : ic("lock", 16) + " Lås"}</button><button type="button" data-p="del" class="danger">${ic("trash", 16)} Slet</button></div>`;
  let html = "";
  if (e.type === "text") html = `<h4>Tekst</h4><textarea id="gpText" rows="3">${esc(e.text)}</textarea>
    <label>Skrift <select id="gpFont">${Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${k === e.font ? "selected" : ""}>${esc(f.label)}</option>`).join("")}</select></label>
    <div class="gfx-row"><label>Str. <input type="number" id="gpSize" min="6" max="400" value="${Math.round(e.size)}"></label><label>Farve <input type="color" id="gpColor" value="${toHex(e.color)}"></label></div>
    <div class="gfx-row" role="group" aria-label="Stil"><button type="button" data-p="bold" class="${e.weight >= 700 ? "on" : ""}"><b>F</b></button><button type="button" data-p="italic" class="${e.italic ? "on" : ""}"><i>K</i></button><button type="button" data-p="upper" class="${e.upper ? "on" : ""}">AA</button>
      ${["left", "center", "right"].map((a) => `<button type="button" data-align="${a}" class="${e.align === a ? "on" : ""}" aria-label="${{ left: "Venstre", center: "Midt", right: "Højre" }[a]}">${{ left: "⇤", center: "↔", right: "⇥" }[a]}</button>`).join("")}</div>
    <label>Linjeafstand <input type="range" id="gpLh" min="0.8" max="2.2" step="0.05" value="${e.lineHeight}"></label>
    <div class="gfx-row"><label class="gfx-check"><input type="checkbox" id="gpOut" ${e.outline ? "checked" : ""}> Kontur</label>${e.outline ? `<label>Farve <input type="color" id="gpOutC" value="${toHex(e.outline)}"></label><label>Bredde <input type="range" id="gpOutW" min="1" max="30" value="${Math.round(e.outlineW)}"></label>` : ""}
      <label class="gfx-check"><input type="checkbox" id="gpShadow" ${e.shadow ? "checked" : ""}> Skygge</label></div>`;
  else if (e.type === "image") html = `<h4>Billede</h4><div class="gfx-row"><label class="gfx-file">Udskift<input type="file" accept="image/*" id="gpImg" hidden></label><button type="button" data-p="fit">${e.fit === "cover" ? "Vis hele" : "Fyld ud"}</button></div>
    <label>Runde hjørner <input type="range" id="gpRad" min="0" max="${Math.round(Math.min(e.w, e.h) / 2)}" value="${e.radius || 0}"></label>
    <h4>Filtre</h4>${[["bright", "Lysstyrke"], ["contrast", "Kontrast"], ["sat", "Mætning"], ["warm", "Varme"]].map(([k, l]) => `<label>${l} <input type="range" data-flt="${k}" min="-100" max="100" value="${e.filter?.[k] || 0}"></label>`).join("")}
    <h4>Baggrund</h4><div class="gfx-row"><button type="button" id="gpRmBg">✂️ Fjern baggrund</button><label>Styrke <input type="range" id="gpRmTol" min="5" max="90" value="${rmTol}"></label></div>
    <div class="gfx-row"><label class="gfx-check"><input type="checkbox" id="gpGray" ${e.filter?.gray ? "checked" : ""}> Sort/hvid</label><button type="button" id="gpFltX">Nulstil</button></div>
    ${e.credit ? `<p class="muted small">Foto: ${esc(e.credit)}</p>` : ""}`;
  else if (e.type === "qr") html = `<h4>QR-kode</h4><label>Link eller tekst <input id="gpQr" value="${esc(e.data)}"></label><div class="gfx-row"><label>Farve <input type="color" id="gpFill" value="${toHex(e.fill)}"></label><label>Baggrund <input type="color" id="gpQrBg" value="${toHex(e.bg)}"></label></div>`;
  else if (e.type === "shape") html = `<h4>Figur</h4><label>Form <select id="gpShape">${Object.entries(SHAPES).map(([k, l]) => `<option value="${k}" ${k === e.shape ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
    <div class="gfx-row"><label>Fyld <input type="color" id="gpFill" value="${toHex(e.fill)}"></label><label>Kant <input type="color" id="gpStroke" value="${toHex(e.stroke === "none" ? "#111111" : e.stroke)}"></label></div>
    <label>Kantbredde <input type="range" id="gpSw" min="0" max="40" value="${e.strokeW || 0}"></label>`;
  else html = `<h4>${{ rect: "Firkant", ellipse: "Cirkel", triangle: "Trekant", line: "Streg" }[e.type]}</h4>
    <div class="gfx-row">${e.type !== "line" ? `<label>Fyld <input type="color" id="gpFill" value="${toHex(e.fill)}"></label>` : ""}<label>Kant <input type="color" id="gpStroke" value="${toHex(e.stroke === "none" ? "#111111" : e.stroke)}"></label></div>
    <label>Kantbredde <input type="range" id="gpSw" min="0" max="40" value="${e.strokeW || 0}"></label>
    ${e.type === "rect" ? `<label>Runde hjørner <input type="range" id="gpRad" min="0" max="${Math.round(Math.min(e.w, e.h) / 2)}" value="${e.radius || 0}"></label>` : ""}`;
  box.innerHTML = html + common;
  const $p = (s) => box.querySelector(s);
  $p("#gpText")?.addEventListener("change", (ev) => up({ text: ev.target.value }));
  $p("#gpFont")?.addEventListener("change", (ev) => up({ font: ev.target.value }));
  $p("#gpSize")?.addEventListener("change", (ev) => up({ size: +ev.target.value }));
  $p("#gpColor")?.addEventListener("change", (ev) => up({ color: ev.target.value }));
  $p("#gpLh")?.addEventListener("change", (ev) => up({ lineHeight: +ev.target.value }));
  $p("#gpFill")?.addEventListener("change", (ev) => up({ fill: ev.target.value }));
  $p("#gpStroke")?.addEventListener("change", (ev) => up({ stroke: ev.target.value, strokeW: e.strokeW || 3 }));
  $p("#gpSw")?.addEventListener("change", (ev) => up({ strokeW: +ev.target.value }));
  $p("#gpRad")?.addEventListener("change", (ev) => up({ radius: +ev.target.value }));
  $p("#gpOp")?.addEventListener("change", (ev) => up({ opacity: +ev.target.value }));
  $p("#gpOut")?.addEventListener("change", (ev) => up({ outline: ev.target.checked ? "#000000" : "none" }));
  $p("#gpOutC")?.addEventListener("change", (ev) => up({ outline: ev.target.value }));
  $p("#gpOutW")?.addEventListener("change", (ev) => up({ outlineW: +ev.target.value }));
  $p("#gpShadow")?.addEventListener("change", (ev) => up({ shadow: ev.target.checked }));
  box.querySelectorAll("[data-flt]").forEach((r) => (r.onchange = () => up({ filter: { ...(e.filter || {}), [r.dataset.flt]: +r.value } })));
  $p("#gpGray")?.addEventListener("change", (ev) => up({ filter: { ...(e.filter || {}), gray: ev.target.checked } }));
  $p("#gpFltX")?.addEventListener("click", () => up({ filter: null }));
  $p("#gpRmTol")?.addEventListener("change", (ev) => { rmTol = +ev.target.value; });
  $p("#gpRmBg")?.addEventListener("click", () => q(async () => {
    setStatus("Fjerner baggrunden …");
    try { const src = await cutOut(e.src || images.get(e.src)?.src, rmTol); if (!src) return; up({ src, query: "", fit: "contain" }); setStatus("Baggrunden er fjernet – fortryd, hvis det blev for meget, og prøv med lavere styrke"); }
    catch (err) { setStatus("⚠️ " + (err.message || err)); }
  }));
  $p("#gpLink")?.addEventListener("change", (ev) => { const v = ev.target.value.trim(), l = safeLink(v); if (v && !l) return setStatus("⚠️ Det ligner ikke et link (fx din-side.dk, navn@mail.dk eller et telefonnummer)"); up({ link: l || null }); if (l) setStatus("Link sat – det kan klikkes i PDF'en"); });
  $p("#gpQr")?.addEventListener("change", (ev) => up({ data: ev.target.value }));
  $p("#gpQrBg")?.addEventListener("change", (ev) => up({ bg: ev.target.value }));
  $p("#gpShape")?.addEventListener("change", (ev) => up({ shape: ev.target.value }));
  wireAlign(box);
  $p("#gpImg")?.addEventListener("change", async (ev) => { const f = ev.target.files?.[0]; if (!f) return; try { const im = await shrink(f); up({ src: im.src, query: "" }); } catch (err) { setStatus("⚠️ " + err.message); } });
  box.querySelectorAll("[data-align]").forEach((b) => (b.onclick = () => up({ align: b.dataset.align })));
  box.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => {
    const a = b.dataset.p;
    if (a === "bold") up({ weight: e.weight >= 700 ? 400 : 700 });
    if (a === "italic") up({ italic: !e.italic });
    if (a === "upper") up({ upper: !e.upper });
    if (a === "fit") up({ fit: e.fit === "cover" ? "contain" : "cover" });
    if (a === "front") up({ front: true });
    if (a === "back") up({ back: true });
    if (a === "lock") up({ lock: !e.lock });
    if (a === "del") { commit(applyOps(cur, { page: pageIdx + 1, remove: [e.id] }).design); sel = ""; multi.clear(); paint(); }
    if (a === "dup") { const { id, ...rest } = e; const r = applyOps(cur, { page: pageIdx + 1, add: [{ ...rest, x: e.x + 20, y: e.y + 20 }] }); sel = r.added[0] || ""; commit(r.design); }
  }));
}
const toHex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? "#" + c.slice(1).split("").map((x) => x + x).join("") : /^#[0-9a-f]{8}$/i.test(c) ? c.slice(0, 7) : "#ffffff");

// Sider
function pages() {
  const box = R()?.querySelector("#gfxPages"); if (!box || !cur) return;
  box.innerHTML = cur.pages.map((p, i) => `<button type="button" class="gfx-pg ${i === pageIdx ? "on" : ""}" data-pg="${i}" aria-label="Side ${i + 1}"><span data-pth="${i}"></span><small>${i + 1}</small></button>`).join("") +
    `<button type="button" class="gfx-pg add" data-pa="add" aria-label="Ny side">＋</button>${cur.pages.length > 1 ? `<button type="button" class="gfx-pg add" data-pa="dup" aria-label="Kopiér siden">⧉</button><button type="button" class="gfx-pg add" data-pa="del" aria-label="Slet siden">🗑</button>` : `<button type="button" class="gfx-pg add" data-pa="dup" aria-label="Kopiér siden">⧉</button>`}`;
  box.querySelectorAll("[data-pth]").forEach((s) => s.appendChild(thumb(cur, +s.dataset.pth, 70)));
  box.querySelectorAll("[data-pg]").forEach((b) => (b.onclick = () => { pageIdx = +b.dataset.pg; sel = ""; multi.clear(); paint(); }));
  box.querySelectorAll("[data-pa]").forEach((b) => (b.onclick = () => {
    const a = b.dataset.pa;
    if (a === "add") { const r = applyOps(cur, { page: pageIdx + 1, newPage: { bg: cur.pages[pageIdx].bg, els: [] } }); pageIdx = r.page; commit(r.design); }
    if (a === "dup") { const src = cur.pages[pageIdx]; const r = applyOps(cur, { page: pageIdx + 1, newPage: { ...src, id: "", els: src.els.map(({ id, ...x }) => x) } }); pageIdx = r.page; commit(r.design); }
    if (a === "del" && confirm(`Slet side ${pageIdx + 1}?`)) { const r = applyOps(cur, { deletePage: pageIdx + 1 }); pageIdx = Math.max(0, pageIdx - 1); commit(r.design); }
  }));
}

// ---------- Det René siger (tale eller tekst) ----------
export function hear(text, { quiet = false } = {}) {
  const t = String(text || "").trim(); if (!t) return Promise.resolve();
  if (!quiet) setStatus(`“${t}”`);
  pending++;
  return q(async () => { try { await act(t); } catch (e) { setStatus("⚠️ " + (e.message || e)); } finally { pending--; } });
}

async function act(text) {
  const it = designIntent(text);
  if (it.mode === "none") return;
  if (it.mode === "stop") { deps.stopVoice?.(); return setStatus("Stoppet. Tryk Tal for at fortsætte."); }
  if (it.mode === "undo") { const prev = undoS.pop(); if (!prev) return setStatus("Intet at fortryde"); redoS.push(JSON.stringify(cur)); cur = JSON.parse(prev); persist(); sel = ""; multi.clear(); paint(); return setStatus("Fortrudt"); }
  if (it.mode === "redo") { const nx = redoS.pop(); if (!nx) return setStatus("Intet at gentage"); undoS.push(JSON.stringify(cur)); cur = JSON.parse(nx); persist(); paint(); return setStatus("Gentaget"); }
  if (it.mode === "new") { persist(); cur = null; gallery(); return setStatus("Vælg en skabelon – eller sig, hvad du vil lave"); }
  if (it.mode === "pdf") return exportPdf();
  if (it.mode === "png") return exportPng();
  if (it.mode === "video") return exportVideo();
  if (it.mode === "print") return exportPdf();
  if (it.mode === "next" || it.mode === "prev") { if (!cur) return; pageIdx = Math.max(0, Math.min(cur.pages.length - 1, pageIdx + (it.mode === "next" ? 1 : -1))); sel = ""; multi.clear(); paint(); return setStatus(`Side ${pageIdx + 1} af ${cur.pages.length}`); }
  if (it.mode === "format" && cur) { commit(reformat(cur, it.format)); return setStatus(`Format: ${FORMATS[it.format].label}`); }
  return askAi(text);
}

/** AI'en: et helt nyt design (fra galleriet eller "lav en …"), ellers små ændringer i det, der er. Vises mens den skriver. */
async function askAi(text) {
  const fresh = !cur || mode === "gallery" || wantsDesign(text) || !cur.pages.some((p) => p.els.length);
  const base = fresh ? cleanDesign({ format: guessFormat(text) || cur?.format || "a4", title: "Nyt design", pages: [{ bg: "#ffffff", els: [] }] }) : cur;
  if (fresh && mode === "gallery") { cur = base; openEditor(); }
  setStatus(fresh ? "Jarvis designer …" : "Jarvis retter …");
  let shown = 0;
  const onToken = (full) => {
    const els = partialEls(full); if (els.length <= shown) return;
    shown = els.length;
    const fm = full.match(/"format"\s*:\s*"(\w+)"/), bg = full.match(/"bg"\s*:\s*"(#[0-9a-fA-F]{3,8})"/);
    const b = fresh && fm && FORMATS[fm[1]] ? { ...base, format: fm[1] } : base;
    const r = fresh ? applyOps(b, { page: 1, ...(bg ? { bg: bg[1] } : {}), add: els }) : applyOps(b, { page: pageIdx + 1, add: els.filter((e) => !findEl(b, e.id)) });
    preview = r.design; sel = ""; multi.clear(); draw();
  };
  let raw = "";
  try { raw = await generate(designPrompt(base, text, { pageIdx: fresh ? 0 : pageIdx, fresh }), { json: true, temperature: fresh ? 0.7 : 0.4, max_tokens: fresh ? 4000 : 2500, onToken }); }
  catch (e) { preview = null; draw(); return setStatus("⚠️ AI'en svarede ikke: " + (e.message || e)); }
  preview = null;
  const ops = parseJson(raw);
  if (!ops) { draw(); return setStatus("Jeg forstod ikke svaret – sig det gerne igen"); }
  const r = applyOps(base, fresh ? { ...ops, pages: ops.pages || [{ els: ops.add || [], bg: ops.bg }] } : { page: pageIdx + 1, ...ops });
  if (fresh) { pageIdx = 0; sel = ""; multi.clear(); }
  else pageIdx = r.page;
  if (!fresh && r.changed.length === 1 && !r.added.length) sel = r.changed[0];
  commit(r.design);
  if (fresh) undoS = [];
  setStatus(fresh ? `Færdigt: ${r.design.title} – sig hvad der skal ændres` : r.added.length || r.changed.length ? "Rettet" : "Ingen ændringer");
}


// ---------- Eksport ----------
async function ready() {
  const srcs = cur.pages.flatMap((p) => p.els.filter((e) => e.type === "image" && e.src).map((e) => e.src));
  await Promise.race([Promise.all(srcs.map(loadImg)), new Promise((r) => setTimeout(r, 8000))]);
}
async function exportPdf() {
  if (!cur) return setStatus("Vælg eller lav et design først");
  setStatus("Laver PDF …"); await ready();
  const X = await import("./grafik-pdf.js");
  const bytes = await X.toPdf(cur, images, { onPage: (i, n) => setStatus(`Laver PDF … side ${i + 1} af ${n}`) });
  const how = await X.saveFile(new Blob([bytes], { type: "application/pdf" }), X.fileBase(cur) + ".pdf");
  lastExport = { kind: "pdf", bytes: bytes.length, pages: cur.pages.length };
  setStatus(how === "cancelled" ? "PDF ikke gemt" : `PDF gemt: ${X.fileBase(cur)}.pdf (${cur.pages.length} ${cur.pages.length > 1 ? "sider" : "side"}, ${FORMATS[cur.format].mm.join(" × ")} mm)`);
}
async function exportPng() {
  if (!cur) return setStatus("Vælg eller lav et design først");
  setStatus("Laver billede …"); await ready();
  const X = await import("./grafik-pdf.js");
  const blob = await X.toPng(cur, pageIdx, images);
  await X.saveFile(blob, `${X.fileBase(cur)}${cur.pages.length > 1 ? "-side-" + (pageIdx + 1) : ""}.png`);
  lastExport = { kind: "png", bytes: blob.size };
  setStatus("Billedet er gemt");
}
let lastExport = null;
async function exportVideo() {
  if (!cur) return setStatus("Vælg eller lav et design først");
  const X = await import("./grafik-pdf.js");
  if (!X.videoType()) return setStatus("⚠️ Denne browser kan ikke lave video – prøv i Chrome, Edge eller Safari");
  // uden animation får siderne "Tone frem", så videoen ikke bare er stillbilleder
  if (!cur.pages.some((p) => p.anim)) commit({ ...cur, pages: cur.pages.map((p) => ({ ...p, anim: "rise", dur: 4 })) });
  setStatus("Laver video …"); await ready();
  const secs = cur.pages.reduce((a, p) => a + pageDur(p), 0);
  const blob = await X.toVideo(cur, images, { onProgress: (f) => setStatus(`Laver video … ${Math.round(f * secs)} af ${Math.round(secs)} sek.`) });
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const how = await X.saveFile(blob, `${X.fileBase(cur)}.${ext}`);
  lastExport = { kind: "video", bytes: blob.size, type: blob.type, secs };
  setStatus(how === "cancelled" ? "Video ikke gemt" : `Video gemt: ${X.fileBase(cur)}.${ext} (${Math.round(secs)} sek.)`);
}

// ---------- Afspil animationen i editoren ----------
let playing = null, rmTol = 30;
function play() {
  const pg = cur?.pages[pageIdx]; if (!pg?.anim) return;
  if (playing) cancelAnimationFrame(playing.raf);
  const t0 = performance.now(), dur = pageDur(pg);
  playing = { t: 0, raf: 0 };
  const tick = () => { if (!playing) return; playing.t = (performance.now() - t0) / 1000; if (playing.t > dur || !R()) { playing = null; draw(); return; } draw(); playing.raf = requestAnimationFrame(tick); };
  tick();
}

// ---------- Fjern baggrund (på enheden) ----------
async function cutOut(src, tol) {
  if (!src) throw new Error("Billedet er ikke hentet endnu");
  const im = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("Billedet kunne ikke åbnes")); i.src = src; });
  const k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const c = cv.getContext("2d"); c.drawImage(im, 0, 0, w, h);
  let d; try { d = c.getImageData(0, 0, w, h); } catch { throw new Error("Dette billede må ikke ændres (det kommer fra en side, der ikke tillader det)"); }
  const part = removeBg(d.data, w, h, tol);
  if (part < 0.02) { setStatus("Jeg fandt ingen ensfarvet baggrund – prøv med højere styrke"); return ""; }
  if (part > 0.97) { setStatus("Det fjernede næsten alt – prøv med lavere styrke"); return ""; }
  c.putImageData(d, 0, 0);
  return cv.toDataURL("image/png");
}

/** Åbn et færdigt design i editoren (fx et Skriv-dokument, der er lavet om til design). */
export function openDesign(design, { status: msg = "" } = {}) {
  load(); persist(); cur = cleanDesign(design); undoS = []; redoS = []; pageIdx = 0; sel = ""; multi.clear(); mode = "edit";
  persist(); try { localStorage.setItem(CUR, cur.id); } catch {}
  if (R()) { openEditor(); fetchImages(); }
  if (msg) setStatus(msg);
}
/** Et Skriv-dokument som design. */
export const fromDoc = (doc, palette = "hav") => docToDesign(doc, palette);

/** Til test og fejlfinding. */
export const snapshot = () => ({ mode, design: cur, pageIdx, sel, pending, undo: undoS.length, lastExport, images: images.size });
export { drawEl };
