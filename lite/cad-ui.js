// Tegne-fane: AI-beskrivelse → bygningsmodel → 2D-plan + 3D-visning + eksport (DXF/IFC/OBJ) + BR18-tjek.
import { forskyd, gering } from "./fri-form.js";
import { loftDele, vaegkrone } from "./rum-3d.js";
import { vaelgSnit } from "./snitvalg.js";
import { samlGruppe, samlScene, varmOp } from "./scene-saml.js";
import { $, aiReady, download, esc, generate, llm, save, saveProject, state, toast, uid } from "./core.js";
import { roofPlan, roofReport, roofReportSVG, tagLoeft, roofModels as tagModeller, slabRects } from "./roof3d.js";
import { auditModel, pushVersion } from "./cad-audit.js";
import { sunPosition, sunDir, northOf, latLonOfUtm, compass, dateOfDay, dayOfYear, rasterHeights, sunHours } from "./sun.js";
import { bounds, demoHouse, estimate, facade, facadeDXF, mesh3d, plan2d, SCHEMA, section, sectionDXF, toDXF, toDXF3D, toOBJ, toSTEP, toSTL, validateModel, wallGeom, stacked, floorsOf, DECK } from "./cad.js";
import { tagflader } from "./tagetage.js";
import { antalPlaner, harLoft, levelView, mergeLevel, planNavn } from "./levels.js";
import { TRACE_PROMPT, parseTrace, traceToModel, traceSummary } from "./plan-trace.js";
import { OPS_PROMPT, describeModel, parseOps, applyOps, namedRooms } from "./cad-ops.js";
import { renderImprove as renderImproveUI } from "./plan-improve-ui.js";
import { buildProject } from "./orchestrator.js";
import { mountPlanEditor } from "./cad-editor-ui.js";
import { toGLTF, removeOpening } from "./cad-edit.js";
import { doorCheck, removeGuessedDoors } from "./holo-info.js";
import { heatLoss, applyBuild, buildSummary, CONSTRUCTIONS, detailSectionSVG, layersOf, outwardSign, PRICES, roofThickness, takeoff, thicknessOf, vaegLag } from "./cad-build.js";
import { detectRooms, facadeProSVG, sheetSVG, skelDistances } from "./cad-plan.js";
import { CATALOG as ITEMS } from "./cad-items.js";
import * as MLAGF from "./moebel-lag.js";
import { mountChat, IKON as CHATIKON } from "./tegning-chat-ui.js";
import { mountDrop, attach3d, valgt3d, vaelg3d, planHud, planTegnet, goerKlar, aabnMenu } from "./cad-drop-ui.js";
import { dropMenu } from "./cad-drop.js";
import { modernScore } from "./plan-improve.js";
import { mountNav } from "./cad-nav.js";
import { noegleUdenMoebler } from "./cad-drop.js";
import { deckPlates, upperItems, stairDir, stairRise, stairSteps } from "./levels.js";
import { siteParts, addSiteElement, removeSiteElement, UDEMAT } from "./site-elements.js";
import { naboForm } from "./nabohuse.js";
import { havebord, havemoebler, udeplan } from "./udeareal.js";
import { duplicateProject, importBuilt, newId, openProjectsSheet, projectName, removeProject, thumbSVG, upsertProject } from "./cad-projects.js";
import { addExtension, annexModel, buildGuide, mainModel, removeExtension, roofGroups } from "./ejendom.js";
import { annexChecks } from "./cad-annot.js";
import { designOf, facadeOf, coverOf, windowPanes, addonPlacements, applyDesign, rammeFarve, WINDOWS } from "./design.js";
import { FACADE_GLSL, krop, kasser3d, proOf, shaderData, detaljeFarve } from "./design-pro.js";
import { finishPlan } from "./finish-ui.js";
import { skarp, fotoLys } from "./cad-skarp.js";
import { have } from "./cad-have.js";
import { mountKamera } from "./cad-kamera.js";
import { aabninger, haengBilleder, samler } from "./cad-detaljer.js";
import { indgang, braet, rende, rygning, plaeneblomster, tagsten, antalTuer, graesstraa, hegnILandskabet, jordMaske, markKode, spejling } from "./natur.js";
import { omgOf, udenTing, grundOf, iFlade } from "./omgivelser.js";
import { bygOmgivelser, giStil, papir } from "./omgivelser-3d.js";
import { mountMenu, mountTing } from "./omgivelser-ui.js";
import { BJAELKE_H, LOFTE, bjaelker, loftMat } from "./lofte.js";
import { envFor, floorMat, furniture, grass, loev, medRelief, painted, paving, rullesten, skyDome, tree, udeFlade, vinduerBag, wallMat, wood } from "./cad-3d-parts.js";
import * as FIN from "./finishes.js";
import * as OBJ from "./objekt.js";
import * as VR from "./vaegtype-ret.js";
import { MAT as VMAT, typeAf } from "./vaegtyper.js";
import { footArea } from "./case-folder.js";
import { bebygget } from "./konstruktion.js";
import { husModel, husSomFoer, leanProgram, normalizeProgram, planSVG, planText, PROGRAM_PROMPT, ROOM_TYPES } from "./plan.js";

const THREE_URL = "./vendor/three.module.min.js"; // r160, MIT – ligger i appen, så 3D virker uden net
let model = null, view3d = null, editor = null, slowTimer = null;

addEventListener("jarvis:model", (e) => { if (e.detail) model = e.detail; });
function getModel() {
  // Chatten kan have lavet en ny tegning siden sidst – brug altid den gemte
  model = state.settings.cadModel || model || demoHouse();
  if (!model.build && model.walls?.length) { model = applyBuild(model, {}); state.settings.cadModel = model; save("settings"); }
  return model;
}
function setModel(m) {
  // Bevar den valgte konstruktion, når tegningen laves om (rumliste, AI, demohus)
  if (m && !m.build && m.walls?.length) m = applyBuild(m, model?.build || state.settings.cadModel?.build || {});
  model = m; state.settings.cadModel = m; save("settings");
  autosave();
  // Versionshistorik: en ny version, når tegningen faktisk er ændret (hurtige ændringer lægges sammen)
  try { const k = state.settings.cadProjectId || "aktuel", H = (state.settings.cadHist ||= {}); H[k] = pushVersion(H[k], m, Date.now(), 8); const ks = Object.keys(H).sort((p, q) => (H[q][0]?.t || 0) - (H[p][0]?.t || 0)); for (const id of ks.slice(4)) delete H[id]; } catch (e) { console.warn("versioner:", e); }
}
function cadSheet(title, html, wire) {
  document.getElementById("cadSheetOv")?.remove();
  const ov = document.createElement("div"); ov.id = "cadSheetOv"; ov.className = "cad-ov";
  ov.innerHTML = `<div class="cad-ovbox" role="dialog" aria-label="${esc(title)}"><div class="cad-ovhead"><b>${esc(title)}</b><button type="button" class="btn ghost sm" data-x aria-label="Luk">✕</button></div><div class="cad-ovbody">${html}</div></div>`;
  ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-x]")) ov.remove(); });
  document.body.appendChild(ov); wire?.(ov);
}
// Carport eller skur: vælg, hvilken side af huset den skal stå på
const sideKnapper = (m) => (m.site?.udhuse || []).some((u) => u.hus) ? `<p style="margin:12px 0 6px"><b>Hvor skal den stå ved huset?</b></p><div class="pe-ebtns" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px">${[["vest", "Venstre"], ["nord", "Ovenfor"], ["syd", "Nedenfor"], ["oest", "Højre"]].map(([k, n]) => `<button type="button" class="btn ghost sm" data-side="${k}" aria-pressed="${m.site.side === k}">${n}</button>`).join("")}</div><p class="muted" data-sidetxt aria-live="polite" style="margin:8px 0 0"></p>` : "";
const sideWire = (ov) => ov.querySelectorAll("[data-side]").forEach((b) => (b.onclick = async () => { const S = await import("./site-attach.js"); try { const r = S.stilVed(getModel(), b.dataset.side); setModel(r.m); refresh(); editor?.fit?.(); ov.querySelector("[data-sidetxt]").textContent = r.tekst; ov.querySelectorAll("[data-side]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); } catch (e) { toast(e.message); } }));
/** Tegn fra en adresse: luftfoto → bygningerne findes eller vælges → huset, en tom grund eller grunden om den tegning, man har. */
const dkm = (v) => String(v).replace(".", ",");
async function fraAdresse(adresse = "") {
  const [U, { api }, H, E, A] = await Promise.all([import("./luft-ui.js"), import("./account.js"), import("./house-auto.js"), import("./ejendom.js"), import("./aerial.js")]);
  const cur = getModel(), frist = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("tog for lang tid")), ms))]);
  U.openLuft({ api, tegning: cur.walls?.length && !cur.meta?.objekt ? cur : null, adresse: adresse || cur.site?.adresse || "", harTegning: !!cur.walls?.length, objekt: cur.walls?.length && cur.meta?.objekt?.slags === "ude" ? cur.meta.objekt.navn || "bygningen" : "", vis: { ark: state.settings.cadVis?.ark ?? true, foto: state.settings.cadVis?.foto ?? true },
    autoHouse: (d) => frist(H.autoHouseSmart(d, { api }), 30000), trace: aiReady() ? (d) => frist(A.traceFromAerial(d, { api, generate, aiOk: true }), 45000) : null,
    onDone: async ({ slags, d, valgte, grund, grundKilde, foto, air, vis, plads, ude = [], tag = null }) => {
      const L = await import("./luft-model.js"), F = await import("./luft-foto.js"), { d: n, noter } = L.dossierMed({ ...d, _air: air }, valgte, grund); let m, tekst, valg = false, noteliste = [...noter];
      if (slags === "hus") {
        try { await frist(H.measureAll(n, E.houseFromDossier), 20000); } catch (e) { console.warn("tagmåling:", e); }
        const r = E.houseFromDossier(n); m = r.model; noteliste.push(...r.notes); const b = bounds(m), t = m.walls.find((w) => w.type !== "int")?.thickness || 0; tekst = `Huset på ${m.site?.adresse || "adressen"} er tegnet: ${dkm(((b.w + t) / 1000).toFixed(1))} × ${dkm(((b.d + t) / 1000).toFixed(1))} m${m.site?.udhuse?.length ? ` og ${m.site.udhuse.length} bygning${m.site.udhuse.length > 1 ? "er" : ""} på grunden` : ""}.`;
      } else if (slags === "grund") { m = L.grundModel(d, valgte, grund, cur); if (!m) throw new Error("Vælg en bygning, eller tegn grunden først"); tekst = `Grunden er klar at tegne på${m.site.grund ? ` (${m.site.grund} m²)` : ""}. Vælg Væg og begynd.`; }
      else { const { attachSite } = await import("./site-attach.js"), r = attachSite(cur, n, plads); if (r.fejl) throw new Error(r.fejl); m = r.m; tekst = r.tekst; valg = !!r.valg; noteliste.push(...r.noter); }
      m = { ...m, site: { ...(m.site || {}), foto } }; if (m.site.grundPts?.length > 2) { m.site.grundKilde = grundKilde || "tegnet"; if (grundKilde === "skoen") { m.site.grund = d.matrikel?.grundareal || d.salg?.adresse?.grundareal || null; noteliste.unshift("Grunden er et skøn, ikke skellet. Ret hjørnerne i Fra adresse, eller sæt Datafordeler-nøglen ind, så hentes det rigtige skel."); } } else delete m.site.grundKilde;
      { const U = await import("./luft-ting.js"), r = U.udeTilTegning(m, ude, valgte); m = r.m; if (m.site.udeFraFoto && slags !== "grund") m = { ...m, omg: { ...m.omg, v: "luft" } }; if (r.antal) noteliste.push(`Fundet på fotoet og lagt ind: ${U.opregn(ude)}. Det er et skøn. Tryk på en ting i Plan eller 3D for at flytte, rette eller slette den.`); }
      if (tag && slags !== "grund" && (tag.selv || slags === "hus" || !m.design?.cover)) m = { ...m, design: { ...(m.design || {}), cover: tag.cover }, ...(tag.form ? { roof: { ...(m.roof || {}), type: tag.form } } : {}) }; try { const R = L.andreBygninger(d, valgte, grund); let g = null; if (R.length) try { g = (await import("./dsm.js")).decodeHeights(await frist(H.naboHoejder(d, api), 12000)); } catch (e) { console.warn("nabohøjder:", e); } m = (await import("./naboer.js")).medNaboer(m, R, g); } catch (e) { console.warn("naboer", e); } await F.gemFoto(foto, air);
      if (slags !== "om") { autosave(true); state.settings.cadProjectId = newId(); model = null; }   // den tegning, man havde, bliver liggende under Alle projekter
      state.settings.cadVis = vis; const ej = (state.settings.ejendom ||= {}); { const { _air, _dhm, ...let_ } = n; void _air; void _dhm; ej.last = let_; ej.adresse = d.adresse?.adresse || ej.adresse; }
      setModel(m); autosave(true); editor?.vis(vis); refresh(); setPane("plan"); paintProjChip(); toast("✓ " + tekst);
      if (slags !== "grund" && noteliste.length) cadSheet(slags === "hus" ? "Huset er tegnet" : valg ? "Stillet ved huset" : "Grunden er lagt om tegningen", `<p>✓ ${esc(tekst)}</p><ul class="pi-why">${noteliste.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${valg ? sideKnapper(m) : ""}`, sideWire);
    } });
}
function openAudit() {
  const r = auditModel(getModel());
  cadSheet("Tegningstjek", r.ok ? `<p class="ok">✅ Ingen fejl fundet – tegningen er ren.</p>` : `<ul class="cad-issues">${r.issues.map((i) => `<li class="${i.kan_rettes ? "fix" : "warn"}">${i.kan_rettes ? "🔧" : "⚠️"} ${esc(i.tekst)}</li>`).join("")}</ul>${r.rettet ? `<p class="muted">🔧 = kan rettes automatisk. Tegningen er ikke ændret endnu.</p><button class="btn" type="button" data-fix>Ret ${r.rettet} ting automatisk</button>` : `<p class="muted">Disse skal rettes i hånden i Plan.</p>`}`,
    (ov) => { const b = ov.querySelector("[data-fix]"); if (b) b.onclick = () => { setModel(r.model); refresh(); ov.remove(); toast(`🔧 ${r.rettet} ting rettet – fortryd under Versioner`); }; });
}
function openVersions() {
  const k = state.settings.cadProjectId || "aktuel", h = state.settings.cadHist?.[k] || [];
  const fmt = (t) => new Date(t).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  cadSheet("Versioner", h.length ? `<ul class="cad-vers">${h.map((v, i) => `<li><div><b>${fmt(v.t)}${i === 0 ? " · nu" : ""}</b><small>${esc((v.aendret || []).join(" · ") || "små ændringer")}</small><small class="muted">${v.f.ydre + v.f.indre} vægge · ${v.f.vinduer} vinduer · ${v.f.doere} døre · ${String(v.f.bredde).replace(".", ",")} × ${String(v.f.dybde).replace(".", ",")} m</small></div>${i ? `<button class="btn sub sm" type="button" data-rest="${i}">Gendan</button>` : ""}</li>`).join("")}</ul><p class="muted">De seneste ${h.length} versioner af denne tegning gemmes på enheden.</p>` : `<p class="muted">Ingen versioner endnu – de gemmes automatisk, når du ændrer tegningen.</p>`,
    (ov) => ov.querySelectorAll("[data-rest]").forEach((b) => (b.onclick = () => { const v = h[+b.dataset.rest]; if (!v) return; setModel(JSON.parse(JSON.stringify(v.m))); refresh(); ov.remove(); toast("Versionen er gendannet"); })));
}
// ---------------- Projekter: den aktuelle tegning gemmes automatisk i det valgte projekt ----------------
let saveT = null;
function autosave(now = false) {
  clearTimeout(saveT);
  const run = () => {
    const m = state.settings.cadModel; if (!m?.walls?.length && !(m?.site?.grundPts?.length > 2)) return;   // en grund uden hus gemmes også
    state.settings.cadProjectId ||= newId();
    state.settings.cadProjects = upsertProject(state.settings.cadProjects || [], state.settings.cadProjectId, m);
    save("settings"); paintProjChip();
  };
  if (now) run(); else saveT = setTimeout(run, 800);
}
const curProject = () => (state.settings.cadProjects || []).find((p) => p.id === state.settings.cadProjectId);
function paintProjChip() { const c = document.getElementById("cadProjChip"); if (c) c.querySelector("b").textContent = curProject()?.name || projectName(state.settings.cadModel || {}); }
function aabnProjekt(id) { const p = (state.settings.cadProjects || []).find((x) => x.id === id); if (!p) return; state.settings.cadProjectId = id; model = p.model; state.settings.cadModel = p.model; save("settings"); refresh(); setPane("plan"); paintProjChip(); toast(`Åbnede ${p.name}`); }
function openProjects() {
  autosave(true);
  openProjectsSheet({
    list: () => state.settings.cadProjects || [], currentId: () => state.settings.cadProjectId,
    open: aabnProjekt,
    create: () => { state.settings.cadProjectId = newId(); model = null; setModel({ units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 500 }, walls: [], labels: [], build: getModel().build }); refresh(); setPane("plan"); paintProjChip(); toast("Nyt projekt – tegn, beskriv et hus eller tryk på nålen for at hente en adresse"); },
    rename: (id, name) => { state.settings.cadProjects = (state.settings.cadProjects || []).map((p) => (p.id === id ? { ...p, name } : p)); save("settings"); paintProjChip(); },
    duplicate: (id) => { state.settings.cadProjects = duplicateProject(state.settings.cadProjects || [], id); save("settings"); },
    remove: (id) => { state.settings.cadProjects = removeProject(state.settings.cadProjects || [], id); if (id === state.settings.cadProjectId) state.settings.cadProjectId = null; save("settings"); },
  });
}

// SCHEMA deles nu fra cad.js (bruges også af projekt-orkestratoren)

let pane = "plan", facView = "all";
/** "Hent ▾"-menu: én knap i stedet for en række downloadknapper. */
function dl(items, label = "Hent") {
  return `<details class="cad-dl"><summary class="btn sub sm">${label}</summary><div class="cad-menu">${items.map(([id, l]) => `<button type="button" id="${id}">${l}</button>`).join("")}</div></details>`;
}
/** Række i Eksport: formatmærke, titel og forklaring. */
function row(key, fmt, title, desc) {
  return `<button type="button" class="exp-row" data-exp="${key}"><span class="exp-fmt">${fmt}</span><span class="exp-txt"><b>${title}</b><small>${desc}</small></span><span class="exp-go" aria-hidden="true">›</span></button>`;
}
const m0site = () => !!(state.settings.cadModel?.site?.grundPts?.length);
/** Fuld skærm med zoom (knib eller +/−) for tegninger. */
function openViewer(svg, title = "Tegning") {
  const ov = document.createElement("div"); ov.className = "cad-viewer"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", title);
  ov.innerHTML = `<div class="cad-viewer-bar"><b>${esc(title)}</b><span class="grow"></span><button type="button" data-z="-1" aria-label="Zoom ud">−</button><button type="button" data-z="0">Tilpas</button><button type="button" data-z="1" aria-label="Zoom ind">＋</button><button type="button" data-z="x" aria-label="Luk">✕</button></div><div class="cad-viewer-body"><div class="cad-viewer-in">${svg}</div></div>`;
  document.body.appendChild(ov); document.body.classList.add("pe-lock");
  let z = 1; const inn = ov.querySelector(".cad-viewer-in"), set = () => { inn.style.width = `${z * 100}%`; };
  const close = () => { ov.remove(); document.body.classList.remove("pe-lock"); removeEventListener("keydown", esc_); };
  const esc_ = (e) => { if (e.key === "Escape") close(); }; addEventListener("keydown", esc_);
  ov.querySelectorAll("[data-z]").forEach((b) => (b.onclick = () => { const v = b.dataset.z; if (v === "x") return close(); z = v === "0" ? 1 : Math.max(1, Math.min(6, z * (v === "1" ? 1.5 : 1 / 1.5))); set(); }));
  // Knib for at zoome
  const pts = new Map(); let d0 = 0, z0 = 1; const body = ov.querySelector(".cad-viewer-body");
  body.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); z0 = z; } });
  body.addEventListener("pointermove", (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2 && d0) { const [a, b] = [...pts.values()]; z = Math.max(1, Math.min(6, z0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / d0)); set(); } });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) d0 = 0; }; body.addEventListener("pointerup", up); body.addEventListener("pointercancel", up);
}
const PANE_NAME = { docs0: "Oversigt", proj0: "Oversigt", plan: "Plan", "3d": "3D", build: "Udseende", indret: "Indretning", ark: "Plan 1:100", opslag: "Vægopslag", vtyper: "Vægtyper", sider: "Byggetegninger", saet: "Tegningssæt", ansoeg: "Byggeansøgning", snit: "Snit", facader: "Facader", tag: "Tag", inst: "Installationer", kloak: "Kloak", forbedr: "Planløsning", ing: "Ingeniør", analyse: "Analyse", skema: "Skemaer", rum: "Rum", tilbyg: "Tilbygning", eksport: "Eksport" };
// Fem arbejdsflader i stedet for elleve faner i træk. "Design" er 3D-huset med valgene ved siden af.
const MODES = [["plan", "Plan", "plan", ["plan"]], ["3d", "3D", "cube", ["3d"]], ["build", "Design", "swatch", ["build", "indret"]], ["docs", "Tegninger", "sheets", ["docs0", "sider", "ark", "opslag", "vtyper", "saet", "ansoeg", "snit", "facader", "tag", "inst", "kloak"]], ["proj", "Projekt", "folder", ["proj0", "analyse", "forbedr", "ing", "skema", "rum", "tilbyg", "eksport"]]];
const modeOf = (p) => MODES.find((m) => m[3].includes(p)) || MODES[0], lastPane = Object.fromEntries(MODES.map((m) => [m[0], m[3][0]]));
const ic = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  sted: ic('<path d="M12 21s-6.500-5.600-6.500-11a6.500 6.500 0 0 1 13 0c0 5.400-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.300"/>'),
  foto: ic('<path d="M4 8h3.500l1.500-2.5h6L16.500 8H20v11H4z"/><circle cx="12" cy="13" r="3.400"/>'),
  full: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>',
  unfull: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/></svg>',
  back: ic('<path d="M15 5l-7 7 7 7"/>'), more: ic('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>'), send: ic('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  spark: ic('<path d="M11 4l1.700 5.300L18 11l-5.300 1.700L11 18l-1.700-5.300L4 11l5.300-1.700z"/><path d="M19 15v5M16.500 17.500h5"/>'), holo: ic('<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M12 8l4 2.200v4L12 16.500 8 14.200v-4z"/>'),
  plan: ic('<path d="M4 4h16v16H4zM4 11h8M12 4v10M12 18v2"/>'), cube: ic('<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>'), swatch: ic('<path d="M4 4h6v13a3 3 0 01-6 0z"/><path d="M10 8l4-4 4.500 4.500L9 18M13.500 14H20v6H7"/>'),
  sheets: ic('<path d="M7 3h9l4 4v11H7z"/><path d="M16 3v4h4M4 7v14h12"/>'), folder: ic('<path d="M3 6h6l2 2h10v11H3z"/>'), layers: ic('<path d="M12 4l9 5-9 5-9-5z"/><path d="M3 14l9 5 9-5"/>'),
  sun: ic('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>'), cut: ic('<path d="M4 20V9l8-5 8 5v11z"/><path d="M12 2v20" stroke-dasharray="2.5 2.5"/>'),
  walk: ic('<circle cx="13" cy="4.500" r="1.700"/><path d="M12.5 9l-3 3.500M12.5 9l-1 5 3 2.5 1 4.500M11.500 14l-1.500 3-2.5 3M12.5 9l2.5 2.5 3 .500"/>'), ruler: ic('<path d="M4 16L16 4l4 4L8 20z"/><path d="M8 12l2 2M11 9l2 2M14 6l2 2"/>'),
};
let fromPage = "home";
document.addEventListener("jarvis-nav", (e) => { if (e.detail !== "tegning") fromPage = e.detail; });
// Tegning ligger inde i appen. ⤢ slår fuld skærm til; ‹, ⤢ og Esc slår den fra igen. Hver gang man åbner Tegning, starter den inde i appen.
let full = false;
function setFull(on) {
  full = on; document.body.classList.toggle("cad-max", on);
  const b = $("#wsFull"); if (b) { b.setAttribute("aria-pressed", String(on)); b.title = on ? "Luk fuld skærm" : "Fuld skærm"; b.setAttribute("aria-label", b.title); b.innerHTML = on ? IC.unfull : IC.full; }
  dispatchEvent(new Event("jarvis:cadframe"));
}
/** Holder fladen på plads mellem topbjælke, sidemenu og dok – også når menuen foldes sammen, eller skærmen drejes. */
function followFrame(box) {
  const top = document.querySelector("header.top"), dock = document.querySelector("nav.dock"); let wide = null, seen = false;
  const place = () => {
    if (!box.isConnected && !seen) return;   // siden er ikke sat ind endnu
    seen = true;
    if (!box.isConnected) { ro?.disconnect(); mo?.disconnect(); removeEventListener("resize", place); removeEventListener("jarvis:cadframe", place); removeEventListener("keydown", esc); return; }
    const t = top?.getBoundingClientRect(), d = dock?.getBoundingClientRect(), gap = innerWidth >= 700 && innerHeight > 520 ? 12 : 0, set = (k, v) => box.style.setProperty(k, Math.max(0, Math.round(v)) + "px");
    set("--ws-t", (t?.height ? t.bottom : 0) + gap); const rail = document.querySelector("nav.rail"), rr = rail && getComputedStyle(rail).display !== "none" ? rail.getBoundingClientRect() : null;
    set("--ws-l", Math.max(t?.width ? t.left : 0, rr?.width ? rr.right : 0) + gap); set("--ws-r", gap); set("--ws-b", d?.height ? innerHeight - d.top + 6 : gap);
    box.classList.toggle("card", gap > 0);
    const w = box.clientWidth >= 1100; if (wide !== null && w !== wide && pane === "plan") setPane("plan"); wide = w;   // plan og 3D side om side eller ej
  };
  const esc = (e) => { if (e.key === "Escape" && full && !e.defaultPrevented && !document.querySelector(".pe-fly:not([hidden]), .cad-more[open], .pe-tip:not([hidden]), dialog[open]")) setFull(false); };
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
  [top, dock, box].forEach((e) => e && ro?.observe(e));
  // Sidemenuen kan komme til eller foldes sammen, efter Tegning er åbnet
  const mo = typeof MutationObserver === "function" ? new MutationObserver(() => requestAnimationFrame(place)) : null;
  mo?.observe(document.body, { childList: true, attributes: true, attributeFilter: ["class", "data-rail", "style"] }); mo?.observe(document.documentElement, { attributes: true });
  addEventListener("resize", place); addEventListener("jarvis:cadframe", place); addEventListener("keydown", esc);
  scrollTo(0, 0); place(); requestAnimationFrame(place); setTimeout(place, 400);
}

export function renderDrawing(host) {
  // tegninger, agenterne har lavet på serveren (mens appen måske var lukket), kommer med i projektlisten
  const imp = importBuilt(state.settings.cadProjects || [], state.cadProjects || [], state.settings.cadImported || []);
  if (imp.added) {
    state.settings.cadProjects = imp.list; state.settings.cadImported = imp.seen;
    if (!state.settings.cadModel?.walls?.length) { state.settings.cadProjectId = imp.list[0].id; state.settings.cadModel = imp.list[0].model; }
    save("settings");
    setTimeout(() => toast(imp.added === 1 ? `Ny tegning fra Jarvis: ${imp.list[0].name} – findes under Alle projekter` : `${imp.added} nye tegninger fra Jarvis – findes under Alle projekter`), 300);
  }
  if (state.settings.cadPane) { pane = state.settings.cadPane; delete state.settings.cadPane; model = null; save("settings"); }
  if (state.settings.cadModel?.walls?.length) autosave(!curProject());  // tegninger fra chat/Bolig havner også i et projekt
  full = false; document.body.classList.remove("cad-max");
  host.innerHTML = `<div class="ws-host"><div class="cad-app ws" data-mode="plan">
    <header class="ws-top">
      <button type="button" class="ws-ib" id="wsBack" aria-label="Luk fuld skærm">${IC.back}</button>
      <button class="cad-proj" id="cadProjChip" type="button" title="Skift projekt"><b></b><small id="wsMeta"></small></button>
      <nav class="ws-modes" role="tablist" aria-label="Arbejdsflade">${MODES.map(([k, l, ic]) => `<button type="button" role="tab" data-mode="${k}">${IC[ic]}<span>${l}</span></button>`).join("")}</nav>
      <span class="ws-end">
      <button type="button" class="ws-ib ws-chatb" id="wsChat" aria-expanded="false" aria-controls="tegnChat" aria-label="Chat med Jarvis om tegningen">${CHATIKON}<span>Jarvis</span></button>
      <button type="button" class="ws-ib ws-adr" id="wsAdr" title="Tegn fra en adresse: luftfoto, bygninger og grund" aria-label="Tegn fra adresse og luftfoto"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21c4.5-4.6 7-8.2 7-11.2A7 7 0 0 0 5 9.8c0 3 2.5 6.6 7 11.2z"/><circle cx="12" cy="9.8" r="2.5"/></svg></button>
      <button type="button" class="ws-ib ws-talkbtn" id="wsTalk" aria-label="Tal med Jarvis om tegningen" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
      <button type="button" class="ws-ib ws-askbtn" id="wsAsk" aria-label="Ret tegningen med ord" aria-expanded="false">${IC.spark}</button>
      <button class="ws-ib ws-holo" id="cadHoloTop" type="button" title="Se huset som hologram – tryk på en del for mål" aria-label="Hologram">${IC.holo}</button>
      <button type="button" class="ws-ib" id="wsFull" aria-pressed="false" aria-label="Fuld skærm" title="Fuld skærm">${IC.full}</button>
      <details class="cad-more"><summary class="ws-ib" aria-label="Flere muligheder">${IC.more}</summary><div class="cad-menu">
        <button type="button" id="cadProjects">Alle projekter</button>
        <button type="button" id="cadNyt">✚ Tegn noget nyt: rum, lejlighed, skur …</button>
        <button type="button" id="cadNew">Ny tom tegning</button>
        <button type="button" id="cadFloors">Etager: ${floorsOf(getModel())} – skift</button>
        <button type="button" id="cadAddr">📍 Fra adresse – luftfoto, bygninger og grund</button>
        <button type="button" id="cadUdhus">🏚 Åbn et udhus som egen tegning</button>
        <button type="button" id="cadUde">🌳 Tegn udearealerne</button>
        <button type="button" id="cadTerrasse">🌿 Terrasse på grunden</button>
        <button type="button" id="cadIndk">🚗 Indkørsel på grunden</button>
        <button type="button" id="cadTraceCopy">📋 Kopiér aflæsning af billede</button>
        <button type="button" id="cadAudit">Tjek tegningen for fejl</button>
        <button type="button" id="cadVers">Versioner – hvad er ændret</button>
        <button type="button" id="cadHoloEdit">Rediger som hologram</button>
        <button type="button" id="cadHolo">Hologram – byg huset op fase for fase</button>
        <button type="button" id="cadDemo">Indsæt demohus</button>
        <button type="button" id="cadPhoto">Importér tegning (foto, PDF, DXF eller IFC)</button>
        <button type="button" id="cadEdit">Skalér mål og tag</button>
        <button type="button" id="cadProjOpen">Byg komplet projekt (agenter)</button>
      </div></details></span>
    </header>
    <nav class="ws-sub cad-tabs" role="tablist" aria-label="Vælg tegning">${MODES.map(([k, , , ps]) => ps.map((p) => `<button type="button" role="tab" data-pane="${p}" data-in="${k}">${PANE_NAME[p]}</button>`).join("")).join("")}</nav>
    <div class="ws-stage">
    <form class="cad-ask" id="cadAsk" autocomplete="off">
      <button class="cad-mode" id="cadMode" type="button" aria-label="Skift mellem ny tegning og ret tegningen"></button>
      <input id="cadPrompt" aria-label="Tegn eller ret med ord" enterkeyhint="send"/>
      <button class="cad-chat" id="cadChat" type="button" aria-label="Åbn chatten med Jarvis" title="Skriv mere om det i chatten">${CHATIKON}</button>
      <button class="cad-send" id="cadGen" type="submit" aria-label="Send">${IC.send}</button>
    </form>
    <input type="file" id="cadPhotoFile" accept="image/*,.pdf,application/pdf,.dxf,image/vnd.dxf,.ifc,application/x-step" style="display:none">
    <div class="ws-over"><div id="cadMsg" class="cad-msg" aria-live="polite"></div>
    <div id="cadEditor"></div>
    <div id="cadProjBox" hidden><div class="card"><div class="row"><input id="projReq" class="grow" placeholder="fx 'garage 6×6 m med saddeltag, port og dør'" /><button class="btn sm" id="projGo">Byg projekt</button></div>
      <div id="projStatus" class="muted" style="margin-top:8px"></div><div id="cadProject" style="margin-top:8px"></div></div></div></div>
    <section class="cad-pane full" data-p="plan"><div id="planEditor"></div><div class="cad-start" id="cadStart" hidden><button type="button" class="cad-startb pri" data-start="adr">📍 Start fra en adresse<small>Luftfoto, bygninger og grund</small></button><button type="button" class="cad-startb" data-start="selv">✎ Tegn selv<small>Tomt ark</small></button></div><div class="lvl-sw" id="lvlSw" role="tablist" aria-label="Etage"></div><div id="cadKpi" class="cad-kpi"></div></section>
    <button class="ws-split" id="wsSplit" type="button" title="Vis eller skjul 3D ved siden af planen">3D</button>
    <section class="cad-pane full" data-p="3d"><div class="v3d" id="v3dWrap">
        <div id="view3d" class="v3d-canvas"></div>
        <a class="v3d-kilde" id="v3dKilde" hidden href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>
        <div class="v3d-pad" aria-label="Gå"><button data-v="fw" type="button" aria-label="Frem">▲</button><button data-v="tl" type="button" aria-label="Drej til venstre">◀</button><button data-v="bw" type="button" aria-label="Tilbage">▼</button><button data-v="tr" type="button" aria-label="Drej til højre">▶</button></div>
        <div class="v3d-views" role="group" aria-label="Se huset fra"><button data-v="iso" type="button">3D</button><button data-v="top" type="button">Top</button><button data-v="front" type="button">Syd</button><button data-v="side" type="button">Øst</button><button data-v="north" type="button">Nord</button><button data-v="west" type="button">Vest</button></div>
        <div class="v3d-bar" role="toolbar" aria-label="3D-værktøjer">
          <details class="v3d-lay"><summary>${IC.layers}<span>Vis</span></summary><div class="v3d-laymenu"><button data-v="roof" class="tg" type="button" aria-pressed="true">Tag</button><button data-v="items" class="tg" type="button" aria-pressed="true">Møbler</button><button data-v="navne" class="tg" type="button" aria-pressed="true" title="Vises, når taget er taget af">Rumnavne</button><button data-v="garden" class="tg" type="button" aria-pressed="true">Have og omgivelser</button><button data-v="studio" class="tg" type="button" aria-pressed="false">Studie (uden have)</button><button data-v="xray" class="tg" type="button" aria-pressed="false">Gennemsigtige vægge</button><button data-v="explode" class="tg" type="button" aria-pressed="false">Skil huset ad</button><button data-v="phase" class="tg" type="button" aria-pressed="true" hidden>Marker det nye</button></div></details>
          <details class="v3d-lay omg"><summary aria-label="Sted: omgivelser og udtryk">${IC.sted}<span>Sted</span></summary><div class="v3d-laymenu omg-menu" id="omgMenu"></div></details>
          <details class="v3d-lay"><summary>${IC.sun}<span>Sol</span></summary><div class="v3d-laymenu v3d-sunmenu"><label>Dato <input id="v3dDay" type="range" min="1" max="365" aria-label="Dato"></label><label>Tid <input id="v3dHour" type="range" min="0" max="24" step="0.25" aria-label="Klokkeslæt"></label>
            <div class="v3d-sunbtns"><button id="v3dPlay" type="button">▶ Afspil dagen</button><button data-sun="nu" type="button">Nu</button><button data-sun="sommer" type="button">21. juni</button><button data-sun="vinter" type="button">21. dec.</button></div>
            <label>Vejr <select id="v3dVejr" aria-label="Vejr"><option value="">Klart</option><option value="sky">Overskyet</option><option value="taage">Tåge</option></select></label>
            <button id="v3dHeat" type="button" class="tg" aria-pressed="false">🌤 Soltimer på grunden</button><small id="v3dSunTxt" class="muted"></small><div id="v3dHeatTxt" class="v3d-heattxt" hidden></div></div></details>
          <details class="v3d-lay"><summary>${IC.cut}<span>Snit</span></summary><div class="v3d-laymenu"><button data-v="sec" class="tg" type="button" aria-pressed="false">Skær lodret (snit A)</button><label class="v3d-cut">Skær vandret <input id="v3dCut" type="range" min="0" max="100" value="100" aria-label="Snithøjde"></label></div></details>
          <button data-v="walk" class="tg" type="button" aria-pressed="false">${IC.walk}<span>Gå ind</span></button>
          <button data-v="measure" class="tg" type="button" aria-pressed="false">${IC.ruler}<span>Mål</span></button>
          <button data-foto3d type="button">${IC.foto}<span>Foto</span></button>
        </div></div></section>
    <section class="cad-pane ws-design" data-p="build"><button type="button" class="ws-grip" id="wsGrip" aria-label="Gør panelet større eller mindre"></button><div id="cadBuild"></div></section>
    <section class="cad-pane nv-side0" data-p="docs0"><div id="cadDocs"></div></section>
    <section class="cad-pane nv-side0" data-p="proj0"><div id="cadProj0"></div></section>
    <section class="cad-pane" data-p="ark"><div class="cad-bar"><button class="btn sub sm" id="sheetOpen" type="button">Fuld skærm</button>${m0site() ? `<button class="btn sub sm" id="siteOpen" type="button">Situationsplan</button>` : ""}<span class="grow"></span>${dl([["sheetSvg", "Plan 1:100 (SVG)"], ["siteSvg", "Situationsplan (SVG)"], ["print2dB", "Print / PDF"]])}</div><div id="cadArk" class="cad-sheet" data-title="Plantegning 1:100"></div></section>
    <section class="cad-pane" data-p="saet"><div id="cadSaet"></div></section>
    <section class="cad-pane" data-p="snit"><div class="cad-secbar">
        <div class="seg" role="tablist"><button type="button" data-secv="0" aria-selected="true">Snit A-A · på tværs</button><button type="button" data-secv="1" aria-selected="false">Snit B-B · på langs</button><button type="button" data-secv="2" aria-selected="false" hidden>Snit C-C · tilbygning</button><button type="button" data-secv="3" aria-selected="false">① Fundament 1:20</button><button type="button" data-secv="4" aria-selected="false">② Tagfod 1:20</button></div>
        <label class="cad-secpos">Placering <input id="secPos" type="range" min="5" max="95" value="50" aria-label="Snittets placering"></label>
        ${dl([["secSvg", "SVG (tegning)"], ["secDxf", "DXF (AutoCAD)"], ["secPrint", "Print / PDF"]])}</div>
      <div class="cad-kpi" id="cadSecKpi"></div><div class="an-bar" id="secNoter"></div><div id="cadSection" class="cad-sheet"></div>
      <p class="muted cad-note">Snitlinjerne A og B vises i planen. Træk i "Placering" for at flytte snittet – tryk på tegningen for fuld skærm.</p></section>
    <section class="cad-pane" data-p="facader"><div class="cad-bar">
        <div class="seg cad-seg" role="tablist">${[["all", "Alle"], ["south", "Syd"], ["east", "Øst"], ["north", "Nord"], ["west", "Vest"]].map(([k, l]) => `<button type="button" data-facv="${k}" aria-selected="${k === facView}">${l}</button>`).join("")}</div>
        ${dl([["facSvg", "SVG (tegning)"], ["facDxf", "DXF (AutoCAD)"], ["facPrint", "Print / PDF"]])}</div>
      <div class="cad-kpi" id="cadFacKpi"></div><div class="an-bar" id="facNoter"></div><div id="cadFacades" class="cad-facades"></div><p class="muted cad-note">Tryk på en tegning for at se den i fuld skærm og zoome.</p></section>
    <section class="cad-pane" data-p="skema"><div id="cadSkema"></div></section>
    <section class="cad-pane" data-p="opslag"><div id="cadOpslag"></div></section>
    <section class="cad-pane" data-p="sider"><div id="cadSider"></div></section>
    <section class="cad-pane" data-p="vtyper"><div id="cadVtyper"></div></section>
    <section class="cad-pane" data-p="rum"><div id="cadRooms"></div><div id="cadRoomsEmpty" class="muted cad-note"></div></section>
    <section class="cad-pane" data-p="forbedr"><div id="cadImprove"></div></section>
    <section class="cad-pane" data-p="indret"><div id="cadIndret"></div></section>
    <section class="cad-pane" data-p="tilbyg"><div id="cadAnnex"></div></section>
    <section class="cad-pane" data-p="tag"><div id="cadTag"></div></section>
    <section class="cad-pane" data-p="ansoeg"><div id="cadAnsoeg"></div></section>
    <section class="cad-pane" data-p="inst"><div id="cadInst"></div></section>
    <section class="cad-pane" data-p="kloak"><div id="cadKloak"></div></section>
    <section class="cad-pane" data-p="ing"><div id="cadIng"></div></section>
    <section class="cad-pane" data-p="analyse"><div id="cadAnalyse"></div></section>
    <section class="cad-pane" data-p="eksport"><div id="cadExpKpi" class="cad-kpi"></div>
      <div class="cad-exp">
        <section class="card"><h3>Tegningssæt</h3>
          ${row("set", "PDF", "Komplet tegningssæt", "Forside, planer, facader, snit, fundament, spær, detaljer og skemaer på A3 i målestok")}
          ${row("sider", "PDF", "Byggetegninger fra alle sider", "Plan, fire facader, tag og snit i 1:50 med mål og koter – også som én DXF")}
          ${row("site", "SVG", "Situationsplan 1:200", "Grund, hus, udhuse og afstand til skel")}
          ${row("sheet", "SVG", "Plantegning 1:100", "Rum, arealer, målkæder, snitlinjer og titelfelt")}</section>
        <section class="card"><h3>CAD og BIM</h3>
          ${row("dxf2", "DXF", "Plan 2D", "AutoCAD, BricsCAD, DraftSight")}${row("dxf3", "DXF", "3D-model", "AutoCAD 3D")}
          ${row("ifc", "IFC", "BIM-model (IFC4)", "Etager, vægge med lag, rum, tag, fundament og mængder – til Revit, ArchiCAD, Solibri")}${row("gltf", "glTF", "3D til web/Blender", "Blender, SketchUp, three.js")}
          ${row("obj", "OBJ", "3D-mesh", "Alle 3D-programmer")}${row("stl", "STL", "3D-print", "Åbn i 3D-print-siden for skala og bundplade")}${row("step", "STEP", "Maskin-CAD", "Fusion, SolidWorks, Inventor, FreeCAD (flader, mm)")}</section>
        <section class="card"><h3>Lister og billeder</h3>
          ${row("xlsx", "XLSX", "Mængder og pris i Excel", "Materialer med formler, rum, vinduer, spærliste og laster")}
          ${row("mat", "CSV", "Materialeliste", "Mængder og isolering – åbner i Excel/Numbers")}${row("price", "CSV", "Materialer med priser", "Til tilbud og indkøb")}
          ${row("rooms", "CSV", "Rumliste", "Rum og arealer")}${row("styk", "CSV", "Stykliste for komponenter", "Skabe, reoler og borde med skæremål og opskæringsplan")}${row("png", "PNG", "3D-billede", "Det du ser i 3D-fanen")}</section>
        <section class="card"><h3>Sagsmappe</h3>
          ${row("case", "ZIP", "Komplet sagsmappe", "Rapport, tegninger, CAD/BIM, mængder, pris og tidsplan – til eget projekt, byggeansøgning eller tilbud")}</section>
        <section class="card"><h3>Projektfil</h3>
          ${row("json", "JSON", "Gem projekt", "Hele tegningen med konstruktion, priser, tilbygning og grund – kan åbnes igen")}
          ${row("open", "⤒", "Åbn projekt", "Indlæs en gemt Jarvis-projektfil")}
          <input type="file" id="cadOpenFile" accept=".json,application/json" hidden></section>
      </div>
      <div id="cadTake"></div><div id="cadCheck"></div></section>
    </div>
  </div></div>`;
  $("#wsBack").onclick = $("#wsFull").onclick = () => setFull(!full);
  followFrame(host.firstElementChild);
  $("#wsAsk").onclick = () => { const on = $(".cad-app").classList.toggle("asking"); $("#wsAsk").setAttribute("aria-expanded", String(on)); if (on) $("#cadPrompt").focus(); };
  $("#wsGrip").onclick = () => { const a = $(".cad-app"); a.dataset.sheet = a.dataset.sheet === "min" ? "" : "min"; };
  $("#wsSplit").onclick = toggleSplit;
  host.querySelectorAll(".ws-modes [data-mode]").forEach((b) => (b.onclick = () => { const md = b.dataset.mode, her = document.querySelector(".cad-app")?.dataset.mode === md; setPane(her ? MODES.find((m) => m[0] === md)[3][0] : lastPane[md]); }));   // et tryk mere på samme flade går til oversigten
  // Kun én menu åben ad gangen, og et tryk ved siden af lukker den
  host.addEventListener("pointerdown", (e) => host.querySelectorAll("details.cad-more[open], details.v3d-lay[open], details.cad-dl[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; }), true);

  // Ét felt: "Ret" når der er en tegning, "Ny" ellers – tryk på mærket for at skifte
  let mode = getModel().walls?.length ? "ret" : "ny";
  const paintMode = () => { $("#cadMode").textContent = mode === "ret" ? "Ret" : "Ny"; $("#cadMode").classList.toggle("ny", mode === "ny"); $("#cadPrompt").placeholder = mode === "ret" ? "Skriv en ændring: “gør stuen større” · “taghældning 40°”" : "Beskriv et hus: “140 m² med 4 værelser og saddeltag”"; };
  paintMode(); paintProjChip();
  $("#cadMode").onclick = () => { mode = mode === "ret" ? "ny" : "ret"; paintMode(); $("#cadPrompt").focus(); };
  $("#wsTalk").onclick = toggleTalk;
  $("#cadAsk").onsubmit = (e) => { e.preventDefault(); if (mode === "ret" && getModel().walls?.length) aiEdit(); else aiGenerate(); };
  $("#cadProjChip").onclick = openProjects;
  $("#cadProjects").onclick = () => { closeMenu(); openProjects(); };
  $("#cadDemo").onclick = () => { closeMenu(); setModel(applyBuild(demoHouse(), {})); refresh(); toast("Demohus indsat"); };
  $("#cadFloors").onclick = () => { const mm = getModel(), n = (floorsOf(mm) % 3) + 1; closeMenu(); const o = applyOps(mm, [{ op: "etager", antal: n }]); setModel(o.changed ? o.m : { ...mm, floors: n }); refresh(); $("#cadMsg").textContent = ""; toast(n === 2 && o.m.levels?.[1]?.walls ? "Huset har en 1. sal med trappe. En ingeniør skal vurdere, om huset kan bære den." : n === 1 ? "Huset er nu i ét plan" : `Huset har nu ${n} etager. Den øverste er en kopi af stueplanen uden trappe.`); $("#cadFloors").textContent = `Etager: ${n} – skift`;  };
  // Beskedboksen over tegningen kan altid lukkes med et tryk
  { const msg = $("#cadMsg"); if (msg && !msg.dataset.luk) { msg.dataset.luk = "1"; msg.title = "Tryk for at lukke"; msg.addEventListener("click", () => (msg.textContent = "")); } }
  $("#cadAddr").onclick = () => { closeMenu(); fraAdresse(); }; $("#wsAdr").onclick = () => fraAdresse();
  $("#cadStart").onclick = (e) => { const a = e.target.closest("[data-start]")?.dataset.start; if (!a) return; if (a === "adr") return fraAdresse(); startLukket = true; paintStart(getModel()); };
  $("#cadUdhus").onclick = async () => { closeMenu(); const us = getModel().site?.udhuse || []; if (!us.length) return toast("Der er ingen udhuse på tegningen – sæt adressen på først");
    let i = 0; if (us.length > 1) { const v = prompt("Hvilket udhus?\n" + us.map((u, k) => `${k + 1}: ${u.type}${u.areal ? " (" + u.areal + " m²)" : ""}`).join("\n"), "1"); i = Math.max(0, Math.min(us.length - 1, (parseInt(v, 10) || 1) - 1)); if (v == null) return; }
    const S = await import("./site-attach.js"), um = S.outbuildingModel(us[i], i + 1); if (!um) return toast("Udhusets omrids kunne ikke bruges");
    if (!confirm(`Åbn ${um.meta.navn} som egen tegning? Husets tegning ligger stadig under ⋯ → Versioner.`)) return;
    setModel(um); refresh(); setPane("plan"); toast(um.meta.navn + " er åbnet som egen tegning"); };
  // Terrasse og indkørsel: "syd 6x4" – side og mål i meter; tomt svar = Jarvis vælger selv; "fjern" tager den væk
  const siteEl = (type, navn, eks) => () => { closeMenu(); const cur = getModel(); if (!cur.walls?.length) return toast("Tegn eller hent et hus først");
    const har = siteParts(cur).some((e) => e.type === type), v = prompt(`${navn}: hvilken side af huset og hvor stor?\nSkriv fx “${eks}” (side og bredde × dybde i meter).${har ? "\nSkriv “fjern” for at tage den væk." : ""}\nLad feltet stå tomt, så vælger Jarvis.`, ""); if (v == null) return;
    const side = (v.match(/nord|syd|øst|vest/i) || [])[0], tal = (v.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => Math.round(parseFloat(x.replace(",", ".")) * 1000));
    const r = /fjern|slet/i.test(v) ? removeSiteElement(cur, type, side) : addSiteElement(cur, type, { side, bredde: tal[0], dybde: tal[1] });
    if (r.fejl) return toast("⚠️ " + r.fejl); setModel(r.m); refresh(); toast("✓ " + r.tekst); };
  // Hele haven på én gang: vises med før og efter, som andre store ændringer
  $("#cadUde").onclick = async () => { closeMenu(); const cur = getModel(); if (!cur.walls?.length) return toast("Tegn eller hent et hus først"); const O = await import("./arkitekt-ord.js"); await brugAendring(cur, O.udfoer(cur, [{ op: "udearealer" }]), true); };
  $("#cadTerrasse").onclick = siteEl("terrasse", "Terrasse", "syd 6x4"); $("#cadIndk").onclick = siteEl("indkoersel", "Indkørsel", "øst 3,5");
  $("#cadTraceCopy").onclick = async () => { closeMenu(); const D = await import("./drawing-import.js"), r = D.lastTraceReport(); if (!r) return toast("Der er ikke tegnet noget op fra et billede endnu");
    const txt = JSON.stringify(r); try { await navigator.clipboard.writeText(txt); toast("Aflæsningen er kopieret – sæt den ind til Claude"); } catch { prompt("Kopiér teksten:", txt); } };
  $("#cadAudit").onclick = () => { closeMenu(); openAudit(); };
  $("#cadVers").onclick = () => { closeMenu(); openVersions(); };
  $("#cadNyt").onclick = () => { closeMenu(); vaelgNyt(); };
  $("#cadNew").onclick = () => { closeMenu(); setModel({ units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 500 }, walls: [], labels: [], build: getModel().build }); refresh(); setPane("plan"); toast("Tom tegning – vælg Ydervæg eller Rektangel og tegn"); };
  $("#cadEdit").onclick = () => { closeMenu(); toggleEditor(); };
  $("#cadPhoto").onclick = () => { closeMenu(); $("#cadPhotoFile").click(); };
  $("#cadProjOpen").onclick = () => { closeMenu(); $("#cadProjBox").hidden = !$("#cadProjBox").hidden; };
  $("#cadPhotoFile").onchange = (e) => { const f = e.target.files?.[0]; if (f) importDrawing(f); e.target.value = ""; };

  const holo = (edit) => import("./holo-cad.js").then((Hc) => Hc.openHologram({ model: getModel(), edit, onChange: (m) => { setModel(m); refresh(); }, aiEdit: aiEditModel }));
  $("#cadHolo").onclick = () => closeMenu() || holo(false);
  $("#cadHoloEdit").onclick = () => closeMenu() || holo(true);
  $("#cadHoloTop").onclick = () => holo(false);   // åbner til at se: tryk på en del for mål, byg op i trin – "✎ Rediger" findes i hologrammet
  $("#projGo").onclick = runProject;
  $("#projReq").addEventListener("keydown", (e) => { if (e.key === "Enter") runProject(); });
  $("#print2dB").onclick = () => { closeDl(); printSheet(planSheet(getModel()), "Plantegning"); };
  $("#siteSvg").onclick = () => { closeDl(); import("./situationsplan.js").then((S) => download("situationsplan.svg", S.situationsplanSVG(getModel()), "image/svg+xml")); };
  $("#siteOpen") && ($("#siteOpen").onclick = () => import("./situationsplan.js").then((S) => openViewer(S.situationsplanSVG(getModel()), "Situationsplan")));
  // Noter og mål direkte på snit og facader
  import("./ark-noter.js").then((N) => { const x = { get: getModel, set: (m) => setModel(m) };
    notFac = N.arkNoter({ ...x, bar: $("#facNoter"), flade: $("#cadFacades"), arkAf: (v) => { const k = v.closest("[data-side]")?.dataset.side; return k ? "f:" + k : ""; }, tegn: () => renderFacades(getModel()) });
    notSec = N.arkNoter({ ...x, bar: $("#secNoter"), flade: $("#cadSection"), arkAf: () => secArk(), tegn: () => renderSection(getModel()) }); }).catch((e) => console.warn("noter:", e));
  $("#secDxf").onclick = () => { closeDl(); try { download("snit.dxf", sectionDXF(getModel(), sectionsOf(getModel())[secView].axis), "image/vnd.dxf"); } catch (err) { toast("⚠️ " + err.message); } };
  $("#facDxf").onclick = () => { closeDl(); const sides = facView === "all" ? ["south", "east", "north", "west"] : [facView]; sides.forEach((sd, i) => setTimeout(() => { try { download(`facade-${sd}.dxf`, facadeDXF(getModel(), sd), "image/vnd.dxf"); } catch (err) { toast("⚠️ " + err.message); } }, i * 300)); };
  host.querySelectorAll("[data-facv]").forEach((b) => (b.onclick = () => { facView = b.dataset.facv; notFac?.nulstil(); host.querySelectorAll("[data-facv]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); renderFacades(getModel()); }));
  host.addEventListener("click", (e) => { const sh = e.target.closest(".cad-sheet"); if (sh && !e.target.closest("a,button,input")) { const svg = sh.querySelector("svg"); if (svg) openViewer(svg.outerHTML, sh.dataset.title || "Tegning"); } });
  $("#cadOpenFile").onchange = async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { const j = JSON.parse(await f.text()), m = j.model || j; if (!Array.isArray(m.walls)) throw new Error("Det er ikke en Jarvis-projektfil"); setModel(m); refresh(); setPane("plan"); toast("Projekt åbnet ✓"); } catch (err) { toast("⚠️ " + err.message); } };
  $("#secSvg").onclick = () => closeDl() || download(`${["snit-A", "snit-B", "snit-C-tilbygning", "detalje-1-fundament", "detalje-2-tagfod"][secView]}.svg`, currentSectionSVG(getModel()), "image/svg+xml");
  $("#secPrint").onclick = () => closeDl() || printSheet(currentSectionSVG(getModel()), "Snit");
  $("#sheetOpen").onclick = () => openViewer(planSheet(getModel()), "Plantegning 1:100");
  $("#facSvg").onclick = () => closeDl() || (facView === "all" ? ["south", "east", "north", "west"] : [facView]).forEach((sd, i) => setTimeout(() => download(`facade-${sd}.svg`, facadeProSVG(getModel(), sd), "image/svg+xml"), i * 300));
  $("#facPrint").onclick = () => closeDl() || printSheet(["south", "east", "north", "west"].map((sd) => facadeProSVG(getModel(), sd)).join('<div style="height:8mm"></div>'), "Facader");
  $("#sheetSvg").onclick = () => closeDl() || download("plantegning-1-100.svg", planSheet(getModel()), "image/svg+xml");
  host.querySelectorAll("[data-secv]").forEach((b) => (b.onclick = () => { secView = +b.dataset.secv; notSec?.nulstil(); host.querySelectorAll("[data-secv]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); if (secView < 2) $("#secPos").value = Math.round(sectionsOf(getModel())[secView].frac * 100); $("#secPos").disabled = secView >= 2; renderSection(getModel()); }));
  $("#secPos").oninput = (e) => { const m = getModel(), secs = sectionsOf(m).map((x) => ({ ...x })); secs[secView].frac = +e.target.value / 100; clearTimeout(secTimer); secTimer = setTimeout(() => { setModel({ ...getModel(), sections: secs }); renderSection(getModel()); editor?.redraw(); }, 60); };
  host.querySelectorAll("[data-pane]").forEach((b) => (b.onclick = () => setPane(b.dataset.pane)));
  // Sted: omgivelser, kun grunden og udtryk (omgivelser-ui.js)
  omgMenu = mountMenu($("#omgMenu"), { get: getModel, set: saetOmg3d, toast, visSted: () => view3d?.visSted(), adresse: () => { fraAdresse().catch((e) => toast(e.message)); }, vaelgTing: (t) => { omgS.type = t; omgS.id = null; document.querySelector(".v3d-lay.omg").open = false; view3d?.ting?.paint(); } });
  host.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => view3d?.action(b.dataset.v, b)));
  $("#v3dCut").oninput = (e) => view3d?.cut(+e.target.value / 100);
  host.addEventListener("click", (e) => {
    const fb = e.target.closest("[data-fac]");
    if (fb) { try { download("facade-" + fb.dataset.fac + ".dxf", facadeDXF(getModel(), fb.dataset.fac), "image/vnd.dxf"); toast("Facade hentet ✓"); } catch (err) { toast("⚠️ " + err.message); } return; }
    if (e.target.closest("[data-sec]")) { try { download("snit.dxf", sectionDXF(getModel(), secAxis), "image/vnd.dxf"); toast("Snit hentet ✓"); } catch (err) { toast("⚠️ " + err.message); } return; }
    const b = e.target.closest("[data-exp]"); if (!b) return;
    const m = getModel();
    const name = "jarvis-tegning";
    try {
      if (b.dataset.exp === "sider") return setPane("sider");
      if (b.dataset.exp === "styk") return import("./skema-ui.js").then((U) => { U.vaelgSkema("styk"); setPane("skema"); });
      if (b.dataset.exp === "dxf2") download(name + ".dxf", toDXF(m), "image/vnd.dxf");
      if (b.dataset.exp === "dxf3") download(name + "-3d.dxf", toDXF3D(m), "image/vnd.dxf");
      if (b.dataset.exp === "ifc") { import("./bim.js").then((B) => { download(name + ".ifc", B.toBIM(m), "application/x-step"); toast("Fil hentet ✓"); }).catch((err) => toast("⚠️ " + err.message)); return; }
      if (b.dataset.exp === "obj") download(name + ".obj", toOBJ(m), "text/plain");
      if (b.dataset.exp === "stl") download(name + ".stl", toSTL(m), "model/stl");
      if (b.dataset.exp === "step") download(name + ".step", toSTEP(m, { name }), "model/step");
      if (b.dataset.exp === "gltf") download(name + ".gltf", toGLTF(m), "model/gltf+json");
      if (b.dataset.exp === "mat") { const q = estimate(m); const rows = [["Post", "Mængde", "Enhed"], ["Gulvareal", q.footprintArea, "m2"], ["Tagareal", q.roofArea, "m2"], ["Ydervaeg netto", q.extWallArea, "m2"], ["Indervaeg netto", q.intWallArea, "m2"], ["Omkreds ydervaeg", q.perimeter, "m"], ["Vaegvolumen", q.wallVolume, "m3"], ["Slabareal", q.slabArea, "m2"], ["Vinduer", q.windows, "stk"], ["Vinduesareal", q.windowArea, "m2"], ["Dore", q.doors, "stk"], ["Dorareal", q.doorArea, "m2"],
        ...buildSummary(m.build, m).filter((x) => x.part !== "int").map((x) => [`Isolering ${x.part === "ext" ? "ydervaeg" : x.part === "roof" ? "tag/loft" : "gulv"}`, x.isolering, "mm"])]; download(name + "-materialeliste.csv", rows.map((r) => r.join(";")).join("\n"), "text/csv"); }
      if (b.dataset.exp === "rooms") { const rs = detectRooms(m); download(name + "-rumliste.csv", [["Rum", "Areal m2"], ...rs.map((r) => [r.name, String(r.area).replace(".", ",")]), ["I alt", String(Math.round(rs.reduce((t, r) => t + r.area, 0) * 10) / 10).replace(".", ",")]].map((r) => r.join(";")).join("\n"), "text/csv"); }
      if (b.dataset.exp === "case") { const d = state.settings.ejendom?.last; import("./case-ui.js").then((C) => C.openCaseSheet(() => ({ d: d && String(m.site?.adresse || "").split(",")[0] === String(d.adresse?.adresse || "").split(",")[0] ? d : null, m: getModel() }))); return; }
      if (b.dataset.exp === "set") { toast("Laver tegningssættet …"); import("./tegningssaet.js").then((T) => T.setPdf(m)).then((r) => { download(name + "-tegningssaet.pdf", r.pdf, "application/pdf"); toast(`${r.ark.length} ark hentet ✓`); }).catch((err) => toast("⚠️ " + err.message)); return; }
      if (b.dataset.exp === "xlsx") { import("./xlsx.js").then((X) => X.projectXlsx(m)).then((d) => { download(name + "-maengder.xlsx", d, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); toast("Fil hentet ✓"); }).catch((err) => toast("⚠️ " + err.message)); return; }
      if (b.dataset.exp === "site") import("./situationsplan.js").then((S) => download(name + "-situationsplan.svg", S.situationsplanSVG(m), "image/svg+xml"));
      if (b.dataset.exp === "sheet") download(name + "-plan-1-100.svg", planSheet(m), "image/svg+xml");
      if (b.dataset.exp === "price") { const t = takeoff(m, estimate(m)); download(name + "-materialer-og-pris.csv", [["Post", "Mængde", "Enhed", "Pris pr. enhed", "Beløb"], ...t.rows.map((r) => [r.post, String(r.mængde).replace(".", ","), r.enhed, r.pris, r.beløb]), ["I alt ekskl. moms", "", "", "", t.total]].map((r) => r.join(";")).join("\n"), "text/csv"); }
      if (b.dataset.exp === "json") download(name + ".jarvis.json", JSON.stringify({ app: "Jarvis", version: 1, gemt: new Date().toISOString(), model: m }, null, 1), "application/json");
      if (b.dataset.exp === "open") { $("#cadOpenFile").click(); return; }
      if (b.dataset.exp === "png") { if (!view3d) return toast("Åbn 3D-fanen først"); const a = document.createElement("a"); a.href = view3d.renderer.domElement.toDataURL("image/png"); a.download = name + "-3d.png"; a.click(); }
      toast("Fil hentet ✓");
    } catch (err) { toast("⚠️ " + err.message); }
  });
  // Planen viser én etage ad gangen; rettelser på en øvre etage gemmes i dens egen plan
  editor = mountPlanEditor($("#planEditor"), { get: () => levelView(getModel(), curLevel()), set: (m) => { const k = curLevel(); setModel(k ? mergeLevel(getModel(), k, m) : m); refresh(true); }, onDrag: planHud, onDraw: planTegnet, sections: () => planSections(getModel()), onAdresse: () => fraAdresse(), onMoebler: () => aabnMenu("plan") });
  // Træk og slip i Plan: samme menu som i 3D
  try { const lvlSet = (n) => editor.apply(n);
    mountDrop($("#planEditor"), { kind: "plan", egne: () => editor.vaerktoej("komp"), loft: () => editor.moeblerLoft(), get: () => levelView(getModel(), curLevel()), set: lvlSet, toast, pointAt: (x, y) => editor.pointAt(x, y), surface: editor.surface, skaerm: (x, y) => editor.screenAt(x, y), vis: (f) => editor.preview(f?.m || null), undo: () => editor.undo(), proev: (m) => editor.preview(m), laeg: (m, tekst, r) => { if (editor.apply(m, true)) { if (r?.i != null && r.d) editor.select({ wall: r.i }); if (r?.sat) { const k = r.sat.ka; editor.select(k[0] === "w" ? { wall: +k.slice(1) } : k[0] === "o" ? { open: { i: +k.slice(1).split(":")[0], j: +k.split(":")[1] } } : { item: k.slice(2) }); editor.sat(r.sat); } if (tekst) toast(tekst); } }, placed: (id) => setTimeout(() => editor?.selectItem?.(id), 60) }); } catch (e) { console.warn("træk og slip i Plan", e); }
  paintLevels();
  setPane(pane, true);
  // Jarvis-chatten, der kan åbnes fra alle flader (tegning-chat-ui.js)
  try { mountChat(document.querySelector(".cad-app"), { get: () => levelView(getModel(), curLevel()), hele: getModel, projekt: () => state.settings.cadProjectId || "aktuel", navn: () => $("#cadProjChip b")?.textContent || "", pane: () => pane, generate, aiReady, beskriv: describeModel,
    laeg: (m) => { const ok = editor.apply(m, true); if (ok) refresh(true); return !!ok; }, tilbage: (m) => { setModel(m); if (curLevel() !== level) level = curLevel(); refresh(); }, ryd: () => { if ($("#cadMsg")) $("#cadMsg").textContent = ""; },
    valg: () => (pane === "plan" ? editor?.chatValg?.() : pane === "3d" ? valgt3d() : null) || null, vaelg: (v) => { if (pane === "3d") vaelg3d(v); else if (pane === "plan") editor?.select(!v ? null : v.vaeg != null ? { wall: v.vaeg } : v.aabning ? { open: { i: v.aabning[0], j: v.aabning[1] } } : v.moebel ? { item: v.moebel } : null); },
    ret: async (t, hist) => { chatHist = hist || ""; try { $("#cadMsg").textContent = ""; $("#cadPrompt").value = t; const s = getModel().walls?.length ? await aiEdit() : await aiGenerate(); return (typeof s === "string" && s) || $("#cadMsg")?.textContent || ""; } finally { chatHist = null; if ($("#cadPrompt")) $("#cadPrompt").value = ""; } } }); } catch (e) { console.warn("chat i Tegning", e); }
  // Navigation: søgefelt, oversigter og bjælke (cad-nav.js)
  try { nav?.luk(); nav = mountNav(document.querySelector(".cad-app"), { MODES, NAVN: PANE_NAME, setPane, get: getModel, gemt: () => OBJ.skjulteFaner(getModel()), ting: dropMenu,
    indsaet: (type) => { if (pane !== "3d") setPane("plan"); goerKlar(type); }, besked: (t) => { mode = getModel().walls?.length ? "ret" : "ny"; paintMode(); $("#cadPrompt").value = t; $("#cadAsk").requestSubmit(); },
    projekter: () => state.settings.cadProjects || [], aktivt: () => state.settings.cadProjectId, aabn: aabnProjekt, mini: MINI, tal: noegletal, linje: LINJE, skud: tagBilleder, pip: pipOn, setPip, info: (m) => { const r = detectRooms(m), v = validateModel(m), inde = OBJ.erInde(m); let score = null; if (!OBJ.skjulteFaner(m).includes("forbedr")) try { score = modernScore(m).score; } catch {} return { rum: r, fejl: v.errors.length + v.warnings.length, score, inde }; }, plan: (m) => { const r = FIN.roomsOf(m); return finishPlan(m, r, []).replace(">", `><style>${MOEBELFARVER}</style>`); }, facader: (m) => ["south", "east", "north", "west"].map((s) => facadeProSVG(m, s)), stil: (m, k) => facadeProSVG(applyDesign(m, { style: k }, { buildFn: applyBuild }), "south"), hent: download, igen: () => editor?.fit() }); } catch (e) { console.warn("navigation i Tegning", e); }
  refresh();
}
let nav = null;
// Farver til møblerne i fremvisningens plan (billedet kan ikke se sidens egne farver)
const MOEBELFARVER = `.in-it *{stroke:#717a86;fill:none}.in-it>:is(rect,circle,ellipse,path):first-child{fill:#fff}.in-it .soft{fill:#f1f3f5}.in-it:is([data-t^=sofa],[data-t=hjoernesofa],[data-t^=læne])>:first-child{fill:#b9c4cd}.in-it:is([data-t^=sofa],[data-t=hjoernesofa],[data-t^=læne]) .soft{fill:#d3dbe1}.in-it:is([data-t=sofabord],[data-t^=spisebord],[data-t=rundbord],[data-t=skrivebord],[data-t=natbord],[data-t=kommode],[data-t=skaenk],[data-t=tvbord],[data-t=reol])>:first-child{fill:#dcbf97}.in-it[data-t^=seng]>:first-child{fill:#dfe6ee}.in-it[data-t=plante]>:first-child{fill:#a9c9a0}`;
/** Miniaturer til oversigten over tegninger: de rigtige tegninger, lavet af modellen. */
const MINI = {
  ark: planSheetAf, facader: (m) => facadeProSVG(m, "south"), snit: (m) => { const s = sectionsOf(m)[0]; return detailSectionSVG(m, { title: "Snit A-A", axis: s.axis, frac: s.frac, detail: 0 }); },
  tag: (m) => { const r = roofReport(m, { north: northOf(m) }); return r && roofReportSVG(r, { title: "Tagplan" }); }, kloak: async (m) => (await import("./kloak.js")).kloakPlanSVG(m, {}),
  inst: async (m) => { const I = await import("./install.js"); return I.installSVG(m, I.elPlan(m), null, { lag: { el: true }, title: "El-plan" }); },
  ansoeg: async (m) => { const S = await (await import("./tegningssaet.js")).drawingSet(m, { images: false, kun: "ansoegning" }); return S.ark.find((a) => a.nr === "A-01")?.svg || S.ark[1]?.svg; },
  opslag: async (m) => { const V = await import("./vaegopslag.js"), R = FIN.roomsOf(m), r = R.find((q) => /bad|toilet/i.test(q.name)) || R.find((q) => /køkken/i.test(q.name)) || R[0]; return r && V.opslagSVG(m, r, "n"); },
  sider: (m) => facadeProSVG(m, "south"),
  vtyper: (m) => VR.typeArk(m, { bredde: 125 }),
  saet: async (m) => { const S = await (await import("./tegningssaet.js")).drawingSet(m, { images: false }), a = S?.ark || S; return a?.[0]?.svg; },
};
function planSheetAf(m) { return planSheet(m); }
const LINJE = {
  sider: () => "Alle sider i 2D, 1:50, med mål og koter", ark: () => "Rum, mål og titelfelt", opslag: () => "Hver væg set indefra", vtyper: (m) => { const O = VR.oversigt(m); return `${O.length} ${O.length === 1 ? "type" : "typer"}, lag for lag`; }, saet: () => "Samlet sæt i A3", snit: () => "Højder og opbygning", facader: () => "Syd, øst, nord og vest", tag: () => "Flader, kanter og spild", inst: () => "El, vand, varme og ventilation", ansoeg: () => "Tjekliste og de ark, kommunen skal have", kloak: (m) => (m.site?.kloak ? (m.site.kloak.forslag ? "Jarvis' forslag" : "Fra kommunen") : "Ikke lavet endnu"),
  forbedr: () => "Nye idéer til rummene, med før og efter", ing: () => "Spær, bjælker, fundament og bærende vægge", analyse: () => "Dagslys, sol, klima, fejl og varianter", skema: (m) => `${m.walls.length} vægge · ${m.walls.reduce((n, w) => n + (w.openings || []).length, 0)} døre og vinduer · ${(m.items || []).length} møbler`, rum: () => "Arealer, dagslys og tjek af døre", tilbyg: (m) => (m.annex ? `${dk1(m.annex.width / 1000)} × ${dk1(m.annex.depth / 1000)} m er tegnet` : "Byg til, og se pris og regler"), eksport: () => "PDF, CAD, Excel og sagsmappe",
};
function noegletal(m) {
  const ud = [], k = (n) => Math.round(n).toLocaleString("da-DK"), R = detectRooms(m), v = validateModel(m); const areal = R.reduce((n, r) => n + r.area, 0);
  ud.push({ navn: "Rum i alt", vaerdi: `${k(areal)} m²`, under: `${R.length} rum`, til: "rum" }); try { ud.push({ navn: "Materialer", vaerdi: `${k(takeoff(m, estimate(m)).total * 1.25 / 1000)}.000 kr`, under: "vejledende, inkl. moms", til: "eksport" }); } catch {}
  if (!OBJ.skjulteFaner(m).includes("forbedr")) try { const s = modernScore(m); ud.push({ frem: false, navn: "Moderne-tjek", vaerdi: `${s.score} af 100`, under: `${s.punkter.filter((p) => !p.ok).length} ting kan blive bedre`, til: "forbedr", status: s.score >= 70 ? "ok" : "" }); } catch {}
  const fejl = v.errors.length + v.warnings.length; ud.push({ frem: false, navn: "Tegningen", vaerdi: fejl ? `${fejl} at se på` : "I orden", under: m.site?.adresse ? m.site.adresse.split(",")[0] : "ingen adresse sat på", til: "eksport", status: fejl ? "warn" : "ok" }); return ud;
}
const closeMenu = () => { const d = document.querySelector(".cad-more"); if (d) d.open = false; };
const closeDl = () => { document.querySelectorAll(".cad-dl[open]").forEach((d) => (d.open = false)); };

// På brede skærme (iPad på langs, computer) står plan og 3D side om side og følger hinanden
/** 3D i hjørnet af Plan på telefon og iPad (hvor der ikke er plads til side om side). Fra 700 px er den slået til fra start. */
const pipOn = () => { const w = document.querySelector(".ws-host")?.clientWidth || 0; if (pane !== "plan" || w >= 1100 || !w) return false; try { const v = localStorage.getItem("jarvis_cad_pip"); return v ? v === "1" : w >= 700; } catch { return false; } };
function setPip(on) { try { localStorage.setItem("jarvis_cad_pip", on ? "1" : "0"); } catch {} setPane("plan"); }
const splitOn = () => (document.querySelector(".ws-host")?.clientWidth || 0) >= 1100 && pane === "plan" && !lsGetSplit();
const lsGetSplit = () => { try { return localStorage.getItem("jarvis_cad_split") === "0"; } catch { return false; } };
function toggleSplit() { try { localStorage.setItem("jarvis_cad_split", lsGetSplit() ? "1" : "0"); } catch {} setPane("plan"); }
let rejsNaeste = false;   // går man fra Plan til 3D, rejser huset sig op af planen
/** Billeder af huset fra bestemte vinkler, uden at skifte side. Er 3D ikke vist, tegnes det i baggrunden. visn: [{ az, el, zoom, tag, studio }] */
async function tagBilleder(visn, w, h) {
  const m = getModel(), s = document.querySelector('.cad-pane[data-p="3d"]'); if (!s || !m.walls?.length) return []; const skjult = s.hidden; if (skjult) { s.classList.add("tvis-bag"); s.hidden = false; }
  try { await draw3d(m); return view3d?.skud?.(visn, w, h) || []; } finally { s.classList.remove("tvis-bag"); s.hidden = pane !== "3d" && !(pane === "build" || splitOn() || pipOn()); }
}
function setPane(p, silent = false) {
  // Et rum inde i en bygning har hverken tag, facader eller kloak – de faner gemmes væk
  const gemt = OBJ.skjulteFaner(getModel()); if (gemt.includes(p)) p = modeOf(p)[3].find((q) => !gemt.includes(q)) || "plan";
  if (!silent && p !== pane && $("#cadMsg")) $("#cadMsg").textContent = "";   // beskeden hører til den flade, man kommer fra
  const fra = pane; pane = p; if (fra === "plan" && p === "3d" && !silent) rejsNaeste = true; const [mode, , , ps] = modeOf(p), app = document.querySelector(".cad-app"); lastPane[mode] = p;
  if (app) { app.dataset.mode = mode; app.dataset.pane = p; app.classList.toggle("has-sub", ps.length > 1); app.toggleAttribute("data-split", splitOn()); app.toggleAttribute("data-pip", pipOn()); app.classList.remove("asking"); }
  document.querySelectorAll(".ws-modes [data-mode]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === mode)));
  document.querySelectorAll(".cad-tabs [data-pane]").forEach((b) => { b.hidden = b.dataset.in !== mode || gemt.includes(b.dataset.pane); b.setAttribute("aria-selected", String(b.dataset.pane === p)); if (b.dataset.pane === p && ps.length > 1) b.scrollIntoView?.({ inline: "center", block: "nearest", behavior: silent ? "auto" : "smooth" }); });
  document.querySelectorAll(".cad-pane").forEach((s) => (s.hidden = s.dataset.p !== p && !((p === "build" || splitOn() || pipOn()) && s.dataset.p === "3d")));
  if (p === "plan") editor?.fit();
  if (!silent) renderPane(getModel());
  if (p === "3d" && !silent) hjaelp3d("drej");
}
/** Plantegningen som færdigt ark (hvidt papir med titelfelt). */
function renderArk(m) { const h = $("#cadArk"); if (!h) return; try { h.innerHTML = m.walls?.length ? planSheet(m) : `<div class="empty">Ingen vægge endnu.</div>`; } catch (e) { h.innerHTML = `<div class="empty">Arket kunne ikke tegnes: ${esc(e.message)}</div>`; } }
function renderTakeoff(m) {
  const host = $("#cadTake"); if (!host || !m.walls?.length) { if (host) host.innerHTML = ""; return; }
  const q = estimate(m), t = takeoff(m, q), kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
  const kpi = $("#cadExpKpi"), dk = (n) => String(n).replace(".", ",");
  if (kpi) kpi.innerHTML = `<div><span>Bebygget</span><b>${dk(q.footprintArea)} m²</b></div><div><span>Materialer inkl. moms</span><b>${kr(t.total * 1.25)}</b></div>${m.site?.grundPts?.length ? `<div${skelDistances(m)[0]?.d < 2500 ? ' class="warn"' : ""}><span>Mindste afstand til skel</span><b>${dk((skelDistances(m)[0].d / 1000).toFixed(1))} m</b></div>` : ""}`;
  host.innerHTML = `<div class="card"><div class="row"><h3 class="grow" style="margin:0">Materialer og pris</h3><button class="btn sub sm" id="takeCsv" type="button">⬇ CSV</button><button class="btn ghost sm" id="takeReset" type="button">Standardpriser</button></div>
    <p class="take-sum">I alt <b>${kr(t.total * 1.25)}</b> inkl. moms <span class="muted">· ${kr(t.total)} ekskl. · ${t.rows.length} poster</span></p><details class="take-d"${t.rows.length <= 8 ? " open" : ""}><summary>Vis alle poster og ret priser</summary><div class="cad-take cad-take-r"><table><thead><tr><th>Post</th><th class="n">Mængde</th><th class="n">Pris/enhed</th><th class="n">Beløb</th></tr></thead><tbody>
    ${t.rows.map((r) => `<tr><td class="tp">${esc(r.post)}</td><td class="n tq">${String(r.mængde).replace(".", ",")} ${r.enhed}</td><td class="n tpr"><input aria-label="Pris pr. ${esc(r.enhed)}" data-price="${r.key}" type="number" inputmode="decimal" step="1" value="${r.pris}"></td><td class="n ta">${kr(r.beløb)}</td></tr>`).join("")}
    </tbody><tfoot><tr><td colspan="3">Materialer ekskl. moms</td><td class="n"><b>${kr(t.total)}</b></td></tr><tr><td colspan="3">Inkl. moms</td><td class="n"><b>${kr(t.total * 1.25)}</b></td></tr></tfoot></table></div></details>
    <p class="muted" style="font-size:12px;margin:6px 0 0">Mængder beregnes ud fra tegningen og konstruktionen (inkl. 5–7 % spild). Priser er vejledende materialepriser – ret dem, så gemmes de på tegningen. Arbejdsløn er ikke med.</p></div>`;
  host.querySelectorAll("[data-price]").forEach((inp) => (inp.onchange = () => { setModel({ ...getModel(), prices: { ...(getModel().prices || {}), [inp.dataset.price]: +inp.value || 0 } }); renderTakeoff(getModel()); }));
  $("#takeReset").onclick = () => { const n = { ...getModel() }; delete n.prices; setModel(n); renderTakeoff(getModel()); };
  $("#takeCsv").onclick = () => download("materialer-og-pris.csv", [["Post", "Mængde", "Enhed", "Pris pr. enhed", "Beløb"], ...t.rows.map((r) => [r.post, String(r.mængde).replace(".", ","), r.enhed, r.pris, r.beløb]), ["I alt ekskl. moms", "", "", "", t.total]].map((r) => r.join(";")).join("\n"), "text/csv");
}
const saetCtx = { visPlan: (k) => { level = k; setPane("plan"); paintLevels(); editor?.load(levelView(getModel(), curLevel())); }, get: () => getModel(), setModel: (x) => setModel(x), toast, download, openViewer, shot: () => { const c = view3d?.renderer?.domElement; if (!c?.width) return null; const k = document.createElement("canvas"); k.width = c.width; k.height = c.height; k.getContext("2d").drawImage(c, 0, 0); return k.toDataURL("image/jpeg", 0.92); } };
/** Fotostudiet på den vinkel, 3D-visningen har lige nu. */
async function foto3d() {
  if (!view3d?.kamera) return; const egen = view3d.kamera(), [V, U] = await Promise.all([import("./foto-vis.js"), import("./arkitekt-ui.js")]), p = getModel().projekt || {};
  V.aabnFoto(getModel(), { billeder: [], egen, vejr: $("#v3dVejr")?.value === "sky" ? "sky" : U.fotoValg.vejr, kvalitet: U.fotoValg.kvalitet, navn: p.navn || p.adresse || "Hus" }, { toast, iSaet: U.laegFoto });
}
function renderAnsoegPane(m) { import("./ansoegning-ui.js").then((U) => U.renderAnsoeg($("#cadAnsoeg"), m, { ...saetCtx, setPane })).catch((e) => { const h = $("#cadAnsoeg"); if (h) h.innerHTML = `<div class="empty">Byggeansøgningen kunne ikke åbnes: ${esc(e.message)}</div>`; }); }
function renderSaetPane(m) { import("./arkitekt-ui.js").then((U) => U.renderSaet($("#cadSaet"), m, saetCtx)).catch((e) => { const h = $("#cadSaet"); if (h) h.innerHTML = `<div class="empty">Tegningssættet kunne ikke åbnes: ${esc(e.message)}</div>`; }); }
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-foto3d]")) foto3d().catch((err) => toast("⚠️ " + err.message)); });
function renderPane(m) {
  if (pane === "eksport") renderTakeoff(m);
  if (pane === "3d" || pane === "build" || splitOn() || pipOn()) { const rejs = rejsNaeste && pane === "3d"; rejsNaeste = false; if (rejs) view3d?.rejs?.(0); draw3d(m).then(() => rejs && view3d?.rejs?.()); }
  if (pane === "3d") return;
  if (pane === "docs0" || pane === "proj0") return nav?.renderOversigt(pane === "docs0" ? "docs" : "proj", $(pane === "docs0" ? "#cadDocs" : "#cadProj0"));
  if (pane === "ark") renderArk(m);
  else if (pane === "saet") renderSaetPane(m);
  else if (pane === "ansoeg") renderAnsoegPane(m);
  else if (pane === "snit") renderSection(m);
  else if (pane === "build") renderBuild(m);
  else if (pane === "facader") renderFacades(m);
  else if (pane === "forbedr") renderImprove(m);
  else if (pane === "indret") renderIndretPane(m);
  else if (pane === "skema") import("./skema-ui.js").then((U) => U.renderSkema($("#cadSkema"), levelView(getModel(), curLevel()), { print: (h) => { const w = window.open("", "_blank"); if (!w) return toast("Tillad pop op-vinduer for at udskrive"); w.document.write(`<!doctype html><title>Stykliste</title><style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;font-size:11pt}svg{width:100%;height:auto}table{border-collapse:collapse;width:100%;margin:0 0 6mm}th,td{border:1px solid #999;padding:1.5mm 2mm;text-align:left}button{display:none}figure{margin:0 0 6mm;break-inside:avoid}</style>${h}`); w.document.close(); setTimeout(() => w.print(), 400); }, openViewer, hele: getModel, priser: () => state.settings.cadKompPris || {}, gemPriser: (p) => { state.settings.cadKompPris = p; save("settings"); }, get: () => levelView(getModel(), curLevel()), apply: (n) => { const ok = editor.apply(n, true); refresh(true); return ok; }, toast, download, vis: visDel }));
  else if (pane === "sider") import("./alle-sider.js").then((U) => U.siderSide($("#cadSider"), getModel(), { openViewer, download, toast, ret: (n) => { if (editor && !curLevel()) editor.apply(n, true); else setModel(n); refresh(true); }, navn: (projectName(getModel()) || "tegning").replace(/[^\wæøåÆØÅ -]+/g, "").trim() || "tegning" }));
  else if (pane === "vtyper") import("./vaegtype-ui.js").then((U) => U.renderSide($("#cadVtyper"), levelView(getModel(), curLevel()), { apply: (n, msg) => { const ok = editor.apply(n, true); refresh(true); if (ok && msg) toast(msg); return ok; }, generate: aiReady() ? generate : null, toast, download, gemte: () => state.settings.cadVtyper || [], gem: (l) => { state.settings.cadVtyper = l; save("settings"); } }));
  else if (pane === "opslag") import("./skema-ui.js").then((U) => U.renderOpslag($("#cadOpslag"), levelView(getModel(), curLevel()), { openViewer, download, toast, print: (h) => { const w = window.open("", "_blank"); if (!w) return toast("Tillad pop op-vinduer for at udskrive"); w.document.write(`<!doctype html><title>Vægopslag</title><style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif}svg{width:100%;height:auto}</style>${h}`); w.document.close(); setTimeout(() => w.print(), 400); } }));
  else if (pane === "tilbyg") renderAnnex(m);
  else if (pane === "kloak") renderKloak(m);
  else if (pane === "analyse") import("./analyse-ui.js").then((U) => U.renderAnalyse($("#cadAnalyse"), saetCtx)).catch((e) => { const h = $("#cadAnalyse"); if (h) h.innerHTML = `<div class="empty">Analysen kunne ikke åbnes: ${esc(e.message)}</div>`; });
  else if (pane === "ing") import("./ingenioer-ui.js").then((U) => U.renderIngenioer($("#cadIng"), saetCtx)).catch((e) => { const h = $("#cadIng"); if (h) h.innerHTML = `<div class="empty">Beregningen kunne ikke åbnes: ${esc(e.message)}</div>`; });
  else if (pane === "tag") renderTag(m);
  else if (pane === "inst") renderInst(m);
  else if (pane === "rum") renderRooms(m);
}

// ---------------- Kloak: kloakplan 1:100, forslag eller kommunens tegning ----------------
let kloakRegn = "faskine", kloakDraen = false;
const klValg = (mm, ekstra = {}) => ({ ...(mm.site?.kloak?.valg || {}), regn: kloakRegn, draen: kloakDraen, ...ekstra });
/** Tagrapport: flader, hældning, kantlængder, spild og materialer – som en professionel tagmåling. */
function renderTag(m) {
  const host = $("#cadTag"); if (!host) return;
  const cv = coverOf(m), sten = /tegl|vinge/i.test(cv.navn || "") ? 14 : 10, dk1 = (v) => String(v).replace(".", ",");
  let r = null; try { r = roofReport(m, { north: northOf(m), stenPrM2: sten }); } catch (e) { console.warn("tagrapport:", e); }
  if (!r) { host.innerHTML = `<div class="empty">Tagrapporten kræver, at ydervæggene danner et lukket, retvinklet omrids.</div>`; return; }
  const d = state.settings.ejendom?.last, maalt = d?.tagMaal?.kilde === "Danmarks Højdemodel" && (d.adresse?.adresse || "").split(",")[0] === (m.site?.adresse || "").split(",")[0];
  const svg = roofReportSVG(r, { title: `Tagplan${m.site?.adresse ? " – " + m.site.adresse.split(",")[0] : ""}` });
  host.innerHTML = `<div class="kl-bar"><button class="btn sm" type="button" id="tgPrint">Udskriv tagrapport</button><button class="btn sub sm" type="button" id="tgSvg">Hent tagplan (SVG)</button><button class="btn sub sm" type="button" id="tgCsv">Hent mængder (CSV)</button></div>
    <p class="kl-note">${maalt ? "Tagform og hældning er målt i Danmarks Højdemodel (laserscanning)." : "Beregnet ud fra tegningens tag. Ret tagtype og hældning under Design, hvis det ikke passer."} Længder er målt langs taget (ikke vandret).</p>
    <div class="cad-kpi"><div><span>Tagflade</span><b>${dk1(r.areal)} m²</b></div><div><span>Flader</span><b>${r.flader.length}</b></div><div><span>Hældning</span><b>${r.hovedhaeldning}°</b></div><div><span>Foreslået spild</span><b>${r.spild_pct} %</b></div></div>
    <div class="kl-sheet">${svg}</div>
    <div class="cad-take tg-t"><table><thead><tr><th>Kant</th><th class="n">Længde</th></tr></thead><tbody>${Object.values(r.kanter).map((k) => `<tr><td>${esc(k.navn)} <small class="muted">(${k.antal} stk.)</small></td><td class="n">${dk1(k.m)} m</td></tr>`).join("")}</tbody></table></div>
    <div class="cad-take tg-t"><table><thead><tr><th>Flade</th><th class="n">Areal</th><th class="n">Hældning</th></tr></thead><tbody>${r.flader.map((f) => `<tr><td>${f.nr} <small class="muted">mod ${f.retning}</small></td><td class="n">${dk1(f.areal)} m²</td><td class="n">${f.haeldning}°</td></tr>`).join("")}</tbody></table></div>
    <div class="cad-take tg-t"><table><thead><tr><th>Med spild</th><th class="n">Tagareal</th></tr></thead><tbody>${r.spildtabel.map((x) => `<tr><td>${x.pct} %${x.pct === [0, 5, 10, 12, 15, 20].reduce((b2, p) => (Math.abs(p - r.spild_pct) < Math.abs(b2 - r.spild_pct) ? p : b2), 0) ? " <small class=\"muted\">(foreslået)</small>" : ""}</td><td class="n">${dk1(x.areal)} m²</td></tr>`).join("")}</tbody></table></div>
    <div class="cad-take tg-t"><table><thead><tr><th>Materiale (${esc(cv.navn || "tag")})</th><th class="n">Mængde</th></tr></thead><tbody>${r.materialer.map((x) => `<tr><td>${esc(x.post)}</td><td class="n">${x.maengde.toLocaleString("da-DK")} ${x.enhed}</td></tr>`).join("")}</tbody></table></div>`;
  const tables = () => [...host.querySelectorAll(".cad-take")].map((t) => t.outerHTML).join("");
  $("#tgSvg").onclick = () => download("tagplan.svg", svg, "image/svg+xml");
  $("#tgCsv").onclick = () => download("tagrapport.csv", [["Post", "Mængde", "Enhed"], ["Tagflade", r.areal, "m2"], ...Object.values(r.kanter).map((k) => [k.navn, k.m, "m"]), ...r.materialer.map((x) => [x.post, x.maengde, x.enhed])].map((row) => row.join(";")).join("\n"), "text/csv");
  $("#tgPrint").onclick = () => { const w = window.open("", "_blank"); if (!w) return toast("Tillad pop op"); w.document.write(`<!doctype html><title>Tagrapport</title><style>@page{size:A4;margin:12mm}body{font:12px system-ui,sans-serif;margin:0}svg{width:100%;max-height:150mm}table{width:100%;border-collapse:collapse;margin:8px 0}th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}.n{text-align:right}h1{font-size:18px}</style><h1>Tagrapport${m.site?.adresse ? " – " + esc(m.site.adresse) : ""}</h1><p>Tagflade ${dk1(r.areal)} m² · ${r.flader.length} flader · hældning ${r.hovedhaeldning}° · foreslået spild ${r.spild_pct} %</p>${svg}${tables()}`); w.document.close(); setTimeout(() => w.print(), 300); };
}
/** Installationer: el, vand, varme og ventilation – ét fag ad gangen. Vejledende projektforslag. */
let instEtage = 0, instFag = "el", instVarme = "", retTil = false, retValgt = "", retNy = "", retZoom = 1;
// Fortryd for rettelser i installationer og kloak: hvad der lå på tegningen før (højst 30 trin)
const retFoer = []; let retSted = null, retNavn = "";
// Fortryd gælder kun den samme tegning med de samme vægge
const retHus = (mm) => JSON.stringify([mm.site?.adresse, mm.walls?.map((w) => [w.x1, w.y1, w.x2, w.y2]), mm.floors]);
const retKan = () => { const h = retHus(getModel()); while (retFoer.length && retFoer.at(-1).hus !== h) retFoer.pop(); return retFoer.length > 0; };
function retGem(ny) { const mm = getModel(); if (ny === mm) return false; retKan(); retFoer.push({ hus: retHus(mm), inst: mm.inst, kloak: mm.site?.kloak }); if (retFoer.length > 30) retFoer.shift(); setModel(ny); return true; }
function retFortryd() { if (!retKan()) return; const f = retFoer.pop(); if (!f) return; const mm = getModel(); setModel({ ...mm, inst: f.inst, ...(mm.site || f.kloak ? { site: { ...(mm.site || {}), kloak: f.kloak } } : {}) }); retValgt = ""; retNy = ""; }
/** Linjen med rette-knapper. o: { navn, nye: [[type, navn]], valgt: { navn, slet, ls } | null, rettet, ny } */
function retLinje(o) {
  if (retNavn !== o.navn) { retNavn = o.navn; retNy = ""; retSted = null; if (!o.valgt) retValgt = ""; }
  const kn = (k, t, x = "", kl = "sub") => `<button class="btn ${kl} sm" type="button" data-ret="${k}"${x}>${t}</button>`;
  if (!retTil) return `<div class="kl-bar in-ret">${kn("til", `Ret ${o.navn} selv`, "", "")}${o.rettet ? `<span class="muted in-antal">${o.rettet} ${o.rettet === 1 ? "rettelse" : "rettelser"}</span>` : ""}</div>`;
  const v = o.valgt, hint = retNy === "flyt" ? "Tryk der, hvor den skal stå." : retNy ? "Tryk på planen, hvor den skal sidde. Du kan sætte flere i træk." : v ? "Træk i ringen for at flytte den – eller brug knapperne under planen." : "Tryk på et symbol for at vælge det, eller vælg + for at sætte et nyt ind.";
  return `<div class="kl-bar in-ret">${kn("til", "Færdig", ' aria-pressed="true"', "")}${kn("fortryd", "Fortryd", retKan() ? "" : " disabled")}${kn("zoom", retZoom > 1 ? `Zoom ${String(retZoom).replace(".", ",")}×` : "Zoom ind")}${o.rettet ? kn("nulstil", "Tilbage til Jarvis' forslag", "", "ghost") : ""}</div>
    <div class="kl-bar in-ret">${o.nye.map(([k, n]) => kn(`ny:${k}`, `+ ${n}`, ` aria-pressed="${retNy === k}"`)).join("")}</div>
    <p class="kl-note in-hint" id="inHint">${hint}</p>`;
}
/** Faglig kontrol (med kilder) og det, Jarvis har lært af et rigtigt projekt. f = el | vent | kloak */
function fagBoks(F, f, tjek, m) {
  if (!["el", "vent", "kloak"].includes(f)) return ""; const p = m.meta?.fag, L = F.profilTekst(p, f), gemt = state.settings.fagprofil, NAVN = { el: "el-plan", vent: "ventilationsplan", kloak: "kloakplan" }[f], fejl = (tjek || []).filter((t) => t.ok === false).length;
  return `${tjek?.length ? `<details class="card fag-tjek"${fejl ? " open" : ""}><summary><b>Faglig kontrol</b><span class="${fejl ? "daarlig" : "god"}">${fejl ? `${fejl} ${fejl === 1 ? "ting" : "ting"} skal rettes` : `${tjek.filter((t) => t.ok).length} af ${tjek.length} i orden`}</span></summary><ul>${tjek.map((t) => `<li data-ok="${t.ok}"><b>${t.ok === null ? "?" : t.ok ? "✓" : "✕"} ${esc(t.krav)}</b><span>${esc(t.tekst)}</span><small>${t.kilde.url ? `<a href="${esc(t.kilde.url)}" target="_blank" rel="noopener">${esc(t.kilde.navn)}</a>` : esc(t.kilde.navn)}</small></li>`).join("")}</ul></details>` : ""}
    <div class="card fag-laer"><b>${L.length ? `Tegner efter: ${esc(p.laert?.[f]?.navn || p.navn)}` : "Lær af et rigtigt projekt"}</b>${L.length ? `<ul>${[...L, ...(p.laert?.[f]?.punkter || [])].map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : `<p>Giv Jarvis en ${NAVN} fra et rigtigt hus (PDF eller billede). Så tegner han efter samme højder, antal og mængder, men aldrig under lovens krav.</p>`}
      <div class="kl-bar"><label class="btn sub sm">${L.length ? "Lær af et andet projekt" : `Vælg ${NAVN}`}<input type="file" accept="application/pdf,image/*" hidden data-fag-fil></label>${!L.length && gemt?.[f] ? `<button class="btn sub sm" type="button" data-fag="brug">Brug det, du lærte sidst</button>` : ""}${L.length ? `<button class="btn ghost sm" type="button" data-fag="glem">Glem det igen</button>` : ""}</div><p class="muted" data-fag-msg role="status"></p></div>`;
}
/** Kobl boksen: læs projektet, og tegn igen. Kun rettelser fra skærmen gemmes – intet andet fra tegningen. */
function fagKobl(host, F, f, K, tegn) {
  const saet = (p) => { const mm = getModel(), meta = { ...(mm.meta || {}) }; if (p) meta.fag = p; else delete meta.fag; setModel(K.kloakIgen({ ...mm, meta })); tegn(); }, msg = (t) => { const e = host.querySelector("[data-fag-msg]"); if (e) e.textContent = t; };
  host.querySelectorAll("[data-fag]").forEach((b) => (b.onclick = () => { const p = getModel().meta?.fag; if (b.dataset.fag === "brug") { const g = state.settings.fagprofil; saet({ ...(p || {}), navn: g.navn, [f]: g[f], laert: { ...(p?.laert || {}), [f]: g.laert?.[f] } }); } else { const q = { ...p, laert: { ...(p?.laert || {}) } }; delete q[f]; delete q.laert[f]; saet(["el", "vent", "kloak"].some((x) => q[x]) ? q : null); } }));
  const fil = host.querySelector("[data-fag-fil]"); if (fil) fil.onchange = async () => {
    const file = fil.files?.[0]; fil.value = ""; if (!file) return; if (!aiReady()) return toast("Jarvis' AI er ikke klar. Vælg Server under Indstillinger."); msg("Læser projektet …");
    try {
      const D = await import("./drawing-import.js"), sider = (await D.fileToPages(file)).slice(0, 6); let ny = null, sidst = "";
      for (const [i, s] of sider.entries()) { msg(`Læser side ${i + 1} af ${sider.length} …`); const url = typeof s === "string" ? s : s.url, raw = await generate([{ role: "system", content: F.LAER_PROMPT }, { role: "user", content: [{ type: "text", text: `Aflæs arket. Jeg leder efter: ${{ el: "el-plan", vent: "ventilation", kloak: "kloak" }[f]}.` }, { type: "image_url", image_url: { url } }] }], { temperature: 0, max_tokens: 1800 }); let j = null; try { j = JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0] || "null"); } catch { /* prøv næste side */ } const q = F.rensProfil(j); if (q?.fag === f) { ny = q; break; } if (q) sidst = q.fag; }
      if (!ny) return msg(sidst ? `Det ligner en ${{ el: "el-plan", vent: "ventilationsplan", kloak: "kloakplan" }[sidst]}. Åbn den fane, og prøv igen der.` : "Jeg kunne ikke læse mål eller antal på tegningen. Prøv en skarpere PDF.");
      state.settings.fagprofil = F.flet(state.settings.fagprofil, ny); save("settings"); saet(F.flet(getModel().meta?.fag, ny)); toast("Jarvis har lært af projektet");
    } catch (e) { msg(`Det gik ikke: ${e.message}`); } };
}
/** Det valgte symbol: navn, luft, flyt og fjern. Ligger lige under planen og bliver synlig, mens man ruller. */
function retValgtLinje(v) {
  if (!retTil || !v) return ""; const kn = (k, t, x = "") => `<button class="btn sub sm" type="button" data-ret="${k}"${x}>${t}</button>`;
  return `<div class="kl-bar in-ret in-valgt"><b>${esc(v.navn)}</b>${v.ls != null ? `${kn("ls:-1", "−", ' aria-label="Mindre luft"')}<span>${v.ls} l/s</span>${kn("ls:1", "+", ' aria-label="Mere luft"')}` : ""}${kn("flyt", "Flyt", ` aria-pressed="${retNy === "flyt"}"`)}${v.slet ? kn("slet", "Fjern") : ""}</div>`;
}
/** Kobl rette-knapperne og tegningen sammen. ret(h) → ny model (eller en tekst, der forklarer, hvorfor det ikke går) */
function retKobl(host, boks, R, tegn, ret, o = {}) {
  const gem = (h, ny) => { const n = ret(h); if (typeof n === "string") return toast(n); if (!retGem(n)) return toast("Det kan ikke lade sig gøre her"); if (!ny) retNy = ""; if (h.type === "slet" || h.type === "nulstil") retValgt = ""; tegn(); };
  host.querySelectorAll("[data-ret]").forEach((b) => (b.onclick = () => { const k = b.dataset.ret;
    if (k === "til") { retTil = !retTil; retValgt = ""; retNy = ""; retZoom = 1; retSted = null; } else if (k === "fortryd") retFortryd(); else if (k === "zoom") { retZoom = retZoom >= 3 ? 1 : retZoom >= 2 ? 3 : 2; retSted = null; }
    else if (k === "nulstil") return gem({ type: "nulstil" }); else if (k === "slet") return gem({ type: "slet", id: retValgt }); else if (k === "flyt") retNy = retNy === "flyt" ? "" : "flyt"; else if (k.startsWith("ls:")) return gem({ type: "ls", id: retValgt, v: (o.ls || 0) + +k.slice(3) }); else { const t = k.slice(3); retNy = retNy === t ? "" : t; } tegn(); }));
  const svg = retTil && boks?.querySelector("svg"); if (!svg) return;
  if (retZoom > 1) { svg.style.width = `${retZoom * 100}%`; svg.style.maxWidth = "none"; svg.style.maxHeight = "none"; }
  if (retSted) { boks.scrollLeft = retSted[0]; boks.scrollTop = retSted[1]; } boks.onscroll = () => { retSted = [boks.scrollLeft, boks.scrollTop]; };
  R.bindRet(svg, { valgt: retValgt, ny: retNy, vaelg: (id) => { retValgt = id; retNy = ""; tegn(); }, flyt: (id, x, y) => gem({ type: "flyt", id, x, y }), saet: (x, y) => gem({ type: "ny", punkt: { type: retNy, x, y } }, true) });
}
function renderInst(m0) {
  const host = $("#cadInst"); if (!host) return;
  Promise.all([import("./install.js"), import("./vvs.js"), import("./inst-grund.js"), import("./inst-beregn.js"), import("./levels.js"), import("./inst-ret.js"), import("./kloak.js"), import("./fag.js")]).then(([I, VV, G, BR, LV, R, K, F]) => {
    // Etagen over stuen tegnes på sin egen plan. Teknikken står i stuen, så rør og kanaler udgår fra samme sted på planen (stigstreng).
    const etager = floorsOf(m0); if (instEtage >= etager) instEtage = 0; const oppe = instEtage > 0; let m = m0;
    if (oppe) { try { m = { ...VV.instEtagen(m0, instEtage), meta: m0.meta, site: m0.site }; } catch { instEtage = 0; } }
    const etageBar = etager > 1 ? `<div class="kl-bar"><div class="seg" role="tablist" aria-label="Etage">${Array.from({ length: etager }, (_, k) => `<button type="button" data-ie="${k}" aria-selected="${instEtage === k}">${LV.levelName(k)}</button>`).join("")}</div></div>` : "";
    if (!G.rumAf(m).length) { host.innerHTML = `<div class="empty">Tegn rum med navne først – så foreslår Jarvis el, vand, varme og ventilation.</div>`; return; }
    const year = F.husAar(m), d1 = (x) => String(x).replace(".", ","), adr = m.site?.adresse ? " – " + m.site.adresse.split(",")[0] : "", tb = (h, rows) => `<div class="cad-take tg-t"><table><thead><tr>${h.map((c, i) => `<th${i ? ' class="n"' : ""}>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    let svg = "", kpi = [], note = "", tabeller = "", ekstra = "", raad = [], retBar = "", styk = null, adv = [], valgt = null, tjek = null; const uden = (L, f) => L.find((p) => p.id === retValgt) && f(L.find((p) => p.id === retValgt));
    const raadKort = (fag) => raad.filter((a) => fag.includes(a.fag)).map((a) => `<div class="card in-raad"><span>Anbefalet · ${esc(a.fag)}</span><b>${esc(a.valg)}</b><p>${esc(a.hvorfor)}</p>${a.alternativ ? `<p class="muted">Alternativ: ${esc(a.alternativ)}</p>` : ""}</div>`).join("");
    if (instFag === "el") {
      const el = I.elPlan(m); tjek = el.tjek; svg = I.installSVG(m, el, null, { lag: { el: true }, title: `El-plan${adr}` });
      const B = BR.elBelastning(el), tavle = BR.tavleSVG(el, B); raad = BR.anbefalinger(m, { belastning: B });
      kpi = [["Stikkontakter", el.total.udtag], ["Lampeudtag", el.total.lamper], ["Grupper i tavlen", el.total.grupper], ["Hovedsikring", `3 × ${B.hovedsikring} A`]];
      const sl = BR.elStykliste(el, B);
      const EN = { stik: "Stik", bordstik: "Dobbelt stik", fast: "Fast tilslutning", lampe: "Lampe", spot: "Spot", afbryder: "Afbryder", kors: "Korrespondance", roeg: "Røgalarm", data: "Data", udelampe: "Udelampe", udestik: "Udestik", tavle: "Eltavle" };
      valgt = uden(el.punkter, (p) => ({ navn: `${p.navn || EN[p.type] || p.type}${p.rum ? ` · ${p.rum}` : ""}`, slet: p.type !== "tavle" })); retBar = retLinje({ navn: "el-planen", nye: I.EL_NYE, valgt, rettet: el.rettet });
      ekstra = raadKort(["El"]) + `<h3 class="in-h">Tavleskema</h3><button type="button" class="kl-sheet kl-stor" data-stor="tavle" aria-label="Åbn tavleskemaet i fuld skærm">${tavle}</button><p class="muted" style="font-size:12px">Tilsluttet ${d1(B.tilsluttet_kW)} kW · forventet samtidig ${d1(B.samtidig_kW)} kW · ca. ${d1(B.ampere)} A pr. fase. ${esc(B.note)}</p>`;
      note = "Stik står på de frie vægge, afbryderne ved dørene og dobbelte stik over køkkenbordet. El skal udføres af en autoriseret elinstallatør.";
      styk = sl;
      tabeller = tb(["Rum", "Udtag (krav)", "Lamper", "Afbrydere"], el.rum.map((r) => [`${esc(r.navn)} <small class="muted">${d1(r.areal)} m²${r.faste.length ? " · " + esc(r.faste.join(", ")) : ""}</small>`, `${r.udtag} (${r.krav})`, r.lamper, r.afbrydere]))
        + tb([`Gruppe i eltavlen (${esc(el.tavle?.rum || "")})`, "Automat", "Kabel", "Fase"], [...B.grupper.map((g) => [`${g.nr}. ${esc(g.navn)}${g.art !== "fast" && g.rum.length ? ` <small class="muted">${esc([...new Set(g.rum)].join(", "))}</small>` : ""}`, g.automat, g.kabel, g.fase]), ["Fejlstrømsafbryder (HPFI type A, 30 mA)", `${el.total.hpfi} stk.`, "", ""]])
        + `<ul class="kl-liste">${el.noter.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
    } else if (instFag === "vand" || instFag === "varme") {
      const V = VV.vvsPlan(m, { year, varme: instVarme || undefined }); if (!V) { host.innerHTML = `<div class="empty">Der er ingen rum at lægge vand og varme i.</div>`; return; }
      svg = VV.vvsSVG(m, V, { lag: { [instFag]: true }, title: `${instFag === "vand" ? "Vand" : "Varme"}${adr}` }); const vt = BR.ventetid(V); raad = BR.anbefalinger(m, { VT: V.varme.VT, V, vente: vt }); styk = BR.vvsStykliste(V);
      if (instFag === "vand") { kpi = [["Tapsteder", V.vand.tapsteder.length], ["Koldt vand", d1(V.vand.sum.kv) + " l/s"], ["Varmt vand", d1(V.vand.sum.vv) + " l/s"], ["Rør i alt", "ca. " + Math.round(V.vand.m.kv + V.vand.m.vv) + " m"]]; note = `Hvert tapsted får sin egen ledning fra fordelerrøret i ${esc(V.teknik.rum.toLowerCase())}. Vandinstallationer skal udføres af en autoriseret VVS-installatør.`;
        const tr2 = BR.vandTryk(V); valgt = retValgt === "tek" ? { navn: "Teknik (måler, fordelerrør, varmt vand)", slet: false } : uden(V.vand.tapsteder, (q) => ({ navn: `T${q.nr} ${q.navn} · ${q.rum}`, slet: true })); retBar = retLinje({ navn: "vandplanen", nye: VV.VAND_NYE, valgt, rettet: V.rettet.vand });
        ekstra = raadKort(["Vand"]) + `<h3 class="in-h">Rør, hastighed og trykfald</h3>` + tb(["Tapsted", "Rør", "Længde", "Hastighed", "Trykfald"], tr2.rows.map((r) => [`T${r.nr} ${esc(r.navn)} <small class="muted">${esc(r.rum)}</small>`, r.dim, `${d1(r.m)} m`, `${d1(r.v)} m/s`, `${d1(r.kPa)} kPa`])) + `<p class="muted" style="font-size:12px">${esc(tr2.note)}</p>`; tabeller = tb(["Tapsted", "Koldt l/s", "Varmt l/s", "Ventetid", "Afløb"], V.vand.tapsteder.map((q) => { const v = vt.find((x) => x.navn === q.navn && x.rum === q.rum); return [`${esc(q.navn)} <small class="muted">${esc(q.rum)}${q.forslag ? " · foreslået" : ""}</small>`, d1(q.kv), q.vv ? d1(q.vv) : "–", v ? `${v.ok ? "" : "⚠️ "}${d1(v.sek)} s` : "–", q.afl ? "Ø" + q.afl : "–"]; })) + `<ul class="kl-liste">${V.noter.slice(0, 2).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`; }
      else { kpi = [["Varme", V.varme.system === "gulv" ? "Gulvvarme" : "Radiatorer"], ["Varmekilde", esc(V.varme.kilde)], ["Varmebehov", "ca. " + d1(Math.round(V.varme.total_W / 100) / 10) + " kW"], [V.varme.system === "gulv" ? "Slange" : "Rør", "ca. " + Math.round(V.varme.m) + " m"]]; note = V.varme.beregnet ? "Varmetabet er regnet rum for rum ud fra husets vægge, vinduer, gulv, loft og ventilation ved −12 °C ude." : "Varmebehovet er et skøn ud fra byggeåret."; ekstra = raadKort(["Varmekilde", "Varmeafgivelse"]); adv = V.varme.advarsler;
        valgt = uden(V.varme.punkter, (p) => ({ navn: p.type === "fordeler" ? "Varmefordeler" : `${p.type === "kreds" ? "Gulvvarme" : `Radiator ${p.W} W`} · ${p.rum}`, slet: p.type !== "fordeler" })); retBar = retLinje({ navn: "varmeplanen", nye: VV.VARME_NYE, valgt, rettet: V.rettet.varme });
        tabeller = `<div class="kl-bar"><div class="seg">${[["", "Som huset er"], ["gulv", "Gulvvarme"], ["radiator", "Radiatorer"]].map(([k, n]) => `<button type="button" data-vs="${k}" aria-selected="${instVarme === k}">${n}</button>`).join("")}</div></div>` + tb(["Rum", "Areal", "Varmetab", "W/m²", V.varme.system === "gulv" ? "Kredse" : "Radiatorer"], [...V.varme.rum.map((r) => [esc(r.navn), d1(r.areal) + " m²", r.W + " W", r.wm2, r.afgivere]), ["<b>I alt</b>", "", `<b>${V.varme.total_W} W</b>`, V.varme.wm2, ""]]) + `<ul class="kl-liste">${V.noter.slice(2).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`; }
    } else {
      const v = I.ventPlan(m, { year }); tjek = v.tjek; svg = I.installSVG(m, null, v, { lag: { vent: true }, title: `Ventilation${adr}` });
      kpi = [["Luftmængde", d1(v.krav_ls) + " l/s"], ["Pr. time", v.m3h + " m³"], ["Udsugning", v.punkter.filter((p) => p.type === "udsug").length + " steder"], ["Kanaler", "ca. " + v.kanal_m + " m"]]; note = "Ventilationen dimensioneres endeligt af montøren."; raad = BR.anbefalinger(m, {}); const vtr = BR.ventTryk(v); adv = v.advarsler; valgt = retValgt === "agg" ? { navn: `Aggregat · ${v.aggregat?.rum || ""}`, slet: false } : uden(v.punkter, (p) => ({ navn: `${p.type === "udsug" ? "Udsugning" : "Indblæsning"} · ${p.navn}`, slet: true, ls: p.ls })); retBar = retLinje({ navn: "ventilationen", nye: I.VENT_NYE, valgt, rettet: v.rettet });
      ekstra = raadKort(["Ventilation"]) + (vtr ? tb(["Tryktab i kanalerne", "Pa"], [...(vtr.indbl ? [[`Indblæsning, længste vej (${esc(vtr.indbl.til)})`, vtr.indbl.Pa]] : []), ...(vtr.udsug ? [[`Udsugning, længste vej (${esc(vtr.udsug.til)})`, vtr.udsug.Pa]] : [])]) + `<p class="muted" style="font-size:12px">${esc(vtr.note)}</p>` : "");
      tabeller = tb(["Ventilation", "Luft"], [[`<b>${esc(v.system)}</b><br><small class="muted">${esc(v.begrundelse)}</small>`, `${d1(v.krav_ls)} l/s`], [`Grundluftskifte (0,3 l/s pr. m² · ${d1(v.areal)} m²)`, `${d1(v.grund_ls)} l/s`], ...v.punkter.map((p) => [`${p.nr} ${p.type === "udsug" ? "Udsugning" : "Indblæsning"} – ${esc(p.navn)}`, `${p.ls} l/s`])]) + (Object.keys(v.kanalliste || {}).length ? tb(["Kanaler (spirorør)", "Længde"], [...Object.entries(v.kanalliste).map(([d, l]) => [`Ø${d}`, `${d1(l)} m`]), ["Lyddæmpere ved aggregatet", `${v.type === "balanceret" ? 4 : 2} stk.`]]) + `<ul class="kl-liste"><li>Kanalerne føres på loftet og isoleres. Dimensionerne holder lufthastigheden under ca. 3 m/s i hovedkanaler og 2,5 m/s i stikkanaler, så anlægget er stille.</li><li>Frisk luft: mindst 10 l/s i soveværelset og 6 l/s i hvert værelse.</li><li>Emhætten får sin egen kanal til det fri og kobles ikke på anlægget.</li></ul>` : "");
    }
    host.innerHTML = `${etageBar}<div class="kl-bar"><div class="seg" role="tablist">${[["el", "El"], ["vand", "Vand"], ["varme", "Varme"], ["vent", "Ventilation"]].map(([k, n]) => `<button type="button" data-il="${k}" aria-selected="${instFag === k}">${n}</button>`).join("")}</div><button class="btn sm" type="button" id="inPrint">Udskriv</button><button class="btn sub sm" type="button" id="inSvg">Hent plan (SVG)</button><button class="btn sub sm" type="button" id="inKloak">Afløb og kloak</button></div>
      <p class="kl-note">Vejledende <b>forslag</b>. ${note}</p>
      <div class="cad-kpi">${kpi.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("")}</div>
      ${adv.map((t) => `<p class="kl-note warn">${esc(t)}</p>`).join("")}${retBar}<${retTil ? "div" : "button type=\"button\""} class="kl-sheet ${retTil ? "in-retter" : "kl-stor"}" data-stor="plan" id="inPlan" aria-label="${retTil ? "Planen – tryk på et symbol for at rette det" : "Åbn tegningen i fuld skærm"}">${svg}</${retTil ? "div" : "button"}>${retValgtLinje(valgt)}${fagBoks(F, instFag, tjek, m0)}${ekstra}${tabeller}${styk ? `<h3 class="in-h">Stykliste med overslag</h3>` + tb(["Post", "Mængde", "Kr./enhed", "Beløb"], [...styk.rows.map((r) => [esc(r.post), `${r.mængde} ${r.enhed}`, kr(r.pris), kr(r.beløb)]), ["<b>I alt ekskl. moms</b>", "", "", `<b>${kr(styk.total)}</b>`]]) + `<p class="muted" style="font-size:12px">Overslag med materialer og montage ud fra erfaringstal. Få altid tilbud fra en autoriseret installatør.</p>` : ""}`;
    fagKobl(host, F, instFag, K, () => renderInst(getModel()));
    host.querySelectorAll("[data-ie]").forEach((b) => (b.onclick = () => { instEtage = +b.dataset.ie; retValgt = ""; retNy = ""; renderInst(getModel()); }));
    host.querySelectorAll("[data-il]").forEach((b) => (b.onclick = () => { instFag = b.dataset.il; retValgt = ""; retNy = ""; renderInst(getModel()); }));
    host.querySelectorAll("[data-vs]").forEach((b) => (b.onclick = () => { instVarme = b.dataset.vs; renderInst(getModel()); }));
    // Ret selv: vælg, træk, fjern og sæt nyt ind. Et flyttet afløb flytter også med på kloakplanen.
    retKobl(host, $("#inPlan"), R, () => renderInst(getModel()), (h) => {
      const q = h.type === "ny" ? h.punkt : h.type === "flyt" ? h : null, art = h.type === "ny" ? h.punkt.type : String(h.id || "").replace(/-.*/, ""), ude = /^(ude|uk|x$)/.test(art); if (q && !ude && !G.rumAf(m).some((r) => G.iRum(r, q.x, q.y, 350))) return "Tryk inde i et rum";
      const n = R.instRet(getModel(), instFag, h, instEtage); return instFag === "vand" ? K.kloakIgen(n) : n; }, { ls: valgt?.ls });
    host.querySelectorAll(".kl-stor").forEach((b) => (b.onclick = () => openViewer(b.querySelector("svg").outerHTML, b.dataset.stor === "tavle" ? "Tavleskema" : "Installationer")));
    $("#inKloak").onclick = () => setPane("kloak");
    $("#inSvg").onclick = () => download(`${instFag}-plan.svg`, svg, "image/svg+xml");
    $("#inPrint").onclick = () => { const w = window.open("", "_blank"); if (!w) return toast("Tillad pop op"); w.document.write(`<!doctype html><title>Installationer</title><style>@page{size:A4;margin:12mm}body{font:12px system-ui,sans-serif;margin:0}svg{width:100%;max-height:170mm}table{width:100%;border-collapse:collapse;margin:8px 0}th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}.n{text-align:right}</style>${svg}${[...host.querySelectorAll(".cad-take")].map((t) => t.outerHTML).join("")}`); w.document.close(); setTimeout(() => w.print(), 300); };
  }).catch((e) => { host.innerHTML = `<div class="empty">Installationerne kunne ikke beregnes: ${esc(e.message)}</div>`; });
}

function renderKloak(m) {
  const host = $("#cadKloak"); if (!host) return;
  Promise.all([import("./kloak.js"), import("./inst-beregn.js"), import("./inst-ret.js"), import("./inst-grund.js"), import("./fag.js")]).then(([K, BR, R, G, F]) => {
    if (m.site?.kloak?.valg) { kloakRegn = m.site.kloak.valg.regn; kloakDraen = !!m.site.kloak.valg.draen; }
    const kl = m.site?.kloak, q = kl ? K.sewerQuantities(kl) : null; let profil = "", detaljer = ""; try { profil = kl ? BR.profilSVG(kl) : ""; detaljer = kl ? BR.kloakDetaljerSVG(kl) : ""; } catch { /* aflæst kloak uden koter */ }
    const ret = retTil && !!kl?.forslag, brN = kl?.broende.find((b) => (retValgt === "rb" ? b.type === "rensebroend" : retValgt === "sk" ? b.nr === "S1" : b.tid && retValgt === `t:${b.tid}`)), saN = kl?.sanitet?.find((q) => retValgt === `s:${q.id}`);
    const valgt = retValgt === "faskine" && kl?.faskine ? { navn: "Faskine", slet: true } : brN ? { navn: `${brN.nr} ${K.WELLS[brN.type]}`, slet: !!brN.tid } : saN ? { navn: `${saN.navn} · ${saN.rum}`, slet: true } : null;
    host.innerHTML = `<div class="kl-bar"><div class="seg" role="tablist"><button type="button" data-klr="faskine" aria-selected="${kloakRegn === "faskine"}">Regnvand i faskine</button><button type="button" data-klr="vej" aria-selected="${kloakRegn === "vej"}">Regnvand til vejen</button></div>
        <button class="btn sub sm" type="button" id="klDraen" aria-pressed="${!!(kl?.draen ?? kloakDraen)}">${(kl?.draen ?? kloakDraen) ? "✓ Omfangsdræn" : "+ Omfangsdræn"}</button>
        <button class="btn sm" type="button" id="klNew">${kl ? "Lav nyt kloakforslag" : "Lav kloakforslag"}</button><button class="btn sub sm" type="button" id="klSvg">Hent kloakplan (SVG)</button>${kl ? `<button class="btn sub sm" type="button" id="klDel">Fjern kloak</button>` : ""}</div>
      ${kl?.forslag ? `<p class="kl-note">Dette er et <b>forslag</b> ud fra husets afløb (toilet, vaske, bruser, gulvafløb), tagnedløb og grunden – ikke kommunens registrerede kloak. Hent kommunens kloaktegning under Ejendomsmappe → Tegninger fra arkivet, så erstattes forslaget.</p>` : kl ? `<p class="kl-note ok">✓ Kloakken er aflæst fra kommunens kloaktegning.</p>` : ""}
      ${(kl?.advarsler || []).map((a) => `<p class="kl-note warn">${esc(a)}</p>`).join("")}
      ${kl?.koter ? `<div class="cad-kpi"><div><span>Afløb i huset</span><b>${kl.sanitet?.length || 0} stk.</b></div><div><span>Skelbrønd, bund</span><b>${String(kl.broende.find((b) => b.type === "skelbroend")?.bk ?? "–").replace(".", ",").replace("-", "−")} m</b></div><div><span>Tagflade</span><b>${kl.tag_m2} m²</b></div><div><span>Faskine</span><b>${kl.faskine ? String(kl.faskine.vol).replace(".", ",") + " m³" : "til vej"}</b></div></div>` : ""}
      ${kl?.forslag ? retLinje({ navn: "kloakken", nye: K.KLOAK_NYE, valgt, rettet: K.kloakRettet(m) }) : ""}<${ret ? "div" : "button type=\"button\""} class="kl-sheet ${ret ? "in-retter" : "kl-stor"}" id="klStor" aria-label="${ret ? "Kloakplanen – tryk på et symbol for at rette det" : "Åbn kloakplanen i fuld skærm"}">${K.kloakPlanSVG(m, { project: m.site?.adresse || m.program?.navn || "" })}</${ret ? "div" : "button"}>${ret ? retValgtLinje(valgt) : ""}${kl?.forslag ? fagBoks(F, "kloak", kl.tjek, m) : ""}
      ${detaljer ? `<h3 class="in-h">Normaldetaljer</h3><button type="button" class="kl-sheet kl-stor" id="klDet" aria-label="Åbn detaljerne i fuld skærm">${detaljer}</button>` : ""}
      ${profil ? `<h3 class="in-h">Længdeprofil af hovedledningen</h3><button type="button" class="kl-sheet kl-stor" id="klProfil" aria-label="Åbn længdeprofilet i fuld skærm">${profil}</button>` : ""}
      ${kl?.koter ? `<p class="muted" style="font-size:12px">Koterne er målt fra gulvet i stuen (±0,00). Faskinen er sat til at rumme 30 mm regn fra taget – den endelige størrelse kræver en nedsivningstest. Forsyningen oplyser stikkets kote.</p>` : ""}
      ${q ? `<div class="cad-take"><table><thead><tr><th>Post</th><th class="n">Mængde</th><th class="n">Pris (vejl.)</th></tr></thead><tbody>${q.rows.map((r) => `<tr><td>${esc(r.post)}</td><td class="n">${String(r.mængde).replace(".", ",")} ${r.enhed}</td><td class="n">${kr(r.beløb)}</td></tr>`).join("")}<tr><td><b>I alt ekskl. moms</b></td><td></td><td class="n"><b>${kr(q.total)}</b></td></tr></tbody></table></div><p class="muted" style="font-size:12px">Inkl. gravearbejde og retablering, vejledende. Kloakarbejde skal udføres af autoriseret kloakmester og anmeldes til kommunen.</p>` : ""}`;
    fagKobl(host, F, "kloak", K, () => renderKloak(getModel()));
    host.querySelectorAll("[data-klr]").forEach((b) => (b.onclick = () => { kloakRegn = b.dataset.klr; const mm = getModel(); setModel({ ...mm, site: { ...(mm.site || {}), kloak: K.sewerProposal(mm, klValg(mm)) } }); renderKloak(getModel()); }));
    $("#klNew").onclick = () => { const mm = getModel(); retGem({ ...mm, site: { ...(mm.site || {}), kloak: K.sewerProposal(mm, klValg(mm, { faskinePos: null, rbPos: null, skPos: null, tag: null })) } }); renderKloak(getModel()); toast("Kloakforslag lavet"); };
    $("#klSvg").onclick = () => download("kloakplan.svg", K.kloakPlanSVG(getModel()), "image/svg+xml");
    $("#klDraen").onclick = () => { kloakDraen = !(getModel().site?.kloak?.draen ?? kloakDraen); const mm = getModel(); setModel({ ...mm, site: { ...(mm.site || {}), kloak: K.sewerProposal(mm, klValg(mm)) } }); renderKloak(getModel()); toast(kloakDraen ? "Omfangsdræn lagt ind" : "Omfangsdræn fjernet"); };
    if (kl?.forslag) retKobl(host, $("#klStor"), R, () => renderKloak(getModel()), (h) => { const mm = getModel(); if (h.type === "slet" && h.id.startsWith("t:") && kl.broende.filter((b) => b.type === "tagbroend").length < 2) return "Der skal være mindst én tagbrønd"; const q = h.type === "ny" ? h.punkt : h; if ((h.type === "ny" && q.type !== "tag") || (h.type === "flyt" && h.id.startsWith("s:"))) if (!G.rumAf(mm).some((r) => G.iRum(r, q.x, q.y, 350))) return "Tryk inde i et rum"; return K.kloakRet(mm, h); });
    if (!ret) $("#klStor").onclick = () => openViewer(K.kloakPlanSVG(getModel()), "Kloakplan"); if ($("#klProfil")) $("#klProfil").onclick = () => openViewer(profil, "Længdeprofil"); if ($("#klDet")) $("#klDet").onclick = () => openViewer(detaljer, "Normaldetaljer");
    const del = $("#klDel"); if (del) del.onclick = () => { const mm = getModel(), site = { ...(mm.site || {}) }; delete site.kloak; setModel({ ...mm, site }); renderKloak(getModel()); };
  });
}

// ---------------- Tilbygning og opførelse ----------------
const SIDE_NAME = { S: "Syd", N: "Nord", E: "Øst", W: "Vest" };
const AX_PRESETS = [
  { navn: "Soveværelse 12 m²", w: 4, d: 3, roof: "flat", pitch: 2 }, { navn: "Bad 7,5 m²", w: 3, d: 2.5, roof: "flat", pitch: 2 },
  { navn: "Udestue 12 m²", w: 4, d: 3, roof: "mono", pitch: 10 }, { navn: "Køkken-alrum 30 m²", w: 6, d: 5, roof: "gable", pitch: 25 },
  { navn: "Stue 35 m²", w: 7, d: 5, roof: "gable", pitch: 25 },
];
function renderAnnex(m) {
  const host = $("#cadAnnex"); if (!host) return;
  const a = m.annex, o = { side: "S", width: 4000, depth: 3500, offset: 0.5, roof: "flat", pitch: 15, windows: 0, gardenDoor: false, opening: 1200, ...(a ? { side: a.side, width: a.width, depth: a.depth, roof: a.roof.type, pitch: a.roof.pitch, offset: a.offset ?? 0.5, windows: a.windows || 0, gardenDoor: !!a.gardenDoor, opening: a.opening || 1200 } : {}) };
  const opt = (v, l, cur) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${l}</option>`;
  const site = m.site || {}, br = site.byggeret || {};
  let body = "";
  if (a) {
    const am = annexModel(m), q = estimate(am), t = takeoff(am, q), g = buildGuide(t, m.annexWork || {});
    const area = Math.round((a.width * a.depth) / 1e5) / 10, done = m.annexDone || {};
    const brTxt = br.rest_m2 != null ? (area <= br.rest_m2 ? `<span class="badge ok">✓ ${dk1(area)} m² er inden for den ledige byggeret (${br.rest_m2} m²)</span>` : `<span class="badge bad">✕ ${dk1(area)} m² overskrider den ledige byggeret (${br.rest_m2} m²) – kræver dispensation</span>`) : "";
    const checks = annexChecks(m, { baseArea: footArea(m) });
    const ICON = { ok: "✓", bad: "✕", warn: "!", info: "i" };
    body = `<div class="ax-acts"><button class="btn sub sm" type="button" data-axgo="plan">📐 Plan</button><button class="btn sub sm" type="button" data-axgo="3d">◳ 3D</button><button class="btn sub sm" type="button" data-axgo="snit">✂ Snit C-C</button><button class="btn sub sm" type="button" data-axgo="holo">◈ Hologram</button></div>
      <div class="card ax-rules"><div class="row"><h3 class="grow" style="margin:0">Regler og krav</h3><span class="muted" style="font-size:12px">${checks.filter((c) => c.level === "ok").length}/${checks.filter((c) => c.level !== "info").length} opfyldt</span></div>
        <ul class="ax-checks">${checks.map((c) => `<li class="${c.level}"><b class="ax-ic">${ICON[c.level]}</b><div><b>${esc(c.title)}</b><span>${esc(c.text)}</span></div></li>`).join("")}</ul>
        <p class="muted" style="font-size:11.5px;margin:6px 0 0">Vejledende tjek efter BR18 og lokalplanen – kommunen afgør sagen.</p></div>
      <div class="cad-kpi"><div><span>Tilbygning</span><b>${dk1(a.width / 1000)} × ${dk1(a.depth / 1000)} m</b></div><div><span>Areal</span><b>${dk1(area)} m²</b></div>
        <div><span>Byggetid</span><b>${g.dage} arbejdsdage</b></div><div><span>Pris inkl. moms</span><b>${kr(g.inklMoms)}</b></div></div>
      ${brTxt ? `<p style="margin:8px 0">${brTxt}</p>` : ""}
      <div class="card"><div class="row"><h3 class="grow" style="margin:0">Økonomi</h3><button class="btn sub sm" id="axCsv" type="button">⬇ Plan (CSV)</button><button class="btn sub sm" id="axPrint" type="button">Print</button></div>
        <div class="grid2 ax-form" style="margin:8px 0"><label>Timepris (kr ekskl. moms) <input id="axRate" type="number" value="${g.timepris}" ></label><label>Håndværkere <input id="axMen" type="number" min="1" max="8" value="${g.mand}"></label></div>
        <div class="cad-take ax-eco"><table><tbody>
          <tr><td>Materialer (${t.rows.length} poster)</td><td class="n">${kr(g.materialer)}</td></tr>
          <tr><td>Arbejde (${g.timer} timer)</td><td class="n">${kr(g.arbejde)}</td></tr>
          <tr><td>Ekskl. moms</td><td class="n"><b>${kr(g.total)}</b></td></tr><tr><td>Inkl. moms</td><td class="n"><b>${kr(g.inklMoms)}</b></td></tr>
          <tr><td class="muted">Til sammenligning: 25.000 kr/m² (nøgletal)</td><td class="n muted">${kr(area * 25000)}</td></tr>
        </tbody></table></div>
        <p class="muted" style="font-size:12px;margin:6px 0 0">Uden el/VVS-materialer, statiker, arkitekt og uforudsete udgifter (læg 10–15 % til). Arbejdstimer er erfaringstal – få altid 2–3 tilbud.</p></div>
      <div class="card"><h3 style="margin-top:0">Opførelse – trin for trin</h3>
        ${g.phases.map((p, i) => `<details class="ax-phase"${i < 2 ? " open" : ""}><summary><b>${i + 1}. ${esc(p.navn)}</b> <span class="muted">· ${p.timer} t · ${p.dage} d${p.materialepris ? " · " + kr(p.materialepris) : ""}</span></summary>
          ${p.materialer.length ? `<ul class="ax-mat">${p.materialer.map((r) => `<li>${esc(r.post)}: <b>${String(r.mængde).replace(".", ",")} ${r.enhed}</b></li>`).join("")}</ul>` : ""}
          ${p.tjek.map((c, j) => `<label class="ax-chk"><input type="checkbox" data-chk="${p.key}:${j}"${done[p.key + ":" + j] ? " checked" : ""}> ${esc(c)}</label>`).join("")}</details>`).join("")}
      </div>`;
  }
  host.innerHTML = `<div class="card"><h3 style="margin-top:0">${a ? "Ret tilbygningen" : "Byg til"}</h3>
      <p class="muted" style="font-size:12.5px;margin-top:0">Vælg facade og mål. Nye vægge tegnes røde (som på myndighedstegninger), der laves en åbning ind til huset, vinduer efter 10 %-reglen og et separat tag. Bagefter får du materialer, pris og en opførelsesplan.</p>
      <div class="ax-presets" role="group" aria-label="Typiske tilbygninger">${AX_PRESETS.map((p, i) => `<button type="button" class="chip" data-axp="${i}">${p.navn}</button>`).join("")}</div>
      <div class="ax-layout"><div class="ax-prev" id="axPrev" aria-label="Forhåndsvisning"></div><div class="grid2 ax-form">
        <label>Facade<select id="axSide">${["S", "N", "E", "W"].map((k) => opt(k, SIDE_NAME[k], o.side)).join("")}</select></label>
        <label>Tag<select id="axRoof">${opt("flat", "Fladt tag (tagpap)", o.roof)}${opt("mono", "Ensidigt", o.roof)}${opt("gable", "Saddeltag", o.roof)}</select></label>
        <label>Bredde langs facaden (m)<input id="axW" type="text" inputmode="decimal" value="${dk1(o.width / 1000)}"></label>
        <label>Dybde ud fra huset (m)<input id="axD" type="text" inputmode="decimal" value="${dk1(o.depth / 1000)}"></label>
        <label>Placering langs facaden<input id="axOff" type="range" min="0" max="100" value="${Math.round(o.offset * 100)}"></label>
        <label>Taghældning (°)<input id="axPitch" type="number" value="${o.pitch}"></label>
        <label>Vinduer i facaden<select id="axWin">${opt(0, "Automatisk (10 %-reglen)", o.windows)}${opt(1, "1 vindue", o.windows)}${opt(2, "2 vinduer", o.windows)}${opt(3, "3 vinduer", o.windows)}</select></label>
        <label>Gennembrud ind til huset (m)<input id="axOpen" type="text" inputmode="decimal" value="${dk1(o.opening / 1000)}"></label>
        <label class="ax-chk2"><input id="axDoor" type="checkbox"${o.gardenDoor ? " checked" : ""}> Terrassedør i gavlen</label>
      </div></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" id="axGo" type="button">${a ? "Opdatér tilbygning" : "Tegn tilbygning"}</button>${a ? `<button class="btn ghost sm" id="axDel" type="button">Fjern tilbygning</button>` : ""}</div>
      <div id="axNote" class="muted" style="font-size:12.5px;margin-top:6px"></div></div>${body}`;
  const make = () => {
    try {
      const off = +$("#axOff").value / 100;
      const r = addExtension(getModel(), { ...opts(), offset: off });
      r.model.annex.offset = off; setModel(r.model); refresh(); renderAnnex(getModel());
      $("#axNote").textContent = r.notes.join(" "); toast("Tilbygning tegnet – se den i Plan og 3D");
    } catch (e) { toast("⚠️ " + e.message); }
  };
  $("#axGo").onclick = make;
  // Forhåndsvisning mens du retter – tegningen ændres først, når du trykker
  const opts = () => ({ side: $("#axSide").value, width: +String($("#axW").value).replace(",", ".") * 1000, depth: +String($("#axD").value).replace(",", ".") * 1000, offset: +$("#axOff").value / 100, roof: $("#axRoof").value, pitch: +$("#axPitch").value || 15, windows: +$("#axWin").value || 0, gardenDoor: $("#axDoor").checked, opening: Math.max(700, Math.min(4000, (+String($("#axOpen").value).replace(",", ".") || 1.2) * 1000)) });
  const prev = () => { try { const r = addExtension(getModel(), opts()); $("#axPrev").innerHTML = thumbSVG(r.model, 150) + `<small>${dk1(r.model.annex.width / 1000)} × ${dk1(r.model.annex.depth / 1000)} m · ${dk1((r.model.annex.width * r.model.annex.depth) / 1e6)} m²</small>`; } catch (e) { $("#axPrev").innerHTML = `<small class="muted">${esc(e.message)}</small>`; } };
  host.querySelectorAll(".ax-form input, .ax-form select").forEach((el) => el.addEventListener("input", prev));
  host.querySelectorAll("[data-axp]").forEach((b) => (b.onclick = () => { const p = AX_PRESETS[+b.dataset.axp]; $("#axW").value = p.w; $("#axD").value = p.d; $("#axRoof").value = p.roof; $("#axPitch").value = p.pitch; prev(); make(); }));
  prev();
  host.querySelectorAll("[data-axgo]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.axgo;
    if (k === "holo") return import("./holo-cad.js").then((Hc) => Hc.openHologram({ model: getModel(), onChange: (x) => { setModel(x); refresh(); }, aiEdit: aiEditModel }));
    if (k === "snit") { secView = 2; setPane("snit"); document.querySelectorAll("[data-secv]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.secv === "2"))); renderSection(getModel()); return; }
    setPane(k);
  }));
  if (a) {
    $("#axDel").onclick = () => { setModel(removeExtension(getModel())); refresh(); renderAnnex(getModel()); toast("Tilbygning fjernet"); };
    const work = () => { setModel({ ...getModel(), annexWork: { timepris: +$("#axRate").value || 480, mand: Math.max(1, +$("#axMen").value || 2) } }); renderAnnex(getModel()); };
    $("#axRate").onchange = work; $("#axMen").onchange = work;
    host.querySelectorAll("[data-chk]").forEach((c) => (c.onchange = () => setModel({ ...getModel(), annexDone: { ...(getModel().annexDone || {}), [c.dataset.chk]: c.checked } })));
    const am = annexModel(m), t = takeoff(am, estimate(am)), g = buildGuide(t, m.annexWork || {});
    $("#axCsv").onclick = () => download("tilbygning-opfoerelse.csv", [["Fase", "Post", "Mængde", "Enhed", "Timer", "Beløb"], ...g.phases.flatMap((p) => [[p.navn, "Arbejde", "", "", p.timer, p.arbejde], ...p.materialer.map((r) => [p.navn, r.post, String(r.mængde).replace(".", ","), r.enhed, "", r.beløb])]), ["I alt ekskl. moms", "", "", "", g.timer, g.total]].map((r) => r.join(";")).join("\n"), "text/csv");
    $("#axPrint").onclick = () => printSheet(`<div style="font:13px system-ui;max-width:180mm"><h2>Tilbygning ${dk1(m.annex.width / 1000)} × ${dk1(m.annex.depth / 1000)} m${m.site?.adresse ? " – " + esc(m.site.adresse) : ""}</h2><p>Pris ekskl. moms ${kr(g.total)} · inkl. moms ${kr(g.inklMoms)} · ${g.timer} timer · ${g.dage} arbejdsdage</p>${g.phases.map((p, i) => `<h3>${i + 1}. ${esc(p.navn)} (${p.timer} t)</h3><ul>${p.materialer.map((r) => `<li>${esc(r.post)}: ${String(r.mængde).replace(".", ",")} ${r.enhed}</li>`).join("")}${p.tjek.map((c) => `<li>☐ ${esc(c)}</li>`).join("")}</ul>`).join("")}</div>`, "Opførelsesplan");
  }
}
const dk1 = (n) => (Math.round(n * 10) / 10).toString().replace(".", ",");

// ---------------- Konstruktion: opbygning, isolering og U-værdier ----------------
const PART_NAME = { ext: "Ydervæg", roof: "Tag og loft", floor: "Gulv (terrændæk)", int: "Indervæg" };
function renderBuild(m) {
  const host = $("#cadBuild"); if (!host) return;
  const sum = buildSummary(m.build, m);
  const dk = (v, d = 0) => Number(v).toFixed(d).replace(".", ",");
  let hl = null; try { hl = m.walls?.length ? heatLoss(m) : null; } catch {}
  const top = hl ? `<div class="card cad-heat"><div class="row"><h3 class="grow" style="margin:0">Varmetab gennem klimaskærmen</h3><span class="badge">${dk(hl.H, 0)} W/K</span></div>
      <div class="cad-kpi" style="margin:8px 0"><div><span>Varmebehov (transmission)</span><b>${hl.kwh.toLocaleString("da-DK")} kWh/år</b></div><div><span>Pr. m²</span><b>${hl.pr_m2} kWh</b></div><div><span>Ca. pris (1 kr/kWh)</span><b>${hl.kr.toLocaleString("da-DK")} kr/år</b></div></div>
      <div class="cad-heatbars">${hl.parts.filter((p) => p.H > 0).sort((a, b) => b.H - a.H).map((p) => `<div class="hb"><span class="hb-n">${p.navn}</span><span class="hb-bar"><i style="width:${Math.max(2, p.andel * 100).toFixed(1)}%"></i></span><span class="hb-v">${Math.round(p.andel * 100)} %</span></div>`).join("")}</div>
      <p class="muted cad-note" style="margin-top:6px">Groft efter DS 418 med 2.906 graddage. Vinduer regnet med U 0,9 og døre 1,2. Ventilation, solvarme og varmt brugsvand er ikke med. Prøv at ændre isoleringen herunder – tallet følger med.</p></div>` : "";
  // Design-delen bliver stående mellem ændringer – ellers mister siden sin plads og hopper til toppen
  if (!host.querySelector("#cadDesign")) host.innerHTML = `<div id="cadDesign"></div><div id="cadTech"></div>`;
  const design = host.querySelector("#cadDesign");
  host.querySelector("#cadTech").innerHTML = `<details class="ds-sec ds-tech" open><summary>Opbygning lag for lag, U-værdier og varmetab</summary><div class="ds-body">` + top + `<div class="cad-buildgrid">` + sum.map((x) => {
    const main = x.layers.find((l) => l.ins);
    return `<div class="card cad-build" data-part="${x.part}">
      <div class="row"><b class="grow">${PART_NAME[x.part]}</b>${x.krav ? `<span class="badge ${x.ok ? "ok" : "bad"}">U ${dk(x.U, 3)} ${x.ok ? "≤" : ">"} ${dk(x.krav, 2)}</span>` : `<span class="badge">U ${dk(x.U, 2)}</span>`}</div>
      <select data-c="${x.part}" aria-label="Opbygning">${Object.entries(CONSTRUCTIONS[x.part]).map(([k, c]) => `<option value="${k}" ${m.build?.[x.part] === k ? "selected" : ""}>${c.navn}</option>`).join("")}</select>
      ${main ? `<label class="cad-ins">Isolering <b>${main.d} mm</b><input type="range" data-ins="${x.part}" min="${x.part === "int" ? 45 : 50}" max="${x.part === "roof" ? 600 : x.part === "int" ? 145 : 450}" step="5" value="${main.d}"></label>` : ""}
      <div class="cad-layers">${x.layers.map((l) => `<div class="cad-layer k-${l.kind}"><span class="sw"></span><span class="grow">${esc(l.navn)}</span><span class="mm">${l.d < 1 ? "–" : dk(l.d)} mm</span></div>`).join("")}
        <div class="cad-layer tot"><span class="sw"></span><span class="grow">I alt</span><span class="mm">${dk(x.tykkelse)} mm</span></div></div>
    </div>`;
  }).join("") + `</div><p class="muted cad-note">U-værdier regnes efter DS/EN ISO 6946 (forenklet; træandel vægtet, lag uden for ventileret hulrum tæller ikke). Krav: BR18 bilag 2, tabel 1 (mindstekrav for nybyggeri). Energirammen kræver typisk bedre værdier. Ydervæggenes tykkelse i planen følger opbygningen.</p></div></details>`;
  if (renderBuild.ui?.host === design) renderBuild.ui.sync();
  else if (!design.dataset.loading) { design.dataset.loading = "1"; import("./design-ui.js").then((DU) => { if (design.isConnected) renderBuild.ui = DU.mountDesign(design, { get: getModel, set: setModel, after: () => refresh(), preview: (m2) => draw3d(m2, true) }); }).catch(() => { delete design.dataset.loading; }); }
  const apply = (b) => { setModel(applyBuild(getModel(), b)); refresh(); };
  host.querySelectorAll("[data-c]").forEach((sel) => (sel.onchange = () => { const ins = { ...(getModel().build?.ins || {}) }; delete ins[sel.dataset.c]; apply({ [sel.dataset.c]: sel.value, ins }); }));
  host.querySelectorAll("[data-ins]").forEach((r) => {
    r.oninput = () => { r.closest("label").querySelector("b").textContent = r.value + " mm"; };
    r.onchange = () => apply({ ins: { ...(getModel().build?.ins || {}), [r.dataset.ins]: +r.value } });
  });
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
  heightKpi("cadFacKpi", m, "fac");
  const host = $("#cadFacades"); if (!host) return;
  if (!m.walls?.length) { host.innerHTML = `<div class="muted">Ingen vægge endnu.</div>`; return; }
  const NAME = { south: "Facade mod syd", east: "Facade mod øst", north: "Facade mod nord", west: "Facade mod vest" };
  try { host.classList.toggle("one", facView !== "all"); host.innerHTML = (facView === "all" ? ["south", "east", "north", "west"] : [facView]).map((s) => `<div class="cad-sheet cad-fac" data-side="${s}" data-title="${NAME[s]}">${facadeProSVG(m, s)}</div>`).join(""); }
  catch { host.innerHTML = `<div class="muted">Facader kunne ikke tegnes for denne model.</div>`; }
}

let secAxis = null; // null = auto (vinkelret på rygningen)
function sectionSVG(s) {
  const pad = 560, W = s.width + pad * 2, Hh = s.top + pad * 2;
  const X = (u) => u + pad, Y = (z) => s.top - z + pad;
  const poly = s.outline.map(([u, z]) => `${X(u).toFixed(0)},${Y(z).toFixed(0)}`).join(" ");
  const walls = s.cuts.map((c) => {
    const x0 = X(c.u - c.th / 2), w = c.th, body = `<rect x="${x0.toFixed(0)}" y="${Y(c.height).toFixed(0)}" width="${w}" height="${c.height - (c.z0 || 0)}" fill="#243" stroke="#123" stroke-width="30"/>`;
    const gap = c.gap ? `<rect x="${x0.toFixed(0)}" y="${Y(c.gap.sill + c.gap.h).toFixed(0)}" width="${w}" height="${c.gap.h}" fill="#fff" stroke="${c.gap.type === "door" ? "#b8962e" : "#0a6f93"}" stroke-width="35"/>` : "";
    return body + gap;
  }).join("");
  const slab = `<rect x="${X(0).toFixed(0)}" y="${Y(0).toFixed(0)}" width="${s.width}" height="150" fill="#555"/>`;
  const hLine = s.top > s.eave ? `<line x1="${X(0)}" y1="${Y(s.eave)}" x2="${X(s.width)}" y2="${Y(s.eave)}" stroke="#aaa" stroke-width="25" stroke-dasharray="120 80"/>` : "";
  const dim = `<text x="${X(s.width / 2).toFixed(0)}" y="${Y(s.eave / 2).toFixed(0)}" font-size="260" fill="#456" text-anchor="middle">${(s.eave / 1000).toFixed(2)} m</text>`;
  return `<svg viewBox="0 0 ${W.toFixed(0)} ${Hh.toFixed(0)}" style="width:100%;background:#fff;border-radius:8px;border:1px solid var(--line)">
    <polygon points="${poly}" fill="#eef3f7" stroke="#123" stroke-width="55"/>${hLine}${walls}${slab}${dim}${dimSVG(X, Y, s.width, s.top)}</svg>`;
}
let secView = 0, secTimer = null, notFac = null, notSec = null;
/** Snit A-A (på tværs af rygningen) og B-B (på langs). Gemmes på modellen, så snitlinjerne kan vises i planen. */
function sectionsOf(m) {
  if (Array.isArray(m.sections) && m.sections.length === 2) return m.sections;
  return vaelgSnit(m);
}
/** Snit C-C gennem tilbygningen (vinkelret på facaden, midt gennem den). */
function annexSection(m) {
  const a = m.annex; if (!a) return null;
  const b = bounds(m), vert = a.side === "E" || a.side === "W";
  return vert ? { axis: "y", frac: ((a.y0 + a.y1) / 2 - b.minY) / Math.max(1, b.d), annex: true } : { axis: "x", frac: ((a.x0 + a.x1) / 2 - b.minX) / Math.max(1, b.w), annex: true };
}
const planSections = (m) => { const c = annexSection(m); return c ? [...sectionsOf(m), c] : sectionsOf(m); };
const secArk = () => (secView >= 3 ? `s:d${secView - 2}` : `s:${secView === 2 && !getModel().annex ? "A" : "ABC"[secView]}`);
const currentSectionSVG = (m) => {
  const v = secView === 2 && !m.annex ? 0 : secView, c = annexSection(m);
  if (v === 2) return detailSectionSVG(m, { title: "Snit C-C", axis: c.axis, frac: c.frac });
  const sec = sectionsOf(m)[v >= 3 ? 0 : v];
  return detailSectionSVG(m, { title: v === 1 ? "Snit B-B" : "Snit A-A", axis: sec.axis, frac: sec.frac, detail: v >= 3 ? v - 2 : 0 });
};
const planSheet = (m) => sheetSVG(m, { title: m.program?.navn || "Plantegning", project: state.settings.company?.navn || "Jarvis-projekt", sections: planSections(m) });
function printSheet(svg, title) {
  const w = window.open("", "_blank"); if (!w) return toast("Tillad pop op");
  w.document.write(`<!doctype html><title>${esc(title)}</title><style>@page{size:A3 landscape;margin:8mm}body{margin:0}svg{max-width:100%;max-height:270mm;height:auto;display:block;margin:auto}.pg{page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto}</style>${svg}`);
  w.document.close(); setTimeout(() => w.print(), 300);
}
// Nøgletal over snit og facader, så de vigtigste mål kan læses på en telefon uden at zoome ind på arket
export function heightFacts(m) {
  const q = estimate(m), b = bounds(m); let top = 0;
  try { for (const v of mesh3d(m).vertices) if (v[2] > top) top = v[2]; top += roofThickness(m).v; } catch {}
  const flat = !m.roof || m.roof.type === "flat";
  return { floors: q.floors, vaeg: Math.round(q.wallHeight * 1000) || m.wallHeight || 0, kip: Math.round(top), pitch: flat ? 0 : m.roof.pitch || 0, dybde: Math.round(Math.min(b.w, b.d)), laengde: Math.round(Math.max(b.w, b.d)),
    vinduer: q.windows, glas: q.windowArea, glasPct: q.floorArea ? Math.round((q.windowArea / q.floorArea) * 1000) / 10 : 0 };
}
function heightKpi(id, m, which) {
  const el = $("#" + id); if (!el) return; if (!m.walls?.length) { el.innerHTML = ""; return; }
  const f = heightFacts(m), mm = (v) => (v / 1000).toFixed(2).replace(".", ",") + " m", dk = (v) => String(v).replace(".", ",");
  el.innerHTML = which === "snit"
    ? `<div><span>${f.floors > 1 ? f.floors + " etager · facade" : "Væghøjde"}</span><b>${mm(f.vaeg)}</b></div><div><span>Kiphøjde</span><b>${mm(f.kip)}</b></div><div><span>Taghældning</span><b>${f.pitch ? f.pitch + "°" : "Fladt"}</b></div><div><span>Husdybde</span><b>${mm(f.dybde)}</b></div>`
    : `<div><span>Vinduer</span><b>${f.vinduer} stk.</b></div><div><span>Glasareal</span><b>${dk(f.glas)} m²</b></div><div${f.glasPct < 10 ? ' class="warn"' : ""} title="Tommelfingerregel: glasareal på mindst 10 % af gulvarealet giver godt dagslys"><span>Glas ift. gulv</span><b>${dk(f.glasPct)} %</b></div><div><span>Kiphøjde</span><b>${mm(f.kip)}</b></div>`;
}
function renderSection(m) {
  heightKpi("cadSecKpi", m, "snit");
  const host = $("#cadSection"); if (!host) return;
  if (!m.walls?.length) { host.innerHTML = `<div class="muted">Tegn mindst fire ydervægge for at få et snit.</div>`; return; }
  const cb = document.querySelector('[data-secv="2"]'); if (cb) { cb.hidden = !m.annex; if (!m.annex && secView === 2) { secView = 0; document.querySelectorAll("[data-secv]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.secv === "0"))); } }
  try { host.innerHTML = currentSectionSVG(m); }
  catch (e) { try { host.innerHTML = sectionSVG(section(m, secAxis)); } catch { host.innerHTML = `<div class="muted">Snit kunne ikke tegnes for denne model.</div>`; } }
}

/** Rumliste + plantegning med møbler for tegninger lavet ud fra rum (planmotoren). */
function roomsTable(m) {
  let rooms = []; try { rooms = detectRooms(m); } catch {}
  if (!rooms.length) return `<div class="card"><p class="muted" style="margin:0">Ingen lukkede rum endnu – tegn ydervægge og indervægge under Plan.</p></div>`;
  // Vinduer der grænser op til rummet (dagslys: glas ≥ 10 % af gulvarealet i opholdsrum, BR18 § 379)
  const wins = [];
  for (const w of m.walls) { let g; try { g = wallGeom(w); } catch { continue; } for (const o of w.openings || []) if (o.type !== "door") wins.push({ x: w.x1 + g.ux * o.pos, y: w.y1 + g.uy * o.pos, a: (o.width * o.height) / 1e6 * 0.75 }); }
  const OPH = /stue|køkken|koekken|alrum|værelse|vaerelse|sove|kontor|spise|ophold/i, tot = rooms.reduce((s, r) => s + r.area, 0);
  let nOph = 0, nBad = 0;
  const rowsH = rooms.map((r, i) => {
    const b = r.bbox, glas = wins.filter((w) => w.x >= b.x0 - 450 && w.x <= b.x1 + 450 && w.y >= b.y0 - 450 && w.y <= b.y1 + 450).reduce((s, w) => s + w.a, 0);
    const need = OPH.test(r.name) ? r.area * 0.1 : 0, ok = !need || glas >= need; if (need) nOph++; if (!ok) nBad++;
    const mangler = ok ? "" : String(Math.max(0.1, Math.round((need - glas) * 10) / 10)).replace(".", ",");
    return `<tr><td><input class="rm-name" data-room="${i}" value="${esc(r.name)}" aria-label="Rummets navn"></td><td class="n">${String(r.area).replace(".", ",")} m²</td><td class="n">${glas ? String(Math.round(glas * 10) / 10).replace(".", ",") + " m²" : "–"}</td><td class="n">${need ? (ok ? '<span class="ok">✓</span>' : '<span class="bad" title="Under 10 % af gulvarealet">✕ <small>+' + mangler + ' m²</small></span>') : ""}</td></tr>`;
  }).join("");
  const dkn = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
  return `<div class="cad-kpi"><div><span>Rum</span><b>${rooms.length}</b></div><div><span>Nettoareal</span><b>${dkn(tot)} m²</b></div><div><span>Opholdsrum</span><b>${nOph}</b></div><div${nBad ? ' class="warn"' : ""} title="Opholdsrum hvor glasarealet er under 10 % af gulvarealet"><span>Mangler dagslys</span><b>${nBad ? nBad + " rum" : "Ingen"}</b></div></div>
  <div class="card"><div class="row"><h3 class="grow" style="margin:0">Rum i tegningen</h3><span class="muted" style="font-size:12.5px">${rooms.length} rum · ${String(Math.round(tot * 10) / 10).replace(".", ",")} m² netto</span></div>
    <div class="cad-take"><table class="rm-tab"><thead><tr><th>Rum</th><th class="n">Areal</th><th class="n">Glas</th><th class="n">Lys</th></tr></thead><tbody>${rowsH}</tbody></table></div>
    <p class="muted cad-note" style="margin-top:6px">Rummene findes ud fra væggene og opdateres, når du flytter dem. Ret navnet direkte her. "Lys" tjekker dagslys: glasareal mindst 10 % af gulvarealet i opholdsrum.</p></div>`;
}
// Dørtjek: alle døre på en liste med de rum, de forbinder – vis i planen eller fjern med ét tryk
function doorsCard(m) {
  let d; try { d = doorCheck(m); } catch { return ""; }
  if (!m.walls?.length || (!d.doere.length && !d.udenDoer.length)) return "";
  return `<div class="card dr-card"><div class="row"><b class="grow">Dørtjek · ${d.doere.length} døre</b>${d.gaet ? `<button class="btn sub sm" id="drGaet" type="button">Fjern de ${d.gaet}, Jarvis har sat</button>` : ""}</div>
    <p class="muted" style="font-size:12.5px;margin:4px 0 8px">Hold listen op mod din rigtige plantegning. “Vis” peger døren ud i planen, ✕ fjerner den (fortryd med ↶ i Plan).</p>
    <div class="dr-list">${d.doere.map((x, k) => `<div class="dr-row"><span class="dr-t"><b>${esc(x.mellem)}</b><small>${Math.round(x.bredde / 10)} cm${x.aaben ? " · åben passage uden dør" : ""}${x.hoved ? " · hoveddør" : x.yder ? " · yderdør" : ""}${x.gaet ? " · sat af Jarvis" : ""}${x.dobbelt ? ` · ${x.dobbelt} døre mellem de samme rum` : ""}</small></span>
      <button class="btn sub sm" data-dr-vis="${k}" type="button">Vis</button><button class="btn ghost sm" data-dr-del="${k}" type="button" aria-label="Fjern døren ${esc(x.mellem)}">✕</button></div>`).join("")}</div>
    ${d.udenDoer.length ? `<p class="muted" style="font-size:12.5px;margin:8px 0 0">Uden dør: ${esc(d.udenDoer.join(", "))}. Sig fx “sæt en dør mellem gang og bad”.</p>` : ""}</div>`;
}
function bindDoors(host) {
  const d = (() => { try { return doorCheck(getModel()); } catch { return { doere: [] }; } })();
  host.querySelectorAll("[data-dr-vis]").forEach((b) => (b.onclick = () => { const x = d.doere[+b.dataset.drVis]; if (!x) return; setPane("plan");
    setTimeout(() => editor?.focus?.({ minX: x.x - 2500, minY: x.y - 2500, w: 5000, d: 5000 }, (s) => `<circle cx="${x.x}" cy="${-x.y}" r="${Math.max(700, 26 * s)}" fill="rgba(251,191,36,.18)" stroke="#fbbf24" stroke-width="${3 * s}"/>`), 60); }));
  host.querySelectorAll("[data-dr-del]").forEach((b) => (b.onclick = () => { const x = d.doere[+b.dataset.drDel]; if (!x) return; try { setModel(removeOpening(getModel(), x.i, x.j)); refresh(); renderRooms(getModel()); toast(`Døren ${x.mellem} er fjernet – fortryd med ↶ i Plan`); } catch (e) { toast(e.message); } }));
  const g = host.querySelector("#drGaet"); if (g) g.onclick = () => { setModel(removeGuessedDoors(getModel())); refresh(); renderRooms(getModel()); toast("Dørene, Jarvis selv havde sat, er fjernet – fortryd med ↶ i Plan"); };
}
function renderRooms(m) {
  const host = $("#cadRooms"); if (!host) return;
  const top = doorsCard(m) + roomsTable(m);
  const bindNames = () => host.querySelectorAll(".rm-name").forEach((inp) => (inp.onchange = () => {
    const r = detectRooms(getModel())[+inp.dataset.room]; if (!r) return;
    const cx = (r.bbox.x0 + r.bbox.x1) / 2, cy = (r.bbox.y0 + r.bbox.y1) / 2, mm = getModel(), labels = [...(mm.labels || [])];
    const k = labels.findIndex((l) => l.x >= r.bbox.x0 && l.x <= r.bbox.x1 && l.y >= r.bbox.y0 && l.y <= r.bbox.y1);
    if (k >= 0) labels[k] = { ...labels[k], text: inp.value.trim() || labels[k].text }; else labels.push({ x: cx, y: cy, text: inp.value.trim() });
    setModel({ ...mm, labels }); refresh(); toast("Rum omdøbt");
  }));
  if (!m.program?.rum?.length) { host.innerHTML = top; bindNames(); bindDoors(host); return; }
  const p = m.program;
  const opts = (t) => Object.entries(ROOM_TYPES).filter(([k]) => k !== "gang").map(([k, v]) => `<option value="${k}" ${k === t ? "selected" : ""}>${v.navn}</option>`).join("");
  host.innerHTML = top + `<div class="card"><div class="row"><b class="grow">Rumprogram (byg tegningen om ud fra rum)</b>
      <button class="btn sub sm" id="rmSvg" type="button">Hent SVG</button></div>
    <div class="plan-box">${planSVG(m)}</div>
    <p class="muted" style="font-size:12.5px;margin:6px 0 10px">${esc(planText(m)).replace(/\n/g, "<br>")}</p>
    <div class="rm-list">${p.rum.map((r, i) => `<div class="rm-row" data-i="${i}" draggable="true">
        <span class="rm-grip" aria-hidden="true">⋮⋮</span>
        <input data-k="navn" value="${esc(r.navn)}" aria-label="Rummets navn"/>
        <select data-k="type" aria-label="Rumtype">${opts(r.type)}</select>
        <input data-k="m2" type="number" min="2" max="120" step="0.5" value="${r.m2}" aria-label="m²"/><span class="muted">m²</span>
        <button class="btn ghost sm" data-del="${i}" type="button" aria-label="Slet ${esc(r.navn)}">✕</button></div>`).join("")}</div>
    <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
      <button class="btn sub sm" id="rmAdd" type="button">＋ Tilføj rum</button>
      <label class="muted" style="font-size:12.5px">Bredde <input id="rmW" type="number" step="0.1" min="0" value="${p.bredde || ""}" placeholder="auto" style="width:72px"/> m</label>
      <label class="muted" style="font-size:12.5px">Dybde <input id="rmD" type="number" step="0.1" min="0" value="${p.dybde || ""}" placeholder="auto" style="width:72px"/> m</label>
      <select id="rmRoof" aria-label="Tag"><option value="gable">Saddeltag</option><option value="hip">Valmtag</option><option value="mono">Ensidig</option><option value="flat">Fladt</option></select>
    </div></div>`;
  $("#rmRoof").value = p.tag || "gable"; bindNames(); bindDoors(host);
  const apply = (fn) => { const np = structuredClone(p); fn(np); try { setModel(husSomFoer(normalizeProgram(np), getModel())); refresh(); } catch (e) { toast(e.message); } };
  host.querySelectorAll(".rm-row input, .rm-row select").forEach((el) => el.addEventListener("change", () => {
    const i = +el.closest(".rm-row").dataset.i, k = el.dataset.k;
    apply((np) => { np.rum[i][k] = k === "m2" ? +el.value : el.value; if (k === "type" && !el.closest(".rm-row").querySelector("[data-k=navn]").value) np.rum[i].navn = ROOM_TYPES[el.value].navn; });
  }));
  host.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => apply((np) => np.rum.splice(+b.dataset.del, 1)));
  $("#rmAdd").onclick = () => apply((np) => np.rum.push({ navn: "Værelse", type: "vaerelse", m2: 11 }));
  $("#rmW").onchange = (e) => apply((np) => { np.bredde = +e.target.value || 0; });
  $("#rmD").onchange = (e) => apply((np) => { np.dybde = +e.target.value || 0; });
  $("#rmRoof").onchange = (e) => apply((np) => { np.tag = e.target.value; });
  $("#rmSvg").onclick = () => download(`${(p.navn || "plantegning").replace(/[^\wæøåÆØÅ -]/g, "")}.svg`, planSVG(m).replace('class="plan-svg"', 'class="plan-svg" style="color:#1d2330;background:#fff"'), "image/svg+xml");
  // Træk og slip: rækkefølgen bestemmer placeringen inden for zonen
  let from = null;
  host.querySelectorAll(".rm-row").forEach((row) => {
    row.addEventListener("dragstart", () => { from = +row.dataset.i; row.classList.add("dragging"); });
    row.addEventListener("dragend", () => row.classList.remove("dragging"));
    row.addEventListener("dragover", (e) => e.preventDefault());
    row.addEventListener("drop", (e) => { e.preventDefault(); const to = +row.dataset.i; if (from === null || from === to) return; apply((np) => { const [x] = np.rum.splice(from, 1); np.rum.splice(to, 0, x); np.keepOrder = true; }); });
  });
}

let level = 0;
const curLevel = () => Math.min(level, antalPlaner(getModel()) - 1);
function paintLevels() {
  const el = $("#lvlSw"); if (!el) return; const n = antalPlaner(getModel()), k = curLevel();
  el.hidden = n < 2;
  el.innerHTML = n < 2 ? "" : Array.from({ length: n }, (_, i) => `<button type="button" role="tab" data-lvl="${i}" aria-selected="${i === k}">${planNavn(getModel(), i)}</button>`).reverse().join("");
  el.querySelectorAll("[data-lvl]").forEach((b) => (b.onclick = () => { level = +b.dataset.lvl; paintLevels(); editor?.load(levelView(getModel(), curLevel())); if (level) toast(level >= floorsOf(getModel()) ? "Tagetage: blå linje = 1,5 m til taget, grøn = 2,3 m under skråvæggen. Tagvinduer og kviste ligger under Indret." : `${planNavn(getModel(), level)}: indervægge, rum og vinduer rettes for sig. Ydervæggene følger stueplanet.`); }));
}
let startLukket = false;
/** Helt tom tegning: vælg mellem en adresse og et tomt ark. */
function paintStart(m) { const s = $("#cadStart"); if (!s) return; if (m.walls?.length || m.site?.grundPts?.length || m.site?.udhuse?.length) startLukket = false; s.hidden = startLukket || !!(m.walls?.length || m.site?.grundPts?.length || m.site?.udhuse?.length); }
function refresh(fromEditor = false) {
  const m = getModel();
  const v = validateModel(m);
  paintLevels();
  if (!fromEditor && editor) { if (curLevel()) editor.load(levelView(m, curLevel())); else editor.external(m); }
  // Den aktive fane tegnes; tunge visninger samles efter hurtige redigeringer
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => renderPane(getModel()), fromEditor ? 300 : 0);
  if (!m.walls?.length) { $("#wsMeta").textContent = m.site?.grundPts?.length ? `Grund${m.site.grund ? ` ${m.site.grund} m²` : ""} · tom tegning` : "Tom tegning"; paintStart(m); $("#cadKpi").innerHTML = ""; $("#cadCheck").innerHTML = ""; return; }
  paintStart(m);
  const b = bounds(m), q = estimate(m), t = (m.walls.find((w) => w.type !== "int")?.thickness || 0);
  const ow = (b.w + t) / 1000, od = (b.d + t) / 1000, dk = (n, d = 1) => Number(n).toFixed(d).replace(".", ",");
  const bs = m.build ? buildSummary(m.build, m) : [];
  const u = (p) => bs.find((x) => x.part === p);
  const beb = bebygget(m);
  $("#wsMeta").textContent = OBJ.erInde(m) && m.meta.objekt.type !== "lejlighed" ? `${dk(((b.w - t) * (b.d - t)) / 1e6)} m² · ${dk((b.w - t) / 1000, 2)} × ${dk((b.d - t) / 1000, 2)} m indv.` : `${dk(beb)} m² · ${dk(ow, 2)} × ${dk(od, 2)} m`;
  $("#cadKpi").innerHTML = `<div><span>Ydermål</span><b>${dk(ow, 2)} × ${dk(od, 2)} m</b></div><div><span>Bebygget</span><b>${dk(beb)} m²</b></div>
    <div><span>Vinduer/døre</span><b>${q.windows} / ${q.doors}</b></div>${u("ext") ? `<div><span>Isolering væg/loft</span><b>${u("ext").isolering} / ${u("roof").isolering} mm</b></div>` : ""}
    ${v.errors.length || v.warnings.length ? `<div class="warn"><span>Tjek</span><b>${v.errors.length + v.warnings.length} bemærkning(er)</b></div>` : ""}`;
  $("#cadCheck").innerHTML = `<div class="card"><h3 style="margin-top:0">Mængder og tjek</h3>
    ${v.errors.map((e) => `<div class="badge bad" style="display:block;margin-top:6px;white-space:normal">✕ ${esc(e)}</div>`).join("")}
    ${v.warnings.map((w) => `<div class="badge warn" style="display:block;margin-top:6px;white-space:normal">⚠ ${esc(w)}</div>`).join("")}
    <div class="cad-qgrid">
      ${[["Gulvareal", q.footprintArea, "m²"], ["Tagareal", q.roofArea, "m²"], ["Ydervæg (netto)", q.extWallArea, "m²"], ["Indervæg (netto)", q.intWallArea, "m²"], ["Omkreds", q.perimeter, "m"], ["Vægvolumen", q.wallVolume, "m³"], ["Vinduer", `${q.windows} stk · ${q.windowArea}`, "m²"], ["Døre", `${q.doors} stk · ${q.doorArea}`, "m²"]].map(([k, v, u]) => `<div class="qv"><span>${k}</span><b>${String(v).replace(".", ",")} ${u}</b></div>`).join("")}
    </div>
    <p class="muted" style="font-size:12px;margin-top:8px">Mængder er beregnet ud fra geometrien – et udgangspunkt til tilbud og indkøb.</p></div>`;
}

/** Vis en række fra et skema på planen: vælg delen og zoom ind på den. */
function visDel(id) {
  const m = levelView(getModel(), curLevel()); let p = null, v = null;
  if (id[0] === "w") { const w = m.walls[+id.slice(1)]; if (w) { p = [(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2]; v = { wall: +id.slice(1) }; } }
  else if (id[0] === "o") { const [i, j] = id.slice(1).split(":").map(Number), w = m.walls[i], o = w?.openings?.[j]; if (o) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); p = [w.x1 + ((w.x2 - w.x1) * o.pos) / L, w.y1 + ((w.y2 - w.y1) * o.pos) / L]; v = { open: { i, j } }; } }
  else if (id[0] === "i") { const t = (m.items || []).find((q) => "i:" + q.id === id); if (t) { p = [t.x, t.y]; v = { item: t.id }; } }
  else { const r = FIN.roomsOf(m).find((q) => "r:" + q.name === id); if (r) { p = [(r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2]; v = { rum: p }; } }
  if (!p) return; setPane("plan"); setTimeout(() => { editor.select(v); editor.focus({ minX: p[0] - 2200, minY: p[1] - 2200, w: 4400, d: 4400 }, null, 6000); }, 60);
}
/** En ny tegning ved siden af den, der er åben (den bliver liggende under Projekter). */
function nyTegning(m, besked) {
  autosave(); state.settings.cadProjectId = newId(); model = null; state.settings.cadModel = null; setModel(m); refresh(); setPane("plan"); paintProjChip(); if (besked) $("#cadMsg").textContent = besked;
}
const objektBesked = (r) => `✓ ${r.tekst}.${r.antagelser.length ? ` Valgt af Jarvis: ${r.antagelser.join("; ")}.` : ""}`;
async function vaelgNyt() {
  const U = await import("./skema-ui.js");
  cadSheet("Hvad vil du tegne?", U.vaelgerHTML(), (ov) => U.vaelger(ov, async (type, maal) => {
    try { if (type === "hus") { const h = (await import("./arkitekt-ord.js")).husFraTekst(`tegn et hus på ${maal.b / 1000} x ${maal.d / 1000} m`.replace(/\./g, ",")); if (!h) throw new Error("De mål kan ikke blive til et hus."); nyTegning(h.m, `✓ ${h.tekst}`); } else { const r = await OBJ.objektFraValg(type, maal); if (!r) throw new Error("De mål kan jeg ikke tegne."); nyTegning(r.m, objektBesked(r)); } ov.remove(); }
    catch (e) { toast("⚠️ " + e.message); } }));
}

// ---------------- AI → model ----------------
/** Bruges af chatten: tegn ud fra en beskrivelse og gem som aktuel tegning. Returnerer { ok, text }. */
export async function drawFromText(prompt) {
  const raw = await generate([{ role: "system", content: SCHEMA }, { role: "user", content: String(prompt).slice(0, 2000) }], { temperature: 0.2, max_tokens: 2500, json: true });
  const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
  if (!m.walls?.length) throw new Error("Tegningen manglede vægge – beskriv rum og mål tydeligere");
  m.wallHeight ||= 2600; m.slab ??= true;
  const v = validateModel(m);
  setModel(m);
  const e = estimate(m), b = bounds(m);
  const dk = (n) => String(n).replace(".", ",");
  return { ok: true, text: `Tegningen er klar: ${dk((b.w / 1000).toFixed(1))} × ${dk((b.d / 1000).toFixed(1))} m, bebygget areal ${dk(e.footprintArea)} m², tag ${dk(e.roofArea)} m², ${e.windows} vinduer og ${e.doors} døre.${v.ok ? "" : " Tjek advarslerne i Tegning."}` };
}

async function aiGenerate() {
  const prompt = $("#cadPrompt").value.trim();
  if (!prompt) return;
  // Et rum, en lejlighed, et skur …: tegnes direkte i de rigtige mål, uden AI
  try { const r = await OBJ.objektFraTekst(prompt); if (r) { $("#cadPrompt").value = ""; nyTegning(r.m, objektBesked(r)); if ($("#cadMode").textContent === "Ny") $("#cadMode").click(); return; } } catch (e) { console.warn("objekt", e); }
  // Almindelige huse forstås uden AI: areal og ydermål passer præcist, og det virker uden net. Særlige rum og former går til AI'en.
  if (!aiReady() || !/sauna|fitness|walk-?in|kælder|basement|atrium|vinkel|l-form|biograf|pool/i.test(prompt)) try {
    const h = (await import("./arkitekt-ord.js")).husFraTekst(prompt);
    if (h) { setModel(h.m); refresh(); $("#cadPrompt").value = ""; if ($("#cadMode").textContent === "Ny") $("#cadMode").click();   // næste sætning retter huset
      return ($("#cadMsg").textContent = `✓ ${h.tekst.replace(/\.$/, "")}. Valgt af Jarvis: ${h.antagelser.join("; ")}.${h.m.levels ? " Luk beskeden, og tryk 1. sal øverst for at se etagen ovenpå." : ""}`); }
  } catch (e) { console.warn("arkitekt-ord", e); }
  if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
  $("#cadMsg").textContent = "Tegner…";
  try {
    // 1) Bygninger med rum: AI'en laver kun rumlisten – planmotoren laver vægge, døre, vinduer og mål
    const rawP = await generate([{ role: "system", content: PROGRAM_PROMPT }, { role: "user", content: prompt }], { temperature: 0.2, max_tokens: 800, json: true });
    const prog = JSON.parse(rawP.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (prog.rum?.length) {
      const m = husModel(normalizeProgram(prog));
      setModel(m); refresh();
      $("#cadMsg").textContent = "✓ " + planText(m).split("\n")[0] + " Ret rummene herunder.";
      return;
    }
    // 2) Ingen rum (carport, skur, garage …): fri geometri som før
    const raw = await generate([{ role: "system", content: SCHEMA }, { role: "user", content: prompt }], { temperature: 0.2, max_tokens: 2500, json: true });
    const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (!m.walls?.length) throw new Error("Modellen manglede vægge – prøv at beskrive rummene tydeligere");
    m.wallHeight ||= 2600; m.slab ??= true;
    const v = validateModel(m);
    setModel(m); refresh();
    $("#cadMsg").textContent = v.ok ? "✓ Tegning klar. Tjek mål og ret efter behov." : "Tegning lavet, men tjek fejlene nedenfor.";
  } catch (e) {
    $("#cadMsg").textContent = "⚠️ " + e.message;
  }
}

/** Åbn en DXF-, IFC-, PDF- eller billedfil fra et projekt som en ny tegning. Den, man havde åben, røres ikke. */
export function importProjektFil(file) {
  autosave(true); state.settings.cadProjectId = newId(); model = null; setModel({ units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 500 }, walls: [], labels: [], build: getModel().build }); refresh(); paintProjChip();
  return importDrawing(file);
}
// ---------------- Importér tegning: DXF (læses præcist), PDF (første side via billed-AI), foto ----------------
async function importDrawing(file) {
  const name = file.name || "";
  if (/\.ifc$/i.test(name)) {
    $("#cadMsg").textContent = "Læser BIM-filen…";
    try {
      const { fromIFC } = await import("./bim.js"), r = fromIFC(await file.text()), i = r.info;
      state.settings.cadProjectId = newId(); setModel(r.m); refresh(); paintProjChip();
      $("#cadMsg").textContent = `✓ ${i.vaegge} vægge, ${i.aabninger} vinduer/døre og ${i.rum} rum læst fra ${name} (${i.program}). ${r.noter.join(". ")}`;
    } catch (e) { $("#cadMsg").textContent = "⚠️ " + e.message; }
    return;
  }
  if (/\.dxf$/i.test(name) || /dxf/i.test(file.type)) {
    $("#cadMsg").textContent = "📐 Læser DXF-filen…";
    try {
      const { dxfToModel } = await import("./dxf-import.js");
      const { model, check, stats } = dxfToModel(await file.text());
      setModel(model); refresh();
      $("#cadMsg").textContent = `✓ ${stats.walls} vægge (${stats.ext} ydervægge) og ${stats.openings} døre/vinduer læst fra ${name}.${stats.detaljer ? ` ${stats.detaljer} andre streger, cirkler og buer er lagt på ${stats.lag} lag (slå dem til og fra under Lag)${stats.udeladt ? `; ${stats.udeladt} blev udeladt, fordi filen er meget stor` : ""}.` : ""}${stats.blokke ? ` ${stats.blokke} blokke er foldet ud.` : ""}${stats.tekster ? ` ${stats.tekster} tekster er lagt ind som noter.` : ""}${stats.skjulte ? ` ${stats.skjulte} slukkede lag er sprunget over.` : ""}` +
        (check.ok ? " Tjek dør/vindue-typerne og ret med ord." : " Tjek fejlene nedenfor og ret med ord.");
    } catch (e) { $("#cadMsg").textContent = "⚠️ " + e.message; }
    return;
  }
  if (/\.pdf$/i.test(name) || /pdf/i.test(file.type)) {
    if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
    $("#cadMsg").textContent = "📄 Læser PDF'en og tegner…";
    try {
      const D = await import("./drawing-import.js");
      const pages = await D.fileToPages(file);
      // Første side, der ligner en plantegning (højst 3 sider tjekkes), ellers side 1
      let page = pages[0];
      for (const p of pages.slice(0, 3)) {
        try { if ((await D.classifyPage(generate, p.url))?.type === "plantegning") { page = p; break; } } catch { /* prøv næste */ }
      }
      const { model, check } = await D.readPlan(generate, page.url, pages.length > 1 ? `Side ${page.page} af ${page.of}.` : "");
      setModel(model); refresh();
      $("#cadMsg").textContent = (check.ok ? "✓ Tegning lavet ud fra PDF'en" : "Tegning lavet ud fra PDF'en – tjek fejlene nedenfor") + (pages.length > 1 ? ` (side ${page.page} af ${page.of})` : "") + ". Tjek mål og ret med ord.";
    } catch (e) { $("#cadMsg").textContent = "⚠️ " + e.message; }
    return;
  }
  return photoToCad(file);
}

// ---------------- Foto → CAD (vision) ----------------
// Skalerer billedet ned, så forespørgslen er lille og hurtig (vision-model: Llama-4-Scout på serveren).
let lastAspect = 1;
function fileToScaledDataURL(file, max = 1100) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      lastAspect = c.width / c.height;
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
    const dataUrl = await fileToScaledDataURL(file, 1600), aspect = lastAspect;
    // 1) Plantegning: AI'en peger rummene ud, og vægge, målestok, døre og vinduer regnes ud fra dem (plan-trace.js).
    //    Det holder alle rum og den rigtige form – i stedet for at AI'en digter væggene selv.
    try {
      // Væggene måles på billedet på under et sekund og vises med det samme; rumnavne og trykte mål kommer på, når AI'en har læst dem.
      const D = await import("./drawing-import.js"), out = await D.traceFromImage(generate, dataUrl, "", { onUdkast: (u) => { setModel(u.model); refresh(); $("#cadMsg").textContent = "✓ Væggene er tegnet op efter billedet. Læser rumnavne og mål …"; } });
      if (out) {
        setModel(out.model); refresh();
        $("#cadMsg").textContent = (out.udenNavne ? "✓ Tegnet op efter væggene på billedet (rumnavnene kunne ikke læses, så rummene har numre): " : "✓ Tegnet op efter billedet: ") + out.summary + (out.skoennet ? ". Målene er et skøn – ret ét rum til det rigtige mål" : "") + ". Sammenlign med din tegning – tryk 🎙 og sig, hvad der skal rettes.";
        return;
      }
    } catch (e) { console.warn("plan-trace", e); }
    // 2) Reserve (skitse, facadefoto eller en tegning uden tydelige rum): AI'en laver modellen direkte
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
/** Ret en model med ord via AI – bruges af hologrammet. Returnerer den nye model (kaster ved fejl). */
async function aiEditModel(cur, instruction) {
  if (!aiReady()) throw new Error("AI'en er ikke klar – vælg Server under Indstillinger");
  if (cur.program?.rum?.length) {
    const raw = await generate([{ role: "system", content: PROGRAM_PROMPT }, { role: "user", content: `Nuværende rumprogram:\n${JSON.stringify(cur.program)}\n\nÆndring: ${instruction}` }], { temperature: 0.2, max_tokens: 900, json: true });
    const np = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (!np.rum?.length) throw new Error("Ændringen gav ingen rum – prøv en mere præcis formulering");
    return applyBuild(husSomFoer(normalizeProgram(np), cur), cur.build || {});
  }
  const sys = `${SCHEMA}\n\nDu redigerer en EKSISTERENDE model. Her er den nuværende model som JSON:\n${JSON.stringify(cur)}\n\nUdfør brugerens ændring og returnér KUN den KOMPLETTE opdaterede model som JSON i samme skema. Bevar alt der ikke skal ændres (vægge, åbninger, labels). Flyt/skalér i millimeter.`;
  const raw = await generate([{ role: "system", content: sys }, { role: "user", content: instruction }], { temperature: 0.2, max_tokens: 2500, json: true });
  const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
  if (!m.walls?.length) throw new Error("Ændringen gav ingen gyldig model – prøv en mere præcis formulering");
  m.wallHeight ||= cur.wallHeight || 2600; m.slab ??= cur.slab ?? true;
  return { ...cur, ...m, build: m.build || cur.build };
}

export { aiEditModel };

// ---------------- Planløsning: hele nye planløsninger (skærmen ligger i plan-improve-ui.js) ----------------
function renderImprove(m) {
  renderImproveUI($("#cadImprove"), m, { setModel, getModel, refresh, setPane, toast, threeUrl: THREE_URL, focusPlan: (box, mark) => editor?.focus?.(box, mark), ask: () => $("#wsAsk")?.click(), talk: () => $("#wsTalk")?.click() });
}

// Fanen Indretning (Design): stil, gulve, vægge, møbler og fri plads. "Gå rundt og mål" åbner 3D i øjenhøjde med måleren slået til.
function renderIndretPane(m) {
  const walk = () => { setPane("3d"); let n = 0; const iv = setInterval(() => { const w = document.querySelector('#v3dWrap [data-v="walk"]'), ms = document.querySelector('#v3dWrap [data-v="measure"]');
    if (view3d && w) { clearInterval(iv); if (w.getAttribute("aria-pressed") !== "true") w.click(); if (ms && ms.getAttribute("aria-pressed") !== "true") ms.click(); } else if (++n > 40) clearInterval(iv); }, 150); };
  import("./finish-ui.js").then((U) => U.renderIndret($("#cadIndret"), m, { setModel, refresh, setPane, toast, walk, talk: () => $("#wsTalk")?.click() })).catch((e) => { const h = $("#cadIndret"); if (h) h.innerHTML = `<div class="empty">Indretning kunne ikke åbnes: ${esc(e.message)}</div>`; });
}

// ---------------- Tal med Jarvis, mens du ser tegningen ----------------
// Tryk på mikrofonen: sig en ændring, Jarvis udfører den, siger hvad han gjorde – og lytter igen, til du siger "stop".
let talk = null;
function say(text, done) {
  let once = false; const fin = () => { if (!once) { once = true; done?.(); } };
  try { const u = new SpeechSynthesisUtterance(String(text).replace(/[✓⚠️“”]/g, "").slice(0, 260)); u.lang = "da-DK"; u.rate = 1.05; u.onend = u.onerror = fin; speechSynthesis.cancel(); speechSynthesis.speak(u); setTimeout(fin, 9000); }
  catch { fin(); }
}
function stopTalk(msg) {
  const t = talk; talk = null; try { t?.rec?.abort(); } catch {} try { speechSynthesis.cancel(); } catch {}
  const b = $("#wsTalk"); if (b) { b.setAttribute("aria-pressed", "false"); b.classList.remove("on", "busy"); }
  $("#cadTalk")?.remove(); if (msg) toast(msg);
}
function talkBar(text, cls = "") {
  let el = $("#cadTalk"); if (!el) { el = document.createElement("div"); el.id = "cadTalk"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); $(".cad-app")?.appendChild(el); el.onclick = () => stopTalk("Jarvis lytter ikke længere"); }
  el.className = "cad-talk " + cls; el.innerHTML = `<i></i><span>${esc(text)}</span><b>Stop</b>`;
}
function toggleTalk() {
  if (talk) return stopTalk("Jarvis lytter ikke længere");
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast("Tale virker ikke i denne browser – skriv ændringen med ✦ i stedet");
  if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
  talk = { rec: null, idle: 0 }; const me = talk;
  $("#wsTalk").setAttribute("aria-pressed", "true"); $("#wsTalk").classList.add("on");
  const listen = () => {
    if (talk !== me) return;
    const rec = (me.rec = new SR()); rec.lang = "da-DK"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let final = "", handled = false; talkBar("Jeg lytter – sig hvad der skal ændres", "lyt");
    rec.onresult = (e) => { let txt = ""; for (const r of e.results) txt += r[0].transcript; final = txt; talkBar("“" + txt.trim() + "”", "lyt"); };
    rec.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { handled = true; stopTalk("Giv Jarvis lov til at bruge mikrofonen"); } };
    rec.onend = async () => {
      if (talk !== me || handled) return; const text = final.trim();
      if (!text) { if (++me.idle >= 4) return stopTalk("Jeg hørte ikke noget – tryk på mikrofonen igen"); return setTimeout(listen, 250); }
      me.idle = 0;
      if (/^(stop|tak|færdig|det var det|det er fint|slut)\b/i.test(text)) return stopTalk("Tegningen er gemt");
      talkBar("“" + text + "” – retter…", "arb"); $("#wsTalk")?.classList.add("busy");
      $("#cadPrompt").value = text; let out = "";
      try { out = (getModel().walls?.length ? await aiEdit() : await aiGenerate()) || $("#cadMsg").textContent || ""; } catch (err) { out = "Det gik galt: " + err.message; }
      $("#wsTalk")?.classList.remove("busy"); if (talk !== me) return;
      talkBar(out || "Gjort", "svar"); say(out || "Gjort", listen);
    };
    try { rec.start(); } catch { stopTalk("Mikrofonen kunne ikke startes"); }
  };
  say("Jeg lytter", listen);
}

/** Sæt en ændring på tegningen. Store ændringer (areal, rum, etager) vises med før/efter og udføres først ved ja. */
let chatHist = null;   // samtalen, mens en ændring kommer fra chatten – så "gør det lidt større" kan forstås
async function brugAendring(cur, out, spoergAltid = false) {
  const msg = [...out.gjort.map((t) => "✓ " + t), ...out.fejl.map((t) => "⚠️ " + t)].join(" "), saet = () => { setModel(out.m); refresh(); if ($("#cadMsg")) $("#cadMsg").textContent = msg + (out.m.levels?.[1]?.walls && floorsOf(cur) < floorsOf(out.m) ? " Luk beskeden, og tryk 1. sal øverst for at se etagen ovenpå." : ""); };
  if (!out.changed) return ($("#cadMsg").textContent = msg || "Der blev ikke ændret noget.");
  const { forskel } = await import("./arkitekt-ord.js"), d = forskel(cur, out.m);
  if ((!d.stor || chatHist != null) && !spoergAltid) { saet(); return msg; }   // i chatten kan hver ændring fortrydes, så den udføres med det samme
  const { spoerg } = await import("./arkitekt-ui.js"); spoerg(cur, out.m, out.gjort.join(" "), d.linjer, saet);
  return ($("#cadMsg").textContent = "Se før og efter, og tryk Udfør ændringen, hvis det er rigtigt.");
}
async function aiEdit() {
  const instruction = $("#cadPrompt").value.trim();
  if (!instruction) return;
  const cur = getModel();
  if (cur.walls?.length && /2\s*-?d|sider|facader|tegning/i.test(instruction)) { const S = await import("./alle-sider.js"); if (S.vilHaveSider(instruction)) { $("#cadPrompt").value = ""; setPane("sider"); return "Her er tegningen i 2D fra alle sider. Hent dem som PDF eller DXF øverst.";   /* siges højt ved tale; på skærmen forklarer siden sig selv */ } }
  // Vægtyper: "skift ydervæggene til træskelet med 245 mm isolering", "byg en lydvæg i stuen 3 m fra vest" – uden AI. Har man markeret vægge, gælder det dem.
  if (cur.walls?.length) try { const K = curLevel(), lv = levelView(cur, K), ops = VR.vaegOps(instruction, { rum: namedRooms(lv).map((r) => r.navn), valgt: editor?.valgteVaegge?.() || [] }); if (ops.length) { const out = applyOps(lv, ops); $("#cadPrompt").value = ""; const msg = [...out.gjort.map((t) => "✓ " + t), ...out.fejl.map((t) => "⚠️ " + t)].join(" "); if (out.changed) { editor.apply(out.m, true); refresh(true); } return ($("#cadMsg").textContent = msg); } } catch (e) { console.warn("vægtype", e); }
  // "Tegn et badeværelse på 2 x 3 m" er en ny tegning, også når der ligger et hus – huset gemmes under Projekter
  if (/^\s*(?:kan du |vil du |jeg vil (?:gerne )?have )?(?:tegne?|ny tegning|start)/i.test(instruction)) try { const r = await OBJ.objektFraTekst(instruction); if (r) { $("#cadPrompt").value = ""; return nyTegning(r.m, objektBesked(r) + " Din forrige tegning ligger under Projekter."); } } catch (e) { console.warn("objekt", e); }
  // "Drej huset 90 grader", "spejlvend huset", "vend stuen mod syd" – uden AI
  if (cur.walls?.length && !curLevel()) { const H = await import("./drej-hus.js"), d = H.drejFraTekst(instruction); if (d) { const r = d.mod ? H.vendMod(cur, d.mod) : H.drejHus(cur, d.grader, d); $("#cadPrompt").value = ""; if (r.fejl) return ($("#cadMsg").textContent = r.fejl); if (r.m !== cur) { setModel(r.m); refresh(); } return ($("#cadMsg").textContent = "✓ " + r.tekst); } }
  // "Er der nok dagslys?", "vis soltimer", "hvad er klimaaftrykket", "tjek modellen for fejl" → Analyse
  if (/^(?:er der|vis|hvad er|hvor meget|hvor mange|analys|tjek|beregn|regn|lav en? (?:analyse|modeltjek)|sammenlign|få)\b.*(?:dagslys|soltimer|\bsol\b|klima|co2|co₂|lca|modeltjek|kollision|fejl i (?:modellen|huset)|modellen|analyse|variant)|^analys|^(?:find|vis|lav|foreslå)\b.*(?:bedste|optimale) (?:løsning|hus|udgave)|^optim[eé]r (?:huset|bygningen|løsningen)/iu.test(instruction)) { const U = await import("./analyse-ui.js"); U.visFane(U.faneFraTekst(instruction) || "overblik"); $("#cadPrompt").value = ""; setPane("analyse"); $("#cadMsg").textContent = ""; return; }
  if (/ingeniør|statik|bæreevne|bærende|dimensioner|(?:regn|tjek) (?:på )?(?:huset|konstruktionen|bjælk)|(?:kan|må) (?:jeg |man |vi )?(?:godt )?(?:fjerne |vælte )?(?:den |en )?væg\p{L}* (?:fjernes|væltes|rives)|(?:kan|må) (?:jeg|man|vi) (?:godt )?(?:fjerne|vælte|rive) .*væg|hvor (?:stor|tyk|høj) .*(?:bjælke|spær|fundament)|engineer|load.?bearing/iu.test(instruction)) { $("#cadPrompt").value = ""; setPane("ing"); $("#cadMsg").textContent = ""; return; }
  // "sæt en karnap på stuen mod syd", "skær hjørnet mod sydøst af med 2 m"
  // "indret tagetagen", "sæt to tagvinduer i badet", "lav en kvist på værelse 1"
  if (cur.walls?.length) try { const L = await import("./loft.js"), op = L.loftFraTekst(instruction); if (op) { const r = op.op === "paa_tag" ? L.saetPaaTag(cur, op) : L.foreslaaLoft(cur); $("#cadPrompt").value = ""; if (r.m) { setModel(r.m); refresh(); if (op.op !== "paa_tag") { level = floorsOf(r.m); paintLevels(); editor?.load(levelView(r.m, curLevel())); } } return ($("#cadMsg").textContent = r.fejl || `✓ ${r.tekst}`); } } catch (e) { console.warn("loft", e); }
  if (cur.walls?.length) try { const Q = await import("./skraa-ord.js"), K = curLevel(), r = Q.skraaFraTekst(instruction, levelView(cur, K)); if (r) { $("#cadPrompt").value = ""; if (r.changed) { if (editor) { editor.apply(r.m, true); refresh(true); } else { setModel(K ? mergeLevel(cur, K, r.m) : r.m); refresh(); } } return ($("#cadMsg").textContent = r.tekst); } } catch (e) { console.warn("komponent-ord", e); }
  // Afstande og låse: "sæt vinduet 90 cm fra væggen mod øst", "hold 80 cm mellem bordet og væggen", "gå planen igennem"
  if (cur.walls?.length) try { const Q = await import("./afstand-ord.js"), K = curLevel(), r = Q.udfoerAfstand(instruction, levelView(cur, K), { valgt: editor?.valgt?.() || null }); if (r) { $("#cadPrompt").value = ""; if (r.gennem) { if (pane !== "plan") setPane("plan"); $("#cadMsg").textContent = ""; await editor?.gennemgang(); return; } if (r.changed) { if (editor) { if (!editor.apply(r.m, true)) return; refresh(true); } else { setModel(K ? mergeLevel(cur, K, r.m) : r.m); refresh(); } } if (pane === "plan" && r.valg?.length === 2) editor?.visAfstand(r.valg); return ($("#cadMsg").textContent = r.tekst); } } catch (e) { console.warn("afstand-ord", e); }
  // Hele opstillinger og rum: "indret hele huset i eg", "lav stuen om til U-sofa i petrol", "lav et bad på 2 x 3 m mod nordøst"
  if (cur.walls?.length) try { const Q = await import("./omraade-ord.js"), SM = await import("./indret-smart.js"), LE = await import("./indret-levende.js"), K = curLevel(), lv = levelView(cur, K), r = LE.udfoerLevende(instruction, lv) || SM.udfoerSmart(instruction, lv, { smag: state.settings.cadSmag }) || Q.udfoerOmraade(instruction, lv); if (r) { $("#cadPrompt").value = ""; if (r.changed) { if (editor) { editor.apply(r.m, true); refresh(true); } else { setModel(K ? mergeLevel(cur, K, r.m) : r.m); refresh(); } } return ($("#cadMsg").textContent = r.tekst); } } catch (e) { console.warn("omraade-ord", e); }
  // Komponenter med valgbare mål: "sæt et skab på 120 cm med 3 låger ind i entréen", "gør reolen 80 cm bred", "alle skabe skal være i eg"
  if (cur.walls?.length) try { const Q = await import("./komponent-ord.js"), K = curLevel(), r = Q.udfoerKomponent(instruction, levelView(cur, K)); if (r) { $("#cadPrompt").value = ""; if (r.changed) { if (editor) { editor.apply(r.m, true); refresh(true); } else { setModel(K ? mergeLevel(cur, K, r.m) : r.m); refresh(); } } return ($("#cadMsg").textContent = r.tekst); } } catch (e) { console.warn("komponent-ord", e); }
  try {   // tydelige ændringer (dansk eller engelsk) udføres uden AI
    const O = await import("./arkitekt-ord.js"), ops = O.forstaa(instruction, cur);
    if (ops?.length) { const out = O.udfoer(cur, ops); $("#cadPrompt").value = ""; return await brugAendring(cur, out); }
  } catch (e) { console.warn("arkitekt-ord", e); }
  if (!aiReady()) return toast("AI'en er ikke klar – vælg Server under Indstillinger");
  $("#cadMsg").textContent = "Retter…";
  // Små ændringer udføres som enkelte skridt på den rigtige model (cad-ops.js) – AI'en skal ikke skrive hele huset om
  try {
    const rawO = await generate([{ role: "system", content: OPS_PROMPT + "\n\nHUSET LIGE NU:\n" + describeModel(cur) + (chatHist ? "\n\nSAMTALEN INDTIL NU (kun til at forstå, hvad “den”, “det” og “lidt mere” går på):\n" + chatHist : "") }, { role: "user", content: instruction }], { temperature: 0.1, max_tokens: 700, json: true });
    const { ops, svar } = parseOps(rawO);
    if (ops.length) { const out = applyOps(cur, ops); if (out.changed || !cur.program?.rum?.length) { $("#cadPrompt").value = ""; return await brugAendring(cur, out); } }
    else if (svar && !cur.program?.rum?.length) { $("#cadPrompt").value = ""; return ($("#cadMsg").textContent = svar); }
  } catch (e) { console.warn("cad-ops", e); }
  if (cur.program?.rum?.length) {
    // Rumbaseret tegning: AI'en retter kun rumlisten – planen tegnes om af motoren
    try {
      const raw = await generate([{ role: "system", content: PROGRAM_PROMPT }, { role: "user", content: `Nuværende rumprogram:\n${JSON.stringify(cur.program)}\n\nÆndring: ${instruction}` }], { temperature: 0.2, max_tokens: 900, json: true });
      const np = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
      if (!np.rum?.length) throw new Error("Ændringen gav ingen rum – prøv en mere præcis formulering");
      // Planen tegnes om, men design, konstruktion, grund, priser og projektdata følger med – og du ser den først
      const ny = husSomFoer(normalizeProgram(np), cur), { walls, labels, program, plan, rooms, roof } = ny, m = applyBuild({ ...cur, walls, labels, program, plan, rooms, roof: { ...roof, ...cur.roof }, items: [], levels: undefined, annex: undefined, sections: undefined, dims: [], meta: { ...(cur.meta || {}), retning: ny.meta?.retning } }, cur.build || {});
      $("#cadPrompt").value = ""; return await brugAendring(cur, { m, gjort: ["Planen er tegnet om efter den nye rumliste" + (cur.items?.length ? " – møblerne er fjernet" : "")], fejl: [], changed: true }, true);
    } catch (e) { $("#cadMsg").textContent = "⚠️ " + e.message; }
    return;
  }
  if ((cur.walls || []).length > 14) return ($("#cadMsg").textContent = "Det forstod jeg ikke helt. Sig fx: “flyt badets østvæg 50 cm”, “sæt et vindue i stuen mod syd” eller “fjern væggen mellem køkken og spisestue”.");
  const sys = `${SCHEMA}\n\nDu redigerer en EKSISTERENDE model. Her er den nuværende model som JSON:\n${JSON.stringify(cur)}\n\nUdfør brugerens ændring og returnér KUN den KOMPLETTE opdaterede model som JSON i samme skema. Bevar alt der ikke skal ændres (vægge, åbninger, labels). Flyt/skalér i millimeter.`;
  try {
    const raw = await generate([{ role: "system", content: sys }, { role: "user", content: instruction }], { temperature: 0.2, max_tokens: 2500, json: true });
    const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (!m.walls?.length) throw new Error("Ændringen gav ingen gyldig model – prøv en mere præcis formulering");
    m.wallHeight ||= cur.wallHeight || 2600; m.slab ??= cur.slab ?? true;
    const v = validateModel(m);
    setModel(m); refresh();
    $("#cadPrompt").value = "";
    $("#cadMsg").textContent = v.ok ? "✓ Ændring udført." : "Ændring udført – tjek fejlene nedenfor.";
  } catch (e) { $("#cadMsg").textContent = "⚠️ " + e.message; }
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
// Materialer følger konstruktionen (tegl, træ, puds), glas i vinduerne, skygger, kanter, snit-skive og egen
// bane-styring med touch: én finger drejer, to fingre zoomer og panorerer.
const MAT = { hulmur: 0xb85a3e, letbeton: 0xeeeae2, traeskelet: 0x9a7a55, int: 0xf2f0ec, roofTile: 0x5a524e, roofFlat: 0x3a3f47, slab: 0xc9c6be, ground: 0xc8d4bb };
let gl3d = null;                     // samme WebGL-flade genbruges (iPad'en har kun få)
const omgS = { type: null, id: null }; let omgMenu = null;   // den ting i omgivelserne, der sættes ind eller er valgt
/** Gem en ændring af omgivelserne som et almindeligt trin (kan fortrydes), og tegn 3D om. */
function saetOmg3d(n) { if (editor?.apply(n, true)) { clearTimeout(slowTimer); return draw3d(getModel()); } }
const camMem = { key: null };        // kameraet huskes, så huset ikke springer tilbage, hver gang man ændrer noget
/** Første gang på en skærm med fingre: én linje om, hvordan man styrer. */
const HJAELP3D = { drej: "Én finger drejer. To fingre flytter, zoomer og vrider. Dobbelttryk går tættere på.", gaa: "Træk for at se dig om. Tryk på gulvet for at gå derhen." };
function hjaelp3d(k) { if (!matchMedia("(pointer: coarse)").matches) return; try { if (localStorage.getItem("jarvis_3d_hjaelp_" + k)) return; localStorage.setItem("jarvis_3d_hjaelp_" + k, "1"); } catch { return; } document.querySelector(".v3d-hjaelp")?.remove(); const el = document.createElement("p"); el.className = "v3d-hjaelp"; el.setAttribute("role", "status"); el.textContent = HJAELP3D[k]; $("#v3dWrap")?.append(el); setTimeout(() => el.remove(), 7000); }   // ligger kun i 3D og kan ikke trykkes på, så den aldrig dækker en knap
/** Til test og fremvisning. */
export const v3d = () => view3d;
/** Vælg noget i planen udefra: { wall }, { open: { i, j } } eller { item }. */
export const planVaelg = (v) => editor?.select(v);
async function draw3d(m, quick = false) {
  const host = $("#view3d");
  if (!host) return;
  if (!m.walls?.length) { host.innerHTML = `<div class="empty">Ingen vægge endnu.</div>`; return; }
  // Er kun møbler flyttet, sat ind eller slettet, bliver huset stående, og møblerne glider på plads
  omgMenu?.paint(); const noegle = noegleUdenMoebler(udenTing(m), `|${curLevel() || ""}`);
  if (view3d?.noegle === noegle && host.contains(view3d.renderer.domElement) && host.clientWidth) { view3d.moebler(m); return; }
  { const plan = m; m = stacked(m); if (m !== plan) planAf.set(m, plan); }
  let THREE;
  try { THREE = await import(THREE_URL); } catch { return no3d(host, m); }
  if (!host.isConnected || quick && !view3d) return;
  // Det gamle hus slippes først, når det nye er tegnet: så genbruges de færdige shadere (ellers hakker hvert valg)
  const old = view3d; if (old) { try { old.release(); } catch {} view3d = null; }
  try { build3d(THREE, host, m, quick); if (view3d && !quick) view3d.noegle = noegle; } finally { try { old?.free(); } catch {} }
  await view3d?.klar;
}
const planAf = new WeakMap();   // hele huset → planen, det blev stablet af
function build3d(THREE, host, m, quick) {
  const mPlan = planAf.get(m) || m, Hf = (m._stacked ? m.floorHeight : m.wallHeight) || 2600;   // mPlan = planen etage for etage, m = hele huset
  const W = host.clientWidth || 600, H = host.clientHeight || 420;
  if (!gl3d) {
    try { gl3d = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); gl3d.debug.checkShaderErrors = false; } catch { return no3d(host, m); }
    gl3d.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl3d = null; if (view3d) view3d.noegle = null; if (view3d) setTimeout(() => draw3d(getModel()), 300); });
  }
  const renderer = gl3d;
  if (host.firstChild !== renderer.domElement || host.childNodes.length > 1) host.replaceChildren(renderer.domElement);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(W, H);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
  fotoLys(THREE, renderer, omgOf(m).stil === "virkelig");
  const scene = new THREE.Scene();
  scene.environment = envFor(THREE, renderer); const off = new AbortController(), on = { signal: off.signal };
  const b = bounds(m), cx = (b.minX + b.maxX) / 2, cz = -(b.minY + b.maxY) / 2, R = Math.max(b.w, b.d, 4000);
  const cam = new THREE.PerspectiveCamera(38, W / H, 80, 900000), FOV = 38, sky = skyDome(THREE, 420000); sky.position.set(cx, 0, cz); scene.add(sky);
  const OMG = omgOf(m), medHave = OMG.v === "have", papirBag = OMG.grund || OMG.stil !== "virkelig"; let omg = null;
  scene.fog = new THREE.Fog(0xdbe8f2, Math.max(110000, R * 9), Math.max(900000, R * 60));
  const hemi = new THREE.HemisphereLight(0xeaf3ff, 0xb9b09c, 1); scene.add(hemi); let glassM = null; const billedObjs = [];
  const roer = matchMedia("(pointer: coarse)").matches, lilleSk = roer && Math.min(innerWidth, innerHeight) < 700;   // telefon: lettere tagsten og skygger
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  // Skyggerne skal nå hele grunden (og lidt af vejen), når den vises. SR = afstanden til solen, så alt er med
  const SK = (() => { if (OBJ.erInde(m)) return R * 1.5; if (medHave && !OMG.grund) return OMG.stil === "virkelig" && !quick ? (roer ? R * (lilleSk ? 1.7 : 1.9) : Math.max(R * 2.2, 17000)) : R * 1.5; const P = grundOf(m), X = P.map((p) => p[0]), Y = P.map((p) => p[1]); return Math.min(60000, Math.max(R * 1.5, (Math.hypot(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)) / 2) * (OMG.grund ? 1.15 : 1.5))); })(), SR = Math.max(R, SK / 1.5);
  sun.position.set(cx + R * 0.9, R * 1.7, cz + R * 1.3); sun.target.position.set(cx, 0, cz); scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(SK > R * 1.8 && !lilleSk ? Math.min(roer && medHave ? 2560 : 4096, renderer.capabilities.maxTextureSize) : 2048);
  Object.assign(sun.shadow.camera, { left: -SK, right: SK, top: SK, bottom: -SK, near: 100, far: SR * 6 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 18; sun.shadow.radius = 3;
  const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e9), vclip = new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e9), clips = [clip, vclip];
  const toGeom = (mesh, group) => {
    const pos = [];
    for (const fi of mesh.groups[group] || []) {
      const p = mesh.faces[fi].v.map((i) => mesh.vertices[i]);
      const tri = (a, c, d) => { for (const q of [a, c, d]) pos.push(q[0], q[2], -q[1]); };
      tri(p[0], p[1], p[2]); if (p.length === 4 && p[2] !== p[3]) tri(p[0], p[2], p[3]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
  };
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, clippingPlanes: clips, ...o });
  // Facade med rigtigt materiale: mursten i forbandt (fuger), langformat tegl, brædder, plader eller puds – tegnet i shaderen ud fra verdenskoordinater (mm)
  const SD = shaderData(m, m.wallHeight || 2600);   // materialer pr. side, nederst, sokkel og gavl (design-pro.js)
  // Tagbelægning med struktur: tagsten i rækker (skygge under hver række, buet pande, små farveforskelle) eller stående false på metaltag
  const roofMat = (color, o = {}, seam = false, straa = false) => {
    const mt = mat(color, o);
    mt.onBeforeCompile = (sh) => {
      sh.vertexShader = "varying vec3 vRP; varying vec3 vRN;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n vRP = (modelMatrix * vec4(transformed, 1.0)).xyz; vRN = normalize(mat3(modelMatrix) * objectNormal);");
      sh.fragmentShader = "varying vec3 vRP; varying vec3 vRN;\nfloat rh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }\n" + medRelief(sh.fragmentShader).replace("#include <color_fragment>", `#include <color_fragment>
  { vec3 n = normalize(vRN); float sl = sqrt(max(1.0 - n.y * n.y, 0.0));
    if (sl > 0.12 && n.y > 0.2) {
      vec2 hd = normalize(vec2(-n.z, n.x)); float h = dot(vRP.xz, hd), v = vRP.y / sl, aw = max(max(fwidth(h), fwidth(v)), 0.3);
      vec3 c0 = diffuseColor.rgb, c = c0;
      ${straa ? `float far = smoothstep(14.0, 60.0, aw), s1 = rl(vec2(h / 7.0, v / 210.0)), s2 = rl(vec2(h / 24.0, v / 520.0) + 9.0), pl = rl(vec2(h, v) / 1300.0); c0 = mix(c0, vec3(0.26, 0.235, 0.19), 0.62);
      c = c0 * (0.72 + 0.30 * mix(s1, 0.5, far) + 0.26 * s2) * (0.82 + 0.34 * pl); c = mix(c, vec3(0.13, 0.15, 0.08), smoothstep(0.45, 1.0, rl(vec2(h, v) / 900.0 + 3.0) * 0.6 + rl(vec2(h, v) / 170.0) * 0.45) * 0.28); gH = (s1 * 9.0 + s2 * 12.0) * (1.0 - far);` : seam ? `float fx = mod(h, 520.0), far = smoothstep(40.0, 160.0, aw); float rib = 1.0 - smoothstep(14.0 - aw, 14.0 + aw, abs(fx - 260.0));
      c = mix(c0 * (0.96 + 0.08 * rh(vec2(floor(h / 520.0), 3.0))), c0 * 1.28, rib * 0.7); c *= 1.0 - 0.22 * (1.0 - smoothstep(14.0, 44.0, abs(fx - 232.0))) * (1.0 - rib); c = mix(c, c0, far); gH = rib * 26.0 * (1.0 - far);`
      : `float W = 300.0, C = 340.0, row = floor(v / C), fy = fract(v / C), hh = h + mod(row, 2.0) * W * 0.5, col = floor(hh / W), fx = fract(hh / W), far = smoothstep(70.0, 240.0, aw);
      float pan = 0.74 + 0.32 * pow(sin(fx * 3.14159), 0.8), lap = 0.50 + 0.50 * smoothstep(0.0, 0.10, fy), tone = 0.80 + 0.36 * rh(vec2(row, col)), mos = smoothstep(0.62, 0.9, rl(vec2(hh, v) / 900.0)) * rl(vec2(hh, v) / 60.0);
      c = c0 * pan * lap * tone * (0.92 + 0.16 * rl(vec2(hh, v) / 38.0)); c = mix(c, c0 * vec3(0.86, 0.92, 0.72), mos * 0.35); c = mix(c, c0 * 0.90, far);
      gH = (30.0 * pow(sin(fx * 3.14159), 0.7) + 26.0 * (1.0 - fy) * smoothstep(0.0, 0.05, fy) + rl(vec2(hh, v) / 14.0) * 1.5) * (1.0 - far); gR = 0.14 * rl(vec2(hh, v) / 120.0) - 0.12;`}
      diffuseColor.rgb = c; } }`);
    };
    mt.customProgramCacheKey = () => "roof" + (straa ? "H" : seam ? "S" : "T");
    return mt;
  };
  const facadeMat = (color, o = {}) => {
    const mt = mat(color, o), C3 = (l) => l.map((c) => new THREE.Color(c));
    mt.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uPat: { value: SD.pat }, uCol: { value: C3(SD.color) }, uJnt: { value: C3(SD.joint) }, uForb: { value: SD.forbandt }, uZon: { value: new THREE.Vector3(SD.under, SD.sokkel, SD.gavlFra) } });
      sh.vertexShader = "varying vec3 vWP; varying vec3 vWN;\n" + sh.vertexShader.replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n { vec4 q = vec4(transformed, 1.0); vec3 nn = objectNormal;\n#ifdef USE_INSTANCING\n q = instanceMatrix * q; nn = mat3(instanceMatrix) * nn;\n#endif\n vWP = (modelMatrix * q).xyz; vWN = normalize(mat3(modelMatrix) * nn); }");
      sh.fragmentShader = medRelief(FACADE_GLSL.hoved + sh.fragmentShader).replace("#include <color_fragment>", FACADE_GLSL.farve);
    };
    mt.customProgramCacheKey = () => "facadePro";
    return mt;
  };
  const STREG = 0.05;   // kanter anes kun: lys og skygge viser formen
  const addMesh = (geom, material, edges = true) => {
    const mesh = new THREE.Mesh(geom, material); mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
    if (edges) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(geom, 25), new THREE.LineBasicMaterial({ color: 0x1d2026, transparent: true, opacity: STREG, clippingPlanes: clips })); scene.add(e); return [mesh, e]; }
    return [mesh];
  };
  const ext = m.walls.filter((w) => w.type !== "int" || w.facade), int = m.walls.filter((w) => w.type === "int" && !w.facade), wallObjs = [], itemObjs = [];   // "facade" = husets ydervæg over udestuens tag
  const geomFrom = (pos) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; };
  const facesToPos = (mesh, group, out = []) => {
    for (const fi of mesh.groups[group] || []) {
      const p = mesh.faces[fi].v.map((i) => mesh.vertices[i]);
      const tri = (a, c, d) => { for (const q of [a, c, d]) out.push(q[0], q[2], -q[1]); };
      tri(p[0], p[1], p[2]); if (p.length === 4 && p[2] !== p[3]) tri(p[0], p[2], p[3]);
    }
    return out;
  };
  const meshExt = mesh3d({ ...m, walls: ext.length ? ext : m.walls });
  const DZ = designOf(m), hexN = (h) => parseInt(String(h).slice(1), 16), facade = hexN(facadeOf(m).color), coverC = hexN(coverOf(m).color), frameC = hexN(rammeFarve(m)), flat = !m.roof || m.roof.type === "flat";
  // Ydervægge lag for lag (formur, isolering, bagmur …) – synlige når du skærer med snit-skiven
  const KIND = { yder: facade, masonry: 0xb8705a, insulation: 0xf2d15c, concrete: 0xbdbab3, board: 0xf4f4f2, wood: 0xc9a77a, clad: 0xb98a55 };
  const byKind = {};
  const H0 = m.wallHeight || 2600;
  if (m.build && ext.length) {
    for (const w of ext) {
      const ls = vaegLag(m, w), tot = thicknessOf(ls), egen = typeAf(m, w.vt), yder = ls.find((l) => KIND[l.kind] && l.d >= 1);
      let g; try { g = wallGeom(w); } catch { continue; }
      const T = w.thickness || tot, sg = outwardSign(w, m);
      let edge = T / 2;
      for (const l of ls) {
        const t = (l.d / tot) * T, o = edge - t / 2; edge -= t;
        if (!KIND[l.kind] || t < 1) continue;
        const ox = g.nx * sg * o, oy = g.ny * sg * o;
        const ge = gering(m, w), fyld = l === yder ? t / 2 - 2 : 0, eS = ge?.[0] != null ? ge[0] * sg * o : o + fyld, eE = ge?.[1] != null ? ge[1] * sg * o : o + fyld;   // formuren går helt ud i hjørnet
          // skrå hjørner: hvert lag går i gering
        const lw = { x1: w.x1 + ox - g.ux * eS, y1: w.y1 + oy - g.uy * eS, x2: w.x2 + ox + g.ux * eE, y2: w.y2 + oy + g.uy * eE, thickness: t, type: "ext", gering: ge || [0, 0], ...(w.z0 ? { z0: w.z0 } : {}), ...(w.h ? { h: w.h } : {}), openings: (w.openings || []).map((op) => ({ ...op, pos: op.pos + eS })) };
        try { facesToPos(mesh3d({ walls: [lw], wallHeight: H0, slab: false, roof: { type: "flat", overhang: 0 } }), "wall", byKind[l === yder ? (egen && VR.egenFacade(m, w) ? `#${l.mat}` : "yder") : l.kind] ||= []); } catch {}   // en væg i et andet materiale end resten af facaden får sin egen farve
      }
    }
    for (const [k, pos] of Object.entries(byKind)) if (k[0] === "#") wallObjs.push(...addMesh(geomFrom(pos), mat(hexN(VMAT[k.slice(1)].farve), { roughness: 0.9 })));
    else wallObjs.push(...addMesh(geomFrom(pos), (KIND[k] === facade ? facadeMat : mat)(KIND[k], { roughness: k === "insulation" ? 1 : 0.92 }), false)); // facaden får struktur fra materialet – ikke streger ved hver panelsamling
  } else wallObjs.push(...addMesh(geomFrom(facesToPos(meshExt, "wall")), facadeMat(facade, { roughness: 0.95 })));
  if (int.length) wallObjs.push(...addMesh(geomFrom(facesToPos(mesh3d({ ...m, walls: int, slab: false }), "wall")), mat(MAT.int), false));   // ingen streger ved samlingerne
  scene.add(vaegkrone(THREE, stacked(m).walls, H0, mat(0x43464a, { roughness: 0.9 })));
  // Nye vægge (tilbygning) med rød fase-signatur ovenpå
  const nyW = m.walls.filter((w) => w.phase === "ny"), phaseObjs = [];
  if (nyW.length) try {
    const g = geomFrom(facesToPos(mesh3d({ walls: nyW, wallHeight: H0, slab: false, roof: { type: "flat", overhang: 0 } }), "wall"));
    const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xe0574f, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide, clippingPlanes: clips }));
    o.renderOrder = 3; scene.add(o); phaseObjs.push(o);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: 0xb42318, clippingPlanes: clips })); scene.add(e); phaseObjs.push(e);
  } catch {}
  const RUM = [];   // rum i stueetagen: lister og spots under loftet (rum-3d.js)
  // Sokkel og gulve pr. rum
  for (const part of m.annex || m.roofParts ? roofGroups(m) : [m]) {
    // soklen følger husets rigtige form: én blok pr. del (ikke en plade i det tomme hjørne af et L-hus)
    const t2 = (ext[0]?.thickness || 300) / 2, pl = roofPlan(part), pb0 = bounds({ walls: part.walls.filter((w) => w.type !== "int") });
    if (pl?.fri) { const K = forskyd(pl.poly, t2 + 20), sh = new THREE.Shape(K.map((p) => new THREE.Vector2(p[0], p[1]))), sok = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 260, bevelEnabled: false }), mat(0x86827a, { roughness: 1 })); sok.rotation.x = -Math.PI / 2; sok.position.y = -270; sok.receiveShadow = true; scene.add(sok); continue; }
    for (const r of pl ? pl.parts : slabRects(part) || [{ x0: pb0.minX, y0: pb0.minY, x1: pb0.maxX, y1: pb0.maxY }]) {
      const w0 = r.x1 - r.x0 + 2 * t2 + 40, d0 = r.y1 - r.y0 + 2 * t2 + 40;
      const sok = new THREE.Mesh(new THREE.BoxGeometry(w0, 260, d0), mat(proOf(m).sokkel.h ? hexN(proOf(m).sokkel.farve) : 0x86827a, { roughness: 1 })); sok.position.set((r.x0 + r.x1) / 2, -140, -(r.y0 + r.y1) / 2); sok.receiveShadow = true; scene.add(sok);
    }
  }
  try {
    // Gulv og vægge pr. rum i de valgte overflader (finishes.js): planker, sildeben og klinker i rigtigt mål, maling og fliser på væggene
    for (let e = 0; e < floorsOf(m); e++) { const mv = mPlan._stacked ? m : levelView(mPlan, e), dz = e * (Hf + DECK); if (e && mPlan._stacked) break;   // alle etager får færdige vægge og gulve
    for (const r of FIN.numbered(detectRooms(mv, 100))) {
      const f = FIN.finishOf(m, r.name); if (!e) RUM.push({ navn: r.name, type: f.type, b: r.rects?.length === 1 ? r.rects[0] : r.bbox, skins: FIN.wallSkins(mv, r, Hf) });
      const gm = floorMat(THREE, f.G, { clippingPlanes: clips });
      const Q = r.rects?.length ? r.rects : [r.bbox];
      if (e) { for (const d of deckPlates(m).filter((d) => d.k === e)) for (const c of d.rects) for (const q of Q) { const x0 = Math.max(c.x0, q.x0 - 50), x1 = Math.min(c.x1, q.x1 + 50), y0 = Math.max(c.y0, q.y0 - 50), y1 = Math.min(c.y1, q.y1 + 50); if (x1 - x0 < 30 || y1 - y0 < 30) continue; const fl = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), gm); fl.rotation.x = -Math.PI / 2; fl.position.set((x0 + x1) / 2, dz + 10, -(y0 + y1) / 2); fl.receiveShadow = true; fl.userData.rum = r.name; scene.add(fl); } }   // øvre etage: kun hvor der er dæk (hul ved trappen)
      else if (r.poly) { const fl = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(forskyd(r.poly, 50).map((p) => new THREE.Vector2(p[0], p[1])))), gm); fl.rotation.x = -Math.PI / 2; fl.position.y = 6; fl.receiveShadow = true; fl.userData.rum = r.name; scene.add(fl); }
      else for (const q of Q) { const fl = new THREE.Mesh(new THREE.PlaneGeometry(q.x1 - q.x0 + 100, q.y1 - q.y0 + 100), gm); fl.rotation.x = -Math.PI / 2; fl.position.set((q.x0 + q.x1) / 2, 6, -(q.y0 + q.y1) / 2); fl.receiveShadow = true; fl.userData.rum = r.name; scene.add(fl); }
      for (const k of FIN.wallSkins(mv, r, Hf)) {
        const ns = k.side === "n" || k.side === "s", sk = new THREE.Mesh(new THREE.PlaneGeometry(k.b - k.a, k.z1 - k.z0), wallMat(THREE, f.V, { clippingPlanes: clips }, ns));
        if (k.side === "skraa") { const c = (k.a + k.b) / 2; sk.position.set(k.p[0] + k.u[0] * c, (k.z0 + k.z1) / 2, -(k.p[1] + k.u[1] * c)); sk.rotation.y = Math.atan2(k.n[0], -k.n[1]); }
        else if (ns) sk.position.set((k.a + k.b) / 2, (k.z0 + k.z1) / 2, -k.fast); else { sk.rotation.y = Math.PI / 2; sk.position.set(k.fast, (k.z0 + k.z1) / 2, -(k.a + k.b) / 2); }
        sk.position.y += dz; sk.receiveShadow = true; sk.userData.rum = r.name; scene.add(sk);
      }
    } }
  } catch (e) { console.warn("rum:", e); addMesh(geomFrom(facesToPos(meshExt, "slab")), mat(MAT.slab), false); }
  // Etagedæk mellem etagerne – med hul dér, hvor trappen kommer op – og trægulv ovenpå
  try {
    for (const d of deckPlates(m)) for (const r of d.rects) {
      const w0 = r.x1 - r.x0, d0 = r.y1 - r.y0, dk0 = new THREE.Mesh(new THREE.BoxGeometry(w0, d.z1 - d.z0, d0), mat(0xf6f4ef, { roughness: 0.95, emissive: 0xf7f3ea, emissiveIntensity: 0.12 })); dk0.position.set((r.x0 + r.x1) / 2, (d.z0 + d.z1) / 2, -(r.y0 + r.y1) / 2); dk0.castShadow = dk0.receiveShadow = true; scene.add(dk0);
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(w0, d0), wood(THREE, { clippingPlanes: clips })); fl.rotation.x = -Math.PI / 2; fl.position.set((r.x0 + r.x1) / 2, d.z1 + 5, -(r.y0 + r.y1) / 2); fl.receiveShadow = true; scene.add(fl);
    }
  } catch (e) { console.warn("etagedæk", e); }
  // Møbler og inventar (cad-3d-parts.js) – på alle etager; trappen når op til næste gulv
  const lavMoebel = (t) => { const c = ITEMS[t.type], w = t.w || c.w, d = t.d || c.d, o = furniture(THREE, { ...t, w, d, vinduer: t.type === "koekken" && !t.floor ? vinduerBag(m.walls, t, d) : null }, { ...c }, mat, FIN.palOf(m)); try { samlGruppe(THREE, o); } catch {} o.userData.form = `${t.type}|${w}|${d}${t.fam || t.type === "egen" ? `|${t.h}|${t.fam || ""}|${JSON.stringify(t.p || "")}` : ""}`; return o; };
  for (const t of [...MLAGF.synlige(m).map((x) => ({ ...x, floor: 0, z: x.z || 0 })), ...MLAGF.synlige(m, upperItems(m))]) {
    const c = ITEMS[t.type]; if (!c) continue;
    const q = ((t.rot || 0) % 180) === 90, h = t.type === "trappe" ? 1200 : t.h || c.h, tw = t.w || c.w, td = t.d || c.d;
    if (t.type !== "trappe") { const o = lavMoebel(t); o.position.set(t.x, t.z + 8, -t.y); o.rotation.y = ((t.rot || 0) * Math.PI) / 180; if (!t.floor && t.id) { o.userData.itemId = t.id; o.userData.laast = MLAGF.laast(m, t); } scene.add(o); itemObjs.push(o); continue; }
    const [vx, vy] = stairDir(t), sg = vx + vy, n = stairSteps(stairRise(m, t.floor)), rise = stairRise(m, t.floor) / n, sm = mat(0xb08a5e, { roughness: 0.7 });
    for (let i = 0; i < n; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(q ? td / n : tw, 40, q ? tw : td / n), sm); const along = sg * (-td / 2 + (i + 0.5) * td / n); st.position.set(t.x + (q ? along : 0), t.z + rise * (i + 1) - 20, -t.y - (q ? 0 : along)); st.castShadow = st.receiveShadow = true; scene.add(st); }
    // Vanger langs trappen, så den læses som én trappe og ikke løse brædder
    for (const sd of [-1, 1]) { const L = Math.hypot(td, rise * n), v = new THREE.Mesh(new THREE.BoxGeometry(q ? L : 40, 220, q ? 40 : L), sm); v.position.set(t.x + (q ? 0 : sd * (tw / 2 - 20)), t.z + (rise * n) / 2 - 40, -t.y - (q ? sd * (tw / 2 - 20) : 0)); const a = Math.atan2(rise * n, td); if (q) v.rotation.z = a * sg; else v.rotation.x = a * sg; v.castShadow = true; scene.add(v); }
  }
  // Terrasse og indkørsel på grunden (site-elements.js)
  for (const e of siteParts(m)) {
    const w0 = e.x1 - e.x0, d0 = e.y1 - e.y0, ter = e.type === "terrasse", top = ter ? -20 : -125, o = new THREE.Mesh(new THREE.BoxGeometry(w0, ter ? 130 : 30, d0), mat(e.mat ? e.color : ter ? 0xb08a5e : 0x8f8f8a, { roughness: ter ? 0.75 : 0.95 }));
    o.position.set((e.x0 + e.x1) / 2, top - (ter ? 65 : 15), -(e.y0 + e.y1) / 2); o.receiveShadow = true; o.castShadow = ter; o.userData.deco = true; scene.add(o);
    if (e.mat) { const fl = new THREE.Mesh(new THREE.PlaneGeometry(w0, d0), udeFlade(THREE, e, w0, d0)); fl.rotation.x = -Math.PI / 2; fl.position.set(o.position.x, top + 3, o.position.z); fl.receiveShadow = true; fl.userData.deco = true; scene.add(fl); }
    else if (ter) { const fl = new THREE.Mesh(new THREE.PlaneGeometry(w0, d0), wood(THREE, { clippingPlanes: clips })); fl.rotation.x = -Math.PI / 2; fl.position.set(o.position.x, top + 3, o.position.z); fl.receiveShadow = true; fl.userData.deco = true; scene.add(fl); }
  }
  // Planlagte træer, bede og havebord (udeareal.js) – samme plads som på situationsplanen
  const UDE = OBJ.erInde(m) || !medHave ? { have: false } : udeplan(m);
  if (UDE.have) {
    UDE.traeer.forEach((q, i) => { const t = tree(THREE, q.h, i + 1); t.position.set(q.x, -150, -q.y); scene.add(t); });
    const muld = mat(0x4a3b2c, { roughness: 1 }), FARVER = [0x8f9f78, 0x64823f, 0x8f7fb8, 0x7d9a55], bunker = FARVER.map(() => []);
    UDE.bede.forEach((q, k) => { const w = q.x1 - q.x0, d = q.y1 - q.y0, o = new THREE.Mesh(new THREE.BoxGeometry(w, 60, d), muld); o.position.set((q.x0 + q.x1) / 2, -135, -(q.y0 + q.y1) / 2); o.receiveShadow = true; o.userData.deco = true; scene.add(o); const lang = Math.max(w, d), n = Math.max(2, Math.round(lang / 380)); for (let i = 0; i < n; i++) { const s = 200 + ((i * 7 + k * 3) % 5) * 34, u = (i + 0.5) / n, side = ((i * 5) % 3 - 1) * 110; bunker[(Math.floor(i / 2) + k) % 4].push([w > d ? q.x0 + w * u : (q.x0 + q.x1) / 2 + side, -120 + s * 0.75, -(w > d ? (q.y0 + q.y1) / 2 + side : q.y0 + d * u), s]); } });
    bunker.forEach((K, i) => { if (K.length) scene.add(loev(THREE, K, { pr: 16, str: 0.75, farve: FARVER[i], seed: i + 3 })); });
    for (const e of UDE.dele) { const h = havebord(e); if (!h) continue; const tr = mat(0x9b7650, { roughness: 0.8 }), k = (x, y, z, w, d, hh) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), tr); o.position.set(x, z + hh / 2, -y); o.castShadow = o.receiveShadow = true; o.userData.deco = true; scene.add(o); }; for (const [x0, y0, z0, x1, y1, z1] of havemoebler(h)) k((x0 + x1) / 2, (y0 + y1) / 2, z0, x1 - x0, y1 - y0, z1 - z0); }
  }
  // Tag med tykkelse – ét tag for huset og ét for en evt. tilbygning
  const roofParts = [], gpos = [], lpos = [];   // gpos: gavltrekanter (følger taget), lpos: mure på lave fløje (bliver stående)
  const tri = (a, c, d) => { for (const q of [a, c, d]) gpos.push(q[0], q[2], -q[1]); };
  const roofModels = m.roof?.ingen ? [] : m.annex || m.roofParts ? roofGroups(m).filter((x) => x?.walls?.length) : tagModeller(m);
  for (const rmod of roofModels) {
    const rext = rmod.walls.filter((w) => w.type !== "int"), me = rmod === m ? meshExt : mesh3d({ ...rmod, walls: rext });
    const rflat = !rmod.roof || rmod.roof.type === "flat", bR = bounds({ walls: rext });
    // Tag med tykkelse: tagflade, underside (udhæng) og sternbræt rundt om
    {
      const rl = m.build ? layersOf(m.build, "roof") : [];
      const tR = rflat ? Math.max(250, thicknessOf(rl)) : Math.max(220, rl.filter((l) => l.vent || l.rafter).reduce((t, l) => t + l.d, 0));
      const top = [], under = [], side = [], kant = new Map(), loeft = roofPlan(rmod)?.fri && !rflat ? tagLoeft(me, tR) : null; let sten = false;
      const strå = coverOf(m).pattern === "thatch", vk = (z) => z.map((w) => Math.round(w / 5)).join(), delt = new Map(), ryg = new Set(), FL = (me.groups.roof || []).map((fi) => me.faces[fi].v.map((i) => me.vertices[i])), ind = (a, b, fk) => { const M = [0, 1, 2].map((i) => (a[i] + b[i]) / 2); return FL.some((P, x) => x !== fk && P.some((c, i) => { const d = P[(i + 1) % P.length], e = [0, 1, 2].map((q) => d[q] - c[q]), l = Math.hypot(...e); if (l < 5) return false; const t = Math.max(0, Math.min(1, [0, 1, 2].reduce((s, q) => s + (M[q] - c[q]) * e[q], 0) / (l * l))); return Math.hypot(...[0, 1, 2].map((q) => c[q] + e[q] * t - M[q])) < 9; })); };   // ved rygningen mødes de to tagflader i én spids
      for (const fi of me.groups.roof || []) { const p = me.faces[fi].v.map((i) => me.vertices[i]); p.forEach((a, k) => { const c = p[(k + 1) % p.length], A = vk(a), C = vk(c); if (A === C || Math.abs(a[2] - c[2]) > 5) return; const id = [A, C].sort().join("|"); if (delt.has(id)) { ryg.add(A); ryg.add(C); } delt.set(id, 1); }); }
      for (const [fk, fi] of (me.groups.roof || []).entries()) {
        let p = me.faces[fi].v.map((i) => me.vertices[i]);
        p = p.filter((q, k) => p.findIndex((z) => z[0] === q[0] && z[1] === q[1] && z[2] === q[2]) === k);
        if (p.length < 3) continue;
        const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const L = Math.hypot(...n) || 1; n = n.map((x) => x / L); if (n[2] < 0) n = n.map((x) => -x);
        const q = p.map((a) => (loeft ? loeft.op(a, n) : ryg.has(vk(a)) && n[2] > 0.3 ? [a[0], a[1], a[2] + tR / n[2]] : [a[0] + n[0] * tR, a[1] + n[1] * tR, a[2] + n[2] * tR]));
        const push = (arr, A, B, C) => { for (const z of [A, B, C]) arr.push(z[0], z[2], -z[1]); };
        for (let k = 1; k < p.length - 1; k++) { push(top, q[0], q[k], q[k + 1]); push(under, p[0], p[k], p[k + 1]); }
        for (let k = 0; k < p.length; k++) { const a1 = p[k], a2 = p[(k + 1) % p.length], b1 = q[k], b2 = q[(k + 1) % p.length], inde = ind(a1, a2, fk); if (!loeft?.delt(a1, a2) && !(inde && ryg.has(vk(a1)) && ryg.has(vk(a2)))) { push(side, a1, a2, b2); push(side, a1, b2, b1); } const id = [a1, a2].map((z) => z.map((w) => Math.round(w / 5)).join()).sort().join("|"), mid = p.reduce((s, z) => [s[0] + z[0] / p.length, s[1] + z[1] / p.length], [0, 0]); if (kant.has(id) || inde) kant.set(id, null); else kant.set(id, { a: b1, b: b2, mid }); }
      }
      const fladen = addMesh(geomFrom(top), (coverOf(m).pattern === "pv" || rflat ? mat : (c, o) => roofMat(c, o, coverOf(m).pattern === "seam", strå))(coverC, { roughness: coverOf(m).pattern === "seam" || coverOf(m).pattern === "pv" ? 0.45 : 0.85, metalness: coverOf(m).pattern === "seam" ? 0.35 : 0 })); roofParts.push(...fladen);
      { const cp = coverOf(m), slags = { tile: /tegl/i.test(cp.navn) ? "vinge" : "beton", slate: "skifer", wave: "boelge" }[cp.pattern];   // rigtige sten, én for én
        if (slags && !rflat && !quick && OMG.stil === "virkelig") try { const o = tagsten(THREE, top, { farve: coverC, slags, clips, blank: /glaser/i.test(cp.navn), fin: !roer }); if (o) { sten = true; fladen[0].material.color.multiplyScalar(0.35); for (const q of o) { scene.add(q); roofParts.push(q); } } } catch (e) { console.warn("tagsten", e); } }
      roofParts.push(...addMesh(geomFrom(under), mat(0xe8e2d6), false));
      roofParts.push(...addMesh(geomFrom(side), strå ? mat(0x6f5f45, { roughness: 1 }) : mat(rflat && (rmod.roof?.overhang ?? 400) <= 60 ? facadeOf(m).color : 0xf4f1ea), false));
      // Tagrender, nedløbsrør og rygningssten (fra tagplanen)
      if (me.marks && !rflat) {
        const V3 = (q) => new THREE.Vector3(q[0], q[2], -q[1]), up = new THREE.Vector3(0, 1, 0);
        const rod = (A, B, r, material, seg = 12, r2 = null) => { const a3 = V3(A), b3 = V3(B), d = b3.clone().sub(a3), L = d.length(); if (L < 40) return; const o = new THREE.Object3D(); o.position.copy(a3).add(b3).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(up, d.normalize()); o.updateMatrix(); TK.laeg(new THREE.CylinderGeometry(r2 ?? r, r, L, seg), material, o.matrix); }, TK = samler(THREE);
        const zinc = mat(((c) => (c === "#9aa0a6" ? 0x77746e : hexN(c)))(detaljeFarve(m, "rende")), { roughness: 0.6, metalness: 0.2 }), capC = (() => { const f = new THREE.Color(coverC), g = f.r * 0.3 + f.g * 0.59 + f.b * 0.11; return f.lerp(new THREE.Color(g * 1.06, g, g * 0.92), 0.4).multiplyScalar(0.72); })(), capM = mat(capC, { roughness: 0.85 }), ohR = rmod.roof?.overhang ?? 400, tW = (ext[0]?.thickness || 300) / 2;
        const pv = ((rmod.roof?.pitch ?? 30) * Math.PI) / 180, go = tR * Math.sin(pv) + 58, gz = tR * Math.cos(pv) - 42, listM2 = mat(0xe9e6de, { roughness: 0.75 });   // renden sidder lige under tagfoden
        // Gavlkanter: afdækning i tagets farve og et vindskedebræt uden på
        if (OMG.stil === "virkelig" && !strå) for (const k of kant.values()) if (k && Math.abs(k.a[2] - k.b[2]) > 150) { const A = V3(k.a), B = V3(k.b), u2 = A.clone().add(B).multiplyScalar(0.5).sub(V3([k.mid[0], k.mid[1], 0])); u2.y = 0; const bd = [braet(THREE, A, B, 100, sten ? 92 : 50, capM, { ud: u2, ds: -14, op: sten ? 34 : 12 }), braet(THREE, A, B, 24, tR * 0.62, listM2, { ud: u2, ds: 12, op: -tR * 0.36 })]; for (const o of bd) { scene.add(o); roofParts.push(o); } }
        if (!strå) for (const e of me.marks.eave || []) {   // stråtag har ingen tagrende
          const [ox, oy] = e.out, sh = (q, k, dz) => [q[0] + ox * k, q[1] + oy * k, q[2] + dz];
          { const o = rende(THREE, V3(sh(e.a, go, gz)), V3(sh(e.b, go, gz)), new THREE.Vector3(ox, 0, -oy), 62, zinc); scene.add(o); roofParts.push(o); }   // tagrende
          const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), ux = (e.b[0] - e.a[0]) / (L || 1), uy = (e.b[1] - e.a[1]) / (L || 1);
          for (let k = 250; k < L - 100; k += 600) { const q = [e.a[0] + ux * k, e.a[1] + uy * k, Math.min(e.a[2], e.b[2])], c = sh(q, go, gz - 4); const o = rende(THREE, V3([c[0] - ux * 13, c[1] - uy * 13, c[2]]), V3([c[0] + ux * 13, c[1] + uy * 13, c[2]]), new THREE.Vector3(ox, 0, -oy), 68, zinc); scene.add(o); roofParts.push(o); }   // rendejern
          if (L < 2500) continue;
          for (const [q, sgn] of [[e.a, 1], [e.b, -1]]) {                                       // nedløb ved hver ende, ned langs muren
            const ind = Math.max(300, ohR + 160), g0 = [q[0] + ux * sgn * ind + ox * go, q[1] + uy * sgn * ind + oy * go, q[2] + gz - 50], wallD = Math.max(60, ohR - tW - 60);
            const p0 = [g0[0] - ox * (go + wallD), g0[1] - oy * (go + wallD), q[2] - 380], g1 = [g0[0], g0[1], q[2] - 50], z2 = q[2] - 50 - Math.min(260, (go + wallD) * 0.7);
            rod(g0, g1, 38, zinc); rod(g1, [p0[0], p0[1], z2], 38, zinc); rod([p0[0], p0[1], z2], [p0[0], p0[1], 60], 38, zinc);
            for (const z of [z2 - 260, (z2 + 60) / 2, 320]) rod([p0[0], p0[1], z], [p0[0], p0[1], z + 45], 43, zinc); for (const j of [g1, [p0[0], p0[1], z2]]) { const k = new THREE.Mesh(new THREE.SphereGeometry(39, 14, 10), zinc); k.position.copy(V3(j)); k.castShadow = true; scene.add(k); roofParts.push(k); }   // rørholdere og bøjninger
          }
        }
        // Lukket udhæng: underbræt fra sternen ind til muren, så man ikke ser ind i murkronen
        const soff = [], pushT = (A, B, C) => { for (const z of [A, B, C]) soff.push(z[0], z[2], -z[1]); };
        for (const e of me.marks.eave || []) {
          const [ox, oy] = e.out, k = Math.max(0, ohR - tW), z = Math.min(e.a[2], e.b[2]) + 4;
          const A = [e.a[0], e.a[1], z], B = [e.b[0], e.b[1], z], C = [e.b[0] - ox * k, e.b[1] - oy * k, z], D2 = [e.a[0] - ox * k, e.a[1] - oy * k, z];
          pushT(A, B, C); pushT(A, C, D2); for (const [q, D] of [[A, D2], [B, C]]) if (!(me.marks.eave || []).some((f) => f !== e && [f.a, f.b].some((z2) => Math.hypot(z2[0] - q[0], z2[1] - q[1]) < 8))) pushT(q, D, [D[0], D[1], D[2] + k * Math.tan(pv)]);   // enden af det lukkede udhæng ved gavlen
        }
        if (soff.length) roofParts.push(...addMesh(geomFrom(soff), mat(0xf4f1ea, { roughness: 0.9 }), false));
        // Tagstensrækker: lægtelinjerne fra tagplanen lagt på tagfladens overside (tR målt vinkelret ⇒ tR/cos lodret)
        if (me.lines?.roof?.length && coverOf(m).pattern === "pv") {   // tagsten og false har rigtig dybde i materialet
          const kz = tR / Math.cos(((rmod.roof?.pitch ?? 30) * Math.PI) / 180) + 4, lp = [];
          for (const L of me.lines.roof) lp.push(L[0], L[2] + kz, -L[1], L[3], L[5] + kz, -L[4]);
          const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
          const ls = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: new THREE.Color(coverC).multiplyScalar(0.55), transparent: true, opacity: 0.7, clippingPlanes: clips }));
          scene.add(ls); roofParts.push(ls);
        }
        for (const r of [...(me.marks.ridge || []), ...(me.marks.hip || [])]) { const lift = tR / Math.cos(pv) + (sten ? 38 : -20); if (sten) { const o = rygning(THREE, V3([r.a[0], r.a[1], r.a[2] + lift]), V3([r.b[0], r.b[1], r.b[2] + lift]), capC, clips); scene.add(o); roofParts.push(o); } else rod([r.a[0], r.a[1], r.a[2] + lift - (strå ? 90 : 30)], [r.b[0], r.b[1], r.b[2] + lift - (strå ? 90 : 30)], strå ? 190 : 80, strå ? mat(0x4d4334, { roughness: 1 }) : capM, 14); } // rygning/grater
        for (const o of TK.meshes()) { scene.add(o); roofParts.push(o); }
      }
    }
    // Gavltrekanter (væggen op under taget) for sadel- og pulttag
    const rf = rmod.roof || {}, t2 = (ext[0]?.thickness || 300) / 2, tanP = Math.tan(((rf.pitch ?? 30) * Math.PI) / 180);
    const b = bR, ridgeX = rf.ridgeAxis === "x" || (!rf.ridgeAxis && b.w >= b.d);
    if (me.roofPlanned) { // gavle og sidevægge kommer fra tagplanen (én pr. tagdel, i facadens plan)
      for (const fi of me.groups.wall || []) { const p = me.faces[fi].v.map((i) => me.vertices[i]); if (!me.faces[fi].lav && !p.some((q) => q[2] > H0 + 1)) continue; const T3 = me.faces[fi].lav ? (...T) => { for (const q of T) lpos.push(q[0], q[2], -q[1]); } : tri; T3(p[0], p[1], p[2]); if (p[2] !== p[3]) T3(p[0], p[2], p[3]); }
    } else if (rf.type === "gable" || !rf.type) {
      const oh = rf.overhang ?? 400, e = Math.max(0, tanP * (oh - t2));
      const gable = (P0, P1, apex) => { const [a, c] = [P0, P1], a2 = [a[0], a[1], H0 + e], c2 = [c[0], c[1], H0 + e]; tri(a, c, c2); tri(a, c2, a2); tri(a2, c2, apex); };
      if (ridgeX) { const yc = (b.minY + b.maxY) / 2, zr = H0 + tanP * (b.d / 2 + oh);
        for (const x of [b.minX - t2, b.maxX + t2]) gable([x, b.minY - t2, H0], [x, b.maxY + t2, H0], [x, yc, zr]); }
      else { const xc = (b.minX + b.maxX) / 2, zr = H0 + tanP * (b.w / 2 + oh);
        for (const y of [b.minY - t2, b.maxY + t2]) gable([b.minX - t2, y, H0], [b.maxX + t2, y, H0], [xc, y, zr]); }
    } else if (rf.type === "mono" || rf.type === "shed") {
      if (ridgeX) { for (const x of [b.minX - t2, b.maxX + t2]) tri([x, b.minY - t2, H0], [x, b.maxY + t2, H0], [x, b.maxY + t2, H0 + tanP * (b.d + (rf.overhang ?? 400) + t2)]); }
      else { for (const y of [b.minY - t2, b.maxY + t2]) tri([b.minX - t2, y, H0], [b.maxX + t2, y, H0], [b.maxX + t2, y, H0 + tanP * (b.w + (rf.overhang ?? 400) + t2)]); }
    }
  }
  if (lpos.length) wallObjs.push(...addMesh(geomFrom(lpos), facadeMat(facade, { roughness: 0.95 })));
  if (gpos.length) { const G = addMesh(geomFrom(gpos), facadeMat(facade, { roughness: 0.95 })); wallObjs.push(...G); roofParts.push(...G); }   // tages taget af, går gavlene med – ellers står de som skærme foran rummene
  // Vinduer med karm, glas og sålbænk; døre med karm og dørblad
  const murM = Object.keys(proOf(m).sider || {}).length || OMG.stil !== "virkelig" ? null : facadeMat(facade, { roughness: 0.95 });   // lysningen har samme sten som muren
  const glass = glassM = new THREE.MeshPhysicalMaterial({ color: OMG.stil === "virkelig" ? 0x10161a : 0x9cc7e6, transparent: true, opacity: OMG.stil === "virkelig" ? 0.62 : 0.36, roughness: 0.02, metalness: 0, ior: 1.7, specularIntensity: 1, side: THREE.DoubleSide, clippingPlanes: clips });
  let rumK = null; const rumVed = (x, y) => { rumK ??= (() => { try { return detectRooms(m, 100); } catch { return []; } })(); return rumK.find((q) => (q.rects?.length ? q.rects : [q.bbox]).some((k) => x >= k.x0 - 60 && x <= k.x1 + 60 && y >= k.y0 - 60 && y <= k.y1 + 60))?.name || ""; };
  { const A = aabninger(THREE, m, { mat, design: DZ, facade, ramme: frameC, doer: hexN(proOf(m).farver.doer || "#4a3a2a"), glas: glass, mur: murM, rumVed, ude: (w) => outwardSign(w, m), inde: OBJ.erInde(m), spring: (o) => o.open && m.meta?.objekt?.slags === "ude" });   // åbent fag i carport og overdækning: ingen dør, karm eller lysning
    for (const o of A.K.meshes()) scene.add(o);
    try { const K = samler(THREE); haengBilleder(THREE, K, m, mat, FIN.palOf(m)); for (const o of K.meshes()) { scene.add(o); billedObjs.push(o); } } catch (e) { console.warn("billeder:", e); } }
  const box = (w, h, d, material, x, y, z, ang) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); o.position.set(x, y, z); o.rotation.y = ang; o.castShadow = true; scene.add(o); return o; };
  const nummerskilt = (k) => { const c = document.createElement("canvas"); c.width = 260; c.height = 200; const x = c.getContext("2d"); x.fillStyle = k.farve; x.fillRect(0, 0, 260, 200); x.fillStyle = "#fff"; x.font = `700 ${k.tekst.length > 3 ? 95 : 130}px system-ui, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(k.tekst, 130, 106); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const o = new THREE.Mesh(new THREE.PlaneGeometry(k.w, k.h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 })), ud = -k.sg * (k.d / 2 + 2); o.position.set(k.x + Math.sin(k.ang) * ud, k.y, k.z + Math.cos(k.ang) * ud); o.rotation.y = k.ang + (k.sg > 0 ? Math.PI : 0); scene.add(o); wallObjs.push(o); };
  // Facadedetaljer: indfatninger, skodder, stik, gesims og hjørnebrædder
  try { const farver = new Map(); const uds = new Map(); for (const k of kasser3d(m, outwardSign)) { if (k.udstyr) { const n = k.farve + (k.glas ? "g" : ""); if (!uds.has(n)) uds.set(n, []); uds.get(n).push(k); if (k.tekst) nummerskilt(k); continue; } if (!farver.has(k.farve)) farver.set(k.farve, mat(hexN(k.farve), { roughness: 0.75 })); const o = box(k.w, k.h, k.d, farver.get(k.farve), k.x, k.y, k.z, k.ang); if (k.slags !== "skodde") wallObjs.push(o); }
    // Udstyret samles i ét net pr. farve, så mange små dele ikke gør visningen tung
    for (const l of uds.values()) { const pos = []; for (const k of l) { const K = krop(k); for (const f of K.faces) for (let q = 2; q < f.length; q++) for (const i of [f[0], f[q - 1], f[q]]) pos.push(K.pts[i][0], K.pts[i][2], -K.pts[i][1]); } const [o] = addMesh(geomFrom(pos), mat(hexN(l[0].farve), l[0].glas ? { roughness: 0.1, transparent: true, opacity: 0.5 } : { roughness: 0.75, side: THREE.DoubleSide }), false); wallObjs.push(o); }
  } catch (e) { console.warn("facadedetaljer:", e); }
  // Udhuse, garager og carporte fra luftfoto/kort – enkle klodser med fladt tag
  for (const u of m.site?.udhuse || []) {
    try {
      // Garage, anneks og udhus med mur og tag (målt farve på fotoet). Carport, overdækning og drivhus er åbne eller af glas
      if (!/carport|overdækning|drivhus/i.test(u.type || "")) { const X = u.pts.map((p) => p[0]), Y = u.pts.map((p) => p[1]), F = naboForm({ ring: u.pts, midt: [(Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2], m2: u.areal || 30, b: { type: /garage|skur|udhus/i.test(u.type || "") ? "garage" : "yes", tag: u.tag || "", ...(u.hus ? { etager: 1 } : {}) } }), co = Math.cos(F.a), si = Math.sin(F.a);
        const net = (tri, mt) => { const P = []; for (let i = 0; i < tri.length; i += 3) P.push(F.c[0] + tri[i] * co - tri[i + 1] * si, tri[i + 2] - 150, -(F.c[1] + tri[i] * si + tri[i + 1] * co)); const o = new THREE.Mesh(geomFrom(P), mt); o.castShadow = o.receiveShadow = true; o.userData.udhus = true; scene.add(o); };
        net(F.vaeg, F.lille ? mat(0x8a7560, { roughness: 0.9, side: THREE.DoubleSide }) : facadeMat(facade, { roughness: 0.95, side: THREE.DoubleSide })); net(F.tag, mat(hexN(u.farve || "#5b5f66"), { roughness: 0.85, side: THREE.DoubleSide })); continue; }
      const shape = new THREE.Shape(u.pts.map(([x, y]) => new THREE.Vector2(x, y)));
      const open = /carport|overdækning/i.test(u.type), hh = u.hus ? 3000 : /garage/i.test(u.type) ? 2500 : open ? 2300 : 2200;
      const g = new THREE.ExtrudeGeometry(shape, { depth: open ? 150 : hh, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      const o = new THREE.Mesh(g, mat(open ? 0x6d6a66 : /drivhus/i.test(u.type) ? 0xbfe3ee : 0xa8a196, { roughness: 0.9, transparent: /drivhus/i.test(u.type), opacity: 0.6 }));
      o.position.y = open ? hh - 150 : 0; o.castShadow = true; o.receiveShadow = true; scene.add(o);
      if (open) for (const [x, y] of u.pts) { const post = new THREE.Mesh(new THREE.BoxGeometry(100, hh, 100), mat(0x6d6a66)); post.position.set(x, hh / 2, -y); scene.add(post); }
    } catch {}
  }
  // Tagvinduer, kviste og gavlvinduer i tagetagen
  if (harLoft(m)) try { const G = new Map(), hex = { ramme: frameC, facade, tag: coverC, stern: 0xf4f1ea }; for (const f of tagflader(m)) { if (!G.has(f.art)) G.set(f.art, []); const L = G.get(f.art); for (let i = 2; i < f.pts.length; i++) for (const p of [f.pts[0], f.pts[i - 1], f.pts[i]]) L.push(p[0], p[2], -p[1]); }
    for (const [art, pos] of G) roofParts.push(...addMesh(geomFrom(pos), art === "glas" ? mat(0x8fb8d8, { roughness: 0.05, metalness: 0.3, side: THREE.DoubleSide }) : mat(hex[art], { roughness: 0.8, side: THREE.DoubleSide }), false)); } catch (e) { console.warn("tagetage i 3D:", e); }
  // Tilvalg: solceller, ovenlys, skorsten, terrasse, overdækning, carport m.m.
  try {
    const ao = new THREE.Group(), hexC = (h) => parseInt(h.slice(1), 16);
    const blk = (p, color, o2 = {}) => {
      const g = p.axis === "y" ? new THREE.BoxGeometry(p.d, p.h, p.w) : new THREE.BoxGeometry(p.w, p.h, p.d);
      const me = new THREE.Mesh(g, mat(color, o2)); me.position.set(p.x, p.z + p.h / 2, -p.y);
      if (p.tilt) { if (p.axis === "y") me.rotation.z = p.tilt; else me.rotation.x = p.tilt; }
      me.castShadow = true; me.receiveShadow = true; ao.add(me); return me;
    };
    const post = (x, y, h, c = 0x6d6a66) => { const o = new THREE.Mesh(new THREE.BoxGeometry(110, h, 110), mat(c)); o.position.set(x, h / 2, -y); o.castShadow = true; ao.add(o); };
    for (const p of addonPlacements(m, b, (ext[0]?.thickness || 300) / 2)) {
      if (p.kind === "pv") blk(p, 0x1c2b3d, { roughness: 0.25, metalness: 0.5 });
      else if (p.kind === "skylight") { blk(p, 0x33373c); blk({ ...p, w: p.w - 120, d: p.d - 120, h: p.h + 10 }, 0x8fb8d8, { roughness: 0.05, metalness: 0.3 }); }
      else if (p.kind === "chimney") blk(p, 0x2d3238, { roughness: 0.6, metalness: 0.4 });
      else if (p.kind === "deck") { blk(p, 0x8b6a45, { roughness: 0.85 }); }
      else if (p.kind === "canopy") { blk(p, 0xbfe3ee, { transparent: true, opacity: 0.45, roughness: 0.1 }); for (const [dx, dy] of [[-1, -1], [1, -1]]) post(p.x + dx * (p.w / 2 - 80), p.y + dy * (p.d / 2 - 80), p.z, 0x3a3f45); }
      else if (p.kind === "carport") { blk({ ...p, z: p.h, h: 180 }, 0x3a3f47); for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) post(p.x + dx * (p.w / 2 - 100), p.y + dy * (p.d / 2 - 100), p.h); }
      else blk(p, hexC(p.color || "#cccccc"));
    }
    scene.add(ao); roofParts.push(...ao.children.filter((o) => o.position.y > (m.wallHeight || 2600)));
  } catch (e) { console.warn("tilvalg:", e); }
  // Have: græsplæne på grunden, hæk langs skellet (ikke mod vejen), terrasse ved havedøren og sti til hoveddøren
  const gardenObjs = []; let terracePt = null;
  try {
    const gadd = (o) => { if (OBJ.erInde(m) || !medHave) return o; o.receiveShadow = true; scene.add(o); gardenObjs.push(o); return o; };
    const gp = m.site?.grundPts;
    if (gp?.length > 2 && medHave && !m.site.udeFraFoto) {
      const lawn = new THREE.ShapeGeometry(new THREE.Shape(gp.map(([x, y]) => new THREE.Vector2(x, y)))); lawn.rotateX(-Math.PI / 2);
      if (OMG.grund) lawn.dispose(); else gadd(new THREE.Mesh(lawn, grass(THREE))).position.y = -150;
      const gcx = gp.reduce((a, p) => a + p[0], 0) / gp.length, gcy = gp.reduce((a, p) => a + p[1], 0) / gp.length, ap = m.site.addrPt;
      let street = -1; if (ap) { let bd = Infinity; gp.forEach((a, i) => { const q = gp[(i + 1) % gp.length], dx = q[0] - a[0], dy = q[1] - a[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((ap[0] - a[0]) * dx + (ap[1] - a[1]) * dy) / L2)), dd = Math.hypot(ap[0] - a[0] - t * dx, ap[1] - a[1] - t * dy); if (dd < bd) { bd = dd; street = i; } }); }
      const hedgeM = new THREE.MeshStandardMaterial({ color: 0x3d6b35, roughness: 1 });
      gp.forEach((a, i) => {
        if (i === street) return; const q = gp[(i + 1) % gp.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L < 1500) return;
        const ux = (q[0] - a[0]) / L, uy = (q[1] - a[1]) / L; let nx = -uy, ny = ux; if (((a[0] + q[0]) / 2 - gcx) * nx + ((a[1] + q[1]) / 2 - gcy) * ny > 0) { nx = -nx; ny = -ny; }
        const h = gadd(new THREE.Mesh(new THREE.BoxGeometry(L - 800, 1300, 650), hedgeM)); h.castShadow = true;
        h.position.set((a[0] + q[0]) / 2 + nx * 450, 500, -((a[1] + q[1]) / 2 + ny * 450)); h.rotation.y = Math.atan2(uy, ux);
      });
    }
    const doors = [];
    for (const w of m.walls) { if (w.type === "int") continue; let g; try { g = wallGeom(w); } catch { continue; } for (const o of w.openings || []) if (o.type === "door") doors.push({ w, g, o, sg: outwardSign(w, m) || 1 }); }
    const hasDeck = (() => { try { return addonPlacements(m, b, 150).some((p) => p.kind === "deck"); } catch { return false; } })();
    const slab = (d, wid, dep, color, hgt = 60) => { const { w, g, o, sg } = d, c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], k = sg * ((w.thickness || 300) / 2 + dep / 2 + 20);
      const me = gadd(new THREE.Mesh(new THREE.BoxGeometry(wid, hgt, dep), paving(THREE, color)));
      me.position.set(c[0] + g.nx * k, -150 + hgt / 2, -(c[1] + g.ny * k)); me.rotation.y = Math.atan2(g.uy, g.ux); return me; };
    const garden = doors.filter((d) => d.o.width >= 1400).sort((a, b2) => b2.o.width - a.o.width)[0], front = doors.find((d) => d.o.width < 1400);
    if (garden) { const { w, g, o, sg } = garden, k = sg * ((w.thickness || 300) / 2 + 1700); terracePt = [w.x1 + g.ux * o.pos + g.nx * k, w.y1 + g.uy * o.pos + g.ny * k]; }
    if (garden && !hasDeck && !UDE.have) { slab(garden, garden.o.width + 2600, 3400, 0xb9b4aa); slab(garden, garden.o.width + 2600, 3400, 0x9d978c, 4).position.y = -85; }
    if (front && !UDE.have) { slab(front, 1300, 6000, 0xd6cdb8, 40); slab(front, 1700, 1000, 0xa09a8f, 120);
      if (OMG.stil === "virkelig" && !quick) { const { w, g, o, sg } = front, k = sg * ((w.thickness || 300) / 2 + 20), P = (du, ud) => [w.x1 + g.ux * (o.pos + du) + g.nx * (k + sg * ud), -30, -(w.y1 + g.uy * (o.pos + du) + g.ny * (k + sg * ud))]; gadd(indgang(THREE, loev, { maatte: P(0, 380), krukke: P(o.width / 2 + 210, 270), ang: Math.atan2(g.uy, g.ux) })); } }
  } catch (e) { console.warn("have:", e); }
  // Nordpil på jorden ved husets hjørne – så solstudie og soltimer kan læses
  let nord = null; try {
    const [nx2, ny2] = northOf(m), ang = Math.atan2(ny2, nx2), Ls = Math.max(700, R * 0.045), ax = b.maxX + Ls * 1.4, ay = b.maxY + Ls * 0.6;
    const sh = new THREE.Shape([new THREE.Vector2(Ls, 0), new THREE.Vector2(-Ls * 0.5, Ls * 0.42), new THREE.Vector2(-Ls * 0.22, 0), new THREE.Vector2(-Ls * 0.5, -Ls * 0.42)]);
    const ag = new THREE.ShapeGeometry(sh); ag.rotateZ(ang); ag.rotateX(-Math.PI / 2);
    const arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0x5b6672, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })); arrow.position.set(ax, -120, -ay); nord = new THREE.Group(); nord.add(arrow); scene.add(nord);
    const c2 = document.createElement("canvas"); c2.width = c2.height = 128; const g2 = c2.getContext("2d"); g2.fillStyle = "#4a5460"; g2.font = "bold 96px system-ui,sans-serif"; g2.textAlign = "center"; g2.textBaseline = "middle"; g2.fillText("N", 64, 70);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c2), transparent: true })); sp.scale.set(Ls * 0.9, Ls * 0.9, 1);
    sp.position.set(ax + nx2 * Ls * 1.6, 300, -(ay + ny2 * Ls * 1.6)); nord.add(sp);
  } catch (e) { console.warn("nordpil:", e); }
  // Grundens skel som linje på terrænet
  if (m.site?.grundPts?.length > 2) {
    const g = new THREE.BufferGeometry().setFromPoints([...m.site.grundPts, m.site.grundPts[0]].map(([x, y]) => new THREE.Vector3(x, -140, -y)));
    const ln = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0xc0392b, dashSize: 600, gapSize: 300 })); ln.computeLineDistances(); scene.add(ln);
  }
  // Terræn
  let ground;
  if (OBJ.erInde(m)) { ground = new THREE.Mesh(new THREE.CircleGeometry(410000, 72), mat(0xd3d6da, { roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -160, cz); ground.receiveShadow = true; scene.add(ground); }
  else { { const k = $("#v3dKilde"); if (k) k.hidden = true; } omg = bygOmgivelser({ THREE, scene, m, clips, b, mark: OMG.grund || OMG.stil !== "virkelig" ? "" : markKode(cx, cz, OMG.v === "luft" ? 122000 : OMG.v === "frit" ? 88000 : 52000), render: () => { applySun(); render(); }, signal: off.signal, status: (s) => omgMenu?.status(s), nabo: (s) => { omgMenu?.nabo(s); const k = $("#v3dKilde"); if (k) k.hidden = s !== "klar"; } }); ground = omg.ground; }
  // Omgivelser på en grund uden rigtige kortdata: et par træer bag huset, så man fornemmer størrelsen
  if (!UDE.have && medHave && OMG.grund && !OBJ.erInde(m)) { const P = grundOf(m), X = P.map((p) => p[0]), Y = P.map((p) => p[1]), gx = [Math.min(...X), Math.max(...X)], gy = [Math.min(...Y), Math.max(...Y)]; [[0.12, 0.88], [0.86, 0.9], [0.1, 0.14]].forEach(([u, w], i) => { const x = gx[0] + (gx[1] - gx[0]) * u, y = gy[0] + (gy[1] - gy[0]) * w; if (!iFlade([x, y], P)) return; const t = tree(THREE, 4600 + i * 500, i + 1); t.position.set(x, -160, -y); scene.add(t); gardenObjs.push(t); }); }
  if (!UDE.have && medHave && !OMG.grund && !OBJ.erInde(m) && !(m.site?.grundPts?.length > 2)) try {
    const mure = ext.filter((w) => !w.z0).flatMap((w) => { let g; try { g = wallGeom(w); } catch { return []; } const sg = outwardSign(w, m) || 1; return [{ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, ud: [g.nx * sg, g.ny * sg], t: w.thickness || 300, aabn: w.openings || [] }]; });
    for (const o of have(THREE, { b, mure, R, loev, tree, kant: OMG.stil === "virkelig" ? rullesten(THREE) : null })) { scene.add(o); gardenObjs.push(o); }
  } catch (e) { console.warn("haven:", e); }

  if (OMG.stil !== "virkelig") wallObjs.forEach((o) => (o.userData.vaeg = true));
  if (OMG.stil !== "virkelig") giStil(THREE, scene, OMG.stil, clips);
  // Studie: himmel, have og græs væk; kun husets skygge på en lys flade
  const alHave = () => [...gardenObjs, ...(omg ? omg.objs.filter((o) => !o.userData.jord) : [])];   // haven og det, man selv har sat ind (Sted)
  let studieOn = false; const flade = new THREE.Mesh(new THREE.PlaneGeometry(R * 40, R * 40), new THREE.ShadowMaterial({ opacity: 0.2, fog: false })); flade.rotation.x = -Math.PI / 2; flade.position.set(cx, -158, cz); flade.receiveShadow = true; flade.visible = false; flade.userData.deco = true; scene.add(flade);
  const studie = (on) => { studieOn = on; sky.visible = ground.visible = !on; flade.visible = on; scene.background = on ? new THREE.Color(0xe6eaee) : null; const have = document.querySelector('.v3d-laymenu [data-v="garden"]')?.getAttribute("aria-pressed") !== "false"; alHave().forEach((o) => (o.visible = !on && have)); omg?.objs.forEach((o) => { if (o.userData.jord) o.visible = !on; }); };
  // Bane-styring (mus + touch)
  // Afstand så hele huset (omskrevet kugle) kan ses både i højden og bredden – også på en smal telefon
  const rad = Math.hypot(b.w, b.d, (m.wallHeight || 2600) * 2) / 2 + (m.roof?.overhang ?? 400), fitFor = (asp) => { const hv = (FOV * Math.PI) / 360, hh = Math.atan(Math.tan(hv) * asp); return Math.max(R * 1.1, (rad / Math.sin(Math.min(hv, hh))) * 1.04); };
  let fitD = fitFor(W / H);
  const ty0 = (m.wallHeight || 2600) * 0.85; let az = 0.82, el = OBJ.erInde(m) ? 0.9 : 0.3, dist = fitD, tx = cx, ty = ty0, tz = cz;
  const camKey = state.settings.cadProjectId || "aktuel";
  if (camMem.key === camKey) { az = camMem.az; el = camMem.el; dist = camMem.z * fitD; tx = cx + camMem.dx; ty = camMem.ty; tz = cz + camMem.dz; }
  let fulgt = null, fin = null; let skyggeNy = true, altidSkygge = false, varmer = false; const render = (kunKamera = false) => { if (varmer) return; renderer.shadowMap.autoUpdate = false; if (fin?.nyeSkygger() || kunKamera !== true || skyggeNy || altidSkygge) renderer.shadowMap.needsUpdate = true; skyggeNy = false;   /* skyggerne regnes kun om, når noget i huset, solen eller snittet er ændret – ikke når kameraet drejer */
    renderer.render(scene, cam); fulgt?.(); fin?.ro(); };   // greb og mål følger kameraet
  // Solstudie og dag/nat: solen står rigtigt for husets placering og nordretning; om natten lyser vinduerne
  const fr = m.site?.frame, ll = fr?.cx ? latLonOfUtm(fr.cx, fr.cy) : { lat: 56.1, lon: 9.5 }, north = northOf(m);
  const MON = ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."];
  const now = new Date(), sunSt = state.settings.sun3d ||= { n: dayOfYear(5, 10), hour: 15 }; void now;   // en sommereftermiddag som standard – "Nu" i Sol-menuen giver dagen i dag
  const cDay = new THREE.Color(0xdbe8f2), cDusk = new THREE.Color(0xf1b98e), cNight = new THREE.Color(0x0b1526), tDay = new THREE.Color(0x4f8fd0), tNight = new THREE.Color(0x040814), gDay = new THREE.Color(0x9fb089);
  const walkNu = () => inner0?.intensity > 0; let inner0 = null, spejl = null, spejlT = 0;
  const applySun = () => { if (spejl) { clearTimeout(spejlT); spejlT = setTimeout(() => { if (off.signal.aborted || sunSt.playing) return; spejl.ny(glassM); render(); }, 350); }
    const p = sunPosition({ n: sunSt.n, hour: sunSt.hour, lat: ll.lat, lon: ll.lon }), d = sunDir(Math.max(p.alt, 2), p.az, north);
    sun.position.set(cx + d[0] * SR * 3, d[2] * SR * 3, cz - d[1] * SR * 3); sun.target.position.set(cx, 0, cz); sun.target.updateMatrixWorld();
    const day = Math.max(0, Math.min(1, (p.alt + 3) / 15)), night = 1 - Math.max(0, Math.min(1, (p.alt + 8) / 10)), dusk = Math.max(0, 1 - Math.abs(p.alt - 3) / 9) * (1 - night);
    sun.intensity = 3.5 * day; sun.color.setHSL(0.09, 0.9 * (1 - day * 0.7), 0.55 + 0.4 * day); hemi.intensity = 0.12 + 0.72 * day + 0.55 * night;   // måneskin, så huset kan ses om natten
    scene.traverse((o) => { const mt = o.material; if (mt && "envMapIntensity" in mt) mt.envMapIntensity = (mt === glassM ? (OMG.stil === "virkelig" ? 1.9 : 1.5) : mt.metalness > 0.2 ? 1 : 0.3) * (0.06 + 0.94 * day); });
    const bg = cNight.clone().lerp(cDay, 1 - night).lerp(cDusk, dusk * 0.7); scene.fog.color.copy(bg);
    { const u = sky.material.uniforms; u.hor.value.copy(bg); u.top.value.copy(tNight).lerp(tDay, day); u.low.value.copy(cNight).lerp(gDay, day); u.sunD.value.set(d[0], d[2], -d[1]); u.sunC.value.copy(sun.color).multiplyScalar(p.alt > -1 ? 0.35 + 0.65 * day : 0); }
    { const u = sky.material.uniforms; u.paP.value = papirBag && !OBJ.erInde(m) ? 1 : 0; if (u.paP.value) u.papir.value.copy(papir(THREE, OMG.stil)).multiplyScalar(0.12 + 0.88 * day); }
    // Vejr: skyer tager solen og giver blødt lys; tåge lukker udsigten
    const vejr = sunSt.vejr || ""; scene.fog.userNear ??= scene.fog.near; scene.fog.userFar ??= scene.fog.far;
    if (vejr) { const g = new THREE.Color(0xb9c0c6).lerp(cNight, night), u = sky.material.uniforms; sun.intensity *= vejr === "sky" ? 0.22 : 0.1; hemi.intensity *= 1.25; u.hor.value.lerp(g, 0.9); u.top.value.lerp(g, 0.85); u.sunC.value.multiplyScalar(0); scene.fog.color.lerp(g, 0.9); }
    scene.fog.near = vejr === "taage" ? R * 0.8 : scene.fog.userNear; scene.fog.far = vejr === "taage" ? R * 6 : scene.fog.userFar;
    { const vs = document.getElementById("v3dVejr"); if (vs) vs.value = vejr; }
    glassM.emissive.setHex(0xffc46b); glassM.emissiveIntensity = night * 1.6; glassM.userData.o = (OMG.stil === "virkelig" ? 0.62 : 0.36) + night * (OMG.stil === "virkelig" ? 0.3 : 0.5); glassM.opacity = walkNu() ? 0.12 : glassM.userData.o;
    const [mo, da] = dateOfDay(sunSt.n), hh = Math.floor(sunSt.hour), mm = Math.round((sunSt.hour - hh) * 60);
    const tx2 = `${da}. ${MON[mo]} kl. ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} · ${p.alt > 0 ? `solen står ${Math.round(p.alt)}° over horisonten mod ${compass(p.az)}` : "solen er nede"}`;
    const el2 = document.getElementById("v3dSunTxt"); if (el2) el2.textContent = tx2;
    const dI = document.getElementById("v3dDay"), hI = document.getElementById("v3dHour"); if (dI) dI.value = sunSt.n; if (hI) hI.value = sunSt.hour;
  };
  let onDay = null;
  const sunSet = (patch) => { Object.assign(sunSt, patch); applySun(); render(); if ("n" in patch) onDay?.(); clearTimeout(sunSt._t); sunSt._t = setTimeout(() => { delete sunSt._t; save("settings"); }, 600); };
  { const dI = document.getElementById("v3dDay"), hI = document.getElementById("v3dHour"), pl = document.getElementById("v3dPlay");
    { const vs = document.getElementById("v3dVejr"); if (vs) vs.onchange = () => sunSet({ vejr: vs.value }); }
    if (dI) dI.oninput = () => sunSet({ n: +dI.value }); if (hI) hI.oninput = () => sunSet({ hour: +hI.value });
    document.querySelectorAll("[data-sun]").forEach((bt) => (bt.onclick = () => { const k = bt.dataset.sun, d2 = new Date(); sunSet(k === "nu" ? { n: dayOfYear(d2.getMonth(), d2.getDate()), hour: d2.getHours() + d2.getMinutes() / 60 } : k === "sommer" ? { n: dayOfYear(5, 21) } : { n: dayOfYear(11, 21) }); }));
    if (pl) pl.onclick = () => { if (sunSt.playing) { sunSt.playing = false; pl.textContent = "▶ Afspil dagen"; return; } sunSt.playing = true; pl.textContent = "⏸ Stop"; let h = 4;
      const step = () => { if (!sunSt.playing || !view3d) return; h += 0.06; if (h > 23) { sunSt.playing = false; pl.textContent = "▶ Afspil dagen"; return; } sunSet({ hour: Math.round(h * 4) / 4 }); requestAnimationFrame(step); }; step(); }; }
  sunSt.playing = false; delete sunSt._t; applySun();
  // Soltimer på grunden: højdekort af alt, der kaster skygge (hus, tag, udhuse, hæk), og direkte sol hvert halve time på dagen
  let heat = null;
  const heatColor = (h) => { const st = [[0, [30, 58, 138]], [3, [14, 165, 233]], [6, [34, 197, 94]], [9, [250, 204, 21]], [12, [249, 115, 22]], [16, [220, 38, 38]]]; let k = 0; while (k < st.length - 2 && h > st[k + 1][0]) k++; const [h0, c0] = st[k], [h1, c1] = st[k + 1], t = Math.max(0, Math.min(1, (h - h0) / (h1 - h0))); return c0.map((v, i) => Math.round(v + (c1[i] - v) * t)); };
  const clearHeat = () => { if (heat?.mesh) { scene.remove(heat.mesh); heat.mesh.geometry.dispose(); heat.mesh.material.map.dispose(); heat.mesh.material.dispose(); } heat = null; const ht = document.getElementById("v3dHeatTxt"); if (ht) ht.hidden = true; };
  const runHeat = async () => {
    const btn = document.getElementById("v3dHeat"), ht = document.getElementById("v3dHeatTxt"); if (btn) btn.textContent = "⏳ Regner …";
    await new Promise((r) => setTimeout(r, 30));
    const tris = [], v = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh || o.userData.deco || !o.castShadow || !o.visible || !o.geometry?.attributes?.position) return;
      const pa = o.geometry.attributes.position, ix = o.geometry.index, P = (i) => { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); return [v.x, -v.z, v.y]; };
      const n = ix ? ix.count : pa.count; for (let i = 0; i + 2 < n; i += 3) tris.push(ix ? [P(ix.getX(i)), P(ix.getX(i + 1)), P(ix.getX(i + 2))] : [P(i), P(i + 1), P(i + 2)]);
    });
    const gp = m.site?.grundPts?.length > 2 ? m.site.grundPts : null, pad = 10000;
    const box = gp ? { x0: Math.min(...gp.map((p) => p[0])), y0: Math.min(...gp.map((p) => p[1])), x1: Math.max(...gp.map((p) => p[0])), y1: Math.max(...gp.map((p) => p[1])) } : { x0: b.minX - pad, y0: b.minY - pad, x1: b.maxX + pad, y1: b.maxY + pad };
    const big = { x0: box.x0 - 25000, y0: box.y0 - 25000, x1: box.x1 + 25000, y1: box.y1 + 25000 }, hf = rasterHeights(tris, big, 400);
    const cell = Math.max(700, Math.ceil(Math.max(box.x1 - box.x0, box.y1 - box.y0) / 70)), nx = Math.ceil((box.x1 - box.x0) / cell), ny = Math.ceil((box.y1 - box.y0) / cell);
    const pin = (x, y) => { if (!gp) return true; let c = false; for (let i = 0, j = gp.length - 1; i < gp.length; j = i++) { const [xi, yi] = gp[i], [xj, yj] = gp[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const pts = [], idx = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = box.x0 + (i + 0.5) * cell, y = box.y0 + (j + 0.5) * cell, k = Math.floor((y - big.y0) / 400) * hf.nx + Math.floor((x - big.x0) / 400); if (!pin(x, y) || hf.h[k] > 300) continue; pts.push([x, y, -100]); idx.push(j * nx + i); }
    const opt = { n: sunSt.n, lat: ll.lat, lon: ll.lon, north, step: 0.5 }, hours = new Array(pts.length); let dayLength = 0;
    for (let a = 0; a < pts.length; a += 300) { const r = sunHours(hf, pts.slice(a, a + 300), opt); r.hours.forEach((h, k) => (hours[a + k] = h)); dayLength = r.dayLength; if (btn) btn.textContent = `⏳ ${Math.round((a / pts.length) * 100)} %`; await new Promise((r2) => setTimeout(r2, 0)); }
    const data = new Uint8Array(nx * ny * 4);
    idx.forEach((q, k) => { const [r, g2, b2] = heatColor(hours[k]); data.set([r, g2, b2, 190], q * 4); });
    clearHeat();
    const tex = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat); tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true; if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    const pg = new THREE.PlaneGeometry(nx * cell, ny * cell); pg.rotateX(-Math.PI / 2);
    const me2 = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    me2.position.set(box.x0 + (nx * cell) / 2, -135, -(box.y0 + (ny * cell) / 2)); me2.renderOrder = 2; scene.add(me2);
    heat = { mesh: me2, n: sunSt.n };
    const avg = hours.length ? hours.reduce((q, h) => q + h, 0) / hours.length : 0, dk1 = (x) => x.toFixed(1).replace(".", ",");
    let tTxt = ""; if (terracePt) { const r = sunHours(hf, [[terracePt[0], terracePt[1], -50]], opt); tTxt = `terrassen <b>${dk1(r.hours[0])} t</b> · `; }
    const [mo, da] = dateOfDay(sunSt.n), MONS = ["jan.", "feb.", "mar.", "apr.", "maj", "jun.", "jul.", "aug.", "sep.", "okt.", "nov.", "dec."];
    if (ht) { ht.hidden = false; ht.innerHTML = `<b>Soltimer ${da}. ${MONS[mo]}</b> (dagen er ${dk1(dayLength)} t): ${tTxt}haven i gns. <b>${dk1(avg)} t</b><span class="v3d-legend"><i style="background:linear-gradient(90deg,#1e3a8a,#0ea5e9,#22c55e,#facc15,#f97316,#dc2626)"></i><small>0</small><small>6</small><small>12</small><small>16 t</small></span>`; }
    if (btn) { btn.textContent = "🌤 Soltimer på grunden"; btn.setAttribute("aria-pressed", "true"); }
    render();
  };
  { const hb = document.getElementById("v3dHeat"); if (hb) hb.onclick = () => (heat ? (clearHeat(), hb.setAttribute("aria-pressed", "false"), render()) : runHeat().catch((e) => { toast("Soltimer: " + e.message); hb.textContent = "🌤 Soltimer på grunden"; })); }
  const sunSet0 = sunSet; let heatT = 0;
  // ny dato → soltimerne regnes igen (kort pause, så skyderen ikke hakker)
  onDay = () => { if (heat) { clearTimeout(heatT); heatT = setTimeout(() => runHeat().catch(() => {}), 400); } }; void sunSet0;
  // Loft (kun synligt når du går rundt indenfor)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.d), mat(0xf7f6f2, { roughness: 1, emissive: 0xf7f3ea, emissiveIntensity: 0.12 }));
  ceiling.rotation.x = Math.PI / 2; ceiling.position.set(cx, Hf - 5, cz); if (floorsOf(m) > 1) ceiling.material.visible = false;   // dækket er loftet, og der skal være hul ved trappen
  ceiling.visible = false; scene.add(ceiling);
  try { const L = loftDele(THREE, RUM, Hf - 5, mat, (r) => { const q = FIN.finishOf(m, r.navn).L; return q?.fald ? q.fald + 4 : 0; }); ceiling.updateMatrix(); L.applyMatrix4(ceiling.matrix.clone().invert()); ceiling.add(L); } catch (e) { console.warn("loft:", e); }   // følger loftet: ses kun indefra
  // Rummenes egne lofter: Troldtekt, lameller, brædder og bjælker (lofte.js). De hænger under det hvide loft og vises sammen med det
  try { for (const r of FIN.numbered(detectRooms(m, 100))) { const L = FIN.finishOf(m, r.name).L; if (L.art === "plan" && L.farve === LOFTE.gips.farve) continue; const lm = loftMat(THREE, L, { painted, floorMat }), y = Hf - 8 - (L.fald || 0), saet = (o) => { o.receiveShadow = true; o.userData.rum = r.name; scene.add(o); ceiling.attach(o); };
    if (r.poly) { const o = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(forskyd(r.poly, 10).map((p) => new THREE.Vector2(p[0], p[1])))), lm); o.rotation.x = -Math.PI / 2; o.position.y = y; saet(o); continue; }
    for (const q of r.rects?.length ? r.rects : [r.bbox]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(q.x1 - q.x0 + 20, q.y1 - q.y0 + 20), lm); o.rotation.x = Math.PI / 2; o.position.set((q.x0 + q.x1) / 2, y, -(q.y0 + q.y1) / 2); saet(o); if (L.art === "bjaelker") for (const j of bjaelker(q)) { const k = new THREE.Mesh(new THREE.BoxGeometry(j.x1 - j.x0, BJAELKE_H, j.y1 - j.y0), mat(L.farve2, { roughness: 0.75 })); k.position.set((j.x0 + j.x1) / 2, y - BJAELKE_H / 2, -(j.y0 + j.y1) / 2); saet(k); } } } } catch (e) { console.warn("lofter", e); }
  const inner = inner0 = new THREE.AmbientLight(0xfff4e6, 0); scene.add(inner);   // lys indenfor, når man går rundt
  let tagVar = null; const lens = (inside) => { if (inside !== !!tagVar) { if (inside) { tagVar = roofParts.map((o) => o.visible); roofParts.forEach((o) => (o.visible = false)); } else { roofParts.forEach((o, i) => (o.visible = tagVar[i])); tagVar = null; } ceiling.castShadow = inside; }   // indenfor skærmer loftet for solen, og udhænget over en vinkel stikker ikke ind i rummet
    glassM.opacity = inside ? 0.12 : glassM.userData.o ?? glassM.opacity; inner.intensity = inside ? 1.9 : 0; cam.fov = inside ? 66 : FOV; cam.updateProjectionMatrix(); };
  if (!quick) fin = skarp(THREE, renderer, scene, cam, { kraft: papirBag ? 0.25 : 1, sun, hemi, rum: inner, inde: () => walk, lofter: (() => { const ud = []; for (const o of [...roofParts, ceiling]) o.traverse((x) => ud.push(x)); return ud; })(), optaget: () => !host.clientWidth || measuring || !!heat || sunSt.playing || off.signal.aborted });   // står billedet stille, bliver det til et arkitektbillede
  // Gå-rundt: kamera i øjenhøjde (1,65 m), træk for at se dig om, pile/hjul/knib for at gå
  let walk = false, wx = cx, wz = cz, yaw = 0, pitch = 0;
  const rumG = new THREE.Group(); rumG.userData.deco = true;
  const rumNavne = () => { rumG.visible = !walk && roofParts.length > 0 && !roofParts.some((o) => o.visible) && document.querySelector('.v3d-laymenu [data-v="navne"]')?.getAttribute("aria-pressed") !== "false"; };
  const update = () => { rumNavne();
    if (walk) {
      pitch = Math.max(-1.2, Math.min(1.2, pitch));
      cam.position.set(wx, 1650, wz); cam.lookAt(wx + Math.cos(yaw) * Math.cos(pitch), 1650 + Math.sin(pitch), wz + Math.sin(yaw) * Math.cos(pitch));
      render(true); return;
    }
    if (!quick) Object.assign(camMem, { key: camKey, az, el, z: dist / fitD, dx: tx - cx, ty, dz: tz - cz });
    el = Math.max(0.03, Math.min(Math.PI / 2 - 0.001, el));
    cam.position.set(tx + Math.cos(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, tz + Math.sin(az) * Math.cos(el) * dist);
    cam.lookAt(tx, ty, tz); render(true);
  };
  let anim = 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, stop = () => { cancelAnimationFrame(anim); anim = 0; };
  /** Glid blødt til en ny vinkel i stedet for at springe. */
  const flyTo = (to) => {
    stop(); const fr0 = { az, el, dist, tx, ty, tz }, t0 = performance.now(), T = calm ? 1 : 520;
    if (to.az != null) { while (to.az - fr0.az > Math.PI) to.az -= 2 * Math.PI; while (to.az - fr0.az < -Math.PI) to.az += 2 * Math.PI; }
    const goal = { ...fr0, ...to }, tick = (now) => {
      const k = Math.min(1, (now - t0) / T), e = 1 - Math.pow(1 - k, 3), v = (n) => fr0[n] + (goal[n] - fr0[n]) * e;
      az = v("az"); el = v("el"); dist = v("dist"); tx = v("tx"); ty = v("ty"); tz = v("tz"); update(); anim = k < 1 ? requestAnimationFrame(tick) : 0;
    }; anim = requestAnimationFrame(tick);
  };
  const cv = renderer.domElement;
  const gaa = (fw, side) => { const lx = b.w / 2 + 15000, lz = b.d / 2 + 15000; wx = Math.max(cx - lx, Math.min(cx + lx, wx + Math.cos(yaw) * fw - Math.sin(yaw) * side)); wz = Math.max(cz - lz, Math.min(cz + lz, wz + Math.sin(yaw) * fw + Math.cos(yaw) * side)); };
  // Går billedet for langsomt, mens man drejer, tegnes det grovere, til man slipper. Så følger huset fingeren
  const fint = Math.min(devicePixelRatio, 2); let groft = renderer.userGroft || fint, snit = 0, foer = 0, bevaeger = false;
  const skarphed = (q) => { if (Math.abs(renderer.getPixelRatio() - q) > 0.01) renderer.setPixelRatio(q); };
  const kamera = mountKamera({ cv, cam, signal: off.signal, rolig: calm, min: 1200, max: () => fitD * 4, hele: () => fitD, graenser: { x0: b.minX - R * 1.4, x1: b.maxX + R * 1.4, z0: -b.maxY - R * 1.4, z1: -b.minY + R * 1.4, hoej: (m.wallHeight || 2600) * 3.5 + R * 0.3 },
    hent: () => ({ az, el, dist, tx, ty, tz }),
    saet(s) { ({ az, el, dist, tx, ty, tz } = s); if (bevaeger) { const t = performance.now(), d = t - foer; foer = t; if (d < 250) { snit = snit ? snit * 0.8 + d * 0.2 : d; if (snit > 27 && groft > 0.75) { groft = Math.max(0.75, groft * 0.8); renderer.userGroft = groft; snit = 0; skarphed(groft); } } } update(); },
    greb(x, y) { const h = hitAt({ clientX: x, clientY: y }); return h && h.distance < Math.max(dist * 2.6, 9000) ? [h.point.x, h.point.y, h.point.z] : null; },
    stop: () => { stop(); fin?.stop(); }, busy: (kunMaal) => measuring || (!kunMaal && (!!omgS?.type || !!traek?.optaget())), laast: () => !!traek?.laast(), walk: () => walk,
    kig(a, p) { yaw += a; pitch += p; update(); }, gaa(f, s) { gaa(f, s); update(); },
    /** Tryk på gulvet: gå derhen. Tryk på en væg eller et møbel: gå hen foran det. */
    gaaTil(x, y) { const h = hitAt({ clientX: x, clientY: y }); if (!h) return; const dx = h.point.x - wx, dz = h.point.z - wz, L = Math.hypot(dx, dz), gulv = h.point.y < 250, D = Math.min(12000, gulv ? L : L - 900); if (D < 250) return; stop(); const x0 = wx, z0 = wz, t0 = performance.now(), T = calm ? 1 : Math.min(1100, 260 + D * 0.16), tick = (n) => { const k = Math.min(1, (n - t0) / T), e = k * k * (3 - 2 * k); wx = x0 + (dx / L) * D * e; wz = z0 + (dz / L) * D * e; update(); anim = k < 1 ? requestAnimationFrame(tick) : 0; }; anim = requestAnimationFrame(tick); },
    /** Dobbelttryk: tættere på det, man trykker på. Er man allerede tæt på, ses hele huset igen. */
    naermere(x, y) { if (dist < fitD * 0.62) return flyTo({ dist: fitD, tx: cx, ty: ty0, tz: cz }); const h = hitAt({ clientX: x, clientY: y }); if (h) flyTo({ tx: h.point.x, ty: Math.max(0, h.point.y), tz: h.point.z, dist: Math.max(1800, dist * 0.42) }); },
    rolige(on) { if (on === !bevaeger) return; bevaeger = !on; snit = foer = 0; if (!on) { host.classList.add("v3d-i-gang"); skarphed(groft); return; } host.classList.remove("v3d-i-gang"); if (renderer.getPixelRatio() !== fint) { skarphed(fint); update(); } } });
  // Mål i 3D: tryk på to punkter (fanger flader); afstanden vises som en etiket
  let measuring = false, mPts = [], downAt = null;
  const measG = new THREE.Group(); scene.add(measG);
  const ray = new THREE.Raycaster();
  const label = (text, at) => {
    const c = document.createElement("canvas"), x = c.getContext("2d"), fs = 40; x.font = `700 ${fs}px Inter, system-ui, sans-serif`;
    const w = Math.ceil(x.measureText(text).width) + 36; c.width = w; c.height = fs + 24; x.font = `700 ${fs}px Inter, system-ui, sans-serif`;
    x.fillStyle = "#0e1116"; x.beginPath(); x.roundRect?.(0, 0, w, c.height, 12); x.fill(); x.fillStyle = "#ffd36e"; x.textBaseline = "middle"; x.fillText(text, 18, c.height / 2 + 2);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false })); const k = 0.00075; sp.scale.set(w * k, c.height * k, 1); /* fast størrelse på skærmen – også når man står inde i rummet */ sp.position.copy(at); sp.renderOrder = 20; return sp;
  };
  cv.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; }, on);
  const hitAt = (e) => {
    const r = cv.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
    return ray.intersectObjects(scene.children.filter((o) => (o.isMesh || o.isGroup) && o !== measG && o.visible && o !== ground && !o.userData.deco), true).find((h) => h.object.isMesh && !h.object.userData.deco) || ray.intersectObject(ground)[0];
  };
  // Ting i omgivelserne: sæt ind, vælg, flyt (omgivelser-ui.js). Skal ligge før møblerne, så et træ kan gribes
  let tingUI = null; if (omg) try { tingUI = mountTing({ THREE, cv, cam, scene, box: $("#v3dWrap"), omg, foran: () => [...wallObjs, ...roofParts], render, busy: () => measuring || walk, dobbelt: (e) => kamera.dobbelt(e), stop: () => { stop(); kamera.stop(); }, signal: off.signal }, { get: getModel, set: saetOmg3d, toast }, omgS); } catch (e) { console.warn("omgivelser i 3D", e); }
  // Træk og slip i 3D: sæt møbler, døre og vinduer ind fra menuen, og flyt møbler ved at trække i dem (cad-drop-ui.js)
  let traek = null;
  try { if (!curLevel()) traek = attach3d({ THREE, cv, cam, scene, box: $("#v3dWrap"), itemObjs, wallObjs, tagObjs: () => roofParts, lavMoebel, render, proev: (n) => view3d?.moebler(n), busy: () => measuring || walk || !!omgS.type, dobbelt: (e) => kamera.dobbelt(e), stop: () => { stop(); kamera.stop(); }, sePaaGulvet: () => { if (!walk && el < 1.1) flyTo({ el: 1.2 }); }, signal: off.signal, overtag: () => kamera.overtag() },
    { get: getModel, set: (n) => { if (editor?.apply(n)) { clearTimeout(slowTimer); draw3d(getModel()); } }, toast, undo: (stille) => { editor.undo(); if (stille) return; clearTimeout(slowTimer); draw3d(getModel()); }, canUndo: () => !!editor?.canUndo() }); } catch (e) { console.warn("træk og slip i 3D", e); }
  fulgt = traek?.fulgt || null;
  cv.addEventListener("click", (e) => {
    if (!measuring || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    const hit = hitAt(e); if (!hit) return;
    if (mPts.length >= 2) { mPts = []; measG.clear(); }
    mPts.push(hit.point.clone());
    const dot = new THREE.Mesh(new THREE.SphereGeometry(walk ? 30 : dist / 260, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffb020, depthTest: false })); dot.position.copy(hit.point); dot.renderOrder = 19; measG.add(dot);
    if (mPts.length === 1) {
      // Lasermåler: fri afstand fra punktet til væg eller møbel i begge retninger – og op til loftet
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0), o = hit.point.clone().addScaledVector(n, 40); if (n.y > 0.7) o.y += 60;
      const solid = [...wallObjs.filter((x) => x.isMesh), ...itemObjs], k0 = ray.near; ray.near = 0;
      const far = (dir) => { ray.set(o, dir); const h = ray.intersectObjects(solid, true).find((x) => x.object.isMesh && !x.object.userData.deco && x.distance > 5); return h && h.distance < 30000 ? h.point.clone() : null; };
      const cyan = new THREE.LineBasicMaterial({ color: 0x5ad1ff, depthTest: false }), tal = (v) => `${(v / 1000).toFixed(2).replace(".", ",")} m`;
      for (const ax of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]) {
        const p1 = far(ax), p2 = far(ax.clone().negate()); if (!p1 || !p2) continue;
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p1, p2]), cyan); ln.renderOrder = 18; measG.add(ln);
        const lb = label(tal(p1.distanceTo(p2)), p1.clone().add(p2).multiplyScalar(0.5).add(new THREE.Vector3(0, dist / 90, 0))); lb.material.opacity = 0.92; measG.add(lb);
      }
      ray.set(o, new THREE.Vector3(0, 1, 0)); const up = ray.intersectObject(ceiling, true)[0];
      if (up && n.y > 0.7 && up.distance < 8000) measG.add(label(`loft ${tal(up.point.y + 5)}`, o.clone().add(new THREE.Vector3(0, Math.min(up.distance, dist / 8), 0))));
      ray.near = k0;
    }
    if (mPts.length === 2) {
      const [a, c] = mPts, d = a.distanceTo(c);
      const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, c]), new THREE.LineBasicMaterial({ color: 0xffb020, depthTest: false })); ln.renderOrder = 19; measG.add(ln);
      const dz = Math.abs(a.y - c.y), dh = Math.hypot(a.x - c.x, a.z - c.z);
      measG.add(label(`${(d / 1000).toFixed(2).replace(".", ",")} m${dz > 50 && dh > 50 ? `  (vandret ${(dh / 1000).toFixed(2).replace(".", ",")} · lodret ${(dz / 1000).toFixed(2).replace(".", ",")})` : ""}`, a.clone().add(c).multiplyScalar(0.5).add(new THREE.Vector3(0, dist / 60, 0))));
    }
    render();
  }, on);
  // Hold på pilene for at blive ved med at gå eller dreje
  { const pad = $("#v3dWrap .v3d-pad"); let r1 = 0, lang = false; const slut = () => { cancelAnimationFrame(r1); r1 = 0; }; pad?.addEventListener("pointerdown", (e) => { const k = e.target.closest("[data-v]")?.dataset.v; if (!k || !walk) return; const t0 = performance.now(); let foer1 = t0; lang = false; slut(); stop(); const tick = (n) => { const dt = Math.min(50, n - foer1); foer1 = n; if (n - t0 > 220) { lang = true; if (k === "fw" || k === "bw") gaa((k === "fw" ? 1 : -1) * dt * 1.9, 0); else yaw += (k === "tr" ? 1 : -1) * dt * 0.0013; update(); } r1 = requestAnimationFrame(tick); }; r1 = requestAnimationFrame(tick); }, on);
    for (const n of ["pointerup", "pointercancel", "blur"]) addEventListener(n, slut, on); pad?.addEventListener("contextmenu", (e) => e.preventDefault(), on); pad?.addEventListener("click", (e) => { if (lang) { e.stopPropagation(); e.preventDefault(); lang = false; } }, { ...on, capture: true }); }
  const tilpas = () => { const w2 = host.clientWidth, h2 = host.clientHeight; if (!w2 || !h2) return; renderer.setSize(w2, h2); cam.aspect = w2 / h2; cam.updateProjectionMatrix(); const f2 = fitFor(w2 / h2); dist *= f2 / fitD; fitD = f2; update(); }, ro = new ResizeObserver(tilpas);
  ro.observe(host);
  const top = (m.wallHeight || 2600) + Math.tan(((m.roof?.pitch ?? 30) * Math.PI) / 180) * Math.min(b.w, b.d) / 2 + 600;
  // Natur om huset: strå i plænen, levende hegn i landskabet og ruder, der spejler det hele (natur.js). Kun i det virkelige udtryk
  if (!quick && OMG.stil === "virkelig" && !OBJ.erInde(m)) try {
    const ejGraes = [sky, flade, ...(omg ? [omg.ground, ...omg.objs.filter((o) => o.userData.jord || !o.userData.tingId)] : [ground])], groent = OMG.v !== "luft" && (OMG.v === "have" || OMG.under === "graes");
    if (groent) { const r = Math.min(26000, Math.max(12000, R * 1.55)), P = OMG.grund ? grundOf(m) : null, fri = jordMaske(THREE, renderer, scene, { cx, cz, r, skjul: ejGraes }), n = antalTuer({ touch: matchMedia("(pointer: coarse)").matches, kerner: navigator.hardwareConcurrency || 4, bredde: innerWidth }), g = graesstraa(THREE, { cx, cz, r, n, optaget: P ? (x, z) => fri(x, z) || !iFlade([cx + x, -(cz + z)], P) : fri }); if (g) { scene.add(g); gardenObjs.push(g); } for (const o of plaeneblomster(THREE, { cx, cz, r: r * 0.8, optaget: P ? (x, z) => fri(x, z) || !iFlade([cx + x, -(cz + z)], P) : fri })) { scene.add(o); gardenObjs.push(o); } }
    if (!OMG.grund && !(OMG.v === "frit" && (OMG.under !== "graes" && OMG.under !== "mark" || OMG.ting.some((t) => t.t === "blok")))) for (const o of hegnILandskabet(THREE, loev, { cx, cz, fra: OMG.v === "luft" ? 128000 : OMG.v === "frit" ? 95000 : 62000 })) { scene.add(o); gardenObjs.push(o); }
    spejl = spejling(THREE, renderer, scene, { x: cx + Math.cos(0.9) * R * 0.75, y: 1500, z: cz + Math.sin(0.9) * R * 0.75, skjul: () => scene.children.filter((o) => (o.isMesh || o.isGroup || o.isLineSegments || o.isSprite || o.isInstancedMesh) && o !== sky && o !== ground && !gardenObjs.includes(o) && !omg?.objs.includes(o)) });
    spejl.ny(glassM); skyggeNy = true; render();
  } catch (e) { console.warn("natur i 3D:", e); }
  // Uden tag er huset en rumlig plan: hvert rum får navn og areal, i husets egen målestok, så teksten aldrig er bredere end rummet
  try {
    const R = FIN.numbered(detectRooms(m, 100)).filter((q) => q.name && q.bbox), k = 6;
    for (const q of R) { const bb = q.bbox, bw = bb.x1 - bb.x0, bd = bb.y1 - bb.y0, areal = q.area ?? (bw * bd) / 1e6, t1 = q.name, t2 = `${areal.toFixed(1).replace(".", ",")} m²`; if (areal < 1.2) continue;
      const c = document.createElement("canvas"), x = c.getContext("2d"), f1 = "650 44px Inter, system-ui, sans-serif", f2 = "500 34px Inter, system-ui, sans-serif"; x.font = f1; const b1 = x.measureText(t1).width; x.font = f2; const w = Math.ceil(Math.max(b1, x.measureText(t2).width)) + 48, h = 118; c.width = w; c.height = h;
      x.fillStyle = "rgba(255,255,255,.96)"; x.beginPath(); if (x.roundRect) x.roundRect(0, 0, w, h, 26); else x.rect(0, 0, w, h); x.fill(); x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#12171e"; x.font = f1; x.fillText(t1, w / 2, 41); x.fillStyle = "#2b3440"; x.font = f2; x.fillText(t2, w / 2, 86);
      const tx3 = new THREE.CanvasTexture(c); tx3.colorSpace = THREE.SRGBColorSpace; tx3.minFilter = THREE.LinearFilter; tx3.generateMipmaps = false; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx3, depthTest: false, transparent: true, toneMapped: false, fog: false })), br = Math.min(w * k, bw * 0.84, bd * 1.5); sp.scale.set(br, (br * h) / w, 1); sp.position.set(q.lx ?? (bb.x0 + bb.x1) / 2, 60, -(q.ly ?? (bb.y0 + bb.y1) / 2)); sp.position.y = m.wallHeight || 2600; sp.renderOrder = 18;   /* i højde med murkronen: så står navnet midt i rummets åbning, også skråt fra siden */
      rumG.add(sp); }
    scene.add(rumG);
  } catch (e) { console.warn("rumnavne i 3D", e); }
  try { samlScene(THREE, scene, new Set([...wallObjs, ...roofParts, ...phaseObjs, ...gardenObjs, ...itemObjs, ...(omg ? [omg.ground, ...omg.objs] : [])])); } catch (e) { console.warn("saml 3D:", e); }   // langt færre tegnekald, samme billede
  // Første gang oversætter grafikkortet sine programmer. Det sker i baggrunden, så skærmen ikke fryser imens; senere er de klar
  const klar = quick || gl3d.varm ? null : (varmer = true, scene.updateMatrixWorld(true), varmOp(renderer, scene, cam, off.signal).then((ok) => { host.classList.remove("v3d-varm"); if (!ok) return; varmer = false; renderer.varm = true; skyggeNy = true; update(); }));
  if (klar) host.classList.add("v3d-varm");
  update();
  function skud1(visn, w, h) { varmer = false;
      const g = { az, el, dist, tx, ty, tz }, var0 = studieOn, f0 = clip.constant, W0 = host.clientWidth, H0 = host.clientHeight, ud = [], tag0 = roofParts.map((o) => o.visible); stop(); clip.constant = 1e9; if (nord) nord.visible = false;
      renderer.setPixelRatio(1); renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); const F = fitFor(w / h);
      for (const v of visn) { roofParts.forEach((o) => (o.visible = v.tag !== false)); studie(!!v.studio); az = v.az; el = v.el; dist = F * (v.zoom || 1); if (!v.studio) { const sx = Math.cos(az), sz = Math.sin(az); alHave().forEach((o) => { if (o.isGroup && !["kant", "bed"].includes(o.userData.have) && !o.userData.noer) o.visible = (o.position.x - cx) * sx + (o.position.z - cz) * sz < R * 0.35; }); }   /* træer mellem kameraet og huset skygger for det */ tx = cx; tz = cz; ty = v.tag === false ? 0 : ty0; update(); if (fin && !fin.langsom) fin.fuld(fin.proev(100)); fin?.stop(); ud.push(renderer.domElement.toDataURL("image/jpeg", 0.92)); }
      roofParts.forEach((o, i) => (o.visible = tag0[i])); studie(var0); if (nord) nord.visible = true; clip.constant = f0; ({ az, el, dist, tx, ty, tz } = g); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); if (W0 && H0) { renderer.setSize(W0, H0); cam.aspect = W0 / H0; cam.updateProjectionMatrix(); } update(); return ud;
  }
  view3d = {
    renderer, ting: tingUI, moebelIder: () => itemObjs.filter((o) => o.userData.itemId).map((o) => o.userData.itemId),
    /** Træk kameraet ud, så grunden (og vejen eller fotoet omkring) kan ses. */
    visSted() { if (walk) return; const P = grundOf(m), X = P.map((p) => p[0]), Y = P.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), r = Math.min(60000, Math.hypot(x1 - x0, y1 - y0) / 2), ud = OMG.grund ? 0.92 : OMG.v === "have" ? 0.8 : 1.25; flyTo({ az: 0.95, el: OMG.grund ? 0.5 : 0.36, dist: Math.max(fitD, Math.min(R * 8, (fitD * r * ud) / rad)), tx: OMG.grund ? (x0 + x1) / 2 : cx, tz: OMG.grund ? -(y0 + y1) / 2 : cz, ty: 0 }); },
    /** Ret møblerne til, så de passer til tegningen – resten af huset røres ikke. */
    moebler(n) { if (omg?.sync(n)) { applySun(); tingUI?.paint(); } const vis = document.querySelector('.v3d-laymenu [data-v="items"]')?.getAttribute("aria-pressed") !== "false", nu = new Map(MLAGF.synlige(n).filter((t) => ITEMS[t.type] && t.type !== "trappe" && t.id).map((t) => [t.id, t])), glid = [];
      for (let i = itemObjs.length - 1; i >= 0; i--) { const o = itemObjs[i], id = o.userData.itemId; if (!id) continue; const t = nu.get(id), c = t && ITEMS[t.type]; if (t && o.userData.form === `${t.type}|${t.w || c.w}|${t.d || c.d}${t.fam || t.type === "egen" ? `|${t.h}|${t.fam || ""}|${JSON.stringify(t.p || "")}` : ""}`) { nu.delete(id); glid.push([o, t]); o.userData.laast = MLAGF.laast(n, t); continue; } scene.remove(o); o.traverse((x) => { x.geometry?.dispose?.(); }); itemObjs.splice(i, 1); }
      for (const t of nu.values()) { const o = lavMoebel(t); giStil(THREE, o, OMG.stil, clips); o.userData.itemId = t.id; o.userData.laast = MLAGF.laast(n, t); o.position.set(t.x, 8, -t.y); o.rotation.y = ((t.rot || 0) * Math.PI) / 180; o.visible = vis; scene.add(o); itemObjs.push(o); }
      // glid på plads (160 ms) i stedet for at springe
      const fra = glid.map(([o]) => [o.position.x, o.position.z, o.rotation.y]), maal = glid.map(([, t], i) => { let r = ((t.rot || 0) * Math.PI) / 180; while (r - fra[i][2] > Math.PI) r -= 2 * Math.PI; while (r - fra[i][2] < -Math.PI) r += 2 * Math.PI; return [t.x, -t.y, r]; }), t0 = performance.now();
      const skridt = (now) => { const k = calm ? 1 : Math.min(1, (now - t0) / 160), e = 1 - (1 - k) ** 3; glid.forEach(([o], i) => { o.position.x = fra[i][0] + (maal[i][0] - fra[i][0]) * e; o.position.z = fra[i][1] + (maal[i][1] - fra[i][1]) * e; o.rotation.y = fra[i][2] + (maal[i][2] - fra[i][2]) * e; }); render(); if (k < 1 && !off.signal.aborted) requestAnimationFrame(skridt); };
      if (glid.some((_, i) => maal[i].some((v, q) => Math.abs(v - fra[i][q]) > 1e-3)) && !calm) requestAnimationFrame(skridt); else skridt(t0 + 999); traek?.paint(); },
    // Kameraet i husets egne mål (meter, z opad) – til fotostudiet
    kamera() { cam.updateMatrixWorld(); const d = cam.getWorldDirection(new THREE.Vector3()), p = cam.position, pos = [p.x / 1000, -p.z / 1000, p.y / 1000], dir = [d.x, -d.z, d.y], hh = m.wallHeight || 2600, inde = p.x > b.minX && p.x < b.maxX && -p.z > b.minY && -p.z < b.maxY && p.y < hh; return { pos, maal: pos.map((v, i) => v + dir[i] * 5), linse: 18 / (Math.tan((cam.fov * Math.PI) / 360) * cam.aspect), asp: cam.aspect, ude: !inde }; },
    /** Huset rejser sig fra planen: kameraet går fra lige oppefra til den vinkel, man havde, mens væggene vokser op. rejs(0) = kun startbilledet. */
    rejs(k0) { if (calm || walk) return; stop(); tilpas(); const til = { az, el: Math.min(el, 1.1), dist, tx, ty, tz }; while (til.az - Math.PI / 2 > Math.PI) til.az -= 2 * Math.PI; while (til.az - Math.PI / 2 < -Math.PI) til.az += 2 * Math.PI; const fr = { az: Math.PI / 2, el: Math.PI / 2 - 0.002, dist: fitD * 1.04, tx: cx, ty: 0, tz: cz };
      let nr = 0; const sat = (e) => { const v = (n) => fr[n] + (til[n] - fr[n]) * e; az = v("az"); el = v("el"); dist = v("dist"); tx = v("tx"); ty = v("ty"); tz = v("tz"); clip.constant = e >= 1 ? ((c) => (c && +c.value < 100 ? Math.max(200, (+c.value / 100) * top) : 1e9))($("#v3dCut")) : 120 + top * Math.max(0, (e - 0.12) / 0.88) ** 1.3; if (e >= 1 || nr++ % 4 === 0) skyggeNy = true;   /* skyggerne følger med hvert fjerde billede og passer altid til sidst */ update(); };
      if (k0 === 0) { const g = { ...til }; sat(0); ({ az, el, dist, tx, ty, tz } = g); return; } let k = 0, sidst = performance.now(); const t0 = sidst, tick = (nu) => { k = Math.min(1, Math.max(k + Math.min(50, Math.max(8, nu - sidst)) / 1050, (nu - t0) / 2000));   /* aldrig over 2 sekunder i alt, heller ikke på en langsom enhed */ sidst = nu; const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;   /* højst 50 ms pr. billede: en langsom telefon springer ikke bevægelsen over */
        sat(e); anim = k < 1 ? requestAnimationFrame(tick) : 0; }; sat(0); anim = requestAnimationFrame(tick); },
    /** Studie: huset på en ren, lys flade med kun sin egen skygge (som en arkitektmodel). */
    studio: (on) => studie(on),
    skud(visn, w, h) { altidSkygge = true; try { return skud1(visn, w, h); } finally { altidSkygge = false; skyggeNy = true; } },
    cut(f) { clip.constant = f >= 0.999 ? 1e9 : Math.max(200, f * top); render(); },
    action(v, btn) {
      skyggeNy = true;
      if (["iso", "top", "front", "side", "north", "west"].includes(v) && walk) { walk = false; lens(false); ceiling.visible = false; $("#v3dWrap").classList.remove("walking"); document.querySelector('[data-v="walk"]')?.setAttribute("aria-pressed", "false"); }
      const home = { dist: fitD, tx: cx, ty: ty0, tz: cz };
      const VIEW = { iso: { az: 0.82, el: OBJ.erInde(m) ? 0.9 : 0.3 }, top: { az: Math.PI / 2, el: Math.PI / 2 - 0.002 }, front: { az: Math.PI / 2, el: 0.08 }, side: { az: 0, el: 0.08 }, north: { az: -Math.PI / 2, el: 0.08 }, west: { az: Math.PI, el: 0.08 } }[v];
      if (VIEW) return flyTo({ ...home, ...VIEW });
      if (v === "roof") { const on = btn.getAttribute("aria-pressed") !== "true"; btn.setAttribute("aria-pressed", String(on)); roofParts.forEach((o) => (o.visible = on)); rumNavne(); }
      const tgl = () => { const on = btn.getAttribute("aria-pressed") !== "true"; btn.setAttribute("aria-pressed", String(on)); return on; };
      if (v === "xray") { const on = tgl(); wallObjs.forEach((o) => { if (!o.material) return; o.material.transparent = on || !!o.isLineSegments; o.material.opacity = on ? (o.isLineSegments ? 0.3 : 0.22) : o.isLineSegments ? STREG : 1; o.material.depthWrite = !on; o.material.needsUpdate = true; }); }
      if (v === "phase") { const on = tgl(); phaseObjs.forEach((o) => (o.visible = on)); }
      if (v === "navne") { tgl(); rumNavne(); }
      if (v === "items") { const on = tgl(); billedObjs.forEach((o) => (o.visible = on)); itemObjs.forEach((o) => (o.visible = on)); }
      if (v === "studio") studie(tgl());
      if (v === "garden") { const on = tgl(); alHave().forEach((o) => (o.visible = on)); if (omg) omg.ground.userData.vis = on; }
      if (v === "explode") {   // tag, vægge og gulv løftes fra hinanden – væggene er alt, der står på gulvet og ikke er møbler, have eller pynt
        const on = tgl(), H = m.wallHeight || 2600, ikke = new Set([...roofParts, ...itemObjs, ...gardenObjs]), bx = new THREE.Box3();
        for (const o of scene.children) { if (!o.isMesh && !o.isLineSegments && !o.isGroup) continue; o.userData.y1 ??= o.position.y; if (roofParts.includes(o)) { o.position.y = o.userData.y1 + (on ? H * 1.5 : 0); continue; } if (ikke.has(o) || o.userData.deco) continue; if (o.userData.loeft == null) { bx.setFromObject(o); o.userData.loeft = bx.max.y > 400 && bx.max.x - bx.min.x < b.w + 3000 && bx.max.z - bx.min.z < b.d + 3000; } if (o.userData.loeft) o.position.y = o.userData.y1 + (on ? H * 0.45 : 0); }
      }
      if (v === "measure") { measuring = tgl(); if (!measuring) { mPts = []; measG.clear(); } cv.style.cursor = measuring ? "crosshair" : ""; toast(measuring ? "Tryk ét sted: fri bredde og længde dér. Tryk to steder: afstanden imellem. Virker også, når du går rundt." : "Måling slået fra"); }
      if (v === "sec") {
        stop();
        const on = btn.getAttribute("aria-pressed") !== "true"; btn.setAttribute("aria-pressed", String(on));
        const sec = sectionsOf(m)[0], f = sec.frac ?? 0.5;
        if (!on) { vclip.constant = 1e9; }
        else if (sec.axis === "x") { vclip.normal.set(-1, 0, 0); vclip.constant = b.minX + b.w * f; az = 0; el = 0.25; }
        else { vclip.normal.set(0, 0, -1); vclip.constant = -(b.minY + b.d * f); az = -Math.PI / 2; el = 0.25; }
      }
      if (v === "walk") {
        walk = !walk; btn.setAttribute("aria-pressed", String(walk)); $("#v3dWrap").classList.toggle("walking", walk); ceiling.visible = walk;
        lens(walk);
        if (walk) {   // start i husets største rum og kig den vej, hvor der er længst udsyn
          stop(); pitch = -0.04; ray.near = 0;
          const rs = (() => { try { return detectRooms(m, 100); } catch { return []; } })().sort((p, q) => q.area - p.area), r = rs[0]?.bbox, lb = (m.labels || []).find((l) => l.text === rs[0]?.name);
          wx = lb ? lb.x : r ? (r.x0 + r.x1) / 2 : cx; wz = -(lb ? lb.y : r ? (r.y0 + r.y1) / 2 : -cz);
          const eye = new THREE.Vector3(wx, 1300, wz), solid = wallObjs.filter((o) => o.isMesh), free = Array.from({ length: 24 }, (_, k) => { const a = (k * Math.PI) / 12; ray.set(eye, new THREE.Vector3(Math.cos(a), 0, Math.sin(a))); return Math.min(20000, ray.intersectObjects(solid, false)[0]?.distance ?? 0); });
          const sum = free.map((v, k) => v + free[(k + 1) % 24] + free[(k + 23) % 24]), best = sum.indexOf(Math.max(...sum)); yaw = (best * Math.PI) / 12;
          hjaelp3d("gaa");
          const back = Math.max(0, free[(best + 12) % 24] - 500); wx -= Math.cos(yaw) * back; wz -= Math.sin(yaw) * back;   // træd baglæns til væggen, så man ser mest
        }
      }
      if (v === "fw") gaa(600, 0); if (v === "bw") gaa(-600, 0); if (v === "tl") { yaw -= 0.35; } if (v === "tr") { yaw += 0.35; }
      if (v === "full") { const wrap = $("#v3dWrap"); const on = !wrap.classList.contains("v3d-full"); wrap.classList.toggle("v3d-full", on); document.body.classList.toggle("pe-lock", on); }
      update();
    },
    /** Det færdige arkitektbillede med det samme. */
    klar, skarp: (n) => { varmer = false; stop(); fin?.fuld(n); }, get fin() { return fin; }, kam: () => ({ az, el, dist, tx, ty, tz, wx, wz, yaw, pitch, walk }), hele: () => fitD, scene, THREE,
    /** Et færdigt billede fra et sted i huset til et andet (mm i tegningen). Til test og fremvisning. */
    fra(p, q, n = 36, inde = false) { varmer = false; stop(); const w0 = walk; walk = inde; lens(inde); ceiling.visible = inde; cam.position.set(p[0], p[2], -p[1]); cam.lookAt(q[0], q[2], -q[1]); cam.updateMatrixWorld(); renderer.render(scene, cam); fin?.fuld(n); walk = w0; },
    release: () => { off.abort(); stop(); ro.disconnect(); fin?.luk(); fin = null; clearTimeout(spejlT); spejl?.luk(); },
    free: () => { scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); sun.shadow.map?.dispose(); },
  };
  const cutEl = $("#v3dCut"); if (cutEl && +cutEl.value < 100) view3d.cut(+cutEl.value / 100);
  document.querySelector('[data-v="phase"]')?.toggleAttribute("hidden", !nyW.length);
  // Det, man har slået til og fra (tag, møbler, snit …), gælder stadig, når huset tegnes om efter en ændring
  document.querySelectorAll("#v3dWrap .tg[data-v]").forEach((bt) => {
    const v = bt.dataset.v, want = bt.getAttribute("aria-pressed") === "true", def = ["roof", "items", "garden", "phase"].includes(v);
    if (want === def) return;
    if (v === "walk" || v === "measure") { bt.setAttribute("aria-pressed", "false"); $("#v3dWrap").classList.remove("walking"); return; }
    const k = { az, el }; bt.setAttribute("aria-pressed", String(def)); view3d.action(v, bt); if (v === "sec") { az = k.az; el = k.el; update(); }
  });
}
/** Uden WebGL: vis facaden som tegning i stedet for en tom flade. */
function no3d(host, m) { try { host.innerHTML = `<div class="v3d-flat">${facadeProSVG(m, "south")}<p>3D kan ikke vises på denne enhed – her er facaden mod syd.</p></div>`; } catch { host.innerHTML = `<div class="empty">3D kan ikke vises på denne enhed.</div>`; } }
