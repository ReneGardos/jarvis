// 3D-billeder uden grafikkort: huset tegnes med dybdebuffer, sol og skygge direkte fra den samme model, som tegningerne bruger.
// Bruges i tegningssættet (isometri og eksploderet visning), så PDF'en altid har 3D – også når 3D-fanen aldrig har været åbnet.
import { bounds, plateSolids, stacked, wallBoxes, wallGeom } from "./cad.js";
import { facadeOf, coverOf } from "./design.js";
import { foundation, rafters, FUND } from "./konstruktion.js";
import { deckPlates } from "./levels.js";

const rgbOf = (h) => { const v = parseInt(String(h || "#cccccc").slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const BOX = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
const boxOf = (x0, y0, z0, x1, y1, z1) => ({ pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], faces: BOX });
/** En bjælke/væg mellem to punkter i planen. */
function bar(a, b, t, z0, z1, za = 0, zb = 0) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / L) * (t / 2), ny = ((b[0] - a[0]) / L) * (t / 2); return { pts: [[a[0] - nx, a[1] - ny, z0 + za], [b[0] - nx, b[1] - ny, z0 + zb], [b[0] + nx, b[1] + ny, z0 + zb], [a[0] + nx, a[1] + ny, z0 + za], [a[0] - nx, a[1] - ny, z1 + za], [b[0] - nx, b[1] - ny, z1 + zb], [b[0] + nx, b[1] + ny, z1 + zb], [a[0] + nx, a[1] + ny, z1 + za]], faces: BOX }; }

/** Husets legemer med farver. eksploder = true løfter delene fra hinanden og viser fundament og spær. */
export function sceneOf(m0, { eksploder = false, tag = true } = {}) {
  const m = stacked(m0), H = m.wallHeight || 2600, fac = rgbOf(facadeOf(m0)?.color), cov = rgbOf(coverOf(m0)?.color), out = [], lift = (k) => (eksploder ? k * Math.max(1500, H * 0.55) : 0);
  const add = (s, c, dz = 0, navn = "") => out.push({ pts: s.pts.map((p) => [p[0], p[1], p[2] + dz]), faces: s.faces, c, navn });
  const ext = (m.walls || []).filter((w) => w.type !== "int" || w.facade), int = (m.walls || []).filter((w) => w.type === "int" && !w.facade);
  // hjørnerne lukkes: ydervæggene føres en halv vægtykkelse forbi hinanden
  const longer = ext.map((w) => { const g = wallGeom(w), e = (w.thickness || 300) / 2 - 1; return { ...w, x1: w.x1 - g.ux * e, y1: w.y1 - g.uy * e, x2: w.x2 + g.ux * e, y2: w.y2 + g.uy * e, openings: (w.openings || []).map((o) => ({ ...o, pos: o.pos + e })) }; });
  for (const b of wallBoxes({ ...m, walls: longer })) add({ pts: b.corners, faces: BOX }, fac, lift(1.1), "vaeg");
  for (const b of wallBoxes({ ...m, walls: int })) add({ pts: b.corners, faces: BOX }, [238, 235, 228], lift(1.1), "skillevaeg");
  for (const w of ext) { const g = wallGeom(w), z = w.z0 || 0; for (const o of w.openings || []) { const a = [w.x1 + g.ux * (o.pos - o.width / 2), w.y1 + g.uy * (o.pos - o.width / 2)], b = [w.x1 + g.ux * (o.pos + o.width / 2), w.y1 + g.uy * (o.pos + o.width / 2)], s = (o.sill || 0) + z, door = o.type === "door", th = Math.max(60, (w.thickness || 300) * 0.35); if (o.open) continue;
    add(bar(a, b, th, s, s + o.height), door ? [92, 78, 66] : [148, 184, 205], lift(1.1), "aabning");
    if (!door) { const f = 70, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], fr = [244, 244, 242], u = (p, d) => [p[0] + g.ux * d, p[1] + g.uy * d]; for (const [p, q, z0, z1] of [[a, b, s, s + f], [a, b, s + o.height - f, s + o.height], [a, u(a, f), s, s + o.height], [u(b, -f), b, s, s + o.height], ...(o.width > 1000 ? [[u(mid, -f / 2), u(mid, f / 2), s, s + o.height]] : [])]) add(bar(p, q, th + 40, z0, z1), fr, lift(1.1), "karm"); } } }
  for (const s of plateSolids(m)) { if (s.kind === "slab") add(s, [206, 200, 188], eksploder ? lift(0.55) : -2, "gulv"); else if (s.kind === "gable") add(s, fac, eksploder ? lift(1.1) : 0, "gavl"); else if (tag) add(s, cov, lift(3.1), "tag"); }
  // gavltrekanter på sadeltag ligger som "wall"-flader over murkronen
  for (const d of deckPlates(m0)) for (const r of d.rects) add(boxOf(r.x0, r.y0, d.z0, r.x1, r.y1, d.z1), [214, 209, 198], lift(1.1), "daek");
  if (eksploder) {
    for (const f of foundation(m0)) { add(bar([f.x1, f.y1], [f.x2, f.y2], f.bredde, f.bund, f.top), [168, 166, 160], 0, "fundament"); add(bar([f.x1, f.y1], [f.x2, f.y2], f.sokkel, f.top, FUND.sokkelTop), [190, 187, 180], 0, "sokkel"); }
    for (const d of rafters(m0)?.dele || []) for (const [a, b] of d.linjer) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); add(bar(a, b, 60, 0, 195, d.base - 195, d.base - 195 + (d.type === "flat" ? 0 : L * Math.tan((d.haeldning * Math.PI) / 180))), [201, 164, 108], lift(2.1), "spaer"); }
  }
  return out;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Udfyld en trekant i en buffer. px: [x, y, dybde]. */
function tri(W, H, A, B, C, hit) {
  const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0]))), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1]))), d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]); if (Math.abs(d) < 1e-9) return;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, u = ((B[1] - C[1]) * (px - C[0]) + (C[0] - B[0]) * (py - C[1])) / d, v = ((C[1] - A[1]) * (px - C[0]) + (A[0] - C[0]) * (py - C[1])) / d, w = 1 - u - v; if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) hit(y * W + x, u * A[2] + v * B[2] + w * C[2]); }
}

/**
 * Tegn huset i parallelprojektion. az = retning man ser fra (grader fra syd mod øst), el = højde over vandret.
 * Returnerer { w, h, rgb } – klar til PDF eller canvas.
 */
export function renderSoft(m, { w = 1500, h = 950, az = -38, el = 28, eksploder = false, tag = true, skygge = true, baggrund = [255, 255, 255] } = {}) {
  const scene = sceneOf(m, { eksploder, tag }), a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  const view = norm([-Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), -Math.sin(e)]), right = norm(cross(view, [0, 0, 1])), up = cross(right, view), sun = norm([-0.5, -0.75, 0.95].map((v, i) => (i < 2 ? v : v)));
  const P = scene.flatMap((s) => s.pts); if (!P.length) return { w, h, rgb: new Uint8Array(w * h * 3).fill(255) };
  const b = bounds(m); if (!eksploder) P.push([b.minX - 1500, b.minY - 1500, 0], [b.maxX + 1500, b.maxY + 1500, 0]);
  const us = P.map((p) => dot(p, right)), vs = P.map((p) => dot(p, up)), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), k = Math.min((w * 0.94) / (u1 - u0), (h * 0.92) / (v1 - v0)), cx = (u0 + u1) / 2, cy = (v0 + v1) / 2;
  const S = (p) => [w / 2 + (dot(p, right) - cx) * k, h / 2 - (dot(p, up) - cy) * k, dot(p, view)];
  const Z = new Float32Array(w * h).fill(1e12), ID = new Int32Array(w * h).fill(-1), faces = [];
  scene.forEach((s) => { const mid = s.pts.reduce((q, p) => q.map((v, i) => v + p[i] / s.pts.length), [0, 0, 0]); for (const f of s.faces) { const p = f.map((i) => s.pts[i]); let nn = [0, 0, 0]; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; nn[0] += (q[1] - r[1]) * (q[2] + r[2]); nn[1] += (q[2] - r[2]) * (q[0] + r[0]); nn[2] += (q[0] - r[0]) * (q[1] + r[1]); } nn = norm(nn); const c = p.reduce((q, x) => q.map((v, i) => v + x[i] / p.length), [0, 0, 0]); if (dot(nn, [c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]]) < 0) nn = nn.map((v) => -v); faces.push({ p, n: nn, c: s.c, navn: s.navn }); } });
  if (!eksploder) { const g = -150, q = 60000; faces.push({ p: [[b.minX - q, b.minY - q, g], [b.maxX + q, b.minY - q, g], [b.maxX + q, b.maxY + q, g], [b.minX - q, b.maxY + q, g]], n: [0, 0, 1], c: null, navn: "jord" }); }
  faces.forEach((f, id) => { if (dot(f.n, view) >= 0) return; const q = f.p.map(S); for (let i = 1; i + 1 < q.length; i++) tri(w, h, q[0], q[i], q[i + 1], (o, z) => { if (z < Z[o]) { Z[o] = z; ID[o] = id; } }); });
  // skyggekort set fra solen
  const sr = norm(cross(sun, [0, 0, 1])), su = cross(sr, sun), N = 900; let SM = null, sU0, sV0, sk;
  if (skygge) { const A = scene.flatMap((s) => s.pts), a1 = A.map((p) => dot(p, sr)), a2 = A.map((p) => dot(p, su)); sU0 = Math.min(...a1); sV0 = Math.min(...a2); sk = (N - 2) / Math.max(Math.max(...a1) - sU0, Math.max(...a2) - sV0); SM = new Float32Array(N * N).fill(1e12); const T = (p) => [(dot(p, sr) - sU0) * sk + 1, (dot(p, su) - sV0) * sk + 1, -dot(p, sun)]; for (const f of faces) { if (f.navn === "jord") continue; const q = f.p.map(T); for (let i = 1; i + 1 < q.length; i++) tri(N, N, q[0], q[i], q[i + 1], (o, z) => { if (z < SM[o]) SM[o] = z; }); } }
  const out = new Uint8Array(w * h * 3), O = view;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x, id = ID[o]; let c = baggrund;
    if (id >= 0) {
      const f = faces[id], uu = (x + 0.5 - w / 2) / k + cx, vv = (h / 2 - y - 0.5) / k + cy, p = [0, 1, 2].map((i) => right[i] * uu + up[i] * vv + O[i] * Z[o]), jord = f.navn === "jord"; let lit = Math.max(0, dot(f.n, sun)), sh = 0;
      if (SM && lit > 0) { const q = [p[0] + f.n[0] * 60, p[1] + f.n[1] * 60, p[2] + f.n[2] * 60], a1 = (dot(q, sr) - sU0) * sk + 1, a2 = (dot(q, su) - sV0) * sk + 1, d = -dot(q, sun); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) { const X = Math.round(a1 + i), Y = Math.round(a2 + j); if (X >= 0 && Y >= 0 && X < N && Y < N && SM[Y * N + X] < d - 90) sh += 0.2; } }
      if (jord) { const s = 1 - 0.32 * sh; c = [246 * s, 247 * s, 244 * s]; }
      else { const L = 0.56 + 0.12 * f.n[2] + 0.46 * lit * (1 - sh); c = f.c.map((v) => Math.min(255, v * L)); }
    }
    out[o * 3] = c[0]; out[o * 3 + 1] = c[1]; out[o * 3 + 2] = c[2];
  }
  // konturer: hvor fladen skifter til en anden retning eller et andet dybdeplan
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { const o = y * w + x; let hit = false; for (const q of [o - 1, o - w]) { if (ID[o] === ID[q]) continue; const A = faces[ID[o]], B = faces[ID[q]]; if (!A || !B) { hit = true; continue; } if (A.navn !== B.navn && !(A.navn === "gavl" && B.navn === "vaeg") && !(A.navn === "vaeg" && B.navn === "gavl")) hit = true; else if (dot(A.n, B.n) < 0.96 || Math.abs(Z[o] - Z[q]) > 260) hit = true; } if (hit) for (let i = 0; i < 3; i++) out[o * 3 + i] *= 0.42; }
  return { w, h, rgb: out };
}
