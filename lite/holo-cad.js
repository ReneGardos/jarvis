// Hologram af en tegning: bygningen svæver som turkis lys-model, du drejer med fingeren eller hånden,
// og en tidslinje (4D) bygger den op: gulv → ydervægge → indervægge → tag → inventar. Tryk på en del for at se mål og materiale.
// Rene funktioner øverst (testes i node); three.js hentes først, når hologrammet åbnes.
import { esc, state } from "./core.js";
import { bounds, demoHouse, mesh3d, wallGeom, along, stacked, floorsOf } from "./cad.js";
import { deckPlates, stairSteps } from "./levels.js";
import { roofPlan } from "./roof3d.js";
import * as E from "./holo-edit.js";
import { detectRooms } from "./cad-plan.js";
import { BUILD_STEPS, inspect, allItems, glassPanes, annexParts, siteGeometry, compareMarks } from "./holo-info.js";

const THREE_URL = "./vendor/three.module.min.js"; // r160, MIT – ligger i appen, så 3D virker uden net
/** Husets fulde højde til tagfod (alle etager + dæk), mm. */
export const totH = (m) => stacked(m)?.wallHeight || 2600;
export const PHASES = BUILD_STEPS;   // gulv → ydervægge → indervægge → tag → inventar

/** Hvor langt er hver fase nået ved tid p (0..antal trin)? Ren funktion. */
export function phaseProgress(p) {
  return PHASES.map((_, i) => Math.max(0, Math.min(1, p - i)));
}

/** Rammer omkring vinduer og døre som 3D-linjer (mm). Ren funktion. */
export function openingFrames(m) {
  const out = [];
  for (const [wi, w] of (m.walls || []).entries()) {
    const g = wallGeom(w), t = (w.thickness || 300) / 2 + 6;
    for (const o of w.openings || []) {
      for (const side of [1, -1]) {
        const ox = g.nx * t * side, oy = g.ny * t * side, z0 = o.sill || 0, z1 = z0 + o.height;
        const [x0, y0] = along(w, o.pos - o.width / 2, g), [x1, y1] = along(w, o.pos + o.width / 2, g);
        const P = (x, y, z) => [x + ox, y + oy, z];
        out.push({ wi, kind: o.type || (z0 > 0 ? "window" : "door"), pts: [P(x0, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y0, z1)] });
      }
    }
  }
  return out;
}

/** Faste kameravinkler (rot om huset, tilt = højde over/under vandret, i radianer). */
export const VIEWS = { iso: ["Skråt", -0.6, 0.5], top: ["Oppefra", 0, 1.5], front: ["Forfra", 0, 0.06], back: ["Bagfra", Math.PI, 0.06], left: ["Venstre", -Math.PI / 2, 0.06], right: ["Højre", Math.PI / 2, 0.06], under: ["Nedefra", -0.6, -1.05], inde: ["Tæt på", -0.6, 0.28], grund: ["Hele grunden", -0.6, 0.8] };
/** Lag der kan tændes og slukkes. */
export const LAYERS = [["slab", "Fundament"], ["wall", "Vægge"], ["roof", "Tag"], ["openings", "Vinduer og døre"], ["inv", "Inventar"], ["glas", "Udestue"], ["site", "Grund og udhuse"], ["rooms", "Rumnavne"], ["dims", "Mål"], ["ny", "Tilbygning"], ["kloak", "Kloak"], ["refl", "Spejling"], ["grid", "Gulvgitter"], ["fx", "Lyseffekter"], ["labels", "Skilte ved adskillelse"]];
/** Kameraets position på en kugle om huset – hele vejen rundt, også nedefra. Ren funktion. */
export function camPos(rot, el, R, ty = 0.9) { const e = Math.max(-1.35, Math.min(1.52, el)), c = Math.cos(e); return [Math.sin(rot) * c * R, ty + Math.sin(e) * R, Math.cos(rot) * c * R]; }
/** Hvilken vej hver væg skubbes ud ved adskillelse: væk fra husets midte langs væggens normal. Indervægge flyttes kun halvt. Ren funktion. */
export function wallOutward(m) {
  const b = bounds(m), cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  return (m.walls || []).map((w) => { const g = wallGeom(w), mx = (w.x1 + w.x2) / 2 - cx, my = (w.y1 + w.y2) / 2 - cy, dot = mx * g.nx + my * g.ny, sg = Math.abs(dot) < 50 ? 0 : Math.sign(dot); return { x: g.nx * sg, y: g.ny * sg, k: w.type === "ext" ? 1 : 0.5 }; });
}
/** Hvilken væg hører et punkt (mm) til? Nærmeste væg-midterlinje. Ren funktion. */
export function nearestWall(m, x, y) {
  let best = 0, bd = Infinity;
  (m.walls || []).forEach((w, i) => { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - w.x1) * dx + (y - w.y1) * dy) / L)), d = Math.hypot(x - w.x1 - t * dx, y - w.y1 - t * dy); if (d < bd) { bd = d; best = i; } });
  return best;
}

/** "Adskil": hvor meget hver del løftes (m) ved e = 0..1. Ren funktion. */
export function explodeOffsets(e, wallH = 2.6) {
  const k = Math.max(0, Math.min(1, e)), ease = k * k * (3 - 2 * k);
  return { slab: -0.7 * ease, wall: 0, openings: 0, rooms: -0.7 * ease, roof: (1.6 + wallH * 0.35) * ease };
}
/** Telefonens hældning → lille ekstra drejning/vipning (rad), så hologrammet får dybde. Ren funktion. */
export function tiltParallax(beta, gamma, base = { beta: 45, gamma: 0 }) {
  const c = (v, a) => Math.max(-a, Math.min(a, v));
  return { rot: c(((gamma ?? 0) - base.gamma) / 45, 0.6), tilt: c(((beta ?? 45) - base.beta) / 70, 0.45) };
}
/** Rum til svævende etiketter: navn, areal og midtpunkt (mm). Ren funktion. */
export function roomTags(m) {
  try {
    return detectRooms(m).map((r) => {
      const bbA = ((r.bbox.x1 - r.bbox.x0) * (r.bbox.y1 - r.bbox.y0)) / 1e6;
      return { text: `${r.name} ${String(r.area).replace(".", ",")} m²`, x: r.lx ?? r.x, y: r.ly ?? r.y, bbox: r.bbox, rect: r.area >= bbA * 0.9 };
    });
  } catch { return []; }
}

/** Den model hologrammet viser: den åbne tegning, ellers seneste projekt, ellers et eksempelhus. Ren funktion. */
export function holoModel(st = {}) {
  const m = st.settings?.cadModel || (st.cadProjects || []).find((p) => p.model?.walls?.length)?.model;
  return m?.walls?.length ? { model: m, demo: false } : { model: demoHouse(), demo: true };
}

/** Kort beskrivelse til hologrammets hjørne. Ren funktion. */
export function holoFacts(m) {
  const b = bounds(m), w = (b.maxX - b.minX) / 1000, d = (b.maxY - b.minY) / 1000;
  const openings = (m.walls || []).reduce((a, x) => a + (x.openings || []).length, 0);
  const pl = roofPlan(m), area = pl ? pl.parts.reduce((q, r) => q + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0) : w * d; // husets rigtige form, ikke rammen
  return { w: +w.toFixed(1), d: +d.toFixed(1), area: Math.round(area), dele: pl?.parts.length || 1, walls: (m.walls || []).length, openings, h: +(totH(m) / 1000).toFixed(1), etager: floorsOf(m) };
}

// ---------------- visning ----------------
let H = null;

export async function openHologram({ model, hands = false, edit = false, onChange = null, aiEdit = null, compare = null } = {}) {
  closeHologram();
  const pick = model ? { model, demo: false } : holoModel(state);
  // Før/efter: "compare" = { m: huset efter forslaget, titel, onUse } – hologrammet åbner på "efter" med ændringerne tændt
  const cmp = compare?.m?.walls?.length ? { a: pick.model, b: compare.m, titel: compare.titel || "Forslag", onUse: compare.onUse || null, side: "b", marks: compareMarks(pick.model, compare.m) } : null;
  const m = cmp ? cmp.b : pick.model, f = holoFacts(m), hasSite = !!siteGeometry(m);
  const el = document.createElement("div");
  el.id = "holoCad"; el.className = "holo-room holo-cad"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Hologram af tegningen");
  el.innerHTML = `
    <div class="hr-floor" aria-hidden="true"></div>
    <div class="hc-view" id="hcView"><div class="hr-say show" id="hcLoad">Tænder hologrammet …</div></div>
    <div class="hr-top"><span class="hr-title">HOLOGRAM${pick.demo ? " · EKSEMPEL" : ""}</span>
      <span class="hr-hint">Træk for at dreje · knib for at zoome · tryk på en del for at se mål</span>
      <button type="button" class="hr-btn" id="hcEdit" aria-pressed="false"${cmp ? " hidden" : ""}>✎ Rediger</button>
      <button type="button" class="hr-btn" id="hcHands" aria-pressed="false">✋ Hænder</button>
      <button type="button" class="hr-btn" id="hcClose" aria-label="Luk hologrammet">✕</button></div>
    <div class="hc-facts">${f.w} × ${f.d} m · ${f.area} m² · ${f.walls} vægge · ${f.openings} åbninger · ${f.etager > 1 ? `${f.etager} etager · ` : ""}højde ${f.h} m${f.dele > 1 ? ` · ${f.dele} tagdele` : ""}${pick.demo ? "<br><span>Lav en tegning under Tegning for at se din egen</span>" : ""}</div>
    <div class="hc-time">
      <button type="button" class="hr-btn" id="hcPlay" aria-label="Byg op">▶ Byg op</button>
      <input type="range" id="hcT" min="0" max="${PHASES.length}" step="0.01" value="${PHASES.length}" aria-label="Byggefase"/>
      <div class="hc-phases">${PHASES.map(([, n, lang], i) => `<button type="button" data-ph="${i + 1}" title="${esc(lang)}"><i>${i + 1}</i>${esc(n)}</button>`).join("")}</div>
    </div>
    <div class="hc-step" id="hcStep" aria-live="polite"></div>
    <div class="hc-info" id="hcInfo" hidden></div>
    ${cmp ? `<div class="hc-cmp" id="hcCmp"><b>${esc(cmp.titel)}</b><span class="hc-seg"><button type="button" data-cmp="a">Før</button><button type="button" class="on" data-cmp="b">Efter</button></span><small id="hcCmpT">${esc(cmp.marks.tekst)}</small>${cmp.onUse ? `<button type="button" class="hr-btn" id="hcCmpUse">Brug forslaget</button>` : ""}</div>` : ""}
    <div class="hc-rail" role="toolbar" aria-label="Visning">
      <button type="button" class="hr-btn" id="hcExplode" aria-pressed="false" title="Adskil tag, vægge og fundament">⇕<span>Adskil</span></button>
      <button type="button" class="hr-btn" id="hcLayers" title="Tænd og sluk lag">☰<span>Lag</span></button>
      <button type="button" class="hr-btn" id="hcViews" title="Se huset fra alle sider">◎<span>Vinkel</span></button>
      <button type="button" class="hr-btn" id="hcRooms" aria-pressed="true" title="Rumnavne">▦<span>Rum</span></button>
      <button type="button" class="hr-btn" id="hcSolid" aria-pressed="false" title="Lys og skygge på fladerne">◐<span>Dybde</span></button>
      <button type="button" class="hr-btn" id="hcCut" aria-pressed="false" title="Skær huset over og se ind">✂<span>Snit</span></button>
      <button type="button" class="hr-btn" id="hcDims" aria-pressed="false" title="Vis ydermål og højder">↔<span>Mål</span></button>
      ${(m.walls || []).some((w) => w.phase === "ny") ? `<button type="button" class="hr-btn on" id="hcNew" aria-pressed="true" title="Fremhæv tilbygningen">◆<span>Ny</span></button>` : ""}
      <button type="button" class="hr-btn" id="hcGyro" aria-pressed="false" title="Vip telefonen for at se rundt">📱<span>Vip</span></button>
    </div>
    <div class="hc-cutr" id="hcCutWrap" hidden><span>Snit</span><input type="range" id="hcCutR" min="2" max="98" value="50" aria-label="Snittets placering">
      <span class="hc-seg"><button type="button" class="on" data-cax="x">Længde</button><button type="button" data-cax="y">Dybde</button><button type="button" data-cax="z">Højde</button></span></div>
    <div class="hc-pop" id="hcPopEx" hidden><b>Adskil</b>
      <input type="range" id="hcExR" min="0" max="100" value="0" aria-label="Hvor meget huset skilles ad">
      <span class="hc-seg"><button type="button" data-exm="lodret">Lodret</button><button type="button" data-exm="vaegge">Vægge ud</button><button type="button" class="on" data-exm="alt">Alt</button></span>
      <button type="button" class="hr-btn" id="hcExOff">Saml igen</button></div>
    <div class="hc-pop" id="hcPopLag" hidden><b>Lag</b>
      <div class="hc-lag">${LAYERS.map(([k, n]) => `<label><input type="checkbox" data-lag="${k}" checked> ${esc(n)}</label>`).join("")}</div>
      <label class="hc-sl">Gennemsigtighed<input type="range" id="hcAlpha" min="30" max="400" value="100" aria-label="Hvor massive fladerne er"></label>
      <span class="hc-seg"><button type="button" id="hcLagAll">Alt</button><button type="button" id="hcLagRaw">Råhus</button><button type="button" id="hcLagClean">Ren</button></span></div>
    <div class="hc-pop" id="hcPopView" hidden><b>Vinkel</b>
      <div class="hc-views">${Object.entries(VIEWS).filter(([k]) => k !== "grund" || hasSite).map(([k, v]) => `<button type="button" class="hr-btn" data-view="${k}">${esc(v[0])}</button>`).join("")}</div>
      <span class="hc-seg"><button type="button" class="on" id="hcAuto" aria-pressed="true">Auto-drej</button><button type="button" id="hcSpin">360° tur</button><button type="button" id="hcShot">📷 Gem billede</button></span></div>
    <div class="hc-edit" id="hcEditBar" hidden>
      <form class="hc-ask" id="hcAsk" autocomplete="off"><input id="hcAskIn" placeholder="Sig eller skriv: “gør stuen 1 meter længere”" aria-label="Ret med ord"/><button type="button" class="hr-btn" id="hcMic" aria-label="Tal">🎙</button><button class="hr-btn" type="submit" aria-label="Udfør">➤</button></form>
      <div class="hc-sel" id="hcSel"><span class="hc-sel-t">Tryk på en væg, et vindue eller taget</span></div>
      <div class="hc-tools" id="hcTools"></div>
    </div>
    <div class="hr-say" id="hrSay"></div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add("holo-open");
  requestAnimationFrame(() => el.classList.add("on"));
  H = { el, m, t: PHASES.length, rot: -0.6, tilt: 0.5, dist: 1, raf: 0, hands: null, alive: true, edit: false, sel: null, undo: [], onChange, aiEdit, demo: pick.demo,
    cmp, explode: 0, explodeTo: 0, showRooms: true, solid: false, clipOn: false, clipF: 0.5, showDims: false, showNew: true, layers: {}, alpha: 1, exMode: "alt", auto: true, clipAxis: "x", to: null, par: { rot: 0, tilt: 0 }, parTo: { rot: 0, tilt: 0 } };
  el.querySelector("#hcClose").onclick = closeHologram;
  addEventListener("keydown", onKey);
  let THREE;
  try { THREE = await import(THREE_URL); } catch { el.querySelector("#hcLoad").textContent = "Hologrammet kræver internet første gang"; return; }
  if (!H || H.el !== el) return;
  el.querySelector("#hcLoad").remove();
  build3d(THREE);
  wireTime();
  el.querySelector("#hcHands").onclick = toggleHands;
  el.querySelector("#hcEdit").onclick = () => setEdit(!H.edit);
  wireRail();
  wireEdit();
  wireCompare();
  if (hands) toggleHands();
  if (edit && !cmp) setEdit(true);
}

export function closeHologram() {
  if (!H) return;
  H.alive = false; cancelAnimationFrame(H.raf);
  try { H.hands?.stop(); } catch {}
  if (H.gyro) removeEventListener("deviceorientation", H.gyro);
  try { H.renderer?.dispose(); H.renderer?.forceContextLoss?.(); } catch {}
  H.ro?.disconnect();
  H.el.remove(); document.documentElement.classList.remove("holo-open");
  removeEventListener("keydown", onKey);
  H = null;
}
function onKey(e) { if (e.key === "Escape") closeHologram(); }

function build3d(THREE) {
  const view = H.el.querySelector("#hcView");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.localClippingEnabled = true;
  view.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
  const root = new THREE.Group(); scene.add(root);
  const b = bounds(H.m), cx = (b.minX + b.maxX) / 2000, cy = (b.minY + b.maxY) / 2000;
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, 4000) / 1000;
  const CY = "#3ee8ff";
  Object.assign(H, { renderer, scene, cam, root, cx, cy, span, THREE, clip: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e9) });
  // Lys giver fladerne skygge og dybde; tåge gør det fjerne svagere
  scene.add(new THREE.HemisphereLight(0x9ff6ff, 0x001820, 0.8));
  const sun = new THREE.DirectionalLight(0xffffff, 1.0); sun.position.set(span * 0.8, span * 2, span * 0.5); scene.add(sun);
  scene.fog = new THREE.Fog(0x021219, span * 1.4, span * 5.2);
  buildGeometry();
  const wallH = totH(H.m) / 1000;
  // Projektorstråle fra gulvet (lyskegle der toner ud opad)
  { const c = document.createElement("canvas"); c.width = 4; c.height = 128; const x = c.getContext("2d"), gr = x.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, "rgba(255,255,255,.9)"); gr.addColorStop(0.35, "rgba(255,255,255,.25)"); gr.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = gr; x.fillRect(0, 0, 4, 128);
    const tex = new THREE.CanvasTexture(c), hgt = wallH + 3.2;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(span * 0.7, span * 0.6, hgt, 64, 1, true), new THREE.MeshBasicMaterial({ color: CY, alphaMap: tex, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    beam.position.y = hgt / 2 - 0.05; scene.add(beam); H.beam = beam; }
  // Svævende lyspartikler
  { const n = 120, pos = new Float32Array(n * 3), sp = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * span * 0.68; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = Math.random() * (wallH + 3); pos[i * 3 + 2] = Math.sin(a) * r; sp[i] = 0.002 + Math.random() * 0.006; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: "#bff8ff", size: Math.max(0.035, span * 0.006), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    scene.add(pts); H.parts = { pts, sp, top: wallH + 3 }; }
  // gulvring og gitter
  const ring = new THREE.PolarGridHelper(span * 0.9, 12, 6, 64, CY, CY);
  ring.material.transparent = true; ring.material.opacity = 0.18; ring.position.y = -0.02; scene.add(ring); H.ring = ring;
  // scanner-skive der glider op og ned
  const scan = new THREE.Mesh(new THREE.RingGeometry(span * 0.62, span * 0.64, 96), new THREE.MeshBasicMaterial({ color: CY, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  scan.rotation.x = -Math.PI / 2; scene.add(scan);
  H.scan = scan;
  const fit = () => { const w = view.clientWidth || innerWidth, h = view.clientHeight || innerHeight; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  H.ro = new ResizeObserver(fit); H.ro.observe(view); fit();
  wireOrbit(view);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "calm";
  const tick = (now) => {
    if (!H?.alive) return;
    H.raf = requestAnimationFrame(tick);
    if (H.to && !H.dragging) { let dr = H.to.rot - H.rot; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); H.rot += dr * 0.12; H.tilt += (H.to.tilt - H.tilt) * 0.12; if (H.to.dist) H.dist += (H.to.dist - H.dist) * 0.12; if (Math.abs(dr) < 0.004 && Math.abs(H.to.tilt - H.tilt) < 0.004) H.to = null; }
    else if (!H.dragging && !reduce && !H.edit && !H.gyro && H.auto) H.rot += 0.0016;
    H.explode += (H.explodeTo - H.explode) * 0.12;
    H.par.rot += (H.parTo.rot - H.par.rot) * 0.15; H.par.tilt += (H.parTo.tilt - H.par.tilt) * 0.15;
    applyPhase();
    const rot = H.rot + H.par.rot, tilt = H.tilt + H.par.tilt, eV = H.exMode === "vaegge" ? 0 : H.explode;
    const r = span * 2.1 * H.dist * Math.max(1, 1.25 / Math.max(cam.aspect, 0.3)) * (1 + (H.exMode === "lodret" ? 0 : H.explode) * 0.25), ty = 0.9 + eV * 0.5;
    cam.position.set(...camPos(rot, tilt, r, ty)); cam.up.set(0, 1, 0); cam.lookAt(0, ty, 0);
    if (H.parts && !reduce) { const a = H.parts.pts.geometry.attributes.position; for (let i = 0; i < H.parts.sp.length; i++) { let y = a.array[i * 3 + 1] + H.parts.sp[i]; if (y > H.parts.top) y = 0; a.array[i * 3 + 1] = y; } a.needsUpdate = true; }
    if (H.beam) H.beam.material.opacity = H.edit ? 0.012 : 0.028;
    scene.fog.near = r * 1.15; scene.fog.far = r * 3.4;
    for (const sp of H.tags || []) sp.quaternion.copy(cam.quaternion);
    if (H.groups?.ny?.visible && !reduce) { const k = 0.75 + 0.25 * Math.sin(now / 420); H.groups.ny.children.forEach((c) => { if (c.userData.base != null) c.material.opacity = c.userData.base * k; }); }
    scan.visible = !H.edit && !scan.userData.off;
    scan.position.y = reduce ? -1 : ((now / 2600) % 1) * (totH(H.m) / 1000 + 2);
    renderer.render(scene, cam);
  };
  H.raf = requestAnimationFrame(tick);
}

// ---------------- geometri (bygges om efter hver ændring) ----------------
function buildGeometry() {
  const { THREE, root, cx, cy } = H, CY = "#3ee8ff";
  for (const c of [...root.children]) { root.remove(c); c.traverse?.((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); }
  const P = (p) => [p[0] / 1000 - cx, p[2] / 1000, p[1] / 1000 - cy];   // mm → m, z op
  const mesh = mesh3d(H.m), groups = {};
  H.tags = [];
  const A = H.alpha || 1, mk = (g, idx) => {
    const pos = [];
    for (const fi of idx) { const [a, bq, c, d] = mesh.faces[fi].v.map((k) => mesh.vertices[k]).map(P); pos.push(...a, ...bq, ...c, ...a, ...c, ...d); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const fill = new THREE.Mesh(geo, H.solid
      ? new THREE.MeshLambertMaterial({ color: g === "roof" ? "#5fc8ff" : CY, emissive: "#06303c", transparent: true, opacity: g === "slab" ? 0.12 : g === "roof" ? 0.1 : 0.09, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      : new THREE.MeshBasicMaterial({ color: CY, transparent: true, opacity: g === "slab" ? 0.16 : 0.07, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    fill.material.opacity = Math.min(0.85, fill.material.opacity * A); fill.userData.base = fill.material.opacity;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: g === "roof" ? "#7fd6ff" : "#9ff6ff", transparent: true, opacity: 0.85 }));
    const grp = new THREE.Group(); grp.add(fill, edges);
    if (g === "roof") fill.userData.pick = { kind: "roof" };
    return grp;
  };
  for (const [g, idx] of Object.entries(mesh.groups)) {
    if (g !== "wall") {
      const grp = mk(g, idx); root.add(grp); groups[g] = grp;
      // Taget: tagsten/lægter, rygning, tagfod og skotrender som tynde lysende linjer – så tagets form kan læses
      if (g === "roof" && mesh.lines?.roof?.length) {
        const lp = []; for (const L of mesh.lines.roof) lp.push(...P(L.slice(0, 3)), ...P(L.slice(3, 6)));
        const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
        grp.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: "#7fd6ff", transparent: true, opacity: 0.32, depthWrite: false })));
      }
      continue;
    }
    // Vægge: én undergruppe pr. væg, så de kan skilles ad hver for sig
    const per = new Map();
    for (const fi of idx) { const vs = mesh.faces[fi].v.map((k) => mesh.vertices[k]), wi = nearestWall(H.m, vs.reduce((q, v) => q + v[0], 0) / 4, vs.reduce((q, v) => q + v[1], 0) / 4); (per.get(wi) || per.set(wi, []).get(wi)).push(fi); }
    const wg = new THREE.Group(); for (const [wi, fis] of per) { const sub = mk("wall", fis); sub.userData.wi = wi; wg.add(sub); }
    root.add(wg); groups.wall = wg;
  }
  H.out = wallOutward(H.m);
  const op = new THREE.Group(), byW = new Map();
  // Døre er gule, vinduer lyseblå – ellers ligner alle åbninger døre på afstand
  for (const fr of openingFrames(H.m)) { const pts = fr.pts.map(P), key = fr.wi + (fr.kind === "door" ? ":d" : ":v"), lp = byW.get(key) || byW.set(key, []).get(key); for (let i = 0; i < 4; i++) lp.push(...pts[i], ...pts[(i + 1) % 4]); }
  for (const [key, lp] of byW) { const door = key.endsWith(":d"), g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3)); const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: door ? "#ffd36e" : "#9fdcff", transparent: true, opacity: door ? 0.95 : 0.8 })); ls.userData.wi = parseInt(key, 10); ls.userData.base = door ? 0.95 : 0.8; op.add(ls); }
  // Glaspartier i udestuen: lysende ruder i samme gruppe som åbningerne, så de følger væggen ved adskillelse
  for (const gp of glassPanes(H.m)) {
    const [a, bq, c, d] = gp.pts.map(P), geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...bq, ...c, ...a, ...c, ...d], 3));
    const pane = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#7df3ff", transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    pane.userData.wi = gp.wi; pane.userData.base = 0.28; pane.userData.glas = true; op.add(pane);
  }
  root.add(op); groups.openings = op;
  // Usynlige "greb" til at trykke på: én kasse pr. væg og pr. åbning
  const picks = new THREE.Group(), Hh = totH(H.m) / 1000, inv = new THREE.MeshBasicMaterial({ visible: false });
  (H.m.walls || []).forEach((w, i) => {
    const g = wallGeom(w), t = Math.max(0.25, (w.thickness || 300) / 1000);
    const wh = w.type === "int" ? (H.m.wallHeight || 2600) / 1000 : Hh, box = new THREE.Mesh(new THREE.BoxGeometry(g.len / 1000, wh, t), inv);
    box.position.set((w.x1 + w.x2) / 2000 - cx, wh / 2, (w.y1 + w.y2) / 2000 - cy); box.rotation.y = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
    box.userData.pick = { kind: "wall", i }; picks.add(box);
    (w.openings || []).forEach((o, j) => {
      const [x, y] = along(w, o.pos, g), ob = new THREE.Mesh(new THREE.BoxGeometry(o.width / 1000, o.height / 1000, t + 0.08), inv);
      ob.position.set(x / 1000 - cx, ((o.sill || 0) + o.height / 2) / 1000, y / 1000 - cy); ob.rotation.y = box.rotation.y;
      ob.userData.pick = { kind: "opening", i, j }; picks.add(ob);
    });
  });
  root.add(picks); H.picks = picks; H.groups = groups;
  const lit = (geo, color, fillOp, lineOp = 0.85) => { const f = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: Math.min(0.85, fillOp * A), side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); f.userData.base = f.material.opacity;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color, transparent: true, opacity: lineOp })); e.userData.base = lineOp; return [f, e]; };
  // Inventar: hver ting som en lille lys-kasse (trappen som trin) på den etage, den står
  { const ig = new THREE.Group(), IC = "#c9a6ff";
    for (const t of allItems(H.m)) {
      const g = new THREE.Group(), w = t.w / 1000, d = t.d / 1000, h = Math.max(0.03, t.h / 1000);
      const box = (bw, bh, bd, x, y, z) => { for (const o of lit(new THREE.BoxGeometry(bw, bh, bd), IC, 0.1, 0.75)) { o.position.set(x, y, z); g.add(o); } };
      if (t.type === "trappe") { const n = stairSteps(h * 1000); for (let i = 0; i < n; i++) box(w, 0.04, d / n, 0, (h / n) * (i + 1), -d / 2 + (d / n) * (i + 0.5)); }
      else box(w, h, d, 0, h / 2, 0);
      g.position.set(t.x / 1000 - cx, t.z / 1000 + 0.02, t.y / 1000 - cy); g.rotation.y = t.type === "trappe" ? ((t.rot || 0) % 180 === 90 ? Math.PI / 2 : 0) : -((t.rot || 0) * Math.PI) / 180; ig.add(g);   // trappen stiger samme vej som i 3D-visningen
      const pk = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), inv); pk.position.set(g.position.x, t.z / 1000 + h / 2, g.position.z); pk.rotation.y = g.rotation.y; pk.userData.pick = { kind: "item", i: t.idx, floor: t.floor }; picks.add(pk);
    }
    root.add(ig); groups.inv = ig; }
  // Etagedæk mellem etagerne, med hul hvor trappen kommer op (følger indervæggenes trin)
  { const dg = new THREE.Group();
    try { for (const d of deckPlates(H.m)) for (const r of d.rects) { const geo = new THREE.BoxGeometry((r.x1 - r.x0) / 1000, (d.z1 - d.z0) / 1000, (r.y1 - r.y0) / 1000); for (const o of lit(geo, "#5fc8ff", 0.09, 0.6)) { o.position.set((r.x0 + r.x1) / 2000 - cx, (d.z0 + d.z1) / 2000, (r.y0 + r.y1) / 2000 - cy); dg.add(o); } } } catch {}
    root.add(dg); groups.deck = dg; }
  // Udestue/tilbygning: eget fladt tag som lysende plade og et skilt med navn og areal
  { const ax = new THREE.Group(), AC = "#59ffc8";
    for (const a of annexParts(H.m)) {
      const w = (a.x1 - a.x0) / 1000 + 0.5, d = (a.y1 - a.y0) / 1000 + 0.5, x = (a.x0 + a.x1) / 2000 - cx, z = (a.y0 + a.y1) / 2000 - cy, y = a.z / 1000 + 0.22, geo = new THREE.BoxGeometry(w, 0.1, d);
      for (const o of lit(geo, AC, 0.16, 0.95)) { o.position.set(x, y, z); ax.add(o); }
      const tag = textSprite(`${a.navn.toUpperCase()} · GLAS OG FLADT TAG`, AC, 1.05); tag.position.set(x, y + 0.75, z); ax.add(tag); H.tags.push(tag);
      const pk = new THREE.Mesh(geo, inv); pk.position.set(x, y, z); pk.userData.pick = { kind: "annex", i: a.i }; picks.add(pk);
    }
    root.add(ax); groups.glas = ax; }
  // Grunden om huset: skel (stiplet), udhuse som klodser, terrasse og indkørsel som flader
  { const sg = siteGeometry(H.m);
    if (sg) {
      const st = new THREE.Group(), SC = "#59ffc8", UC = "#8fb7ff", V2 = ([x, y]) => new THREE.Vector2(x / 1000 - cx, y / 1000 - cy);
      if (sg.grund) {
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([...sg.grund, sg.grund[0]].map(([x, y]) => new THREE.Vector3(x / 1000 - cx, 0.015, y / 1000 - cy))), new THREE.LineDashedMaterial({ color: SC, dashSize: 0.7, gapSize: 0.4, transparent: true, opacity: 0.9, fog: false }));
        ln.computeLineDistances(); st.add(ln);
        const fg = new THREE.ShapeGeometry(new THREE.Shape(sg.grund.map(V2))); fg.rotateX(Math.PI / 2);
        const fl = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: SC, transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); fl.position.y = -0.03; st.add(fl);
        const c0 = [...sg.grund].sort((p, q) => p[1] - q[1] || p[0] - q[0])[0], gt = textSprite(`GRUND${H.m.site.grund ? ` · ${H.m.site.grund} m²` : ""}`, SC, 1.05); gt.position.set(c0[0] / 1000 - cx + 1.6, 0.45, c0[1] / 1000 - cy + 0.6); st.add(gt); H.tags.push(gt);
      }
      for (const u of sg.udhuse) {
        try {
          const h = u.h / 1000, geo = new THREE.ExtrudeGeometry(new THREE.Shape(u.pts.map(V2)), { depth: u.aaben ? 0.15 : h, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(0, h, 0);
          for (const o of lit(geo, UC, 0.1, 0.8)) st.add(o);
          const ux = u.pts.reduce((q, p) => q + p[0], 0) / u.pts.length / 1000 - cx, uz = u.pts.reduce((q, p) => q + p[1], 0) / u.pts.length / 1000 - cy;
          if (u.aaben) for (const p of u.pts) { const po = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.1), new THREE.MeshBasicMaterial({ color: UC, transparent: true, opacity: 0.5 })); po.position.set(p[0] / 1000 - cx, h / 2, p[1] / 1000 - cy); st.add(po); }
          const tg = textSprite(String(u.type).toUpperCase(), UC, 0.95); tg.position.set(ux, h + 0.5, uz); st.add(tg); H.tags.push(tg);
          const xs = u.pts.map((p) => p[0]), ys = u.pts.map((p) => p[1]), pk = new THREE.Mesh(new THREE.BoxGeometry((Math.max(...xs) - Math.min(...xs)) / 1000, h, (Math.max(...ys) - Math.min(...ys)) / 1000), inv);
          pk.position.set((Math.max(...xs) + Math.min(...xs)) / 2000 - cx, h / 2, (Math.max(...ys) + Math.min(...ys)) / 2000 - cy); pk.userData.pick = { kind: "udhus", i: u.i }; picks.add(pk);
        } catch {}
      }
      sg.dele.forEach((e, i) => {
        const w = (e.x1 - e.x0) / 1000, d = (e.y1 - e.y0) / 1000, h = Math.max(0.04, e.h / 1000), x = (e.x0 + e.x1) / 2000 - cx, z = (e.y0 + e.y1) / 2000 - cy, col = e.type === "terrasse" ? "#ffcf8a" : "#b9c8d6", geo = new THREE.BoxGeometry(w, h, d);
        for (const o of lit(geo, col, 0.14, 0.9)) { o.position.set(x, h / 2, z); st.add(o); }
        if (e.type === "terrasse") { const lp = [], n = Math.floor((w > d ? d : w) / 0.3); for (let k = 1; k < n; k++) { if (w > d) lp.push(x - w / 2, h + 0.005, z - d / 2 + k * 0.3, x + w / 2, h + 0.005, z - d / 2 + k * 0.3); else lp.push(x - w / 2 + k * 0.3, h + 0.005, z - d / 2, x - w / 2 + k * 0.3, h + 0.005, z + d / 2); }
          const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3)); st.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.3 }))); }
        const tg = textSprite(`${e.navn.toUpperCase()} · ${String(e.areal).replace(".", ",")} m²`, col, 0.95); tg.position.set(x, h + 0.45, z); st.add(tg); H.tags.push(tg);
        const pk = new THREE.Mesh(geo, inv); pk.position.set(x, h / 2, z); pk.userData.pick = { kind: "site", i }; picks.add(pk);
      });
      st.userData.noclip = true; root.add(st); groups.site = st;
    } }
  // Før/efter et forslag: fjernede vægge røde, nye grønne, nye åbninger som gule lyssøjler, nye møbler lilla
  if (H.cmp) {
    const mk = H.cmp.marks, cg = new THREE.Group(), after = H.cmp.side === "b", hh = (H.m.wallHeight || 2600) / 1000;
    const wbox = (sg, color, op) => { const L = Math.hypot(sg.x2 - sg.x1, sg.y2 - sg.y1) / 1000; for (const o of lit(new THREE.BoxGeometry(L, hh, Math.max(0.16, sg.t / 1000 + 0.08)), color, op, 1)) { o.position.set((sg.x1 + sg.x2) / 2000 - cx, hh / 2, (sg.y1 + sg.y2) / 2000 - cy); o.rotation.y = -Math.atan2(sg.y2 - sg.y1, sg.x2 - sg.x1); o.renderOrder = 4; cg.add(o); } };
    const skilt = (t, color, x, y, h) => { const sp = textSprite(t, color, 1.05); sp.position.set(x / 1000 - cx, h, y / 1000 - cy); cg.add(sp); H.tags.push(sp); };
    for (const sg of mk.vaek) { wbox(sg, "#ff6b6b", after ? 0.08 : 0.3); skilt(after ? "VÆG VÆK" : "FJERNES", "#ff9d9d", (sg.x1 + sg.x2) / 2, (sg.y1 + sg.y2) / 2, hh + 0.4); }
    if (after) {
      for (const sg of mk.nye) { wbox(sg, "#4ade80", 0.3); skilt("NY VÆG", "#8af0b0", (sg.x1 + sg.x2) / 2, (sg.y1 + sg.y2) / 2, hh + 0.4); }
      for (const o of mk.aabninger) { const col = o.type === "door" ? "#fbbf24" : "#40c8ff", py = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, hh + 1.2, 12), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })); py.position.set(o.x / 1000 - cx, (hh + 1.2) / 2, o.y / 1000 - cy); cg.add(py); skilt(o.type === "door" ? "NY DØR" : "NYT GLAS", col, o.x, o.y, hh + 1.45); }
      for (const t of mk.moebler) { const q = ((t.rot || 0) % 180) === 90, w = ((q ? t.d : t.w) || 600) / 1000 + 0.12, d = ((q ? t.w : t.d) || 600) / 1000 + 0.12; for (const o of lit(new THREE.BoxGeometry(w, 0.04, d), "#e0b3ff", 0.35, 1)) { o.position.set(t.x / 1000 - cx, 0.05, t.y / 1000 - cy); cg.add(o); } }
      for (const n of mk.navne) skilt("NYT: " + n.text.toUpperCase(), "#8af0b0", n.x, n.y, 2.05);
    }
    cg.userData.noclip = true; root.add(cg); groups.cmp = cg;
  }
  // Rum: farvet gulv og svævende navn + areal
  const rooms = new THREE.Group(), tints = ["#3ee8ff", "#7d9bff", "#59ffc8", "#c58bff", "#ffd36e", "#ff8fb1"];
  roomTags(H.m).forEach((r, k) => {
    const bw = (r.bbox.x1 - r.bbox.x0) / 1000, bd = (r.bbox.y1 - r.bbox.y0) / 1000;
    if (r.rect) {   // farvet gulv kun for rektangulære rum (L-formede ville dække naborum)
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(bw * 0.96, bd * 0.96), new THREE.MeshBasicMaterial({ color: tints[k % tints.length], transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      fl.rotation.x = -Math.PI / 2; fl.position.set((r.bbox.x0 + r.bbox.x1) / 2000 - cx, 0.03, (r.bbox.y0 + r.bbox.y1) / 2000 - cy); rooms.add(fl);
    }
    const tag = textSprite(r.text, tints[k % tints.length]); tag.position.set(r.x / 1000 - cx, 1.25, r.y / 1000 - cy); rooms.add(tag); H.tags.push(tag);
  });
  rooms.visible = H.showRooms; root.add(rooms); groups.rooms = rooms;
  // Kloak under huset (fra kloaktegningen): farvede rør 0,6 m under terræn og brønde som lodrette ringe
  const kl = H.m.site?.kloak;
  if (kl?.ledninger?.length) {
    const KC = { spildevand: "#d39257", regnvand: "#59b4ff", faelles: "#b48cff", draen: "#5fe0a0" }, kg = new THREE.Group();
    for (const l of kl.ledninger) {
      const pts = l.pts.map(([x, y]) => new THREE.Vector3(x / 1000 - cx, -0.6, y / 1000 - cy));
      kg.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: KC[l.type] || KC.spildevand, transparent: true, opacity: 0.95 })));
    }
    for (const b of kl.broende || []) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 20, 1, true), new THREE.MeshBasicMaterial({ color: "#e9f6ff", wireframe: true, transparent: true, opacity: 0.6 }));
      ring.position.set(b.x / 1000 - cx, -0.3, b.y / 1000 - cy); kg.add(ring);
    }
    root.add(kg); groups.kloak = kg;
  }
  // Spejling i gulvet: svag, omvendt kopi af huset
  const refl = new THREE.Group();
  for (const k of ["slab", "wall", "roof", "openings"]) {
    const src = groups[k]; if (!src) continue;
    const c = src.clone(true); c.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.opacity = (o.material.opacity || 1) * 0.12; } });
    c.userData.src = src; refl.add(c);
  }
  root.add(refl); H.refl = refl;
  // Skilte ved adskillelse
  { const lg = new THREE.Group(), hh = totH(H.m) / 1000, sx = H.span * 0.52;
    for (const [k, t, y] of [["roof", "TAG", hh + 0.8], ["wall", "VÆGGE", hh / 2], ["slab", "FUNDAMENT", 0]]) { const sp = textSprite(t, "#9ff6ff", 1.15); sp.position.set(sx, y, 0); sp.userData.k = k; sp.userData.y0 = y; lg.add(sp); H.tags.push(sp); }
    lg.visible = false; lg.userData.noclip = true; root.add(lg); groups.labels = lg; }
  // Tilbygning: nye vægge i varm rød hologramfarve, der pulserer, og et skilt med areal
  const nyW = (H.m.walls || []).filter((w) => w.phase === "ny");
  if (nyW.length) {
    const ng = new THREE.Group();
    try {
      const nm = mesh3d({ walls: nyW, wallHeight: H.m.wallHeight || 2600, slab: false, roof: { type: "flat", overhang: 0 } }), pos = [];
      for (const fi of nm.groups.wall || []) { const [a, bq, c, d] = nm.faces[fi].v.map((k) => nm.vertices[k]).map(P); pos.push(...a, ...bq, ...c, ...a, ...c, ...d); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      const f = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#ff6a4d", transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); f.userData.base = 0.2;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: "#ffb199", transparent: true, opacity: 1 })); e.userData.base = 1;
      ng.add(f, e);
    } catch {}
    const a = H.m.annex;
    if (a) { const t = textSprite(`NY · ${(Math.round((a.width * a.depth) / 1e5) / 10).toString().replace(".", ",")} m²`, "#ffb199", 1.15); t.position.set((a.x0 + a.x1) / 2000 - cx, totH(H.m) / 1000 + 0.9, (a.y0 + a.y1) / 2000 - cy); ng.add(t); H.tags.push(t); }
    ng.visible = H.showNew; root.add(ng); groups.ny = ng;
  }
  // Mål: ydermål langs to sider og højde
  {
    const bb = bounds(H.m), dg = new THREE.Group(), x0 = bb.minX / 1000 - cx, x1 = bb.maxX / 1000 - cx, z0 = bb.minY / 1000 - cy, z1 = bb.maxY / 1000 - cy, off = 0.9, hh = totH(H.m) / 1000;
    const seg = []; const L = (a, b) => seg.push(...a, ...b);
    L([x0, 0.02, z1 + off], [x1, 0.02, z1 + off]); L([x0, 0.02, z1 + off - 0.25], [x0, 0.02, z1 + off + 0.25]); L([x1, 0.02, z1 + off - 0.25], [x1, 0.02, z1 + off + 0.25]);
    L([x1 + off, 0.02, z0], [x1 + off, 0.02, z1]); L([x1 + off - 0.25, 0.02, z0], [x1 + off + 0.25, 0.02, z0]); L([x1 + off - 0.25, 0.02, z1], [x1 + off + 0.25, 0.02, z1]);
    L([x1 + off, 0, z1 + off], [x1 + off, hh, z1 + off]);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
    dg.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#ffd36e", transparent: true, opacity: 0.9 })));
    const m2 = (v) => `${(Math.round(v / 10) / 100).toFixed(2).replace(".", ",")} m`;
    const t1 = textSprite(m2(bb.w), "#ffd36e", 1.1); t1.position.set((x0 + x1) / 2, 0.35, z1 + off + 0.2);
    const t2 = textSprite(m2(bb.d), "#ffd36e", 1.1); t2.position.set(x1 + off + 0.2, 0.35, (z0 + z1) / 2);
    const t3 = textSprite(`H ${m2(totH(H.m))}`, "#ffd36e", 1.1); t3.position.set(x1 + off, hh + 0.35, z1 + off);
    dg.add(t1, t2, t3); H.tags.push(t1, t2, t3);
    dg.visible = H.showDims; root.add(dg); groups.dims = dg;
  }
  // Snitplan: glødende flade der viser hvor huset er skåret
  {
    const bb = bounds(H.m), hh = totH(H.m) / 1000 + 3;
    const pl = new THREE.Mesh(new THREE.PlaneGeometry((bb.d + 2400) / 1000, hh), new THREE.MeshBasicMaterial({ color: "#ff5ad9", transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    const ed = new THREE.LineSegments(new THREE.EdgesGeometry(pl.geometry), new THREE.LineBasicMaterial({ color: "#ff8be6", transparent: true, opacity: 0.8 }));
    const cp = new THREE.Group(); cp.add(pl, ed); cp.rotation.y = Math.PI / 2; cp.position.set(0, hh / 2 - 0.4, (bb.minY + bb.maxY) / 2000 - cy); cp.userData.noclip = true;
    root.add(cp); groups.cutPlane = cp;
  }
  root.traverse((o) => { if (o.material && !o.isSprite && !o.parent?.userData?.noclip && !o.userData.noclip) o.material.clippingPlanes = [H.clip]; });
  setClip();
  // Markering af det valgte (orange)
  if (H.sel) {
    const target = H.sel.kind === "roof" ? groups.roof?.children[0] : picks.children.find((c) => c.userData.pick.kind === H.sel.kind && c.userData.pick.i === H.sel.i && c.userData.pick.j === H.sel.j && (c.userData.pick.floor || 0) === (H.sel.floor || 0));
    if (target) {
      const hl = new THREE.LineSegments(new THREE.EdgesGeometry(target.geometry, 20), new THREE.LineBasicMaterial({ color: "#ff9f43", transparent: true, opacity: 1 }));
      hl.position.copy(target.position); hl.rotation.copy(target.rotation); hl.renderOrder = 5; root.add(hl);
      if (H.sel.kind === "wall") { const w = H.m.walls[H.sel.i], dim = textSprite(`${(Math.round(wallGeom(w).len / 100) / 10).toFixed(1).replace(".", ",")} m`, "#ffcf8a", 1.25); dim.position.set(target.position.x, totH(H.m) / 1000 + 0.45, target.position.z); root.add(dim); H.tags.push(dim); }
      if (H.sel.kind !== "roof") { const glow = new THREE.Mesh(target.geometry.clone(), new THREE.MeshBasicMaterial({ color: "#ff9f43", transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending })); glow.position.copy(target.position); glow.rotation.copy(target.rotation); root.add(glow); }
    } else H.sel = null;
  }
}

function textSprite(text, color = "#bff8ff", scale = 1) {
  const { THREE } = H, c = document.createElement("canvas"), x = c.getContext("2d"), fs = 44;
  x.font = `600 ${fs}px Inter, system-ui, sans-serif`; const w = Math.ceil(x.measureText(text).width) + 40;
  c.width = w; c.height = fs + 30; x.font = `600 ${fs}px Inter, system-ui, sans-serif`;
  x.fillStyle = "rgba(2,14,20,.85)"; x.strokeStyle = color; x.lineWidth = 3;
  x.beginPath(); x.roundRect?.(2, 2, w - 4, c.height - 4, 14); x.fill(); x.stroke();
  x.fillStyle = color; x.textBaseline = "middle"; x.fillText(text, 20, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false }));
  const vw = H.el.querySelector("#hcView"), asp = (vw?.clientWidth || innerWidth) / (vw?.clientHeight || innerHeight);   // stående telefon: kameraet står længere væk, så skiltene gøres større
  const k = 0.0068 * scale * Math.max(1, H.span / 12) * Math.max(1, Math.min(1.6, (1.25 / asp) * 0.6)); sp.scale.set(w * k, c.height * k, 1); sp.renderOrder = 10;
  return sp;
}

function setClip() {
  if (!H?.clip) return;
  const bb = bounds(H.m), ax = H.clipAxis, hh = totH(H.m) / 1000 + 3;
  const c = ax === "x" ? (bb.minX + bb.w * H.clipF) / 1000 - H.cx : ax === "y" ? (bb.minY + bb.d * H.clipF) / 1000 - H.cy : H.clipF * hh - 0.1;
  H.clip.normal.set(ax === "x" ? -1 : 0, ax === "z" ? -1 : 0, ax === "y" ? -1 : 0);
  H.clip.constant = H.clipOn ? c : 1e9;
  const cp = H.groups?.cutPlane; if (!cp) return;
  cp.visible = H.clipOn; cp.scale.set(1, 1, 1);
  if (ax === "x") { cp.rotation.set(0, Math.PI / 2, 0); cp.position.set(c, hh / 2 - 0.4, (bb.minY + bb.maxY) / 2000 - H.cy); }
  else if (ax === "y") { cp.rotation.set(0, 0, 0); cp.scale.x = (bb.w + 2400) / (bb.d + 2400); cp.position.set((bb.minX + bb.maxX) / 2000 - H.cx, hh / 2 - 0.4, c); }
  else { cp.rotation.set(Math.PI / 2, 0, 0); cp.scale.set((bb.w + 2400) / (bb.d + 2400), (bb.d + 2400) / 1000 / hh, 1); cp.position.set((bb.minX + bb.maxX) / 2000 - H.cx, c, (bb.minY + bb.maxY) / 2000 - H.cy); }
}
function wireRail() {
  const tg = (id, on) => { const b = H.el.querySelector(id); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); };
  H.el.querySelector("#hcCut").onclick = () => { H.clipOn = !H.clipOn; tg("#hcCut", H.clipOn); H.el.querySelector("#hcCutWrap").hidden = !H.clipOn; setClip(); say(H.clipOn ? "Huset er skåret over – træk i skyderen for at flytte snittet" : "Snit slået fra"); };
  H.el.querySelector("#hcCutR").oninput = (e) => { H.clipF = +e.target.value / 100; setClip(); };
  H.el.querySelector("#hcDims").onclick = () => { H.showDims = !H.showDims; tg("#hcDims", H.showDims); if (H.groups.dims) H.groups.dims.visible = H.showDims; };
  const nb = H.el.querySelector("#hcNew"); if (nb) nb.onclick = () => { H.showNew = !H.showNew; tg("#hcNew", H.showNew); if (H.groups.ny) H.groups.ny.visible = H.showNew; };
  const pop = (id) => { for (const p of H.el.querySelectorAll(".hc-pop")) p.hidden = p.id !== id || !p.hidden; };
  const exR = H.el.querySelector("#hcExR"), setEx = (v) => { H.explodeTo = v; exR.value = Math.round(v * 100); tg("#hcExplode", v > 0.02); };
  H.el.querySelector("#hcExplode").onclick = () => { const open = H.el.querySelector("#hcPopEx").hidden; pop("hcPopEx"); if (open && H.explodeTo < 0.05) { setEx(1); say("Adskilt – træk i skyderen, og vælg om væggene også skal ud"); } };
  exR.oninput = () => setEx(+exR.value / 100);
  H.el.querySelectorAll("[data-exm]").forEach((b) => (b.onclick = () => { H.exMode = b.dataset.exm; H.el.querySelectorAll("[data-exm]").forEach((x) => x.classList.toggle("on", x === b)); if (H.explodeTo < 0.05) setEx(1); }));
  H.el.querySelector("#hcExOff").onclick = () => { setEx(0); say("Samlet"); };
  // Lag
  H.el.querySelector("#hcLayers").onclick = () => pop("hcPopLag");
  H.el.querySelectorAll("[data-lag]").forEach((c) => (c.onchange = () => { H.layers[c.dataset.lag] = c.checked; if (c.dataset.lag === "dims" && c.checked) { H.showDims = true; tg("#hcDims", true); } }));
  const lagSet = (fn) => H.el.querySelectorAll("[data-lag]").forEach((c) => { c.checked = fn(c.dataset.lag); H.layers[c.dataset.lag] = c.checked; });
  H.el.querySelector("#hcLagAll").onclick = () => lagSet(() => true);
  H.el.querySelector("#hcLagRaw").onclick = () => { lagSet((k) => ["slab", "wall", "openings", "glas"].includes(k)); say("Råhus: kun fundament, vægge og åbninger"); };
  H.el.querySelector("#hcLagClean").onclick = () => { lagSet((k) => !["refl", "grid", "fx", "labels"].includes(k)); say("Ren visning uden effekter"); };
  H.el.querySelector("#hcAlpha").oninput = (e) => { H.alpha = +e.target.value / 100; clearTimeout(H.alphaT); H.alphaT = setTimeout(buildGeometry, 60); };
  // Vinkler: hele vejen rundt
  H.el.querySelector("#hcViews").onclick = () => pop("hcPopView");
  H.el.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => { const v = VIEWS[b.dataset.view]; const sgb = b.dataset.view === "grund" ? siteGeometry(H.m)?.box : null;
    H.to = { rot: v[1], tilt: v[2], dist: b.dataset.view === "inde" ? 0.45 : sgb ? Math.max(1, Math.min(2.8, (Math.max(sgb.x1 - sgb.x0, sgb.y1 - sgb.y0) / 1000 / H.span) * 0.62)) : 1 }; H.auto = false; tg("#hcAuto", false); say(v[0]); }));
  H.el.querySelector("#hcAuto").onclick = () => { H.auto = !H.auto; tg("#hcAuto", H.auto); };
  H.el.querySelector("#hcSpin").onclick = () => { H.auto = false; tg("#hcAuto", false); H.tilt = 0.35; const r0 = H.rot; let k = 0; const t = setInterval(() => { if (!H || H.dragging) return clearInterval(t); k += 0.02; H.rot = r0 + k * Math.PI * 2; if (k >= 1) clearInterval(t); }, 30); say("En tur hele vejen rundt"); };
  H.el.querySelector("#hcShot").onclick = () => { try { H.renderer.render(H.scene, H.cam); const a = document.createElement("a"); a.href = H.renderer.domElement.toDataURL("image/png"); a.download = "hologram.png"; a.click(); say("Billedet er gemt"); } catch (e) { say("Kunne ikke gemme billedet"); } };
  H.el.querySelectorAll("[data-cax]").forEach((b) => (b.onclick = () => { H.clipAxis = b.dataset.cax; H.el.querySelectorAll("[data-cax]").forEach((x) => x.classList.toggle("on", x === b)); setClip(); }));
  H.el.querySelector("#hcRooms").onclick = () => { H.showRooms = !H.showRooms; tg("#hcRooms", H.showRooms); };
  H.el.querySelector("#hcSolid").onclick = () => { H.solid = !H.solid; tg("#hcSolid", H.solid); buildGeometry(); };
  H.el.querySelector("#hcGyro").onclick = async () => {
    if (H.gyro) { removeEventListener("deviceorientation", H.gyro); H.gyro = null; H.parTo = { rot: 0, tilt: 0 }; tg("#hcGyro", false); return; }
    try { if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) { if ((await DeviceOrientationEvent.requestPermission()) !== "granted") return say("Tilladelse til bevægelse blev afvist"); } } catch {}
    let base = null;
    H.gyro = (e) => { if (e.beta == null) return; base ||= { beta: e.beta, gamma: e.gamma }; H.parTo = tiltParallax(e.beta, e.gamma, base); };
    addEventListener("deviceorientation", H.gyro); tg("#hcGyro", true); say("Vip telefonen for at kigge rundt om huset");
  };
  // Computer: let dybde når musen bevæger sig
  H.el.addEventListener("pointermove", (e) => { if (H.gyro || e.pointerType !== "mouse" || H.dragging) return; H.parTo = { rot: (e.clientX / innerWidth - 0.5) * 0.25, tilt: (e.clientY / innerHeight - 0.5) * 0.15 }; });
}

// ---------------- redigering ----------------
const say = (t) => { const s = H?.el.querySelector("#hrSay"); if (s) { s.textContent = t; s.classList.remove("show"); void s.offsetWidth; s.classList.add("show"); } };
function setEdit(on) {
  H.edit = on; const b = H.el.querySelector("#hcEdit");
  b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
  H.el.classList.toggle("editing", on);
  H.el.querySelector("#hcEditBar").hidden = !on;
  if (H.sel && !["wall", "opening", "roof"].includes(H.sel.kind)) { H.sel = null; buildGeometry(); }
  paintInfo();
  if (on) { H.dist = Math.min(H.dist, 0.86); H.tilt = Math.min(H.tilt, 0.42); H.t = PHASES.length; const r = H.el.querySelector("#hcT"); if (r) r.value = H.t; say(H.demo ? "Redigerer eksempelhuset – det gemmes som ny tegning" : "Tryk på en væg, et vindue eller taget"); }
  else { H.sel = null; buildGeometry(); }
  paintTools();
}
function commit(m, msg) {
  if (!m || m === H.m) return;
  H.undo.push(H.m); if (H.undo.length > 40) H.undo.shift();
  H.m = m; buildGeometry(); paintTools(); paintFacts();
  try { if (H.onChange) H.onChange(m); else { state.settings.cadModel = m; import("./core.js").then((c) => c.save("settings")); } } catch {}
  if (msg) say(msg);
}
// Boksen med mål, materiale og rum for det, der er trykket på (når der ikke redigeres)
function paintInfo() {
  const box = H?.el.querySelector("#hcInfo"); if (!box) return;
  let info = null; try { info = !H.edit && H.sel ? inspect(H.m, H.sel) : null; } catch {}
  box.hidden = !info; H.el.classList.toggle("has-info", !!info); if (!info) return;
  box.innerHTML = `<header><b>${esc(info.titel)}</b><button type="button" class="hc-x" id="hcInfoX" aria-label="Luk">✕</button></header><p class="hc-info-r">▦ ${esc(info.rum)}</p><dl>${info.linjer.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
  box.querySelector("#hcInfoX").onclick = () => { H.sel = null; buildGeometry(); paintInfo(); };
}
// Før/efter et forslag fra Planløsning
function wireCompare() {
  const c = H.cmp, bar = H.el.querySelector("#hcCmp"); if (!c || !bar) return;
  const show = (side) => { c.side = side; H.m = side === "a" ? c.a : c.b; H.sel = null; buildGeometry(); paintFacts(); paintInfo();
    bar.querySelectorAll("[data-cmp]").forEach((b) => b.classList.toggle("on", b.dataset.cmp === side));
    bar.querySelector("#hcCmpT").textContent = side === "a" ? "Huset som det er nu – det røde forsvinder" : c.marks.tekst; };
  bar.querySelectorAll("[data-cmp]").forEach((b) => (b.onclick = () => show(b.dataset.cmp)));
  const use = bar.querySelector("#hcCmpUse"); if (use) use.onclick = () => { const fn = c.onUse, m = c.b; closeHologram(); fn(m); };
  // Ændringerne sker inde i huset: tag og udestue-skilt slukkes, og huset ses skråt oppefra og lidt tættere på
  for (const k of ["roof", "glas"]) { H.layers[k] = false; const cb = H.el.querySelector(`[data-lag="${k}"]`); if (cb) cb.checked = false; }
  H.auto = false; H.el.querySelector("#hcAuto")?.classList.remove("on"); H.to = { rot: -0.5, tilt: 0.95, dist: 0.82 };
}
function paintFacts() { const f = holoFacts(H.m), el = H.el.querySelector(".hc-facts"); if (el) el.innerHTML = `${f.w} × ${f.d} m · ${f.area} m² · ${f.walls} vægge · ${f.openings} åbninger · ${f.etager > 1 ? `${f.etager} etager · ` : ""}højde ${f.h} m${f.dele > 1 ? ` · ${f.dele} tagdele` : ""}`; }
function tryDo(fn, msg) { try { commit(fn(H.m), msg); } catch (e) { say(e.message); } }
function paintTools() {
  const sel = H.sel, box = H.el.querySelector("#hcTools"), head = H.el.querySelector("#hcSel");
  if (!box) return;
  head.innerHTML = sel ? `<b>${esc(E.describe(H.m, sel))}</b><button type="button" class="hc-x" data-a="desel" aria-label="Fravælg">✕</button>` : `<span class="hc-sel-t">Tryk på en væg, et vindue eller taget · træk i en valgt væg for at flytte den</span>`;
  const B = (a, l, cls = "") => `<button type="button" class="hc-b ${cls}" data-a="${a}">${l}</button>`;
  let h = "";
  if (!sel) h = B("undo", "↶ Fortryd", H.undo.length ? "" : "off") + B("hup", "Vægge +10 cm") + B("hdn", "Vægge −10 cm");
  else if (sel.kind === "wall") h = B("out1", "◀ Ind 10 cm") + B("in1", "Ud 10 cm ▶") + B("out5", "Ind 50 cm") + B("in5", "Ud 50 cm") + B("win", "+ Vindue") + B("door", "+ Dør") + B("del", "Slet væg", "warn") + B("undo", "↶", H.undo.length ? "" : "off");
  else if (sel.kind === "opening") h = B("ol", "◀ Flyt") + B("or", "Flyt ▶") + B("ow", "Bredere") + B("on", "Smallere") + B("del", "Fjern", "warn") + B("undo", "↶", H.undo.length ? "" : "off");
  else h = B("roofn", "Skift tagtype") + B("pu", "Stejlere") + B("pd", "Fladere") + B("hup", "Vægge +10 cm") + B("hdn", "Vægge −10 cm") + B("undo", "↶", H.undo.length ? "" : "off");
  box.innerHTML = h;
}
function wireEdit() {
  const bar = H.el.querySelector("#hcEditBar");
  bar.addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    const s = H.sel;
    const acts = {
      desel: () => { H.sel = null; buildGeometry(); paintTools(); },
      undo: () => { if (!H.undo.length) return; H.m = H.undo.pop(); H.sel = null; buildGeometry(); paintTools(); paintFacts(); try { H.onChange ? H.onChange(H.m) : (state.settings.cadModel = H.m); } catch {} say("Fortrudt"); },
      in1: () => tryDo((m) => E.nudgeWall(m, s.i, 100)), out1: () => tryDo((m) => E.nudgeWall(m, s.i, -100)),
      in5: () => tryDo((m) => E.nudgeWall(m, s.i, 500)), out5: () => tryDo((m) => E.nudgeWall(m, s.i, -500)),
      win: () => tryDo((m) => E.insertOpening(m, s.i, "window"), "Vindue sat i"), door: () => tryDo((m) => E.insertOpening(m, s.i, "door"), "Dør sat i"),
      del: () => { tryDo((m) => E.removeSelected(m, s), s.kind === "wall" ? "Væg slettet" : "Åbning fjernet"); H.sel = null; buildGeometry(); paintTools(); },
      ol: () => tryDo((m) => E.shiftOpening(m, s.i, s.j, -200)), or: () => tryDo((m) => E.shiftOpening(m, s.i, s.j, 200)),
      ow: () => tryDo((m) => E.resizeOpening(m, s.i, s.j, 200)), on: () => tryDo((m) => E.resizeOpening(m, s.i, s.j, -200)),
      roofn: () => tryDo((m) => E.nextRoof(m)), pu: () => tryDo((m) => E.setRoof(m, { pitch: Math.min(60, (m.roof?.pitch ?? 30) + 5) })), pd: () => tryDo((m) => E.setRoof(m, { pitch: Math.max(5, (m.roof?.pitch ?? 30) - 5) })),
      hup: () => tryDo((m) => E.setWallHeight(m, (m.wallHeight || 2600) + 100)), hdn: () => tryDo((m) => E.setWallHeight(m, (m.wallHeight || 2600) - 100)),
    };
    acts[a]?.();
  });
  // Ret med ord (AI) – også med stemmen
  const form = H.el.querySelector("#hcAsk"), inp = H.el.querySelector("#hcAskIn");
  form.onsubmit = async (e) => {
    e.preventDefault(); const t = inp.value.trim(); if (!t) return;
    if (!H.aiEdit) return say("Åbn hologrammet fra Tegning for at rette med ord");
    say("Retter …"); inp.disabled = true;
    try { const m = await H.aiEdit(H.m, t); H.sel = null; commit(m, "✓ " + t); inp.value = ""; } catch (err) { say("⚠️ " + err.message); } finally { inp.disabled = false; }
  };
  H.el.querySelector("#hcMic").onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return say("Talegenkendelse findes ikke i denne browser");
    const r = new SR(); r.lang = "da-DK"; r.interimResults = false;
    r.onresult = (ev) => { inp.value = ev.results[0][0].transcript; form.requestSubmit(); };
    r.onerror = () => say("Hørte ikke noget – prøv igen"); r.start(); say("Lytter …");
  };
}
// all = også inventar, udestue, udhuse og grund-elementer (når man bare kigger); ved redigering kun væg, åbning og tag
function pickAt(clientX, clientY, all = false) {
  const { THREE, cam, renderer } = H, r = renderer.domElement.getBoundingClientRect(), g = H.groups;
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), cam);
  const seen = { item: g.inv?.visible, annex: g.glas?.visible, udhus: g.site?.visible, site: g.site?.visible };
  const objs = H.picks.children.filter((o) => { const k = o.userData.pick.kind; return k === "wall" || k === "opening" || (all && seen[k]); });
  if (H.groups.roof?.children[0] && (!all || g.roof.visible)) objs.push(H.groups.roof.children[0]);
  const hits = ray.intersectObjects(objs, false); if (!hits.length) return null;
  const kind = (h) => h.object.userData.pick?.kind, solid = hits.find((h) => kind(h) !== "roof") || hits[0];
  // Åbninger går forud for væggen, de sidder i – og man kan pege på et møbel gennem de gennemsigtige vægge
  const op = hits.find((h) => kind(h) === "opening" && h.distance - solid.distance < 0.4);
  const it = all ? hits.find((h) => kind(h) === "item") : null;
  return (op || it || hits[0]).object.userData.pick || null;
}
function planPoint(clientX, clientY) {
  const { THREE, cam, renderer } = H, r = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), cam);
  const p = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -((H.m.wallHeight || 2600) / 2000)), p) ? [p.x * 1000, p.z * 1000] : null;
}

function applyPhase() {
  const p = phaseProgress(H.t), g = H.groups;
  const set = (grp, k, fn) => { if (!grp) return; grp.visible = k > 0.001; fn(grp, k); };
  // Trin: gulv → ydervægge (med vinduer og døre) → indervægge → tag → inventar
  const L = H.layers, kOf = (c) => (H.m.walls?.[c.userData.wi]?.type === "int" ? p[2] : p[1]);
  set(g.slab, p[0], (o, k) => o.scale.set(k, 1, k));
  if (g.wall) { g.wall.visible = p[1] > 0.001; for (const c of g.wall.children) { const k = kOf(c); c.visible = k > 0.001; c.scale.set(1, Math.max(0.001, k), 1); } }
  if (g.openings) { g.openings.visible = p[1] > 0.001; for (const c of g.openings.children) { const k = kOf(c); c.visible = k > 0.001 && !(c.userData.glas && L.glas === false); c.material.opacity = (c.userData.base ?? 0.95) * k; } }
  set(g.roof, p[3], (o, k) => { o.position.y = (1 - k) * 2.5; o.children.forEach((c) => (c.material.opacity = (c.type === "LineSegments" ? 0.85 : (c.userData.base ?? 0.07)) * k)); });
  set(g.glas, p[3], (o, k) => { o.position.y = (1 - k) * 2.5; });
  if (g.deck) g.deck.visible = p[2] > 0.5 && L.slab !== false;
  set(g.inv, p[4], (o, k) => o.scale.set(1, Math.max(0.001, k), 1));
  { const el = H.el.querySelector("#hcStep"), i = Math.min(PHASES.length - 1, Math.max(0, Math.ceil(H.t) - 1)), txt = H.t >= PHASES.length - 0.001 || H.edit ? "" : `Trin ${i + 1} af ${PHASES.length} · ${PHASES[i][2]}`; if (el && el.textContent !== txt) el.textContent = txt; }
  const eV = H.exMode === "vaegge" ? 0 : H.explode, eW = H.exMode === "lodret" ? 0 : H.explode, kW = eW * eW * (3 - 2 * eW) * (1.4 + H.span * 0.07);
  const ex = explodeOffsets(eV, totH(H.m) / 1000);
  for (const grp of [g.wall, g.openings]) for (const c of grp?.children || []) { const o = H.out?.[c.userData.wi]; if (o) c.position.set(o.x * o.k * kW, 0, o.y * o.k * kW); }
  if (g.labels) { g.labels.visible = H.explode > 0.25 && eV > 0; for (const sp of g.labels.children) sp.position.y = sp.userData.y0 + (ex[sp.userData.k] || 0); }
  if (g.slab) g.slab.position.y = ex.slab;
  if (g.roof) g.roof.position.y += ex.roof;
  if (g.glas) g.glas.position.y += ex.roof;
  if (g.inv) g.inv.position.y = ex.rooms;
  if (g.site) g.site.position.y = ex.slab;
  if (g.cmp) g.cmp.visible = H.t >= 2;
  if (g.kloak) g.kloak.position.y = ex.slab * 1.4;
  if (g.rooms) { g.rooms.position.y = ex.rooms; g.rooms.visible = H.showRooms && H.t >= PHASES.length - 0.01; }
  for (const c of H.refl?.children || []) { const s0 = c.userData.src; c.visible = s0.visible; c.position.set(s0.position.x, -s0.position.y - 0.04 + Math.min(0, ex.slab) * 2, s0.position.z); c.scale.set(s0.scale.x, -s0.scale.y, s0.scale.z);
    if (s0 === g.wall || s0 === g.openings) c.children.forEach((cc, i) => { const q = s0.children[i]; if (q) { cc.visible = q.visible; cc.scale.copy(q.scale); cc.position.copy(q.position); } }); }
  H.el.querySelectorAll("[data-ph]").forEach((b, i) => b.classList.toggle("on", p[i] >= 1 || (p[i] > 0 && p[i] < 1)));
  // Lag: det slukkede skjules uanset byggefase
  for (const k of ["slab", "wall", "roof", "openings", "rooms", "dims", "ny", "kloak", "labels", "inv", "glas", "site"]) if (g[k] && L[k] === false) g[k].visible = false;
  if (g.dims && L.dims !== false) g.dims.visible = H.showDims; if (g.ny && L.ny !== false) g.ny.visible = H.showNew;
  if (H.refl) H.refl.visible = L.refl !== false; if (H.ring) H.ring.visible = L.grid !== false;
  const fx = L.fx !== false; if (H.beam) H.beam.visible = fx; if (H.parts) H.parts.pts.visible = fx; if (H.scan) H.scan.userData.off = !fx;
  for (const c of H.refl?.children || []) if (L[["slab", "wall", "roof", "openings"].find((k) => g[k] === c.userData.src)] === false) c.visible = false;
}

function wireTime() {
  const range = H.el.querySelector("#hcT"), play = H.el.querySelector("#hcPlay");
  range.oninput = () => { H.t = +range.value; stopPlay(); };
  H.el.querySelectorAll("[data-ph]").forEach((b) => (b.onclick = () => { H.t = +b.dataset.ph; range.value = H.t; stopPlay(); }));
  let timer = 0;
  const stopPlay = () => { clearInterval(timer); timer = 0; play.textContent = "▶ Byg op"; };
  play.onclick = () => {
    if (timer) return stopPlay();
    H.t = 0; play.textContent = "❚❚ Pause";
    timer = setInterval(() => { if (!H) return clearInterval(timer); H.t = Math.min(PHASES.length, H.t + 0.02); range.value = H.t; if (H.t >= PHASES.length) stopPlay(); }, 40);
  };
}

function wireOrbit(view) {
  const pts = new Map(); let last = null, pinch = 0;
  let drag = null, down = null;
  view.addEventListener("pointerdown", (e) => {
    if (pts.size === 0) down = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (H.edit && pts.size === 0) {
      const hit = pickAt(e.clientX, e.clientY);
      if (hit?.kind === "wall" && H.sel?.kind === "wall" && H.sel.i === hit.i) { const p0 = planPoint(e.clientX, e.clientY); if (p0) { drag = { p0, m0: H.m, i: hit.i }; view.setPointerCapture?.(e.pointerId); return; } }
    }
    view.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); H.dragging = true; last = { x: e.clientX, y: e.clientY };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
  view.addEventListener("pointermove", (e) => {
    if (drag) {
      const p = planPoint(e.clientX, e.clientY); if (!p) return;
      const m = E.dragWall(drag.m0, drag.i, p[0] - drag.p0[0], p[1] - drag.p0[1]);
      if (m !== H.m) { H.m = m; if (!H.rb) H.rb = requestAnimationFrame(() => { H.rb = 0; buildGeometry(); paintFacts(); }); }
      return;
    }
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); H.dist = Math.max(0.18, Math.min(2.8, H.dist * (pinch / Math.max(d, 1)))); pinch = d; return; }
    H.to = null; H.rot -= (e.clientX - last.x) * 0.008; H.tilt = Math.max(-1.3, Math.min(1.5, H.tilt + (e.clientY - last.y) * 0.006)); last = { x: e.clientX, y: e.clientY };
  });
  const up = (e) => {
    if (drag) { const m = H.m; H.m = drag.m0; drag = null; commit(m, "Væg flyttet"); return; }
    pts.delete(e.pointerId); if (!pts.size) H.dragging = false;
    // Kort tryk uden bevægelse = vælg
    if (down && !pts.size && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 400) {
      H.sel = pickAt(e.clientX, e.clientY, !H.edit); buildGeometry(); paintTools(); paintInfo(); if (H.sel && navigator.vibrate) navigator.vibrate(8);
    }
    down = null;
  };
  view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
  view.addEventListener("wheel", (e) => { e.preventDefault(); H.dist = Math.max(0.18, Math.min(2.8, H.dist * (1 + e.deltaY * 0.0012))); }, { passive: false });
}

async function toggleHands() {
  const b = H.el.querySelector("#hcHands"), say = (t) => { const s = H?.el.querySelector("#hrSay"); if (s) { s.textContent = t; s.classList.remove("show"); void s.offsetWidth; s.classList.add("show"); } };
  if (H.hands) { H.hands.stop(); H.hands = null; b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); return; }
  try {
    const { startHands } = await import("./holo-hands.js");
    H.hands = await startHands(H.el, {
      rotate: (dx, dy) => {
        if (H.edit && H.sel?.kind === "wall") {      // greb om den valgte væg: hånden flytter den
          H.handDrag ||= { m0: H.m, acc: [0, 0] };
          const c = Math.cos(H.rot), s = Math.sin(H.rot); H.handDrag.acc[0] += (-dx * c + dy * s) * 9000; H.handDrag.acc[1] += (dx * s + dy * c) * 9000;
          const m = E.dragWall(H.handDrag.m0, H.sel.i, H.handDrag.acc[0], H.handDrag.acc[1]); if (m !== H.m) { H.m = m; buildGeometry(); }
          return;
        }
        H.dragging = true; H.rot -= dx * 6; H.tilt = Math.max(-1.3, Math.min(1.5, H.tilt + dy * 4));
      },
      release: () => { H.dragging = false; if (H.handDrag) { const m = H.m; H.m = H.handDrag.m0; H.handDrag = null; commit(m, "Væg flyttet med hånden"); } }, zoom: (d) => { H.dist = Math.max(0.18, Math.min(2.8, H.dist * (1 - d * 2))); },
      select: () => { if (H.edit) { const r = H.renderer.domElement.getBoundingClientRect(); H.sel = pickAt(r.left + r.width / 2, r.top + r.height / 2); buildGeometry(); paintTools(); say(H.sel ? E.describe(H.m, H.sel) : "Sigt midt på en væg og knib"); } else H.el.querySelector("#hcPlay")?.click(); }, flick: closeHologram, status: say,
    });
    b.classList.add("on"); b.setAttribute("aria-pressed", "true");
  } catch (e) { say(e.message); }
}
