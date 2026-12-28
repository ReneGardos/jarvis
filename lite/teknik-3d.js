// 3D-visning i Teknik: drej, zoom, tryk på en del, og skil modellen ad. Viser filens rigtige flader – intet er gættet.
import { explodeOffset } from "./teknik.js";

const HOLO = [0x52c2e8, 0x7fe3ff, 0x6d8bf5, 0x9ad9f2];
const COL = [0x7fb2d6, 0xd6a35c, 0x8fc79a, 0xc98bb0, 0xa9a4dd, 0xd98a78, 0x7cc7c4, 0xc9c27a];

/** parts fra modelParts(). onPick(index | -1). Returnerer { explode(k), select(i), hideOthers(on), stop() }. */
export async function mountModel(box, parts, onPick = () => {}, { holo = true } = {}) {
  const T = await import("./vendor/three.module.min.js");
  box.innerHTML = "";
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); box.appendChild(renderer.domElement);
  const el = renderer.domElement; el.style.touchAction = "none"; el.setAttribute("role", "img"); el.setAttribute("aria-label", `3D-model med ${parts.length} dele. Træk for at dreje, og tryk på en del.`);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(34, 1, 1, 10000), group = new T.Group(); scene.add(group);
  scene.add(new T.HemisphereLight(0xffffff, 0x3a4350, 2.1)); const sun = new T.DirectionalLight(0xffffff, 2.2); sun.position.set(300, 700, 500); scene.add(sun);
  const lo = [0, 1, 2].map((i) => Math.min(...parts.map((p) => p.lo[i]))), hi = [0, 1, 2].map((i) => Math.max(...parts.map((p) => p.hi[i])));
  const whole = { size: hi.map((h, i) => h - lo[i]), mid: hi.map((h, i) => (h + lo[i]) / 2) }, k = 400 / Math.max(...whole.size, 1e-6);
  const meshes = parts.map((p, i) => {
    const P = new Float32Array(p.tris.length); for (let j = 0; j < P.length; j += 3) { P[j] = (p.tris[j] - whole.mid[0]) * k; P[j + 1] = (p.tris[j + 2] - whole.mid[2]) * k; P[j + 2] = -(p.tris[j + 1] - whole.mid[1]) * k; }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(P, 3)); g.computeVertexNormals();
    // Hologram: gennemsigtige flader med lysende kanter. Skønnede dele (sure === false) er ravgule, så de ikke ligner opmålte.
    const tone = p.sure === false ? 0xe7b85c : HOLO[i % HOLO.length];
    const m = new T.Mesh(g, holo ? new T.MeshBasicMaterial({ color: tone, transparent: true, opacity: 0.13, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending })
      : new T.MeshStandardMaterial({ color: COL[i % COL.length], roughness: 0.55, metalness: 0.15, side: T.DoubleSide, flatShading: true }));
    if (holo) { const e = new T.LineSegments(new T.EdgesGeometry(g, 24), new T.LineBasicMaterial({ color: tone, transparent: true, opacity: 0.95 })); m.add(e); m.userData.edge = e; }
    m.userData.i = i; group.add(m); return m;
  });
  let yaw = -0.6, pitch = 0.42, zoom = 1, sel = -1, amount = 0, solo = false, dead = false, dirty = true, moved = 0, last = null, pinch = 0; const pts = new Map();
  if (holo) { const grid = new T.GridHelper(900, 18, 0x52c2e8, 0x52c2e8); grid.material.transparent = true; grid.material.opacity = 0.16; grid.position.y = -(whole.size[2] * k) / 2 - 4; scene.add(grid); }
  const still = !holo || document.documentElement.dataset.motion === "calm" || matchMedia?.("(prefers-reduced-motion: reduce)").matches; let spin = still ? 0 : 420;   // drejer selv de første sekunder, til man rører den
  const paint = () => { if (holo) { meshes.forEach((m, i) => { const on = sel < 0 || i === sel; m.material.opacity = i === sel ? 0.34 : on ? 0.13 : 0.03; m.userData.edge.material.opacity = on ? 0.95 : 0.14; m.visible = !solo || on; }); dirty = true; return; }
    meshes.forEach((m, i) => { const on = sel < 0 || i === sel; m.material.transparent = !on; m.material.opacity = on ? 1 : 0.18; m.material.depthWrite = on; m.material.emissive.setHex(i === sel ? 0x14384a : 0); m.visible = !solo || on; }); dirty = true; };
  const spread = () => { meshes.forEach((m, i) => { const [x, y, z] = explodeOffset({ ...parts[i], index: i }, whole, amount); m.position.set(x * k, z * k, -y * k); }); dirty = true; };
  const fit = () => { const w = box.clientWidth || 320, h = box.clientHeight || 320; renderer.setSize(w, h, false); el.style.width = el.style.height = "100%"; cam.aspect = w / h; cam.updateProjectionMatrix(); dirty = true; };
  const ro = new ResizeObserver(fit); ro.observe(box); fit();
  const ray = new T.Raycaster();
  el.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); el.setPointerCapture?.(e.pointerId); last = [e.clientX, e.clientY]; if (pts.size === 1) moved = 0; pinch = 0; spin = 0; });
  el.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom = Math.max(0.4, Math.min(8, zoom * d / pinch)); pinch = d; moved = 99; dirty = true; return; }
    const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY]; yaw -= dx * 0.01; pitch = Math.max(-1.5, Math.min(1.5, pitch + dy * 0.01)); dirty = true;
  });
  const up = (e) => {
    const tap = pts.size === 1 && moved < 8 && e.type === "pointerup"; pts.delete(e.pointerId); pinch = 0; last = [...pts.values()][0] || null;
    if (!tap) return; const r = el.getBoundingClientRect(); ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
    const hit = ray.intersectObjects(meshes.filter((m) => m.visible))[0]; sel = hit ? hit.object.userData.i : -1; paint(); onPick(sel);
  };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", (e) => { e.preventDefault(); zoom = Math.max(0.4, Math.min(8, zoom * (e.deltaY > 0 ? 0.92 : 1.08))); dirty = true; }, { passive: false });
  const stop = () => { dead = true; ro.disconnect(); meshes.forEach((m) => { m.geometry.dispose(); m.material.dispose(); m.userData.edge?.geometry.dispose(); m.userData.edge?.material.dispose(); }); try { renderer.dispose(); renderer.forceContextLoss?.(); } catch {} };
  const loop = () => { if (dead) return; if (!box.isConnected) return stop(); if (spin > 0) { spin--; yaw += 0.006; dirty = true; } if (dirty) { dirty = false; const d = (840 * (1 + amount * 0.9) * Math.max(1, 1 / cam.aspect)) / zoom, c = Math.cos(pitch); cam.position.set(Math.sin(yaw) * c * d, Math.sin(pitch) * d, Math.cos(yaw) * c * d); cam.lookAt(0, 0, 0); renderer.render(scene, cam); } requestAnimationFrame(loop); };
  paint(); spread(); requestAnimationFrame(loop); box.dataset.ready = String(parts.length);
  return { explode(v) { amount = Math.max(0, Math.min(1, +v || 0)); spread(); }, select(i) { sel = i; paint(); }, hideOthers(on) { solo = !!on; paint(); }, stop };
}
