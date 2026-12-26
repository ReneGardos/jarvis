// Omgivelserne som 3D: jorden (græs, mark, luftfoto …), grunden som udskåret model, ting man selv sætter ind, og tegningens udtryk
// (virkelig, arkitektmodel i hvidt, eller streg og akvarel). Mål i mm: x = øst, y = op, z = syd.
import { TING, fotoTilTegning, grundOf, iFlade, iHus, omgOf, tegningTilFoto, traerIFoto } from "./omgivelser.js";
import { fotoMatrix } from "./luft-model.js";
import { hentFoto } from "./luft-foto.js";
import { hentNaboer, naboForm, naboerITegning } from "./nabohuse.js";
import { grass, loev, painted, paving, tree } from "./cad-3d-parts.js";

const JORD = -150, TYK = 1100, rnd = (n) => { const x = Math.sin(n * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };
const froeAf = (id) => [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);

/** Jordens materiale. */
export function jordMat(THREE, slags, mark = "") {
  if (slags === "mark") return painted(THREE, "mark", 0xb59a55, `float w = fwidth(p.x) + fwidth(p.y), n = 1.0 - smoothstep(30.0, 160.0, w), a = rl(p / 6000.0), s = rl(vec2(p.x / 26.0, p.y / 90.0)), r = 0.5 + 0.5 * sin(p.x / 125.0 * 3.14159);
  c *= 0.78 + 0.34 * a; c *= 1.0 + ((s - 0.5) * 0.6 + (r - 0.5) * 0.3) * n; c = mix(c, c * vec3(0.78, 1.0, 0.62), smoothstep(0.45, 0.8, rl(p / 9000.0 + 4.0)) * 0.6); gH = (s * 60.0 + r * 40.0) * n;`, { roughness: 1, envMapIntensity: 0.3 });
  if (slags === "sand") return painted(THREE, "sand", 0xd9c49a, `float w = fwidth(p.x) + fwidth(p.y), n = 1.0 - smoothstep(20.0, 120.0, w), b = rl(p / vec2(900.0, 160.0) + rl(p / 1500.0) * 2.0); c *= 0.9 + 0.16 * rl(p / 4200.0) + 0.1 * (rl(p / 9.0) - 0.5) * n; gH = (b * 34.0 + rl(p / 14.0) * 3.0) * n + rl(p / 2600.0) * 160.0;`, { roughness: 1, envMapIntensity: 0.35 });
  if (slags === "sne") return painted(THREE, "sne", 0xeef2f7, `float w = fwidth(p.x) + fwidth(p.y); gH = rl(p / 2200.0) * 220.0 + rl(p / 500.0) * 40.0 + rl(p / 30.0) * 5.0 * (1.0 - smoothstep(20.0, 90.0, w)); c *= 0.97 + 0.04 * rl(p / 1800.0);`, { roughness: 0.75, envMapIntensity: 0.4 });
  if (slags === "fliser") return paving(THREE, 0xa9a6a0);
  return grass(THREE, mark);
}
const jordlag = (THREE) => painted(THREE, "jordlag", 0x6b4f38, `float a = rl(vec2((p.x + p.y) / 900.0, vWP.y / 120.0)), s = rl(vec2((p.x + p.y) / 60.0, vWP.y / 50.0)); c *= 0.7 + 0.5 * a; c = mix(c, vec3(0.30, 0.25, 0.17), step(0.78, s) * 0.5); c = mix(c, vec3(0.10, 0.075, 0.045), smoothstep(-330.0, -230.0, vWP.y)); gH = s * 30.0;`, { roughness: 1 });

// ---------------- Udtryk ----------------
/** Papirets farve bag en arkitektmodel eller en stregtegning (lineær, før farvekurven). */
export const papir = (THREE, stil) => new THREE.Color(stil === "streg" ? 0xfaf7f0 : 0xe9e6e0).multiplyScalar(stil === "streg" ? 2.6 : 1.25);
const FARVE = {
  model: "float sL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = vec3(0.80, 0.785, 0.755) * (0.80 + 0.26 * smoothstep(0.0, 0.45, sL));",
  streg: "float sL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(vec3(0.93, 0.915, 0.88), mix(vec3(sL), diffuseColor.rgb, 1.15) * 1.7 + 0.05, 0.52);",
};
function medStil(mt, stil) {
  if (!mt || !FARVE[stil] || mt.userData.stil || !(mt.isMeshStandardMaterial)) return;
  const foer = mt.onBeforeCompile, k = mt.customProgramCacheKey.call(mt); mt.userData.stil = stil;
  mt.onBeforeCompile = (sh, r) => { foer?.call(mt, sh, r); sh.fragmentShader = sh.fragmentShader.replace("#include <alphamap_fragment>", `#include <alphamap_fragment>\n{ ${FARVE[stil]} }`); };
  mt.customProgramCacheKey = () => k + "|" + stil; if (!mt.transparent) { mt.metalness = 0; mt.roughness = Math.max(mt.roughness, 0.85); } mt.needsUpdate = true;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], kryds = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], prik = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Trekanter med normal, samlet pr. plan, så opslag går hurtigt. */
function planer(pos, idx = null, ind = { T: [], P: new Map() }) {
  const n = idx ? idx.length : pos.length / 3, P = (i) => { const k = (idx ? idx[i] : i) * 3; return [pos[k], pos[k + 1], pos[k + 2]]; };
  for (let i = 0; i + 2 < n; i += 3) { const v = [P(i), P(i + 1), P(i + 2)], c = kryds(sub(v[1], v[0]), sub(v[2], v[0])), L = Math.hypot(...c); if (L < 1) continue; const N = c.map((x) => x / L), t = { v, N, D: prik(N, v[0]) }; ind.T.push(t); const k = planNr(N, t.D); if (!ind.P.has(k)) ind.P.set(k, []); ind.P.get(k).push(t); }
  return ind;
}
const planNr = (N, D) => { const s = Math.sign(Math.abs(N[0]) > 0.01 ? N[0] : Math.abs(N[1]) > 0.01 ? N[1] : N[2]); return N.map((x) => Math.round(x * s * 50)).join() + "|" + Math.round((D * s) / 10); };
/**
 * De kanter, øjet ser: hjørner og omrids, men ikke sømme midt på en plan flade (vægge er bygget af felter om vinduerne).
 * alle = planerne for alle de dele, der hører sammen (væg og gavl). Returnerer [ax, ay, az, bx, by, bz, …].
 */
export function synligeKanter(pos, idx = null, alle = null) {
  const egne = planer(pos, idx), A = alle || egne, E = new Map(), key = (p) => p.map((v) => Math.round(v)).join(",");
  for (const { v, N } of egne.T) for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], ka = key(a), kb = key(b), q = ka < kb ? ka + "|" + kb : kb + "|" + ka; if (!E.has(q)) E.set(q, { a, b, f: [] }); E.get(q).f.push([N, v[(k + 2) % 3]]); }
  const daekket = (p, N) => { const D = prik(N, p), kand = [-1, 0, 1].flatMap((d) => A.P.get(planNr(N, D + d * 10)) || []); return kand.some((t) => { if (Math.abs(prik(t.N, p) - t.D) > 12) return false; let s = 0; for (let k = 0; k < 3; k++) { const q = prik(kryds(sub(t.v[(k + 1) % 3], t.v[k]), sub(p, t.v[k])), t.N); if (Math.abs(q) < 1e-6) continue; if (s && Math.sign(q) !== s) return false; s = Math.sign(q); } return true; }); };
  const ud = [];
  for (const { a, b, f } of E.values()) {
    if (f.length > 1 && f.every(([N]) => Math.abs(prik(N, f[0][0])) > 0.88)) continue;
    const d = sub(b, a), L = Math.hypot(...d); if (L < 1) continue; const u = d.map((x) => x / L), n = L < 400 ? 1 : Math.min(40, Math.ceil(L / 220)), paa = (t) => a.map((v, i) => v + d[i] * t);
    const uden = f.map(([N, c]) => { const o = kryds(N, u); return [N, prik(o, sub(c, a)) > 0 ? o.map((x) => -x) : o]; });
    let fra = null; for (let i = 0; i <= n; i++) { const p = i < n ? paa((i + 0.513) / n) : null, syn = p && !uden.some(([N, o]) => daekket(p.map((v, k) => v + o[k] * 14), N)); if (syn && fra == null) fra = i; if (!syn && fra != null) { ud.push(...paa(fra / n), ...paa(i / n)); fra = null; } }
  }
  return ud;
}
/** Kanter som blyant: to streger, der går lidt forbi hjørnet og ryster en anelse. */
function blyant(THREE, geo, froe, skala = 1, alle = null) {
  const K = synligeKanter(geo.attributes.position.array, geo.index?.array, alle), P = new THREE.Float32BufferAttribute(K, 3), ud = [], a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i + 1 < P.count; i += 2) { a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); const L = d.copy(b).sub(a).length(); if (L < 1) continue; d.divideScalar(L); const o = Math.min(90, L * 0.05) * skala;
    for (let k = 0; k < (L > 700 ? 2 : 1); k++) { const j = (q) => (rnd(froe + i * 3 + k * 17 + q) - 0.5) * Math.min(16, L * 0.012) * (k + 0.4), o1 = o * (0.3 + rnd(froe + i + k)), o2 = o * (0.3 + rnd(froe + i * 2 + k + 5)); ud.push(a.x - d.x * o1 + j(1), a.y - d.y * o1 + j(2), a.z - d.z * o1 + j(3), b.x + d.x * o2 + j(4), b.y + d.y * o2 + j(5), b.z + d.z * o2 + j(6)); } }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(ud, 3)); return g;
}
/** Giv et objekt (og alt i det) tegningens udtryk. Kan kaldes igen på nye dele. */
export function giStil(THREE, rod, stil, clips = []) {
  if (stil === "virkelig") return; const L = []; rod.traverse((o) => L.push(o)); let n = 0;
  const vaeg = { T: [], P: new Map() }; for (const o of L) if (o.isMesh && o.userData.vaeg) planer(o.geometry.attributes.position.array, o.geometry.index?.array, vaeg);   // væg og gavl er ét
  for (const o of L) {
    if (!o.isMesh || o.userData.udenStil) continue; for (const mt of [].concat(o.material)) medStil(mt, stil);
    if (o.userData.stregKlar || o.isInstancedMesh || o.userData.udenStreg || !o.geometry?.attributes?.position || o.geometry.attributes.position.count > 6000 || o.material?.alphaTest > 0 || o.material?.isMeshBasicMaterial || o.material?.isShaderMaterial || o.material?.isShadowMaterial) continue;
    o.userData.stregKlar = true; const s = Math.max(o.scale.x, 1), g = stil === "streg" ? blyant(THREE, o.geometry, ++n * 7, 1 / s, o.userData.vaeg ? vaeg : null) : new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(synligeKanter(o.geometry.attributes.position.array, o.geometry.index?.array, o.userData.vaeg ? vaeg : null), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: stil === "streg" ? 0x20242b : 0x6d6a65, transparent: true, opacity: stil === "streg" ? 0.82 : 0.28, clippingPlanes: clips })); l.raycast = () => {}; l.userData.deco = true; o.add(l);
  }
}

// ---------------- Ting ----------------
/** Saml de dele, der har samme materiale, til ét objekt: et træ med ti grene bliver to tegninger i stedet for elleve. */
function samlet(THREE, g) {
  const hold = new Map(); for (const o of g.children) { if (!hold.has(o.material)) hold.set(o.material, []); hold.get(o.material).push(o); }
  for (const [mt, L] of hold) { if (L.length < 2) continue; const P = [], N = [], p = new THREE.Vector3(); for (const o of L) { o.updateMatrix(); const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, A = q.attributes.position, B = q.attributes.normal; for (let i = 0; i < A.count; i++) { p.fromBufferAttribute(A, i).applyMatrix4(o.matrix); P.push(p.x, p.y, p.z); p.fromBufferAttribute(B, i).applyQuaternion(o.quaternion); N.push(p.x, p.y, p.z); } g.remove(o); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); const o = new THREE.Mesh(geo, mt); o.userData.udenStreg = true; g.add(o); }
  return g;
}
function bygger(THREE) {
  const M = new Map(), traer = new Map(), mm = (hex, o = {}) => { const k = hex + JSON.stringify(o); if (!M.has(k)) M.set(k, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8, ...o })); return M.get(k); };
  const faelles = (k, f) => { if (!M.has(k)) M.set(k, f()); return M.get(k); };
  const box = (g, w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); g.add(o); return o; }, cyl = (g, r1, r2, h, x, y, z, m, n = 16) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, h, n), m); o.position.set(x, y + h / 2, z); g.add(o); return o; };
  const prisme = (g, pts, dyb, m) => { const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))), geo = new THREE.ExtrudeGeometry(s, { depth: dyb, bevelEnabled: false }); geo.translate(0, 0, -dyb / 2); const o = new THREE.Mesh(geo, m); g.add(o); return o; };
  const tegl = (hex) => faelles("tegl" + hex, () => painted(THREE, "nabotegl" + hex, hex, `vec2 q = vec2(vWP.x + vWP.z, vWP.y); float w = fwidth(q.x) + fwidth(q.y), n = 1.0 - smoothstep(16.0, 60.0, w), r = floor(q.y / 66.0), x = q.x + mod(r, 2.0) * 120.0, m = max(step(mod(x, 240.0), 12.0), step(mod(q.y, 66.0), 12.0));
  c *= 0.9 + 0.16 * rl(q / 1300.0); c = mix(c, mix(c * (0.75 + 0.45 * h2(vec2(r, floor(x / 240.0)))), vec3(0.55, 0.53, 0.49), m * 0.8), n); gH = -8.0 * m * n;`, { roughness: 0.95 }));
  const pande = (hex) => faelles("pande" + hex, () => painted(THREE, "nabotag" + hex, hex, `float v = vWP.y / 0.58, w = fwidth(v), n = 1.0 - smoothstep(60.0, 240.0, w), f = fract(v / 340.0); c *= mix(0.9, (0.55 + 0.5 * smoothstep(0.0, 0.14, f)) * (0.86 + 0.26 * rl(vec2(vWP.x + vWP.z, v) / 160.0)), n); gH = 22.0 * (1.0 - f) * n;`, { roughness: 0.88, side: THREE.DoubleSide }));
  /** Træer genbruger formen: fem slags, skaleret og drejet. */
  const kopi = (k, lav) => { if (!traer.has(k)) traer.set(k, lav()); const a = traer.get(k), g = new THREE.Group(); for (const o of a.children) { const c = o.isInstancedMesh ? Object.assign(new THREE.InstancedMesh(o.geometry, o.material, o.count), { instanceMatrix: o.instanceMatrix, instanceColor: o.instanceColor }) : new THREE.Mesh(o.geometry, o.material); c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale); c.userData.udenStreg = !!o.userData.udenStreg; g.add(c); } return g; };
  const naal = (f) => { const g = new THREE.Group(), h = 9500, m = faelles("naal", () => painted(THREE, "naal", 0x2c4a2c, `vec2 q = vec2(vWP.x + vWP.z, vWP.y); float a = rl(q / 60.0), f = 1.0 - smoothstep(60.0, 260.0, fwidth(q.x) + fwidth(q.y)); c *= 0.6 + 0.8 * mix(0.5, a, f); gH = a * 90.0 * f;`, { roughness: 1, envMapIntensity: 0.3 })); cyl(g, 150, 60, h * 0.5, 0, 0, 0, faelles("bark2", () => mm(0x5b4636, { roughness: 1 })), 8);
    for (let i = 0; i < 9; i++) { const t = i / 8, r = h * (0.21 * (1 - t) + 0.02), geo = new THREE.ConeGeometry(r, h * 0.20, 22, 1, true), P = geo.attributes.position; for (let k = 0; k < P.count; k++) if (P.getY(k) < 0) { const q = 0.78 + 0.34 * rnd(f * 31 + i * 50 + (k % 22)); P.setX(k, P.getX(k) * q); P.setZ(k, P.getZ(k) * q); P.setY(k, P.getY(k) - 220 * rnd(k + i)); } geo.computeVertexNormals(); const o = new THREE.Mesh(geo, m); m.side = THREE.DoubleSide; o.position.y = h * (0.16 + 0.76 * t); o.rotation.y = i * 1.7; g.add(o); } return g; };
  const byg = (t) => {
    const T = TING[t.t], f = froeAf(t.id), g = new THREE.Group(), w = t.w || T.w || 1000, d = t.d || T.d || 1000, hvid = mm(0xf1efe9), moerk = mm(0x2b2f35, { roughness: 0.5 }), rude = mm(0x33424d, { roughness: 0.08, metalness: 0.5 });
    switch (t.t) {
      case "trae": g.add(kopi("t" + (f % 4), () => samlet(THREE, tree(THREE, 7200, (f % 4) * 1.7 + 1)))); break;
      case "naal": g.add(kopi("n" + (f % 3), () => naal(f % 3))); break;
      case "busk": g.add(kopi("b" + (f % 3), () => { const q = new THREE.Group(), R = 780; q.add(loev(THREE, [[0, R * 0.75, 0, R], [R * 0.6, R * 0.5, R * 0.3, R * 0.7], [-R * 0.5, R * 0.55, -R * 0.4, R * 0.75]], { pr: 60, str: 0.6, farve: [0x6f8f4a, 0x57753f, 0x8a9a5c][f % 3], seed: (f % 3) + 40 })); return q; })); break;
      case "haek": { const n = Math.max(1, Math.round(w / 520)), K = []; for (let i = 0; i <= n; i++) for (const h of [380, 860, 1280]) K.push([-w / 2 + (w * i) / n + (rnd(i + h) - 0.5) * 120, h + (rnd(i * 3 + h) - 0.5) * 110, (rnd(i * 5 + h) - 0.5) * 120, 400]); g.add(loev(THREE, K, { pr: 13, str: 0.95, farve: 0x628044, seed: f + 3 })); box(g, w + 200, 1330, 420, 0, 0, 0, mm(0x3a4d2a, { roughness: 1 })).userData.udenStreg = true; break; }
      case "hegn": { const m = faelles("hegn", () => mm(0x8a6b4a, { roughness: 0.85 })); for (const y of [350, 850]) box(g, w, 90, 30, 0, y, 0, m); for (let x = -w / 2 + 50; x <= w / 2; x += 150) box(g, 95, 1150, 22, x, 60, 26, m); for (let x = -w / 2; x <= w / 2 + 1; x += w / 3) box(g, 90, 1250, 90, x, 0, -40, m); break; }
      case "sti": box(g, w, 40, d, 0, -25, 0, faelles("sti", () => paving(THREE, 0xc9c1b0))); break;
      case "vej": { const a = faelles("asfalt", () => painted(THREE, "asfalt", 0x4a4c50, `float w = fwidth(p.x) + fwidth(p.y), n = 1.0 - smoothstep(8.0, 50.0, w); c *= 0.86 + 0.2 * rl(p / 2600.0) + 0.3 * (rl(p / 9.0) - 0.5) * n; gH = rl(p / 9.0) * 3.0 * n;`, { roughness: 0.95 })), k = mm(0xa8a6a1, { roughness: 0.9 }); box(g, w, 30, d, 0, -22, 0, a); for (const s of [-1, 1]) { box(g, w, 110, 160, 0, -22, s * (d / 2 + 80), k); box(g, w, 100, 1500, 0, -22, s * (d / 2 + 910), faelles("fortov", () => paving(THREE, 0xb3b0a9))); } if (d >= 5000) for (let x = -w / 2 + 1500; x < w / 2; x += 6000) { const o = box(g, 3000, 3, 110, x, 9, 0, hvid); o.userData.udenStreg = true; } break; }
      case "soe": case "hav": { const v = faelles("vand", () => painted(THREE, "vand", 0x1f4a58, `float w = fwidth(p.x) + fwidth(p.y); gH = (rl(p / vec2(700.0, 260.0)) * 34.0 + rl(p / vec2(210.0, 120.0) + 9.0) * 12.0) * (1.0 - smoothstep(60.0, 420.0, w)); c *= 0.85 + 0.3 * rl(p / 9000.0);`, { roughness: 0.07, metalness: 0.25, envMapIntensity: 1.3 }));
        const geo = t.t === "hav" ? new THREE.PlaneGeometry(w, d, 60, 1) : new THREE.CircleGeometry(1, 72), P = geo.attributes.position; if (t.t === "soe") { for (let i = 1; i < P.count; i++) { const a = Math.atan2(P.getY(i), P.getX(i)), q = 1 + 0.10 * Math.sin(a * 3 + f) + 0.06 * Math.sin(a * 5 + f * 2); P.setX(i, (P.getX(i) * q * w) / 2); P.setY(i, (P.getY(i) * q * d) / 2); } } else for (let i = 0; i < P.count; i++) if (P.getY(i) < 0) P.setY(i, P.getY(i) + 1600 * Math.sin(P.getX(i) / 9000) + 700 * Math.sin(P.getX(i) / 3100));
        geo.rotateX(-Math.PI / 2); const o = new THREE.Mesh(geo, v); o.position.y = t.t === "hav" ? 9 : 12; o.userData.flad = true; g.add(o);
        if (t.t === "soe") { const b = new THREE.Mesh(geo.clone(), faelles("bred", () => jordMat(THREE, "sand"))); b.scale.set(1 + 900 / w, 1, 1 + 900 / d); b.position.y = 6; b.userData.flad = true; g.add(b); } break; }
      case "nabo": { const fc = [0xb06a50, 0xe9e4d8, 0xcaa06f, 0xf3f1ec, 0x8f5a48][f % 5], tag = [0x3f444b, 0x8a4b38, 0x5b5f66][f % 3], H = 2700, br = d / 2 + 500, rk = br * 0.72, mur = tegl(fc), T2 = pande(tag); box(g, w, H, d, 0, 0, 0, mur);
        { const gv = prisme(g, [[-d / 2, H], [d / 2, H], [0, H + (d / 2) * 0.72]], w, mur); gv.rotation.y = Math.PI / 2; } for (const s of [-1, 1]) { const L = Math.hypot(br, rk), o = new THREE.Mesh(new THREE.BoxGeometry(w + 900, 180, L), T2); o.position.set(0, H + rk / 2 - 180, s * (br / 2)); o.rotation.x = s * Math.atan2(rk, br); g.add(o); } box(g, 700, 1500, 700, w * 0.22, H + rk - 900, 0, mur);
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = -w / 2 + (w * (i + 0.5)) / 4, dr = s > 0 && i === 1; box(g, dr ? 1060 : 1460, dr ? 2160 : 1260, 60, x, dr ? 0 : 850, s * (d / 2 + 5), hvid); box(g, dr ? 900 : 1300, dr ? 2060 : 1100, 40, x, dr ? 20 : 930, s * (d / 2 + 30), dr ? moerk : rude); } g.userData.skygge = true; break; }
      case "blok": { const et = t.h || 4, eh = 3100, H = et * eh + 500, fc = [0x9c5b48, 0xd8cdb8, 0xb7a58c, 0xc7c9c8, 0x7f4f42][f % 5], mur = tegl(fc); box(g, w, H, d, 0, 0, 0, mur); box(g, w + 300, 260, d + 300, 0, H, 0, mm(0xded9ce)); box(g, w - 1200, 1500, d - 2600, 0, H + 260, 0, mm(0x4b4f56));
        const n = Math.floor(w / 2300), I = [new THREE.InstancedMesh(new THREE.BoxGeometry(1320, 1820, 60), hvid, n * et * 2), new THREE.InstancedMesh(new THREE.BoxGeometry(1160, 1660, 60), rude, n * et * 2)], X = new THREE.Matrix4(); let k = 0; for (const s of [-1, 1]) for (let e = 0; e < et; e++) for (let i = 0; i < n; i++, k++) { const x = -w / 2 + (w * (i + 0.5)) / n, y = 700 + e * eh + 1000; I[0].setMatrixAt(k, X.makeTranslation(x, y, s * (d / 2 + 5))); I[1].setMatrixAt(k, X.makeTranslation(x, y, s * (d / 2 + 22))); } I.forEach((o) => { o.frustumCulled = false; g.add(o); }); g.userData.skygge = true; break; }
      case "bil": { const c = mm([0x9aa3ab, 0x1f2a36, 0xf0f0ee, 0x7d1f1c, 0x2f4d69][f % 5], { roughness: 0.25, metalness: 0.45, envMapIntensity: 1 }); prisme(g, [[-2200, 330], [2150, 330], [2200, 640], [2080, 800], [1150, 900], [-2000, 940], [-2230, 720]], 1760, c); prisme(g, [[1080, 890], [420, 1400], [-1150, 1430], [-1900, 930]], 1500, rude); prisme(g, [[380, 1385], [-1120, 1415], [-1090, 1450], [330, 1425]], 1440, c); for (const x of [-1350, 1380]) for (const s of [-1, 1]) { const o = cyl(g, 325, 325, 220, x, 215, s * 800, mm(0x17181a, { roughness: 0.9 }), 24); o.rotation.x = Math.PI / 2; const q = cyl(g, 190, 190, 226, x, 212, s * 802, mm(0xb4b8bc, { roughness: 0.3, metalness: 0.7 }), 12); q.rotation.x = Math.PI / 2; } for (const s of [-1, 1]) { box(g, 40, 130, 380, 2170, 620, s * 620, mm(0xfff7e0, { emissive: 0x443f30 })); box(g, 40, 130, 380, -2200, 680, s * 620, mm(0x8f1f1a)); } break; }
      case "person": { const toej = mm([0x3f5a70, 0x8c4a3a, 0x2f3238, 0xcfc8ba, 0x55684c][f % 5], { roughness: 0.95 }), buks = mm([0x23262b, 0x3a4353, 0x6b6256][f % 3], { roughness: 0.95 }), hud = mm([0xd9ab88, 0xb98562, 0x7c5238][f % 3], { roughness: 0.7 }); const kap = (r, L, x, y, z, m, rx = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, L, 6, 14), m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); g.add(o); return o; }; for (const s of [-1, 1]) { kap(72, 640, s * 88, 440, s * 70, buks, s * -0.16); kap(48, 480, s * 235, 1130, s * -50, toej, s * 0.2, s * 0.1); box(g, 90, 70, 240, s * 88, 0, s * 130 + 30, moerk); } kap(155, 360, 0, 1160, 0, toej).scale.z = 0.72; kap(50, 60, 0, 1470, 0, hud); const h = new THREE.Mesh(new THREE.SphereGeometry(108, 20, 16), hud); h.position.y = 1630; h.scale.set(0.86, 1.12, 0.98); g.add(h); const hr = new THREE.Mesh(new THREE.SphereGeometry(114, 20, 12, 0, 6.3, 0, 1.7), mm([0x2a1d14, 0x6b4a2c, 0xb08a55][f % 3], { roughness: 1 })); hr.position.set(0, 1648, -10); hr.scale.set(0.9, 1.08, 1); g.add(hr); g.traverse((o) => (o.userData.udenStreg = true)); break; }
      case "baenk": { const m = mm(0xa67c52, { roughness: 0.75 }); for (let i = 0; i < 4; i++) box(g, w, 35, 95, 0, 430, -140 + i * 110, m); for (let i = 0; i < 3; i++) box(g, w, 95, 30, 0, 560 + i * 125, -230 - i * 14, m); for (const s of [-1, 1]) { box(g, 50, 430, 440, s * (w / 2 - 180), 0, 10, moerk); box(g, 50, 500, 40, s * (w / 2 - 180), 430, -255, moerk); } break; }
      case "lampe": cyl(g, 70, 45, 4200, 0, 0, 0, moerk, 12); cyl(g, 190, 60, 260, 0, 4200, 0, moerk, 20); cyl(g, 170, 170, 40, 0, 4170, 0, mm(0xfff0c8, { emissive: 0xb08a40 }), 20); break;
      case "sten": { const geo = new THREE.IcosahedronGeometry(480, 3), P = geo.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), q = 1 + 0.16 * Math.sin(x / 170 + f) * Math.cos(z / 140) + 0.10 * Math.sin(y / 90 + f * 2 + x / 120); P.setXYZ(i, x * q * 1.25, y * q * 0.72, z * q); } geo.computeVertexNormals(); const o = new THREE.Mesh(geo, faelles("sten", () => painted(THREE, "sten", 0x8b8a86, `vec2 q = vec2(vWP.x + vWP.z * 0.7, vWP.y + vWP.z * 0.4); float a = rl(q / 45.0); c *= 0.7 + 0.35 * rl(q / 190.0) + 0.3 * a; gH = a * 12.0;`, { roughness: 0.95 }))); o.position.y = 180; o.userData.udenStreg = true; g.add(o); break; }
    }
    const skygge = g.userData.skygge; g.traverse((o) => { if (!o.isMesh) return; o.castShadow = !T.flad; o.receiveShadow = true; if (!skygge) o.userData.deco = true; }); g.userData.deco = true;
    return g;
  };
  return Object.assign(byg, { tegl, pande });
}

/** Stil tingen på plads. */
const stil1 = (o, t) => { const T = TING[t.t]; o.position.set(t.x, T.flad ? JORD + (t.t === "sti" ? 6 : t.t === "vej" ? 3 : 0) : JORD, -t.y); o.rotation.y = ((t.r || 0) * Math.PI) / 180; const s = t.s || 1; o.scale.set(s, T.flad ? 1 : s, s); };
const formAf = (t) => [t.t, t.w || 0, t.d || 0, t.h || 0, ["trae", "naal", "busk"].includes(t.t) ? "" : froeAf(t.id)].join("|");

const billeder = new Map();
const hentBillede = (url) => { if (!billeder.has(url)) billeder.set(url, new Promise((ok, nej) => { const i = new Image(); i.onload = () => ok(i); i.onerror = nej; i.src = url; })); return billeder.get(url); };
/** Hvilke fotos skal bruges? Det skarpe om grunden og et større rundt om (serveren giver højst 120 m til hver side). */
export function fotosAf(m) { const f = m.site?.frame, s = m.site?.foto; if (!f?.cx) return []; const naer = s?.x ? s : { x: Math.round(f.cx * 10) / 10, y: Math.round(f.cy * 10) / 10, r: 40 }; return naer.r >= 100 ? [naer] : [{ x: naer.x, y: naer.y, r: 120 }, naer]; }

/**
 * Byg omgivelserne ind i scenen.
 * v: { THREE, scene, m, clips, b (husets ramme), render(), signal, status(tekst) } → { ground, ting (id → objekt), sync(m), objs, stil, papir }
 */
export function bygOmgivelser(v) {
  const { THREE, scene, m, clips } = v, O = omgOf(m), P = grundOf(m), lav = bygger(THREE), objs = [], ting = new Map(), flad = O.grund || O.stil !== "virkelig", cx = (v.b.minX + v.b.maxX) / 2, cz = -(v.b.minY + v.b.maxY) / 2;
  const jord = (o) => { o.userData.jord = true; return ind(o); }, ind = (o) => { giStil(THREE, o, O.stil, clips); scene.add(o); objs.push(o); return o; };
  const under = O.v === "frit" ? O.under : "graes", top = jordMat(THREE, under, v.mark);
  const form = new THREE.Shape(P.map(([x, y]) => new THREE.Vector2(x, y)));
  // Jorden: den store flade, eller papir med skygge under en udskåret grund
  let ground;
  if (O.grund) {
    ground = new THREE.Mesh(new THREE.CircleGeometry(400000, 48), new THREE.ShadowMaterial({ opacity: 0.32, fog: false })); ground.position.set(cx, JORD - 10 - TYK, cz);
    const geo = new THREE.ExtrudeGeometry(form, { depth: TYK, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); const klods = new THREE.Mesh(geo, O.stil === "virkelig" ? jordlag(THREE) : new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 1 })); klods.position.y = JORD - 10 - TYK; klods.castShadow = klods.receiveShadow = true; klods.userData.deco = true; jord(klods);
    const pl = new THREE.Mesh(new THREE.ShapeGeometry(form).rotateX(-Math.PI / 2), top); pl.position.y = JORD - 7; pl.receiveShadow = true; pl.userData.deco = pl.userData.udenStreg = true; jord(pl);
  } else {
    ground = new THREE.Mesh(new THREE.CircleGeometry(flad ? 90000 : 410000, 72), flad ? new THREE.ShadowMaterial({ opacity: 0.32, fog: false }) : top); ground.position.set(cx, JORD - 10, cz);
    if (flad) {   // arkitektens papir: jorden toner ud i en blød kant
      const mt = top; mt.transparent = true; const foer = mt.onBeforeCompile, k = mt.customProgramCacheKey.call(mt); mt.onBeforeCompile = (sh) => { foer?.call(mt, sh); sh.uniforms.uM = { value: new THREE.Vector2(cx, cz) }; sh.fragmentShader = "uniform vec2 uM;\n" + sh.fragmentShader.replace("#include <alphatest_fragment>", "{ float q = length(vWP.xz - uM) + (rl(vWP.xz / 2600.0) - 0.5) * 9000.0; diffuseColor.a *= 1.0 - smoothstep(24000.0, 52000.0, q); }\n#include <alphatest_fragment>"); }; mt.customProgramCacheKey = () => k + "|blød";
      const pl = new THREE.Mesh(new THREE.CircleGeometry(62000, 64), mt); pl.rotation.x = -Math.PI / 2; pl.position.set(cx, JORD - 7, cz); pl.receiveShadow = true; pl.userData.deco = pl.userData.udenStreg = true; jord(pl);
    }
  }
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = ground.userData.udenStreg = true; scene.add(ground);
  /** Nabohusene: kortets omrids, skønnet højde og tag, og tagfarven målt på luftfotoet. Vægge og tage samles til få tegnekald. */
  const byggHuse = (N, farveAf) => {
    const FC = [0xa9654c, 0xb8785c, 0xe6e0d3, 0xd9cdb6, 0x9c5844, 0xf0ede6, 0xc9a67c], G = new Map(), vin = [], doer = [], X = new THREE.Matrix4(), Q = new THREE.Quaternion(), op = new THREE.Vector3(0, 1, 0), en = new THREE.Vector3(1, 1, 1);
    const laeg = (k, tri, F) => { if (!G.has(k)) G.set(k, []); const P = G.get(k), co = Math.cos(F.a), si = Math.sin(F.a); for (let i = 0; i < tri.length; i += 3) P.push(F.c[0] + tri[i] * co - tri[i + 1] * si, JORD + tri[i + 2], -(F.c[1] + tri[i] * si + tri[i + 1] * co)); };
    for (const n of N) { let F; try { F = naboForm(n); } catch { continue; } const f = froeAf(n.id), tag = farveAf(n) ?? [0x4b5057, 0x8a4b38, 0x5b5f66][f % 3]; laeg(`v${F.lille ? 0x7d6a55 : FC[f % FC.length]}`, F.vaeg, F); laeg(`t${tag}`, F.tag, F);
      for (const w of F.vinduer) { const co = Math.cos(F.a), si = Math.sin(F.a); (w.doer ? doer : vin).push({ x: F.c[0] + w.x * co - w.y * si, y: JORD + w.z, z: -(F.c[1] + w.x * si + w.y * co), a: F.a + w.a, w: w.w, h: w.h }); } }
    const g = new THREE.Group(); g.userData.deco = true; g.userData.naboer = N.length;
    for (const [k, P] of G) { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); geo.computeVertexNormals(); const o = new THREE.Mesh(geo, k[0] === "v" ? lav.tegl(+k.slice(1)) : lav.pande(+k.slice(1))); o.castShadow = o.receiveShadow = true; g.add(o); }   // tæller med i soltimer: naboen kaster rigtig skygge
    const saml = (L, lw, lh, ld, mt) => { if (!L.length) return; const I = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mt, L.length); L.forEach((q, i) => I.setMatrixAt(i, X.compose(new THREE.Vector3(q.x, q.y, q.z), Q.setFromAxisAngle(op, q.a), en.clone().set(q.w + lw, q.h + lh, ld)))); I.frustumCulled = false; I.receiveShadow = true; I.userData.deco = true; g.add(I); };
    const hvid = new THREE.MeshStandardMaterial({ color: 0xf1efe9, roughness: 0.8 }), rude = new THREE.MeshStandardMaterial({ color: 0x33424d, roughness: 0.08, metalness: 0.5 }), moerk = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.5 }); saml([...vin, ...doer], 160, 160, 40, hvid); saml(vin, 0, 0, 70, rude); saml(doer, 0, 0, 70, moerk);
    g.traverse((o) => { if (o.material) o.material.fog = false; }); return g;
  };
  let naboRinge = [];
  // Luftfotoet på jorden
  const foto = async () => {
    const F = fotosAf(m), n0 = F.at(-1); let antal = 0; const naer = (x, y) => { const q = tegningTilFoto(fotoMatrix(m.site.frame, [n0.x - n0.r, n0.y - n0.r, n0.x + n0.r, n0.y + n0.r], 1), x, y); return q[0] > 0 && q[0] < 1 && q[1] > 0 && q[1] < 1; }; if (!F.length) return v.status?.("mangler"); v.status?.("henter"); let ok = 0;
    // Nabohusene hentes samtidig med fotoet, så træer ikke bliver sat oven i et hus
    const vilHuse = O.naboer && !O.grund, huse = vilHuse ? (v.nabo?.("henter"), hentNaboer(n0.x, n0.y, 125).catch(() => null).then((L) => (L ? naboerITegning(m, L) : null))) : null, prover = [];
    if (huse) { const N = await Promise.race([huse, new Promise((r) => setTimeout(() => r(null), 5000))]); if (v.signal.aborted) return; naboRinge = (N || []).map((n) => n.ring); }
    for (const [i, f] of F.entries()) {
      const a = await hentFoto(f); if (v.signal.aborted) return; if (!a) continue; const img = await hentBillede(a.url).catch(() => null); if (!img || v.signal.aborted) continue;
      const S = img.naturalWidth || a.size, M = fotoMatrix(m.site.frame, a.bbox, S), sidst = i === F.length - 1; if (O.grund && !sidst) continue; ok++;
      const tx = new THREE.Texture(img); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; tx.needsUpdate = true;
      let geo; const uv = [];
      if (O.grund) { geo = new THREE.ShapeGeometry(form); const p = geo.attributes.position; for (let k = 0; k < p.count; k++) { const [u, w] = tegningTilFoto(M, p.getX(k), p.getY(k)); uv.push(u / S, 1 - w / S); } geo.rotateX(-Math.PI / 2); }
      else { const h = [[0, 0], [S, 0], [S, S], [0, S]].map(([x, y]) => fotoTilTegning(M, x, y)); geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute([0, 3, 2, 0, 2, 1].flatMap((k) => [h[k][0], 0, -h[k][1]]), 3)); for (const k of [0, 3, 2, 0, 2, 1]) uv.push(...[[0, 1], [1, 1], [1, 0], [0, 0]][k]); geo.computeVertexNormals(); }
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      const mt = new THREE.MeshStandardMaterial({ map: tx, color: 0xe6e6e6, roughness: 1, envMapIntensity: 0.3, fog: false, transparent: !O.grund, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 - i, polygonOffsetUnits: -1 });
      if (!O.grund) { mt.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <alphatest_fragment>", `{ vec2 q = abs(vMapUv - 0.5) * 2.0; diffuseColor.a *= 1.0 - smoothstep(${sidst && F.length > 1 ? "0.90, 1.0, max(q.x, q.y)" : "0.72, 1.0, length(vMapUv - 0.5) * 2.0"}); }\n#include <alphatest_fragment>`); }; mt.customProgramCacheKey = () => "foto" + (sidst && F.length > 1 ? "N" : "B"); }
      const o = new THREE.Mesh(geo, mt); o.position.y = JORD - 5 + i * 2; o.receiveShadow = true; o.renderOrder = 1 + i; o.userData.deco = o.userData.udenStreg = true; o.userData.foto = true; if (O.stil === "model") o.userData.udenStil = true; jord(o);
      if (O.stil === "model") { const foer = mt.onBeforeCompile, k = mt.customProgramCacheKey.call(mt); mt.onBeforeCompile = (sh) => { foer?.call(mt, sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n{ float g = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(vec3(0.80, 0.785, 0.755), vec3(g), 0.42); }"); }; mt.customProgramCacheKey = () => k + "|graa"; }   // fotoet som svag grå tegning under den hvide model
      if (!O.grund) try { const c = document.createElement("canvas"); c.width = c.height = 384; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 384, 384); prover.unshift({ d: g.getImageData(0, 0, 384, 384).data, M, S }); } catch {}
      if (O.traer) try { // skønnede træer fra fotoet
        const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0); const mpp = (a.bbox[2] - a.bbox[0]) / S;
        for (const q of traerIFoto({ data: g.getImageData(0, 0, S, S).data, w: S, h: S }, mpp)) { const [x, y] = fotoTilTegning(M, q.px, q.py); if (iHus(m, [x, y], 1500) || naboRinge.some((r) => iFlade([x, y], r)) || (!sidst && naer(x, y)) || antal >= 70 || (O.grund && !iFlade([x, y], P))) continue; const t = { id: "f" + Math.round(x / 100), t: q.r < 1.9 ? "busk" : "trae", x, y, r: Math.round(x) % 360, s: q.r < 1.9 ? 1.1 : Math.min(1.6, q.r / 2.1) }, e = lav(t); stil1(e, t); e.traverse((x) => { if (x.material) x.material.fog = false; }); ind(e); antal++; }
      } catch (e) { console.warn("træer i luftfoto", e); }
      v.render();
    }
    v.status?.(ok ? "klar" : "fejl");
    if (!vilHuse) return; const N = await huse; if (v.signal.aborted) return; if (!N) return v.nabo?.("fejl"); if (!N.length) return v.nabo?.("tom");
    // Tagets farve måles på fotoet midt på bygningen og rundes af til få farver
    const farve = (n) => { for (const { d, M, S } of prover) { let R = 0, G = 0, B = 0, k = 0; for (const p of [n.midt, ...n.ring.map((q) => [(q[0] + n.midt[0] * 2) / 3, (q[1] + n.midt[1] * 2) / 3])]) { if (!iFlade(p, n.ring)) continue; const [u, w] = tegningTilFoto(M, p[0], p[1]), x = Math.round((u / S) * 384), y = Math.round((w / S) * 384); if (x < 1 || y < 1 || x > 382 || y > 382) continue; const i = (y * 384 + x) * 4; R += d[i]; G += d[i + 1]; B += d[i + 2]; k++; } if (!k) continue; R /= k; G /= k; B /= k; if (G > R * 1.04 && G > B * 1.1) return null; const q = (z) => Math.max(40, Math.min(225, Math.round(z / 28) * 28)); return (q(R) << 16) | (q(G) << 8) | q(B); } return null; };
    const g = byggHuse(N, farve); g.visible = ground.userData.vis !== false; ind(g); v.nabo?.("klar"); v.render();
  };
  if (O.v === "luft") foto().catch((e) => { console.warn("luftfoto i 3D", e); v.status?.("fejl"); });
  /** Ret tingene til, så de passer med tegningen – huset røres ikke. */
  const sync = (n) => {
    const nu = new Map(omgOf(n).ting.map((t) => [t.id, t])); let aendret = false;
    for (const [id, o] of ting) { const t = nu.get(id); if (t && o.userData.form === formAf(t)) { stil1(o, t); nu.delete(id); continue; } scene.remove(o); objs.splice(objs.indexOf(o), 1); ting.delete(id); aendret = true; }
    for (const t of nu.values()) { const o = lav(t); o.userData.form = formAf(t); o.userData.tingId = t.id; stil1(o, t); o.visible = ground.userData.vis !== false; o.traverse((x) => { if (x.material) x.material.fog = false; }); ind(o); ting.set(t.id, o); aendret = true; }
    return aendret;
  };
  sync(m);
  return { ground, ting, objs, sync, O, flad, inde: (p) => !O.grund || iFlade(p, P), P };
}
