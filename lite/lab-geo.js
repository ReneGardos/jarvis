// Engineering Lab – geometrikernen. Rigtige legemer (B-rep) med eksakte plane, cylindriske, kegle-, kugle- og torusflader i mm.
// Ren kode uden DOM: samme legeme giver 3D-visning, rumfang, snit, tegning og STEP/STL. To måder at lave et legeme på:
//   lagLegeme  – en stak af lag langs z med hver sin kontur (plader, tandhjul, aksler, profiler …) + tværgående huller
//   drejLegeme – en kontur (r, z) drejet om z-aksen (lejeringe, kugler …)
// Kernen laver ikke frie boolske operationer mellem vilkårlige legemer; den siger fra med en fejl i stedet for at gætte.
import { ShapeUtils, Vector2 } from "./vendor/three.module.min.js";

const { PI, hypot, cos, sin, atan2, abs, ceil, max, min, sqrt } = Math, TAU = 2 * PI;
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------- Konturer (2D): lister af { a, b } (linje) eller { a, b, c, r, s } (bue; s = 1 mod uret, -1 med uret) ----------------
export const poly = (P) => P.map((a, i) => ({ a, b: P[(i + 1) % P.length] })).filter((s) => hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]) > 1e-6);
/** Cirkel mod uret. ved = vinkler (rad), hvor den deles – så den kan dele kant med en not i naboens lag. */
export function cirkel(r, cx = 0, cy = 0, ved = null) {
  const v = [...(ved || [0, PI])].map((x) => ((x % TAU) + TAU) % TAU).sort((a, b) => a - b), ud = [];
  v.forEach((x, i) => { const y = i + 1 < v.length ? v[i + 1] : v[0] + TAU, n = ceil((y - x) / (PI + 1e-9)); for (let k = 0; k < n; k++) ud.push(bue(cx, cy, r, x + ((y - x) * k) / n, x + ((y - x) * (k + 1)) / n)); });
  return ud;
}
export const bue = (cx, cy, r, v0, v1) => ({ a: [cx + r * cos(v0), cy + r * sin(v0)], b: [cx + r * cos(v1), cy + r * sin(v1)], c: [cx, cy], r, s: v1 > v0 ? 1 : -1 });
/** Rektangel om (cx, cy), evt. med runde hjørner. */
export function rekt(w, h, r = 0, cx = 0, cy = 0) {
  const x = w / 2, y = h / 2; r = min(r, x - 0.01, y - 0.01);
  if (!(r > 0)) return poly([[cx - x, cy - y], [cx + x, cy - y], [cx + x, cy + y], [cx - x, cy + y]]);
  const ud = [], H = [[x - r, -y + r, -PI / 2], [x - r, y - r, 0], [-x + r, y - r, PI / 2], [-x + r, -y + r, PI]];
  H.forEach(([hx, hy, v], i) => { const b = bue(cx + hx, cy + hy, r, v, v + PI / 2); if (i) ud.push({ a: ud.at(-1).b, b: b.a }); ud.push(b); }); ud.push({ a: ud.at(-1).b, b: ud[0].a });
  return ud.filter((s) => s.c || hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]) > 1e-6);
}
/** Polygon med runde hjørner: P = [[x, y, r?]]. Virker på både ud- og indadgående hjørner. */
export function rund(P) {
  const n = P.length, H = P.map((p, i) => {
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]], lu = hypot(...u), lv = hypot(...v), r = p[2] || 0, c = (u[0] * v[0] + u[1] * v[1]) / (lu * lv), sv = u[0] * v[1] - u[1] * v[0];
    if (!r || abs(sv) < 1e-9) return { p: [p[0], p[1]] }; const half = Math.acos(max(-1, min(1, c))) / 2, t = r / Math.tan(half); if (t > min(lu, lv) + 1e-6) throw new Error("Rundingen er større end siden.");
    const A = [p[0] + (u[0] / lu) * t, p[1] + (u[1] / lu) * t], B = [p[0] + (v[0] / lv) * t, p[1] + (v[1] / lv) * t], w = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], lw = hypot(...w), d = r / sin(half); return { b: { a: A, b: B, c: [p[0] + (w[0] / lw) * d, p[1] + (w[1] / lw) * d], r, s: sv < 0 ? 1 : -1 } };
  }), ud = [];
  H.forEach((h, i) => { const k = H[(i + 1) % n], fra = h.b ? h.b.b : h.p, til = k.b ? k.b.a : k.p; if (h.b) ud.push(h.b); if (hypot(til[0] - fra[0], til[1] - fra[1]) > 1e-6) ud.push({ a: fra, b: til }); }); return ud;
}
export const vend = (L) => [...L].reverse().map((s) => (s.c ? { ...s, a: s.b, b: s.a, s: -s.s } : { a: s.b, b: s.a }));
const vinkel = (s) => { let d = atan2(s.b[1] - s.c[1], s.b[0] - s.c[0]) - atan2(s.a[1] - s.c[1], s.a[0] - s.c[0]); if (s.s > 0) { while (d <= 1e-9) d += TAU; } else while (d >= -1e-9) d -= TAU; return d; };
const midt = (s) => { if (!s.c) return [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; const v = atan2(s.a[1] - s.c[1], s.a[0] - s.c[0]) + vinkel(s) / 2; return [s.c[0] + s.r * cos(v), s.c[1] + s.r * sin(v)]; };
export function punkter(L, n = 0) {
  const ud = [];
  for (const s of L) { ud.push(s.a); if (!s.c) continue; const d = vinkel(s), v = atan2(s.a[1] - s.c[1], s.a[0] - s.c[0]), k = n || antal(s.r, d); for (let i = 1; i < k; i++) ud.push([s.c[0] + s.r * cos(v + (d * i) / k), s.c[1] + s.r * sin(v + (d * i) / k)]); }
  return ud;
}
const antal = (r, d) => max(1, ceil(abs(d) / (TAU / (r < 4 ? 20 : r < 30 ? 40 : 64)) - 1e-9));
/** Eksakt areal (med fortegn: positivt mod uret), tyngdepunkt og inertimomenter om tyngdepunktet. */
export function flade(L) {
  const P = punkter(L, 64); let A = 0, x = 0, y = 0, xx = 0, yy = 0;
  P.forEach((p, i) => { const q = P[(i + 1) % P.length], c = p[0] * q[1] - q[0] * p[1]; A += c / 2; x += ((p[0] + q[0]) * c) / 6; y += ((p[1] + q[1]) * c) / 6; xx += ((p[0] ** 2 + p[0] * q[0] + q[0] ** 2) * c) / 12; yy += ((p[1] ** 2 + p[1] * q[1] + q[1] ** 2) * c) / 12; });
  let E = L.reduce((s, q) => s + (q.a[0] * q.b[1] - q.b[0] * q.a[1]) / 2, 0); for (const q of L) if (q.c) { const d = vinkel(q); E += (q.r ** 2 / 2) * (d - sin(d)); }
  return { A: E, x: x / A, y: y / A, Ix: yy - (y * y) / A, Iy: xx - (x * x) / A };
}
/** Ligger punktet inde i konturen? Buer regnes eksakt (korde + cirkelafsnit). */
export function inde(p, L) {
  let c = false; p = [p[0] + 1.3e-7, p[1] + 2.7e-7];   // aldrig præcis på en korde
  for (const s of L) {
    const { a, b } = s; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; if (!s.c) continue;
    const k = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * s.s, ind = hypot(p[0] - s.c[0], p[1] - s.c[1]) < s.r, d = abs(vinkel(s)); if (d > PI + 1e-9) throw new Error("Buer over 180° skal deles."); if (ind && k < 0) c = !c;
  }
  return c;
}

// ---------------- B-rep ----------------
const K = (v) => { const x = Math.round(v * 1e4); return x === 0 ? 0 : x; };
class Brep {
  V = []; E = []; F = []; #v = new Map(); #e = new Map();
  // samme punkt kan være regnet ad to veje og falde på hver sin side af en afrunding – derfor tjekkes nabofelterne også
  punkt(p) {
    const q = p.map(K), k = q.join(); let i = this.#v.get(k); if (i != null) return i;
    const alt = p.map((v, j) => { const f = v * 1e4 - q[j]; return f > 0.4 ? [0, 1] : f < -0.4 ? [0, -1] : [0]; });
    for (const a of alt[0]) for (const b of alt[1]) for (const c of alt[2]) { i = this.#v.get([q[0] + a, q[1] + b, q[2] + c].map((x) => (x === 0 ? 0 : x)).join()); if (i != null) return i; }
    i = this.V.push(p) - 1; this.#v.set(k, i); return i;
  }
  /** Kant fra p til q. bue: { o, n, r } = centrum, akse (kanten går mod uret om aksen) og radius. Genbruges af naboflader → { e, rev }. */
  kant(p, q, b = null) {
    const i = this.punkt(p), j = this.punkt(q), pts = b ? bueP(p, q, b) : [p, q], m = b ? bueP(p, q, b, 2)[1] : add(p, sub(q, p), 0.5), k = `${min(i, j)}|${max(i, j)}`, L = this.#e.get(k) || this.#e.set(k, []).get(k), h = L.find((q) => hypot(...sub(q.m, m)) < 1e-3);
    if (h) return { e: h.i, rev: this.E[h.i].a !== i };
    this.E.push({ a: i, b: j, bue: b, pts, f: [] }); L.push({ m, i: this.E.length - 1 }); return { e: this.E.length - 1, rev: false };
  }
  /** Flade: surf { t: pl|cyl|kegle|kugle|torus, o, n, r … }, same = fladens egen normal peger ud af materialet, loops = [[{e,rev}]] (yderst først). */
  flade(surf, same, loops) { loops = loops.filter((l) => l.length); this.F.push({ surf, same, loops }); for (const l of loops) for (const k of l) this.E[k.e].f.push(this.F.length - 1); }
}
export const akserAf = (n) => { const x = norm(abs(n[2]) > 0.9 ? cross([0, 1, 0], n) : cross([0, 0, 1], n)); return [x, cross(n, x)]; };
function bueP(p, q, b, n = 0) {
  const u = norm(sub(p, b.o)), w = cross(b.n, u), d = sub(q, b.o); let v = atan2(dot(d, w), dot(d, u)); if (v <= 1e-9) v += TAU;
  const k = n || antal(b.r, v), ud = [p]; for (let i = 1; i < k; i++) ud.push(add(add(b.o, u, b.r * cos((v * i) / k)), w, b.r * sin((v * i) / k))); ud.push(q); return ud;
}
/** Normal ud af materialet i punktet p på fladen. */
export function normal(F, p) {
  const s = F.surf, k = F.same ? 1 : -1; let n = s.n;
  if (s.t !== "pl") {
    const d = sub(p, s.o), h = dot(d, s.n), rad = norm(add(d, s.n, -h));
    if (s.t === "cyl") n = rad; else if (s.t === "kugle") n = norm(d); else if (s.t === "torus") n = norm(sub(d, [rad[0] * s.R, rad[1] * s.R, rad[2] * s.R])); else n = norm(add([rad[0] * cos(s.v), rad[1] * cos(s.v), rad[2] * cos(s.v)], s.n, -sin(s.v)));
  }
  return [n[0] * k, n[1] * k, n[2] * k];
}

const Z = [0, 0, 1], NZ = [0, 0, -1], til3 = (p, z) => [p[0], p[1], z];
const kant2 = (B, s, z) => B.kant(til3(s.a, z), til3(s.b, z), s.c ? { o: til3(s.c, z), n: s.s > 0 ? Z : NZ, r: s.r } : null);
const vendK = (k) => ({ e: k.e, rev: !k.rev }), segK = (s) => `${s.a.map(K)}|${s.b.map(K)}|${midt(s).map(K)}`;
/** Segmenter → lukkede konturer → områder { ydre, huller } ud fra indlejring. */
function omraader(segs) {
  const fra = new Map(); for (const s of segs) { const k = s.a.map(K).join(); (fra.get(k) || fra.set(k, []).get(k)).push(s); }
  const L = []; let rest = segs.length;
  while (rest) {
    const k0 = [...fra].find(([, v]) => v.length)[0], l = []; let k = k0;
    do { const v = fra.get(k); if (!v?.length) throw new Error("Konturerne i to lag krydser hinanden uden fælles kant – del formen op i flere dele."); const s = v.pop(); l.push(s); rest--; k = s.b.map(K).join(); } while (k !== k0);
    L.push(l);
  }
  const M = L.map((l) => ({ l, A: flade(l).A, p: midt(l.find((s) => s.c) || l[0]) })).filter((m) => abs(m.A) > 1e-6).sort((a, b) => abs(b.A) - abs(a.A)), ud = [];
  M.forEach((m, i) => { let far = null, n = 0; for (let j = 0; j < i; j++) if (inde(m.p, M[j].l)) { n++; far = M[j]; } if (n % 2) { if (far.omr) far.omr.huller.push(m.l); } else { m.omr = { ydre: m.l, huller: [], op: m.A > 0 }; ud.push(m.omr); } });
  return ud;
}

/**
 * Stak af lag langs z. lag: [{ h, ydre, huller: [], oeer: [] (løsrevne områder), top?: { ydre, huller } }] – top kun, når cirkler skifter radius (kegle/fas).
 * tvaer: huller på tværs [{ p: [x, y], dir: [x, y], z, d, vaegge }] – gennem de første `vaegge` vægge (1 som standard) set fra p.
 */
export function lagLegeme(lag, { tvaer = [] } = {}) {
  const B = new Brep(), loops = (q) => [q.ydre, ...(q.oeer || []), ...(q.huller || []).map(vend)].filter(Boolean); let z = 0, forrige = [], vol = 0, mx = 0, my = 0, mz = 0; const Zs = [0];
  const flader = (A, C, zz) => {
    const seg = new Map(); for (const s of A.flat()) seg.set(segK(s), s); const nye = [];
    for (const s of C.flat()) { const k = segK(s); if (seg.has(k)) seg.delete(k); else nye.push(...vend([s])); }
    for (const o of omraader([...seg.values(), ...nye])) { if (abs([o.ydre, ...o.huller].reduce((v, l) => v + flade(l).A, 0)) < 1e-3 * abs(flade(o.ydre).A)) throw new Error("To lag har samme kontur, men er delt forskelligt."); B.flade({ t: "pl", o: til3(o.ydre[0].a, zz), n: o.op ? Z : NZ }, true, [o.ydre, ...o.huller].map((l) => l.map((s) => kant2(B, s, zz)))); }
  };
  const H = lag.reduce((v, q) => v + q.h, 0); for (const t of tvaer) if (!(t.z > 0 && t.z < H)) throw new Error("Tværhullet ligger uden for emnet.");
  for (const q of lag) {
    if (!(q.h > 0)) throw new Error("Et lag skal have en højde over 0 mm."); if (!(flade(q.ydre).A > 0)) throw new Error("Konturen skal gå mod uret og have et areal.");
    const bund = loops(q), top = q.top ? loops({ huller: q.huller, oeer: q.oeer, ...q.top }) : bund, z1 = z + q.h; flader(forrige, bund, z);
    const huls = tvaer.filter((t) => t.z > z && t.z < z1).map((t) => ({ ...t, r: t.d / 2, ud: [] }));
    for (const [i, t] of huls.entries()) for (const o of huls.slice(0, i)) if (hypot(t.p[0] - o.p[0], t.p[1] - o.p[1]) < (t.d + o.d) / 2 + 0.5 && abs(t.z - o.z) < (t.d + o.d) / 2 + 0.5 && abs(t.dir[0] * o.dir[1] - t.dir[1] * o.dir[0]) < 1e-9) throw new Error("To huller ligger oven i hinanden.");
    for (const t of huls) {
      const l = hypot(...t.dir), u = [t.dir[0] / l, t.dir[1] / l], hit = [];
      for (const s of bund.flat()) { if (s.c) continue; const d = [s.b[0] - s.a[0], s.b[1] - s.a[1]], len = hypot(...d), n = [d[1] / len, -d[0] / len], nu = n[0] * u[0] + n[1] * u[1]; if (abs(abs(nu) - 1) > 1e-6) continue; const w = [t.p[0] - s.a[0], t.p[1] - s.a[1]], e = (w[0] * d[0] + w[1] * d[1]) / len; if (e < 0 || e > len) continue; const tt = -(w[0] * n[0] + w[1] * n[1]) / nu; if (tt > -1e-6) hit.push({ s, t: tt, ud: nu > 0, e, len }); }
      hit.sort((a, b) => a.t - b.t); while (hit.length && hit[0].ud) hit.shift();
      const par = []; for (let i = 0; i + 1 < hit.length && par.length < (t.vaegge || 1); i += 2) par.push([hit[i], hit[i + 1]]);
      if (!par.length) throw new Error("Tværhullet rammer ingen plan væg.");
      for (const [i, o] of par) {
        if ([i, o].some((h) => h.e < t.r + 0.2 || h.len - h.e < t.r + 0.2) || t.z - t.r < z + 0.2 || t.z + t.r > z1 - 0.2) throw new Error(`Hullet Ø${t.d} ligger for tæt på en kant.`);
        const U = [u[0], u[1], 0], e1 = [-u[1], u[0], 0], c = [i, o].map((h) => [t.p[0] + u[0] * h.t, t.p[1] + u[1] * h.t, t.z]), P = c.map((q) => [add(q, e1, t.r), add(q, e1, -t.r)]), b = c.map((q) => ({ o: q, n: U, r: t.r }));
        const k = [0, 1].map((j) => [B.kant(P[j][0], P[j][1], b[j]), B.kant(P[j][1], P[j][0], b[j])]), g = [B.kant(P[0][0], P[1][0]), B.kant(P[0][1], P[1][1])], cyl = { t: "cyl", o: c[0], n: U, r: t.r };
        B.flade(cyl, false, [[g[0], k[1][0], vendK(g[1]), vendK(k[0][0])]]); B.flade(cyl, false, [[g[1], k[1][1], vendK(g[0]), vendK(k[0][1])]]);
        i.s.hul = [...(i.s.hul || []), [k[0][0], k[0][1]]]; o.s.hul = [...(o.s.hul || []), [vendK(k[1][1]), vendK(k[1][0])]];
        const dV = PI * t.r ** 2 * (o.t - i.t), m = (o.t + i.t) / 2; vol -= dV; mx -= dV * (t.p[0] + u[0] * m); my -= dV * (t.p[1] + u[1] * m); mz -= dV * t.z;
      }
    }
    bund.forEach((l, li) => l.forEach((s, si) => {
      const e = top[li][si], n0 = kant2(B, s, z), n1 = kant2(B, e, z1), op = B.kant(til3(s.b, z), til3(e.b, z1)), ned = B.kant(til3(s.a, z), til3(e.a, z1)), ring = [n0, op, vendK(n1), vendK(ned)];
      if (!s.c) { const d = norm([s.b[0] - s.a[0], s.b[1] - s.a[1], 0]); B.flade({ t: "pl", o: til3(s.a, z), n: [d[1], -d[0], 0] }, true, [ring, ...(s.hul || [])]); delete s.hul; return; }
      if (abs(s.r - e.r) < 1e-9) B.flade({ t: "cyl", o: til3(s.c, z), n: Z, r: s.r }, s.s > 0, [ring]);
      else { const op2 = e.r > s.r; B.flade({ t: "kegle", o: til3(s.c, z), n: op2 ? Z : NZ, r: s.r, v: atan2(abs(e.r - s.r), q.h), fald: !op2 }, s.s > 0, [ring]); }
    }));
    bund.forEach((l, li) => { const a = flade(l), b = top[li] === l ? a : flade(top[li]), V = top[li] === l ? a.A * q.h : ((a.A + b.A + Math.sign(a.A) * sqrt(a.A * b.A)) * q.h) / 3; vol += V; mx += V * a.x; my += V * a.y; mz += V * (z + q.h / 2); });
    forrige = top; z = z1; Zs.push(z);
  }
  flader(forrige, [], z);
  return legeme(B, vol, [mx / vol, my / vol, mz / vol], { slags: "lag", lag, tvaer, z: Zs });
}

/** Kontur i (r, z) – mod uret, r ≥ 0 – drejet en hel omgang om z-aksen. */
export function drejLegeme(L) {
  const B = new Brep(), p3 = (p, v) => [p[0] * cos(v), p[0] * sin(v), p[1]], f = flade(L), vol = TAU * f.A * f.x;
  if (!(f.A > 0) || L.some((s) => min(s.a[0], s.b[0]) < -1e-9)) throw new Error("Konturen skal gå mod uret og ligge ved r ≥ 0.");
  for (const [v0, v1] of [[0, PI], [PI, TAU]]) for (const s of L) {
    const nul = (p) => p[0] < 1e-9; if (nul(s.a) && nul(s.b) && !s.c) continue;
    const sweep = (p) => (nul(p) ? [] : [B.kant(p3(p, v0), p3(p, v1), { o: [0, 0, p[1]], n: Z, r: p[0] })]);
    const mer = (v) => { const u = [cos(v), sin(v), 0]; return B.kant(p3(s.a, v), p3(s.b, v), s.c ? { o: p3(s.c, v), n: cross(u, Z).map((x) => x * s.s), r: s.r } : null); };
    const loop = [[...sweep(s.a), mer(v1), ...sweep(s.b).map(vendK), vendK(mer(v0))]], dr = s.b[0] - s.a[0], dz = s.b[1] - s.a[1];
    if (s.c) B.flade(s.c[0] < 1e-9 ? { t: "kugle", o: [0, 0, s.c[1]], n: Z, r: s.r } : { t: "torus", o: [0, 0, s.c[1]], n: Z, R: s.c[0], r: s.r }, s.s > 0, loop);
    else if (abs(dr) < 1e-9) B.flade({ t: "cyl", o: [0, 0, s.a[1]], n: Z, r: s.a[0] }, dz > 0, loop);
    else if (abs(dz) < 1e-9) B.flade({ t: "pl", o: [0, 0, s.a[1]], n: dr > 0 ? NZ : Z }, true, loop);
    else { const op = dr * dz > 0; B.flade({ t: "kegle", o: [0, 0, s.a[1]], n: op ? Z : NZ, r: s.a[0], v: atan2(abs(dr), abs(dz)) }, dz > 0, loop); }
  }
  // tyngdepunkt i z: ∫ r z dA / ∫ r dA (fin opdeling)
  const P = punkter(L, 64); let mz = 0, m = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length], c = p[0] * q[1] - q[0] * p[1]; m += (c * (p[0] + q[0])) / 6; mz += (c * (2 * p[0] * p[1] + p[0] * q[1] + q[0] * p[1] + 2 * q[0] * q[1])) / 24; });
  return legeme(B, vol, [0, 0, mz / m], { slags: "drej", kontur: L });
}

/**
 * Bukket rør (eller massiv stang, t = 0) langs en brudt linje i rummet. P = [[x,y,z,R?]…]; R er bukkeradius til rørets midte (ellers R0).
 * Rigtige flader: cylinder på det lige, torus i bukket. buk = det, der skal bruges i bukkemaskinen.
 */
export function roerLegeme(P, d, t = 0, R0 = d * 1.5) {
  P = P.filter((p, i) => !i || hypot(...sub(p, P[i - 1])) > 1e-6); if (P.length < 2) throw new Error("Et rør skal have mindst to punkter."); const ro = d / 2, ri = t > 0 ? ro - t : 0; if (!(ro > 0) || ri < 0 || (t > 0 && ri < 0.05)) throw new Error("Rørets godstykkelse passer ikke til diameteren.");
  const u = P.slice(1).map((p, i) => norm(sub(p, P[i]))), len = P.slice(1).map((p, i) => hypot(...sub(p, P[i]))), v = [0], T = [0], R = [0]; for (let i = 1; i < P.length - 1; i++) { const c = max(-1, min(1, dot(u[i - 1], u[i]))), a = Math.acos(c); if (a > PI * 0.97) throw new Error("Røret vender tilbage i sig selv."); v.push(a < 1e-6 ? 0 : a); R.push(P[i][3] || R0); if (v[i] && R[i] < ro * 1.02) throw new Error("Bukkeradius er mindre end rørets egen radius."); T.push(v[i] ? R[i] * Math.tan(v[i] / 2) : 0); } T.push(0); v.push(0);
  len.forEach((l, i) => { if (T[i] + T[i + 1] > l + 1e-6) throw new Error(`Der er ikke plads til bukket: stykket er ${l.toFixed(0)} mm, og bukkene skal bruge ${(T[i] + T[i + 1]).toFixed(0)} mm.`); });
  const seg = [], buk = []; let rest = 0; u.forEach((q, i) => { const a = add(P[i], q, T[i]), l = len[i] - T[i] - T[i + 1]; rest += l; if (l > 1e-4) seg.push({ a, u: q, l }); if (v[i + 1]) { const n = norm(cross(q, u[i + 1])), b = add(P[i + 1], q, -T[i + 1]), o = add(b, cross(n, q), R[i + 1]); seg.push({ a: b, u: q, n, o, R: R[i + 1], v: v[i + 1], l: R[i + 1] * v[i + 1] }); buk.push({ efter: rest, vinkel: (v[i + 1] * 180) / PI, R: R[i + 1] }); rest = 0; } });
  const B = new Brep(), St = [{ c: seg[0].a, u: seg[0].u, e: akserAf(seg[0].u)[0] }]; for (const g of seg) { const q = St.at(-1); if (g.n) { const M = drejOm(g.n, g.v); St.push({ c: add(g.o, ret(M, sub(g.a, g.o))), u: norm(ret(M, q.u)), e: norm(ret(M, q.e)) }); } else St.push({ c: add(g.a, g.u, g.l), u: q.u, e: q.e }); }
  const rad = ri ? [ro, ri] : [ro], pkt = (q, r, k) => add(q.c, q.e, k ? -r : r), ring = (q, r) => { const b = { o: q.c, n: q.u, r }; return [B.kant(pkt(q, r, 0), pkt(q, r, 1), b), B.kant(pkt(q, r, 1), pkt(q, r, 0), b)]; }, id = [];
  const E = rad.map((r) => St.map((q) => ring(q, r)));
  rad.forEach((r, j) => seg.forEach((g, i) => { const lg = [0, 1].map((k) => { const p = pkt(St[i], r, k), q = pkt(St[i + 1], r, k); if (!g.n) return B.kant(p, q); const o = add(g.o, g.n, dot(sub(p, g.o), g.n)); return B.kant(p, q, { o, n: g.n, r: hypot(...sub(p, o)) }); }), surf = g.n ? { t: "torus", o: g.o, n: g.n, R: g.R, r } : { t: "cyl", o: g.a, n: g.u, r }; for (const k of [0, 1]) { const a = E[j][i][k], b = E[j][i + 1][k], l0 = lg[k], l1 = lg[1 - k]; (id[j] ||= [])[i * 2 + k] = B.F.length; B.flade(surf, !j, [j ? [vendK(a), l0, b, vendK(l1)] : [a, l1, vendK(b), vendK(l0)]]); } }));
  const kap = B.F.length, q1 = St.at(-1), vd = (r) => [vendK(r[1]), vendK(r[0])]; B.flade({ t: "pl", o: St[0].c, n: St[0].u.map((x) => -x) }, true, [vd(E[0][0]), ...(ri ? [E[1][0]] : [])]); B.flade({ t: "pl", o: q1.c, n: q1.u }, true, [E[0].at(-1), ...(ri ? [vd(E[1].at(-1))] : [])]);
  // net: fælles inddeling hele vejen rundt, så modellen er tæt
  const m = 2 * max(8, min(20, ceil(ro / 3) + 6)), rk = []; seg.forEach((g, i) => { const n = g.n ? max(2, ceil(g.v / (PI / 22))) : 1; for (let k = i ? 1 : 0; k <= n; k++) { const q = St[i], f = k / n, s = !g.n ? { c: add(g.a, g.u, g.l * f), e: q.e, u: q.u } : (() => { const M = drejOm(g.n, g.v * f); return { c: add(g.o, ret(M, sub(g.a, g.o))), e: ret(M, q.e), u: ret(M, q.u) }; })(); rk.push({ ...s, w: cross(s.u, s.e), i, ny: k === n }); } });
  const pos = [], nor = [], fid = [], n3 = (q, k) => { const a = (TAU * (k % m)) / m; return add(q.e.map((x) => x * cos(a)), q.w, sin(a)); }, tri = (P3, N3, f) => { P3.forEach((p) => pos.push(...p)); N3.forEach((n) => nor.push(...n)); fid.push(f); };
  rad.forEach((r, j) => { for (let i = 0; i + 1 < rk.length; i++) for (let k = 0; k < m; k++) { const a = rk[i], b = rk[i + 1], na = n3(a, k), nb = n3(a, k + 1), nc = n3(b, k + 1), nd = n3(b, k), pp = [add(a.c, na, r), add(a.c, nb, r), add(b.c, nc, r), add(b.c, nd, r)], g = j ? -1 : 1, N = [na, nb, nc, nd].map((x) => x.map((y) => y * g)), f = id[j][b.i * 2 + (k < m / 2 ? 0 : 1)]; if (!j) { tri([pp[0], pp[1], pp[2]], [N[0], N[1], N[2]], f); tri([pp[0], pp[2], pp[3]], [N[0], N[2], N[3]], f); } else { tri([pp[0], pp[2], pp[1]], [N[0], N[2], N[1]], f); tri([pp[0], pp[3], pp[2]], [N[0], N[3], N[2]], f); } } });
  for (const [q, g, f] of [[rk[0], -1, kap], [rk.at(-1), 1, kap + 1]]) { const n = q.u.map((x) => x * g), N = [n, n, n]; for (let k = 0; k < m; k++) { const a = n3(q, k), b = n3(q, k + 1), A = add(q.c, a, ro), C = add(q.c, b, ro), D = ri ? add(q.c, a, ri) : q.c, G = ri ? add(q.c, b, ri) : q.c, t2 = (x, y, z) => tri(g > 0 ? [x, y, z] : [x, z, y], N, f); t2(D, A, C); if (ri) t2(D, C, G); } }
  const L0 = seg.reduce((s, g) => s + g.l, 0), tg = [0, 0, 0]; for (const g of seg) { if (!g.n) { for (const j of [0, 1, 2]) tg[j] += (g.a[j] + (g.u[j] * g.l) / 2) * g.l; continue; } const w = norm(sub(g.a, g.o)), h = ret(drejOm(g.n, g.v / 2), w), dist = ((g.R + (ro * ro + ri * ri) / (4 * g.R)) * sin(g.v / 2)) / (g.v / 2); for (const j of [0, 1, 2]) tg[j] += (g.o[j] + h[j] * dist) * g.l; }
  const L = legeme(B, PI * (ro * ro - ri * ri) * L0, tg.map((x) => x / L0), { slags: "roer", seg, ro, ri, laengde: L0, buk, rest, slut: { p: q1.c, u: q1.u } }, { pos: new Float32Array(pos), nor: new Float32Array(nor), fid }); for (let i = 0; i < pos.length; i++) { const j = i % 3; if (pos[i] < L.lo[j]) L.lo[j] = pos[i]; if (pos[i] > L.hi[j]) L.hi[j] = pos[i]; } return L;
}
const iRoer = (L, p) => { for (const g of L.seg) { const d = sub(p, g.n ? g.o : g.a); let a; if (!g.n) { const x = dot(d, g.u); if (x < 0 || x > g.l) continue; a = hypot(...add(d, g.u, -x)); } else { const h = dot(d, g.n), q = add(d, g.n, -h), r = hypot(...q), w = norm(sub(g.a, g.o)); let v = atan2(dot(q, cross(g.n, w)), dot(q, w)); if (v < -1e-9) v += TAU; if (v > g.v) continue; a = hypot(r - g.R, h); } if (a < L.ro && a > L.ri) return true; } return false; };

// ---------------- Net og kanter til visning, snit og STL ----------------
function legeme(B, volumen, tyngde, extra, faerdigt = null) {
  const P = B.E.flatMap((e) => e.pts), lo = [0, 1, 2].map((i) => min(...P.map((p) => p[i]))), hi = [0, 1, 2].map((i) => max(...P.map((p) => p[i])));
  for (const F of B.F) if (F.surf.t === "kugle") for (const i of [0, 1, 2]) { lo[i] = min(lo[i], F.surf.o[i] - F.surf.r); hi[i] = max(hi[i], F.surf.o[i] + F.surf.r); }   // kuglens yderpunkter ligger ikke på en kant
  let net = faerdigt, kanter = null; const L = { ...extra, brep: B, volumen, tyngde, lo, hi };
  Object.defineProperty(L, "net", { get: () => (net ||= lavNet(B)) }); Object.defineProperty(L, "kanter", { get: () => (kanter ||= lavKanter(B)) });
  return L;
}
const langs = (B, k) => (k.rev ? [...B.E[k.e].pts].reverse() : B.E[k.e].pts);
/** Trekanter mellem to punktrækker (kan have forskelligt antal): a er "nederst", b "øverst", begge i samme retning. */
function baand(a, b, ud) { let i = 0, j = 0; const n = a.length - 1, m = b.length - 1; while (i < n || j < m) if (j >= m || (i < n && (i + 1) / (n || 1) <= (j + 1) / (m || 1) + 1e-9)) { ud.push([a[i], a[i + 1], b[j]]); i++; } else { ud.push([a[i], b[j + 1], b[j]]); j++; } }
function lavNet(B) {
  const pos = [], nor = [], fid = [];
  B.F.forEach((F, fi) => {
    const T = [], s = F.surf;
    if (s.t === "pl") {
      const n = F.same ? s.n : s.n.map((x) => -x), [x, y] = akserAf(n), R = F.loops.map((l) => l.flatMap((k) => langs(B, k).slice(0, -1))), S = R.map((r) => r.map((p) => new Vector2(dot(p, x), dot(p, y)))), alle = R.flat();
      for (const [a, b, c] of ShapeUtils.triangulateShape(S[0], S.slice(1))) { const t = [alle[a], alle[b], alle[c]]; T.push(dot(cross(sub(t[1], t[0]), sub(t[2], t[0])), n) < 0 ? [t[0], t[2], t[1]] : t); }
    } else if (s.t === "cyl" || s.t === "kegle") {
      const l = F.loops[0], i = l.findIndex((k) => B.E[k.e].bue), a = langs(B, l[i]), b = [...langs(B, l[(i + 2) % 4])].reverse(); baand(a, b, T);
    } else {
      const l = F.loops[0], mer = l.filter((k) => !(B.E[k.e].bue && abs(abs(B.E[k.e].bue.n[2]) - 1) < 1e-9)), sw = l.filter((k) => !mer.includes(k)), M1 = langs(B, mer[0]), M0 = [...langs(B, mer[1])].reverse(), m = M1.length - 1, raek = [];
      const fast = (p) => sw.map((k) => langs(B, k)).map((q) => (hypot(...sub(q[0], p)) < 1e-4 ? q : hypot(...sub(q.at(-1), p)) < 1e-4 ? [...q].reverse() : null)).find(Boolean);
      for (let j = 0; j <= m; j++) { const p = M0[j], q = M1[j], r = hypot(p[0], p[1]); raek.push(r < 1e-6 ? [p] : ((j === 0 || j === m) && fast(p)) || bueP(p, q, { o: [0, 0, p[2]], n: Z, r })); }
      for (let j = 0; j < m; j++) baand(raek[j], raek[j + 1], T);
    }
    for (const t of T) { if (hypot(...cross(sub(t[1], t[0]), sub(t[2], t[0]))) < 1e-9) continue; for (const p of t) { pos.push(...p); nor.push(...normal(F, p)); } fid.push(fi); }
  });
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), fid };
}
/** Synlige kanter: dem, hvor fladerne skifter retning. Samlinger i en cylinder eller en blød overgang er mærket `blid`
 *  – det gælder også tandflankernes korte plane stykker (under ca. 13° mellem to plane flader). */
const lavKanter = (B) => B.E.map((e, i) => { const m = e.pts.length > 2 ? e.pts[e.pts.length >> 1] : add(e.pts[0], sub(e.pts[1], e.pts[0]), 0.5), [f, g] = e.f.map((k) => normal(B.F[k], m)); return { i, pts: e.pts, bue: e.bue, blid: !!f && !!g && dot(f, g) > 0.9999 }; });
/** Er legemet lukket? Hver kant skal bruges præcis to gange, én gang i hver retning. */
export function lukket(L) { const n = L.brep.E.map(() => [0, 0]); for (const F of L.brep.F) for (const l of F.loops) for (const k of l) n[k.e][k.rev ? 1 : 0]++; return n.every(([a, b]) => a === 1 && b === 1); }

// ---------------- Placering ----------------
/** M = [ex, ey, ez]: hvor delens egne akser peger hen. */
export const ID = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const RETNING = { "z": ID, "-z": [[1, 0, 0], [0, -1, 0], [0, 0, -1]], "x": [[0, 1, 0], [0, 0, 1], [1, 0, 0]], "-x": [[0, -1, 0], [0, 0, 1], [-1, 0, 0]], "y": [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], "-y": [[1, 0, 0], [0, 0, 1], [0, -1, 0]] };
export const ret = (M, v) => [M[0][0] * v[0] + M[1][0] * v[1] + M[2][0] * v[2], M[0][1] * v[0] + M[1][1] * v[1] + M[2][1] * v[2], M[0][2] * v[0] + M[1][2] * v[1] + M[2][2] * v[2]];
export const gange = (A, B) => B.map((v) => ret(A, v));
export const flyt = (M, at, p) => add(ret(M, p), at);
/** Vinkler om x, y og z i grader ↔ matrix. Først drejes om x, så y, så z – alle om verdens akser. */
export const vendM = (v) => { let M = ID; for (const j of [0, 1, 2]) if (v?.[j]) M = gange(drejOm(ID[j], (v[j] * Math.PI) / 180), M); return M; };
export const vendAf = (M) => { const g = (x) => { const v = Math.round((x * 180e3) / Math.PI) / 1e3; return Math.abs(v) < 1e-3 ? 0 : v === -180 ? 180 : v; }, s = -M[0][2], y = Math.asin(Math.max(-1, Math.min(1, s))); return Math.abs(s) > 1 - 1e-9 ? [g(Math.atan2(-M[2][1], M[1][1])), g(y), 0] : [g(Math.atan2(M[1][2], M[2][2])), g(y), g(Math.atan2(M[0][1], M[0][0]))]; };
export const drejOm = (n, v) => { const c = cos(v), s = sin(v), [x, y, z] = norm(n), k = 1 - c; return [[c + x * x * k, y * x * k + z * s, z * x * k - y * s], [x * y * k - z * s, c + y * y * k, z * y * k + x * s], [x * z * k + y * s, y * z * k - x * s, c + z * z * k]]; };
/** Samme legeme et andet sted i delen (fx kuglerne i et leje). */
export function flytLegeme(L, M, at) {
  const p = (q) => flyt(M, at, q), v = (q) => ret(M, q), B = new Brep(), G = L.brep; B.V = G.V.map(p); B.E = G.E.map((e) => ({ ...e, pts: e.pts.map(p), bue: e.bue && { ...e.bue, o: p(e.bue.o), n: v(e.bue.n) } })); B.F = G.F.map((f) => ({ ...f, surf: { ...f.surf, o: p(f.surf.o), n: v(f.surf.n) } }));
  const n = L.net, m = n.pos.length, pos = new Float32Array(m), nor = new Float32Array(m); for (let i = 0; i < m; i += 3) { pos.set(p([n.pos[i], n.pos[i + 1], n.pos[i + 2]]), i); nor.set(v([n.nor[i], n.nor[i + 1], n.nor[i + 2]]), i); }
  return legeme(B, L.volumen, p(L.tyngde), { slags: L.slags, basis: { L, M, at } }, { pos, nor, fid: n.fid });
}
/** Klip en konveks polygon med halvplanet n·p ≤ d. */
export function klip(P, n, d) { const ud = [], f = (p) => p[0] * n[0] + p[1] * n[1] - d; P.forEach((a, i) => { const b = P[(i + 1) % P.length], u = f(a), w = f(b); if (u <= 1e-9) ud.push(a); if ((u < -1e-9 && w > 1e-9) || (u > 1e-9 && w < -1e-9)) { const t = u / (u - w); ud.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }); return ud; }
/** Er punktet (i delens egne akser) inde i materialet? */
export function iMaterialet(L, p) {
  if (L.basis) { const d = sub(p, L.basis.at), M = L.basis.M; return iMaterialet(L.basis.L, [dot(d, M[0]), dot(d, M[1]), dot(d, M[2])]); }
  if (p.some((v, i) => v < L.lo[i] || v > L.hi[i])) return false; if (L.slags === "drej") return inde([hypot(p[0], p[1]), p[2]], L.kontur); if (L.slags === "roer") return iRoer(L, p);
  const i = L.z.findIndex((z, k) => k < L.lag.length && p[2] >= z && p[2] < L.z[k + 1]); if (i < 0) return false; const q = L.lag[i];
  if (q.top) { const f = (p[2] - L.z[i]) / q.h, a = q.ydre[0], b = q.top.ydre[0]; if (a.c) return hypot(p[0] - a.c[0], p[1] - a.c[1]) < a.r + (b.r - a.r) * f && !(q.huller || []).some((h, k) => { const g = q.top.huller?.[k]?.[0]; return h[0].c && g?.c ? hypot(p[0] - h[0].c[0], p[1] - h[0].c[1]) < h[0].r + (g.r - h[0].r) * f : inde(p, h); }); }
  let n = inde(p, q.ydre) ? 1 : 0; for (const h of q.huller || []) if (inde(p, h)) n--; for (const o of q.oeer || []) if (inde(p, o)) n++; if (n < 1) return false;
  return !L.tvaer.some((t) => { const l = hypot(...t.dir), u = [t.dir[0] / l, t.dir[1] / l], w = [p[0] - t.p[0], p[1] - t.p[1]]; return hypot(-w[0] * u[1] + w[1] * u[0], p[2] - t.z) < t.d / 2; });
}
