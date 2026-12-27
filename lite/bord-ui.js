// Bordet på skærmen: paneler, der kommer frem, når René siger det, kan trækkes rundt og sættes ind i hinanden.
// Lytter med (live-voice), så mikrofonen er åben hele tiden. Al logik uden skærm ligger i bord.js.
import { ic } from "./icons.js";
import { INSTEAD, protest, useLearned, wish } from "./say.js";
import { alike, learn } from "./laert.js";
import { aiReady, esc, generate, save, state } from "./core.js";
import { register } from "./live-voice.js";
import { arrange, boardIntent, aboutDrawing, boardPrompt, chartScene, foreign, isQuestion, cleanChart, cleanDoc, cleanPlan, closePanels, describeBoard, solid, emptyBoard, insert, KINDS, newPanel, norm, splitWishes } from "./bord.js";
import { drawChart, GH, GW } from "./bord-graf.js";
import { H, W, applyOps, describe as describeScene, emptyScene, noLetters, parseOps, partialAdds, partialList, sketchPrompt } from "./sketch.js";
import { expandLib, LIB_NAMES } from "./sketch-lib.js";
import { BACK_NAMES } from "./sketch-back.js";
import { quickChain } from "./sketch-chain.js";
import { quickAny } from "./sketch-ui.js";
import { canRecord, drawFrame, drawScene, recordCanvas } from "./sketch-paint.js";
import { mount3d } from "./sketch-view3d.js";
import { mountMaal } from "./maal-3d.js";
import { cutList, editTing, husFacts, husFromWords, husMaal, husOps, husSVG, parseMaal, parseTing, runHus, tingFacts, tingFromWords, tingParts, tingPrompt, tingSVG } from "./maal.js";
import { indhold } from "./bord-om.js";
import { attach, checkForm, loose, threeMF } from "./form3d.js";
import { editForm, formFacts, formFromScene, formFromWords, formPrompt, parseForm, partialForm, polishNote, sizeForm, textIn, wantsForm } from "./form3d-ord.js";
import { fineMesh, letterField, meshOf, mountForm } from "./form3d-view.js";
import { floorsOf } from "./cad.js";
import { facadeProSVG, sheetSVG } from "./cad-plan.js";
import { editWithAI } from "./cad-ops.js";
import { applyBuild } from "./cad-build.js";
import { newId, projectName, upsertProject } from "./cad-projects.js";
import { husModel, normalizeProgram, PROGRAM_PROMPT } from "./plan.js";
import { docToDesign } from "./grafik-templates.js";
import { FORMATS, applyOps as designOps, cleanDesign, designPrompt, findEl, parseJson, partialEls } from "./grafik.js";
import { guessFormat } from "./bord-design.js";
import { listRows } from "./bord-data.js";
import { fileBase, pageCanvas, saveFile, toPdf } from "./grafik-pdf.js";

const PAPER = "#edf3f9";
/** På papir får en tegning uden landskab lys bund – medmindre den er tegnet med hvide streger eller hvid tekst. */
const onPaper = (s) => !s.back && (s.bg || "#0b1220") === "#0b1220" && !s.shapes.some((x) => /^#(?:f[0-9a-f]){3}$|^#fff$|^white$/i.test(x.kind === "text" ? x.fill : x.fill === "none" ? x.stroke : ""));
const KEY = "jarvis_bord";
let B = null, undo = [], deps = { voiceTap() {}, stopVoice() {}, voiceOn: () => false, go: null }, root = null, pending = 0, queue = Promise.resolve(), heardT = 0, lastExport = null;
const els = new Map(), views = new Map(), images = new Map(), grown = new Map();   // panel-id → element · 3D/film · billeder · hvornår grafen begyndte at gro
const R = () => (root?.isConnected ? root : null), P = (id) => board().panels.find((p) => p.id === id);
function board() { if (!B) { B = emptyBoard(); try { const j = JSON.parse(localStorage.getItem(KEY) || "null"); if (Array.isArray(j?.panels)) B = { ...B, ...j }; } catch {} } return B; }
function persist() { try { localStorage.setItem(KEY, JSON.stringify(B)); try { dispatchEvent(new Event("jarvis:bord-changed")); } catch {} } catch { setStatus("Bordet er for stort til at blive husket – gem det vigtige som PDF"); } }
// Nye felter fra en anden enhed (synkroniseringen har skrevet dem i localStorage): læs igen og tegn om
if (typeof window !== "undefined") addEventListener("jarvis:bord-synced", () => { B = null; if (R()) { try { paint(); } catch {} } });
function set(b, { remember = true } = {}) { if (remember) undo = [...undo, board()].slice(-30); B = b; persist(); paint(); }
const patch = (id, o, opt) => set({ ...board(), active: id, panels: board().panels.map((p) => (p.id === id ? { ...p, ...o } : p)) }, opt);
export const live = () => !!R();
register({ name: "bord", live, hear: (t, o) => { hear(t, o); }, ok: (t) => forstaar(t), missed: () => setStatus("Jeg hørte dig, men kunne ikke få ord ud af det – sig det igen"), phase: () => micState(), claims: (t) => !!boardIntent(splitWishes(wish(t))[0], board()),
  // Talegenkendelsen læser højst ca. 480 tegn: først det, der ligger fremme, så de ordrer, der passer til det
  vocab: () => { const a = P(board().active), egne = { tegning: "Gør den større, flyt den til venstre, gør den rød, sæt en sol på himlen.", graf: "Tilføj april 50, lav grafen om til en lagkage.", hus: "Gør stuen fem meter bred, sæt et vindue mod syd, tag taget af, vis det som hologram.", ting: "Gør den 90 centimeter bred, en hylde mere, lav en stykliste.", dok: "Tilføj et afsnit, gør dokumentet kortere, gem dokumentet.", design: "Gør titlen større, skift farverne.", model: "Gør den 12 centimeter høj, gør hjulene sorte, sæt en fod på, print den." }[a?.kind] || "";
    const mine = (state.settings.hoert || []).slice(0, 4).map((x) => x.til.replace(/[.!?]*$/, ".")).join(" ").slice(0, 120); return `${mine ? mine + " " : ""}${board().panels.length ? "På bordet: " + board().panels.slice(-4).map((p) => `${KINDS[p.kind].toLowerCase()} ${p.title.slice(0, 24)}`).join(", ") + ". " : ""}${egne} Skriv et dokument i stedet. Tegn en raket. Lav en graf. Lav en pdf. Lav en flyer. Lav en 3D-model af en hund. Sæt grafen ind i dokumentet. Tegn et hus på 120 kvadratmeter. Tegn en reol på 80 gange 30 gange 200. Lav den om til 3D. Nej, jeg mente noget andet. Fortryd. Luk den.`.trim().slice(0, 480); } });

// ---------- Siden ----------
export function renderBord(view, d = {}) {
  deps = { ...deps, ...d }; stopViews(); els.clear();
  view.innerHTML = `<section class="bord" aria-label="Bordet">
    <div class="bd-stage" id="bdStage"><svg class="bd-lines" aria-hidden="true"></svg>
      <div class="bd-empty"><i class="bd-core"></i><h2>Hvad skal jeg trække frem?</h2><div class="bd-tips">${[["cube", "Tegn en raket"], ["chart", "Lav en graf med januar 10, februar 20 og marts 35"], ["home", "Tegn et hus på 120 kvadratmeter med tre værelser"], ["ruler", "Tegn en reol på 80 gange 30 gange 200 cm"], ["layers", "Lav en 3D-model af en dinosaur"]].map(([i, x]) => `<button type="button" data-tip="${esc(x)}">${ic(i, 20)}<span>${esc(x)}</span></button>`).join("")}</div></div></div>
    <div class="bd-dock">
      <p class="bd-say" id="bdSay" role="status" aria-live="polite"></p><button type="button" class="bd-heard" id="bdHeard" hidden></button><div class="bd-next" id="bdNext"></div>
      <button type="button" class="sk-mic" id="bdMic" aria-label="Tal til Jarvis">${ic("mic", 20)}<span>Tal</span></button>
      <form id="bdForm"><input id="bdInput" autocomplete="off" aria-label="Sig eller skriv" placeholder="Skriv her"></form>
      <button type="button" data-bd="undo" title="Fortryd" aria-label="Fortryd">${ic("undo", 20)}</button><button type="button" data-bd="tidy" title="Stil pænt op" aria-label="Stil pænt op">${ic("grid", 20)}</button>
      <button type="button" data-bd="stop" class="bd-stop" title="Stop med at lytte" aria-label="Stop med at lytte" hidden>${ic("close", 20)}</button>
    </div></section>`;
  root = view.querySelector(".bord");
  root.querySelector("#bdMic").onclick = () => deps.voiceTap();
  root.querySelector("#bdForm").onsubmit = (e) => { e.preventDefault(); const i = root.querySelector("#bdInput"), t = i.value.trim(); i.value = ""; const f = i.dataset.ret; delete i.dataset.ret; if (t) f && before.at(-1)?.said === f ? ret(t) : hear(t); };
  root.querySelector("#bdHeard").onclick = () => { const i = root.querySelector("#bdInput"), l = before.at(-1); if (!l) return; i.value = l.said; i.dataset.ret = l.said; i.focus(); i.select(); setStatus("Ret sætningen og tryk retur – så husker jeg det"); };
  root.querySelectorAll("[data-tip]").forEach((b) => (b.onclick = () => hear(b.dataset.tip)));
  root.querySelector('[data-bd="stop"]').onclick = () => deps.stopVoice?.(); document.getElementById("vMini")?.remove();
  root.querySelector('[data-bd="undo"]').onclick = () => hear("fortryd", { quiet: true });
  root.querySelector('[data-bd="tidy"]').onclick = () => hear("ryd op", { quiet: true });
  new ResizeObserver(() => R() && lines()).observe(root.querySelector("#bdStage"));
  micState(); paint(); next(); comeBack(); return root;
}
export function micState() { const b = R()?.querySelector("#bdMic"); if (!b) return; const on = !!deps.voiceOn(); b.classList.toggle("on", on); b.querySelector("span").textContent = on ? { hearing: "Hører", thinking: "Tænker", speaking: "Taler" }[document.body.dataset.voice] || "Lytter" : "Tal"; const s = R().querySelector('[data-bd="stop"]'); s.hidden = !on; R().querySelector(".bd-dock").classList.toggle("on", on); }
function setStatus(t, heard = false) { if (!heard && t && !/…$/.test(t)) status = t; const el = R()?.querySelector("#bdSay"); if (!el) return; clearTimeout(heardT); el.textContent = heard ? `“${t}”` : t; el.classList.toggle("heard", heard); if (t && !heard) heardT = setTimeout(() => { if (el.textContent === t) el.textContent = ""; }, 9000); }
const narrow = () => (R()?.clientWidth || 0) < 720;

// ---------- Panelerne ----------
const TOOLS = { tegning: [["2d", "2D"], ["3d", "3D"], ["video", "▶"]], graf: [["bar", "▮"], ["line", "╱"], ["pie", "◔"], ["table", "▤"], ["3d", "3D"]], dok: [], billede: [], design: [], liste: [], svar: [], hus: [["2d", "Plan"], ["facade", "Facade"], ["3d", "3D"], ["holo", "◈"]], ting: [["2d", "2D"], ["3d", "3D"]], model: [["stl", "STL"]] };
const EDIT = { tegning: "Ret selv på Lærredet", design: "Ret selv i Design-studiet", dok: "Åbn i Design-studiet", hus: "Ret selv i Tegning" };
function paint() {
  const st = R()?.querySelector("#bdStage"); if (!st) return;
  const b = board(), ids = new Set(b.panels.map((p) => p.id));
  root.dataset.n = b.panels.length; root.dataset.focus = b.focus && ids.has(b.focus) ? "1" : "";
  st.querySelector(".bd-empty").hidden = b.panels.length > 0;
  for (const [id, el] of els) if (!ids.has(id)) { stopView(id); els.delete(id); el.classList.add("out"); setTimeout(() => el.remove(), 260); }
  let mini = 0;
  for (const p of b.panels) {
    let el = els.get(p.id);
    if (!el) { el = build(p); els.set(p.id, el); st.append(el); }
    el.classList.toggle("active", p.id === b.active); el.classList.toggle("focus", p.id === b.focus); el.style.order = p.id === b.focus ? -1 : 0;
    const f = b.focus ? (p.id === b.focus ? { x: 0, y: 0, w: b.panels.length > 1 ? 0.8 : 1, h: 1 } : { x: 0.81, y: mini++ * 0.25, w: 0.19, h: 0.24 }) : p;
    Object.assign(el.style, { left: f.x * 100 + "%", top: f.y * 100 + "%", width: f.w * 100 + "%", height: f.h * 100 + "%" });
    el.querySelector(".bd-title").textContent = p.title || KINDS[p.kind];
    const on = p.kind === "graf" ? (p.mode === "3d" ? "3d" : p.chart.type) : p.mode; el.querySelectorAll("[data-m]").forEach((x) => x.classList.toggle("on", x.dataset.m === on));
    el.classList.toggle("tom", p.kind === "dok" && !p.doc.sections.length);
    draw(p, el);
  }
  setTimeout(lines, 380); lines();
}
function build(p) {
  const el = document.createElement("article"); el.className = "bd-panel in"; el.dataset.id = p.id; el.dataset.kind = p.kind; setTimeout(() => el.classList.remove("in"), 700);
  el.innerHTML = `<header class="bd-head"><b class="bd-title"></b><span class="bd-tools">${TOOLS[p.kind].map(([m, t]) => `<button type="button" data-m="${m}" aria-label="${m}">${t}</button>`).join("")}<button type="button" data-a="save" aria-label="Gem">${["dok", "design", "hus", "ting"].includes(p.kind) ? "PDF" : p.kind === "model" ? "Print" : "⬇︎"}</button>${EDIT[p.kind] ? `<button type="button" data-a="edit" title="${EDIT[p.kind]}" aria-label="${EDIT[p.kind]}">✎</button>` : ""}<button type="button" data-a="focus" aria-label="Stort">⤢</button><button type="button" data-a="close" aria-label="Luk">✕</button></span></header>
    <div class="bd-body"></div><i class="bd-size" aria-hidden="true"></i>`;
  el.addEventListener("pointerdown", () => { if (board().active !== p.id) { B = { ...board(), active: p.id }; persist(); els.forEach((x, id) => x.classList.toggle("active", id === p.id)); } });
  el.querySelectorAll("[data-m]").forEach((x) => (x.onclick = () => { const q = P(p.id), m = x.dataset.m; if (m === "holo") return run([{ op: "holo", id: p.id }]); if (m === "stl") return run([{ op: "export", id: p.id, as: "stl" }]); if (m === "3d" && solid(q)) return run([{ op: "form", id: p.id }]); if (q.kind === "graf" && m !== "3d") { grown.delete(p.id); patch(p.id, { mode: "2d", chart: { ...q.chart, type: m } }); } else patch(p.id, { mode: m }); }));
  el.querySelector('[data-a="close"]').onclick = () => run([{ op: "close", ids: [p.id] }]);
  el.querySelector('[data-a="focus"]').onclick = () => run([{ op: "focus", id: board().focus === p.id ? "" : p.id }]);
  el.querySelector('[data-a="edit"]')?.addEventListener("click", () => run([{ op: "edit", id: p.id }]));
  el.querySelector('[data-a="save"]').onclick = () => run([{ op: "export", id: p.id, as: "" }]);
  wireDrag(el, p.id); return el;
}
function stopView(id) { const v = views.get(id); if (!v) return; views.delete(id); v.dead = true; cancelAnimationFrame(v.raf); v.three?.stop(); }
function stopViews() { for (const id of [...views.keys()]) stopView(id); }
const sceneOf = (p) => (p.kind === "graf" ? chartScene(p.chart) : p.scene || emptyScene());
function canvas(body, w, h) { let cv = body.querySelector(":scope > canvas.bd-cv"); if (!cv) { body.innerHTML = ""; cv = document.createElement("canvas"); cv.className = "bd-cv"; body.append(cv); } if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return cv; }
function draw(p, el) {
  const body = el.querySelector(".bd-body"), v = views.get(p.id), form = p.kind === "model", mode = form ? (p.mode === "2d" ? "2d" : "3d") : ["tegning", "graf", "hus", "ting"].includes(p.kind) ? p.mode : "2d", maal = p.kind === "hus" || p.kind === "ting", src = form ? p.form : p.kind === "hus" ? p.model : p.kind === "ting" ? p.spec : p.scene || p.chart;
  if (maal && !src) { stopView(p.id); body.innerHTML = '<p class="bd-msg">Regner målene ud …</p>'; return; }
  if (form && !src) { stopView(p.id); body.innerHTML = '<p class="bd-msg bd-bygger"><i></i>Former modellen …</p>'; return; }
  if (v && v.mode !== mode) stopView(p.id);
  if (form && mode === "2d") { body.innerHTML = '<button type="button" class="bd-vis3d">Tryk for at vise modellen igen</button>'; body.firstChild.onclick = () => patch(p.id, { mode: "3d" }, { remember: false }); return; }
  if (mode === "3d") {
    const now = views.get(p.id); if (now) { if (now.src !== src || now.tag !== p.tag) { now.src = src; now.tag = p.tag; now.three?.build(); } return; }
    body.innerHTML = `<div class="bd-3d${maal || form ? " maal" : ""}"></div>`; const me = { mode, src, tag: p.tag }; views.set(p.id, me);
    // telefoner kan kun have få 3D-billeder i gang: den ældste skifter tilbage til 2D
    const live3 = [...views].filter(([, x]) => x.mode === "3d"); if (live3.length > 3) { const old = live3[0][0]; stopView(old); B = { ...board(), panels: board().panels.map((q) => (q.id === old ? { ...q, mode: "2d" } : q)) }; const o = els.get(old); if (o) draw(P(old), o); }
    (form ? mountForm(body.firstChild, () => P(p.id) || p) : maal ? mountMaal(body.firstChild, () => P(p.id) || p) : mount3d(body.firstChild, () => sceneOf(P(p.id) || p))).then((t) => { if (me.dead) return t.stop(); me.three = t; body.dataset.ready = "1"; docs(p.id); }).catch(() => { body.innerHTML = '<p class="bd-msg">3D kunne ikke hentes – tjek internetforbindelsen.</p>'; });
    return;
  }
  if (mode === "video") {
    if (views.get(p.id)) return; const cv = canvas(body, W, H), c = cv.getContext("2d"), me = { mode, t0: performance.now() }; views.set(p.id, me);
    const tick = (now) => { if (me.dead || !cv.isConnected) return; const s = P(p.id)?.scene || p.scene, len = s.seconds || 6; drawFrame(c, s, ((now - me.t0) / 1000) % len); me.raf = requestAnimationFrame(tick); }; tick(me.t0); return;
  }
  if (p.kind === "tegning") { const c = canvas(body, W, H).getContext("2d"); drawScene(c, p.preview || p.scene); if (!(p.preview || p.scene).shapes.length) { c.fillStyle = "rgba(255,255,255,.4)"; c.font = "500 34px system-ui, sans-serif"; c.textAlign = "center"; c.fillText("Sig fx “tegn et hus og et træ”", W / 2, H / 2); } }
  if (p.kind === "graf") {
    const c = canvas(body, GW, GH).getContext("2d"), key = p.chart; if (grown.get(p.id)?.key === key) return; const me = { key, t0: performance.now() }; grown.set(p.id, me);
    const tick = (now) => { if (grown.get(p.id) !== me || !c.canvas.isConnected) return; const k = Math.min(1, Math.max(0, (now - me.t0) / 800)); drawChart(c, key, { k }); if (k < 1) requestAnimationFrame(tick); }; tick(me.t0); requestAnimationFrame(tick);
  }
  if (p.kind === "billede") { if (p.photo?.url) { if (body.dataset.url !== p.photo.url) { body.dataset.url = p.photo.url; body.innerHTML = `<figure class="bd-photo"><img src="${esc(p.photo.url)}" crossorigin="anonymous" alt="${esc(p.title)}"><figcaption>${esc(p.photo.credit || "")}</figcaption></figure>`; } } else body.innerHTML = `<p class="bd-msg">${p.photo?.none ? "Jeg fandt ikke et frit billede af det." : "Finder et billede …"}</p>`; }
  if (maal) { const svg = crop(p, svgOf(p)), key = svg.length + "|" + svg.slice(-4000); if (body._svg !== key) { body._svg = key; body.innerHTML = `<div class="bd-plan${p.kind === "hus" && p.mode !== "facade" ? " ren" : ""}">${svg}</div>`; body.dataset.svg = "1"; } }
  else body._svg = "";
  if (p.kind === "design") drawDesign(p.preview || p.design, body);
  if (p.kind === "liste") { const rows = listRows(p.src, state), html = rows.length ? `<ul class="bd-list">${rows.map((r) => `<li class="${r.late ? "late" : ""}"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></li>`).join("")}</ul>` : '<p class="bd-msg">Der er ingen lige nu.</p>'; if (body._h !== html) { body._h = html; body.innerHTML = html; } }
  if (p.kind === "svar") { const md = p.preview ?? p.md, html = `<div class="bd-text">${md ? esc(md).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^#+ (.+)$/gm, "<b>$1</b>").replace(/^[-*] /gm, "• ").split(/\n{2,}/).map((x) => `<p>${x.replace(/\n/g, "<br>")}</p>`).join("") : "Tænker …"}</div>`; if (body._h !== html) { body._h = html; body.innerHTML = html; } }
  if (p.kind === "dok") drawDoc(p, body);
}

// ---------- Dokumentet: altid friskt, med det, der er sat ind ----------
const loadImg = (src) => { if (images.has(src)) return images.get(src).ready; const im = new Image(); if (!src.startsWith("data:")) im.crossOrigin = "anonymous"; im.ready = new Promise((r) => { im.onload = r; im.onerror = () => { im.bad = true; r(); }; }); im.src = src; images.set(src, im); return im.ready; };
/** Et design (flyer, plakat …) på bordet. */
async function drawDesign(d, body) {
  if (!d) { body.innerHTML = '<p class="bd-msg">Designer …</p>'; return; }
  const n = (body._n = (body._n || 0) + 1); await Promise.all(d.pages.flatMap((g) => g.els).filter((e) => e.type === "image" && e.src).map((e) => loadImg(e.src))); if (!body.isConnected || body._n !== n) return;
  const box = document.createElement("div"); box.className = "bd-pages design"; d.pages.forEach((_, i) => { const cv = pageCanvas(d, i, images, Math.min(1.25, 900 / FORMATS[d.format].w)); cv.className = "bd-page"; box.append(cv); });
  const top = body.querySelector(".bd-pages")?.scrollTop || 0; body.replaceChildren(box); box.scrollTop = top; body.dataset.pages = d.pages.length;
}
/** Husets plan eller facade – eller tingens arbejdstegning – som SVG med mål. */
const SIDE = { nord: "north", syd: "south", øst: "east", vest: "west" };
function svgOf(p) {
  try { return p.kind === "ting" ? tingSVG(p.spec) : (p.mode === "facade" ? facadeProSVG(p.model, SIDE[p.side] || "south", { title: `${p.title} · facade mod ${p.side || "syd"}` }) : sheetSVG(p.model, { title: p.title, project: "Jarvis" })).replace(/Mål 1:\d+ · mm/g, "Mål i mm"); }
  catch (e) { console.warn("bord: tegning", e); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 60" width="300" height="60"><text x="10" y="35" font-size="14">Tegningen kunne ikke vises</text></svg>`; }
}
/** På skærmen vises huset med store navne og mål; papiret får den fulde arkitekttegning. */
const crop = (p, svg) => (p.kind === "hus" && p.mode !== "facade" ? husSVG(p.model) : svg);
async function svgCanvas(svg, w = 1800) {
  const vb = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg), r = vb ? vb[4] / vb[3] : 0.7, h = Math.round(w * r), fast = svg.replace(/<svg([^>]*)>/, (x, a) => `<svg${a.replace(/ (?:width|height)="[^"]*"/g, "")} width="${w}" height="${h}">`);
  const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error("Tegningen kunne ikke gemmes")); im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(fast); }); const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, w, h); c.drawImage(im, 0, 0, w, h); return cv;
}
/** Svar og lister bliver til tekst i et dokument. */
const asText = (p) => (p.kind === "svar" ? { md: p.md } : p.kind === "liste" ? { kind: "list", items: listRows(p.src, state).map((r) => [r.t, r.s].filter(Boolean).join(" – ")) } : null);
const formShots = new WeakMap();
/** Et billede af et panel, som det ser ud nu (lyst, når det skal på papir). */
async function shot(p) {   // 3D: skråt forfra, medmindre René selv har drejet den
  const paper3d = (t) => { const y = t.spin ? -0.5 : t.yaw, k = Math.cos(t.pitch), d = t.dist || 1500, bg = t.scene.background; t.camera.position.set(Math.sin(y) * k * d, Math.sin(t.pitch) * d, Math.cos(y) * k * d); t.camera.lookAt(0, 0, 0); if (p.kind === "hus" || p.kind === "ting") t.scene.background = new t.T.Color("#ffffff"); else if (p.kind === "tegning" && onPaper(p.scene)) t.scene.background = new t.T.Color(PAPER); t.renderer.render(t.scene, t.camera); t.scene.background = bg; };
  if (p.kind === "billede") { if (!p.photo?.url) return null; await loadImg(p.photo.url); const im = images.get(p.photo.url); return im.bad ? null : { url: p.photo.url, ratio: im.naturalHeight / im.naturalWidth || 0.66, credit: p.photo.credit }; }
  if (p.kind === "model") { if (!p.form) return null; if (formShots.has(p.form)) return formShots.get(p.form); const box = document.createElement("div"); box.style.cssText = "position:fixed;left:-3000px;top:0;width:1000px;height:760px"; document.body.append(box); try { const t = await mountForm(box, () => p, { paper: true }); t.spin = false; t.clean = true; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const url = t.renderer.domElement.toDataURL("image/png"); t.stop(); const s = { url, ratio: 0.76 }; formShots.set(p.form, s); return s; } catch { return null; } finally { box.remove(); } }
  const cv = document.createElement("canvas"), t = views.get(p.id)?.three;
  if (p.mode === "3d" && t?.renderer) { paper3d(t); const e = t.renderer.domElement, r = p.kind === "hus" || p.kind === "ting" ? Math.min(0.9, e.height / e.width) : H / W; cv.width = 1400; cv.height = Math.round(1400 * r); const sh = Math.min(e.height, e.width * r); cv.getContext("2d").drawImage(e, 0, (e.height - sh) / 2, e.width, sh, 0, 0, cv.width, cv.height); }
  else if (p.kind === "hus" || p.kind === "ting") { if (!(p.model || p.spec)) return null; const s = await svgCanvas(svgOf({ ...p, mode: p.mode === "3d" ? "2d" : p.mode })); return { url: s.toDataURL("image/png"), ratio: s.height / s.width }; }
  else if (p.kind === "graf") { cv.width = GW * 1.6; cv.height = GH * 1.6; const c = cv.getContext("2d"); c.scale(1.6, 1.6); drawChart(c, p.chart, { light: true }); }
  else if (p.kind === "design" && p.design) { await Promise.all(p.design.pages[0].els.filter((e) => e.type === "image" && e.src).map((e) => loadImg(e.src))); const pg = pageCanvas(p.design, 0, images, Math.min(2, 1400 / FORMATS[p.design.format].w)); cv.width = pg.width; cv.height = pg.height; cv.getContext("2d").drawImage(pg, 0, 0); }
  else if (p.kind === "tegning") { cv.width = W; cv.height = H; drawScene(cv.getContext("2d"), onPaper(p.scene) ? { ...p.scene, bg: PAPER } : p.scene); } else return null;
  return { url: cv.toDataURL("image/png"), ratio: cv.height / cv.width };
}
async function designOf(p) {
  const sections = []; for (const s of p.doc.sections) { if (!s.ref) { sections.push(s); continue; } const src = P(s.ref), txt = src && asText(src); if (txt) { sections.push({ title: s.title, ...txt }); continue; } const image = src && (await shot(src)); if (image) sections.push({ title: s.title, image }); }
  const d = docToDesign({ ...p.doc, sections }, p.look || "hav", 1, { cover: false });
  await Promise.all(d.pages.flatMap((g) => g.els).filter((e) => e.type === "image" && e.src).map((e) => loadImg(e.src)));
  for (const [k, im] of images) if (im.bad || (k.startsWith("data:") && !d.pages.some((g) => g.els.some((e) => e.src === k)) && images.size > 40)) images.delete(k);
  return d;
}
const docT = new Map();
function drawDoc(p, body) {
  clearTimeout(docT.get(p.id));
  docT.set(p.id, setTimeout(async () => {
    const q = P(p.id); if (!q || !body.isConnected) return; const d = await designOf(q); if (!body.isConnected || P(p.id)?.doc !== q.doc) return;
    const top = body.querySelector(".bd-pages")?.scrollTop || 0, box = document.createElement("div"); box.className = "bd-pages"; d.pages.forEach((_, i) => { const cv = pageCanvas(d, i, images, 1.25); cv.className = "bd-page"; box.append(cv); });
    if (!q.doc.sections.length) box.insertAdjacentHTML("beforeend", '<p class="bd-hintdoc">Sig “sæt grafen ind”, eller træk et panel herover.</p>');
    body.replaceChildren(box); box.scrollTop = top; body.dataset.pages = d.pages.length;
  }, body.childElementCount ? 90 : 0));
}
/** Noget på bordet har ændret sig: tegn de dokumenter igen, der viser det. */
function docs(id) { for (const p of board().panels) if (p.kind === "dok" && p.doc.sections.some((s) => s.ref === id)) { const el = els.get(p.id); if (el) drawDoc(p, el.querySelector(".bd-body")); } }
/** Lysende streger fra et panel til det dokument, det er sat ind i. */
function lines() {
  const st = R()?.querySelector("#bdStage"), svg = st?.querySelector(".bd-lines"); if (!svg) return; if (narrow()) { svg.innerHTML = ""; return; }
  const o = st.getBoundingClientRect(), mid = (id) => { const r = els.get(id)?.getBoundingClientRect(); return r && [r.left + r.width / 2 - o.left, r.top + r.height / 2 - o.top]; };
  svg.innerHTML = board().panels.filter((p) => p.kind === "dok").flatMap((p) => p.doc.sections.filter((s) => s.ref).map((s) => { const a = mid(s.ref), b = mid(p.id); return a && b ? `<path d="M${a[0]} ${a[1]} C${(a[0] + b[0]) / 2} ${a[1]} ${(a[0] + b[0]) / 2} ${b[1]} ${b[0]} ${b[1]}"/>` : ""; })).join("");
}

// ---------- Træk ----------
function wireDrag(el, id) {
  const head = el.querySelector(".bd-head"), grip = el.querySelector(".bd-size"); let d = null;
  const over = (x, y) => [...els].find(([k, e]) => { if (k === id) return false; const r = e.getBoundingClientRect(), q = P(k), me = P(id); return x > r.left && x < r.right && y > r.top && y < r.bottom && (q.kind === "dok" || (q.kind === "tegning" && me.kind === "graf")); })?.[0] || "";
  head.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; d = { x: e.clientX, y: e.clientY, t: "" }; head.setPointerCapture(e.pointerId); });
  head.addEventListener("pointermove", (e) => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.on && Math.hypot(dx, dy) < 6) return; d.on = true; el.classList.add("drag"); el.style.transform = `translate(${dx}px,${dy}px)`; const t = over(e.clientX, e.clientY); if (t !== d.t) { els.get(d.t)?.classList.remove("drop"); els.get(t)?.classList.add("drop"); d.t = t; } });
  const end = (e) => { if (!d) return; const g = d; d = null; el.classList.remove("drag"); els.get(g.t)?.classList.remove("drop"); if (!g.on) { el.style.transform = ""; return; }
    if (g.t && e.type === "pointerup") { el.style.transform = ""; return run([{ op: "insert", from: [id], to: g.t }]); }
    el.style.transform = ""; if (narrow() || board().focus) return; const s = root.querySelector("#bdStage"), p = P(id);
    set({ ...board(), hand: true, panels: [...board().panels.filter((q) => q.id !== id), { ...p, x: clamp(p.x + (e.clientX - g.x) / s.clientWidth, 0, 1 - p.w), y: clamp(p.y + (e.clientY - g.y) / s.clientHeight, 0, 1 - p.h) }], active: id }); els.get(id)?.parentNode.append(els.get(id)); };
  head.addEventListener("pointerup", end); head.addEventListener("pointercancel", end);
  let z = null; grip.addEventListener("pointerdown", (e) => { const p = P(id); z = { x: e.clientX, y: e.clientY, w: p.w, h: p.h }; grip.setPointerCapture(e.pointerId); e.stopPropagation(); });
  grip.addEventListener("pointermove", (e) => { if (!z) return; const s = root.querySelector("#bdStage"), p = P(id); el.style.width = clamp(z.w + (e.clientX - z.x) / s.clientWidth, 0.14, 1 - p.x) * 100 + "%"; el.style.height = clamp(z.h + (e.clientY - z.y) / s.clientHeight, 0.16, 1 - p.y) * 100 + "%"; });
  grip.addEventListener("pointerup", () => { if (!z) return; z = null; patch(id, { w: parseFloat(el.style.width) / 100, h: parseFloat(el.style.height) / 100 }); B = { ...board(), hand: true }; persist(); });
}
const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
/** Panelet flyver ind i det andet. */
function fly(from, to) {
  const a = els.get(from), b = els.get(to); if (!a?.animate || !b || matchMedia("(prefers-reduced-motion: reduce)").matches) return; const r = a.getBoundingClientRect(), t = b.getBoundingClientRect(), g = document.createElement("div"); g.className = "bd-ghost"; Object.assign(g.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  const src = a.querySelector("canvas"); if (src) { const cv = document.createElement("canvas"); cv.width = 400; cv.height = 280; try { cv.getContext("2d").drawImage(src, 0, 0, 400, 280); } catch {} g.append(cv); }
  document.body.append(g); g.animate([{ transform: "none", opacity: 0.95 }, { transform: `translate(${t.left + t.width / 2 - r.left - r.width / 2}px,${t.top + t.height / 2 - r.top - r.height / 2}px) scale(.25)`, opacity: 0.2 }], { duration: 620, easing: "cubic-bezier(.5,0,.2,1)" }).onfinish = () => { g.remove(); b.classList.add("pulse"); setTimeout(() => b.classList.remove("pulse"), 700); };
}

// ---------- Det René siger ----------
/** Tag en tegning med fra Lærredet. */
export function adopt(scene, mode = "2d") { if (!scene?.shapes?.length) return; const had = board().panels.find((p) => p.kind === "tegning" && p.scene === scene || JSON.stringify(p.scene?.shapes) === JSON.stringify(scene.shapes)); if (had) { B = { ...board(), active: had.id }; return; } const r = newPanel(board(), { kind: "tegning", title: scene.title || "Tegning", scene, mode }); undo = [...undo, board()].slice(-30); B = r.board; persist(); }
export function hear(text, { quiet = false, alt = "" } = {}) {
  useLearned(state.settings.hoert); const raw = String(text || "").trim(), t = wish(raw); if (!t) return Promise.resolve();
  if (!quiet) setStatus(t, true); pending++; R()?.classList.add("busy");
  return (queue = queue.then(() => lyt(t, raw, quiet, alt)).catch((e) => setStatus("Fejl: " + (e.message || e))).finally(() => { if (!--pending) R()?.classList.remove("busy"); }));
}
const isDraw = (t) => /^(?:tegn|mal|skitsér|skitser)(?:e)? /.test(norm(t));
/** Forstår tegningen, huset eller tingen selv sætningen uden AI? */
const drawsIt = (p, t) => p?.kind === "hus" ? !!(p.model && husOps(t, p.model)) : p?.kind === "ting" ? !!(p.spec && editTing(p.spec, t)) : p?.kind === "model" ? !!(p.form && editForm(p.form, t)) : p?.kind === "tegning" && !!(quickAny(t, p.scene) || quickChain(t, p.scene, quickAny));
/** Huset eller tingen på bordet, som forstår sætningen, når et andet panel er valgt. */
const other = (t) => [...board().panels].reverse().find((p) => (p.kind === "hus" || p.kind === "ting" || p.kind === "model") && drawsIt(p, t));
// Det sidste, der blev sagt, og hvad det førte til – så "den", "det" og "nej, jeg mente …" kan forstås
const before = []; let status = "", anden = "";
/** Kan Bordet selv forstå sætningen? Bruges til at vælge mellem det, de to talemodeller hørte. */
function forstaar(x) { const t = wish(x), w = splitWishes(t); return !!boardIntent(w[0], board()) || drawsIt(P(board().active), t) || drawsIt(P(board().active), w[0]) || !!other(t) || isDraw(w[0]) || isQuestion(w[0]); }
function husk(fra, til) { state.settings.hoert = learn(state.settings.hoert, fra, til); useLearned(state.settings.hoert); save("settings"); }
/** René retter det, der blev hørt: tag det forkerte tilbage, gør det rigtige, og husk det til næste gang. */
export function ret(til) {
  const last = before.pop(); if (last) { husk(last.said, til); undo = [...undo, board()].slice(-30); B = last.b; persist(); grown.clear(); stopViews(); els.forEach((e) => e.remove()); els.clear(); paint(); }
  return hear(til);
}
/** Én sætning: protest ("nej, ikke det") og "i stedet" klares her; resten er almindelige ønsker. */
async function lyt(t, raw, quiet, alt = "") {
  const p = protest(raw), instead = INSTEAD.test(raw), old = P(board().active), last = before.at(-1), ids = new Set(board().panels.map((q) => q.id)); status = "";
  if (p.nej && !quiet) {
    if (last?.b && board() !== last.b) { undo = [...undo, board()].slice(-30); B = last.b; persist(); grown.clear(); stopViews(); els.forEach((e) => e.remove()); els.clear(); paint(); }
    if (!p.rest) { before.pop(); return setStatus("Taget tilbage – hvad skal jeg gøre i stedet?"); }
  }
  if (p.nej && p.rest && last && alike(last.said, p.rest) >= 0.5) husk(last.said, p.rest);   // "nej, lav en graf" efter "læv en kraft": det skal huskes
  const b0 = board(); anden = alt; try { await act(t); } finally { anden = ""; }
  // "i stedet": det nye er kommet, så læg det gamle væk (det kan hentes med fortryd)
  const ny = board().panels.filter((q) => !ids.has(q.id)); if (instead && ny.length && old && P(old.id) && !ny.some((q) => q.kind === "dok" && q.doc.sections.some((s) => s.ref === old.id))) { const act1 = board().active; set({ ...closePanels(board(), [old.id], {}), active: act1 }); show(act1); }
  if (!quiet) { before.push({ said: raw, did: status, b: b0, alt: alt && alike(alt, raw) < 0.93 ? alt : "" }); if (before.length > 6) before.shift(); }
  next();
}
/** Forslag til det næste – kan siges eller trykkes. */
const NEXT = { tegning: ["Lav den om til 3D", "Gør den større", "Lav den om til en pdf"], graf: ["Lav den om til en lagkage", "Lav den om til 3D", "Lav den om til en pdf"], dok: ["Gør dokumentet grønt", "Tilføj et afsnit mere", "Gem dokumentet"], design: ["Gør titlen større", "Skift farverne", "Gem designet"], hus: ["Vis det i 3D", "Vis det som hologram", "Indret huset"], ting: ["Gør den 10 cm bredere", "Lav en stykliste", "Vis den i 2D"], model: ["Gør den større", "Sæt en fod på", "Skriv mit navn på", "Print den"], billede: ["Lav det om til en pdf"], svar: ["Lav det om til en pdf"], liste: ["Lav det om til en pdf"] };
function next() {
  const el = R()?.querySelector("#bdNext"); if (!el) return; const p = P(board().active), tom = p?.kind === "dok" && !p.doc.sections.length;
  const l = !p ? [] : tom ? (board().panels.length > 1 ? ["Sæt det hele ind i dokumentet"] : []) : NEXT[p.kind].filter((x) => !(/3D/.test(x) && p.mode === "3d") && !(/2D/.test(x) && p.mode === "2d") && !(/lagkage/.test(x) && p.chart?.type === "pie"));
  const alt = before.at(-1)?.alt; el.innerHTML = (alt ? `<button type="button" class="alt" data-alt="${esc(alt)}">Mente du “${esc(alt.length > 60 ? alt.slice(0, 58) + "…" : alt)}”?</button>` : "") + l.map((x) => `<button type="button">${esc(x)}</button>`).join("");
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => (b.dataset.alt ? ret(b.dataset.alt) : hear(b.textContent))));
  const h = R().querySelector("#bdHeard"), last = before.at(-1); if (h) { h.hidden = !last; h.innerHTML = last ? `Hørt: “${esc(last.said.length > 90 ? last.said.slice(0, 88) + "…" : last.said)}” <u>Ret</u>` : ""; }
}
async function act(text) {
  const t = norm(text);
  if (/^(?:stop|stop med at lytte|hold op|det var det|tak det var det)$/.test(t)) { deps.stopVoice?.(); return setStatus("Stoppet. Tryk Tal for at fortsætte."); }
  if (/^(?:åbn |vis |frem med |start |gå til )?(?:bordet|arbejdsbordet|jarvis-?bordet|iron ?man(?:-?tilstand)?)$/.test(t)) return setStatus("Bordet er klar – hvad skal jeg trække frem?");
  let a = P(board().active); if (!drawsIt(a, text)) a = other(text) || a;   // "fladt tag", mens pdf'en er valgt, er stadig huset
  if (!boardIntent(text, board()) && drawsIt(a, text)) return pass(a.id, text);               // "tegn et hus og gør det rødt": tegningens egen sag
  const w = splitWishes(text);
  for (let i = 0; i < w.length; i++) {
    const cur = P(board().active), ops = boardIntent(w[i], board());
    if (ops) { await run(ops); continue; }
    const o2 = !drawsIt(cur, w[i]) && cur?.kind !== "tegning" && other(w[i]); if (o2) { await pass(o2.id, w[i]); continue; }
    if (drawsIt(cur, w[i])) { await pass(cur.id, w[i]); continue; }
    const rest = w.slice(i).join(", og ");
    // et tomt dokument venter på, hvad det skal handle om
    if (cur?.kind === "dok" && !cur.doc.sections.length && !isQuestion(w[i]) && !/^(?:gør|sæt|put|luk|flyt|fjern|gem|vis|åbn)(?!\p{L})/u.test(norm(w[i])) && norm(rest).split(" ").length > 1) return fillDoc(cur.id, rest.replace(/^(?:det|den|dokumentet) (?:skal |)(?:handle[r]?|være|dreje sig) (?:om )?/i, ""));
    if (isQuestion(w[i])) { const q = w[i].replace(/[.?!]+$/, ""); await run([{ op: "new", kind: "svar", title: q[0].toUpperCase() + q.slice(1, 60), ask: rest }]); return; }
    if (cur?.kind === "design" && !foreign(w[i])) return designIt(cur.id, rest);
    if (cur?.kind === "model" && !cur.form && !isQuestion(w[i])) return former(cur.id, { said: `lav en 3d-model af ${rest.replace(/^(?:det (?:skal|er)(?: være)?|den skal(?: være| ligne)?|lav|tegn|af) /i, "")}` });
    if (cur?.kind === "model" && !isDraw(w[i]) && !foreign(w[i]) && !/^(?:skriv et|skriv en|åbn) /.test(norm(w[i]))) return retForm(cur.id, rest);
    if ((cur?.kind === "hus" && cur.model || cur?.kind === "ting" && cur.spec) && !isDraw(w[i]) && !foreign(w[i]) && !/^skriv /.test(norm(w[i]))) return retMaal(cur.id, rest);
    if (isDraw(w[i])) { const d = cur?.kind === "tegning" ? cur : null; const id = d?.id || (await run([{ op: "new", kind: "tegning", title: w[i].replace(/^\S+ (?:en |et |mig )?/i, "").slice(0, 40) }])); await pass(id, w[i]); continue; }
    // kun det, der tydeligt handler om tegningen, går direkte til tegneren – alt andet afgør hjernen
    if (cur?.kind === "tegning" && aboutDrawing(w[i], cur.scene)) return pass(cur.id, rest);
    return plan(rest);
  }
}
/** Udfør handlinger. Returnerer id'et på det sidst lavede panel. */
async function run(ops) {
  let made = "", say = ""; const real = (id) => (id === "$ny" ? made : id);
  for (const o of ops) {
    if (o.op === "undo") { if (!undo.length) { say = "Intet at fortryde"; continue; } B = undo.pop(); persist(); board().panels.filter((p) => p.kind === "hus").forEach((p) => keepHus(p.id)); grown.clear(); stopViews(); paint(); say = "Fortrudt"; continue; }
    if (o.op === "new") {
      const r = newPanel(board(), o); made = r.id; set(r.board); say = `${KINDS[o.kind]} fremme`; show(made);
      if (o.kind === "graf" && !P(made).chart.items.length && (o.about || o.title !== "Graf")) await fillChart(made, o.about || o.title);
      if (o.kind === "dok" && !o.about && !P(made).doc.sections.length && !ops.some((x) => x.op === "insert")) say = "Dokumentet er klar – hvad skal der stå i det?";
      if (o.kind === "dok" && o.about) await fillDoc(made, o.about);
      if ((o.kind === "hus" || o.kind === "ting") && !o.model && !o.spec) { await byg(made, o); say = ""; }
      if (o.kind === "model" && !o.form && !o.vent) { await former(made, o); say = ""; }
      if (o.kind === "design" && !o.design) { await designIt(made, o.said || o.title, true); say = ""; }
      if (o.kind === "svar" && !o.md) { await answer(made, o.ask || o.title); say = ""; }
      if (o.kind === "billede") await fillPhoto(made, o.query || o.title, o.en);
      if (o.pass) { await pass(made, o.pass); say = ""; }
    }
    if (o.op === "insert") {
      const to = real(o.to), from = o.from.map(real); from.forEach((f) => fly(f, to)); const r = insert(board(), from, to);
      if (!r.ok.length) { say = "Det kan jeg ikke sætte ind dér – prøv et dokument"; continue; } set(r.board); r.ok.forEach(docs); say = `${r.ok.length > 1 ? r.ok.length + " ting" : P(r.ok[0])?.title || "Det"} er sat ind i ${P(to).title || "dokumentet"}`;
    }
    if (o.op === "close") { const bake = {}; for (const p of board().panels) if (o.ids.includes(p.id) && board().panels.some((d) => d.kind === "dok" && !o.ids.includes(d.id) && d.doc.sections.some((s) => s.ref === p.id))) { const s = asText(p) || (await shot(p)); if (s) bake[p.id] = s; } set(closePanels(board(), o.ids, bake)); say = o.ids.length > 1 ? "Ryddet" : "Lukket"; }
    if (o.op === "focus") { set({ ...board(), focus: real(o.id) || "", active: real(o.id) || board().active }, { remember: false }); if (o.id) show(real(o.id)); }
    if (o.op === "mode") { const p = P(real(o.id)); if (p && (p.kind === "hus" || p.kind === "ting")) { patch(p.id, { mode: o.mode === "video" ? "3d" : p.kind === "ting" && o.mode === "facade" ? "2d" : o.mode, ...(o.side ? { side: o.side } : {}), ...(o.tag != null ? { tag: o.tag } : {}) }); docs(p.id); say = o.mode === "3d" ? "3D i rigtige mål – træk for at dreje, knib for at zoome" : o.mode === "facade" ? `Facaden mod ${P(p.id).side || "syd"}` : ""; }
      else if (p && (p.kind === "tegning" || p.kind === "graf")) { patch(p.id, { mode: p.kind === "graf" && o.mode === "video" ? "3d" : o.mode }); docs(p.id); say = o.mode === "3d" ? "3D – træk for at dreje" : ""; } }
    if (o.op === "form") { made = await omdanTil(real(o.id), { til: "model", said: "3d" }); say = ""; }
    if (o.op === "omdan") { made = (await omdanTil(real(o.id), o)) || made; say = ""; }
    if (o.op === "chart") { grown.delete(real(o.id)); patch(real(o.id), { chart: o.chart, ...(o.chart.title ? { title: o.chart.title } : {}) }); docs(real(o.id)); say = "Grafen er rettet"; }
    if (o.op === "glem") { state.settings.hoert = []; useLearned([]); save("settings"); say = "Jeg har glemt dine rettelser"; }
    if (o.op === "holo") { await holo(real(o.id)); say = ""; }
    if (o.op === "cut") { const s = P(real(o.id))?.spec; if (s) { await run([{ op: "new", kind: "svar", title: `Stykliste – ${s.navn}`, md: `**${tingFacts(s)}**\n\n${cutList(tingParts(s)).map((x) => "- " + x).join("\n")}\n\nMålene er længde × bredde × tykkelse. Beslag, skruer og savsnit er ikke regnet med.` }]); say = "Styklisten er klar"; } }
    if (o.op === "look") { patch(real(o.id), { look: o.look }); say = "Ny farve"; }
    if (o.op === "edit") { await edit(P(real(o.id))); say = ""; }
    if (o.op === "doc") { patch(real(o.id), { doc: o.doc, title: o.doc.title }); keep(real(o.id)); say = "Dokumentet er rettet"; }
    if (o.op === "size") { const p = P(o.id); if (narrow()) set({ ...board(), focus: o.k > 1 ? p.id : "" }, { remember: false }); else { const w = clamp(p.w * o.k, 0.16, 1), h = clamp(p.h * o.k, 0.18, 1); set({ ...board(), hand: true, active: p.id, panels: board().panels.map((q) => (q.id === p.id ? { ...q, w, h, x: clamp(p.x + (p.w - w) / 2, 0, 1 - w), y: clamp(p.y + (p.h - h) / 2, 0, 1 - h) } : q)) }); front(p.id); } }
    if (o.op === "move") { const p = P(o.id), x = o.dir === "venstre" ? 0 : o.dir === "højre" ? 1 - p.w : o.dir === "midten" ? (1 - p.w) / 2 : p.x, y = o.dir === "op" ? 0 : o.dir === "ned" ? 1 - p.h : o.dir === "midten" ? (1 - p.h) / 2 : p.y; set({ ...board(), hand: true, active: p.id, panels: board().panels.map((q) => (q.id === p.id ? { ...q, x, y } : q)) }); front(p.id); }
    if (o.op === "arrange") set({ ...arrange(board(), true), focus: "" });
    if (o.op === "pass") await pass(real(o.id), o.text);
    if (o.op === "export") { await gem(real(o.id), o.as); say = ""; }
  }
  if (say) setStatus(say); return made;
}
const front = (id) => { const e = els.get(id); e?.parentNode?.append(e); };
let showT = 0;
/** Telefon: rul panelet frem – og ret efter, hvis siden flyttede sig imens (animation, 3D der bliver klar). Rører man selv skærmen, slipper vi. */
function show(id) {
  if (!narrow()) return; clearTimeout(showT); let left = 5, free = false; const stop = () => { free = true; }; addEventListener("touchstart", stop, { once: true, passive: true }); addEventListener("wheel", stop, { once: true, passive: true });
  const go = () => { const el = els.get(id); if (free || !el?.isConnected) return; const y = el.getBoundingClientRect().top, room = document.scrollingElement.scrollHeight - innerHeight - scrollY; if (left === 5 || y < 55 || (y > 110 && room > 4)) scrollTo({ top: Math.max(0, scrollY + y - 70), behavior: left === 5 ? "smooth" : "instant" }); if (--left) showT = setTimeout(go, left === 4 ? 900 : 600); };   // første gang blødt; bagefter direkte på plads. Selv regnet ud: ikke alle browsere husker luften til topbjælken
  showT = setTimeout(go, 60);
}
/** Sætningen gælder tegningen: uden AI, når det kan lade sig gøre – ellers tegner AI'en, mens man ser på. */
async function pass(id, text) {
  const p = P(id); if (p?.kind === "design") return designIt(id, text); if (p?.kind === "model") return p.form ? retForm(id, text) : former(id, { said: text }); if (p?.kind === "hus" || p?.kind === "ting") return retMaal(id, text); if (p?.kind !== "tegning") return plan(text); const put = (scene, say) => { const moving = scene.acts?.length && p.mode === "2d"; patch(id, { scene, preview: undefined, ...(p.title === "Tegning" && scene.title ? { title: scene.title } : {}), ...(moving ? { mode: "video" } : p.mode === "video" && !scene.acts?.length ? { mode: "2d" } : {}) }); docs(id); setStatus(say); };
  const q = quickAny(text, p.scene); if (q) { const r = applyOps(p.scene, q.ops); return put({ ...r.scene, last: q.ops.remove || !q.name ? r.scene.last : q.name }, q.say); }
  const c = quickChain(text, p.scene, quickAny); if (c) return put(c.scene, c.says.slice(0, 3).join(" · "));
  setStatus("Tegner …"); let n = 0; const base = p.scene, video = p.mode === "video";
  const raw = await generate(sketchPrompt(base, text, { video, lib: LIB_NAMES, backs: BACK_NAMES }), { json: true, temperature: 0.4, max_tokens: 3400, onToken: (full) => { const add = partialAdds(full), lib = partialList(full, "lib"); if (video || add.length + lib.length <= n) return; n = add.length + lib.length; const el = els.get(id), now = P(id); if (el && now?.mode === "2d") draw({ ...now, preview: applyOps(base, expandLib(noLetters({ objects: partialList(full, "objects"), add, lib }, text), base)).scene }, el); } });
  let ops = noLetters(parseOps(raw), text, p.scene); if (!ops) { setStatus("Tegner …"); ops = noLetters(parseOps(await generate(sketchPrompt(base, text, { video, lib: LIB_NAMES, backs: BACK_NAMES }), { json: true, temperature: 0.2, max_tokens: 3400 })), text, p.scene); } if (!ops) { paint(); return setStatus("AI'en svarede ikke rigtigt to gange – prøv igen om lidt"); } if (ops.andet) { paint(); const el = els.get(id); if (el && P(id)) draw(P(id), el); return plan(text); }   // tegneren: "det her er ikke til mig"
  const r = applyOps(P(id).scene, expandLib(ops, P(id).scene)); put(r.scene, "Tegnet");
  // en ny, enkel tegning: kig på den igen og gør den mere detaljeret, hvis René ikke allerede er videre
  const mine = ops.objects?.length && !ops.lib?.length && !video && (ops.add || []).length >= 3 && r.added.length < 34; if (!mine || pending > 1) return; setStatus("Tegner detaljer …"); const før = P(id).scene;
  try { const o = noLetters(parseOps(await generate(sketchPrompt(før, `Se tegningen af ${Object.keys(før.objects).join(" og ")} efter. Ret proportioner, der ikke passer, og tilføj 10-20 detaljer (skygge, lys, kanter, mønster, små dele), så den ligner det, jeg bad om: ${text}. Behold alt det, der er godt.`), { json: true, temperature: 0.3, max_tokens: 2600 })), text, før); if (o && !o.andet && !o.clear && !(o.remove?.length > 6) && P(id)?.scene === før) { const q = applyOps(før, { ...o, title: undefined, bg: undefined, back: undefined }); if (q.added.length + q.changed.length) return put(q.scene, "Tegnet"); } } catch (e) { console.warn("bord: detaljer", e); }
  setStatus("Tegnet");
}
/** Flyer, plakat, opslag …: AI'en designer, mens man ser på – eller retter det, der er. */
async function designIt(id, text, fresh = false) {
  const p = P(id); fresh ||= !p.design; const base = fresh ? cleanDesign({ format: guessFormat(text) || "a4", title: p.title, pages: [{ bg: "#ffffff", els: [] }] }) : p.design; let n = 0;
  setStatus(fresh ? "Designer …" : "Retter designet …");
  const onToken = (full) => { const add = partialEls(full); if (add.length <= n) return; n = add.length; const fm = /"format"\s*:\s*"(\w+)"/.exec(full)?.[1], bg = /"bg"\s*:\s*"(#[0-9a-fA-F]{3,8})"/.exec(full)?.[1], el = els.get(id); if (!el) return; const b = fresh && FORMATS[fm] ? { ...base, format: fm } : base; drawDesign(designOps(b, fresh ? { page: 1, ...(bg ? { bg } : {}), add } : { page: 1, add: add.filter((e) => !findEl(b, e.id)) }).design, el.querySelector(".bd-body")); };
  const ops = await igen(() => generate(designPrompt(base, text, { pageIdx: 0, fresh }), { json: true, temperature: fresh ? 0.7 : 0.4, max_tokens: fresh ? 4000 : 2500, onToken }), parseJson);
  if (!P(id)) return; if (!ops) { paint(); return setStatus("AI'en svarede ikke rigtigt to gange – prøv igen om lidt"); }
  const d = designOps(base, fresh ? { ...ops, pages: ops.pages || [{ els: ops.add || [], bg: ops.bg }] } : { page: 1, ...ops }).design; patch(id, { design: d, ...(fresh ? { title: d.title || p.title } : {}) }, { remember: !fresh }); docs(id); setStatus(fresh ? "Designet er klar – sig, hvad der skal ændres" : "Designet er rettet");
  const ask = d.pages.flatMap((g) => g.els).filter((e) => e.type === "image" && !e.src && e.query).slice(0, 6); if (!ask.length) return;
  const { findImage } = await import("./docs-make.js"); const got = await Promise.all(ask.map((e) => findImage(e.query).catch(() => null))); const now = P(id); if (!now?.design) return;
  const src = new Map(ask.map((e, i) => [e.id, got[i]]).filter(([, g]) => g?.url)); if (src.size) { patch(id, { design: { ...now.design, pages: now.design.pages.map((g) => ({ ...g, els: g.els.map((e) => (src.has(e.id) && !e.src ? { ...e, src: src.get(e.id).url, credit: src.get(e.id).credit || "" } : e)) })) } }, { remember: false }); docs(id); }
}
/** Et spørgsmål: svaret kommer frem som et panel, mens det bliver skrevet. */
async function answer(id, ask) {
  setStatus("Tænker …"); const now = new Date().toLocaleString("da-DK", { dateStyle: "full", timeStyle: "short" });
  const md = String(await generate([{ role: "system", content: `Du er Jarvis. Svar René på dansk, kort og konkret (højst 120 ord), i almindelig tekst med korte afsnit eller punkter. Er du ikke sikker, så sig det – find ikke på tal. Nu er det ${now}.\nPå bordet foran ham ligger:\n${describeBoard({ ...board(), panels: board().panels.filter((p) => p.id !== id) })}${board().panels.filter((p) => p.kind === "liste").map((p) => `\n${p.title}: ${asText(p).items.slice(0, 25).join("; ")}`).join("")}` }, { role: "user", content: ask }], { temperature: 0.3, max_tokens: 700, onToken: (full) => { const el = els.get(id), p = P(id); if (el && p) draw({ ...p, preview: full }, el); } })).trim();
  if (P(id)) { patch(id, { md }, { remember: false }); docs(id); setStatus(""); }
}
/** Et hus eller en ting med rigtige mål: først uden AI, ellers bygger AI'en delene. */
async function byg(id, o) {
  const p = P(id), said = o.said || p.title;
  if (p.kind === "ting") {
    let s = tingFromWords(said); if (!s) { setStatus("Regner målene ud …"); s = parseTing(await generate(tingPrompt(null, said), { json: true, temperature: 0.2, max_tokens: 3500 })); }
    if (!P(id)) return; if (!s) { run([{ op: "close", ids: [id] }]); return setStatus("Den kunne jeg ikke bygge – sig, hvad det er, og hvor stor den skal være"); }
    patch(id, { spec: s, title: s.navn }, { remember: false }); docs(id); return setStatus(`${tingFacts(s)}${s.type === "fri" ? " (bygget af AI – tjek målene)" : ""}`);
  }
  if (o.mine) { const m = state.settings.cadModel; if (!m?.walls?.length) { run([{ op: "close", ids: [id] }]); return setStatus("Du har ingen hustegning endnu – sig fx “tegn et hus på 120 kvadratmeter med tre værelser”"); } state.settings.cadProjectId ||= newId(); const pr = (state.settings.cadProjects || []).find((x) => x.id === state.settings.cadProjectId); patch(id, { model: m, projId: state.settings.cadProjectId, title: pr?.name || projectName(m) }, { remember: false }); docs(id); return setStatus(husFacts(m, P(id).title)); }
  let h = husFromWords(said);
  if (!h) { setStatus("Tegner huset …"); const j = parseOps(await generate([{ role: "system", content: PROGRAM_PROMPT }, { role: "user", content: said }], { json: true, temperature: 0.2, max_tokens: 800 })); try { const m = applyBuild(husModel(normalizeProgram(j)), {}); h = { m, navn: "Hus", tekst: husFacts(m, "Hus") }; } catch {} }
  if (!P(id)) return; if (!h) { run([{ op: "close", ids: [id] }]); return setStatus("Sig, hvor stort huset skal være, og hvilke rum det skal have"); }
  patch(id, { model: h.m, projId: newId(), title: `${h.navn} ${String(husMaal(h.m).m2 * floorsOf(h.m)).replace(".", ",")} m²` }, { remember: false }); keepHus(id); docs(id); setStatus(h.tekst);
}
/** Hvad er der at sige om modellen – mål, vægt, tid, og om den kan printes? */
const omForm = (f) => { const m = meshOf(f, 64, letterField); return m ? { m, c: checkForm(m) } : null; };
function vis(id, form, say = "", opt = {}) {
  const x = omForm(form); if (!x || !P(id)) { setStatus("Den form kunne ikke bygges – sig det på en anden måde"); return null; }
  patch(id, { form, mode: "3d", ...(form.navn && !opt.navn ? { title: form.navn } : {}) }, { remember: opt.remember !== false }); docs(id); setStatus(`${say ? say + " · " : ""}${formFacts(form, x.c)}${form.note && !say ? ". " + form.note : ""}`); return x.c;
}
/** Spørg AI'en om en form, og vis delene, efterhånden som de kommer. */
async function spørg(id, spec, said, note = "") {
  let n = 0, sidst = 0; const ask = () => generate(formPrompt(spec, said, { note }), { json: true, temperature: spec ? 0.2 : 0.35, max_tokens: spec ? 2600 : 3800, onToken: (full) => {
    if (spec) return; const l = partialForm(full), now = performance.now(); if (l.length <= n || now - sidst < 700 || !l.some((p) => !p.cut) || !P(id)) return; n = l.length; sidst = now; patch(id, { form: { navn: P(id).title, parts: l, live: true } }, { remember: false }); setStatus(`Former … ${n} dele`); } });
  const r = await igen(ask, (raw) => parseForm(raw, spec, said)); if (!r) return null; const x = omForm(r.spec); if (x && x.c.pieces > (r.spec.pieces || 1)) { const a = attach(r.spec, letterField); if (a.moved.length) r.spec = { ...r.spec, parts: a.parts }; } return r;
}
/** En ny 3D-model: færdig fra biblioteket, når den findes – ellers former AI'en den, mens man ser på. */
async function former(id, o) {
  const said = o.said || P(id).title, w = wantsForm(said) || wantsForm(`lav en 3d-model af ${said}`); if (!w?.what) return setStatus("Hvad skal modellen forestille? Sig fx “en drage” eller “en holder til mine briller”");
  let klar = formFromWords(w); const navn = textIn(said);
  if (klar) { if (navn) klar = editForm(klar, `skriv ${navn} på den`)?.spec || klar; vis(id, klar, "", { remember: false }); const rest = navn ? "" : w.rest; if (rest) { setStatus(`Tilføjer: ${rest} …`); await retForm(id, `${rest} (modellen er lige lavet; tilføj eller ret kun det)`); } return; }
  setStatus("Former modellen …"); let r = null; try { r = await spørg(id, null, w.what + (navn ? ` (med teksten "${navn}")` : "")); } catch (e) { if (P(id) && !P(id).form) await run([{ op: "close", ids: [id] }]); throw e; }
  if (!P(id)) return; if (!r) { await run([{ op: "close", ids: [id] }]); return setStatus("Den fik jeg ikke formet – sig gerne, hvad det er, med lidt flere ord"); }
  const x = parsedSize(r.spec, w), c = vis(id, x, "", { remember: false }); if (!c) return;
  if (pending > 1) return;   // René er allerede videre
  // anden runde: Jarvis ser sin egen model efter og gør den mere detaljeret
  setStatus("Finpudser detaljerne …"); const før = P(id).form; try { const b = await spørg(id, før, w.what, polishNote(c)); if (b && P(id)?.form === før) { const y = omForm(b.spec); if (y && y.c.pieces <= Math.max(1, c.pieces) && y.c.open === 0) return void vis(id, b.spec, "", { remember: true }); } } catch (e) { console.warn("bord: finpuds", e); }
  if (P(id)?.form === før) setStatus(formFacts(før, c));
}
const parsedSize = (spec, w) => { const m = parseMaal(w.what); return m.h || m.w || m.d || m.one || m.list.length === 3 ? sizeForm(spec, m) : spec; };
async function retForm(id, text) {
  const p = P(id); if (!p?.form) return; let t = text; if (/^skriv mit navn på/i.test(t)) { const n = String(state.settings.name || state.settings.userName || "René").split(" ")[0]; t = `skriv ${n} på den`; }
  const e = editForm(p.form, t); if (e) return void vis(id, e.spec, e.tekst, { navn: true });
  setStatus("Former om …"); const r = await spørg(id, p.form, t); if (!P(id)) return; if (!r) return plan(text); vis(id, r.spec, r.svar || "Rettet", { navn: r.spec.navn === p.form.navn });
}
/** Det samme spørgsmål én gang til, når AI'ens svar ikke kunne bruges – René skal ikke sige det igen. */
async function igen(ask, brugbar) { let x = null; for (let i = 0; i < 2; i++) { try { x = brugbar(await ask(i)); } catch (e) { if (i) throw e; console.warn("bord: prøver igen", e); await new Promise((r) => setTimeout(r, 900)); } if (x) return x; } return null; }
/** Et panel af en anden slags med det samme indhold: hvad som helst kan blive til hvad som helst. Returnerer det nye panel. */
async function omdanTil(id, o) {
  const p = P(id); if (!p) return ""; const tekst = asText(p), ind = indhold(p, tekst?.md || tekst?.items?.map((x) => "- " + x).join("\n")), billed = ["tegning", "model", "hus", "ting", "billede"].includes(p.kind), navn = /^(?:tegning|3d-model|dokument|graf|svar)$/i.test(p.title) ? Object.keys(p.scene?.objects || {})[0] || p.title : p.title, søster = (k) => board().panels.find((q) => q.kind === k && (q.id === p.fra || q.fra === p.id));
  if (o.til === "andet") { // "lav den om til en hund": samme sted, en ny ting
    const hvad = o.hvad.replace(/^(?:en|et) /, ""); if (p.kind === "model") { patch(id, { title: hvad.replace(/^./u, (c) => c.toUpperCase()) }); await former(id, { said: `lav en 3d-model af en ${hvad}` }); return id; }
    if (p.kind !== "tegning") { await plan(o.said); return ""; } patch(id, { scene: emptyScene(), mode: "2d", title: hvad.replace(/^./u, (c) => c.toUpperCase()) }); await pass(id, `tegn en ${hvad}`); return id; }
  if (o.til === "model" || o.til === "holo") {
    if (p.kind === "hus") { await run([{ op: "mode", id, mode: "3d" }]); return id; } if (p.kind === "graf" && o.til === "model") { await run([{ op: "mode", id, mode: "3d" }]); return id; }
    let n = p.kind === "model" ? id : søster("model")?.id || "";
    if (n && n !== id && p.kind === "tegning" && P(n).fraScene !== sceneKey(p.scene)) n = "";           // tegningen er ændret siden: form den igen
    if (!n) { n = p.kind === "tegning" && p.scene?.shapes?.length ? await tilForm(id) : await run([{ op: "new", kind: "model", title: navn, said: `lav en 3d-model af ${navn}` }]); if (n && n !== id && P(n)) patch(n, { fra: id, ...(p.scene ? { fraScene: sceneKey(p.scene) } : {}) }, { remember: false }); }
    if (!P(n)?.form) return n; show(n); if (!!P(n).holo !== (o.til === "holo")) { stopView(n); patch(n, { holo: o.til === "holo" }); setStatus(o.til === "holo" ? "Hologram – træk for at dreje, knib for at komme tæt på" : ""); }
    if (o.saa && !/^(?:vis|se|drej|vend|rot)/.test(o.saa)) await retForm(n, o.saa); else if (o.saa) for (let i = 0; i < 60 && P(n); i++) { const v = views.get(n)?.three; if (v) { v.spin = false; v.yaw = /side/.test(o.saa) && !/bag|alle/.test(o.saa) ? 1.45 : Math.PI - 0.5; if (/rundt|alle/.test(o.saa)) v.spin = true; break; } await new Promise((r) => setTimeout(r, 100)); }
    if (o.gem) await gem(n, "3mf"); return n;
  }
  if (o.til === "tegning") { const s = søster("tegning"); if (s) { if (s.mode !== "2d") patch(s.id, { mode: "2d" }); await run([{ op: "focus", id: s.id }]); return s.id; } const n = await run([{ op: "new", kind: "tegning", title: navn, pass: billed ? `tegn ${/^(?:en|et) /i.test(navn) ? "" : "en "}${navn.toLowerCase()}` : `tegn et billede, der viser det vigtigste i dette uden ord: ${ind.slice(0, 300)}` }]); if (P(n)) patch(n, { fra: id }, { remember: false }); return n; }
  if (o.til === "film") { const s = p.kind === "tegning" ? p : søster("tegning"); if (s) { await run([{ op: "mode", id: s.id, mode: "video" }]); show(s.id); return s.id; } if (p.kind === "model") { await filmForm(id); return id; } const n = await omdanTil(id, { ...o, til: "tegning" }); if (P(n)?.kind === "tegning") await run([{ op: "mode", id: n, mode: "video" }]); return n; }
  if (o.til === "dok") {
    if (billed || p.kind === "design") return run([{ op: "new", kind: "dok", title: navn }, { op: "insert", from: [id], to: "$ny" }]);
    const n = await run([{ op: "new", kind: "dok", title: navn }]); if (p.kind === "graf") await run([{ op: "insert", from: [id], to: n }]); await fillDoc(n, `${o.hvad || "et dokument"} ud fra dette indhold. Brug kun det, der står her – find ikke på noget:\n${ind}`); return n;
  }
  if (o.til === "design") {
    const n = await run([{ op: "new", kind: "design", title: navn, said: `${o.hvad || "plakat"} om ${navn}. ${billed ? "Lad der være et stort tomt felt midt på til et billede, og sæt overskrift og kort tekst over og under." : `Brug dette indhold og ingen andre oplysninger:\n${ind.slice(0, 3000)}`}` }]);
    if ((billed || p.kind === "graf") && P(n)?.design) { const s = await shot(p); if (s && P(n)) patch(n, { design: medBillede(P(n).design, s) }, { remember: false }); } return n;
  }
  if (o.til === "graf") {
    const n = await run([{ op: "new", kind: "graf", title: "Graf", type: o.type || "bar" }]); setStatus("Finder tallene …");
    const c = await igen(() => generate([{ role: "system", content: 'Find tallene i teksten, og lav dem til en graf. Svar KUN med JSON: {"type":"bar|line|pie","title":"kort dansk titel","unit":"kr.|%|stk.|…","items":[["navn",tal],…]}. Brug kun tal, der står i teksten. Er der ingen tal, så tæl det, der kan tælles (fx punkter pr. afsnit).' }, { role: "user", content: ind }], { json: true, temperature: 0.1, max_tokens: 900 }), (r) => { const j = parseOps(r); return j?.items?.length ? cleanChart({ ...j, from: "ai", type: o.type || j.type }) : null; });
    if (!P(n)) return ""; if (!c) { await run([{ op: "close", ids: [n] }]); setStatus("Der er ingen tal i det, så en graf vil være tom"); return ""; } patch(n, { chart: c, title: c.title || navn }, { remember: false }); setStatus("Grafen er lavet ud fra teksten"); return n;
  }
  if (o.til === "punkter") { const n = await run([{ op: "new", kind: "dok", title: navn }]); await fillDoc(n, `en kort punktliste ("items") ud fra dette. Brug kun det, der står her:\n${ind}`); return n; }
  await plan(o.said); return "";
}
const sceneKey = (s) => { let h = 7; for (const c of JSON.stringify([s?.shapes, s?.objects])) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
/** Billedet midt i designet, hvor AI'en lod plads være: under det øverste og over det nederste. */
function medBillede(d, s) {
  const f = FORMATS[d.format] || { w: 794, h: 1123 }, els = d.pages[0]?.els || [], tekst = els.filter((e) => e.type === "text"), over = tekst.filter((e) => e.y + e.h / 2 < f.h * 0.42), under = tekst.filter((e) => e.y + e.h / 2 >= f.h * 0.42), top = Math.min(f.h * 0.45, Math.max(f.h * 0.06, ...over.map((e) => e.y + e.h + 12))), bund = Math.max(top + f.h * 0.25, Math.min(f.h * 0.94, ...under.map((e) => e.y - 12))), hh = bund - top, w = Math.min(f.w * 0.86, hh / s.ratio), h = w * s.ratio;
  const img = { id: "tegningen", type: "image", x: Math.round((f.w - w) / 2), y: Math.round(top + (hh - h) / 2), w: Math.round(w), h: Math.round(h), src: s.url, radius: 14 }, at = Math.max(0, els.findIndex((e) => e.type === "text")); return cleanDesign({ ...d, pages: d.pages.map((g, i) => (i ? g : { ...g, els: [...els.filter((e) => !(e.type === "image" && !e.src)).slice(0, at), img, ...els.filter((e) => !(e.type === "image" && !e.src)).slice(at)] })) });
}
/** En film, der går hele vejen rundt om modellen. */
async function filmForm(id) {
  const t = views.get(id)?.three, cv = t?.renderer?.domElement; if (!cv || !canRecord(cv)) return setStatus("Denne browser kan ikke optage film – træk i modellen for at dreje den"); t.spin = false; const y0 = t.yaw, len = 8; t.clean = true;
  try { const blob = await recordCanvas(cv, len, (s) => { t.yaw = y0 + (Math.PI * 2 * s) / len; }, (s) => setStatus(`Filmer rundt om modellen … ${s} sek.`)), name = `${fileBase({ title: P(id)?.title || "model" })}.${blob.type.includes("mp4") ? "mp4" : "webm"}`; await saveFile(blob, name); lastExport = { name, bytes: blob.size }; setStatus(`Gemt: ${name}`); } finally { t.clean = false; t.spin = true; }
}
/** Tegningen bliver til en rigtig 3D-model – ikke bare en tyk tegning. */
async function tilForm(id) {
  const p = P(id); if (!p?.scene?.shapes?.length) return ""; const kendt = formFromScene(p.scene), titel = p.title === "Tegning" ? kendt?.navn || "3D-model" : p.title;
  if (kendt) { const n = await run([{ op: "new", kind: "model", title: titel, form: kendt }]); vis(n, kendt, "", { remember: false, navn: true }); return n; }
  if (!aiReady()) { patch(id, { mode: "3d" }); setStatus("3D af tegningen – AI'en er ikke klar til at forme en rigtig model"); return id; }
  setStatus("Former en rigtig 3D-model af tegningen …"); const n = await run([{ op: "new", kind: "model", title: titel, form: null, vent: true }]); let r = null;
  try { r = await spørg(n, null, `${p.title}: ${Object.keys(p.scene.objects || {}).join(", ")}`, `Lav denne flade tegning om til en rigtig 3D-model med dybde. Gæt, hvordan den ser ud fra siden og bagfra. Behold farverne.
${describeScene(p.scene).slice(0, 2600)}`); } catch (e) { console.warn("bord: til 3D", e); }
  if (!P(n)) return id; if (!r) { await run([{ op: "close", ids: [n] }]); patch(id, { mode: "3d" }); setStatus("Jeg kunne ikke forme en model – her er tegningen i 3D"); return id; } vis(n, r.spec, "", { remember: false }); return n;
}
async function retMaal(id, text) {
  const p = P(id); if (!(p?.model || p?.spec)) return;
  if (p.kind === "ting") {
    const e = editTing(p.spec, text); if (e) { patch(id, { spec: e.spec }); docs(id); return setStatus(e.tekst); }
    setStatus("Bygger om …"); const s = parseTing(await generate(tingPrompt(p.spec, text), { json: true, temperature: 0.2, max_tokens: 3500 })); if (!s || !P(id)) return setStatus("Det forstod jeg ikke – sig fx “gør den 90 cm bred”"); patch(id, { spec: { ...s, farve: p.spec.farve, materiale: p.spec.materiale }, title: s.navn }); docs(id); return setStatus(s.svar || tingFacts(s));
  }
  const ops = husOps(text, p.model); let m, say;
  if (ops) { const r = runHus(p.model, ops); m = r.gjort.length ? r.m : null; say = [...r.gjort, ...r.fejl].join(" "); }
  else { setStatus("Retter huset …"); const r = await editWithAI(generate, p.model, text); m = r.changed ? r.m : null; say = r.tekst.replace(/\n/g, " "); }
  if (m && P(id)) { const s = husMaal(m); patch(id, { model: m, title: /^(?:Hus|Sommerhus|Lejlighed) [\d,]+ m²$/.test(p.title) ? `${p.title.split(" ")[0]} ${String(+(s.m2 * floorsOf(m)).toFixed(1)).replace(".", ",")} m²` : p.title }); keepHus(id); docs(id); if (document.getElementById("holoCad")) holo(id); }
  setStatus(say || "Det kunne jeg ikke ændre");
}
/** Huset gemmes som et projekt under Tegning – samme tegning begge steder. */
function keepHus(id) {
  const p = P(id); if (!p?.model?.walls?.length || !p.projId) return; const list = state.settings.cadProjects || [], old = list.find((x) => x.id === p.projId); if (old && same(old.model, p.model)) return;
  state.settings.cadProjects = upsertProject(list, p.projId, p.model, { name: old?.name || p.title }); if (state.settings.cadProjectId === p.projId) { state.settings.cadModel = p.model; dispatchEvent(new CustomEvent("jarvis:model", { detail: p.model })); } save("settings");
}
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Er huset rettet i Tegning siden sidst, så hent det nye. */
function pullHus() { for (const p of board().panels) if (p.kind === "hus" && p.projId) { const m = p.projId === state.settings.cadProjectId ? state.settings.cadModel : (state.settings.cadProjects || []).find((x) => x.id === p.projId)?.model; if (m?.walls?.length && !same(m, p.model)) { patch(p.id, { model: m }); docs(p.id); } } }
async function holo(id) {
  const p = P(id); if (!p?.model) return setStatus("Der er intet hus at vise endnu"); if (board().active !== id) { B = { ...board(), active: id }; persist(); } setStatus("Tænder hologrammet …"); const H = await import("./holo-cad.js");
  await H.openHologram({ model: p.model, edit: false, onChange: (m) => { if (P(id) && m?.walls?.length) { patch(id, { model: m }); keepHus(id); docs(id); } }, aiEdit: async (m, t) => { const o = husOps(t, m); if (o) { const r = runHus(m, o); if (r.gjort.length) return r.m; } const r = await editWithAI(generate, m, t); if (!r.changed) throw new Error(r.tekst); return r.m; } }); setStatus("Hologram – sig, hvad der skal ændres");
}
let linked = null;   // panelet, der lige nu rettes på Lærredet eller i Design-studiet – ændringerne kommer med tilbage
/** En vej tilbage, mens man retter et andet sted. */
function backChip() {
  document.querySelector(".bd-back")?.remove(); const b = document.createElement("button"); b.type = "button"; b.className = "bd-back"; b.textContent = "← Bordet"; b.onclick = () => deps.go("bord"); document.body.append(b);
  const away = () => { if (R() || !document.querySelector(".skx, .gfx, .cad-app")) b.remove(); else setTimeout(away, 1200); }; setTimeout(away, 2500);
}
async function edit(p) {
  if (!p || !deps.go) return;
  if (p.kind === "hus") { if (!p.model) return; keepHus(p.id); state.settings.cadProjectId = p.projId; state.settings.cadModel = p.model; state.settings.cadPane = "plan"; save("settings"); dispatchEvent(new CustomEvent("jarvis:model", { detail: p.model })); deps.go("tegning"); return backChip(); }
  if (p.kind === "tegning") { const Sk = await import("./sketch-ui.js"); Sk.openScene(p.scene, p.mode); linked = { id: p.id, kind: "tegning" }; deps.go("laerred"); return backChip(); }
  const G = await import("./grafik-ui.js"), d = p.kind === "design" ? p.design : await designOf(p); if (!d) return setStatus("Designet er ikke klar endnu");
  G.openDesign({ ...d, title: p.title }, { status: "Ret, hvad du vil – sig “tilbage til bordet”, når du er færdig" }); linked = p.kind === "design" ? { id: p.id, kind: "design", did: G.snapshot().design?.id } : null; deps.go("grafik"); backChip();
}
async function comeBack() {
  pullHus();
  document.querySelector(".bd-back")?.remove(); const l = linked; linked = null; if (!l || !P(l.id)) return;
  if (l.kind === "tegning") { const s = (await import("./sketch-ui.js")).snapshot(); if (s.scene?.shapes) { patch(l.id, { scene: s.scene, mode: s.mode }); docs(l.id); } }
  else { const d = (await import("./grafik-ui.js")).snapshot().design; if (d && d.id === l.did) { patch(l.id, { design: d }); docs(l.id); } }
}
/** Alt andet: AI'en planlægger, hvad der skal ske på bordet. */
async function plan(text) {
  setStatus("Tænker …"); const j = await igen(() => generate(boardPrompt(board(), text, before, anden), { json: true, temperature: 0.2, max_tokens: 3200 }), parseOps);
  if (!j) return setStatus("AI'en svarede ikke rigtigt to gange – prøv igen om lidt"); const p = cleanPlan(j, board());
  if (!p.do.length && !p.say) { await run([{ op: "new", kind: "svar", title: text.slice(0, 60), ask: text }]); return; } if (p.do.length) await run(p.do); setStatus(p.say || (p.do.length ? "Klar" : "Det ved jeg ikke, hvordan jeg gør endnu"));
}
/** Egne tal, som appen allerede har. */
async function ownData(about) {
  if (!/omsætning|fakturer|indtægt|indtjening/.test(about)) return null; const { monthly } = await import("./dash-pro.js"), n = +(/(\d+) mån/.exec(about)?.[1] || 6), m = monthly(state.business, new Date(), Math.min(24, Math.max(2, n)));
  return m.some((x) => x.sum) ? cleanChart({ title: "Omsætning pr. måned", unit: "kr.", from: "app", items: m.map((x) => [x.label, Math.round(x.sum)]) }) : null;
}
async function fillChart(id, about) {
  const mine = await ownData(norm(about)), type = P(id).chart.type; if (mine) { grown.delete(id); patch(id, { chart: { ...mine, type }, title: mine.title }, { remember: false }); return; }
  if (/(?:^| )(?:min|mit|mine|vores)(?: |$)/.test(norm(about))) return setStatus("Det har jeg ingen tal for i appen – sig dem, fx “tilføj januar 10 og februar 20”");
  setStatus("Finder tal …"); const raw = await generate([{ role: "system", content: 'Lav data til en graf. Svar KUN med JSON: {"type":"bar|line|pie","title":"kort dansk titel","unit":"kr.|%|…","items":[["navn",tal],…]} med 3-12 punkter. Er du ikke sikker på tallene, så skriv "(anslået)" sidst i titlen.' }, { role: "user", content: about }], { json: true, temperature: 0.2, max_tokens: 700 }), j = parseOps(raw);
  if (!j?.items?.length || !P(id)) return setStatus("Jeg fandt ingen tal – sig dem gerne selv"); const c = cleanChart({ ...j, from: "ai", type: type === "bar" ? j.type : type }); grown.delete(id); patch(id, { chart: c, title: c.title || P(id).title }, { remember: false }); setStatus("Tallene er fra AI – tjek dem, før du bruger dem");
}
async function fillDoc(id, about) {
  setStatus("Skriver …"); const refs = P(id).doc.sections; let n = 0;
  const j = await igen(() => generate([{ role: "system", content: 'Skriv et færdigt dokument på dansk – klart, konkret og uden pladsholdere. Svar KUN med JSON: {"title":"…","subtitle":"…","sections":[{"title":"overskrift","md":"brødtekst, afsnit adskilt af tom linje"},{"title":"…","items":["punkt"]}]}. 3-6 afsnit, medmindre andet er sagt. Find ikke på navne, tal eller kilder.' }, { role: "user", content: `Skriv: ${about}` }], { json: true, temperature: 0.5, max_tokens: 2600,
    onToken: (full) => { const l = partialList(full, "sections"); if (l.length <= n || !P(id)) return; n = l.length; const title = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(full)?.[1] || P(id).title; patch(id, { doc: cleanDoc({ title, sections: [...l, ...refs] }), title }, { remember: false }); } }), parseOps);   // afsnittene kommer frem, mens de bliver skrevet
  if (!j || !P(id)) return setStatus("AI'en svarede ikke rigtigt to gange – prøv igen om lidt"); const doc = cleanDoc({ ...j, sections: [...(j.sections || []), ...refs] }); patch(id, { doc, title: doc.title }, { remember: false }); keep(id); setStatus("Skrevet – sig, hvad der skal rettes");
}
/** Skrevne dokumenter ligger også under Dokumenter, så de ikke forsvinder, når bordet ryddes. */
async function keep(id) {
  const p = P(id); if (!p || !p.doc.sections.some((s) => s.md || s.items)) return;
  try { const [{ saveDoc }, { normalizeDoc }] = await Promise.all([import("./docs-ui.js"), import("./docs.js")]), d = normalizeDoc({ title: p.doc.title, subtitle: p.doc.subtitle, sections: p.doc.sections.filter((s) => !s.ref && !s.image) }, { type: "rapport" }); if (p.docId) d.id = p.docId; saveDoc(d); if (P(id) && !p.docId) patch(id, { docId: d.id }, { remember: false }); } catch (e) { console.warn("bord: gem dokument", e); }
}
async function fillPhoto(id, query, english) {
  const { findImage } = await import("./docs-make.js"); let im = english ? await findImage(query) : null;
  if (!im) { let q = query; if (!english) { try { q = String(await generate([{ role: "user", content: `Oversæt til 1-4 engelske søgeord til et foto, kun ordene: ${query}` }], { temperature: 0, max_tokens: 30 })).replace(/["\n.]/g, " ").trim().slice(0, 60) || query; } catch {} } im = (await findImage(q)) || (q !== query ? await findImage(query) : null); }
  if (!P(id)) return; patch(id, { photo: im ? { query, ...im } : { query, none: true } }, { remember: false }); if (!im) setStatus("Jeg fandt ikke et frit billede af det");
}
// ---------- Gem ----------
async function gem(id, as) {
  const p = P(id); if (!p) return; const base = fileBase({ title: p.title || KINDS[p.kind] }); let blob, name;
  if (p.kind === "hus" && ["dxf", "stl", "step"].includes(as) || p.kind === "ting" && ["dxf", "stl", "step"].includes(as)) {
    const C = await import("./cad.js"), G = await import("./print3d-geo.js"); if (p.kind === "ting" && as !== "stl") return setStatus("Tingen kan gemmes som STL, PDF eller billede");
    const data = as === "dxf" ? C.toDXF(p.model) : as === "step" ? C.toSTEP(p.model) : G.toBinarySTL(p.kind === "hus" ? G.houseMesh(C.mesh3d(p.model), { scale: 1, plate: 0, base: false }) : G.fromPrimitives(tingParts(p.spec))); blob = new Blob([data], { type: "application/octet-stream" }); name = `${base}.${as}`;
  } else if (p.kind === "model" && as !== "png" && as !== "pdf") {
    if (!p.form) return setStatus("Modellen er ikke klar endnu"); setStatus("Gør filen klar til printeren …"); const m = (await fineMesh(p.form, 170)) || meshOf(p.form, 64, letterField); if (!m) return setStatus("Modellen er tom"); const c = checkForm(m);
    if (as === "stl") { const G = await import("./print3d-geo.js"); blob = new Blob([G.toBinarySTL(loose(m), p.title)], { type: "model/stl" }); name = base + ".stl"; } else { const { makeZip, packFiles } = await import("./zip.js"); blob = new Blob([makeZip(await packFiles(threeMF(m, p.title)))], { type: "model/3mf" }); name = base + ".3mf"; }
    const how = await saveFile(blob, name); lastExport = { name, bytes: blob.size }; return setStatus(how === "cancelled" ? "Ikke gemt" : `${name} er klar – åbn den i printerens program (Bambu Studio, PrusaSlicer, Cura). ${formFacts(p.form, c)}`);
  } else if (p.kind === "hus" && as === "print") {
    const C = await import("./cad.js"), G = await import("./print3d-geo.js"); blob = new Blob([G.toBinarySTL(G.houseMesh(C.mesh3d(p.model), { scale: 100, plate: 2 }))], { type: "model/stl" }); name = `${base}-1-100.stl`;
  } else if (p.kind === "design" && as !== "png") {
    if (!p.design) return setStatus("Designet er ikke klar endnu"); setStatus("Laver PDF …"); await Promise.all(p.design.pages.flatMap((g) => g.els).filter((e) => e.type === "image" && e.src).map((e) => loadImg(e.src))); blob = new Blob([await toPdf(p.design, images)], { type: "application/pdf" }); name = base + ".pdf";
  } else if (p.kind === "dok" || as === "pdf" || (p.kind === "hus" || p.kind === "ting") && !as || p.kind === "svar" || p.kind === "liste") {
    setStatus("Laver PDF …"); const q = p.kind === "dok" ? p : { ...p, kind: "dok", doc: cleanDoc({ title: p.title, sections: [{ ref: id, title: "" }] }) }, d = await designOf(q); d.title = p.title; blob = new Blob([await toPdf(d, images)], { type: "application/pdf" }); name = base + ".pdf";
  } else if (as === "film" || (!as && p.mode === "video")) {
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; if (!canRecord(cv)) return setStatus("Denne browser kan ikke optage film"); if (p.kind !== "tegning") return setStatus("Kun tegninger kan gemmes som film"); const c = cv.getContext("2d"), len = p.scene.seconds || 6; drawFrame(c, p.scene, 0); blob = await recordCanvas(cv, len, (t) => drawFrame(c, p.scene, Math.min(t, len)), (s) => setStatus(`Optager filmen … ${s} sek.`)); name = base + (blob.type.includes("mp4") ? ".mp4" : ".webm");
  } else { const s = await shot(p); if (!s) return setStatus("Der er ikke noget at gemme endnu"); try { blob = await (await fetch(s.url)).blob(); } catch { return setStatus("Billedet må ikke hentes derfra – sæt det ind i en PDF i stedet"); } name = base + (blob.type.includes("jpeg") ? ".jpg" : ".png"); }
  const how = await saveFile(blob, name); lastExport = { name, bytes: blob.size }; setStatus(how === "cancelled" ? "Ikke gemt" : `Gemt: ${name}`);
}
/** Til test. */
export const snapshot = () => ({ board: board(), pending, lastExport, threeD: [...views].filter(([, v]) => v.three).map(([k]) => k), pageMm: FORMATS.a4.mm });
