// Hologram af en tegning: bygningen svæver som turkis lys-model, du drejer med fingeren eller hånden,
// og en tidslinje (4D) bygger den op: fundament → vægge → tag → vinduer og døre.
// Rene funktioner øverst (testes i node); three.js hentes først, når hologrammet åbnes.
import { esc, state } from "./core.js";
import { bounds, demoHouse, mesh3d, wallGeom, along } from "./cad.js";

const THREE_URL = "https://esm.sh/three@0.160.0";
export const PHASES = [["slab", "Fundament"], ["wall", "Vægge"], ["roof", "Tag"], ["openings", "Vinduer og døre"]];

/** Hvor langt er hver fase nået ved tid p (0..4)? Ren funktion. */
export function phaseProgress(p) {
  return PHASES.map((_, i) => Math.max(0, Math.min(1, p - i)));
}

/** Rammer omkring vinduer og døre som 3D-linjer (mm). Ren funktion. */
export function openingFrames(m) {
  const out = [];
  for (const w of m.walls || []) {
    const g = wallGeom(w), t = (w.thickness || 300) / 2 + 6;
    for (const o of w.openings || []) {
      for (const side of [1, -1]) {
        const ox = g.nx * t * side, oy = g.ny * t * side, z0 = o.sill || 0, z1 = z0 + o.height;
        const [x0, y0] = along(w, o.pos - o.width / 2, g), [x1, y1] = along(w, o.pos + o.width / 2, g);
        const P = (x, y, z) => [x + ox, y + oy, z];
        out.push({ kind: o.type || (z0 > 0 ? "window" : "door"), pts: [P(x0, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y0, z1)] });
      }
    }
  }
  return out;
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
  return { w: +w.toFixed(1), d: +d.toFixed(1), area: Math.round(w * d), walls: (m.walls || []).length, openings, h: +((m.wallHeight || 2500) / 1000).toFixed(1) };
}

// ---------------- visning ----------------
let H = null;

export async function openHologram({ model, hands = false } = {}) {
  closeHologram();
  const pick = model ? { model, demo: false } : holoModel(state);
  const m = pick.model, f = holoFacts(m);
  const el = document.createElement("div");
  el.id = "holoCad"; el.className = "holo-room holo-cad"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Hologram af tegningen");
  el.innerHTML = `
    <div class="hr-floor" aria-hidden="true"></div>
    <div class="hc-view" id="hcView"><div class="hr-say show" id="hcLoad">Tænder hologrammet …</div></div>
    <div class="hr-top"><span class="hr-title">HOLOGRAM${pick.demo ? " · EKSEMPEL" : ""}</span>
      <span class="hr-hint">Træk for at dreje · knib for at zoome</span>
      <button type="button" class="hr-btn" id="hcHands" aria-pressed="false">✋ Hænder</button>
      <button type="button" class="hr-btn" id="hcClose" aria-label="Luk hologrammet">✕</button></div>
    <div class="hc-facts">${f.w} × ${f.d} m · ${f.area} m² · ${f.walls} vægge · ${f.openings} åbninger · højde ${f.h} m${pick.demo ? "<br><span>Lav en tegning under Tegning for at se din egen</span>" : ""}</div>
    <div class="hc-time">
      <button type="button" class="hr-btn" id="hcPlay" aria-label="Byg op">▶ Byg op</button>
      <input type="range" id="hcT" min="0" max="${PHASES.length}" step="0.01" value="${PHASES.length}" aria-label="Byggefase"/>
      <div class="hc-phases">${PHASES.map(([, n], i) => `<button type="button" data-ph="${i + 1}">${String(i + 1).padStart(2, "0")} ${esc(n)}</button>`).join("")}</div>
    </div>
    <div class="hr-say" id="hrSay"></div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add("holo-open");
  requestAnimationFrame(() => el.classList.add("on"));
  H = { el, m, t: PHASES.length, rot: -0.6, tilt: 0.5, dist: 1, raf: 0, hands: null, alive: true };
  el.querySelector("#hcClose").onclick = closeHologram;
  addEventListener("keydown", onKey);
  let THREE;
  try { THREE = await import(THREE_URL); } catch { el.querySelector("#hcLoad").textContent = "Hologrammet kræver internet første gang"; return; }
  if (!H || H.el !== el) return;
  el.querySelector("#hcLoad").remove();
  build3d(THREE);
  wireTime();
  el.querySelector("#hcHands").onclick = toggleHands;
  if (hands) toggleHands();
}

export function closeHologram() {
  if (!H) return;
  H.alive = false; cancelAnimationFrame(H.raf);
  try { H.hands?.stop(); } catch {}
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
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  view.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
  const root = new THREE.Group(); scene.add(root);
  const mesh = mesh3d(H.m), b = bounds(H.m), cx = (b.minX + b.maxX) / 2000, cy = (b.minY + b.maxY) / 2000;
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, 4000) / 1000;
  const CY = "#3ee8ff";
  const groups = {};
  for (const [g, idx] of Object.entries(mesh.groups)) {
    const pos = [];
    for (const fi of idx) {
      const v = mesh.faces[fi].v.map((k) => mesh.vertices[k]);
      const P = (p) => [p[0] / 1000 - cx, p[2] / 1000, p[1] / 1000 - cy];   // mm → m, z op
      const [a, bq, c, d] = v.map(P);
      pos.push(...a, ...bq, ...c, ...a, ...c, ...d);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: CY, transparent: true, opacity: g === "slab" ? 0.16 : 0.07, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: g === "roof" ? "#7fd6ff" : "#9ff6ff", transparent: true, opacity: 0.85 }));
    const grp = new THREE.Group(); grp.add(fill, edges); root.add(grp); groups[g] = grp;
  }
  // vinduer og døre som lysende rammer
  const op = new THREE.Group(), lp = [];
  for (const fr of openingFrames(H.m)) {
    const pts = fr.pts.map((p) => [p[0] / 1000 - cx, p[2] / 1000, p[1] / 1000 - cy]);
    for (let i = 0; i < 4; i++) lp.push(...pts[i], ...pts[(i + 1) % 4]);
  }
  if (lp.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    op.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#ffd36e", transparent: true, opacity: 0.95 })));
  }
  root.add(op); groups.openings = op;
  // gulvring og gitter
  const ring = new THREE.PolarGridHelper(span * 0.9, 12, 6, 64, CY, CY);
  ring.material.transparent = true; ring.material.opacity = 0.18; ring.position.y = -0.02; scene.add(ring);
  // scanner-skive der glider op og ned
  const scan = new THREE.Mesh(new THREE.RingGeometry(span * 0.62, span * 0.64, 96), new THREE.MeshBasicMaterial({ color: CY, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  scan.rotation.x = -Math.PI / 2; scene.add(scan);
  Object.assign(H, { renderer, scene, cam, root, groups, span, scan, THREE });
  const fit = () => { const w = view.clientWidth || innerWidth, h = view.clientHeight || innerHeight; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  H.ro = new ResizeObserver(fit); H.ro.observe(view); fit();
  wireOrbit(view);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "calm";
  const tick = (now) => {
    if (!H?.alive) return;
    H.raf = requestAnimationFrame(tick);
    if (!H.dragging && !reduce) H.rot += 0.0016;
    applyPhase();
    const r = span * 1.95 * H.dist * Math.max(1, 1.25 / Math.max(cam.aspect, 0.3)), h = span * 0.55 + Math.sin(H.tilt) * span;
    cam.position.set(Math.sin(H.rot) * r, h, Math.cos(H.rot) * r); cam.lookAt(0, 0.9, 0);
    scan.position.y = reduce ? -1 : ((now / 2600) % 1) * ((H.m.wallHeight || 2500) / 1000 + 2);
    renderer.render(scene, cam);
  };
  H.raf = requestAnimationFrame(tick);
}

function applyPhase() {
  const p = phaseProgress(H.t), g = H.groups;
  const set = (grp, k, fn) => { if (!grp) return; grp.visible = k > 0.001; fn(grp, k); };
  set(g.slab, p[0], (o, k) => o.scale.set(k, 1, k));
  set(g.wall, p[1], (o, k) => o.scale.set(1, Math.max(0.001, k), 1));
  set(g.roof, p[2], (o, k) => { o.position.y = (1 - k) * 2.5; o.children.forEach((c) => (c.material.opacity = (c.type === "LineSegments" ? 0.85 : 0.07) * k)); });
  set(g.openings, p[3], (o, k) => o.children.forEach((c) => (c.material.opacity = 0.95 * k)));
  H.el.querySelectorAll("[data-ph]").forEach((b, i) => b.classList.toggle("on", p[i] >= 1 || (p[i] > 0 && p[i] < 1)));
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
  view.addEventListener("pointerdown", (e) => { view.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); H.dragging = true; last = { x: e.clientX, y: e.clientY };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
  view.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); H.dist = Math.max(0.35, Math.min(2.5, H.dist * (pinch / Math.max(d, 1)))); pinch = d; return; }
    H.rot -= (e.clientX - last.x) * 0.008; H.tilt = Math.max(-0.4, Math.min(1.3, H.tilt + (e.clientY - last.y) * 0.006)); last = { x: e.clientX, y: e.clientY };
  });
  const up = (e) => { pts.delete(e.pointerId); if (!pts.size) H.dragging = false; };
  view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
  view.addEventListener("wheel", (e) => { e.preventDefault(); H.dist = Math.max(0.35, Math.min(2.5, H.dist * (1 + e.deltaY * 0.0012))); }, { passive: false });
}

async function toggleHands() {
  const b = H.el.querySelector("#hcHands"), say = (t) => { const s = H?.el.querySelector("#hrSay"); if (s) { s.textContent = t; s.classList.remove("show"); void s.offsetWidth; s.classList.add("show"); } };
  if (H.hands) { H.hands.stop(); H.hands = null; b.classList.remove("on"); b.setAttribute("aria-pressed", "false"); return; }
  try {
    const { startHands } = await import("./holo-hands.js");
    H.hands = await startHands(H.el, {
      rotate: (dx, dy) => { H.dragging = true; H.rot -= dx * 6; H.tilt = Math.max(-0.4, Math.min(1.3, H.tilt + dy * 4)); },
      release: () => { H.dragging = false; }, zoom: (d) => { H.dist = Math.max(0.35, Math.min(2.5, H.dist * (1 - d * 2))); },
      select: () => H.el.querySelector("#hcPlay")?.click(), flick: closeHologram, status: say,
    });
    b.classList.add("on"); b.setAttribute("aria-pressed", "true");
  } catch (e) { say(e.message); }
}
