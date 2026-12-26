// De detaljer, der får et hus på et billede til at ligne et rigtigt hus: tagrender, nedløb, underbeklædning, murstik, gardiner, udelampe og bede.
// Bygningsdelene følger tegningen (taget, åbningerne og væggene). Gardiner og planter er pynt og står ikke på tegningerne.
import { wallGeom } from "./cad.js";
import { outwardSign } from "./cad-build.js";
import { CATALOG } from "./cad-items.js";
import { itemsOn } from "./levels.js";
import { roofThickness } from "./cad-build.js";
import { buildRoof, roofPlan } from "./roof3d.js";

const JORD = -150, KASSE = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
const lod = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const over = (a, b, e = 0) => a.x0 < b.x1 + e && a.x1 > b.x0 - e && a.y0 < b.y1 + e && a.y1 > b.y0 - e;

/** Et rør fra A til B (mm). halv = kun den nederste halvdel, som en tagrende. */
export function roer(A, B, r, halv = false, n = 12) {
  const d = B.map((v, i) => v - A[i]), L = Math.hypot(...d) || 1, z = d.map((v) => v / L), op = Math.abs(z[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let u = X(op, z); const ul = Math.hypot(...u); u = u.map((v) => v / ul); const w = X(z, u), k = halv ? n / 2 + 1 : n, pts = [];
  for (const q of [A, B]) for (let i = 0; i < k; i++) { const v = halv ? Math.PI + (i * Math.PI) / (k - 1) : (i * 2 * Math.PI) / n; pts.push(q.map((c, j) => c + (u[j] * Math.cos(v) + w[j] * Math.sin(v)) * r)); }
  const faces = [[...Array(k).keys()].reverse(), [...Array(k).keys()].map((i) => i + k)]; for (let i = 0; i < k; i++) faces.push([i, (i + 1) % k, ((i + 1) % k) + k, i + k]); return { pts, faces };
}

/** Tagrender, nedløb og underbeklædning langs hver tagfod. */
export function tagdetaljer(m) {
  const ud = [], plan = m.roof?.type ? roofPlan(m) : null; if (!plan) return ud;
  const mk = {}, V = []; buildRoof(m, plan, (x, y, z) => V.push([x, y, z]) - 1, () => {}, null, mk);
  // Fladt tag: en tynd, mørk kapsel af zink øverst på murkronen
  { const v = roofThickness(m).v || 260, cx = V.reduce((s, p) => s + p[0], 0) / (V.length || 1), cy = V.reduce((s, p) => s + p[1], 0) / (V.length || 1); if (m.roof.type === "flat") for (const { a, b } of mk.kant || []) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 200) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let nx = uy, ny = -ux; if (((a[0] + b[0]) / 2 - cx) * nx + ((a[1] + b[1]) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; } const P = (q, k, h, s) => [q[0] + nx * k + ux * s, q[1] + ny * k + uy * s, q[2] + v + h], K = (h) => [P(a, -210, h, -22), P(b, -210, h, 22), P(b, 22, h, 22), P(a, 22, h, -22)]; ud.push(["kapsel", { pts: [...K(-48), ...K(46)], faces: KASSE }]); } if (m.roof.type === "flat") return ud; }
  const ext = (m.walls || []).filter((w) => w.type !== "int"), t2 = (ext[0]?.thickness || 300) / 2, lave = plan.parts.filter((p) => p.lav || p.tilbyg);
  for (const e of mk.eave || []) {
    const [ox, oy] = e.out, L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]); if (L < 400) continue; const ux = (e.b[0] - e.a[0]) / L, uy = (e.b[1] - e.a[1]) / L, z = Math.min(e.a[2], e.b[2]), P = (q, k, dz, s = 0) => [q[0] + ox * k + ux * s, q[1] + oy * k + uy * s, z + dz];
    ud.push(["zink", roer(P(e.a, 66, 38, -15), P(e.b, 66, 38, 15), 62, true)]);
    // Udhænget målt fra murens yderside. Muren er den nærmeste ydervæg parallelt med tagfoden
    const mur = ext.map((w) => { const g = wallGeom(w); return Math.abs(g.ux * ux + g.uy * uy) > 0.99 ? { w, g, a: (e.a[0] - w.x1) * ox + (e.a[1] - w.y1) * oy - (w.thickness || 300) / 2 } : null; }).filter((q) => q && q.a > -20 && q.a < 1600 && Math.min(q.w.x1, q.w.x2) < Math.max(e.a[0], e.b[0]) + 1 && Math.max(q.w.x1, q.w.x2) > Math.min(e.a[0], e.b[0]) - 1 && Math.min(q.w.y1, q.w.y2) < Math.max(e.a[1], e.b[1]) + 1 && Math.max(q.w.y1, q.w.y2) > Math.min(e.a[1], e.b[1]) - 1).sort((a, b) => a.a - b.a)[0], k = mur ? Math.max(0, mur.a) : Math.max(0, (m.roof?.overhang ?? 400) - t2);
    if (k > 40) { const f = [P(e.a, -2, 3, 2), P(e.b, -2, 3, -2), P(e.b, -k - 20, 3, -2), P(e.a, -k - 20, 3, 2)]; ud.push(["stern", { pts: [...f, ...f.map((p) => [p[0], p[1], p[2] - 14])], faces: KASSE }]); }
    if (L < 2500) continue;
    const fri = (p) => !lave.some((q) => p[0] > q.x0 - 500 && p[0] < q.x1 + 500 && p[1] > q.y0 - 500 && p[1] < q.y1 + 500 && z > (m.floorHeight || 2600) + 900) && !ext.some((w) => { const g = wallGeom(w), u = (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy, v = Math.abs((p[0] - w.x1) * g.nx + (p[1] - w.y1) * g.ny); return v < 400 && (w.openings || []).some((o) => Math.abs(u - o.pos) < o.width / 2 + 90); });
    for (const [q, s] of L > 7000 ? [[e.a, 1], [e.b, -1]] : [[e.a, 1]]) for (const ind of [k + 110, k + 350, k + 700]) { const g0 = P(q, 60, -20, s * ind), g1 = P(q, -k + 62, -160, s * ind); if (!fri(g1)) continue; ud.push(["zink", roer(g0, [g0[0], g0[1], z - 75], 38)], ["zink", roer([g0[0], g0[1], z - 75], g1, 38)], ["zink", roer(g1, [g1[0], g1[1], JORD + 45], 38)]); break; }
  }
  return ud;
}

/** Murstik over åbningerne i en teglfacade: stående sten på højkant. */
export function murstik(m, moenster) {
  if (moenster !== "brick" && moenster !== "longbrick") return []; const ud = [];
  for (const w of m.walls || []) { if (w.type === "int" || w.naht) continue; const g = wallGeom(w), s = outwardSign(w, m), t = w.thickness || 300, z = w.z0 || 0, top = z + (w.height || m.wallHeight || 2600);
    for (const o of w.openings || []) { if (o.open) continue; const z0 = z + (o.sill || 0) + o.height, z1 = Math.min(z0 + 228, top - 2); if (z1 - z0 < 100) continue; const a = Math.max(2, o.pos - o.width / 2 - 108), b = Math.min(g.len - 2, o.pos + o.width / 2 + 108), P = (u, k, h) => [w.x1 + g.ux * u + g.nx * s * k, w.y1 + g.uy * u + g.ny * s * k, h], k0 = t / 2 - 10, k1 = t / 2 + 3; ud.push(["murstik", { pts: [P(a, k0, z0), P(b, k0, z0), P(b, k1, z0), P(a, k1, z0), P(a, k0, z1), P(b, k0, z1), P(b, k1, z1), P(a, k1, z1)], faces: KASSE }]); } }
  return ud;
}

/** Gardiner ved vinduer i stue og værelser. rum = [{ name, k, rects }]. */
export function gardiner(m, m0, rum, step) {
  const ud = []; for (const w of m.walls || []) { if (w.type === "int") continue; const g = wallGeom(w), s = -outwardSign(w, m), t = w.thickness || 300, z = w.z0 || 0, k = Math.round(z / step);
    for (const o of w.openings || []) { if (o.type === "door" || o.open || o.width < 900) continue; const c = [w.x1 + g.ux * o.pos + g.nx * s * (t / 2 + 400), w.y1 + g.uy * o.pos + g.ny * s * (t / 2 + 400)], r = rum.find((q) => q.k === k && (q.rects?.length ? q.rects : [q.bbox]).some((b) => c[0] > b.x0 && c[0] < b.x1 && c[1] > b.y0 && c[1] < b.y1)); if (!r || !/stue|opholds|sove|værelse|kontor/i.test(r.name) || /køkken|bad/i.test(r.name)) continue;
      const P = (u, k2, h) => [w.x1 + g.ux * u + g.nx * s * k2, w.y1 + g.uy * u + g.ny * s * k2, h], B = Math.min(420, o.width * 0.24), Its = itemsOn(m0, k), top = z + (o.sill || 0) + o.height + 90;
      for (const e of [-1, 1]) { const u0 = o.pos + e * (o.width / 2 + 130), u1 = u0 - e * B; if (Math.min(u0, u1) < t / 2 + 40 || Math.max(u0, u1) > g.len - t / 2 - 40) continue; const q = P((u0 + u1) / 2, t / 2 + 70, 0), moebel = Its.some((i) => { const R = Math.max(i.w || CATALOG[i.type]?.w || 500, i.d || CATALOG[i.type]?.d || 500) / 2 + 150; return Math.abs(i.x - q[0]) < R && Math.abs(i.y - q[1]) < R; }), bund = moebel ? z + (o.sill || 0) - 60 : z + 25, n = 14, pts = [], faces = []; for (let i = 0; i <= n; i++) for (const h of [bund, top]) pts.push(P(u0 + ((u1 - u0) * i) / n, t / 2 + 75 + (i % 2 ? 26 : -26), h)); for (let i = 0; i < n; i++) faces.push([i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1]); ud.push(["gardin", { pts, faces }]); }
    } }
  return ud;
}

/** En udelampe ved hoveddøren. Returnerer { ting, lamper } (lamper i meter). */
export function udelampe(m0, erHoved) {
  const ting = [], lamper = []; for (const w of m0.walls) { if (w.type === "int") continue; const g = wallGeom(w), s = outwardSign(w, m0), t = (w.thickness || 300) / 2; for (const o of w.openings || []) { if (!erHoved(o) || lamper.length) continue; for (const e of [1, -1]) { const u = o.pos + e * (o.width / 2 + 330); if (u < 100 || u > g.len - 100 || (w.openings || []).some((q) => q !== o && Math.abs(q.pos - u) < q.width / 2 + 120)) continue; const P = (k, h) => [w.x1 + g.ux * u + g.nx * s * (t + k), w.y1 + g.uy * u + g.ny * s * (t + k), h]; ting.push(["udelampe", roer(P(75, 1780), P(75, 1990), 48)], ["udelampe", roer(P(-5, 1890), P(75, 1890), 18)], ["paere", roer(P(75, 1772), P(75, 1779), 38)]); const c = P(75, 1760).map((v) => v / 1000); lamper.push({ x: c[0], y: c[1], z: c[2], w: 0.06, d: 0.06, areal: 1.3, ude: true }); break; } } }
  return { ting, lamper };
}

/** Bede langs facaden med lavendel, prydgræs, buksbom og storkenæb i grupper. optaget = belægning, udhuse og terrasse (mm). */
export function bede(m0, optaget) {
  const r = lod(7), ud = [], D = {}, del = (n) => (D[n] ||= { pts: [], faces: [] }), tri = (n, a, b, c) => { const d = del(n), k = d.pts.length; d.pts.push(a, b, c); d.faces.push([k, k + 1, k + 2]); }, gs = () => (r() + r() + r() - 1.5) * 1.1;
  const straa = (n, x, y, h, bred, bue, z = JORD + 20) => { const v = r() * 6.283, w = r() * 6.283, dx = Math.cos(v) * bue * h, dy = Math.sin(v) * bue * h, a = [x - Math.cos(w) * bred, y - Math.sin(w) * bred, z], b = [x + Math.cos(w) * bred, y + Math.sin(w) * bred, z], c = [x + dx * 0.35, y + dy * 0.35, z + h * 0.62], q = [Math.cos(w) * bred * 0.8, Math.sin(w) * bred * 0.8], c0 = [c[0] - q[0], c[1] - q[1], c[2]], c1 = [c[0] + q[0], c[1] + q[1], c[2]], t = [x + dx, y + dy, z + h * (1 - bue * 0.25)]; tri(n, a, b, c1); tri(n, a, c1, c0); tri(n, c0, c1, t); return t; }, blad = (n, c, s) => { const q = () => c.map((v) => v + gs() * s); tri(n, q(), q(), q()); };
  const ART = {
    lavendel: (x, y) => { for (let i = 0; i < 60; i++) blad("plante_graa", [x + gs() * 150, y + gs() * 150, JORD + 60 + r() * 190], 34); for (let i = 0; i < 34; i++) { const t = straa("plante_graa", x + gs() * 90, y + gs() * 90, 330 + r() * 130, 3, 0.32); for (let k = 0; k < 3; k++) blad("plante_lilla", [t[0], t[1], t[2] - k * 26], 15); } },
    graes: (x, y) => { const h = 620 + r() * 260; for (let i = 0; i < 260; i++) straa(i % 4 ? "plante_groen" : "plante_straa", x + gs() * 45, y + gs() * 45, h * (0.55 + r() * 0.5), 2.2, 0.12 + r() * r() * 0.6); },
    kugle: (x, y) => { const R = 230 + r() * 70; for (let i = 0; i < 420; i++) { let v = [gs(), gs(), gs()]; const l = Math.hypot(...v) || 1; const u = R * (0.86 + r() * 0.16); blad("plante_moerk", [x + (v[0] / l) * u, y + (v[1] / l) * u, JORD + R * 0.92 + (v[2] / l) * u], 27); } },
    lav: (x, y) => { for (let i = 0; i < 130; i++) { const a = r() * 6.283, q = 260 * Math.sqrt(r()); blad("plante_groen", [x + Math.cos(a) * q, y + Math.sin(a) * q, JORD + 40 + r() * 170 * (1 - q / 420)], 38); } for (let i = 0; i < 12; i++) blad("plante_hvid", [x + gs() * 170, y + gs() * 170, JORD + 215 + r() * 40], 17); },
  };
  const Z = []; for (const w of m0.walls) { if (w.type === "int") continue; const g = wallGeom(w), s = outwardSign(w, m0), t = (w.thickness || 300) / 2, N = Math.floor((g.len - 200) / 600); for (let i = 0; i < N; i++) { const u0 = 100 + (g.len - 200 - N * 600) / 2 + i * 600, P = (u, k) => [w.x1 + g.ux * u + g.nx * s * (t + k), w.y1 + g.uy * u + g.ny * s * (t + k)], a = P(u0, 610), b = P(u0 + 600, 1330), q = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) }; if (optaget.some((o) => over(q, o, -5)) || Z.some((o) => over(q, o, -5))) continue; const vindue = (w.openings || []).some((o) => Math.abs(o.pos - u0 - 300) < o.width / 2 + 300); Z.push({ ...q, vindue, w, i }); } }
  // Kun sammenhængende stykker på mindst 1,8 m bliver til bede
  let gr = []; const slut = () => { if (gr.length >= 3) { const x0 = Math.min(...gr.map((q) => q.x0)), y0 = Math.min(...gr.map((q) => q.y0)), x1 = Math.max(...gr.map((q) => q.x1)), y1 = Math.max(...gr.map((q) => q.y1)), k = (n, a, b, c, d, h0, h1) => ud.push([n, { pts: [[a, b, h0], [c, b, h0], [c, d, h0], [a, d, h0], [a, b, h1], [c, b, h1], [c, d, h1], [a, d, h1]], faces: KASSE }]); k("muld", x0, y0, x1, y1, -300, JORD + 28); let art = "lav", rest = 0; for (const q of gr) { if (rest-- <= 0) { const mul = (q.vindue ? ["lavendel", "lav", "kugle"] : ["lavendel", "graes", "kugle", "lav"]).filter((a) => a !== art); art = mul[Math.floor(r() * mul.length)]; rest = art === "kugle" ? 0 : 1 + Math.floor(r() * 2); } if (art === "graes" && q.vindue) art = "lavendel"; const vandret = x1 - x0 > y1 - y0, S = art === "kugle" ? [[0.5, 0.5]] : art === "graes" ? [[0.3, 0.6], [0.78, 0.35]] : [[0.25, 0.28], [0.75, 0.36], [0.5, 0.76]]; for (const [a, b] of S) ART[art](q.x0 + (q.x1 - q.x0) * (vandret ? a : b) + gs() * 40, q.y0 + (q.y1 - q.y0) * (vandret ? b : a) + gs() * 40); } } gr = []; };
  for (const q of Z) { const f = gr.at(-1); if (f && (f.w !== q.w || q.i !== f.i + 1)) slut(); gr.push(q); } slut();
  const felter = ud.map(([, s]) => ({ x0: s.pts[0][0], y0: s.pts[0][1], x1: s.pts[2][0], y1: s.pts[2][1] })); for (const [n, s] of Object.entries(D)) ud.push([n, s]);
  return { ting: ud, felter };
}

/** Materialerne til detaljerne. Kun dem, der bliver brugt, kommer med i scenen. */
export const DETALJE_MAT = {
  kapsel: { art: "lak", farve: "#3a3c3e", ru: 0.55, ude: true }, zink: { art: "metal", farve: "#8f969b", ru: 0.42, ude: true }, gardin: { art: "stof", farve: "#e8e2d6", ru: 1 }, udelampe: { art: "lak", farve: "#1d1f21", ru: 0.4, ude: true }, paere: { art: "skaerm", farve: "#ffd9a0", ude: true }, muld: { art: "beton", farve: "#33291f", ude: true },
  plante_groen: { art: "blad", farve: "#56702f", ude: true }, plante_moerk: { art: "blad", farve: "#33491f", ude: true }, plante_graa: { art: "blad", farve: "#7c8a6a", ude: true }, plante_straa: { art: "blad", farve: "#b09a62", ude: true }, plante_lilla: { art: "blad", farve: "#6f5a9e", ude: true }, plante_hvid: { art: "blad", farve: "#e9e4ea", ude: true },
};
