// Scenen i 3D-værkstedet: printpladen i rigtig størrelse, modellen, tryk på en del, træk den på plads, røde flader, der skal støttes,
// og afspilning lag for lag. mountStage(box, { pick, moved, tilt }) → styring af scenen. Tegner kun, når noget ændrer sig.
import { normals } from "./form3d-view.js";
import { fyldStreger, lagStreger } from "./print3d-core.js";
import { stilling } from "./print3d-liv.js";

const THREE_URL = "./vendor/three.module.min.js"; // r160, MIT – ligger i appen, så 3D virker uden net
const lin = (h) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const dk = (v) => (v >= 100 ? (v / 10).toFixed(1).replace(".0", "").replace(".", ",") + " cm" : v.toFixed(v < 10 ? 1 : 0).replace(".0", "").replace(".", ",") + " mm");
/** Hvordan plasten ser ud. */
export const LOOK = { mat: [0.62, 0, 0.75], silke: [0.24, 0.12, 1.25], metal: [0.3, 0.88, 1.35], klar: [0.12, 0, 1.2], print: [0.46, 0, 0.95] };
export const VIEWS = { skraa: [-0.62, 0.42], for: [0, 0.04], side: [Math.PI / 2, 0.04], top: [0, 1.5], bag: [Math.PI, 0.3], under: [-0.6, -0.55] };

export async function mountStage(box, on = {}) {
  const T = await import(/* @vite-ignore */ THREE_URL), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const R = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); R.setPixelRatio(Math.min(2, devicePixelRatio || 1)); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.08; R.localClippingEnabled = true; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  const el = R.domElement; el.className = "p3-gl"; el.tabIndex = 0; el.setAttribute("role", "img"); el.setAttribute("aria-label", "3D-model. Træk for at dreje, tryk på en del for at vælge den. Piletaster drejer, plus og minus zoomer."); box.prepend(el);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, 1, 8000), plate = new T.Group(), body = new T.Group(), maal = new T.Group(), spor = new T.Group(), ghost = new T.Group(); scene.add(plate, body, maal, spor, ghost);
  { // blødt studielys, som spejler sig i modellen
    const pm = new T.PMREMGenerator(R), st = new T.Scene(); st.background = new T.Color(0x323a44); const lamp = (x, y, z, w, h, k, c = 0xffffff) => { const l = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); l.position.set(x, y, z); l.lookAt(0, 0, 0); st.add(l); };
    lamp(0, 9, 2, 9, 6, 6); lamp(-9, 3, 4, 3, 8, 5, 0xcfe6ff); lamp(9, 4, -3, 3, 8, 3.4, 0xffe2c2); lamp(0, 1, 10, 10, 2, 1.2); scene.environment = pm.fromScene(st, 0.03).texture; pm.dispose();
  }
  const sun = new T.DirectionalLight(0xffffff, 2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.35; sun.shadow.radius = 4; scene.add(sun, sun.target, new T.HemisphereLight(0xdcecff, 0x2a2018, 0.4));
  const S = { yaw: -0.62, pitch: 0.42, zoom: 1, pan: [0, 0], to: null, spin: false, m: null, valgt: new Set(), mode: "farver", z: null, bed: [256, 256, 256], dead: false, raf: 0, last: 0, grow: 0, ty: 30, base: 400, play: 0 };
  const clip = new T.Plane(new T.Vector3(0, -1, 0), 1e6), labels = document.createElement("div"); labels.className = "p3-labels"; labels.setAttribute("aria-hidden", "true"); box.appendChild(labels);
  const wipe = (g) => { g.traverse((x) => { x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); }); g.clear(); };
  const wake = () => { if (!S.raf && !S.dead) { S.last = 0; S.raf = requestAnimationFrame(loop); } };
  let mesh = null, bag = null, base = null, skade = null, hoved = null, vej = null;

  // ---------- Printpladen ----------
  function bed(size, navn = "", fits = true) {
    const key = size.join() + navn + fits; if (S.bedKey === key) return; S.bedKey = key; S.bed = size; wipe(plate); const [w, d, h] = size, px = 1024 / Math.max(w, d), cv = document.createElement("canvas"), c = cv.getContext("2d"); cv.width = Math.round(w * px); cv.height = Math.round(d * px);
    c.fillStyle = "#4a3c2a"; c.fillRect(0, 0, cv.width, cv.height); let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 26000; i++) { c.fillStyle = rnd() > 0.5 ? "rgba(255,214,150,.075)" : "rgba(0,0,0,.12)"; c.fillRect(rnd() * cv.width, rnd() * cv.height, 1.6, 1.6); }
    for (let v = 0; v <= Math.max(w, d) / 2; v += 10) for (const s of v ? [-1, 1] : [1]) { const big = v % 50 === 0; c.strokeStyle = big ? "rgba(255,226,178,.34)" : "rgba(255,226,178,.11)"; c.lineWidth = big ? 1.8 : 1; c.beginPath(); if (v <= w / 2) { const x = (w / 2 + s * v) * px; c.moveTo(x, 0); c.lineTo(x, cv.height); } if (v <= d / 2) { const y = (d / 2 + s * v) * px; c.moveTo(0, y); c.lineTo(cv.width, y); } c.stroke(); }
    c.fillStyle = "rgba(255,232,196,.62)"; c.font = `600 ${7.5 * px}px system-ui, sans-serif`; c.textAlign = "left"; c.fillText(navn, 7 * px, cv.height - 6 * px); c.textAlign = "right"; c.font = `500 ${6 * px}px system-ui, sans-serif`; c.fillText(`${w} × ${d} mm`, cv.width - 7 * px, cv.height - 6 * px);
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const top = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshStandardMaterial({ map: t, roughness: 0.62, metalness: 0.25, envMapIntensity: 0.55 })); top.rotation.x = -Math.PI / 2; top.position.y = -0.05; top.receiveShadow = true; plate.add(top);
    const kant = new T.Mesh(new T.BoxGeometry(w + 3, 3, d + 3), new T.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.5, metalness: 0.5 })); kant.position.y = -1.7; plate.add(kant);
    const g = new T.EdgesGeometry(new T.BoxGeometry(w, h, d)), ram = new T.LineSegments(g, new T.LineBasicMaterial({ color: fits ? 0x8fa3b5 : 0xff6a5c, transparent: true, opacity: fits ? 0.16 : 0.75, toneMapped: false })); ram.position.y = h / 2; plate.add(ram); wake();
  }

  const glatLag = () => (S.look === "print" ? S.lagH || 0.2 : 0);   // "som printet": lagene kan ses hele tiden, når man går tæt på
  // ---------- Modellen ----------
  const mal = () => {
    if (!mesh) return; const m = S.m, C = mesh.geometry.attributes.color.array, cache = new Map(), any = S.valgt.size > 0, stoette = S.mode === "støtte", N = m.tri.length / 3;
    for (let i = 0; i < N; i++) {
      const h = m.col[i]; let c = cache.get(h); if (!c) cache.set(h, (c = lin(h))); let [r, g, b] = c;
      if (stoette) { const a = S.uden?.has(m.own[i]) ? 0 : skade[i]; if (S.tynd?.[i]) { r = 1.5; g = 0.12; b = 2.6; } else if (a > 0) { r = 3.2; g = 0.5 * (1 - a) + 0.06; b = 0.05; } else { const l = (r + g + b) / 3; r = 0.22 + l * 0.3; g = 0.25 + l * 0.3; b = 0.28 + l * 0.3; } }
      else if (any) { if (S.valgt.has(m.own[i])) { r = r * 0.3 + 0.02; g = g * 0.3 + 0.42; b = b * 0.3 + 0.72; } else { r *= 0.45; g *= 0.45; b *= 0.45; } }
      for (let k = 0; k < 3; k++) { const q = m.skygge ? m.skygge[m.tri[i * 3 + k]] : 1; C[i * 9 + k * 3] = r * q; C[i * 9 + k * 3 + 1] = g * q; C[i * 9 + k * 3 + 2] = b * q; }
    }
    mesh.geometry.attributes.color.needsUpdate = true; wake();
  };
  function set(m, { grow = false, fit = false } = {}) {
    S.liv = null; livBen = null;
    wipe(body); wipe(ghost); mesh = bag = null; const før = S.m; S.m = m; if (!m) { wipe(maal); labels.innerHTML = ""; wipe(spor); hoved = null; wake(); return; }
    const n = m.tri.length, P = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const v = m.tri[i] * 3; P[i * 3] = m.pos[v]; P[i * 3 + 1] = m.pos[v + 2]; P[i * 3 + 2] = -m.pos[v + 1]; } base = P.slice();
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(P, 3)); g.setAttribute("normal", new T.BufferAttribute(normals(m), 3)); g.setAttribute("color", new T.BufferAttribute(new Float32Array(n * 3), 3));
    skade = new Float32Array(n / 3); for (let i = 0; i < n / 3; i++) { const o = i * 9, u = [P[o + 3] - P[o], P[o + 4] - P[o + 1], P[o + 5] - P[o + 2]], w = [P[o + 6] - P[o], P[o + 7] - P[o + 1], P[o + 8] - P[o + 2]], y = u[2] * w[0] - u[0] * w[2], l = Math.hypot(u[1] * w[2] - u[2] * w[1], y, u[0] * w[1] - u[1] * w[0]) || 1, q = -y / l; if (q > 0.72 && Math.min(P[o + 1], P[o + 4], P[o + 7]) > 0.5) skade[i] = (q - 0.72) / 0.28 + 0.01; }
    const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, envMapIntensity: 0.9, clippingPlanes: [clip], side: T.DoubleSide });
    { const L = LOOK[S.look] || LOOK.mat; mat.roughness = L[0]; mat.metalness = L[1]; mat.envMapIntensity = L[2]; if (S.look === "klar") { mat.transparent = true; mat.opacity = 0.62; } }
    mat.onBeforeCompile = (s) => { s.uniforms.uLag = mat.userData.lag = { value: S.z === null ? glatLag() : S.lagH || 0.2 }; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vH;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvH = position.y;"); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH; uniform float uLag;").replace("#include <color_fragment>", "#include <color_fragment>\nif (uLag > 0.0) { float q = vH / uLag, w = fwidth(q); diffuseColor.rgb *= 1.0 - 0.34 * smoothstep(0.55, 0.1, w) * smoothstep(0.28, 0.5, abs(fract(q) - 0.5)); if (!gl_FrontFacing) diffuseColor.rgb *= 0.55; }"); };
    mesh = new T.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true; body.add(mesh); mal();
    const [a, b, c] = m.size, big = Math.max(a, b, c); sun.position.set(big * 0.9, c + big * 1.7, big * 1.2); sun.target.position.set(0, c / 2, 0); Object.assign(sun.shadow.camera, { left: -big * 1.3, right: big * 1.3, top: big * 1.3, bottom: -big * 1.3, near: 1, far: big * 6 }); sun.shadow.camera.updateProjectionMatrix();
    dims(); if (S.z !== null) lag(Math.min(S.z, c)); if (!før || fit || Math.abs(Math.max(...før.size) / big - 1) > 0.35) ramme(!før); if (grow && !calm) S.grow = performance.now(); wake();
  }
  // ---------- Liv: modellen bevæger sig med et skelet (print3d-liv.js), regnet på skærmkortet ----------
  let livBen = null; const ENS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  /** Begynd at bevæge modellen, eller skift bevægelse. R = skelettet til det net, der vises. */
  function liv(R, vane) {
    if (!mesh || !S.m) return; if (S.liv?.R === R) { S.liv.fra = S.liv.U; S.liv.skift = performance.now(); S.liv.vane = vane; S.liv.slut = false; S.liv.t0 = performance.now(); return wake(); } const g = mesh.geometry, mt = mesh.material; g.setAttribute("skinIndex", new T.BufferAttribute(R.i4, 4)); g.setAttribute("skinWeight", new T.BufferAttribute(R.w4, 4)); body.remove(mesh); mesh = new T.SkinnedMesh(g, mt); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mt.needsUpdate = true;
    livBen = R.B.map(() => new T.Bone()); mesh.bind(new T.Skeleton(livBen, livBen.map(() => new T.Matrix4())), new T.Matrix4()); body.add(mesh); const nu = performance.now(); S.liv = { R, vane, t0: nu, skift: nu, fra: R.B.map(() => ENS), U: null }; S.spin = false; wake();
  }
  /** Tilbage til den stille model, blødt eller med det samme. */
  function livStop(straks = false) { if (!S.liv) return; if (!straks && !calm) { S.liv.fra = S.liv.U; S.liv.skift = performance.now(); S.liv.slut = true; return wake(); } S.liv = null; livBen = null; if (!mesh?.isSkinnedMesh) return; const g = mesh.geometry, mt = mesh.material; mesh.skeleton.dispose(); body.remove(mesh); g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight"); mt.needsUpdate = true; mesh = new T.Mesh(g, mt); mesh.castShadow = mesh.receiveShadow = true; body.add(mesh); wake(); }
  function livTrin(now) {
    const q = S.liv, k = Math.min(1, (now - q.skift) / 380), e = k * k * (3 - 2 * k); if (q.slut && k >= 1) { livStop(true); on.livSlut?.(); return; } const ny = q.slut ? null : stilling(q.R, q.vane, (now - q.t0) / 1000); q.U = q.R.B.map((_, i) => { const a = q.fra?.[i] || ENS, b = ny ? ny[i] : ENS; return e >= 1 ? b : a.map((v, j) => v + (b[j] - v) * e); });
    q.U.forEach((m, i) => livBen[i].matrixWorld.set(m[0], m[2], -m[1], m[3], m[8], m[10], -m[9], m[11], -m[4], -m[6], m[5], -m[7], 0, 0, 0, 1));
  }
  /** Film modellen en hel omgang rundt, og giv en videofil. */
  async function film(sek = 6) {
    if (!el.captureStream || typeof MediaRecorder === "undefined") throw new Error("Din browser kan ikke optage video."); const type = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)); if (!type) throw new Error("Din browser kan ikke optage video."); const rec = new MediaRecorder(el.captureStream(30), { mimeType: type, videoBitsPerSecond: 9e6 }), D = [], før = [S.yaw, S.pitch, S.dims]; rec.ondataavailable = (e) => { if (e.data.size) D.push(e.data); };
    scene.background = new T.Color(0x14181d); S.to = null; S.film = { fra: performance.now(), sek, yaw: S.yaw }; const slut = new Promise((ok) => { rec.onstop = ok; }); rec.start(250); wake(); await new Promise((ok) => setTimeout(ok, sek * 1000)); rec.stop(); S.film = null; await slut; scene.background = null; [S.yaw, S.pitch] = før; wake(); if (!D.length) throw new Error("Optagelsen blev tom. Prøv igen."); return new Blob(D, { type: type.split(";")[0] });
  }
  const geoAf = (m) => { const n = m.tri.length, P = new Float32Array(n * 3), C = new Float32Array(n * 3), q = new Map(); for (let i = 0; i < n; i++) { const v = m.tri[i] * 3; P[i * 3] = m.pos[v]; P[i * 3 + 1] = m.pos[v + 2]; P[i * 3 + 2] = -m.pos[v + 1]; const h = m.col[Math.floor(i / 3)]; let c = q.get(h); if (!c) q.set(h, (c = lin(h))); const s = m.skygge ? m.skygge[m.tri[i]] : 1; C[i * 3] = c[0] * s; C[i * 3 + 1] = c[1] * s; C[i * 3 + 2] = c[2] * s; } const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(P, 3)); g.setAttribute("normal", new T.BufferAttribute(normals(m), 3)); g.setAttribute("color", new T.BufferAttribute(C, 3)); return g; };
  /** Billede af et net fra flere sider på én gang (til AI'ens egen gennemgang) eller ét lille billede. Rører ikke scenen på skærmen. */
  function ark(m, syn = ["skraa", "for", "side", "bag"], px = 320, fra = 0, til = 1) {
    const sc = new T.Scene(), ms = new T.Mesh(geoAf(m), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: T.DoubleSide })), lys = new T.DirectionalLight(0xffffff, 1.8), c2 = new T.PerspectiveCamera(30, 1, 1, 9000), k = Math.ceil(Math.sqrt(syn.length)), ud = document.createElement("canvas"), c = ud.getContext("2d"), pr = R.getPixelRatio(); sc.background = new T.Color(0x2a323b); sc.environment = scene.environment; lys.position.set(200, 400, 300); sc.add(ms, lys); ud.width = px * k; ud.height = px * Math.ceil(syn.length / k); const hel = fra <= 0 && til >= 1, d = (Math.hypot(...(hel ? m.size : [m.size[0] * 0.8, m.size[1] * 0.8, m.size[2] * (til - fra)])) * 0.5) / Math.sin(Math.PI / 12) * 1.04, y = m.size[2] * (fra + til) / 2; R.setPixelRatio(1); R.setSize(px, px, false);
    syn.forEach((v, i) => { const [ya, pi] = VIEWS[v]; c2.position.set(Math.sin(ya) * Math.cos(pi) * d, y + Math.sin(pi) * d, Math.cos(ya) * Math.cos(pi) * d); c2.far = d * 4; c2.updateProjectionMatrix(); c2.lookAt(0, y, 0); R.render(sc, c2); c.drawImage(el, (i % k) * px, Math.floor(i / k) * px); }); ms.geometry.dispose(); ms.material.dispose(); R.setPixelRatio(pr); fit(); return ud.toDataURL("image/jpeg", 0.8);
  }
  /** Afstanden, hvor modellen netop fylder den frie del af scenen – også når den drejes lidt. */
  function afstand(m) {
    const [a, b, c] = m || [90, 90, 60], t = Math.tan((15 * Math.PI) / 180), H = box.clientHeight || 1, l = on.luft?.() || [0, 0], fri = Math.max(0.4, 1 - (l[0] + l[1]) / H), asp = (box.clientWidth || 1) / H; let d = 20;
    for (const yaw of [-0.62, 0.62, -1.1]) { const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(0.42), cp = Math.cos(0.42); for (let i = 0; i < 8; i++) { const x = (i & 1 ? 0.54 : -0.54) * a, z = (i & 2 ? 0.54 : -0.54) * b, y = (i & 4 ? 0.5 : -0.5) * c, r = x * cy - z * sy, f = x * sy + z * cy, u = y * cp - f * sp, n = f * cp + y * sp; d = Math.max(d, n + Math.abs(r) / (t * asp * 0.84), n + Math.abs(u) / (t * fri * 0.9)); } } return d;
  }
  function ramme(nu) { const s = S.m?.size || [90, 90, 60]; S.goal = { ty: s[2] / 2, base: afstand(S.m?.size) }; if (nu || calm) { S.ty = S.goal.ty; S.base = S.goal.base; S.goal = null; } S.zoom = 1; S.pan = [0, 0]; wake(); }

  // ---------- Mål omkring modellen ----------
  let mærker = [];
  function dims() {
    wipe(maal); labels.innerHTML = ""; mærker = []; if (!S.m || !S.dims) return; const [a, b, c] = S.m.size, o = Math.max(6, Math.max(a, b, c) * 0.09), V = (...v) => new T.Vector3(...v), mt = new T.LineBasicMaterial({ color: 0xffd98a, toneMapped: false, transparent: true, opacity: 0.85 });
    const line = (A, B, up, t, k) => { const q = [A, B], tick = up.clone().multiplyScalar(o * 0.22); for (const p of [A, B]) q.push(p.clone().add(tick), p.clone().sub(tick)); maal.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(q), mt)); const d = document.createElement("span"); d.textContent = t; d.dataset.k = k; labels.appendChild(d); mærker.push([A.clone().add(B).multiplyScalar(0.5), d]); };
    line(V(-a / 2, 0.4, b / 2 + o), V(a / 2, 0.4, b / 2 + o), V(0, 0, 1), dk(a), "b"); line(V(a / 2 + o, 0.4, b / 2), V(a / 2 + o, 0.4, -b / 2), V(1, 0, 0), dk(b), "d"); line(V(-a / 2 - o, 0, b / 2), V(-a / 2 - o, c, b / 2), V(1, 0, 0), dk(c), "h");
  }

  // ---------- Lag for lag ----------
  function kaede(L) { // strege-stumper → et sammenhængende spor, som dysen kan følge
    const key = (x, y) => Math.round(x * 50) + "," + Math.round(y * 50), at = new Map(), n = L.length / 4, brugt = new Uint8Array(n), ud = []; for (let i = 0; i < n; i++) for (const e of [0, 2]) { const k = key(L[i * 4 + e], L[i * 4 + e + 1]); (at.get(k) || at.set(k, []).get(k)).push(i); }
    for (let s = 0; s < n; s++) { let i = s, e = 0; while (i >= 0 && !brugt[i]) { brugt[i] = 1; const x = L[i * 4 + (e ? 0 : 2)], y = L[i * 4 + (e ? 1 : 3)]; ud.push(x, y); const k = key(x, y), j = (at.get(k) || []).find((q) => !brugt[q]); if (j === undefined) break; e = key(L[j * 4], L[j * 4 + 1]) === k ? 0 : 1; i = j; } } return ud;
  }
  function lag(z) {
    S.z = z; const m = S.m; wipe(spor); hoved = null; if (mesh?.material.userData.lag) mesh.material.userData.lag.value = z === null ? glatLag() : S.lagH || 0.2; clip.constant = z === null ? 1e6 : z + 0.001; if (z === null || !m) { wake(); return; }
    const L = lagStreger(m, Math.max(0.05, Math.min(m.size[2] - 0.02, z - 0.02))), P = new Float32Array((L.length / 4) * 6); for (let i = 0; i < L.length / 4; i++) P.set([L[i * 4], z + 0.12, -L[i * 4 + 1], L[i * 4 + 2], z + 0.12, -L[i * 4 + 3]], i * 6);
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(P, 3)); spor.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xffb454, toneMapped: false }))); vej = kaede(L);
    { const F = fyldStreger(L, S.infill ?? 15, Math.round(z / (S.lagH || 0.2))), Q = new Float32Array((F.length / 4) * 6); for (let i = 0; i < F.length / 4; i++) Q.set([F[i * 4], z + 0.05, -F[i * 4 + 1], F[i * 4 + 2], z + 0.05, -F[i * 4 + 3]], i * 6); const fg = new T.BufferGeometry(); fg.setAttribute("position", new T.BufferAttribute(Q, 3)); spor.add(new T.LineSegments(fg, new T.LineBasicMaterial({ color: 0xd98a3a, toneMapped: false, transparent: true, opacity: 0.8 }))); }
    if (z < m.size[2] - 0.05) { hoved = new T.Group(); const k = Math.max(1, Math.max(...m.size) / 90), met = new T.MeshStandardMaterial({ color: 0xc9a25a, metalness: 0.9, roughness: 0.3 }), d = new T.Mesh(new T.CylinderGeometry(2.6 * k, 0.5 * k, 4 * k, 6), met), h = new T.Mesh(new T.BoxGeometry(9 * k, 6 * k, 9 * k), new T.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.5 })); d.position.y = 2.1 * k; h.position.y = 7 * k; hoved.add(d, h); hoved.position.set(vej[0] || 0, z + 0.1, -(vej[1] || 0)); spor.add(hoved); }
    wake();
  }
  const spil = (paa) => { S.play = paa ? performance.now() : 0; if (paa) { if (S.z === null || S.z >= S.m.size[2] - 0.05) lag(0.2); S.spin = false; } wake(); };

  // ---------- Form med fingeren: læg på eller grav ----------
  let strog = null; const klat = (h) => { const q = strog.o, k = q.grav ? 0.42 : -0.3, c = h.p.clone().addScaledVector(h.n, q.r * k), P = strog.P, s = P.length ? Math.hypot(c.x - P.at(-1)[0], c.z + P.at(-1)[1], c.y - P.at(-1)[2]) : 9e9; if (s < q.r * 0.35 || P.length > 240) return; P.push([c.x, -c.z, c.y]); for (const f of q.spejl ? [1, -1] : [1]) { const b = new T.Mesh(strog.g, strog.mt); b.position.set(c.x * f, c.y, c.z); b.renderOrder = 4; ghost.add(b); } wake(); };
  const strogStart = (h, o) => { wipe(ghost); strog = { o, P: [], farve: S.m.col[h.f], g: new T.SphereGeometry(o.r, 18, 12), mt: new T.MeshStandardMaterial({ color: o.grav ? 0xff7a5c : 0x37c0ea, transparent: true, opacity: 0.55, roughness: 0.6 }) }; klat(h); }, strogSlut = (ok) => { const s = strog; strog = null; ghost.clear(); s.g.dispose(); s.mt.dispose(); wake(); if (ok && s.P.length) on.stroeg?.(s.P, s.farve); };

  // ---------- Fingre og mus: drej, zoom, flyt udsnit, vælg og træk en del ----------
  const pts = new Map(), ray = new T.Raycaster(); let ned = null, knib = 0, midt = null, traek = null, sidst = 0;
  const rayAt = (x, y) => { const r = el.getBoundingClientRect(); ray.setFromCamera(new T.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), cam); return ray; };
  const hitAt = (x, y) => { if (!mesh) return null; const h = rayAt(x, y).intersectObject(mesh).find((q) => q.point.y <= clip.constant + 0.01); return h ? { idx: S.m.own[h.faceIndex], p: h.point, n: h.face.normal, f: h.faceIndex } : null; };
  el.addEventListener("pointerdown", (e) => {
    pts.set(e.pointerId, [e.clientX, e.clientY]); try { el.setPointerCapture(e.pointerId); } catch {} S.spin = false; S.to = null; knib = 0; midt = null; if (pts.size > 1) { slip(false); if (strog) strogSlut(false); ned = null; return; }
    const h = S.liv ? null : hitAt(e.clientX, e.clientY); ned = { x: e.clientX, y: e.clientY, yaw: S.yaw, pitch: S.pitch, h, flyttet: false };
    const pen = on.pen?.(); if (pen && h) { ned = null; return strogStart(h, pen); }
    if (h && S.valgt.has(h.idx) && S.mode === "farver" && S.z === null && on.moved) { // en valgt del: træk den i stedet for at dreje
      const n = Math.abs(S.pitch) > 0.62 ? new T.Vector3(0, 1, 0) : Math.abs(Math.cos(S.yaw)) >= Math.abs(Math.sin(S.yaw)) ? new T.Vector3(0, 0, 1) : new T.Vector3(1, 0, 0); traek = { plan: new T.Plane().setFromNormalAndCoplanarPoint(n, h.p), fra: h.p.clone(), v: [0, 0, 0], side: Math.sign(h.p.x) || 1 }; }
  });
  el.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (knib) S.zoom = Math.max(0.3, Math.min(9, (S.zoom * d) / knib)); if (midt) skub(c[0] - midt[0], c[1] - midt[1]); knib = d; midt = c; return wake(); }
    if (strog) { const h = hitAt(e.clientX, e.clientY); if (h) klat(h); return; }
    if (!ned) return; const dx = e.clientX - ned.x, dy = e.clientY - ned.y; if (!ned.flyttet && Math.hypot(dx, dy) < 6) return; ned.flyttet = true;
    if (traek) { const q = rayAt(e.clientX, e.clientY).ray.intersectPlane(traek.plan, new T.Vector3()); if (q) { q.sub(traek.fra); traek.v = [Math.round(q.x), Math.round(-q.z), Math.round(q.y)]; vis(); } return; }
    if (e.buttons === 2 || e.shiftKey) { skub(dx - (ned.px || 0), dy - (ned.py || 0)); ned.px = dx; ned.py = dy; return wake(); } S.yaw = ned.yaw - dx * 0.009; S.pitch = Math.max(-1.45, Math.min(1.5, ned.pitch + dy * 0.009)); on.tilt?.(); wake();
  });
  const skub = (dx, dy) => { const k = (S.base / S.zoom) * 0.0011; S.pan[0] = Math.max(-400, Math.min(400, S.pan[0] - dx * k)); S.pan[1] = Math.max(-400, Math.min(400, S.pan[1] + dy * k)); };
  function vis() { // delen følger fingeren med det samme; nettet regnes først om, når den slippes
    const A = mesh.geometry.attributes.position, P = A.array, v = traek.v, m = S.m, sp = on.spejl?.() || ""; for (let i = 0; i < m.own.length; i++) if (S.valgt.has(m.own[i])) { const o = i * 9, over = sp === "x" && (base[o] + base[o + 3] + base[o + 6]) * traek.side < 0 ? -1 : 1; for (let k = 0; k < 3; k++) { P[o + k * 3] = base[o + k * 3] + v[0] * over; P[o + k * 3 + 1] = base[o + k * 3 + 1] + v[2]; P[o + k * 3 + 2] = base[o + k * 3 + 2] - v[1]; } } A.needsUpdate = true; on.moving?.(v); wake(); }
  function slip(ok) { const t = traek; traek = null; if (!t || !mesh) return; if (ok && t.v.some(Boolean)) on.moved(t.v, t.side); else { mesh.geometry.attributes.position.array.set(base); mesh.geometry.attributes.position.needsUpdate = true; } on.moving?.(null); wake(); }
  const op = (e) => { if (!pts.delete(e.pointerId)) return; if (strog && !pts.size) return strogSlut(e.type === "pointerup"); const n = ned; knib = 0; midt = null; if (pts.size) return; ned = null; const vil = n && !n.flyttet && e.type === "pointerup"; if (traek) slip(!vil && e.type === "pointerup"); if (vil && S.liv) { livStop(true); on.livSlut?.(); n.h = hitAt(e.clientX, e.clientY); } if (vil) { const nu = performance.now(); if (nu - sidst < 320 && !n.h) { ramme(); } sidst = nu; if (S.mode === "farver" && S.z === null) on.pick?.(n.h ? n.h.idx : -1); } };
  el.addEventListener("pointerup", op); el.addEventListener("pointercancel", op); el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("wheel", (e) => { e.preventDefault(); S.spin = false; S.zoom = Math.max(0.3, Math.min(9, S.zoom * Math.exp(-e.deltaY * 0.0014))); wake(); }, { passive: false });
  el.addEventListener("keydown", (e) => { const k = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key]; if (k) { S.yaw += k[0]; S.pitch = Math.max(-1.45, Math.min(1.5, S.pitch + k[1])); } else if (e.key === "+" || e.key === "-") S.zoom = Math.max(0.3, Math.min(9, S.zoom * (e.key === "+" ? 1.12 : 0.89))); else return; e.preventDefault(); S.spin = false; wake(); });

  function loop(now) {
    S.raf = 0; if (S.dead) return; if (!box.isConnected) return stop(); const dt = S.last ? Math.min(50, now - S.last) : 16; S.last = now; let mere = false; const e = 1 - Math.exp(-dt / 110);
    if (S.to) { let d = S.to[0] - S.yaw; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; S.yaw += d * e; S.pitch += (S.to[1] - S.pitch) * e; if (Math.abs(d) + Math.abs(S.to[1] - S.pitch) < 0.003) S.to = null; else mere = true; }
    if (S.goal) { S.ty += (S.goal.ty - S.ty) * e; S.base += (S.goal.base - S.base) * e; if (Math.abs(S.goal.base - S.base) < 0.4) S.goal = null; else mere = true; }
    if (S.liv) { livTrin(now); if (S.liv) mere = true; } if (S.film) { S.yaw = S.film.yaw + ((now - S.film.fra) / 1000 / S.film.sek) * Math.PI * 2; mere = true; }
    if (S.spin && !calm) { S.yaw += dt * 0.00022; mere = true; }
    if (S.grow) { const g = (now - S.grow) / 900; if (g >= 1) { S.grow = 0; if (S.z === null) clip.constant = 1e6; } else { if (S.z === null) clip.constant = (S.m?.size[2] || 0) * (1 - (1 - g) ** 2); mere = true; } }
    if (S.play && S.m) { const h = S.m.size[2], z = S.z + (h * dt) / 9000; if (z >= h) { S.play = 0; lag(null); S.z = null; on.lag?.(h, true); } else { lag(z); on.lag?.(z, false); mere = true; } }
    if (hoved && vej?.length > 3) { if (S.play && !calm) { const i = Math.floor((now * 0.24) % (vej.length / 2)) * 2; hoved.position.x = vej[i]; hoved.position.z = -vej[i + 1]; } }
    const H0 = box.clientHeight || 1, lodret = on.luft?.() || [0, 0], W0 = box.clientWidth || 1; S.luft = (S.luft ?? (lodret[1] - lodret[0]) / 2) + ((lodret[1] - lodret[0]) / 2 - (S.luft ?? (lodret[1] - lodret[0]) / 2)) * e; if (Math.abs((lodret[1] - lodret[0]) / 2 - S.luft) > 0.5) mere = true; cam.setViewOffset(W0, H0, 0, S.luft, W0, H0);
    const dist = S.base / S.zoom, c = Math.cos(S.pitch), sx = Math.cos(S.yaw), sz = -Math.sin(S.yaw), tx = S.pan[0] * sx, tz = S.pan[0] * sz, ty = S.ty + S.pan[1]; cam.near = Math.max(0.5, dist / 60); cam.far = dist * 6 + 1500; cam.updateProjectionMatrix(); cam.position.set(tx + Math.sin(S.yaw) * c * dist, ty + Math.sin(S.pitch) * dist, tz + Math.cos(S.yaw) * c * dist); cam.lookAt(tx, ty, tz);
    plate.visible = S.pitch > -0.03; maal.visible = !S.play && !S.liv && !S.film; R.render(scene, cam);
    const W = box.clientWidth, H = box.clientHeight, v = new T.Vector3(); for (const [p, d] of mærker) { v.copy(p).project(cam); d.style.transform = `translate(${((v.x + 1) / 2) * W}px, ${((1 - v.y) / 2) * H}px) translate(-50%, -50%)`; d.style.opacity = v.z < 1 && !S.play && !S.liv && !S.film && !S.valgt.size ? 1 : 0; }
    if (mere) wake();
  }
  const fit = () => { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; if (S.zoom === 1 && S.hw !== w + "," + h) { S.hw = w + "," + h; if (S.goal) S.goal.base = afstand(S.m?.size); else S.base = afstand(S.m?.size); } if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; loop(performance.now()); };
  const ro = new ResizeObserver(fit); ro.observe(box); S.dims = true;
  function stop() { if (S.dead) return; S.dead = true; cancelAnimationFrame(S.raf); ro.disconnect(); try { for (const g of [plate, body, maal, spor, ghost]) wipe(g); scene.environment?.dispose(); R.dispose(); R.forceContextLoss?.(); } catch {} }
  el.addEventListener("webglcontextlost", (e) => { if (S.dead) return; e.preventDefault(); on.lost?.(); });
  /** Et hul (en del, der skærer væk) vises som en gennemsigtig form, når det er valgt. */
  const spøg = (m, v) => { wipe(ghost); if (m) { const n = m.tri.length, P = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const q = m.tri[i] * 3; P[i * 3] = m.pos[q] + v[0]; P[i * 3 + 1] = m.pos[q + 2] + v[2]; P[i * 3 + 2] = -m.pos[q + 1] - v[1]; } const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(P, 3)); g.computeVertexNormals(); const h = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x37c0ea, transparent: true, opacity: 0.42, depthTest: false })); h.renderOrder = 5; ghost.add(h); } wake(); };
  /** Skærmbilledet, som man ser det, uden mål og markering. */
  const billede = (type = "image/png") => { const v = [S.valgt, S.mode, maal.visible]; S.valgt = new Set(); S.mode = "farver"; mal(); maal.visible = false; scene.background = new T.Color(0x14181d); R.render(scene, cam); const u = el.toDataURL(type, 0.92); scene.background = null; [S.valgt, S.mode, maal.visible] = v; mal(); return u; };
  fit();
  return { liv, livStop, film, stilling: () => S.liv?.U || null, el, state: S, bed, set, lag, spil, ramme, spøg, stop, billede, vælg: (ids) => { S.valgt = new Set(ids); mal(); }, mode: (m) => { S.mode = m; mal(); }, maal: (paa) => { S.dims = paa; dims(); wake(); }, vend: (v) => { S.spin = false; S.to = VIEWS[v] ? [...VIEWS[v]] : null; if (calm && S.to) { [S.yaw, S.pitch] = S.to; S.to = null; } S.pan = [0, 0]; wake(); }, lagH: (h, f) => { S.lagH = h; S.infill = f; }, ark, look: (l) => { S.look = l; }, tynd: (t, uden) => { S.tynd = t; S.uden = uden; if (S.mode === "støtte") mal(); }, spin: (p) => { S.spin = p; wake(); } };
}
