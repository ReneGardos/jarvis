// Engineering Lab – 3D-værkstedet: viser konstruktionens rigtige geometri. Drej, zoom, flyt, vælg, skjul, skær igennem, mål afstand og
// vinkel, skil ad langs tidslinjen, og lad gearet køre. Tegner kun, når noget ændrer sig (sparer strøm på telefonen).
import { drejOm, flyt, gange, ID, ret } from "./lab-geo.js";
import { forskydning } from "./lab-skil.js";
import { mat } from "./lab-mat.js";
const THREE_URL = "./vendor/three.module.min.js";
const { PI, max, min, hypot, cos, sin, abs } = Math;

export async function monter(boks, cb = {}) {
  const T = await import(/* @vite-ignore */ THREE_URL), r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(min(2, devicePixelRatio || 1)); r.localClippingEnabled = true; r.toneMapping = T.ACESFilmicToneMapping; boks.innerHTML = ""; boks.appendChild(r.domElement);
  const el = r.domElement, sc = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, 1, 1e6), verden = new T.Group(), hj = new T.Group(), net = new T.Group(), plan = new T.Plane(new T.Vector3(-1, 0, 0), 1e9), ray = new T.Raycaster(); cam.up.set(0, 0, 1); sc.add(verden, hj, net); el.style.touchAction = "none"; el.tabIndex = 0; el.setAttribute("aria-label", "3D-model. Træk for at dreje, knib eller rul for at zoome, tryk på en del for at vælge den."); el.setAttribute("role", "img");
  { const pm = new T.PMREMGenerator(r), st = new T.Scene(); st.background = new T.Color(0x3a4450); const lys = (x, y, z, w, h, k) => { const l = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(k, k, k), side: T.DoubleSide })); l.position.set(x, y, z); l.lookAt(0, 0, 0); st.add(l); }; lys(0, -2, 9, 10, 8, 5); lys(-9, -4, 3, 5, 8, 3); lys(9, -3, 4, 4, 8, 2.4); lys(0, 10, 2, 10, 4, 1.4); sc.environment = pm.fromScene(st, 0.04).texture; pm.dispose(); }
  const sol = new T.DirectionalLight(0xffffff, 1.5); sol.position.set(-0.5, -0.8, 1.2); sc.add(sol);
  const V = { s: null, A: null, t: 0, holo: true, valgt: -1, skjult: new Set(), farver: {}, manuel: {}, roentgen: false, snit: null, maal: null, koer: false, laas: false, flytAkse: "", etiketter: false, yaw: -0.62, pit: 0.46, afst: 1000, mid: [0, 0, 0], K: [], doed: false, raf: 0, beskidt: true, vinkel: 0, punkter: [], anim: {} };
  const tegn = () => { V.beskidt = true; if (!V.raf && !V.doed) V.raf = requestAnimationFrame(loop); };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const slet = (g) => { g.traverse((x) => { x.geometry?.dispose?.(); x.material?.map?.dispose?.(); x.material?.dispose?.(); }); g.clear(); };
  const kameraret = () => { const c = cos(V.pit); return [sin(V.yaw) * c, -cos(V.yaw) * c, sin(V.pit)]; };
  function loop() {
    V.raf = 0; if (V.doed || !boks.isConnected) return stop(); const nu = performance.now(); if (V.koer && V.s?.drev && !calm) { V.vinkel += min(0.25, (nu - (V.sidst || nu)) * 0.0012) || 0.001; const b = V.raf; V.raf = -1; placer(); V.raf = b; V.beskidt = true; } V.sidst = nu;
    for (const [n, a] of Object.entries(V.anim)) { const f = min(1, (performance.now() - a.t0) / a.ms); a.kald(f * f * (3 - 2 * f)); V.beskidt = true; if (f >= 1) { delete V.anim[n]; a.slut?.(); } }
    if (V.beskidt) { const d = kameraret(), D = V.afst * max(1, 1.15 / cam.aspect); cam.near = max(0.5, D / 200); cam.far = D * 30; cam.updateProjectionMatrix(); cam.position.set(V.mid[0] + d[0] * D, V.mid[1] + d[1] * D, V.mid[2] + d[2] * D); cam.lookAt(...V.mid); r.render(sc, cam); V.beskidt = false; boks.dataset.billeder = String((Number(boks.dataset.billeder) || 0) + 1); }
    if (V.koer || Object.keys(V.anim).length) { const brugt = performance.now() - nu; V.raf = brugt > 45 ? setTimeout(() => { V.raf = requestAnimationFrame(loop); }, brugt) : requestAnimationFrame(loop); }   // langsom enhed: giv plads til fingre og knapper
  }
  const pas = () => { const w = boks.clientWidth || 300, h = boks.clientHeight || 300; r.setSize(w, h, false); el.style.width = el.style.height = "100%"; cam.aspect = w / h; tegn(); }; const ro = new ResizeObserver(pas); ro.observe(boks);
  function stop() { if (V.doed) return; V.doed = true; cancelAnimationFrame(V.raf); ro.disconnect(); try { slet(verden); slet(hj); slet(net); sc.environment?.dispose(); r.dispose(); r.forceContextLoss?.(); } catch { /* allerede væk */ } }

  // ---------------- Model ----------------
  const geo = new Map();
  function saet(s, A = null, { behold = false } = {}) {
    slet(verden); slet(hj); for (const g of geo.values()) { g.f.dispose(); g.k.dispose(); } geo.clear(); V.s = s; V.A = A; V.punkter = []; V.K = [];
    for (const [id, d] of Object.entries(s.dele)) { const n = d.legemer.reduce((a, l) => a + l.net.pos.length, 0), P = new Float32Array(n), N = new Float32Array(n), E = []; let o = 0; for (const l of d.legemer) { P.set(l.net.pos, o); N.set(l.net.nor, o); o += l.net.pos.length; for (const k of l.kanter) if (!k.blid) for (let i = 0; i + 1 < k.pts.length; i++) E.push(...k.pts[i], ...k.pts[i + 1]); } const f = new T.BufferGeometry(); f.setAttribute("position", new T.BufferAttribute(P, 3)); f.setAttribute("normal", new T.BufferAttribute(N, 3)); const k = new T.BufferGeometry(); k.setAttribute("position", new T.Float32BufferAttribute(E, 3)); geo.set(id, { f, k }); }
    s.komp.forEach((k, i) => { const g = geo.get(k.del), m = new T.Mesh(g.f, new T.MeshStandardMaterial({ clippingPlanes: [plan], side: T.DoubleSide })), e = new T.LineSegments(g.k, new T.LineBasicMaterial({ clippingPlanes: [plan], transparent: true })); m.userData.i = i; m.matrixAutoUpdate = e.matrixAutoUpdate = false; verden.add(m, e); V.K.push({ m, e }); });
    if (V.valgt >= s.komp.length) V.valgt = -1; udseende(); placer(); gulv(); if (!behold) fit(true); else tegn(); boks.dataset.dele = String(s.komp.length);
  }
  const mt = (k, i) => { const u = V.manuel[k.id], o = V.A ? forskydning(V.A, i, V.t) : [0, 0, 0]; let M = k.M, at = [0, 1, 2].map((j) => k.at[j] + o[j] + (u?.v?.[j] || 0)); if (V.koer && k.rot != null && V.s.drev && V.s.akser) { const a = V.s.akser[k.rot], v = V.vinkel * (k.rot ? -V.s.drev.forhold : 1), R = drejOm([0, 1, 0], v); M = gange(R, k.M); const d = [0, 1, 2].map((j) => k.at[j] - a[j]), q = ret(R, d); at = at.map((x, j) => x + q[j] - d[j]); } if (u?.r?.some(Boolean)) for (const j of [0, 1, 2]) M = gange(drejOm(ID[j], ((u.r[j] || 0) * PI) / 180), M); return { M, at }; };
  function placer() { if (!V.s) return; V.s.komp.forEach((k, i) => { const { M, at } = mt(k, i), q = V.K[i]; for (const x of [q.m, q.e]) { x.matrix.set(M[0][0], M[1][0], M[2][0], at[0], M[0][1], M[1][1], M[2][1], at[1], M[0][2], M[1][2], M[2][2], at[2], 0, 0, 0, 1); x.matrixWorldNeedsUpdate = true; } }); if (hj.children.length) hjaelp(); tegn(); }
  function udseende() {
    sc.background = new T.Color(V.holo ? "#050d18" : "#e9edf1"); r.toneMappingExposure = V.holo ? 1 : 1.12;
    V.s?.komp.forEach((k, i) => { const { m, e } = V.K[i], f = V.farver[k.id] || mat(V.s.dele[k.del].mat)?.farve || "#8899aa", v = i === V.valgt, metal = /stål|alu|jern|befæst/i.test(mat(V.s.dele[k.del].mat)?.kat || ""), x = V.roentgen && !v; m.visible = e.visible = !V.skjult.has(k.id); const q = m.material;
      if (V.holo) { q.color.set(V.farver[k.id] || (v ? "#ffb74a" : "#1583bd")); q.emissive.set(v ? "#7a4400" : "#06355a"); q.emissiveIntensity = 0.9; q.transparent = true; q.opacity = v ? 0.86 : V.roentgen ? 0.07 : 0.3; q.depthWrite = v; q.metalness = 0.1; q.roughness = 0.35; e.material.color.set(v ? "#ffe0a8" : "#79dcff"); e.material.opacity = V.roentgen && !v ? 0.4 : 0.85; }
      else { q.color.set(v ? "#f39a1e" : f); q.emissive.set("#000000"); q.transparent = x; q.opacity = x ? 0.18 : 1; q.depthWrite = !x; q.metalness = metal ? 0.55 : 0; q.roughness = metal ? 0.42 : 0.72; e.material.color.set("#18222c"); e.material.opacity = x ? 0.35 : 0.75; } q.needsUpdate = true; }); tegn();
  }
  const str = () => (V.s ? hypot(...V.s.hi.map((v, i) => v - V.s.lo[i])) : 100);
  function gulv() { slet(net); if (!V.s) return; const d = str(), trin = 10 ** Math.floor(Math.log10(d / 2)), n = max(8, Math.ceil((d * 1.8) / trin / 2) * 2), g = new T.GridHelper(n * trin, n, V.holo ? 0x1f86b8 : 0x9aa6b1, V.holo ? 0x0d3350 : 0xccd3da); g.rotation.x = PI / 2; g.position.set((V.s.lo[0] + V.s.hi[0]) / 2, (V.s.lo[1] + V.s.hi[1]) / 2, V.s.lo[2] - d * 0.002); net.add(g); boks.dataset.net = `${trin} mm`; }
  /** Hele modellen i billedet – også når den er skilt ad. */
  function fit(straks = false) { if (!V.s) return; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; V.s.komp.forEach((k, i) => { if (V.skjult.has(k.id)) return; const { at } = mt(k, i), d = at.map((v, j) => v - k.at[j]); for (const j of [0, 1, 2]) { lo[j] = min(lo[j], k.lo[j] + d[j]); hi[j] = max(hi[j], k.hi[j] + d[j]); } }); if (lo[0] > hi[0]) return; const c = lo.map((v, i) => (v + hi[i]) / 2), D = (hypot(...hi.map((v, i) => v - lo[i])) / 2 / sin((16 * PI) / 180)) * 0.95; if (straks || calm) { V.mid = c; V.afst = D; return tegn(); } const m0 = [...V.mid], a0 = V.afst; koer(420, (f) => { V.mid = m0.map((v, i) => v + (c[i] - v) * f); V.afst = a0 + (D - a0) * f; }); }
  function koer(ms, kald, slut, navn = "kamera") { V.anim[navn] = { t0: performance.now(), ms: calm ? 1 : ms, kald, slut }; tegn(); }
  function syn(navn) { const S = { iso: [-0.62, 0.46], front: [0, 0], bag: [PI, 0], venstre: [-PI / 2, 0], hoejre: [PI / 2, 0], top: [0, PI / 2 - 0.001] }[navn]; const y0 = V.yaw, p0 = V.pit; let dy = S[0] - y0; dy = ((dy + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI; koer(380, (f) => { V.yaw = y0 + dy * f; V.pit = p0 + (S[1] - p0) * f; }); }

  // ---------------- Mål, etiketter ----------------
  const skilt = (tekst, p, farve = "#ffd166") => { const c = document.createElement("canvas"), x = c.getContext("2d"), f = "600 44px system-ui, sans-serif"; x.font = f; c.width = Math.ceil(x.measureText(tekst).width) + 32; c.height = 64; x.font = f; x.fillStyle = "rgba(4,16,28,.86)"; x.fillRect(0, 0, c.width, 64); x.fillStyle = farve; x.textBaseline = "middle"; x.fillText(tekst, 16, 34); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, toneMapped: false, sizeAttenuation: false })); const h = 0.024; s.scale.set((h * c.width) / 64, h, 1); s.position.set(...p); s.renderOrder = 20; hj.add(s); };
  const streg = (P, farve = "#ffd166") => { const l = new T.Line(new T.BufferGeometry().setFromPoints(P.map((p) => new T.Vector3(...p))), new T.LineBasicMaterial({ color: farve, depthTest: false, toneMapped: false })); l.renderOrder = 19; hj.add(l); };
  const prik = (p) => { const s = new T.Sprite(new T.SpriteMaterial({ color: "#ffd166", depthTest: false, toneMapped: false, sizeAttenuation: false })); s.scale.set(0.009, 0.009, 1); s.position.set(...p); s.renderOrder = 21; hj.add(s); };
  const f1 = (v) => v.toLocaleString("da-DK", { maximumFractionDigits: 2 });
  function hjaelp() {
    slet(hj); if (!V.s) return; const P = V.punkter; P.forEach(prik);
    if (V.maal === "afstand" && P.length === 2) { streg(P); const d = P[1].map((v, i) => v - P[0][i]); skilt(`${f1(hypot(...d))} mm`, P[0].map((v, i) => (v + P[1][i]) / 2)); }
    if (V.maal === "vinkel" && P.length === 3) { streg(P); const a = P[0].map((v, i) => v - P[1][i]), b = P[2].map((v, i) => v - P[1][i]), g = Math.acos(max(-1, min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (hypot(...a) * hypot(...b))))); skilt(`${f1((g * 180) / PI)}°`, P[1]); }
    if (V.etiketter) { const set = new Set(); V.s.komp.forEach((k, i) => { if (set.has(k.del) || V.skjult.has(k.id)) return; set.add(k.del); const { at } = mt(k, i); skilt(String(k.pos), [0, 1, 2].map((j) => (k.lo[j] + k.hi[j]) / 2 + at[j] - k.at[j]), "#9be8ff"); }); }
    if (V.valgt >= 0) { const k = V.s.komp[V.valgt], { at } = mt(k, V.valgt), d = [0, 1, 2].map((j) => at[j] - k.at[j]), lo = k.lo.map((v, j) => v + d[j]), hi = k.hi.map((v, j) => v + d[j]), F = "#ffd166"; for (const [a, b] of [[[lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]]], [[hi[0], lo[1], lo[2]], [hi[0], hi[1], lo[2]]], [[lo[0], lo[1], lo[2]], [lo[0], lo[1], hi[2]]]]) { const l = hypot(...b.map((v, j) => v - a[j])); streg([a, b], F); if (!V.maal) skilt(`${Math.round(l * 10) / 10}`.replace(".", ","), a.map((v, j) => (v + b[j]) / 2)); } }
    tegn();
  }
  /** Punkt under fingeren: del, sted og nærmeste hjørne/centrum (så mål bliver nøjagtige). */
  function ram(e) {
    const b = el.getBoundingClientRect(); ray.setFromCamera(new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), cam); verden.updateMatrixWorld(true);
    const h = ray.intersectObjects(V.K.filter((q) => q.m.visible).map((q) => q.m), false).find((x) => plan.distanceToPoint(x.point) >= 0); if (!h) return null; const i = h.object.userData.i, k = V.s.komp[i], { M, at } = mt(k, i), p = h.point.toArray(); let bedst = p, d0 = V.afst * 0.016; for (const l of V.s.dele[k.del].legemer) for (const q of l.kanter) { const C = q.blid ? [] : [q.pts[0], q.pts.at(-1)]; if (q.bue) C.push(q.bue.o); for (const c of C) { const w = flyt(M, at, c), d = hypot(w[0] - p[0], w[1] - p[1], w[2] - p[2]); if (d < d0) { d0 = d; bedst = w; } } } return { i, p: bedst };
  }
  // ---------------- Fingre, mus, tastatur ----------------
  const F = new Map(); let start = null, knib = null, rykket = false;
  const pan = (dx, dy) => { const h = el.clientHeight || 300, m = (2 * V.afst * max(1, 1.15 / cam.aspect) * Math.tan((16 * PI) / 180)) / h, R = [cos(V.yaw), sin(V.yaw), 0], U = [-sin(V.yaw) * sin(V.pit), cos(V.yaw) * sin(V.pit), cos(V.pit)]; V.mid = V.mid.map((v, i) => v - R[i] * dx * m + U[i] * dy * m); };
  el.addEventListener("pointerdown", (e) => { F.set(e.pointerId, [e.clientX, e.clientY]); el.setPointerCapture?.(e.pointerId); start = [e.clientX, e.clientY]; rykket = F.size > 1; knib = null; if (V.flytAkse && V.valgt >= 0 && F.size === 1) { const h = ram(e); V.traek = h && h.i === V.valgt; } });
  el.addEventListener("pointermove", (e) => { const p = F.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; F.set(e.pointerId, [e.clientX, e.clientY]); if (hypot(e.clientX - start[0], e.clientY - start[1]) > 6) rykket = true; if (!rykket) return;
    if (F.size === 2) { const [a, b] = [...F.values()], d = hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (knib) { V.afst = max(str() * 0.05, min(str() * 20, (V.afst * knib.d) / d)); pan(m[0] - knib.m[0], m[1] - knib.m[1]); } knib = { d, m }; }
    else if (V.traek) { const j = "xyz".indexOf(V.flytAkse), k = V.s.komp[V.valgt], u = (V.manuel[k.id] ||= { v: [0, 0, 0], r: [0, 0, 0] }), h = el.clientHeight, a = new T.Vector3(...V.mid).project(cam), b = new T.Vector3(...V.mid.map((v, i) => v + (i === j ? str() * 0.1 : 0))).project(cam), sx = ((b.x - a.x) * el.clientWidth) / 2, sy = (-(b.y - a.y) * h) / 2, l2 = sx * sx + sy * sy; if (l2 > 4) u.v[j] += ((dx * sx + dy * sy) / l2) * str() * 0.1; placer(); hjaelp(); }
    else if (e.buttons & 6 || e.shiftKey) pan(dx, dy); else { V.yaw -= dx * 0.0085; V.pit = max(-1.55, min(1.55, V.pit + dy * 0.0085)); } tegn(); });
  const op = (e) => { const en = F.size === 1; F.delete(e.pointerId); knib = null; if (V.traek) { V.traek = false; cb.flyttet?.(V.manuel); return; } if (!en || rykket || e.type === "pointercancel" || !V.s) return; const h = ram(e); if (V.maal) { if (!h) return; const n = V.maal === "vinkel" ? 3 : 2; if (V.punkter.length >= n) V.punkter = []; V.punkter.push(h.p); hjaelp(); cb.maalt?.(V.punkter); return; } vaelg(h ? h.i : -1); };
  el.addEventListener("pointerup", op); el.addEventListener("pointercancel", op); el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("wheel", (e) => { e.preventDefault(); V.afst = max(str() * 0.05, min(str() * 20, V.afst * (e.deltaY > 0 ? 1.1 : 0.91))); tegn(); }, { passive: false });
  el.addEventListener("keydown", (e) => { const d = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key]; if (d) { V.yaw += d[0]; V.pit = max(-1.55, min(1.55, V.pit + d[1])); } else if (e.key === "+" || e.key === "-") V.afst *= e.key === "+" ? 0.9 : 1.1; else if (e.key === "Escape") vaelg(-1); else return; e.preventDefault(); tegn(); });
  function vaelg(i, stille = false) { V.valgt = i; udseende(); hjaelp(); if (!stille) cb.valgt?.(i); }
  pas();
  return { V, saet, fit, syn, vaelg, stop, placer, tegn, udseende,
    holo(on) { V.holo = on; udseende(); gulv(); tegn(); }, roentgen(on) { V.roentgen = on; udseende(); }, tid(t) { V.t = t; placer(); }, spil(til, slut, kald) { const f0 = V.t; koer(max(900, abs(til - f0) * 5200), (f) => { V.t = f0 + (til - f0) * f; placer(); kald?.(V.t); }, slut, "skil"); },
    skjul(S) { V.skjult = new Set(S); udseende(); hjaelp(); }, farve(F2) { V.farver = F2; udseende(); }, flytning(m) { V.manuel = m; placer(); hjaelp(); }, akse(a) { V.flytAkse = a; }, maal(m) { V.maal = m; V.punkter = []; hjaelp(); }, etiketter(on) { V.etiketter = on; hjaelp(); }, koer(on) { V.koer = on; if (!on) V.vinkel = 0; placer(); },
    snit(akse, f) { if (!akse || !V.s) plan.constant = 1e9; else { const j = "xyz".indexOf(akse), n = [0, 0, 0]; n[j] = akse === "y" ? 1 : -1; plan.normal.set(...n); const p = V.s.lo[j] + (V.s.hi[j] - V.s.lo[j]) * f; plan.constant = akse === "y" ? -p : p; } tegn(); },
    billede() { r.render(sc, cam); return el.toDataURL("image/png"); } };
}
