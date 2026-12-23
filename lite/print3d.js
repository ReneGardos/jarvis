// 3D-print: tag et billede eller vælg en skabelon → model → STL til printeren. Foto → relief, lithophane, silhuet
// (udstanset figur) eller AI-model af genstanden; parametriske dele; huset fra Tegning i skala. Geometrien er i print3d-geo.js.
import { $, aiReady, esc, generate, save, state, toast } from "./core.js";
import * as G from "./print3d-geo.js";
import { mesh3d } from "./cad.js";
import { roofGroups } from "./ejendom.js";
import { parseWords, wordsPrompt } from "./print3d-words.js";
import { queue as voiceQueue, register as registerVoice } from "./live-voice.js";

const THREE_URL = "./vendor/three.module.min.js"; // r160, MIT – ligger i appen, så 3D virker uden net
const MODES = [["ord", "Med ord"], ["relief", "Relief"], ["litho", "Lithophane"], ["silhuet", "Silhuet"], ["ai", "AI-model"], ["skabelon", "Skabeloner"], ["hus", "Hus fra Tegning"]];
let cur = null, view = null, img = null;
const S = () => (state.settings.print3d ||= { mode: "relief", width: 100, depth: 3, base: 1.2, res: 160, thr: 50, invert: false, frame: 0, height: 5, material: "PLA", infill: 20, tpl: "aeske", tplv: {}, scale: 100 });

// Stemmen: når siden er åben, bygges og rettes modellen "Med ord" for hver sætning – du kan tale videre imens.
const voiceQ = voiceQueue();
registerVoice({ name: "print3d", live: () => !!document.getElementById("p3View"), hear: (text) => voiceQ(() => fromWords(text)) });

/** Én sætning → ny eller rettet model. Bruges af både stemmen og feltet under "Med ord". */
async function fromWords(text) {
  const s = S(), msg = $("#p3Msg");
  if (s.mode !== "ord") { s.mode = "ord"; save("settings"); document.querySelectorAll(".p3-modes [data-m]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.m === "ord"))); opts(); }
  const said = $("#p3Said"); if (said) said.textContent = `“${text}”`;
  if (!aiReady()) { if (msg) msg.textContent = "⚠️ AI'en er ikke klar – vælg Server under Indstillinger"; return; }
  if (msg) msg.textContent = "🤖 Bygger …";
  let raw = "";
  try { raw = await generate(wordsPrompt(s.wordParts || [], s.wordName || "", text), { json: true, temperature: 0.25, max_tokens: 2500 }); }
  catch (e) { if (msg) msg.textContent = "⚠️ " + (e.message || e); return; }
  const r = parseWords(raw);
  if (!r) { if (msg) msg.textContent = "⚠️ Jeg forstod ikke svaret – sig det gerne igen"; return; }
  s.wordHist = [...(s.wordHist || []), { parts: s.wordParts || [], name: s.wordName || "" }].slice(-15);
  s.wordParts = r.parts; s.wordName = r.name || s.wordName; save("settings");
  opts(); await make();
  if (msg && r.reply && !msg.textContent.startsWith("⚠️")) msg.textContent = r.reply;
}

export function renderPrint3d(host) {
  const s = S();
  host.innerHTML = `<div class="p3-app">
    <div class="card"><h3 style="margin-top:0">3D-print</h3>
      <p class="muted" style="font-size:12.5px;margin-top:0">Tag et billede eller upload et foto – Jarvis laver en model, du kan printe. Relief og lithophane (lys skinner igennem) af fotos, silhuet af logoer og tegninger, AI-genskabelse af genstande, færdige skabeloner og dit hus fra Tegning i skala.</p>
      <div class="seg p3-modes" role="tablist">${MODES.map(([k, l]) => `<button type="button" data-m="${k}" aria-selected="${k === s.mode}">${l}</button>`).join("")}</div>
      <div id="p3Opts" style="margin-top:10px"></div>
      <div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="p3Make" type="button">Byg model</button><button class="btn sub sm" id="p3Stl" type="button" disabled>⬇ STL</button><span id="p3Msg" class="muted" style="font-size:12.5px" aria-live="polite"></span></div>
    </div>
    <div class="p3-view card"><div id="p3View" class="p3-canvas empty-state"><div class="empty">🧊 Vælg en metode og tryk <b>Byg model</b> – modellen vises her.</div></div><div id="p3Stats" class="cad-kpi"></div></div>
    <input type="file" id="p3File" accept="image/*" capture="environment" hidden>
  </div>`;
  host.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { s.mode = b.dataset.m; save("settings"); host.querySelectorAll("[data-m]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); opts(); }));
  $("#p3File").onchange = async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { img = await loadImage(f); opts(); toast("Billede indlæst – tryk Byg model"); } catch (err) { toast("⚠️ " + err.message); } };
  $("#p3Make").onclick = make;
  $("#p3Stl").onclick = () => { if (!cur) return; const blob = new Blob([G.toBinarySTL(cur.mesh, cur.name)], { type: "model/stl" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (cur.name || "model").replace(/[^\wæøåÆØÅ -]/g, "").trim().replace(/\s+/g, "-") + ".stl"; a.click(); toast("STL hentet – åbn den i din slicer (Cura, PrusaSlicer, Bambu Studio)"); };
  opts();
}

function opts() {
  const s = S(), box = $("#p3Opts"); if (!box) return;
  const num = (k, label, step = 1, min = 0, max = 1000) => `<label>${label}<input type="number" data-k="${k}" step="${step}" min="${min}" max="${max}" value="${s[k]}"></label>`;
  const photo = `<button class="p3-drop${img ? " has" : ""}" id="p3Pick" type="button">${img ? `<img class="p3-thumb" src="${img.url}" alt="Valgt billede"><span><b>${esc(img.name)}</b><small>Tryk for at vælge et andet billede</small></span>` : `<span class="p3-drop-ic" aria-hidden="true">📷</span><span><b>Tag eller vælg et billede</b><small>Eller træk et billede herind</small></span>`}</button>`;
  const common = `${num("width", "Bredde (mm)", 1, 10, 300)}`;
  let html = "";
  if (s.mode === "ord") html = `<form id="p3WordsForm" class="row" style="gap:6px"><input id="p3Words" placeholder="fx 'en knage til badeværelset, 6 cm høj' – eller tal" style="flex:1;min-width:0" autocomplete="off"><button class="btn sm" type="submit">Byg</button></form>
      <p class="muted" id="p3Said" style="font-size:12.5px;margin:6px 0 0" aria-live="polite">🎤 Tryk på kuglen og beskriv tingen. Ret den bagefter: “gør den 1 cm bredere”, “tilføj to skruehuller”.</p>
      ${(s.wordParts || []).length ? `<p class="muted" style="font-size:12px;margin:6px 0 0">${esc(s.wordName || "Model")}: ${s.wordParts.length} dele${(s.wordHist || []).length ? ` · <button class="btn sub sm" type="button" id="p3WordsUndo">↶ Fortryd</button>` : ""}</p>` : ""}`;
  else if (s.mode === "relief" || s.mode === "litho") html = `${photo}<div class="grid2" style="margin-top:8px">${common}${num("depth", s.mode === "litho" ? "Tykkelse-forskel (mm)" : "Relief-højde (mm)", 0.1, 0.2, 20)}${num("base", s.mode === "litho" ? "Mindste tykkelse (mm)" : "Bundplade (mm)", 0.1, 0.4, 10)}${num("res", "Opløsning (punkter)", 10, 40, 400)}
      ${s.mode === "litho" ? num("frame", "Ramme (punkter)", 1, 0, 20) : ""}<label class="p3-chk"><input type="checkbox" data-k="invert"${s.invert ? " checked" : ""}> Byt om på lys/mørk</label></div>
      <p class="muted" style="font-size:12px">${s.mode === "litho" ? "Lithophane: print stående i hvid PLA med 100 % fyld – hold den op mod lyset, så ses billedet. Typisk 0,8 mm + 2,4 mm." : "Relief: mørke områder bliver høje. Godt til portrætter, kort og logoer."}</p>`;
  else if (s.mode === "silhuet") html = `${photo}<div class="grid2" style="margin-top:8px">${common}${num("height", "Højde (mm)", 0.5, 0.5, 100)}<label>Tærskel (%)<input type="range" data-k="thr" min="5" max="95" value="${s.thr}"></label>${num("res", "Opløsning (punkter)", 10, 40, 400)}
      <label class="p3-chk"><input type="checkbox" data-k="invert"${s.invert ? " checked" : ""}> Lys figur på mørk baggrund</label></div><p class="muted" style="font-size:12px">Godt til logoer, børnetegninger, cookie-forme og skilte: den største mørke figur stanses ud og ekstruderes.</p>`;
  else if (s.mode === "ai") html = `${photo}<p class="muted" style="font-size:12px;margin:8px 0 0">AI'en genkender genstanden og genskaber den af kasser, cylindre, kegler, rør og kugler i realistiske mål. Skriv evt. mål eller ønsker:</p><input id="p3Hint" placeholder="fx 'knage til badeværelset, 6 cm høj'" value="${esc(s.hint || "")}" style="width:100%;margin-top:4px">`;
  else if (s.mode === "skabelon") { const t = G.TEMPLATES[s.tpl] || G.TEMPLATES.aeske, v = (s.tplv[s.tpl] ||= {});
    html = `<label>Skabelon<select id="p3Tpl">${Object.entries(G.TEMPLATES).map(([k, x]) => `<option value="${k}"${k === s.tpl ? " selected" : ""}>${esc(x.navn)}</option>`).join("")}</select></label>
      <div class="grid2" style="margin-top:8px">${t.felter.map(([k, l, d]) => `<label>${esc(l)} (mm)<input type="number" step="0.1" data-tv="${k}" value="${v[k] ?? d}"></label>`).join("")}</div>`; }
  else if (s.mode === "hus") { const m = state.settings.cadModel;
    html = m?.walls?.length ? `<p style="font-size:13px;margin:0">Huset fra Tegning (${m.walls.length} vægge${m.annex ? " + tilbygning" : ""}).</p><div class="grid2" style="margin-top:8px"><label>Skala 1:<input type="number" data-k="scale" min="20" max="500" step="10" value="${s.scale}"></label></div><p class="muted" style="font-size:12px">1:100 giver et hus på 10–20 cm. Print uden support med 0,2 mm lag.</p>` : `<p class="muted">Tegn eller hent et hus i Tegning (eller via Ejendomsmappen under Bolig) først.</p>`; }
  html += `<div class="grid2" style="margin-top:8px"><label>Materiale<select data-k="material">${Object.keys(G.MATERIALS).map((k) => `<option${k === s.material ? " selected" : ""}>${k}</option>`).join("")}</select></label>${num("infill", "Fyld (%)", 5, 0, 100)}</div>`;
  box.innerHTML = html;
  $("#p3Pick")?.addEventListener("click", () => $("#p3File").click());
  const drop = $("#p3Pick");
  if (drop) { drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); }); drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", async (e) => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer?.files?.[0]; if (f?.type.startsWith("image/")) { try { img = await loadImage(f); opts(); } catch (err) { toast("⚠️ " + err.message); } } }); }
  box.querySelectorAll("[data-k]").forEach((el) => (el.onchange = () => { s[el.dataset.k] = el.type === "checkbox" ? el.checked : el.tagName === "SELECT" ? el.value : +el.value; save("settings"); if (cur && el.dataset.k !== "material" && el.dataset.k !== "infill") make(); else if (cur) stats(); }));
  box.querySelectorAll("[data-tv]").forEach((el) => (el.onchange = () => { (s.tplv[s.tpl] ||= {})[el.dataset.tv] = +el.value; save("settings"); make(); }));
  $("#p3Tpl")?.addEventListener("change", (e) => { s.tpl = e.target.value; save("settings"); opts(); make(); });
  $("#p3Hint")?.addEventListener("change", (e) => { s.hint = e.target.value; save("settings"); });
  $("#p3WordsForm")?.addEventListener("submit", (e) => { e.preventDefault(); const i = $("#p3Words"); const t = i.value.trim(); if (!t) return; i.value = ""; voiceQ(() => fromWords(t)); });
  $("#p3WordsUndo")?.addEventListener("click", () => { const h = (s.wordHist || []).pop(); if (!h) return; s.wordParts = h.parts; s.wordName = h.name; save("settings"); opts(); if (s.wordParts.length) make(); });
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const im = new Image(), url = URL.createObjectURL(file);
    im.onload = () => resolve({ im, url, name: file.name.replace(/\.[^.]+$/, "") });
    im.onerror = () => reject(new Error("Kunne ikke læse billedet"));
    im.src = url;
  });
}
function grayOf(res) {
  const r = Math.min(1, res / Math.max(img.im.width, img.im.height)), w = Math.max(8, Math.round(img.im.width * r)), h = Math.max(8, Math.round(img.im.height * r));
  const c = document.createElement("canvas"); c.width = w; c.height = h; const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(img.im, 0, 0, w, h);
  return { g: G.toGray(ctx.getImageData(0, 0, w, h).data, w, h), w, h };
}

async function make() {
  const s = S(), msg = $("#p3Msg");
  try {
    let m, name;
    if (["relief", "litho", "silhuet", "ai"].includes(s.mode) && !img) { $("#p3File").click(); return; }
    if (s.mode === "ord") {
      if (!(s.wordParts || []).length) { $("#p3Words")?.focus(); if (msg) msg.textContent = "Beskriv tingen først – skriv eller tal"; return; }
      m = G.fromPrimitives(s.wordParts); if (!G.triCount(m)) throw new Error("Modellen blev tom – beskriv den igen"); name = s.wordName || "model";
    } else if (s.mode === "relief" || s.mode === "litho") {
      const { g, w, h } = grayOf(s.res);
      m = G.heightmapSolid(G.blur(g, w, h, 1), w, h, { widthMm: s.width, depth: s.depth, base: s.base, invert: s.invert, frame: s.mode === "litho" ? s.frame : 0 });
      name = `${img.name}-${s.mode === "litho" ? "lithophane" : "relief"}`;
    } else if (s.mode === "silhuet") {
      const { g, w, h } = grayOf(s.res), mask = G.largestBlob(G.maskFrom(G.blur(g, w, h, 1), w, h, s.thr / 100, s.invert), w, h);
      if (!mask.some(Boolean)) throw new Error("Fandt ingen figur – flyt tærsklen eller byt om på lys/mørk");
      m = G.extrudeMask(mask, w, h, { widthMm: s.width, height: s.height }); name = `${img.name}-silhuet`;
    } else if (s.mode === "ai") {
      if (!aiReady()) throw new Error("AI'en er ikke klar – vælg Server under Indstillinger");
      msg.textContent = "🤖 Analyserer billedet…";
      const c = document.createElement("canvas"), r = Math.min(1, 900 / Math.max(img.im.width, img.im.height)); c.width = Math.round(img.im.width * r); c.height = Math.round(img.im.height * r); c.getContext("2d").drawImage(img.im, 0, 0, c.width, c.height);
      const raw = await generate([{ role: "system", content: G.PRIMITIVE_PROMPT }, { role: "user", content: [{ type: "text", text: `Genskab genstanden til 3D-print.${s.hint ? " Ønsker: " + s.hint : ""}` }, { type: "image_url", image_url: { url: c.toDataURL("image/jpeg", 0.85) } }] }], { temperature: 0.2, max_tokens: 2500 });
      const j = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
      m = G.fromPrimitives(j.parts || []); if (!G.triCount(m)) throw new Error("AI'en kunne ikke genskabe genstanden – prøv et tydeligere billede");
      name = j.navn || img.name; if (j.note) toast(String(j.note).slice(0, 140));
    } else if (s.mode === "skabelon") { m = G.template(s.tpl, s.tplv[s.tpl] || {}); name = G.TEMPLATES[s.tpl].navn; }
    else {
      const cm = state.settings.cadModel; if (!cm?.walls?.length) throw new Error("Ingen tegning – lav et hus i Tegning først");
      const k = s.scale || 100, roofs = roofGroups(cm);
      // Vægge og gulv for hele huset + ét tag pr. bygningsdel + udhuse som klodser; bundplade under det hele
      const parts = [G.houseMesh(mesh3d({ ...cm, roof: { type: "flat", overhang: 0 } }), { scale: k, groups: ["wall", "slab"], base: false }),
        ...roofs.map((g) => G.houseMesh(mesh3d(g), { scale: k, groups: ["roof"], base: false }))];
      for (const u of cm.site?.udhuse || []) { const xs = u.pts.map((p) => p[0] / k), ys = u.pts.map((p) => p[1] / k); parts.push(G.box(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), (/carport/i.test(u.type) ? 2300 : 2400) / k, [Math.min(...xs), Math.min(...ys), 2])); }
      const all = G.merge(...parts), bb = G.bbox(all);
      m = G.merge(all, G.box(bb.size[0] + 6, bb.size[1] + 6, 2, [bb.min[0] - 3, bb.min[1] - 3, 0])); name = `hus-1-${s.scale || 100}`;
    }
    cur = { mesh: G.placeOnBed(m), name };
    $("#p3Stl").disabled = false; msg.textContent = "";
    stats(); await preview();
  } catch (e) { msg.textContent = "⚠️ " + e.message; }
}

function stats() {
  const s = S(), st = G.printStats(cur.mesh, { material: s.material, infill: (s.infill ?? 20) / 100 }), dk = (n) => String(n).replace(".", ",");
  $("#p3Stats").innerHTML = `<div><span>Mål (B × D × H)</span><b>${st.size.map(dk).join(" × ")} mm</b></div><div><span>Volumen</span><b>${dk(st.cm3)} cm³</b></div>
    <div><span>${esc(s.material)} ca.</span><b>${st.gram} g</b></div><div><span>Printtid ca.</span><b>${dk(st.timer)} t</b></div><div><span>Trekanter</span><b>${st.trekanter.toLocaleString("da-DK")}</b></div>
    ${Math.max(...st.size) > 256 ? `<div class="warn"><span>Obs</span><b>Større end en typisk printplade (256 mm)</b></div>` : ""}`;
}

async function preview() {
  const host = $("#p3View"); if (!host || !cur) return;
  let THREE; try { THREE = await import(THREE_URL); } catch { host.innerHTML = `<div class="empty">Forhåndsvisning kræver internet første gang – STL'en virker stadig.</div>`; return; }
  if (view) { try { view.ro.disconnect(); view.renderer.dispose(); } catch {} view = null; }
  host.innerHTML = ""; host.classList.remove("empty-state");
  const W = host.clientWidth || 600, H = host.clientHeight || 380;
  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(W, H); host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1b1f27);
  const t = cur.mesh.tris, pos = new Float32Array(t.length);
  for (let i = 0; i < t.length; i += 3) { pos[i] = t[i]; pos[i + 1] = t[i + 2]; pos[i + 2] = -t[i + 1]; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const litho = S().mode === "litho";
  scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: litho ? 0xf4f1ea : 0x52c2e8, roughness: 0.55, metalness: 0.05, flatShading: S().mode !== "relief" && !litho, side: THREE.DoubleSide })));
  const bb = G.bbox(cur.mesh), R = Math.max(...bb.size, 10);
  const grid = new THREE.GridHelper(Math.max(260, R * 1.4), Math.round(Math.max(260, R * 1.4) / 10), 0x3a4252, 0x2a303c); scene.add(grid);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334, 1.4)); const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(R, R * 2, R * 1.5); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(40, W / H, 0.5, R * 40);
  let az = -0.9, el = 0.6, dist = R * 2.1; const ty = bb.size[2] / 2;
  const draw = () => { el = Math.max(0.02, Math.min(1.55, el)); cam.position.set(Math.cos(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, Math.sin(az) * Math.cos(el) * dist); cam.lookAt(0, ty, 0); renderer.render(scene, cam); };
  const cv = renderer.domElement, pts = new Map(); let last = null; cv.style.touchAction = "none";
  cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = null; });
  cv.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return; const p = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { az += (e.clientX - p[0]) * 0.01; el += (e.clientY - p[1]) * 0.01; }
    else { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (last) dist = Math.max(R * 0.4, Math.min(R * 8, dist * last / Math.max(10, d))); last = d; }
    draw();
  });
  const end = (e) => { pts.delete(e.pointerId); last = null; }; cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  cv.addEventListener("wheel", (e) => { e.preventDefault(); dist = Math.max(R * 0.4, Math.min(R * 8, dist * (1 + e.deltaY * 0.0012))); draw(); }, { passive: false });
  const ro = new ResizeObserver(() => { const w2 = host.clientWidth, h2 = host.clientHeight; if (!w2 || !h2) return; renderer.setSize(w2, h2); cam.aspect = w2 / h2; cam.updateProjectionMatrix(); draw(); }); ro.observe(host);
  view = { renderer, ro }; draw();
}
