// 3D af ting og huse med rigtige mål: flader, lysende kanter og målpile. mountMaal(box, () => panel) → samme grænseflade som mount3d.
// Regner i millimeter og skalerer kun til kameraet, så proportionerne altid er ægte.
import { mesh3d, stacked, wallGeom, along } from "./cad.js";
import { CATALOG } from "./cad-items.js";
import { stairRise } from "./levels.js";
import { sizeOf, tingBox, tingParts } from "./maal.js";

const THREE_URL = "./vendor/three.module.min.js";
const m2 = (v) => (v >= 1000 ? (v / 1000).toFixed(2).replace(".", ",") + " m" : Math.round(v / 10) + " cm");
/** Alt, der skal tegnes: { kasser:[{size,at,farve,rot,op}], flader:[{tris,farve,op}], lo, hi } i mm (z op). Ren funktion. */
export function solids(p) {
  if (p.kind === "ting") { const P = tingParts(p.spec), b = tingBox(P); return { ...b, flader: [], kasser: P.map((q) => ({ ...q, farve: q.farve || p.spec.farve || "#d2aa72" })) }; }
  const m = stacked(p.model), g = mesh3d(p.model), kasser = [], flader = [], farver = { wall: "#eef0f2", slab: "#c9b79c", roof: "#7d3f36" };
  for (const k of Object.keys(g.groups)) { if (k === "roof" && p.tag === false) continue; const tris = []; for (const i of g.groups[k]) { const v = g.faces[i].v.map((q) => g.vertices[q]); if (p.tag === false && k === "wall" && v.every((q) => q[2] >= m.wallHeight - 1)) continue; for (let j = 1; j < v.length - 1; j++) tris.push(...v[0], ...v[j], ...v[j + 1]); } flader.push({ k, tris, farve: farver[k] || "#d8dce0", op: 1 }); }
  for (const w of m.walls) { let q; try { q = wallGeom(w); } catch { continue; } const rot = Math.atan2(q.uy, q.ux); for (const o of w.openings || []) { if (o.open) continue; const [x, y] = along(w, o.pos, q), dør = o.type === "door", z = (w.z0 || 0) + (o.sill || 0); kasser.push({ type: "box", n: dør ? "dør" : "glas", size: [o.width, dør ? 45 : 30, o.height], at: [x, y, z], rotZ: rot, farve: dør ? "#8a6a48" : "#8fd3ff", op: dør ? 1 : 0.38 }); if (!dør) for (const s of [-1, 1]) kasser.push({ type: "box", n: "karm", size: [50, 70, o.height], at: [x + q.ux * s * (o.width / 2 - 25), y + q.uy * s * (o.width / 2 - 25), z], rotZ: rot, farve: "#ffffff" }); } }
  const items = [...(p.model.items || []).map((t) => [t, 0]), ...Object.entries(p.model.levels || {}).flatMap(([k, l]) => (+k ? (l.items || []).map((t) => [t, k * stairRise(p.model)]) : []))];
  for (const [t, z] of items) { const c = CATALOG[t.type] || {}; kasser.push({ type: "box", n: "møbel", size: [t.w || c.w || 600, t.d || c.d || 600, t.type === "trappe" ? 200 : t.h || c.h || 600], at: [t.x, t.y, z + 5], rotZ: ((t.rot || 0) * Math.PI) / 180, farve: "#" + (c.color || 0xb08a5e).toString(16).padStart(6, "0") }); }
  const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), h = (Math.max(...m.walls.filter((w) => w.type !== "int").map((w) => w.thickness || 300), 0)) / 2;
  const lo = [Math.min(...xs) - h, Math.min(...ys) - h, 0], hi = [Math.max(...xs) + h, Math.max(...ys) + h, p.tag === false ? m.wallHeight : Math.max(m.wallHeight, ...g.vertices.map((v) => v[2]))];
  return { lo, hi, size: hi.map((v, i) => Math.round(v - lo[i])), kasser, flader };
}
export async function mountMaal(box, get) {
  const T = await import(/* @vite-ignore */ THREE_URL); box.innerHTML = "";
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); box.appendChild(renderer.domElement);
  const scene = new T.Scene(); scene.background = new T.Color("#081424"); const camera = new T.PerspectiveCamera(36, 1, 1, 20000);
  scene.add(new T.HemisphereLight(0xffffff, 0x35506b, 1.25)); const sun = new T.DirectionalLight(0xffffff, 1.7); sun.position.set(500, 900, 700); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -800, right: 800, top: 800, bottom: -800, near: 10, far: 3000 }); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 2; scene.add(sun); renderer.shadowMap.enabled = true;
  const world = new T.Group(), dims = new T.Group(); scene.add(world, dims);
  const three = { T, renderer, scene, camera, world, dims, yaw: -0.6, pitch: 0.42, spin: true, zoom: 1, dist: 1500, raf: 0, lastT: 0 }, el = renderer.domElement, pts = new Map(); let drag = null, pinch = 0;
  el.style.touchAction = "none";
  el.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); three.spin = false; drag = [e.clientX, e.clientY, three.yaw, three.pitch]; el.setPointerCapture?.(e.pointerId); pinch = 0; });
  el.addEventListener("pointermove", (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) three.zoom = Math.max(0.35, Math.min(5, (three.zoom * d) / pinch)); pinch = d; return; } if (drag) { three.yaw = drag[2] - (e.clientX - drag[0]) * 0.01; three.pitch = Math.max(0.02, Math.min(1.5, drag[3] + (e.clientY - drag[1]) * 0.01)); } });
  for (const ev of ["pointerup", "pointercancel"]) el.addEventListener(ev, (e) => { pts.delete(e.pointerId); drag = null; pinch = 0; });
  el.addEventListener("wheel", (e) => { e.preventDefault(); three.zoom = Math.max(0.35, Math.min(5, three.zoom * (e.deltaY > 0 ? 0.92 : 1.08))); }, { passive: false });
  const fit = () => { const w = box.clientWidth || 600, h = box.clientHeight || Math.round(w * 0.7); renderer.setSize(w, h, false); el.style.width = "100%"; el.style.height = "100%"; camera.aspect = w / h; camera.updateProjectionMatrix(); }; three.fit = fit; three.ro = new ResizeObserver(fit); three.ro.observe(box); fit();
  const line = new T.LineBasicMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.75 });
  const label = (text, h) => { const cv = document.createElement("canvas"), c = cv.getContext("2d"), f = "700 56px system-ui, sans-serif"; c.font = f; cv.width = Math.ceil(c.measureText(text).width) + 36; cv.height = 80; c.font = f; c.fillStyle = "rgba(8,20,36,.82)"; c.beginPath(); c.roundRect?.(0, 0, cv.width, 80, 18); c.fill(); c.fillStyle = "#d8f3ff"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, cv.width / 2, 42); const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; const s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthTest: false })); s.scale.set((h * cv.width) / 80, h, 1); s.renderOrder = 9; return s; };
  three.build = () => {
    for (const g of [world, dims]) { g.traverse((x) => { x.geometry?.dispose(); if (x.material && x.material !== line) { x.material.map?.dispose(); x.material.dispose(); } }); g.clear(); }
    const S = solids(get()), big = Math.max(...S.size), k = 760 / big, mid = [(S.lo[0] + S.hi[0]) / 2, (S.lo[1] + S.hi[1]) / 2], top = S.size[2] * k, V = (x, y, z) => [(x - mid[0]) * k, z * k - top / 2, -(y - mid[1]) * k];
    const mat = (f, op = 1) => new T.MeshStandardMaterial({ color: f, roughness: 0.75, metalness: 0.02, side: T.DoubleSide, ...(op < 1 ? { transparent: true, opacity: op, depthWrite: false } : {}) });
    const put = (geo, f, op, set, edge = true) => { const g = new T.Group(), me = new T.Mesh(geo, mat(f, op)); me.castShadow = !(op < 1); me.receiveShadow = true; g.add(me); if (edge) g.add(new T.LineSegments(new T.EdgesGeometry(geo, 24), line)); set?.(g); world.add(g); };
    for (const f of S.flader) { const a = new Float32Array(f.tris.length); for (let i = 0; i < f.tris.length; i += 3) a.set(V(f.tris[i], f.tris[i + 1], f.tris[i + 2]), i); const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(a, 3)); geo.computeVertexNormals(); put(geo, f.farve, f.op); }
    for (const q of S.kasser) { const rund = q.type !== "box", s = q.size || sizeOf(q), geo = rund ? (q.type === "sphere" ? new T.SphereGeometry(q.r * k, 28, 18) : new T.CylinderGeometry(q.r * k, q.r * k, q.h * k, 32)) : new T.BoxGeometry(s[0] * k, s[2] * k, s[1] * k); put(geo, q.farve, q.op, (g) => { g.position.set(...V(q.at[0], q.at[1], q.at[2] + s[2] / 2)); g.rotation.y = q.rotZ || (((q.rot?.[2] || 0) * Math.PI) / 180); }, q.type !== "sphere"); }
    // gulvet: net med 1 m (huse) eller 10 cm (ting) mellem stregerne
    const step = big > 4000 ? 1000 : 100, n = Math.ceil((big * 1.7) / step / 2) * 2, grid = new T.GridHelper(n * step * k, n, 0x2d6f96, 0x15324a); grid.position.y = -top / 2 - 1; world.add(grid);
    const floor = new T.Mesh(new T.PlaneGeometry(n * step * k, n * step * k), new T.ShadowMaterial({ opacity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -top / 2 - 0.5; floor.receiveShadow = true; world.add(floor);
    const off = big * 0.07, arrow = (a, b, t) => { const A = new T.Vector3(...V(...a)), B = new T.Vector3(...V(...b)), dir = B.clone().sub(A).normalize(), up = Math.abs(dir.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0), pt = [A, B]; for (const [p, s] of [[A, 1], [B, -1]]) for (const w of [-1, 1]) pt.push(p, p.clone().add(dir.clone().multiplyScalar(16 * s)).add(up.clone().multiplyScalar(6 * w))); dims.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(pt), new T.LineBasicMaterial({ color: 0xffd166 }))); const l = label(t, 34); l.position.copy(A.add(B).multiplyScalar(0.5)); dims.add(l); };
    arrow([S.lo[0], S.lo[1] - off, 0], [S.hi[0], S.lo[1] - off, 0], m2(S.size[0])); arrow([S.hi[0] + off, S.lo[1], 0], [S.hi[0] + off, S.hi[1], 0], m2(S.size[1])); arrow([S.lo[0] - off, S.lo[1] - off, 0], [S.lo[0] - off, S.lo[1] - off, S.size[2]], m2(S.size[2]));
    three.base = (Math.hypot(...S.size) * k * 0.5) / Math.tan((36 * Math.PI) / 360) * 1.02 + 120; box.dataset.ready = String(world.children.length); three.maal = S.size; return world.children.length;
  };
  three.stop = () => { three.dead = true; cancelAnimationFrame(three.raf); three.ro?.disconnect(); try { renderer.dispose(); renderer.forceContextLoss?.(); } catch {} };
  const loop = (now) => { if (three.dead || !box.isConnected) return three.stop(); const dt = Math.min(60, now - (three.lastT || now)); three.lastT = now; if (three.spin) three.yaw += 0.00028 * dt; three.dist = (three.base / three.zoom) * Math.max(1, 1.1 / camera.aspect); const c = Math.cos(three.pitch); camera.position.set(Math.sin(three.yaw) * c * three.dist, Math.sin(three.pitch) * three.dist, Math.cos(three.yaw) * c * three.dist); camera.lookAt(0, 0, 0); renderer.render(scene, camera); three.raf = requestAnimationFrame(loop); };
  three.build(); three.dist = three.base; three.raf = requestAnimationFrame(loop); return three;
}
