// Engineering Lab – tekniske tegninger ud fra den rigtige 3D-geometri: projektioner med skjulte linjer fjernet, snit med skravering,
// eksploderet tegning med positionsnumre, stykliste, mål og tolerancer. Alt er vektorstreger i målestok – aldrig et billede af 3D.
// Et ark er en liste af streger/tekster i mm på papiret, og SVG, PDF og DXF laves af den samme liste.
import { add, cross, dot, flade, flyt, ID, norm, punkter, ret, sub } from "./lab-geo.js";
import { mat } from "./lab-mat.js";
import { tal } from "./lab-calc.js";
import { textWidth } from "./svg-pdf.js";
import { produktionsark, traedelark } from "./lab-produktion.js";
const { min, max, abs, floor, ceil, hypot, round, PI, cos, sin, atan2 } = Math;
export const ARK = { A4: [210, 297], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
export const SKALAER = [10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200];
export const skalaNavn = (k) => (k >= 1 ? `${tal(k)}:1` : `1:${tal(1 / k)}`);
export const SYN = { front: { navn: "Set forfra", d: [0, 1, 0], u: [0, 0, 1] }, bag: { navn: "Set bagfra", d: [0, -1, 0], u: [0, 0, 1] }, venstre: { navn: "Set fra venstre", d: [1, 0, 0], u: [0, 0, 1] }, hoejre: { navn: "Set fra højre", d: [-1, 0, 0], u: [0, 0, 1] }, top: { navn: "Set ovenfra", d: [0, 0, -1], u: [0, 1, 0] }, bund: { navn: "Set nedefra", d: [0, 0, 1], u: [0, -1, 0] }, iso: { navn: "Isometrisk", d: norm([-1, 1, -0.82]), u: null } };
const basis = (s) => { const d = norm(s.d), r = norm(cross(d, s.u || [0, 0, 1])); return { d, r, u: cross(r, d) }; };

/** ISO 286: afvigelser i µm for de pasninger, delene bruger. */
const IT = { H7: [[6, 10, 15, 0], [10, 18, 18, 0], [18, 30, 21, 0], [30, 50, 25, 0], [50, 80, 30, 0], [80, 120, 35, 0]], k6: [[6, 10, 10, 1], [10, 18, 12, 1], [18, 30, 15, 2], [30, 50, 18, 2], [50, 80, 21, 2]] };
export function pasning(d, z) { const r = IT[z]?.find((q) => d > q[0] && d <= q[1]); if (!r) return z; const f = (v) => (v ? `+${(v / 1000).toLocaleString("da-DK", { minimumFractionDigits: 3 })}` : "0"); return `${z} (${f(r[2])}/${f(r[3])})`; }

// ---------------- Projektion med skjulte linjer ----------------
/** ting: [{ legemer, M, at, hel }]. snit = { p, } → plan vinkelret på synsretningen gennem p; hel = delen skæres ikke (aksler, skruer, kiler). */
export function projicer(ting, syn, { snit = null, skjulte = false, felt = 1000 } = {}) {
  const B = basis(syn), P2 = (p) => [dot(p, B.r), dot(p, B.u), dot(p, B.d)], z0 = snit ? dot(snit.p, B.d) + 0.0137 : -1e9;
  const N = ting.map((t) => t.legemer.map((l) => { const s = l.net.pos, ud = new Float32Array(s.length); for (let i = 0; i < s.length; i += 3) ud.set(P2(flyt(t.M, t.at, [s[i], s[i + 1], s[i + 2]])), i); return ud; }));
  if (snit) { const bag = ting.map((t, i) => !t.hel || N[i].some((q) => q.some((v, k) => k % 3 === 2 && v > z0))); ting = ting.filter((_, i) => bag[i]); for (let i = N.length - 1; i >= 0; i--) if (!bag[i]) N.splice(i, 1); }   // hele dele foran snittet er skåret væk
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const t of N) for (const q of t) for (let i = 0; i < q.length; i += 3) { x0 = min(x0, q[i]); x1 = max(x1, q[i]); y0 = min(y0, q[i + 1]); y1 = max(y1, q[i + 1]); }
  const px = max(x1 - x0, y1 - y0, 1e-6) / felt, W = ceil((x1 - x0) / px) + 3, H = ceil((y1 - y0) / px) + 3, Zb = new Float32Array(W * H).fill(1e9), ox = x0 - px * 1.5, oy = y0 - px * 1.5, flader = [];
  const raster = (q, near) => { for (let i = 0; i < q.length; i += 9) { const ax = (q[i] - ox) / px, ay = (q[i + 1] - oy) / px, bx = (q[i + 3] - ox) / px, by = (q[i + 4] - oy) / px, cx = (q[i + 6] - ox) / px, cy = (q[i + 7] - oy) / px, D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (abs(D) < 1e-9) continue; const i0 = max(0, ceil(min(ax, bx, cx) - 0.5)), i1 = min(W - 1, floor(max(ax, bx, cx) - 0.5)), j0 = max(0, ceil(min(ay, by, cy) - 0.5)), j1 = min(H - 1, floor(max(ay, by, cy) - 0.5)), a = q[i + 2], b = q[i + 5] - a, c = q[i + 8] - a; for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) { const X = k + 0.5 - ax, Y = j + 0.5 - ay, s = (X * (cy - ay) - (cx - ax) * Y) / D, t = ((bx - ax) * Y - X * (by - ay)) / D; if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue; const z = a + s * b + t * c, o = j * W + k; if (z >= near && z < Zb[o]) Zb[o] = z; } } };
  ting.forEach((t, ti) => { const near = snit && !t.hel ? z0 : -1e9; for (const q of N[ti]) raster(q, near); if (!snit || t.hel) return;
    N[ti].forEach((q) => { // snitflade: nettets skæring med planen → lukkede kurver
      const S = []; for (let i = 0; i < q.length; i += 9) { const p = [0, 3, 6].map((k) => [q[i + k], q[i + k + 1], q[i + k + 2] - z0]), ud = []; for (let k = 0; k < 3; k++) { const a = p[k], b = p[(k + 1) % 3]; if (a[2] > 0 !== b[2] > 0) { const f = a[2] / (a[2] - b[2]); ud.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] > 0]); } } if (ud.length === 2) S.push(ud[0][2] ? [ud[0], ud[1]] : [ud[1], ud[0]]); }
      if (S.length < 3) return; flader.push({ ti, seg: S });
      for (let j = 0; j < H; j++) { const y = oy + (j + 0.5) * px + 1e-7, X = []; for (const [a, b] of S) if (a[1] > y !== b[1] > y) X.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])); X.sort((a, b) => a - b); for (let k = 0; k + 1 < X.length; k += 2) for (let i = max(0, ceil((X[k] - ox) / px - 0.5)); i <= min(W - 1, floor((X[k + 1] - ox) / px - 0.5)); i++) { const o = j * W + i; if (z0 < Zb[o]) Zb[o] = z0; } } }); });
  const syn1 = [], skj = [], tol = px * 1.6, ser = (x, y, z) => { const i = floor((x - ox) / px), j = floor((y - oy) / px); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = i + a, Y = j + b; if (X < 0 || Y < 0 || X >= W || Y >= H || Zb[Y * W + X] >= z - tol) return true; } return false; };
  const linje = (P, near) => {
    let run = null, art = null; const slut = () => { if (run && run.length > 1) { const l = run.reduce((s, p, i) => (i ? s + hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]) : 0), 0); if (l > px * 2.2) (art ? syn1 : skj).push(ret2(run)); } run = null; };
    for (let i = 0; i + 1 < P.length; i++) { const a = P[i], b = P[i + 1], n = max(1, ceil(hypot(b[0] - a[0], b[1] - a[1]) / px)); if (n === 1 && hypot(b[0] - a[0], b[1] - a[1]) < px * 0.02) continue;
      for (let k = 0; k <= n; k++) { const f = k / n, p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; if (p[2] < near - 1e-6) { slut(); art = null; continue; } const v = ser(...p); if (run && v !== art) { run.push(p); slut(); } if (!run) { run = [p]; art = v; } else if (k === n) run.push(p); else if (run.length > 1 && run.ret) run[run.length - 1] = p; else { run.push(p); run.ret = true; } if (k === n) run.ret = false; } }
    slut();
  };
  ting.forEach((t, ti) => { const near = snit && !t.hel ? z0 : -1e9; t.legemer.forEach((l, li) => {
    for (const k of l.kanter) if (!k.blid && !(t.tand && k.pts.length === 2 && k.pts[0][2] !== k.pts[1][2] && hypot(k.pts[0][0], k.pts[0][1]) < t.tand.d / 2 + t.tand.m * 0.9 && hypot(k.pts[0][0], k.pts[0][1]) > t.tand.d / 2 - t.tand.m * 1.4)) linje(k.pts.map((p) => P2(flyt(t.M, t.at, p))), near);
    const q = N[ti][li], K = new Map(); // omrids: hvor overfladen vender fra beskueren (også ved bløde overgange)
    l.net.fid.forEach((f, i) => { const o = i * 9, nz = (q[o + 3] - q[o]) * (q[o + 7] - q[o + 1]) - (q[o + 6] - q[o]) * (q[o + 4] - q[o + 1]), p = [0, 3, 6].map((k) => [q[o + k], q[o + k + 1], q[o + k + 2]]), id = p.map((v) => v.map((x) => round(x * 200)).join()); for (let k = 0; k < 3; k++) { const a = id[k], b = id[(k + 1) % 3], key = a < b ? a + b : b + a, e = K.get(key); if (e) e.n.push(nz); else K.set(key, { n: [nz], p: [p[k], p[(k + 1) % 3]] }); } });
    for (const e of K.values()) if (e.n.length === 2 && e.n[0] > 1e-9 !== e.n[1] > 1e-9) linje(e.p, near);
  }); });
  const kurv = flader.map((f) => ({ ti: f.ti, seg: f.seg.map(([a, b]) => [[a[0], a[1]], [b[0], b[1]]]) }));
  return { streger: saml(syn1), skjulte: skjulte ? saml(skj) : [], snit: kurv, lo: [x0, y0], hi: [x1, y1], P2 };
}
/** Fjerner punkter, der ligger på linjen mellem naboerne – en lige streg bliver til to punkter. */
const ret2 = (P) => { const ud = [P[0]]; for (let i = 1; i + 1 < P.length; i++) { const a = ud.at(-1), b = P[i], c = P[i + 1], x = c[0] - a[0], y = c[1] - a[1], l = hypot(x, y); if (l < 1e-9 || abs((b[0] - a[0]) * y - (b[1] - a[1]) * x) / l > 1e-4) ud.push(b); } ud.push(P.at(-1)); return ud; };
/** Samler korte stykker, der ligger i forlængelse, og fjerner dubletter (to dele med fælles kant). */
function saml(L) {
  const set = new Set(), ud = [], lin = new Map();
  for (const l of L) { const P = l.map((p) => [p[0], p[1]]); if (P.length > 2) { const k = [P[0], P[P.length >> 1], P.at(-1)].map((p) => p.map((v) => round(v * 8)).join()).sort().join("|"); if (!set.has(k)) { set.add(k); ud.push(P); } continue; } let [a, b] = P; const v = ((atan2(b[1] - a[1], b[0] - a[0]) % PI) + PI) % PI, vr = round(v * 2000) % round(PI * 2000), c = -sin(v) * a[0] + cos(v) * a[1], key = `${vr}|${round(c * 10)}`, f = (p) => p[0] * cos(v) + p[1] * sin(v); if (f(a) > f(b)) [a, b] = [b, a]; (lin.get(key) || lin.set(key, []).get(key)).push({ a, b, t0: f(a), t1: f(b) }); }
  for (const G of lin.values()) { G.sort((p, q) => p.t0 - q.t0); let c = null; for (const g of G) { if (c && g.t0 <= c.t1 + 0.02) { if (g.t1 > c.t1) { c.t1 = g.t1; c.b = g.b; } } else { if (c) ud.push([c.a, c.b]); c = { ...g }; } } if (c) ud.push([c.a, c.b]); } return ud;
}

// ---------------- Ark ----------------
const LAG = { synlig: 0.35, skjult: 0.18, maal: 0.18, ramme: 0.5, tynd: 0.18, center: 0.13, skrav: 0.13 };
export class Ark {
  constructor(format = "A3", titel = "") { [this.w, this.h] = ARK[format] || ARK.A3; this.format = format; this.titel = titel; this.p = []; }
  linje(P, lag = "synlig", stil = "") { this.p.push({ t: "l", P, lag, stil }); return this; }
  tekst(s, x, y, st = 3, o = {}) { this.p.push({ t: "t", s: String(s).replace(/[⁴⁶]/g, (c) => ({ "⁴": "^4", "⁶": "^6" })[c]).replace(/[₀-₉]/g, (c) => c.charCodeAt(0) - 0x2080).replace(/ₕ/g, "h"), x, y, st, anker: o.anker || "start", v: o.v || 0, fed: !!o.fed }); return this; }
  cirkel(x, y, r, lag = "maal") { this.p.push({ t: "c", x, y, r, lag }); return this; }
  boks(x, y, w, h, lag = "ramme") { return this.linje([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], lag); }
  svg() {
    const f = (v) => +v.toFixed(3), e = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), D = { skjult: "2.4 1.2", center: "7 1.4 1.4 1.4" }, g = new Map();
    for (const q of this.p) if (q.t === "l") { const k = `${q.lag}|${q.stil}`; g.set(k, (g.get(k) || "") + "M" + q.P.map((p) => `${f(p[0])} ${f(p[1])}`).join("L")); }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" font-family="Helvetica, Arial, sans-serif"><rect x="0" y="0" width="${this.w}" height="${this.h}" fill="#ffffff"/>${[...g].map(([k, d]) => { const [lag, stil] = k.split("|"), da = D[stil || lag]; return `<path d="${d}" fill="none" stroke="#111111" stroke-width="${LAG[lag]}" stroke-linecap="round" stroke-linejoin="round"${da ? ` stroke-dasharray="${da}"` : ""}/>`; }).join("")}${this.p.filter((q) => q.t === "c").map((q) => `<circle cx="${f(q.x)}" cy="${f(q.y)}" r="${f(q.r)}" fill="#ffffff" stroke="#111111" stroke-width="${LAG[q.lag]}"/>`).join("")}${this.p.filter((q) => q.t === "t").map((q) => `<text x="${f(q.x)}" y="${f(q.y)}" font-size="${q.st}" fill="#111111"${q.anker !== "start" ? ` text-anchor="${q.anker}"` : ""}${q.fed ? ' font-weight="bold"' : ""}${q.v ? ` transform="rotate(${q.v} ${f(q.x)} ${f(q.y)})"` : ""}>${e(q.s)}</text>`).join("")}</svg>`;
  }
  dxf() { return dxf(this.p.flatMap((q) => (q.t === "l" ? q.P.slice(1).map((b, i) => ({ t: "LINE", lag: (q.stil || q.lag).toUpperCase(), a: [q.P[i][0], this.h - q.P[i][1]], b: [b[0], this.h - b[1]] })) : q.t === "c" ? [{ t: "CIRCLE", lag: "MAAL", c: [q.x, this.h - q.y], r: q.r }] : [{ t: "TEXT", lag: "TEKST", x: q.x - (q.anker === "middle" ? textWidth(q.s, q.st) / 2 : q.anker === "end" ? textWidth(q.s, q.st) : 0) * cos((q.v * PI) / 180), y: this.h - q.y, st: q.st * 0.72, s: q.s, v: -q.v }]))); }
}
const DXFLAG = { SYNLIG: 7, SKJULT: 8, MAAL: 1, RAMME: 7, TYND: 8, CENTER: 5, SKRAV: 9, TEKST: 7, KONTUR: 7, HULLER: 1, "0": 7 };
const asc = (s) => s.replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/Æ/g, "Ae").replace(/Ø/g, "%%c").replace(/Å/g, "Aa").replace(/×/g, "x").replace(/°/g, "%%d").replace(/±/g, "%%p").replace(/[–—]/g, "-").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/₁/g, "1").replace(/₂/g, "2").replace(/[^\x20-\x7e]/g, "?");
export function dxf(E) {
  const f = (v) => (+v.toFixed(4)).toString(), ud = [0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 9, "$INSUNITS", 70, 4, 0, "ENDSEC", 0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LTYPE", 70, 1, 0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "", 72, 65, 73, 0, 40, 0, 0, "ENDTAB", 0, "TABLE", 2, "LAYER", 70, Object.keys(DXFLAG).length, ...Object.entries(DXFLAG).flatMap(([k, c]) => [0, "LAYER", 2, k, 70, 0, 62, c, 6, "CONTINUOUS"]), 0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES"];
  for (const e of E) { ud.push(0, e.t, 8, e.lag in DXFLAG ? e.lag : "0"); if (e.t === "LINE") ud.push(10, f(e.a[0]), 20, f(e.a[1]), 30, 0, 11, f(e.b[0]), 21, f(e.b[1]), 31, 0); else if (e.t === "TEXT") ud.push(10, f(e.x), 20, f(e.y), 30, 0, 40, f(e.st), 1, asc(e.s), 50, f(e.v || 0)); else { ud.push(10, f(e.c[0]), 20, f(e.c[1]), 30, 0, 40, f(e.r)); if (e.t === "ARC") ud.push(50, f(e.v0), 51, f(e.v1)); } }
  return ud.concat([0, "ENDSEC", 0, "EOF"]).map(String).join("\n") + "\n";
}
/** Delens konturer i 1:1 med rigtige buer – til laserskæring, vandskæring og CNC. null, hvis delen ikke er en plade med ét omrids. */
export function skaereDXF(del) {
  const L = del.legemer[0]; if (del.koeb || del.legemer.length > 1 || L.slags !== "lag" || L.lag.length !== 1 || L.tvaer.length) return null; const q = L.lag[0], g = (r) => (((r * 180) / PI) % 360 + 360) % 360;
  const E = (l, lag) => l.map((s) => { if (!s.c) return { t: "LINE", lag, a: s.a, b: s.b }; const a = g(atan2(s.a[1] - s.c[1], s.a[0] - s.c[0])), b = g(atan2(s.b[1] - s.c[1], s.b[0] - s.c[0])); return { t: "ARC", lag, c: s.c, r: s.r, v0: s.s > 0 ? a : b, v1: s.s > 0 ? b : a }; });
  const ud = E(q.ydre, "KONTUR"); for (const h of q.huller || []) { const c = h[0].c; ud.push(...(c && h.every((s) => s.c && s.r === h[0].r && hypot(s.c[0] - c[0], s.c[1] - c[1]) < 1e-9) ? [{ t: "CIRCLE", lag: "HULLER", c, r: h[0].r }] : E(h, "HULLER"))); } return dxf(ud);
}

// ---------------- Mål ----------------
const pil = (A, x, y, dx, dy) => { const l = 2.4, b = 0.4; A.linje([[x + dx * l - dy * b, y + dy * l + dx * b], [x, y], [x + dx * l + dy * b, y + dy * l - dx * b]], "maal"); };
/** Målkæde. ret "x": P er x-værdier på papiret, målt ved y; "y" omvendt. fra = hvor hjælpelinjerne starter. */
function kaede(A, art, P, V, ved, fra, st = 2.6) {
  let skub = 0;
  for (let i = 0; i + 1 < P.length; i++) { const a = min(P[i], P[i + 1]), b = max(P[i], P[i + 1]), s = V[i], tw = textWidth(s, st), smal = b - a < tw + 2, lille = b - a < 6, niv = smal && i % 2 ? 3.2 : 0; const Q = (u, v) => (art === "x" ? [u, v] : [v, u]);
    A.linje([Q(a - (lille ? 3 : 0), ved), Q(b + (lille ? 3 : 0), ved)], "maal"); const d = lille ? -1 : 1; if (art === "x") { pil(A, a, ved, d, 0); pil(A, b, ved, -d, 0); A.tekst(s, (a + b) / 2, ved - 0.9 - niv, st, { anker: "middle" }); } else { pil(A, ved, a, 0, d); pil(A, ved, b, 0, -d); A.tekst(s, ved - 0.9 - niv, (a + b) / 2, st, { anker: "middle", v: -90 }); } skub++; }
  for (const p of P) A.linje(art === "x" ? [[p, fra + Math.sign(ved - fra)], [p, ved + Math.sign(ved - fra) * 1.4]] : [[fra + Math.sign(ved - fra), p], [ved + Math.sign(ved - fra) * 1.4, p]], "maal"); return skub;
}
/** Placerer en projektion på arket: midten i (cx, cy), skala k. Returnerer omregning fra modelkoordinater til papir. */
function placer(A, pr, cx, cy, k, { skrav = null } = {}) {
  const mx = (pr.lo[0] + pr.hi[0]) / 2, my = (pr.lo[1] + pr.hi[1]) / 2, T = (p) => [cx + (p[0] - mx) * k, cy - (p[1] - my) * k]; for (const l of pr.skjulte) A.linje(l.map(T), "skjult"); for (const l of pr.streger) A.linje(l.map(T), "synlig");
  const nr = new Map(); for (const f of pr.snit) { if (!nr.has(f.ti)) nr.set(f.ti, nr.size); const n = skrav ? skrav(f.ti) : nr.get(f.ti), v = n % 2 ? PI / 4 : (3 * PI) / 4, af = [2.2, 3, 1.6][floor(n / 2) % 3] / k, c = cos(v), s = sin(v), S = f.seg.map((g) => g.map((p) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c])); for (const g of f.seg) A.linje(g.map(T), "synlig");
    const y0 = min(...S.flatMap((g) => [g[0][1], g[1][1]])), y1 = max(...S.flatMap((g) => [g[0][1], g[1][1]])); for (let y = ceil(y0 / af) * af + 1e-6; y < y1; y += af) { const X = []; for (const [a, b] of S) if (a[1] > y !== b[1] > y) X.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])); X.sort((a, b) => a - b); for (let i = 0; i + 1 < X.length; i += 2) if (X[i + 1] - X[i] > af * 0.05) A.linje([X[i], X[i + 1]].map((x) => T([x * c - y * s, x * s + y * c])), "skrav"); } }
  return { T, x0: cx - ((pr.hi[0] - pr.lo[0]) / 2) * k, x1: cx + ((pr.hi[0] - pr.lo[0]) / 2) * k, y0: cy - ((pr.hi[1] - pr.lo[1]) / 2) * k, y1: cy + ((pr.hi[1] - pr.lo[1]) / 2) * k };
}
const str = (pr) => [pr.hi[0] - pr.lo[0], pr.hi[1] - pr.lo[1]];
const skalaTil = (f) => SKALAER.find(f) || SKALAER.at(-1);

export const FELT = 34;
function ramme(A, m) {
  const { w, h } = A, x = 10, b = 10; A.boks(x, b, w - 20, h - 20); const bw = min(180, w - 20), X = w - 10 - bw, Y = h - 10 - FELT; A.boks(X, Y, bw, FELT);
  const s = bw / 180, celle = (cx, cy, cw, ch, navn, v, st = 3) => { A.boks(X + cx * s, Y + cy, cw * s, ch, "tynd").tekst(navn, X + cx * s + 1.2, Y + cy + 2.8, 1.9); let t = String(v ?? ""); while (t && textWidth(t, st) > cw * s - 2.4) t = t.length > 4 ? `${t.replace(/…$/, "").slice(0, -1)}…` : ""; A.tekst(t, X + cx * s + 1.2, Y + cy + ch - 1.6, st, { fed: st > 3.4 }); };
  celle(0, 0, 90, 10, "Projekt", m.projekt); celle(90, 0, 62, 10, "Tegning nr.", m.nr); celle(152, 0, 28, 10, "Revision", m.rev || "A"); celle(0, 10, 90, 12, "Titel", A.titel, 4.2); celle(90, 10, 62, 12, "Materiale", m.materiale || "Se stykliste"); celle(152, 10, 28, 12, "Skala", m.skala || "–", 3.6);
  celle(0, 22, 45, 12, "Tegnet af", m.forfatter || "Jarvis"); celle(45, 22, 45, 12, "Dato", m.dato); celle(90, 22, 62, 12, "Status", m.status || "Foreløbigt skøn"); celle(152, 22, 14, 12, "Ark", m.ark || "1/1"); celle(166, 22, 14, 12, "Enhed", "mm");
  if (w < 250) return;   // tekstark har ingen projektion
  // symbol for europæisk projektion (første vinkel)
  const px = X - 20, py = h - 18; A.linje([[px - 7, py - 2], [px - 7, py + 2], [px, py + 3.4], [px, py - 3.4], [px - 7, py - 2]], "maal").cirkel(px + 7, py, 3.4).cirkel(px + 7, py, 2); A.tekst(m.tolerance || "Generelle tolerancer ISO 2768-mK, hvor intet andet er angivet.", 13, h - 13, 2.4);
}
/** Revisionshistorik i øverste højre hjørne. */
const revisioner = (A, R = []) => { if (!R.length) return; const x = A.w - 10 - 90; A.boks(x, 10, 90, 4 + R.length * 4, "tynd").tekst("Rev.  Dato            Ændring", x + 1.5, 13, 2); R.slice(-4).forEach((r, i) => A.tekst(`${r.rev}      ${r.dato}   ${r.tekst}`.slice(0, 62), x + 1.5, 17 + i * 4, 2.1)); };
const tabel = (A, x, y, kol, raekker, st = 2.4, rh = 4.6) => { let X = x; const W = kol.reduce((s, k) => s + k[1], 0); A.boks(x, y, W, rh * (raekker.length + 1), "tynd"); for (const [navn, w, an] of kol) { A.tekst(navn, an ? X + w - 1.2 : X + 1.2, y + rh - 1.3, st, { fed: true, anker: an ? "end" : "start" }); if (X > x) A.linje([[X, y], [X, y + rh * (raekker.length + 1)]], "tynd"); X += w; } raekker.forEach((r, i) => { A.linje([[x, y + rh * (i + 1)], [x + W, y + rh * (i + 1)]], "tynd"); let q = x; r.forEach((v, j) => { const w = kol[j][1]; let t = String(v ?? ""); while (t && textWidth(t, st) > w - 2) t = t.length > 3 ? `${t.replace(/…$/, "").slice(0, -1)}…` : ""; A.tekst(t, kol[j][2] ? q + w - 1.2 : q + 1.2, y + rh * (i + 2) - 1.3, st, { anker: kol[j][2] ? "end" : "start" }); q += w; }); }); return y + rh * (raekker.length + 1); };
const STYK = [["Pos.", 10], ["Antal", 12, 1], ["Benævnelse", 58], ["Norm / mål (mm)", 52], ["Materiale", 36], ["Vægt kg", 16, 1]], stykRaekker = (s) => s.stykliste.map((r) => [r.pos, r.antal, r.navn, r.norm || r.maal, r.mat, r.samlet == null ? "–" : tal(r.samlet, 3)]);

const ting = (s, offset = null) => s.komp.map((k, i) => ({ legemer: s.dele[k.del].legemer, tand: s.dele[k.del].tand, M: k.M, at: offset ? add(k.at, offset[i]) : k.at, hel: s.dele[k.del].fast || /^(aksel\d|kile|leje-kugle)/.test(k.del) }));
/** Positionsnumre: én ballon pr. slags del, fordelt om tegningen uden at krydse hinanden. */
function balloner(A, s, F, midt) {
  const set = new Map(); s.komp.forEach((k, i) => { const p = midt(k, i); if (!set.has(k.del) || p[1] < set.get(k.del).p[1]) set.set(k.del, { pos: k.pos, p }); });
  const cx = (F.x0 + F.x1) / 2, L = [...set.values()], V = L.filter((b) => b.p[0] < cx), H = L.filter((b) => b.p[0] >= cx); while (V.length > H.length + 1) { V.sort((a, b) => a.p[0] - b.p[0]); H.push(V.pop()); } while (H.length > V.length + 1) { H.sort((a, b) => b.p[0] - a.p[0]); V.push(H.pop()); }
  for (const [G, x] of [[V, F.x0 - 12], [H, F.x1 + 12]]) { G.sort((a, b) => a.p[1] - b.p[1]); const af = max(8, min(16, (F.y1 - F.y0) / max(1, G.length))), y0 = (F.y0 + F.y1) / 2 - (af * (G.length - 1)) / 2; G.forEach((b, i) => { const y = y0 + i * af, d = hypot(b.p[0] - x, b.p[1] - y) || 1; A.linje([[x + ((b.p[0] - x) / d) * 3.4, y + ((b.p[1] - y) / d) * 3.4], b.p], "maal").cirkel(b.p[0], b.p[1], 0.45).cirkel(x, y, 3.4).tekst(b.pos, x, y + 1.05, 3, { anker: "middle" }); }); }
}
const midtAf = (k) => [0, 1, 2].map((j) => (k.lo[j] + k.hi[j]) / 2);
/** Et punkt midt i delens synlige gods (til ballonens pil). */
const greb = (k, del) => { const l = del.legemer.at(-1), p = l.net.pos; let b = 0, bz = -1e9; for (let i = 0; i < p.length; i += 9) { const q = flyt(k.M, k.at, [(p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 1] + p[i + 4] + p[i + 7]) / 3, (p[i + 2] + p[i + 5] + p[i + 8]) / 3]), v = q[2] * 0.82 + q[0] - q[1]; if (v > bz) { bz = v; b = q; } } return b; };

function samlingsark(s, m, format) {
  const A = new Ark(format, `${s.navn} – samling`), T = ting(s), [f, t, v, i] = ["front", "top", "venstre", "iso"].map((k) => projicer(T, SYN[k])), [fw, fh] = str(f), [vw] = str(v), [, th] = str(t), [iw, ih] = str(i), W = A.w - 20, H = A.h - 20 - FELT, k = skalaTil((q) => (fw + vw) * q + 62 <= W * 0.62 && (fh + th) * q + 58 <= H), ki = skalaTil((q) => iw * q <= W * 0.32 && ih * q <= H * 0.62);
  const x = 10 + 26 + (fw * k) / 2, y = 10 + 16 + (fh * k) / 2, F = placer(A, f, x, y, k), V = placer(A, v, F.x1 + 18 + (vw * k) / 2, y, k), O = placer(A, t, x, F.y1 + 28 + (th * k) / 2, k), I = placer(A, i, A.w - 10 - 8 - max((iw * ki) / 2, W * 0.15), 10 + 24 + (ih * ki) / 2, ki);
  for (const [q, n] of [[F, SYN.front.navn], [V, SYN.venstre.navn], [O, SYN.top.navn]]) A.tekst(n, (q.x0 + q.x1) / 2, q.y0 - 4, 2.8, { anker: "middle" }); A.tekst(`Isometrisk, ${skalaNavn(ki)}`, (I.x0 + I.x1) / 2, I.y0 - 4, 2.8, { anker: "middle" });
  kaede(A, "x", [F.x0, F.x1], [tal(fw, 1)], F.y1 + 9, F.y1); kaede(A, "y", [F.y0, F.y1], [tal(fh, 1)], F.x0 - 10, F.x0); kaede(A, "x", [V.x0, V.x1], [tal(vw, 1)], V.y1 + 9, V.y1);
  const info = [...s.info, ["Samlet vægt", `${tal(s.masse)} kg${s.udenVaegt ? ` (uden ${s.udenVaegt} dele uden densitet)` : ""}`]]; let yy = max(I.y1 + 12, 10 + H * 0.62); const xx = A.w - 10 - 100; for (const [n, q] of info.slice(0, 9)) { if (yy > A.h - 14 - FELT) break; A.tekst(n, xx, yy, 2.8).tekst(q, xx + 98, yy, 2.8, { anker: "end" }); yy += 4.6; }
  ramme(A, { ...m, skala: skalaNavn(k) }); revisioner(A, m.revisioner); return A;
}
function snitark(s, m, format) {
  const lod = s.snit?.syn || "front", c = s.lo.map((v, i) => (v + s.hi[i]) / 2), p = s.snit?.p || c, A = new Ark(format, `${s.navn} – snit A-A`), T = ting(s), pr = projicer(T, SYN[lod], { snit: { p } }), [w, h] = str(pr), k = skalaTil((q) => w * q + 40 <= A.w - 20 && h * q + 50 <= A.h - 20 - FELT), F = placer(A, pr, A.w / 2, 10 + (A.h - 20 - FELT) / 2 + 6, k);
  A.tekst("Snit A-A", A.w / 2, F.y0 - 22, 4, { anker: "middle", fed: true }).tekst("Aksler, kiler og skruer vises uskårne", A.w / 2, F.y0 - 17.5, 2.4, { anker: "middle" }); kaede(A, "x", [F.x0, F.x1], [tal(w, 1)], F.y1 + 9, F.y1); kaede(A, "y", [F.y0, F.y1], [tal(h, 1)], F.x0 - 10, F.x0);
  if (s.akser) { const X = s.akser.map((q) => F.T(pr.P2(q))); for (const q of X) A.linje([[q[0], F.y0 - 1], [q[0], F.y1 + 2]], "center"); if (X.length > 1) kaede(A, "x", X.map((q) => q[0]), [tal(hypot(...sub(s.akser[1], s.akser[0])), 2)], F.y0 - 12, F.y0); }
  ramme(A, { ...m, skala: skalaNavn(k) }); return A;
}
export function eksploderetArk(s, off, m, format) {
  const A = new Ark(format, `${s.navn} – eksploderet`), T = ting(s, off), pr = projicer(T, SYN.iso), [w, h] = str(pr), n = s.stykliste.length, tb = STYK.reduce((q, r) => q + r[1], 0), side = A.w >= 420, W = side ? A.w - 20 - tb - 34 : A.w - 54, H = side ? A.h - 20 - 14 : A.h - 20 - FELT - 4.6 * (n + 1) - 14, k = min(W / w, H / h), F = placer(A, pr, 10 + 17 + W / 2, 10 + 7 + H / 2, k), P = (q) => F.T(pr.P2(q));
  s.komp.forEach((c, i) => { if (hypot(...off[i]) < 1) return; const a = midtAf(c), b = add(a, off[i]); A.linje([P(a), P(b)], "center"); });
  balloner(A, s, F, (c, i) => P(add(greb(c, s.dele[c.del]), off[i]))); const y = side ? A.h - 10 - FELT - 4.6 * (n + 1) - 3 : F.y1 + 8; tabel(A, A.w - 10 - tb, max(12, y), STYK, stykRaekker(s)); ramme(A, { ...m, skala: "Ikke i mål" }); return A;
}

/** Tegning af én del: visninger, mål på omrids, trin, huller og pasninger. */
export function delark(s, id, m, format = "A3") {
  const d = s.dele[id], L = d.legemer[0], r = s.stykliste.find((q) => q.del === id), A = new Ark(format, d.navn), lagd = L.slags === "lag", rund = lagd && L.lag.every((q) => q.ydre.every((g) => !g.c || hypot(...g.c) < 1e-6) && q.ydre.some((g) => g.c)) && !d.tand, dim = d.hi.map((v, i) => v - d.lo[i]), aflang = rund || dim[2] > 2.2 * max(dim[0], dim[1]);
  const T = [{ legemer: d.legemer, tand: d.tand, M: ID, at: [0, 0, 0] }], side = { navn: "Set fra siden", d: rund ? [0, -1, 0] : !L.tvaer?.length ? [1, 0, 0] : [L.tvaer[0].dir[0], L.tvaer[0].dir[1], 0], u: null }; let Vz, Vs, info; side.u = [0, 0, 1];
  const ende = projicer(T, { d: [0, 0, -1], u: [0, 1, 0] }, { skjulte: !aflang && dim[2] < 400 }), iso = projicer(T, SYN.iso), W = A.w - 20, H = A.h - 20 - FELT, tol = (D) => { const t = (d.tol || []).find((q) => abs(q.d - D) < 0.01); return t ? ` ${pasning(D, t.z)}` : ""; };
  if (aflang) { // aksen vandret: længden langs x, enden til højre
    const vand = projicer(T, { d: cross([0, 0, 1], cross(side.d, [0, 0, 1])), u: cross([0, 0, 1], side.d).map((v) => -v) }); let pr = vand; const [w, h] = str(pr), [ew, eh] = str(ende), k = skalaTil((q) => w * q + 30 <= W * 0.72 && h * q + 48 <= H * 0.55), ke = skalaTil((q) => ew * q + 24 <= W * 0.24 && eh * q + 30 <= H * 0.5);
    const lz = pr.P2([0, 0, 0])[0] > pr.P2([0, 0, 1])[0]; Vs = placer(A, pr, 10 + 24 + (w * k) / 2, 10 + 34 + (H * 0.55 - 40) / 2, k); const zx = (z) => Vs.T(pr.P2([0, 0, z]))[0]; Vz = placer(A, ende, A.w - 10 - W * 0.13, 10 + 24 + (H * 0.55 - 30) / 2, ke); A.tekst(`Set fra enden, ${skalaNavn(ke)}`, (Vz.x0 + Vz.x1) / 2, Vz.y0 - 4, 2.8, { anker: "middle" }); info = skalaNavn(k);
    A.linje([[Vs.x0 - 5, Vs.T(pr.P2([0, 0, 0]))[1]], [Vs.x1 + 5, Vs.T(pr.P2([0, 0, 0]))[1]]], "center");
    if (rund && L.lag.length > 1) { const G = []; L.lag.forEach((q, i) => { if (q.top && q.h <= 1.5) { if (G.length) G.at(-1).z1 = L.z[i + 1]; else G.push({ z0: L.z[i], z1: L.z[i + 1], D: null }); return; } const g = q.ydre.find((e) => e.c), D = round(g.r * 200) / 100, e = G.at(-1); if (e && (e.D === D || e.D == null)) { e.z1 = L.z[i + 1]; e.D = D; } else G.push({ z0: L.z[i], z1: L.z[i + 1], D }); });
      const X = [zx(G[0].z0), ...G.map((g) => zx(g.z1))], V = G.map((g) => tal(g.z1 - g.z0, 2)); if (lz) { X.reverse(); V.reverse(); } kaede(A, "x", X, V, Vs.y1 + 10, Vs.y1); kaede(A, "x", [Vs.x0, Vs.x1], [tal(dim[2], 2)], Vs.y1 + 18, Vs.y1 + 10); G.forEach((g, i) => { if (g.D == null) return; const x = (zx(g.z0) + zx(g.z1)) / 2, yk = Vs.T(pr.P2([0, 0, 0]))[1] - (g.D / 2) * k, t = `Ø${tal(g.D)}${tol(g.D)}`; A.linje([[x, yk], [x, Vs.y0 - 5]], "maal"); pil(A, x, yk, 0, -1); A.tekst(t, x + 1, Vs.y0 - 6, 2.6, { v: -40 }); });
      const nt = L.lag.map((q, i) => ({ q, i })).filter(({ q }) => q.ydre.some((e) => !e.c)); nt.forEach(({ q, i }, n) => { const b = q.ydre.filter((e) => !e.c), bund = max(...b.map((e) => hypot(e.a[0] - e.b[0], 0))), y = min(...b.flatMap((e) => [e.a[1], e.b[1]])), g = q.ydre.find((e) => e.c); A.tekst(`Kilenot ${n + 1}: ${tal(bund)} P9 bred, ${tal(g.r - y)} mm dyb, ${tal(q.h, 1)} mm lang`, 14, 10 + H * 0.62 + n * 5, 2.8); if (n < 1) A.tekst("Fase 1×45° i enderne", 14, 10 + H * 0.62 + nt.length * 5, 2.8); i++; });
    } else { const Zt = [...new Set((L.tvaer || []).map((t) => +t.z.toFixed(2)))].sort((a, b) => a - b), P = Zt.length && Zt.length < 9 ? [0, ...Zt, dim[2]] : [0, dim[2]], X = P.map(zx), V = P.slice(1).map((z, i) => tal(z - P[i], 1)); if (lz) { X.reverse(); V.reverse(); } if (P.length > 2) kaede(A, "x", X, V, Vs.y1 + 9, Vs.y1); kaede(A, "x", [Vs.x0, Vs.x1], [tal(dim[2], 1)], Vs.y1 + (P.length > 2 ? 17 : 9), Vs.y1); kaede(A, "y", [Vs.y0, Vs.y1], [tal(h, 1)], Vs.x0 - 10, Vs.x0); if (Zt.length) A.tekst(`${L.tvaer.length} × Ø${tal(L.tvaer[0].d)} gennem ${(L.tvaer[0].vaegge || 1) > 1 ? "begge vægge" : "væggen"}`, (Vs.x0 + Vs.x1) / 2, Vs.y0 - 5, 2.8, { anker: "middle" }); }
    kaede(A, "x", [Vz.x0, Vz.x1], [tal(ew, 1)], Vz.y1 + 9, Vz.y1); if (!rund) kaede(A, "y", [Vz.y0, Vz.y1], [tal(eh, 1)], Vz.x0 - 9, Vz.x0);
  } else {
    const sd = projicer(T, side, { skjulte: true }), [w, h] = str(ende), [, sh] = str(sd), sv = projicer(T, { d: [0, 1, 0], u: [0, 0, 1] }, { skjulte: dim[2] < 400 && !d.tand }), k = skalaTil((q) => w * q + 40 <= W * 0.64 && (h + dim[2]) * q + 66 <= H + (w * q < W * 0.4 ? 20 : 0)); info = skalaNavn(k); Vz = placer(A, ende, 10 + 28 + (w * k) / 2, 10 + 24 + (h * k) / 2, k); Vs = placer(A, sv, 10 + 28 + (w * k) / 2, Vz.y1 + 34 + (dim[2] * k) / 2, k); void sh;
    A.tekst("Set ovenfra", (Vz.x0 + Vz.x1) / 2, Vz.y0 - 5, 2.8, { anker: "middle" }); const C = [], tag = new Set(); for (const q of lagd ? L.lag : []) for (const l of [...(q.huller || []), ...(q.oeer || [])]) { const c = l[0].c; if (!c || !l.every((e) => e.c && hypot(e.c[0] - c[0], e.c[1] - c[1]) < 1e-6)) continue; const key = `${round(c[0] * 100)}|${round(c[1] * 100)}|${round(l[0].r * 100)}`; if (!tag.has(key)) { tag.add(key); C.push({ x: c[0], y: c[1], D: round(l[0].r * 200) / 100, z: q.h }); } }
    const G = new Map(); for (const c of C) (G.get(c.D) || G.set(c.D, []).get(c.D)).push(c); const E = [...G].sort((a, b) => b[0] - a[0]); let ly = Vz.y0 + 4; const lx = Vz.x1 + 14;
    for (const [D, l] of E) { const c = [...l].sort((a, b) => b.x - a.x || b.y - a.y)[0], p = Vz.T([c.x, c.y]), dx = lx - p[0], dy = ly - p[1], g = hypot(dx, dy) || 1, q = [p[0] + (dx / g) * (D / 2) * k, p[1] + (dy / g) * (D / 2) * k]; A.linje([[lx + 3, ly], [lx, ly], q], "maal"); pil(A, q[0], q[1], dx / g, dy / g); A.tekst(`${l.length > 1 ? `${l.length} × ` : ""}Ø${tal(D)}${tol(D)}`, lx + 4, ly + 1, 2.8); ly += 6; }
    for (const c of C) if (c.D * k > 1.2) { const p = Vz.T([c.x, c.y]), e = (c.D / 2) * k + 1.4; A.linje([[p[0] - e, p[1]], [p[0] + e, p[1]]], "center").linje([[p[0], p[1] - e], [p[0], p[1] + e]], "center"); }
    const u = (f) => [...new Set(C.map((c) => +c[f].toFixed(3)))].sort((a, b) => a - b), X = u("x"), Y = u("y"); if (X.length && X.length < 11 && !(X.length === 1 && Y.length === 1 && abs(X[0] - (d.lo[0] + d.hi[0]) / 2) < 0.1)) { const P = [d.lo[0], ...X, d.hi[0]]; kaede(A, "x", P.map((x) => Vz.T([x, 0])[0]), P.slice(1).map((x, i) => tal(x - P[i], 1)), Vz.y1 + 8, Vz.y1); } if (Y.length && Y.length < 11 && !(X.length === 1 && Y.length === 1)) { const P = [d.lo[1], ...Y, d.hi[1]]; kaede(A, "y", P.map((y) => Vz.T([0, y])[1]).reverse(), P.slice(1).map((y, i) => tal(y - P[i], 1)).reverse(), Vz.x0 - 8, Vz.x0); }
    kaede(A, "x", [Vz.x0, Vz.x1], [tal(w, 1)], Vz.y1 + 16, Vz.y1 + 8); kaede(A, "y", [Vz.y0, Vz.y1], [tal(h, 1)], Vz.x0 - 16, Vz.x0 - 8); kaede(A, "y", [Vs.y0, Vs.y1], [tal(dim[2], 1)], Vs.x0 - 9, Vs.x0);
    if (lagd && L.lag.length > 1 && L.lag.length < 9) { const z = L.z.map((q) => Vs.T(sv.P2([0, 0, q]))[1]); kaede(A, "y", z, L.lag.map((q) => tal(q.h, 1)), Vs.x1 + 9, Vs.x1); } if (L.tvaer?.length) A.tekst(`${L.tvaer.length} × Ø${tal(L.tvaer[0].d)} på tværs (fødder)`, lx, ly + 1, 2.8);
  }
  const [iw, ih] = str(iso), ki = skalaTil((q) => iw * q <= W * 0.26 && ih * q <= H * 0.34), I = placer(A, iso, A.w - 10 - W * 0.15, A.h - 10 - FELT - 14 - (ih * ki) / 2, ki); A.tekst(`Isometrisk, ${skalaNavn(ki)}`, (I.x0 + I.x1) / 2, I.y1 + 6, 2.6, { anker: "middle" });
  const N = [`Antal: ${r.antal} stk.   Vægt: ${d.masse == null ? "ikke oplyst" : `${tal(d.masse, 3)} kg`}   Rumfang: ${tal(d.volumen / 1000)} cm³`, ...(d.note ? [d.note] : [])]; if (d.tand) N.push(`Modul ${tal(d.tand.m)} · ${d.tand.z} tænder · indgrebsvinkel 20° · delecirkel Ø${tal(d.tand.d)} · topcirkel Ø${tal(d.tand.d + 2 * d.tand.m)} · fodcirkel Ø${tal(d.tand.d - 2.5 * d.tand.m)}`); N.forEach((t, i) => A.tekst(t, 14, A.h - 20 - 4.4 * (N.length - 1 - i), 2.8));
  ramme(A, { ...m, skala: info, materiale: mat(d.mat)?.navn }); return A;
}

// ---------------- Rapport ----------------
/** Tekstark i A4: overskrifter, afsnit og tabeller, der selv skifter side. */
export function rapport(s, vej, m) {
  const ark = []; let A, y; const ny = () => { A = new Ark("A4", `${s.navn} – beregning`); ark.push(A); y = 22; }, plads = (h) => { if (y + h > A.h - 10 - FELT - 4) ny(); }, linjer = (t, st, w) => { const ud = []; let l = ""; for (const o of String(t).split(/\s+/)) { if (l && textWidth(`${l} ${o}`, st) > w) { ud.push(l); l = o; } else l = l ? `${l} ${o}` : o; } if (l) ud.push(l); return ud; }, afs = (t, st = 3, o = {}) => { for (const l of linjer(t, st, 178 - (o.ind || 0))) { plads(st * 1.45); A.tekst(l, 16 + (o.ind || 0), y, st, o); y += st * 1.45; } };
  ny(); afs(s.navn, 6, { fed: true }); y += 1; afs(m.beskrivelse || "", 3); y += 2; afs("Resultaterne er foreløbige. En simulering eller håndberegning godkender ikke en konstruktion. Bærende, elektriske og sikkerhedskritiske dele skal kontrolleres af en fagperson, før de bygges eller bruges.", 3, { fed: true }); y += 3;
  if (s.info.length) { afs("Hoveddata", 4.2, { fed: true }); y += 1; for (const [a, b] of s.info) { plads(5); A.tekst(a, 16, y, 3).tekst(b, 100, y, 3); y += 4.6; } y += 3; } if (s.advarsler.length) { afs("Vær opmærksom på", 4.2, { fed: true }); y += 1; for (const a of s.advarsler) afs(`• ${a}`, 3, { ind: 2 }); y += 3; }
  for (const k of s.regn) { plads(40); A.linje([[16, y - 3], [194, y - 3]], "tynd"); y += 2; const svar = k.ok == null ? "Kan ikke vurderes" : k.ok ? "Opfyldt" : "IKKE OPFYLDT"; A.tekst(k.navn, 16, y, 4, { fed: true }).tekst(k.udnyt == null ? "" : `${svar} · udnyttelse ${tal(k.udnyt * 100, 0)} %`, 194, y, 3, { anker: "end", fed: true }); y += 6; afs(`Inddata: ${k.ind.map((q) => `${q.navn} = ${typeof q.v === "number" ? tal(q.v) : q.v}${q.e ? ` ${q.e}` : ""}`).join("; ")}`); if (k.antag.length) afs(`Antagelser: ${k.antag.join(". ")}.`); afs(`Formel: ${k.formel}`); for (const t of k.trin) afs(t, 3, { ind: 4 }); afs(`Resultat: ${k.res}${k.krav ? `   Krav: ${k.krav}` : ""}`, 3, { fed: true }); afs(`Status: ${k.status === "simuleret" ? "Numerisk simuleret" : "Foreløbigt skøn"}. Kilder: ${k.kilder.join("; ")}`, 2.6); y += 4; }
  if (vej?.length) { plads(30); afs("Samlevejledning", 4.6, { fed: true }); y += 1; vej.forEach((t, i) => afs(`${i + 1}. ${t.tekst}`)); }
  ark.forEach((a, i) => ramme(a, { ...m, skala: "–", materiale: "–", ark: `${i + 1}/${ark.length}` })); return ark;
}
function styklisteark(s, m) { const A = new Ark("A3", `${s.navn} – stykliste`), k = [["Pos.", 12], ["Antal", 14, 1], ["Benævnelse", 84], ["Norm", 88], ["Mål (mm)", 58], ["Materiale", 60], ["Vægt/stk kg", 24, 1], ["I alt kg", 24, 1], ["Slags", 30]]; tabel(A, 13, 16, k, s.stykliste.map((r) => [r.pos, r.antal, r.navn, r.norm || "–", r.maal, r.mat, r.masse == null ? "–" : tal(r.masse, 3), r.samlet == null ? "–" : tal(r.samlet, 3), r.slags]), 2.8, 5.4); ramme(A, { ...m, skala: "–" }); return A; }

/** Hele tegningssættet: [{ id, navn, ark }]. off = forskydninger fra adskillelsen. kun = ét id (hurtigt til skærmen). */
export function tegningssaet(s, off, meta = {}, { format = "A3", kun = null } = {}) {
  const L = [["samling", "Samling", (m) => samlingsark(s, m, format)], ...(s.snit ? [["snit", "Snit A-A", (m) => snitark(s, m, format)]] : []), ...(off && s.komp.length > 1 ? [["eksploderet", "Eksploderet", (m) => eksploderetArk(s, off, m, format)]] : []), ["stykliste", "Stykliste", (m) => styklisteark(s, m)], ...produktionsark(s, format), ...s.stykliste.filter((r) => r.slags === "Fremstilles").map((r) => [`del-${r.del}`, `${r.pos} ${r.navn}`, (m) => (s.dele[r.del].trae ? traedelark(s, r.del, m, "A3") : delark(s, r.del, m, format === "A4" ? "A4" : "A3"))])];
  return L.map(([id, navn, f], i) => ({ id, navn, ...(kun && kun !== id ? {} : { ark: f({ ...meta, ...(s.bygSelv ? { tolerance: "Tolerancer, hvor intet andet er angivet: kaplængder ± 2 mm, afsætning ± 5 mm." } : {}), nr: `${meta.nr || "JEL"}-${String(i + 1).padStart(3, "0")}`, ark: `${i + 1}/${L.length}` }) }) })).filter((q) => !kun || q.id === kun || kun === "liste");
}
/** Byggestenene til ark i andre filer (lab-produktion.js). */
export const intern = { ramme, tabel, kaede, placer, ting, skalaTil, str, pil };
export { flade, punkter, ret };
