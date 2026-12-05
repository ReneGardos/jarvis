// Tegne-fane: AI-beskrivelse → bygningsmodel → 2D-plan + 3D-visning + eksport (DXF/IFC/OBJ) + BR18-tjek.
import { $, aiReady, download, esc, generate, llm, save, saveProject, state, toast, uid } from "./core.js";
import { bounds, demoHouse, estimate, facade, facadeDXF, mesh3d, plan2d, SCHEMA, section, sectionDXF, toDXF, toDXF3D, toIFC, toOBJ, toSTL, validateModel, wallGeom } from "./cad.js";
import { buildProject } from "./orchestrator.js";
import { mountPlanEditor } from "./cad-editor-ui.js";
import { toGLTF } from "./cad-edit.js";
import { applyEdit, layoutPlan, parseProgram, planFromText, planSVG, planSummary, programFromAI, PROGRAM_PROMPT, roomTableHTML } from "./floorplan.js";

const THREE_URL = "https://esm.sh/three@0.160.0";
let model = null, view3d = null, editor = null, slowTimer = null;

function getModel() {
  if (model) return model;
  model = state.settings.cadModel || demoHouse();
  return model;
}
function setModel(m) { model = m; state.settings.cadModel = m; save("settings"); }

// SCHEMA deles nu fra cad.js (bruges også af projekt-orkestratoren)

export function renderDrawing(host) {
  host.innerHTML = `<div class="card">
    <h3 style="margin-top:0">Tegn med ord</h3>
    <textarea id="cadPrompt" rows="2" placeholder="Fx: Hus 14×9 m med køkken-alrum, stue, soveværelse, 2 værelser, bad, toilet og bryggers, saddeltag 30°"></textarea>
    <div class="row" style="margin-top:8px"><button class="btn" id="cadGen">Lav tegning</button>
      <button class="btn sub" id="cadPhoto">📷 Foto → tegning</button>
      <button class="btn sub" id="cadDemo">Indsæt demohus</button>
      <button class="btn ghost" id="cadEdit">Redigér mål</button></div>
    <input type="file" id="cadPhotoFile" accept="image/*" style="display:none">
    <div id="cadMsg" class="muted" style="margin-top:6px"></div>
    <div class="row" style="margin-top:12px"><input id="cadEditReq" class="grow" placeholder="Ret med ord: fx 'gør stuen større', 'tilføj et kontor', 'huset skal være 14×9 m', 'taghældning 35°'" /><button class="btn sub" id="cadEditGo">Ret</button></div>
    <div id="cadEditMsg" class="muted" style="margin-top:6px"></div>
  </div>
  <div class="card">
    <h3 style="margin-top:0">Byg komplet projekt <span class="badge acc">agenter</span></h3>
    <p class="muted" style="font-size:12.5px">Beskriv projektet, så kører Jarvis flere trin automatisk: planlægger → tegner → beregner mængder → vejledende budget → kvalitetstjek, og samler det hele.</p>
    <div class="row"><input id="projReq" class="grow" placeholder="fx 'en garage på 6×6 m med saddeltag, en port og en dør – med materialeliste og budget'" /><button class="btn" id="projGo">Byg projekt</button></div>
    <div id="projStatus" class="muted" style="margin-top:8px"></div>
    <div id="cadProject" style="margin-top:8px"></div>
  </div>
  <div id="cadEditor"></div>
  <div class="card"><div class="row"><b class="grow">Plantegning</b>
    <button class="btn sub sm" id="planSvgDl">⬇ SVG</button><button class="btn sub sm" id="planPrint">Print / PDF</button></div>
    <div id="planPresent" style="margin-top:8px"></div></div>
  <div class="card"><div class="row"><b class="grow">Redigér plan</b>
    <button class="btn sub sm" id="print2d">Print / PDF (A3)</button></div>
    <div id="planEditor"></div></div>
  <div class="card"><div class="row"><b class="grow">3D-model</b><span class="muted">træk for at dreje</span></div>
    <div id="view3d" style="width:100%;height:360px;border-radius:10px;overflow:hidden;background:#0f1218"></div></div>
  <div class="card"><h3 style="margin-top:0">Facader</h3>
    <div id="cadFacades" class="grid2"></div>
    <div class="row" style="margin-top:8px"><button class="btn sub" data-fac="south">⬇ Syd</button><button class="btn sub" data-fac="north">⬇ Nord</button><button class="btn sub" data-fac="east">⬇ Øst</button><button class="btn sub" data-fac="west">⬇ Vest</button></div>
    <p class="muted" style="font-size:12px">Facaderne er genereret ud fra modellen (silhuet + åbninger). Hent hver som DXF til AutoCAD/BricsCAD/Revit.</p></div>
  <div class="card"><div class="row"><b class="grow">Snit</b>
    <button class="btn sub sm" id="secAxis">Vend snit</button><button class="btn sub sm" data-sec="1">⬇ DXF</button></div>
    <div id="cadSection" style="margin-top:6px"></div>
    <p class="muted" style="font-size:12px">Lodret snit gennem bygningen med væg- og taghøjder. "Vend snit" skifter retning (på langs/på tværs).</p></div>
  <div id="cadCheck"></div>
  <div class="card"><h3 style="margin-top:0">Eksportér til CAD</h3>
    <div class="grid2">
      <button class="btn sub" data-exp="dxf2">⬇ Plan (DXF 2D)</button>
      <button class="btn sub" data-exp="dxf3">⬇ 3D (DXF)</button>
      <button class="btn sub" data-exp="ifc">⬇ IFC4 (Revit/BricsCAD BIM)</button>
      <button class="btn sub" data-exp="obj">⬇ OBJ (3D generelt)</button>
      <button class="btn sub" data-exp="stl">⬇ STL (3D-print)</button>
      <button class="btn sub" data-exp="gltf">⬇ glTF (web, Blender, SketchUp)</button>
      <button class="btn sub" data-exp="mat">⬇ Materialeliste (CSV)</button>
    </div>
    <p class="muted" style="font-size:12px">DXF og IFC importeres i AutoCAD, Revit, BricsCAD og ArchiCAD. Modellen er et præcist udgangspunkt – kontrollér mål, bærende konstruktioner og BR18-krav før projektering.</p></div>`;

  $("#cadDemo").onclick = () => { setModel(demoHouse()); refresh(); toast("Demohus indsat"); };
  $("#cadEdit").onclick = toggleEditor;
  $("#cadGen").onclick = aiGenerate;
  $("#cadPhoto").onclick = () => $("#cadPhotoFile").click();
  $("#cadPhotoFile").onchange = (e) => { const f = e.target.files?.[0]; if (f) photoToCad(f); e.target.value = ""; };
  $("#cadEditGo").onclick = async () => {
    const t = $("#cadEditReq").value.trim();
    if (t && getModel()?.meta?.spec) { const r = await editPlanFromText(t); $("#cadEditMsg").textContent = r.ok ? "✓ " + r.text : r.text; if (r.ok) { model = state.settings.cadModel; refresh(); } return; }
    aiEdit();
  };
  $("#projGo").onclick = runProject;
  $("#projReq").addEventListener("keydown", (e) => { if (e.key === "Enter") runProject(); });
  $("#cadEditReq").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#cadEditGo").click(); });
  $("#print2d").onclick = () => printPlan(getModel());
  $("#planSvgDl").onclick = () => download("plantegning.svg", planSVG(getModel()), "image/svg+xml");
  $("#planPrint").onclick = () => printSVG(getModel());
  $("#secAxis").onclick = () => { secAxis = (secAxis === "x") ? "y" : (secAxis === "y") ? "x" : (section(getModel()).axis === "x" ? "y" : "x"); renderSection(getModel()); };
  host.addEventListener("click", (e) => {
    const fb = e.target.closest("[data-fac]");
    if (fb) { try { download("facade-" + fb.dataset.fac + ".dxf", facadeDXF(getModel(), fb.dataset.fac), "image/vnd.dxf"); toast("Facade hentet ✓"); } catch (err) { toast("⚠️ " + err.message); } return; }
    if (e.target.closest("[data-sec]")) { try { download("snit.dxf", sectionDXF(getModel(), secAxis), "image/vnd.dxf"); toast("Snit hentet ✓"); } catch (err) { toast("⚠️ " + err.message); } return; }
    const b = e.target.closest("[data-exp]"); if (!b) return;
    const m = getModel();
    const name = "jarvis-tegning";
    try {
      if (b.dataset.exp === "dxf2") download(name + ".dxf", toDXF(m), "image/vnd.dxf");
      if (b.dataset.exp === "dxf3") download(name + "-3d.dxf", toDXF3D(m), "image/vnd.dxf");
      if (b.dataset.exp === "ifc") download(name + ".ifc", toIFC(m, { name: "Jarvis-projekt" }), "application/x-step");
      if (b.dataset.exp === "obj") download(name + ".obj", toOBJ(m), "text/plain");
      if (b.dataset.exp === "stl") download(name + ".stl", toSTL(m), "model/stl");
      if (b.dataset.exp === "gltf") download(name + ".gltf", toGLTF(m), "model/gltf+json");
      if (b.dataset.exp === "mat") { const q = estimate(m); const rows = [["Post", "Mængde", "Enhed"], ["Gulvareal", q.footprintArea, "m2"], ["Tagareal", q.roofArea, "m2"], ["Ydervaeg netto", q.extWallArea, "m2"], ["Indervaeg netto", q.intWallArea, "m2"], ["Omkreds ydervaeg", q.perimeter, "m"], ["Vaegvolumen", q.wallVolume, "m3"], ["Slabareal", q.slabArea, "m2"], ["Vinduer", q.windows, "stk"], ["Vinduesareal", q.windowArea, "m2"], ["Dore", q.doors, "stk"], ["Dorareal", q.doorArea, "m2"]]; download(name + "-materialeliste.csv", rows.map((r) => r.join(";")).join("\n"), "text/csv"); }
      toast("Fil hentet ✓");
    } catch (err) { toast("⚠️ " + err.message); }
  });
  editor = mountPlanEditor($("#planEditor"), { get: getModel, set: (m) => { setModel(m); refresh(true); } });
  refresh();
}

const FAC_NAME = { south: "Syd", north: "Nord", east: "Øst", west: "Vest" };
// Målsætning (bredde under, højde til venstre) i mm-koordinater
function dimSVG(X, Y, width, top) {
  const wy = Y(0) + 320, hx = X(0) - 320;
  return `<line x1="${X(0)}" y1="${wy}" x2="${X(width)}" y2="${wy}" stroke="#8aa" stroke-width="22"/>
    <text x="${X(width / 2)}" y="${(wy + 250).toFixed(0)}" font-size="270" fill="#567" text-anchor="middle">${(width / 1000).toFixed(2)} m</text>
    <line x1="${hx}" y1="${Y(0)}" x2="${hx}" y2="${Y(top)}" stroke="#8aa" stroke-width="22"/>
    <text x="${(hx - 70).toFixed(0)}" y="${Y(top / 2).toFixed(0)}" font-size="270" fill="#567" text-anchor="middle" transform="rotate(-90 ${(hx - 70).toFixed(0)} ${Y(top / 2).toFixed(0)})">${(top / 1000).toFixed(2)} m</text>`;
}
function facadeSVG(f) {
  const pad = 560, W = f.width + pad * 2, Hh = f.top + pad * 2;
  const X = (u) => u + pad, Y = (z) => f.top - z + pad;
  const poly = f.outline.map(([u, z]) => `${X(u).toFixed(0)},${Y(z).toFixed(0)}`).join(" ");
  const ops = f.openings.map((o) => `<rect x="${X(o.u).toFixed(0)}" y="${Y(o.sill + o.h).toFixed(0)}" width="${o.w}" height="${o.h}" fill="none" stroke="${o.type === "door" ? "#b8962e" : "#0a6f93"}" stroke-width="50"/>`).join("");
  const ground = `<line x1="${X(-150).toFixed(0)}" y1="${Y(0)}" x2="${X(f.width + 150).toFixed(0)}" y2="${Y(0)}" stroke="#555" stroke-width="45"/>`;
  return `<div><div class="muted" style="font-size:12px;margin-bottom:2px">${FAC_NAME[f.side]}</div>
    <svg viewBox="0 0 ${W.toFixed(0)} ${Hh.toFixed(0)}" style="width:100%;background:#fff;border-radius:8px;border:1px solid var(--line)">
    <polygon points="${poly}" fill="#eef3f7" stroke="#123" stroke-width="55"/>${ops}${ground}${dimSVG(X, Y, f.width, f.top)}</svg></div>`;
}
function renderFacades(m) {
  const host = $("#cadFacades"); if (!host) return;
  try { host.innerHTML = ["south", "east", "north", "west"].map((s) => facadeSVG(facade(m, s))).join(""); }
  catch { host.innerHTML = `<div class="muted">Facader kunne ikke tegnes for denne model.</div>`; }
}

let secAxis = null; // null = auto (vinkelret på rygningen)
function sectionSVG(s) {
  const pad = 560, W = s.width + pad * 2, Hh = s.top + pad * 2;
  const X = (u) => u + pad, Y = (z) => s.top - z + pad;
  const poly = s.outline.map(([u, z]) => `${X(u).toFixed(0)},${Y(z).toFixed(0)}`).join(" ");
  const walls = s.cuts.map((c) => {
    const x0 = X(c.u - c.th / 2), w = c.th, body = `<rect x="${x0.toFixed(0)}" y="${Y(c.height).toFixed(0)}" width="${w}" height="${c.height}" fill="#243" stroke="#123" stroke-width="30"/>`;
    const gap = c.gap ? `<rect x="${x0.toFixed(0)}" y="${Y(c.gap.sill + c.gap.h).toFixed(0)}" width="${w}" height="${c.gap.h}" fill="#fff" stroke="${c.gap.type === "door" ? "#b8962e" : "#0a6f93"}" stroke-width="35"/>` : "";
    return body + gap;
  }).join("");
  const slab = `<rect x="${X(0).toFixed(0)}" y="${Y(0).toFixed(0)}" width="${s.width}" height="150" fill="#555"/>`;
  const hLine = s.top > s.eave ? `<line x1="${X(0)}" y1="${Y(s.eave)}" x2="${X(s.width)}" y2="${Y(s.eave)}" stroke="#aaa" stroke-width="25" stroke-dasharray="120 80"/>` : "";
  const dim = `<text x="${X(s.width / 2).toFixed(0)}" y="${Y(s.eave / 2).toFixed(0)}" font-size="260" fill="#456" text-anchor="middle">${(s.eave / 1000).toFixed(2)} m</text>`;
  return `<svg viewBox="0 0 ${W.toFixed(0)} ${Hh.toFixed(0)}" style="width:100%;background:#fff;border-radius:8px;border:1px solid var(--line)">
    <polygon points="${poly}" fill="#eef3f7" stroke="#123" stroke-width="55"/>${hLine}${walls}${slab}${dim}${dimSVG(X, Y, s.width, s.top)}</svg>`;
}
function renderSection(m) {
  const host = $("#cadSection"); if (!host) return;
  try { host.innerHTML = sectionSVG(section(m, secAxis)); }
  catch { host.innerHTML = `<div class="muted">Snit kunne ikke tegnes for denne model.</div>`; }
}

function refresh(fromEditor = false) {
  const m = getModel();
  const v = validateModel(m);
  if (!fromEditor && editor) editor.external(m);
  drawPlan(m);
  const pp = $("#planPresent"); if (pp) pp.innerHTML = planCardHTML(m);
  // 3D, facader og snit er tunge: saml hurtige redigeringer til én opdatering
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => { const cur = getModel(); draw3d(cur); renderFacades(cur); renderSection(cur); }, fromEditor ? 350 : 0);
  const b = bounds(m);
  const area = Math.round((b.w / 1000) * (b.d / 1000));
  const q = estimate(m);
  $("#cadCheck").innerHTML = `<div class="card"><h3 style="margin-top:0">Tjek</h3>
    <div>Ydermål ca. <b>${(b.w / 1000).toFixed(2)} × ${(b.d / 1000).toFixed(2)} m</b> · bruttoareal ca. ${area} m² · ${m.walls.length} vægge · ${m.walls.reduce((s, w) => s + (w.openings?.length || 0), 0)} åbninger</div>
    ${v.errors.map((e) => `<div class="badge bad" style="display:block;margin-top:6px;white-space:normal">✕ ${esc(e)}</div>`).join("")}
    ${v.warnings.map((w) => `<div class="badge warn" style="display:block;margin-top:6px;white-space:normal">⚠ ${esc(w)}</div>`).join("")}
    ${v.ok && !v.warnings.length ? `<div class="badge ok" style="margin-top:6px">Geometrien er gyldig</div>` : ""}
    <h3 style="margin:14px 0 6px">Mængder (beregnet)</h3>
    <div class="grid2" style="font-size:13px">
      <div>Gulvareal: <b>${q.footprintArea} m²</b></div><div>Tagareal: <b>${q.roofArea} m²</b></div>
      <div>Ydervæg (netto): <b>${q.extWallArea} m²</b></div><div>Indervæg (netto): <b>${q.intWallArea} m²</b></div>
      <div>Omkreds (ydervæg): <b>${q.perimeter} m</b></div><div>Vægvolumen: <b>${q.wallVolume} m³</b></div>
      <div>Vinduer: <b>${q.windows}</b> (${q.windowArea} m²)</div><div>Døre: <b>${q.doors}</b> (${q.doorArea} m²)</div>
    </div>
    <p class="muted" style="font-size:12px;margin-top:8px">Mængder er beregnet deterministisk ud fra geometrien – et udgangspunkt til tilbud/indkøb. Kontrollér bærende konstruktioner, spær og BR18-krav før projektering. Brug beregnerne (U-værdi, dagslys, ventilation) til at eftervise BR18.</p></div>`;
}

// ---------------- AI → model ----------------
/** Tegn en plan ud fra en beskrivelse. Geometrien laves deterministisk af plan-motoren; AI'en hjælper kun med at forstå rumprogrammet. */
export async function planFromPrompt(prompt) {
  const text = String(prompt || "").slice(0, 2000);
  let ai = null;
  if (!parseProgram(text).rooms.length && aiReady()) {
    try { ai = programFromAI(await generate([{ role: "system", content: PROGRAM_PROMPT }, { role: "user", content: text }], { temperature: 0.1, max_tokens: 600, json: true })); } catch { ai = null; }
  }
  const m = planFromText(text, ai);
  m.meta.prompt = text;
  return m;
}

/** HTML-kort med plantegning, rumskema og noter (bruges i chatten og på Tegning-siden). */
export function planCardHTML(m, { compact = false } = {}) {
  const notes = (m.meta?.notes || []).map((n) => `<div class="muted" style="font-size:12px">• ${esc(n)}</div>`).join("");
  return `<div class="plan-card">${planSVG(m, { title: "Plantegning" })}
    ${compact ? `<details class="plan-rooms"><summary>Rumskema</summary>${roomTableHTML(m)}</details>` : roomTableHTML(m)}${notes}</div>`;
}

/** Bruges af chatten: tegn ud fra en beskrivelse, gem som aktuel tegning og returnér tegningen direkte. */
export async function drawFromText(prompt) {
  const m = await planFromPrompt(prompt);
  const v = validateModel(m);
  setModel(m);
  const s = planSummary(m), e = estimate(m);
  const dk = (n) => String(n).replace(".", ",");
  return { ok: true, html: planCardHTML(m, { compact: true }),
    text: `Plantegning: ${dk((s.width / 1000).toFixed(1))} × ${dk((s.depth / 1000).toFixed(1))} m, bebygget ${dk(s.gross)} m², netto ${dk(s.net)} m² fordelt på ${s.rooms.length} rum · ${e.windows} vinduer og ${e.doors} døre.${v.ok ? "" : " Tjek advarslerne i Tegning."} Sig til, hvis noget skal ændres (fx "gør stuen større" eller "tilføj et kontor").` };
}

/** Ret den aktuelle plan med ord ("gør stuen større", "tilføj et kontor"). */
export async function editPlanFromText(text) {
  const cur = getModel();
  const spec = cur?.meta?.spec;
  if (!spec) return drawFromText(text);
  const { program, changes } = applyEdit(spec, text);
  if (!changes.length) return { ok: false, text: "Jeg forstod ikke ændringen. Prøv fx “gør stuen større”, “tilføj et kontor”, “fjern toilettet” eller “huset skal være 14×9 m”." };
  const m = layoutPlan(program); m.meta.prompt = (cur.meta.prompt || "") + " · " + text;
  setModel(m);
  const s = planSummary(m), dk = (n) => String(n).replace(".", ",");
  return { ok: true, html: planCardHTML(m, { compact: true }), text: `Rettet (${changes.join(", ")}): ${dk((s.width / 1000).toFixed(1))} × ${dk((s.depth / 1000).toFixed(1))} m, netto ${dk(s.net)} m².` };
}

async function aiGenerate() {
  const prompt = $("#cadPrompt").value.trim();
  if (!prompt) return;
  $("#cadMsg").textContent = "Tegner…";
  try {
    const m = await planFromPrompt(prompt);
    const v = validateModel(m);
    setModel(m); refresh();
    $("#cadMsg").textContent = v.ok ? "✓ Plantegning klar – ret med ord, eller træk i væggene i editoren." : "Tegning lavet, men tjek fejlene nedenfor.";
  } catch (e) {
    $("#cadMsg").textContent = "⚠️ " + e.message;
  }
}

// ---------------- Foto → CAD (vision) ----------------
// Skalerer billedet ned, så forespørgslen er lille og hurtig (vision-model: Llama-4-Scout på serveren).
function fileToScaledDataURL(file, max = 1100) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("Kunne ikke læse billedet"));
    img.src = URL.createObjectURL(file);
  });
}

async function photoToCad(file) {
  if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
  $("#cadMsg").textContent = "📷 Analyserer billedet og tegner…";
  try {
    const dataUrl = await fileToScaledDataURL(file);
    const sys = `${SCHEMA}\n\nDu er en bygningskonstruktør. Analysér det vedhæftede billede (plantegning, skitse eller facadefoto). Aflæs rum, vægge, døre, vinduer og mål. Hvis mål ikke står på tegningen, estimér realistiske mål i millimeter. Returnér KUN bygningsmodellen som JSON i skemaet ovenfor – ingen forklaring.`;
    const userContent = [
      { type: "text", text: "Lav en redigerbar CAD-model ud fra denne tegning/billede." },
      { type: "image_url", image_url: { url: dataUrl } },
    ];
    const raw = await generate([{ role: "system", content: sys }, { role: "user", content: userContent }], { temperature: 0.2, max_tokens: 2500 });
    const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (!m.walls?.length) throw new Error("Kunne ikke aflæse en bygning i billedet – prøv et tydeligere billede eller en plantegning");
    m.wallHeight ||= 2600; m.slab ??= true;
    const v = validateModel(m);
    setModel(m); refresh();
    $("#cadMsg").textContent = v.ok ? "✓ Tegning lavet ud fra billedet. Tjek mål og ret med ord efter behov." : "Tegning lavet ud fra billedet – tjek fejlene nedenfor og ret med ord.";
  } catch (e) {
    $("#cadMsg").textContent = "⚠️ " + e.message;
  }
}

// ---------------- AI: redigér modellen med ord ----------------
async function aiEdit() {
  const instruction = $("#cadEditReq").value.trim();
  if (!instruction) return;
  if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
  $("#cadEditMsg").textContent = "Retter…";
  const cur = getModel();
  const sys = `${SCHEMA}\n\nDu redigerer en EKSISTERENDE model. Her er den nuværende model som JSON:\n${JSON.stringify(cur)}\n\nUdfør brugerens ændring og returnér KUN den KOMPLETTE opdaterede model som JSON i samme skema. Bevar alt der ikke skal ændres (vægge, åbninger, labels). Flyt/skalér i millimeter.`;
  try {
    const raw = await generate([{ role: "system", content: sys }, { role: "user", content: instruction }], { temperature: 0.2, max_tokens: 2500, json: true });
    const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (!m.walls?.length) throw new Error("Ændringen gav ingen gyldig model – prøv en mere præcis formulering");
    m.wallHeight ||= cur.wallHeight || 2600; m.slab ??= cur.slab ?? true;
    const v = validateModel(m);
    setModel(m); refresh();
    $("#cadEditReq").value = "";
    $("#cadEditMsg").textContent = v.ok ? "✓ Ændring udført." : "Ændring udført – tjek fejlene nedenfor.";
  } catch (e) { $("#cadEditMsg").textContent = "⚠️ " + e.message; }
}

// ---------------- Byg komplet projekt (orkestrering) ----------------
let lastProject = null;
const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";

async function runProject() {
  const req = $("#projReq").value.trim(); if (!req) return;
  if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
  const go = $("#projGo"), st = $("#projStatus");
  go.disabled = true; go.textContent = "Bygger…"; $("#cadProject").innerHTML = "";
  try {
    const r = await buildProject(req, (_p, msg) => { if (st) st.innerHTML = `<span class="work">${esc(msg)}</span>`; });
    r.model.wallHeight ||= 2600;
    setModel(r.model); refresh();            // tegn 2D/3D + mængder i Tjek
    st.textContent = "";
    renderProject(r);
    if (saveProject(r)) toast("📁 Projekt gemt i hukommelsen");
  } catch (e) { st.innerHTML = `<div class="warnbox">${esc(e.message || String(e))}</div>`; }
  finally { go.disabled = false; go.textContent = "Byg projekt"; }
}

function renderProject(r) {
  lastProject = r;
  const q = r.quantities, b = r.budget, v = r.validation;
  const td = "padding:3px 0;border-bottom:1px solid var(--line)";
  const budget = b
    ? `<h4 style="margin:12px 0 4px">Vejledende budget</h4>
       <table style="width:100%;border-collapse:collapse;font-size:12.5px"><tbody>
       ${(b.items || []).map((it) => `<tr><td style="${td}">${esc(it.post || "")}</td><td style="${td};text-align:right;color:var(--muted)">${esc(String(it.mængde ?? ""))} ${esc(it.enhed || "")}</td><td style="${td};text-align:right">${kr(it.beløb)}</td></tr>`).join("")}
       <tr><td style="${td}">Materialer i alt</td><td></td><td style="${td};text-align:right">${kr(b.materialerTotal)}</td></tr>
       <tr><td style="${td}">Arbejde (${esc(String(b.timer ?? "?"))} t${b.timepris ? " × " + kr(b.timepris) : ""})</td><td></td><td style="${td};text-align:right">${kr(b.arbejdTotal)}</td></tr>
       <tr><td style="padding:5px 0"><b>Total</b></td><td></td><td style="padding:5px 0;text-align:right"><b>${kr(b.total)}</b></td></tr>
       </tbody></table>
       <p class="muted" style="font-size:11.5px;margin-top:4px">${esc(b.note || "Vejledende priser – kontrollér hos leverandør/underentreprenør før tilbud.")}</p>`
    : `<p class="muted">Budgettet kunne ikke beregnes denne gang – tryk Byg projekt igen.</p>`;
  $("#cadProject").innerHTML = `<div class="result">
    <div><b>Projekt klar ✓</b> – tegning, 3D og mængder er opdateret ovenfor.</div>
    <h4 style="margin:10px 0 4px">Mængder</h4>
    <div class="grid2" style="font-size:13px">
      <div>Gulvareal: <b>${q.footprintArea} m²</b></div><div>Tagareal: <b>${q.roofArea} m²</b></div>
      <div>Ydervæg (netto): <b>${q.extWallArea} m²</b></div><div>Vinduer/døre: <b>${q.windows}/${q.doors}</b></div>
    </div>
    ${budget}
    ${v.ok && !v.warnings.length ? `<div class="badge ok" style="margin-top:8px">Geometri gyldig</div>` : `<div class="badge warn" style="display:block;margin-top:8px;white-space:normal">⚠ ${esc(v.errors.concat(v.warnings).slice(0, 3).join(" · "))}</div>`}
    <div class="row" style="margin-top:10px"><button class="btn sub" id="projReport">⬇ Projektrapport (tekst)</button><button class="btn sub" id="projMat">⬇ Materialeliste (CSV)</button></div>
  </div>`;
  $("#projReport").onclick = () => download("projekt.txt", projectReport(r), "text/plain");
  $("#projMat").onclick = () => $("[data-exp='mat']")?.click();
}

function projectReport(r) {
  const q = r.quantities, b = r.budget;
  const L = ["JARVIS – PROJEKT", "================", "", "Opgave: " + r.request, "",
    "MÆNGDER", `  Gulvareal: ${q.footprintArea} m2`, `  Tagareal: ${q.roofArea} m2`,
    `  Ydervaeg netto: ${q.extWallArea} m2`, `  Indervaeg netto: ${q.intWallArea} m2`,
    `  Omkreds: ${q.perimeter} m`, `  Vaegvolumen: ${q.wallVolume} m3`,
    `  Vinduer: ${q.windows} (${q.windowArea} m2)`, `  Dore: ${q.doors} (${q.doorArea} m2)`, ""];
  if (b) {
    L.push("VEJLEDENDE BUDGET");
    (b.items || []).forEach((it) => L.push(`  ${it.post}: ${it.mængde ?? ""} ${it.enhed || ""} = ${kr(it.beløb)}`));
    L.push(`  Materialer i alt: ${kr(b.materialerTotal)}`, `  Arbejde: ${kr(b.arbejdTotal)}`, `  TOTAL: ${kr(b.total)}`, "", "  " + (b.note || "Vejledende priser."));
  }
  L.push("", "Kontrollér mål, baerende konstruktioner, spaer og BR18-krav for projektering.");
  return L.join("\n");
}

// ---------------- Redigér mål ----------------
function toggleEditor() {
  const host = $("#cadEditor");
  if (host.innerHTML) { host.innerHTML = ""; return; }
  const m = getModel();
  const b = bounds(m);
  host.innerHTML = `<div class="card"><h3 style="margin-top:0">Redigér mål</h3>
    <div class="grid2">
      <label>Bredde (m)<input id="eW" type="number" step="0.1" value="${(b.w / 1000).toFixed(2)}"></label>
      <label>Dybde (m)<input id="eD" type="number" step="0.1" value="${(b.d / 1000).toFixed(2)}"></label>
      <label>Væghøjde (m)<input id="eH" type="number" step="0.1" value="${(m.wallHeight / 1000).toFixed(2)}"></label>
      <label>Tag<select id="eRoof"><option value="gable"${m.roof?.type === "gable" ? " selected" : ""}>Gavltag</option><option value="hip"${m.roof?.type === "hip" ? " selected" : ""}>Valm</option><option value="flat"${m.roof?.type === "flat" ? " selected" : ""}>Fladt</option></select></label>
      <label>Taghældning (°)<input id="ePitch" type="number" value="${m.roof?.pitch ?? 35}"></label>
    </div>
    <button class="btn" id="eApply" style="margin-top:8px">Anvend</button>
    <details style="margin-top:10px"><summary class="muted">Avanceret: redigér rå model (JSON)</summary>
      <textarea id="eJson" rows="8" style="font-family:ui-monospace,monospace;font-size:12px;margin-top:6px">${esc(JSON.stringify(m, null, 1))}</textarea>
      <button class="btn sub sm" id="eJsonApply" style="margin-top:6px">Anvend JSON</button></details></div>`;
  $("#eApply").onclick = () => {
    const nm = scaleModel(getModel(), +$("#eW").value * 1000, +$("#eD").value * 1000, +$("#eH").value * 1000);
    nm.roof = { ...(nm.roof || {}), type: $("#eRoof").value, pitch: +$("#ePitch").value };
    setModel(nm); host.innerHTML = ""; refresh(); toast("Mål opdateret");
  };
  $("#eJsonApply").onclick = () => {
    try { const nm = JSON.parse($("#eJson").value); if (!nm.walls) throw new Error("mangler walls"); setModel(nm); host.innerHTML = ""; refresh(); toast("Model opdateret"); }
    catch (e) { toast("⚠️ Ugyldig JSON: " + e.message); }
  };
}

function scaleModel(m, newW, newD, newH) {
  const b = bounds(m);
  const sx = b.w ? newW / b.w : 1, sy = b.d ? newD / b.d : 1;
  const nm = JSON.parse(JSON.stringify(m));
  nm.wallHeight = newH;
  for (const w of nm.walls) {
    const g = wallGeom(w);
    const axisScale = Math.abs(g.ux) > 0.5 ? sx : sy;
    w.x1 = b.minX + (w.x1 - b.minX) * sx; w.x2 = b.minX + (w.x2 - b.minX) * sx;
    w.y1 = b.minY + (w.y1 - b.minY) * sy; w.y2 = b.minY + (w.y2 - b.minY) * sy;
    for (const o of w.openings || []) { o.pos *= axisScale; o.width *= axisScale; }
  }
  for (const l of nm.labels || []) { l.x = b.minX + (l.x - b.minX) * sx; l.y = b.minY + (l.y - b.minY) * sy; }
  return nm;
}

// ---------------- 2D-canvas ----------------
function drawPlan(m, canvas = $("#plan")) {
  if (!canvas) return;
  const L = plan2d(m);
  const b = bounds(m);
  const pad = 1400;
  const minX = b.minX - pad * 2, maxX = b.maxX + pad * 2, minY = b.minY - pad * 2, maxY = b.maxY + pad * 2;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cw = canvas.clientWidth || 600, ch = cw * ((maxY - minY) / (maxX - minX));
  canvas.width = cw * dpr; canvas.height = ch * dpr;
  canvas.style.height = ch + "px";
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const s = cw / (maxX - minX);
  const X = (x) => (x - minX) * s, Y = (y) => ch - (y - minY) * s; // y opad
  ctx.lineJoin = "round";
  const drawSegs = (arr, color, lw) => { ctx.strokeStyle = color; ctx.lineWidth = lw; for (const g of arr) { ctx.beginPath(); ctx.moveTo(X(g[0][0]), Y(g[0][1])); for (let i = 1; i < g.length; i++) ctx.lineTo(X(g[i][0]), Y(g[i][1])); ctx.stroke(); } };
  drawSegs(L.walls, "#111", 2.4);
  drawSegs(L.windows, "#2f7fd0", 1.2);
  drawSegs(L.doors, "#c0392b", 1.2);
  drawSegs(L.openings, "#111", 1);
  ctx.strokeStyle = "#999"; ctx.fillStyle = "#555"; ctx.font = "12px system-ui"; ctx.textAlign = "center";
  for (const d of L.dims) { ctx.beginPath(); ctx.moveTo(X(d.p0[0]), Y(d.p0[1])); ctx.lineTo(X(d.p1[0]), Y(d.p1[1])); ctx.stroke(); ctx.fillText(d.txt, X(d.mid[0]), Y(d.mid[1]) + (d.dir === "h" ? 14 : 0)); }
  ctx.fillStyle = "#222"; ctx.font = "13px system-ui";
  for (const t of L.text) ctx.fillText(t.text, X(t.x), Y(t.y));
}

function printSVG(m) {
  const w = window.open("", "_blank");
  if (!w) return toast("Tillad pop op for at printe");
  w.document.write(`<!doctype html><title>Plantegning</title><style>@page{size:A4 landscape;margin:10mm}body{margin:0}svg{width:100%;height:auto}table{font:12px system-ui;border-collapse:collapse;margin-top:8px}td,th{padding:2px 10px 2px 0;text-align:left}</style>${planSVG(m)}${roomTableHTML(m)}`);
  w.document.close(); setTimeout(() => w.print(), 300);
}

function printPlan(m) {
  const w = window.open("", "_blank");
  if (!w) return toast("Tillad pop op for at printe");
  const c = w.document.createElement("canvas"); c.width = 1600; c.style.width = "100%";
  w.document.title = "Jarvis plantegning";
  w.document.body.style.margin = "0";
  w.document.body.appendChild(c);
  // genbrug tegnekoden ved midlertidigt at give canvas en bredde
  Object.defineProperty(c, "clientWidth", { value: 1600 });
  drawPlan(m, c);
  w.document.write(`<style>@page{size:A3 landscape;margin:12mm}img{width:100%}</style>`);
  const img = new Image(); img.src = c.toDataURL(); img.style.width = "100%";
  w.document.body.innerHTML = ""; w.document.body.appendChild(img);
  img.onload = () => w.print();
}

// ---------------- 3D (three.js) ----------------
async function draw3d(m) {
  const host = $("#view3d");
  if (!host) return;
  let THREE;
  try { THREE = await import(THREE_URL); } catch { host.innerHTML = `<div class="empty">3D kræver internet første gang.</div>`; return; }
  const { vertices: V, faces: F, groups, bounds: b } = mesh3d(m);
  // Frigiv forrige visning: browsere tillader kun ~16 WebGL-kontekster ad gangen
  if (view3d) { try { view3d.cleanup?.(); view3d.renderer.dispose(); view3d.renderer.forceContextLoss?.(); } catch {} view3d = null; }
  host.innerHTML = "";
  const w = host.clientWidth, h = 360;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0f1218);
  const cam = new THREE.PerspectiveCamera(45, w / h, 100, 200000);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, R = Math.max(b.w, b.d);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(w, h); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1));
  const dir = new THREE.DirectionalLight(0xffffff, 1.2); dir.position.set(1, 2, 1.5); scene.add(dir);
  const colors = { wall: 0xcdd6e3, slab: 0x9aa3b2, roof: 0xb5654a, default: 0xcccccc };
  // three bruger Y op; vores model har Z op → map (x, z, -y)
  for (const [g, idxs] of Object.entries(groups)) {
    const geom = new THREE.BufferGeometry(); const pos = [];
    for (const fi of idxs) {
      const p = F[fi].v.map((i) => V[i]);
      const tri = (a, c, d) => { for (const q of [a, c, d]) pos.push(q[0], q[2], -q[1]); };
      tri(p[0], p[1], p[2]); if (p.length === 4) tri(p[0], p[2], p[3]);
    }
    geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geom.computeVertexNormals();
    scene.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: colors[g] || colors.default, side: THREE.DoubleSide, roughness: 0.85, flatShading: true })));
  }
  // enkel bane-kontrol (drag)
  let az = -0.7, el = 0.5, dist = R * 1.8, drag = false, px = 0, py = 0;
  const update = () => { cam.position.set(cx + Math.cos(az) * Math.cos(el) * dist, Math.sin(el) * dist + m.wallHeight, -cy + Math.sin(az) * Math.cos(el) * dist); cam.lookAt(cx, m.wallHeight / 2, -cy); renderer.render(scene, cam); };
  renderer.domElement.addEventListener("pointerdown", (e) => { drag = true; px = e.clientX; py = e.clientY; });
  const onUp = () => { drag = false; };
  const onMove = (e) => { if (!drag) return; az -= (e.clientX - px) * 0.01; el = Math.max(0.05, Math.min(1.5, el + (e.clientY - py) * 0.01)); px = e.clientX; py = e.clientY; update(); };
  addEventListener("pointerup", onUp);
  addEventListener("pointermove", onMove);
  renderer.domElement.addEventListener("wheel", (e) => { e.preventDefault(); dist = Math.max(R * 0.6, Math.min(R * 5, dist * (1 + e.deltaY * 0.001))); update(); }, { passive: false });
  update();
  view3d = { renderer, cleanup: () => { removeEventListener("pointerup", onUp); removeEventListener("pointermove", onMove);
    scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); } };
}
