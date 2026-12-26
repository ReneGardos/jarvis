// Viser en rigtig 3D-model (form3d.js) med lys, skygge og blanke flader – på en printplade med mål. mountForm(box, () => panel) har samme
// grænseflade som mount3d og mountMaal, så Bordet kan bruge dem ens. Modellen vokser op fra pladen, som når den bliver printet.
import { NET, meshForm } from "./form3d.js";

const THREE_URL = "./vendor/three.module.min.js";
/** Skarpe kanter forbliver skarpe, runde flader bliver glatte: normaler pr. hjørne efter vinklen mellem naboflader. Ren funktion. */
export function normals(m, deg = 38) {
  const { pos, tri } = m, T = tri.length / 3, fn = new Float32Array(T * 3), cnt = new Uint32Array(pos.length / 3 + 1), out = new Float32Array(T * 9), lim = Math.cos((deg * Math.PI) / 180);
  for (let i = 0; i < T; i++) { const a = tri[i * 3] * 3, b = tri[i * 3 + 1] * 3, c = tri[i * 3 + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]; fn[i * 3] = uy * vz - uz * vy; fn[i * 3 + 1] = uz * vx - ux * vz; fn[i * 3 + 2] = ux * vy - uy * vx; for (let k = 0; k < 3; k++) cnt[tri[i * 3 + k] + 1]++; }
  for (let i = 1; i < cnt.length; i++) cnt[i] += cnt[i - 1]; const at = cnt.slice(), list = new Uint32Array(tri.length); for (let i = 0; i < tri.length; i++) list[at[tri[i]]++] = Math.floor(i / 3);
  const len = new Float32Array(T); for (let i = 0; i < T; i++) len[i] = Math.hypot(fn[i * 3], fn[i * 3 + 1], fn[i * 3 + 2]) || 1e-12;
  for (let i = 0; i < tri.length; i++) { const f = Math.floor(i / 3), v = tri[i]; let x = 0, y = 0, z = 0; for (let j = cnt[v]; j < cnt[v + 1]; j++) { const g = list[j]; if ((fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2]) / (len[f] * len[g]) >= lim) { x += fn[g * 3]; y += fn[g * 3 + 1]; z += fn[g * 3 + 2]; } } const l = Math.hypot(x, y, z) || 1; out[i * 3] = x / l; out[i * 3 + 1] = z / l; out[i * 3 + 2] = -y / l; }
  return out;
}
const linear = (h) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const cm = (v) => (v >= 100 ? (v / 10).toFixed(v % 10 < 0.5 || v % 10 > 9.5 ? 0 : 1).replace(".", ",") + " cm" : v.toFixed(0) + " mm");
const cache = new WeakMap();
/** Nettet til en model – regnet ud én gang. */
export function meshOf(spec, res, field) { let c = cache.get(spec); if (!c) cache.set(spec, (c = {})); return (c[res] ||= meshForm(spec, { res, field, ao: res >= 60 })); }

/** Det fine net regnes ud ved siden af (worker), så skærmen ikke hakker imens. Kan det ikke lade sig gøre, regnes det her. */
let W = null, nr = 0; const sendt = new Set(); const wait = new Map();
export function fineMesh(spec, res = 150, loft = 9e6) {
  const c = cache.get(spec)?.[res]; if (c) return Promise.resolve(c); const here = () => new Promise((r) => setTimeout(() => r(meshOf(spec, res, letterField)), 30));
  try { if (W === null) { W = new Worker(new URL("./form3d-worker.js", import.meta.url), { type: "module" }); W.onmessage = (e) => { wait.get(e.data.id)?.(e.data.m); wait.delete(e.data.id); }; W.onerror = () => { W = false; sendt.clear(); for (const f of wait.values()) f(undefined); wait.clear(); }; } } catch { W = false; }
  if (!W) return here();
  const id = ++nr, texts = {}; for (const p of spec.parts) if (p.type === "text") texts[p.text] = letterData(p.text);
  const nets = {}; for (const p of spec.parts) if (p.type === "net" && NET.has(p.fil) && !sendt.has(p.fil)) { nets[p.fil] = NET.get(p.fil); sendt.add(p.fil); }
  return new Promise((r) => { wait.set(id, r); W.postMessage({ id, spec: JSON.parse(JSON.stringify(spec)), res, loft, texts, nets }); }).then((m) => { if (m === undefined) return here(); let k = cache.get(spec); if (!k) cache.set(spec, (k = {})); return (k[res] = m); });
}

/** Et net fra en fil → afstandsfelt, regnet ud i workeren. */
export function feltAf(m, n) { return new Promise((ok, no) => { let w; try { w = new Worker(new URL("./form3d-worker.js", import.meta.url), { type: "module" }); } catch (e) { return no(e); } w.onmessage = (e) => { w.terminate(); e.data.felt ? ok(e.data.felt) : no(new Error("Filen kunne ikke gøres redigerbar")); }; w.onerror = () => { w.terminate(); no(new Error("Filen kunne ikke gøres redigerbar")); }; w.postMessage({ felt: m, n }); }); }

/** Bogstaver som flade figurer, tegnet på et canvas og målt op (afstand til kanten). Kun i browseren. */
const letters = new Map();
function letterData(text) {
  const key = text; let f = letters.get(key);
  if (!f) {
    const px = 48, cv = document.createElement("canvas"), c = cv.getContext("2d", { willReadFrequently: true }), font = `800 ${px}px "Arial Rounded MT Bold", system-ui, sans-serif`; c.font = font; const w = Math.ceil(c.measureText(text).width) + 24, h = Math.ceil(px * 1.5); cv.width = w; cv.height = h; c.font = font; c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillText(text, w / 2, px * 1.1);
    const a = c.getImageData(0, 0, w, h).data, inn = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) inn[i] = a[i * 4 + 3] > 127 ? 1 : 0;
    const dt = (want) => { const D = new Float32Array(w * h).fill(1e6), O = new Int32Array(w * h).fill(-1); for (let i = 0; i < w * h; i++) if (inn[i] === want) { D[i] = 0; O[i] = i; } const step = (i, x, y, dx, dy) => { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) return; const o = O[Y * w + X]; if (o < 0) return; const d = Math.hypot((o % w) - x, Math.floor(o / w) - y); if (d < D[i]) { D[i] = d; O[i] = o; } }; for (let p = 0; p < 2; p++) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const [dx, dy] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) step(y * w + x, x, y, dx, dy); for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) step(y * w + x, x, y, dx, dy); } return D; };
    const out = dt(1), ins = dt(0), S = new Float32Array(w * h); for (let i = 0; i < w * h; i++) S[i] = inn[i] ? 0.5 - ins[i] : out[i] - 0.5; letters.set(key, (f = { S, w, h, px }));
  }
  return f;
}
export const letterField = (text, size) => fieldOf(letterData(text), size);
/** Målte bogstaver → afstand i mm. Ren funktion. */
export function fieldOf(f, size) {
  const k = size / (f.px * 0.72), cy = f.px * 1.1 - f.px * 0.36;   // størrelsen er højden af et stort bogstav
  return { w: f.w * k, d2: (x, y) => { const u = x / k + f.w / 2, v = cy - y / k, cu = Math.max(0, Math.min(f.w - 1.001, u)), cv = Math.max(0, Math.min(f.h - 1.001, v)), i = Math.floor(cu), j = Math.floor(cv), a = cu - i, b = cv - j, q = j * f.w + i, s = (f.S[q] * (1 - a) + f.S[q + 1] * a) * (1 - b) + (f.S[q + f.w] * (1 - a) + f.S[q + f.w + 1] * a) * b; return (s + Math.hypot(u - cu, v - cv)) * k; } };
}

export async function mountForm(box, get, { paper = false } = {}) {
  const T = await import(/* @vite-ignore */ THREE_URL); box.innerHTML = "";
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.localClippingEnabled = true; box.appendChild(renderer.domElement);
  const scene = new T.Scene(); scene.background = new T.Color(paper ? "#ffffff" : "#0a1626"); const camera = new T.PerspectiveCamera(32, 1, 1, 20000);
  { // blødt studielys, der spejler sig i modellen
    const pm = new T.PMREMGenerator(renderer), st = new T.Scene(); st.background = new T.Color(0x39424f); const lamp = (x, y, z, w, h, k) => { const l = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k * 1.02), side: T.DoubleSide })); l.position.set(x, y, z); l.lookAt(0, 0, 0); st.add(l); }; lamp(0, 9, 2, 9, 6, 7); lamp(-9, 3, 4, 4, 8, 4); lamp(9, 4, -3, 4, 8, 3); lamp(0, 1, 10, 10, 3, 1.4); scene.environment = pm.fromScene(st, 0.04).texture; pm.dispose();
  }
  const key = new T.DirectionalLight(0xffffff, 1.9); key.position.set(420, 900, 620); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -620, right: 620, top: 620, bottom: -620, near: 10, far: 2600 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 1.6; key.shadow.radius = 5; scene.add(key); scene.add(new T.HemisphereLight(0xdfeeff, 0x1a2430, 0.35)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const world = new T.Group(), dims = new T.Group(), body = new T.Group(); scene.add(world, dims, body); const clip = new T.Plane(new T.Vector3(0, -1, 0), 1e5);
  const three = { T, renderer, scene, camera, world, dims, body, yaw: -0.55, pitch: 0.36, spin: true, zoom: 1, dist: 1500, raf: 0, lastT: 0 }, el = renderer.domElement, pts = new Map(); let drag = null, pinch = 0, later = 0, grow = 0;
  el.style.touchAction = "none";
  el.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); three.spin = false; drag = [e.clientX, e.clientY, three.yaw, three.pitch]; el.setPointerCapture?.(e.pointerId); pinch = 0; });
  el.addEventListener("pointermove", (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) three.zoom = Math.max(0.35, Math.min(6, (three.zoom * d) / pinch)); pinch = d; return; } if (drag) { three.yaw = drag[2] - (e.clientX - drag[0]) * 0.01; three.pitch = Math.max(-0.5, Math.min(1.5, drag[3] + (e.clientY - drag[1]) * 0.01)); } });
  for (const ev of ["pointerup", "pointercancel"]) el.addEventListener(ev, (e) => { pts.delete(e.pointerId); drag = null; pinch = 0; });
  el.addEventListener("wheel", (e) => { e.preventDefault(); three.zoom = Math.max(0.35, Math.min(6, three.zoom * (e.deltaY > 0 ? 0.92 : 1.08))); }, { passive: false });
  const fit = () => { const w = box.clientWidth || 600, h = box.clientHeight || Math.round(w * 0.7); renderer.setSize(w, h, false); el.style.width = "100%"; el.style.height = "100%"; camera.aspect = w / h; camera.updateProjectionMatrix(); }; three.fit = fit; three.ro = new ResizeObserver(fit); three.ro.observe(box); fit();
  const wipe = (g) => { g.traverse((x) => { x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); }); g.clear(); };
  const label = (text, h) => { const cv = document.createElement("canvas"), c = cv.getContext("2d"), f = "700 56px system-ui, sans-serif"; c.font = f; cv.width = Math.ceil(c.measureText(text).width) + 36; cv.height = 80; c.font = f; c.fillStyle = "rgba(8,20,36,.82)"; c.beginPath(); c.roundRect?.(0, 0, cv.width, 80, 18); c.fill(); c.fillStyle = "#d8f3ff"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, cv.width / 2, 42); const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; const s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false })); s.scale.set((h * cv.width) / 80, h, 1); s.renderOrder = 9; return s; };
  const put = (m) => {
    wipe(body); const k = 620 / Math.max(...m.size, 1), n = m.tri.length, P = new Float32Array(n * 3), C = new Float32Array(n * 3), lin = new Map(); for (let i = 0; i < n; i++) { const v = m.tri[i] * 3; P[i * 3] = m.pos[v] * k; P[i * 3 + 1] = m.pos[v + 2] * k; P[i * 3 + 2] = -m.pos[v + 1] * k; const h = m.col[Math.floor(i / 3)]; let c = lin.get(h); if (!c) lin.set(h, (c = linear(h))); C[i * 3] = c[0]; C[i * 3 + 1] = c[1]; C[i * 3 + 2] = c[2]; }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(P, 3)); geo.setAttribute("normal", new T.BufferAttribute(normals(m), 3)); geo.setAttribute("color", new T.BufferAttribute(C, 3));
    const me = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.0, envMapIntensity: 0.85, clippingPlanes: [clip], side: T.DoubleSide })); me.castShadow = me.receiveShadow = true; body.add(me); three.maal = m.size; three.k = k; if (get()?.holo) { const mt = me.material; mt.transparent = true; mt.opacity = 0.3; mt.vertexColors = false; mt.color.set(0x39c8ff); mt.emissive.set(0x1690d8); mt.emissiveIntensity = 0.7; mt.blending = T.AdditiveBlending; mt.depthWrite = false; mt.needsUpdate = true; me.castShadow = false; const ed = new T.LineSegments(new T.EdgesGeometry(geo, 32), new T.LineBasicMaterial({ color: 0x9be8ff, transparent: true, opacity: 0.85, toneMapped: false, clippingPlanes: [clip] })); body.add(ed); } return k;
  };
  const deck = (m, k) => {
    wipe(world); wipe(dims); const big = Math.max(...m.size), step = big > 400 ? 100 : 10, W = Math.max(big * 1.9, step * 4), n = Math.ceil(W / step / 2) * 2, grid = new T.GridHelper(n * step * k, n, 0x2d6f96, 0x17314a); grid.position.y = -0.8; world.add(grid); const floor = new T.Mesh(new T.PlaneGeometry(n * step * k, n * step * k), new T.ShadowMaterial({ opacity: 0.42 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.4; floor.receiveShadow = true; world.add(floor);
    const [a, b, c] = m.size.map((v) => v * k), off = 46, line = (A, B, t) => { const d = B.clone().sub(A).normalize(), up = Math.abs(d.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0), q = [A, B]; for (const [p, s] of [[A, 1], [B, -1]]) for (const w of [-1, 1]) q.push(p, p.clone().add(d.clone().multiplyScalar(13 * s)).add(up.clone().multiplyScalar(5 * w))); dims.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(q), new T.LineBasicMaterial({ color: 0xffd166, toneMapped: false }))); const l = label(t, 30); l.position.copy(A.clone().add(B).multiplyScalar(0.5)); dims.add(l); }, V = (x, y, z) => new T.Vector3(x, y, z);
    line(V(-a / 2, 1, b / 2 + off), V(a / 2, 1, b / 2 + off), cm(m.size[0])); line(V(a / 2 + off, 1, b / 2), V(a / 2 + off, 1, -b / 2), cm(m.size[1])); line(V(-a / 2 - off, 0, b / 2), V(-a / 2 - off, c, b / 2), cm(m.size[2]));
    body.position.y = world.position.y = dims.position.y = -c / 2; three.top = c / 2; three.base = ((Math.hypot(a, b, c) * 0.5) / Math.sin((32 * Math.PI) / 360)) * 0.93 + 55;
  };
  three.build = () => {
    clearTimeout(later); const spec = get()?.form; if (!spec) return 0; three.holo = !!get()?.holo; const first = !body.children.length, live = !!spec.live, a = paper ? cache.get(spec)?.[150] || meshOf(spec, 90, letterField) : meshOf(spec, live ? 44 : 64, letterField); if (!a) return 0; deck(a, put(a));
    if (first || live && !grow) grow = performance.now(); box.dataset.ready = String(a.tri.length / 3);
    if (!live && !paper) later = setTimeout(async () => { const f = await fineMesh(spec); if (three.dead || get()?.form !== spec || !f) return; put(f); box.dataset.fine = String(f.tri.length / 3); }, 60);   // først hurtigt, så fint
    return 1;
  };
  three.stop = () => { three.dead = true; clearTimeout(later); cancelAnimationFrame(three.raf); three.ro?.disconnect(); try { scene.environment?.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); } catch {} };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const loop = (now) => {
    if (three.dead || !box.isConnected) return three.stop(); const dt = Math.min(60, now - (three.lastT || now)); three.lastT = now; if (three.spin && !calm) three.yaw += 0.00026 * dt;
    const g = calm || paper ? 1 : Math.min(1, (now - grow) / 1100); clip.constant = g >= 1 ? 1e5 : -(three.top || 0) + 2 * (three.top || 0) * (1 - (1 - g) ** 2) + 1; dims.visible = g >= 1 && !three.clean;
    three.dist = ((three.base || 1500) / three.zoom) * Math.max(1, 1.05 / camera.aspect); const c = Math.cos(three.pitch); camera.position.set(Math.sin(three.yaw) * c * three.dist, Math.sin(three.pitch) * three.dist, Math.cos(three.yaw) * c * three.dist); camera.lookAt(0, 0, 0); renderer.render(scene, camera); three.raf = requestAnimationFrame(loop);
  };
  three.build(); three.raf = requestAnimationFrame(loop); return three;
}
