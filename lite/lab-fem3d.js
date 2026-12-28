// Jarvis Labs – 3D-styrkeberegning (FEM) af én del. Delen deles i små kasser (8-knudeelementer med indre bøjningsformer), og ligningerne
// løses med konjugerede gradienter. Lineær statik og laveste egensvingning. Enheder: N, mm, MPa, tonne. Krumme flader bliver til små trin,
// så spændingen helt ude på en runding er et skøn – det står i resultatet.
import { iMaterialet, sub, cross } from "./lab-geo.js";
const { min, max, round, sqrt, abs, hypot, ceil, floor } = Math;

const areal = (L) => { const p = L.net.pos; let A = 0; for (let i = 0; i < p.length; i += 9) A += hypot(...cross([p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]])) / 2; return A; };
/** Snit langs en akse: delens plane flader ligger altid på et snit, så godstykkelser bliver nøjagtige. */
function snit(L, j, h) { const lo = L.lo[j], hi = L.hi[j], P = L.brep.F.filter((f) => f.surf.t === "pl" && abs(abs(f.surf.n[j]) - 1) < 1e-6).map((f) => f.surf.o[j]).sort((a, b) => a - b), Q = [lo]; for (const v of P) if (v - Q.at(-1) > h * 0.3 && hi - v > h * 0.3) Q.push(v); Q.push(hi); const G = [lo]; for (let i = 1; i < Q.length; i++) { const l = Q[i] - Q[i - 1], n = max(1, round(l / h)); for (let k = 1; k <= n; k++) G.push(k === n ? Q[i] : Q[i - 1] + (l * k) / n); } return G; }
const find = (G, v) => { let a = 0, b = G.length - 1; if (v < G[0] || v > G[b]) return -1; while (b - a > 1) { const m = (a + b) >> 1; if (G[m] <= v) a = m; else b = m; } return a; };
/** Kassenet: ca. `maal` elementer. Kasser på en rund kant er kun delvist fyldte; andelen (fr) ganges på stivhed og masse. */
export function kassenet(L, maal = 6000) {
  const h = Math.cbrt(L.volumen / maal), G = [0, 1, 2].map((j) => snit(L, j, h)), n = G.map((g) => g.length - 1), [nx, ny, nz] = n, nr0 = new Int32Array(nx * ny * nz).fill(-1), fr = [], kl = [], Kl = new Map(), str = [], cel = [];
  const andel = (i, j, k, m) => { let c = 0; for (let x = 0; x < m; x++) for (let y = 0; y < m; y++) for (let z = 0; z < m; z++) if (iMaterialet(L, [G[0][i] + ((x + 0.5) / m) * (G[0][i + 1] - G[0][i]), G[1][j] + ((y + 0.5) / m) * (G[1][j + 1] - G[1][j]), G[2][k] + ((z + 0.5) / m) * (G[2][k + 1] - G[2][k])])) c++; return c / m ** 3; };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let f = andel(i, j, k, 2); if (f > 0 && f < 1) f = andel(i, j, k, 4); if (f < 0.12) continue; const s = [G[0][i + 1] - G[0][i], G[1][j + 1] - G[1][j], G[2][k + 1] - G[2][k]], id = s.map((v) => v.toFixed(4)).join(); if (!Kl.has(id)) { Kl.set(id, str.length); str.push(s); } nr0[(k * ny + j) * nx + i] = fr.length; fr.push(f); kl.push(Kl.get(id)); cel.push(i, j, k); }
  const antal = fr.length, nr = new Int32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(-1), K = new Int32Array(antal * 8), xyz = []; let m = 0;
  for (let e = 0; e < antal; e++) for (let q = 0; q < 8; q++) { const a = cel[e * 3] + (q & 1), b = cel[e * 3 + 1] + ((q >> 1) & 1), c = cel[e * 3 + 2] + (q >> 2), g = (c * (ny + 1) + b) * (nx + 1) + a; if (nr[g] < 0) { nr[g] = m++; xyz.push(G[0][a], G[1][b], G[2][c]); } K[e * 8 + q] = nr[g]; }
  return { n, G, h, fyld: nr0, fr: new Float64Array(fr), kl: new Int32Array(kl), str, nr, K, xyz: new Float64Array(xyz), antal, knuder: m };
}
const form = (x, y, z, s) => { const N = []; for (let q = 0; q < 8; q++) { const a = q & 1 ? 1 : -1, b = q & 2 ? 1 : -1, c = q & 4 ? 1 : -1; N.push([(a * (1 + b * y) * (1 + c * z)) / 4 / s[0], (b * (1 + a * x) * (1 + c * z)) / 4 / s[1], (c * (1 + a * x) * (1 + b * y)) / 4 / s[2]]); } return N; };
const Bmat = (dN) => { const n = dN.length, B = Array.from({ length: 6 }, () => new Float64Array(n * 3)); dN.forEach(([x, y, z], i) => { const c = i * 3; B[0][c] = x; B[1][c + 1] = y; B[2][c + 2] = z; B[3][c] = y; B[3][c + 1] = x; B[4][c + 1] = z; B[4][c + 2] = y; B[5][c] = z; B[5][c + 2] = x; }); return B; };
const indre = (x, y, z, s) => [[(-4 * x) / s[0], 0, 0], [0, (-4 * y) / s[1], 0], [0, 0, (-4 * z) / s[2]]];
const elastisk = (E, v) => { const k = E / ((1 + v) * (1 - 2 * v)), G = E / 2 / (1 + v); return (e) => { const t = v * (e[0] + e[1] + e[2]), w = 1 - 2 * v; return [k * (t + w * e[0]), k * (t + w * e[1]), k * (t + w * e[2]), G * e[3], G * e[4], G * e[5]]; }; };
function loesLille(A, R) { const n = A.length, M = A.map((r, i) => [...r, ...R[i]]); for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (abs(M[j][i]) > abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]]; for (let j = 0; j < n; j++) if (j !== i) { const f = M[j][i] / M[i][i]; if (f) for (let q = i; q < M[i].length; q++) M[j][q] -= f * M[i][q]; } } return M.map((r, i) => r.slice(n).map((x) => x / r[i])); }
/** Elementets stivhed. Alle kasser er ens, så den regnes kun én gang. A gengiver de indre former ud fra knudernes flytning. */
export function element(s, E, v) {
  const D = elastisk(E, v), g = 1 / sqrt(3), V = (s[0] * s[1] * s[2]) / 8, uu = Array.from({ length: 24 }, () => new Float64Array(24)), ua = Array.from({ length: 24 }, () => new Float64Array(9)), aa = Array.from({ length: 9 }, () => new Float64Array(9));
  for (let q = 0; q < 8; q++) { const p = [q & 1 ? g : -g, q & 2 ? g : -g, q & 4 ? g : -g], B = Bmat(form(...p, s)), C = Bmat(indre(...p, s)), kol = (M, j) => M.map((r) => r[j]), DB = Array.from({ length: 24 }, (_, j) => D(kol(B, j))), DC = Array.from({ length: 9 }, (_, j) => D(kol(C, j))); const pr = (M, i, S) => { let t = 0; for (let r = 0; r < 6; r++) t += M[r][i] * S[r]; return t * V; }; for (let i = 0; i < 24; i++) { for (let j = 0; j < 24; j++) uu[i][j] += pr(B, i, DB[j]); for (let j = 0; j < 9; j++) ua[i][j] += pr(B, i, DC[j]); } for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) aa[i][j] += pr(C, i, DC[j]); }
  const au = Array.from({ length: 9 }, (_, i) => Array.from({ length: 24 }, (_, j) => ua[j][i])), A = loesLille(aa.map((r) => [...r]), au).map((r) => r.map((x) => -x)), K = new Float64Array(576); for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { let t = uu[i][j]; for (let q = 0; q < 9; q++) t += ua[i][q] * A[q][j]; K[i * 24 + j] = t; } return { K, A, D };
}
/** Knuder på en flade af delen (F = fladens nummer i kernen) med vægt efter areal. */
export function fladeKnuder(L, N, F) {
  const { pos, nor, fid } = L.net, W = new Map(), [nx, ny, nz] = N.n, h = N.h, idx = (p) => p.map((v, i) => find(N.G[i], v)), ok = (c) => c.every((v) => v >= 0) && N.fyld[(c[2] * ny + c[1]) * nx + c[0]] >= 0; void nz;
  fid.forEach((f, t) => {
    if (f !== F) return; const o = t * 9, a = [pos[o], pos[o + 1], pos[o + 2]], u = sub([pos[o + 3], pos[o + 4], pos[o + 5]], a), v = sub([pos[o + 6], pos[o + 7], pos[o + 8]], a), n = [nor[o], nor[o + 1], nor[o + 2]], A = hypot(...cross(u, v)) / 2, m = min(160, max(1, ceil(max(hypot(...u), hypot(...v)) / (h * 0.5)))), S = [];
    for (let i = 0; i < m; i++) for (let j = 0; j < m - i; j++) { const x = (i + 1 / 3) / m, y = (j + 1 / 3) / m; S.push([0, 1, 2].map((q) => a[q] + u[q] * x + v[q] * y)); }
    for (const p of S) for (const d of [0.02, 0.4, 0.9, 1.4]) { const c = idx(p.map((q, i) => q - n[i] * h * d)); if (!ok(c)) continue; const K = []; for (let q = 0; q < 8; q++) { const e = [q & 1 ? 1 : -1, q & 2 ? 1 : -1, q & 4 ? 1 : -1]; if (e[0] * n[0] + e[1] * n[1] + e[2] * n[2] > 0.55) K.push(N.nr[((c[2] + (q >> 2)) * (ny + 1) + c[1] + ((q >> 1) & 1)) * (nx + 1) + c[0] + (q & 1)]); } for (const k of K) W.set(k, (W.get(k) || 0) + A / S.length / K.length); break; }
  }); return W;
}
/** K·u uden at samle en stor matrix. KK = stivhed pr. kassestørrelse. */
function gang(N, KK, u, ud, fast) {
  ud.fill(0); const K = N.K, g = new Int32Array(24), x = new Float64Array(24);
  for (let e = 0; e < N.antal; e++) { const Ke = KK[N.kl[e]], f = N.fr[e]; for (let q = 0; q < 8; q++) { const n = K[e * 8 + q] * 3; for (let j = 0; j < 3; j++) { g[q * 3 + j] = n + j; x[q * 3 + j] = u[n + j] * f; } } for (let i = 0; i < 24; i++) { let t = 0; const r = i * 24; for (let j = 0; j < 24; j += 4) t += Ke[r + j] * x[j] + Ke[r + j + 1] * x[j + 1] + Ke[r + j + 2] * x[j + 2] + Ke[r + j + 3] * x[j + 3]; ud[g[i]] += t; } }
  for (let i = 0; i < ud.length; i++) if (fast[i]) ud[i] = 0;
}
export function cg(N, KK, F, fast, { u = null, tol = 1e-5, maks = 6000, fremdrift = null } = {}) {
  const n = F.length, M = new Float64Array(n), r = new Float64Array(n), z = new Float64Array(n), q = new Float64Array(n); u = u || new Float64Array(n); for (let e = 0; e < N.antal; e++) for (let i = 0; i < 24; i++) M[N.K[e * 8 + ((i / 3) | 0)] * 3 + (i % 3)] += KK[N.kl[e]][i * 25] * N.fr[e];
  gang(N, KK, u, q, fast); let f2 = 0, rz = 0; for (let i = 0; i < n; i++) { r[i] = fast[i] ? 0 : F[i] - q[i]; f2 += fast[i] ? 0 : F[i] ** 2; z[i] = r[i] / M[i]; rz += r[i] * z[i]; } if (!f2) return { u, it: 0, rest: 0 }; const p = Float64Array.from(z), r0 = sqrt(f2); let rest = 1, it = 0;
  for (; it < maks; it++) { gang(N, KK, p, q, fast); let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i]; if (!(pq > 0)) break; const a = rz / pq; let r2 = 0, ny = 0; for (let i = 0; i < n; i++) { u[i] += a * p[i]; r[i] -= a * q[i]; r2 += r[i] * r[i]; z[i] = r[i] / M[i]; ny += r[i] * z[i]; } rest = sqrt(r2) / r0; if (rest < tol) { it++; break; } const b = ny / rz; rz = ny; for (let i = 0; i < n; i++) p[i] = z[i] + b * p[i]; if (fremdrift && it % 20 === 0) fremdrift(rest); }
  return { u, it, rest };
}
const mises = (s) => sqrt(0.5 * ((s[0] - s[1]) ** 2 + (s[1] - s[2]) ** 2 + (s[2] - s[0]) ** 2) + 3 * (s[3] ** 2 + s[4] ** 2 + s[5] ** 2));
/**
 * Regn en del. fast: [fladenumre]; last: [{ F: fladenr, kraft: [x, y, z] N }]; m: { E, rho }; v = tværkontraktion.
 * → { u, sv pr. knude, maksU, maksS (uden for understøtning og last), toppunkt (alle knuder), rest, it }.
 */
export function regnDel(L, { fast, last, m, v = 0.3, maal = 6000, egen = false, tyngde = null, fremdrift = null }) {
  if (!m?.E) throw new Error("Materialet har ingen elasticitetsmodul i kilden, så delen kan ikke beregnes."); if (!fast?.length) throw new Error("Vælg mindst én flade, der holdes fast."); if (!last?.length && !tyngde) throw new Error("Vælg en flade, kraften virker på.");
  const tykkelse = (2 * L.volumen) / areal(L), N = kassenet(L, maal), kasse = N.h, Vn = N.fr.reduce((t, f, e) => t + f * N.str[N.kl[e]][0] * N.str[N.kl[e]][1] * N.str[N.kl[e]][2], 0); if (N.antal > maal * 5 || tykkelse / kasse < 0.9 || abs(Vn / L.volumen - 1) > 0.12) throw new Error("Delen er for tynd i forhold til sin størrelse til 3D-beregningen. Prøv fin beregning. Lange profiler regnes under Simulering.");
  const El = N.str.map((s) => element(s, m.E, v)), KK = El.map((e) => e.K), n = N.knuder * 3, F = new Float64Array(n), sp = new Uint8Array(n), kant = new Uint8Array(N.knuder); let fk = 0;
  for (const f of fast) for (const [k] of fladeKnuder(L, N, f)) { sp[k * 3] = sp[k * 3 + 1] = sp[k * 3 + 2] = 1; kant[k] = 1; fk++; } if (fk < 3) throw new Error("Den fastholdte flade er for lille til nettet. Vælg en større flade eller fin beregning.");
  for (const q of last || []) { const W = fladeKnuder(L, N, q.F), s = [...W.values()].reduce((a, b) => a + b, 0); if (!s) throw new Error("Lastfladen er for lille til nettet. Vælg en større flade eller fin beregning."); for (const [k, w] of W) { for (let j = 0; j < 3; j++) F[k * 3 + j] += (q.kraft[j] * w) / s; kant[k] = 1; } }
  const M = new Float64Array(N.knuder); for (let e = 0; e < N.antal; e++) { const q = N.str[N.kl[e]], w = (N.fr[e] * q[0] * q[1] * q[2] * (m.rho || 0) * 1e-12) / 8; for (let i = 0; i < 8; i++) M[N.K[e * 8 + i]] += w; } if (tyngde) for (let k = 0; k < N.knuder; k++) for (let j = 0; j < 3; j++) F[k * 3 + j] += M[k] * 9810 * tyngde[j];
  const S = cg(N, KK, F, sp, { fremdrift: fremdrift && ((r) => fremdrift(min(0.97, max(0, Math.log10(r) / -5)))) }); if (S.rest > 1e-3 || S.u.some((x) => !Number.isFinite(x))) throw new Error("Beregningen fandt ikke ro. Er delen holdt fast, så den ikke kan dreje?");
  // spændinger i hjørnerne, midlet pr. knude
  const T = new Float64Array(N.knuder * 6), c = new Float64Array(N.knuder), HH = N.str.map((s) => Array.from({ length: 8 }, (_, q) => { const p = [q & 1 ? 1 : -1, q & 2 ? 1 : -1, q & 4 ? 1 : -1]; return [Bmat(form(...p, s)), Bmat(indre(...p, s))]; })), x = new Float64Array(24), a = new Float64Array(9);
  for (let e = 0; e < N.antal; e++) { const el = El[N.kl[e]], H = HH[N.kl[e]], fr = N.fr[e]; for (let q = 0; q < 8; q++) for (let j = 0; j < 3; j++) x[q * 3 + j] = S.u[N.K[e * 8 + q] * 3 + j]; for (let i = 0; i < 9; i++) { a[i] = 0; for (let j = 0; j < 24; j++) a[i] += el.A[i][j] * x[j]; } for (let q = 0; q < 8; q++) { const [B, C] = H[q], eps = B.map((r, i) => { let t = 0; for (let j = 0; j < 24; j++) t += r[j] * x[j]; for (let j = 0; j < 9; j++) t += C[i][j] * a[j]; return t; }), sg = el.D(eps), k = N.K[e * 8 + q]; for (let j = 0; j < 6; j++) T[k * 6 + j] += sg[j] * fr; c[k] += fr; } }
  const sv = new Float64Array(N.knuder), sig = T; let maksU = 0; for (let k = 0; k < N.knuder; k++) { sv[k] = mises([0, 1, 2, 3, 4, 5].map((j) => (sig[k * 6 + j] /= c[k]))); maksU = max(maksU, hypot(S.u[k * 3], S.u[k * 3 + 1], S.u[k * 3 + 2])); }
  // største spænding på overfladen – to kasser væk fra understøtning og last, hvor modellen selv laver falske toppe
  const R = 2.2 * kasse, celle = new Set(); for (let k = 0; k < N.knuder; k++) if (kant[k]) celle.add([0, 1, 2].map((j) => floor(N.xyz[k * 3 + j] / R)).join()); const flade = fintNet(L.net, kasse * 1.6, 36000), paa = paaNet({ N, sv, u: S.u }, flade.pos); let maksS = 0, top = 0; for (let i = 0; i < paa.sv.length; i++) { top = max(top, paa.sv[i]); if (!celle.has([0, 1, 2].map((j) => floor(flade.pos[i * 3 + j] / R)).join())) maksS = max(maksS, paa.sv[i]); } if (!maksS) maksS = top; let hz = null, svaj = null;
  if (egen && m.rho) { let w = new Float64Array(n); for (let k = 0; k < N.knuder; k++) for (let j = 0; j < 3; j++) if (!sp[k * 3 + j]) w[k * 3 + j] = Math.sin(k * 1.7 + j) + 1; let f0 = 0; for (let i = 0; i < 14; i++) { let s = 0; for (let k = 0; k < n; k++) s += w[k] ** 2 * M[(k / 3) | 0]; s = sqrt(s); const G = new Float64Array(n); for (let k = 0; k < n; k++) { w[k] /= s; G[k] = w[k] * M[(k / 3) | 0]; } const y = cg(N, KK, G, sp, { tol: 1e-5, u: i ? w.map((q) => q / (f0 * 2 * Math.PI) ** 2) : null }).u; let r = 0; for (let k = 0; k < n; k++) r += y[k] * G[k]; const f = sqrt(1 / r) / (2 * Math.PI); w = y; fremdrift?.(min(0.99, 0.5 + i / 20)); if (abs(f - f0) < f * 5e-4) { f0 = f; break; } f0 = f; } hz = f0; svaj = w; }
  return { N, flade, paa, u: S.u, sv, sig, maksU, maksS, top, it: S.it, rest: S.rest, hz, svaj, elementer: N.antal, knuder: N.knuder, kasse, tykkelse };
}
/** Deler store trekanter, så farverne kan følge spændingen hen over en flad side. */
export function fintNet(net, kant, loft = 90000) {
  const P = [], Nn = [], st = []; for (let i = 0; i < net.pos.length; i += 9) st.push([[...net.pos.subarray(i, i + 9)], [...net.nor.subarray(i, i + 9)]]);
  while (st.length) { const [p, n] = st.pop(), l = [0, 1, 2].map((k) => { const a = k * 3, b = ((k + 1) % 3) * 3; return hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]); }), k = l.indexOf(max(...l)); if (l[k] <= kant || P.length / 9 + st.length > loft) { P.push(...p); Nn.push(...n); continue; } const a = k * 3, b = ((k + 1) % 3) * 3, c = ((k + 2) % 3) * 3, M = (v) => [0, 1, 2].map((j) => (v[a + j] + v[b + j]) / 2), t = (v, q) => [v[q], v[q + 1], v[q + 2]], mp = M(p), mn = M(n); st.push([[...t(p, a), ...mp, ...t(p, c)], [...t(n, a), ...mn, ...t(n, c)]], [[...mp, ...t(p, b), ...t(p, c)], [...mn, ...t(n, b), ...t(n, c)]]); }
  return { pos: new Float32Array(P), nor: new Float32Array(Nn) };
}
/** Knudeværdier flyttet over på et visningsnet: spænding og flytning i hvert hjørne. */
export function paaNet(R, pos, u = R.u) {
  const N = R.N, [nx, ny, nz] = N.n, sv = new Float32Array(pos.length / 3), ud = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) { const c = [0, 1, 2].map((j) => max(0, find(N.G[j], min(N.G[j].at(-1) - 1e-9, max(N.G[j][0], pos[i + j]))))), p = c.map((q, j) => q + (pos[i + j] - N.G[j][q]) / (N.G[j][q + 1] - N.G[j][q])); let S = 0, W = 0; const U = [0, 0, 0];
    for (let r = 0; r < 3 && !W; r++) for (let z = -r; z <= r + 1; z++) for (let y = -r; y <= r + 1; y++) for (let x = -r; x <= r + 1; x++) { const a = c[0] + x, b = c[1] + y, d = c[2] + z; if (a < 0 || b < 0 || d < 0 || a > nx || b > ny || d > nz) continue; const k = N.nr[(d * (ny + 1) + b) * (nx + 1) + a]; if (k < 0) continue; const w = r ? 1 / (0.05 + hypot(p[0] - a, p[1] - b, p[2] - d) ** 2) : max(0, 1 - abs(p[0] - a)) * max(0, 1 - abs(p[1] - b)) * max(0, 1 - abs(p[2] - d)); if (w <= 1e-6) continue; S += R.sv[k] * w; for (let j = 0; j < 3; j++) U[j] += u[k * 3 + j] * w; W += w; }
    if (W) { sv[i / 3] = S / W; for (let j = 0; j < 3; j++) ud[i + j] = U[j] / W; } } return { sv, u: ud };
}
