// Billeder → rigtig form. Omridset af tingen findes i hvert billede, og modellen skæres ud af en klods fra alle sider på én gang (forfra, fra siden
// og oppefra). Ét billede kan i stedet pustes op til en figur. Farverne kommer fra billederne. Rene funktioner; kun de sidste bruger skærmen.
const { min, max, abs, sqrt, round, floor, ceil, hypot } = Math;
export const VINKLER = { "": "Vælg side", for: "Forfra", bag: "Bagfra", side: "Fra siden", top: "Oppefra", andet: "Skråt eller tæt på" };
/** Ting med kendt størrelse, der kan ligge ved siden af på billedet (mm). */
export const KENDTE = { kort: ["Betalingskort, lang side", 85.6], kortk: ["Betalingskort, kort side", 53.98], a4: ["A4-ark, lang side", 297], a4k: ["A4-ark, kort side", 210], kr20: ["20-krone", 27], kr10: ["10-krone", 23.35], kr5: ["5-krone", 28.5], kr1: ["1-krone", 20.25] };

// ---------- Hvad er tingen, og hvad er baggrund? ----------
/** Afstand i pixels til nærmeste felt med værdien vil (Felzenszwalb). Ren funktion. */
export function dt2(mask, w, h, vil = 1) {
  const INF = 1e12, D = new Float64Array(w * h), n = max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1); for (let i = 0; i < D.length; i++) D[i] = !!mask[i] === !!vil ? 0 : INF;
  const linje = (m) => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 1; q < m; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = INF; } k = 0; for (let q = 0; q < m; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; } };
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = D[y * w + x]; linje(h); for (let y = 0; y < h; y++) D[y * w + x] = d[y]; } for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = D[y * w + x]; linje(w); for (let x = 0; x < w; x++) D[y * w + x] = sqrt(min(d[x], 1e9)); } return D;
}
const lab = (r, g, b) => { const l = 0.3 * r + 0.59 * g + 0.11 * b; return [l, (r - l) * 1.25, (b - l) * 0.95]; };
/**
 * Omridset af tingen. Baggrunden læres af billedets kant (op til fire farver), og alt, der hænger sammen med kanten og ligner den, er baggrund.
 * følsom 0-100 (50 = automatisk). → { mask, god: 0-1, hvorfor } Ren funktion.
 */
export function omrids(rgba, w, h, følsom = 50) {
  const n = w * h, L = new Float32Array(n * 3); let gennemsigtig = 0; for (let i = 0; i < n; i++) { const a = rgba[i * 4 + 3]; if (a < 40) gennemsigtig++; const q = lab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); L[i * 3] = q[0]; L[i * 3 + 1] = q[1]; L[i * 3 + 2] = q[2]; }
  let ting; if (gennemsigtig > n * 0.04) { ting = new Uint8Array(n); for (let i = 0; i < n; i++) ting[i] = rgba[i * 4 + 3] > 127 ? 1 : 0; } else {
    const K = [], b = max(1, round(min(w, h) * 0.02)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < b || y < b || x >= w - b || y >= h - b) K.push(y * w + x);
    let C = []; const af = (i, c) => { const l = L[i * 3] - c[0]; return hypot(l * (l < 0 ? 0.32 : 0.8), L[i * 3 + 1] - c[1], L[i * 3 + 2] - c[2]); };   // mørkere end baggrunden er ofte bare skygge og tæller mindre end lysere
     C.push([0, 1, 2].map((k) => K.reduce((s, i) => s + L[i * 3 + k], 0) / K.length));
    for (let q = 1; q < 4; q++) { let bi = -1, bd = 14; for (const i of K) { const d = min(...C.map((c) => af(i, c))); if (d > bd) { bd = d; bi = i; } } if (bi < 0) break; C.push([L[bi * 3], L[bi * 3 + 1], L[bi * 3 + 2]]); }
    for (let r = 0; r < 5; r++) { const S = C.map(() => [0, 0, 0, 0]); for (const i of K) { let b0 = 0, bd = 1e9; C.forEach((c, k) => { const d = af(i, c); if (d < bd) { bd = d; b0 = k; } }); const s = S[b0]; s[0] += L[i * 3]; s[1] += L[i * 3 + 1]; s[2] += L[i * 3 + 2]; s[3]++; } C = S.filter((s) => s[3] > K.length * 0.03).map((s) => [s[0] / s[3], s[1] / s[3], s[2] / s[3]]); }
    const D = new Float32Array(n), H = new Float64Array(128); for (let i = 0; i < n; i++) { let d = 1e9; for (const c of C) d = min(d, af(i, c)); D[i] = d; H[min(127, floor(d))]++; }
    let sum = 0; for (let i = 0; i < 128; i++) sum += i * H[i]; let wB = 0, sB = 0, bedst = 0, t = 14; for (let i = 0; i < 128; i++) { wB += H[i]; if (!wB || wB === n) continue; sB += i * H[i]; const v = wB * (n - wB) * (sB / wB - (sum - sB) / (n - wB)) ** 2; if (v > bedst) { bedst = v; t = i + 1; } }
    const std = sqrt(K.reduce((s, i) => s + D[i] ** 2, 0) / K.length), T = min(26, max(8, std * 3), max(8, t * 0.75)) * 1.035 ** (50 - følsom), bag = new Uint8Array(n), kø = []; for (const i of K) if (D[i] < T && !bag[i]) { bag[i] = 1; kø.push(i); }
    for (let q = 0; q < kø.length; q++) { const i = kø[q], x = i % w, y = (i - x) / w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !bag[j] && D[j] < T) { bag[j] = 1; kø.push(j); } }
    ting = new Uint8Array(n); for (let i = 0; i < n; i++) ting[i] = bag[i] ? 0 : 1; { let huller = 0; const set = new Uint8Array(n); for (let i = 0; i < n; i++) { if (!ting[i] || set[i] || D[i] >= T * 0.62) continue; const G = [i]; set[i] = 1; for (let q = 0; q < G.length; q++) { const a = G[q], x = a % w; for (const j of [x > 0 ? a - 1 : -1, x < w - 1 ? a + 1 : -1, a - w, a + w]) if (j >= 0 && j < n && !set[j] && ting[j] && D[j] < T * 0.62) { set[j] = 1; G.push(j); } } if (G.length > n * 0.0012) { for (const a of G) ting[a] = 0; huller++; } } void huller; }   // rigtige huller (en hank) viser baggrunden
    { // kanten på et billede er altid lidt sløret: læg den midt i overgangen, så målene holder
      const R = max(2, round(max(w, h) / 160)), inde = dt2(ting, w, h, 0), væk = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!ting[i] || inde[i] > R) continue; let m = 0; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < w && Y < h) m = max(m, D[Y * w + X]); } if (D[i] < m * 0.5 && D[i] < 60) væk.push(i); } for (const i of væk) ting[i] = 0; }
  }
  { const r = max(1, min(w, h) / 220), ud = dt2(ting, w, h, 1); let m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = ud[i] <= r ? 1 : 0; let ind = dt2(m, w, h, 0); for (let i = 0; i < n; i++) m[i] = ind[i] > 2 * r ? 1 : 0; ind = dt2(m, w, h, 1); for (let i = 0; i < n; i++) m[i] = ind[i] <= r ? 1 : 0; ting = m; }
  const nr = new Int32Array(n).fill(-1), G = []; for (let i = 0; i < n; i++) { if (!ting[i] || nr[i] >= 0) continue; const k = G.length, S = [i]; nr[i] = k; for (let q = 0; q < S.length; q++) { const a = S[q], x = a % w; for (const j of [x > 0 ? a - 1 : -1, x < w - 1 ? a + 1 : -1, a - w, a + w]) if (j >= 0 && j < n && ting[j] && nr[j] < 0) { nr[j] = k; S.push(j); } } G.push(S.length); }
  const stor = G.indexOf(max(0, ...G)), mask = new Uint8Array(n); let areal = 0, kant = 0; for (let i = 0; i < n; i++) if (nr[i] === stor && stor >= 0) { mask[i] = 1; areal++; const x = i % w, y = floor(i / w); if (!x || !y || x === w - 1 || y === h - 1) kant++; }
  const del = areal / n, hvorfor = del < 0.01 ? "Jeg kan ikke skille tingen fra baggrunden. Læg den på et ensfarvet underlag, der har en anden farve." : kant > (w + h) * 0.12 ? "Tingen går ud over billedets kant. Tag billedet lidt længere fra." : del > 0.86 ? "Næsten hele billedet blev taget med. Brug et ensfarvet underlag." : G.filter((x) => x > areal * 0.25).length > 1 ? "Der er flere ting på billedet. Jeg tager den største." : "";
  return { mask, w, h, god: del < 0.01 || del > 0.86 ? 0 : hvorfor ? 0.45 : 1, hvorfor };
}
/** Den mindste kasse om omridset, i pixels: [x0, y0, x1, y1] (x1 og y1 er med). null, hvis der ikke er noget. Ren funktion. */
export function kasseOm({ mask, w, h }) { let a = w, b = h, c = -1, d = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { a = min(a, x); b = min(b, y); c = max(c, x); d = max(d, y); } return c < 0 ? null : [a, b, c, d]; }

// ---------- Mål på billedet ----------
/** Fire hjørner af et kendt rektangel (w × h mm, i rækkefølge rundt) → omregning fra pixel til mm på den flade. Ren funktion. */
export function perspektiv(P, w, h) {
  const M = [[0, 0], [w, 0], [w, h], [0, h]], A = [], b = []; P.forEach(([x, y], i) => { const [u, v] = M[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); });
  for (let i = 0; i < 8; i++) { let p = i; for (let k = i + 1; k < 8; k++) if (abs(A[k][i]) > abs(A[p][i])) p = k; if (abs(A[p][i]) < 1e-12) return null; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; for (let k = 0; k < 8; k++) if (k !== i) { const f = A[k][i] / A[i][i]; if (f) { for (let q = i; q < 8; q++) A[k][q] -= f * A[i][q]; b[k] -= f * b[i]; } } } const H = b.map((v, i) => v / A[i][i]); return (x, y) => { const q = H[6] * x + H[7] * y + 1; return [(H[0] * x + H[1] * y + H[2]) / q, (H[3] * x + H[4] * y + H[5]) / q]; };
}
/**
 * Hvor mange mm er stregen a-b? ref = { a, b, mm } (en streg, man kender) eller { P: 4 hjørner, w, h } (kort eller ark på samme flade). Ren funktion.
 */
export function maalStreg(ref, a, b) { if (!ref) return null; if (ref.P) { const f = perspektiv(ref.P, ref.w, ref.h); if (!f) return null; const p = f(...a), q = f(...b); return hypot(p[0] - q[0], p[1] - q[1]); } const l = hypot(ref.a[0] - ref.b[0], ref.a[1] - ref.b[1]); return l > 0 && ref.mm > 0 ? (hypot(a[0] - b[0], a[1] - b[1]) * ref.mm) / l : null; }
/** Tingens bredde og højde på et billede i mm, når der er sat mål på det. Ren funktion. */
export function kasseMaal(o, ref) { const k = kasseOm(o); if (!k || !ref) return null; const [x0, y0, x1, y1] = [k[0], k[1], k[2] + 1, k[3] + 1], mx = (x0 + x1) / 2, my = (y0 + y1) / 2; return [maalStreg(ref, [x0, my], [x1, my]), maalStreg(ref, [mx, y0], [mx, y1])]; }

/** Bredde, dybde og højde i mm ud fra omridsene og det, man ved. V = { for, side, top }: [bredde px, højde px]. kendt: { w, d, h } i mm. Ren funktion. */
export function stoerrelse(V, kendt = {}) {
  const f = V.for || V.bag, s = V.side, t = V.top; let { w, d, h } = kendt; const r = { wh: f && f[0] / f[1], dh: s && s[0] / s[1], wd: t && t[0] / t[1] };
  for (let i = 0; i < 3; i++) { if (r.wh) { if (w && !h) h = w / r.wh; if (h && !w) w = h * r.wh; } if (r.dh) { if (d && !h) h = d / r.dh; if (h && !d) d = h * r.dh; } if (r.wd) { if (w && !d) d = w / r.wd; if (d && !w) w = d * r.wd; } }
  const gaet = !w && !d && !h; if (gaet) return { ...stoerrelse(V, { h: f || s ? 100 : undefined, w: f || s ? undefined : 100 }), gaet: true }; const uens = r.wh && r.dh && r.wd ? abs(Math.log(r.wd / (r.wh / r.dh))) : 0;
  const k = [w, d, h].filter(Boolean), m = min(...k); return { w: w || d || m, d: d || min(w || h, h || w) * 0.6, h: h || min(w, d) * 0.6, mangler: !d ? "dybde" : !h ? "højde" : !w ? "bredde" : "", uens, gaet: false };
}

// ---------- Fra omrids til rumlig form ----------
/** Omridset skaleret til gitteret n1 × n2: afstand i felter til kanten, negativ indeni. y vendes, så nr. 0 er nederst. Ren funktion. */
export function gitterOmrids(o, n1, n2) {
  const k = kasseOm(o), S = 3, W = n1 * S, H = n2 * S, m = new Uint8Array((W + 2) * (H + 2)), bw = k[2] - k[0] + 1, bh = k[3] - k[1] + 1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[(y + 1) * (W + 2) + x + 1] = o.mask[min(k[3], k[1] + floor(((H - 1 - y + 0.5) / H) * bh)) * o.w + min(k[2], k[0] + floor(((x + 0.5) / W) * bw))];
  const ud = dt2(m, W + 2, H + 2, 1), ind = dt2(m, W + 2, H + 2, 0), D = new Float32Array(n1 * n2), M = new Uint8Array(n1 * n2); for (let y = 0; y < n2; y++) for (let x = 0; x < n1; x++) { const i = (y * S + 2) * (W + 2) + x * S + 2, v = m[i] ? 0.5 - ind[i] : ud[i] - 0.5; D[y * n1 + x] = v / S; M[y * n1 + x] = v < 0 ? 1 : 0; } return { D, M, n1, n2 };
}
/** Strækket i en række, som felt nr. a ligger i → [midt, halv længde]. */
function straek(G) { const ud = new Float32Array(G.n1 * G.n2 * 2); for (let y = 0; y < G.n2; y++) for (let x = 0; x < G.n1; ) { if (!G.M[y * G.n1 + x]) { x++; continue; } let e = x; while (e + 1 < G.n1 && G.M[y * G.n1 + e + 1]) e++; for (let q = x; q <= e; q++) { ud[(y * G.n1 + q) * 2] = (x + e) / 2; ud[(y * G.n1 + q) * 2 + 1] = (e - x + 1) / 2; } x = e + 1; } return ud; }
/** Hvor bred er figuren lige her? Radius af den største cirkel, der dækker feltet og ligger helt inde i figuren. */
function lokalRadius(G) { const { D, n1, n2 } = G, K = new Float32Array(n1 * n2); for (let y = 0; y < n2; y++) for (let x = 0; x < n1; x++) { const r = -D[y * n1 + x]; if (r <= 0) continue; const q = ceil(r); for (let b = max(0, y - q); b <= min(n2 - 1, y + q); b++) for (let a = max(0, x - q); a <= min(n1 - 1, x + q); a++) if ((a - x) ** 2 + (b - y) ** 2 <= r * r + 0.5 && K[b * n1 + a] < r) K[b * n1 + a] = r; } return K; }
/** Den store krop uden tynde udløbere: felter, der dækkes af et kvadrat på mindst halvdelen af det største, der er plads til. */
function kropAf({ M, n1, n2 }) {
  const D = new Int16Array(n1 * n2), at = (x, y) => (x < 0 || y < 0 || x >= n1 || y >= n2 ? 0 : D[y * n1 + x]); let R = 0; for (let y = 0; y < n2; y++) for (let x = 0; x < n1; x++) if (M[y * n1 + x]) D[y * n1 + x] = 1 + min(at(x - 1, y), at(x - 1, y - 1), at(x, y - 1), at(x + 1, y - 1)); for (let y = n2 - 1; y >= 0; y--) for (let x = n1 - 1; x >= 0; x--) if (M[y * n1 + x]) { D[y * n1 + x] = min(D[y * n1 + x], 1 + min(at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1))); R = max(R, D[y * n1 + x]); }
  const k = max(1, ceil(R * 0.5)), S = new Int32Array((n1 + 1) * (n2 + 1)), ud = new Uint8Array(n1 * n2); for (let y = 0; y < n2; y++) for (let x = 0; x < n1; x++) S[(y + 1) * (n1 + 1) + x + 1] = (D[y * n1 + x] >= k ? 1 : 0) + S[y * (n1 + 1) + x + 1] + S[(y + 1) * (n1 + 1) + x] - S[y * (n1 + 1) + x]; for (let y = 0; y < n2; y++) for (let x = 0; x < n1; x++) { if (!M[y * n1 + x]) continue; const a = max(0, x - k + 1), b = max(0, y - k + 1), c = min(n1, x + k), d = min(n2, y + k); ud[y * n1 + x] = S[d * (n1 + 1) + c] - S[b * (n1 + 1) + c] - S[d * (n1 + 1) + a] + S[b * (n1 + 1) + a] > 0 ? 1 : 0; } return ud;
}
/** Tæthed 0-1 i et gitter → afstandsfelt i samme form som en hentet fil (print3d-pro.felt). Ren funktion. */
export function feltAfTaethed(O, N, h, size) {
  const [nx, ny, nz] = N, sz = nx * ny; for (let r = 0; r < 2; r++) for (const [st, n, af] of [[1, nx, (i) => i % nx], [nx, ny, (i) => floor(i / nx) % ny], [sz, nz, (i) => floor(i / sz)]]) { const K = O.slice(); for (let i = 0; i < O.length; i++) { const a = af(i); O[i] = K[i] * 0.5 + (a ? K[i - st] : 0) * 0.25 + (a < n - 1 ? K[i + st] : 0) * 0.25; } }
  // grov afstand længere væk: to gennemløb
  const D = new Float32Array(O.length); for (let i = 0; i < D.length; i++) { const v = (0.5 - O[i]) * 2.6 * h; D[i] = O[i] > 0.02 && O[i] < 0.98 ? v : 1e6; } const pas = (s) => { const L = []; for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const o = x + 3 * y + 9 * z; if (o * s < 0) L.push([x, y, z, hypot(x, y, z) * h]); } for (let q = 0; q < D.length; q++) { const i = s > 0 ? q : D.length - 1 - q; if (O[i] > 0.02 && O[i] < 0.98) continue; const x = i % nx, y = floor(i / nx) % ny, z = floor(i / sz); let b = abs(D[i]); for (const [a, c, e, w] of L) { const X = x + a, Y = y + c, Z = z + e; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; b = min(b, abs(D[X + nx * Y + sz * Z]) + w); } D[i] = b; } }; pas(1); pas(-1);
  let inde = 0; for (let i = 0; i < D.length; i++) { if (O[i] >= 0.98) D[i] = -abs(D[i]); if (D[i] < 0) inde++; if (abs(D[i]) > 2 * h) D[i] *= 0.9; } return { d: D, n: [...N], lo: N.map((v) => (-(v - 1) / 2) * h), h, size: [...size], inde };
}
/**
 * Skær formen ud af en klods efter omridsene. o = { for, bag, side, top } (fra omrids), maal = [w, d, h] mm, rund 0-1 (0 = kantet, 1 = rund
 * mellem siderne). Siden vises, som man ser den fra højre: forsiden til venstre. Ren funktion.
 */
export function skaerUd(o, maal, { rund = 0.8, n = 96 } = {}) {
  const h = max(...maal) / n, G = maal.map((v) => max(3, round(v / h))), N = G.map((v) => v + 8), [nx, ny, nz] = N, F = o.for || o.bag, A = F && gitterOmrids(F, G[0], G[2]), B = o.side && gitterOmrids(o.side, G[1], G[2]), C = o.top && gitterOmrids(o.top, G[0], G[1]), sB = B && straek(B), O = new Float32Array(nx * ny * nz), K = A && lokalRadius(A), krop = A && kropAf(A), sK = A && straek({ M: krop, n1: A.n1, n2: A.n2 }), spejl = !o.for && !!o.bag;
  const kant = (v) => max(0, min(1, 0.5 - v)); for (let z = 0; z < G[2]; z++) for (let y = 0; y < G[1]; y++) for (let x = 0; x < G[0]; x++) {
    let v = -1e3; const xa = spejl ? G[0] - 1 - x : x; if (A) v = max(v, A.D[z * G[0] + xa]); if (B) v = max(v, B.D[z * G[1] + y]); if (C) v = max(v, C.D[y * G[0] + x]); if (v >= 1) continue;
    if (!C && A && B && rund > 0.02 && v < 0.5) { // uden et billede oppefra: kroppen rundes række for række, og tynde dele (en hank) får deres egen tykkelse
      const i = z * G[0] + xa, hy = sB[(z * G[1] + y) * 2 + 1]; if (hy) { const cy = sB[(z * G[1] + y) * 2]; let H; if (krop[i]) { const t = min(1, abs(xa - sK[i * 2]) / sK[i * 2 + 1]); H = hy * (1 - rund * (1 - sqrt(1 - t * t))); } else { const r = K[i], tynd = min(1, rund * 1.4), t = min(1, max(0, -A.D[i]) / max(0.5, rund * r)); H = (hy * (1 - tynd) + min(hy, r * 1.15) * tynd) * (1 - rund * (1 - sqrt(1 - (1 - t) ** 2))); } v = max(v, abs(y - cy) - H); } }
    O[x + 4 + nx * (y + 4) + nx * ny * (z + 4)] = kant(v);
  } return feltAfTaethed(O, N, h, maal);
}
/**
 * Pust ét billede op til en figur. maal = [w, d, h]; flad = kun forsiden (bagsiden plan). dybde = Float32Array 0-1 (1 = tættest på) i samme størrelse
 * som billedet, hvis en model har regnet den ud. lys = gråtoner 0-1, der giver små detaljer i overfladen (detalje 0-1). Ren funktion.
 */
export function pustOp(o, maal, { flad = false, dybde = null, lys = null, detalje = 0.35, n = 110, fyldig = 0.6 } = {}) {
  const h = max(maal[0], maal[2]) / n, G = [max(3, round(maal[0] / h)), max(3, ceil(maal[1] / h)), max(3, round(maal[2] / h))], N = G.map((v) => v + 8), [nx, ny, nz] = N, A = gitterOmrids(o, G[0], G[2]), k = kasseOm(o), O = new Float32Array(nx * ny * nz); let R = 0; for (const v of A.D) R = max(R, -v);
  const læs = (K, x, z) => { let s = 0, c = 0; const px = k[0] + ((x + 0.5) / G[0]) * (k[2] - k[0] + 1), py = k[1] + ((G[2] - 1 - z + 0.5) / G[2]) * (k[3] - k[1] + 1), r = max(0, floor((k[3] - k[1]) / G[2] / 2)); for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const X = floor(px) + a, Y = floor(py) + b; if (X < 0 || Y < 0 || X >= o.w || Y >= o.h || !o.mask[Y * o.w + X]) continue; s += K[Y * o.w + X]; c++; } return c ? s / c : null; };
  let d0 = 1, d1 = 0, U = null; if (dybde) { U = new Float32Array(G[0] * G[2]); const V = []; for (let z = 0; z < G[2]; z++) for (let x = 0; x < G[0]; x++) { const v = A.M[z * G[0] + x] ? læs(dybde, x, z) : null; U[z * G[0] + x] = v ?? NaN; if (v != null) V.push(v); } V.sort((a, b) => a - b); d0 = V[floor(V.length * 0.02)] ?? 0; d1 = V[floor(V.length * 0.99)] ?? 1; }
  let Q = null; if (lys && detalje > 0) { const g = new Float32Array(G[0] * G[2]).fill(0.5); for (let z = 0; z < G[2]; z++) for (let x = 0; x < G[0]; x++) if (A.M[z * G[0] + x]) g[z * G[0] + x] = læs(lys, x, z) ?? 0.5; Q = new Float32Array(g.length); const r = max(2, round(n / 22)); for (let z = 0; z < G[2]; z++) for (let x = 0; x < G[0]; x++) { if (!A.M[z * G[0] + x]) continue; let s = 0, c = 0; for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const X = x + a, Z = z + b; if (X >= 0 && Z >= 0 && X < G[0] && Z < G[2] && A.M[Z * G[0] + X]) { s += g[Z * G[0] + X]; c++; } } Q[z * G[0] + x] = max(-0.25, min(0.25, g[z * G[0] + x] - s / c)); } }
  const T = G[1] / (flad ? 1 : 2), RR = max(2, R * (1.05 - fyldig * 0.75)); for (let z = 0; z < G[2]; z++) for (let x = 0; x < G[0]; x++) {
    const i = z * G[0] + x, e = -A.D[i]; if (e <= -1) continue; const t = min(1, max(0, e) / RR), form = sqrt(max(0, 1 - (1 - t) ** 2)); let foran = T * form, bag = flad ? 0 : T * form; if (U && Number.isFinite(U[i])) { const v = max(0, min(1, (U[i] - d0) / max(1e-6, d1 - d0))); foran = (flad ? 0.18 * G[1] + 0.82 * G[1] * v : T * (0.3 + 0.7 * v)) * min(1, form * 1.6); } if (Q) foran += Q[i] * detalje * T * 0.55 * form; const y0 = flad ? G[1] - 0.5 : (G[1] - 1) / 2, q = max(0, min(1, 0.5 + e));
    for (let y = 0; y < G[1]; y++) { const v = y < y0 ? y0 - y - foran : y - y0 - bag; O[x + 4 + nx * (y + 4) + nx * ny * (z + 4)] = max(0, min(1, 0.5 - v)) * q; }
  } return feltAfTaethed(O, N, h, maal);
}

// ---------- Farver fra billederne ----------
const hex = (c) => "#" + c.map((v) => max(0, min(255, round(v))).toString(16).padStart(2, "0")).join("");
/** Forskel på to farver. Lys og skygge tæller mindre end selve farven: et filament er det samme på skyggesiden. */
const nuance = (a, b) => { const x = lab(...a), y = lab(...b); return ((x[0] - y[0]) * 0.5) ** 2 + ((x[1] - y[1]) * 1.5) ** 2 + ((x[2] - y[2]) * 1.3) ** 2; };
/** De k vigtigste farver i billederne (kun i omridset). P = [[r, g, b]…]. Ren funktion. */
export function palet(P, k = 6) {
  if (!P.length) return [[143, 183, 214]]; let C = [P[0]]; const af = nuance; { const m = [0, 1, 2].map((i) => P.reduce((s, p) => s + p[i], 0) / P.length); C = [m]; }
  while (C.length < k) { let b = null, bd = 700; for (const p of P) { const d = min(...C.map((c) => af(p, c))); if (d > bd) { bd = d; b = p; } } if (!b) break; C.push([...b]); } for (let r = 0; r < 9; r++) { const S = C.map(() => [0, 0, 0, 0]); for (const p of P) { let b = 0, bd = Infinity; C.forEach((c, i) => { const d = af(p, c); if (d < bd) { bd = d; b = i; } }); const s = S[b]; const g = 0.2 + (p[0] + p[1] + p[2]) / 255; for (let i = 0; i < 3; i++) s[i] += p[i] * g; s[3] += g; } C = S.map((s, i) => (s[3] > P.length * 0.004 ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : null)).filter(Boolean); } return C;
}
/**
 * Farve til hvert felt på overfladen: det billede, der ser lige på fladen, bestemmer. S = { for: { rgba, ...omrids }, … }. → { pal: ["#…"], n, lo, h, v } Ren funktion.
 */
export function farver(g, S, k = 6) {
  const [nx, ny, nz] = g.n, sz = nx * ny, V = new Uint8Array(g.d.length), K = {}, prøv = []; for (const [q, o] of Object.entries(S)) if (o) { K[q] = kasseOm(o); for (let i = 0; i < 1600; i++) { const p = floor((i * 0.61803398875 % 1) * o.w * o.h); if (o.mask[p]) prøv.push([o.rgba[p * 4], o.rgba[p * 4 + 1], o.rgba[p * 4 + 2]]); } } const P = palet(prøv, k), W = g.size;
  const hent = (q, u, v) => { const o = S[q], b = K[q]; if (!o || !b) return null; let x = b[0] + u * (b[2] - b[0]), y = b[1] + (1 - v) * (b[3] - b[1]); const cx = (b[0] + b[2]) / 2; for (let i = 0; i < 12; i++) { const p = round(y) * o.w + round(x); if (o.mask[p] && o.mask[round(y) * o.w + round(x + (x < cx ? -1.5 : 1.5))]) return [o.rgba[p * 4], o.rgba[p * 4 + 1], o.rgba[p * 4 + 2]]; x += (cx - x) * 0.09; } const p = round(y) * o.w + round(x); return o.mask[p] ? [o.rgba[p * 4], o.rgba[p * 4 + 1], o.rgba[p * 4 + 2]] : null; };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = x + nx * y + sz * z; if (abs(g.d[i]) > g.h * 2.2) continue; let gx = g.d[i + 1] - g.d[i - 1], gy = g.d[i + nx] - g.d[i - nx], gz = g.d[i + sz] - g.d[i - sz]; const l = hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l; const u = [0, 1, 2].map((j) => max(0, min(1, (g.lo[j] + [x, y, z][j] * g.h) / W[j] + 0.5)));
    const valg = [["for", -gy + 0.12, u[0], u[2]], ["bag", gy + 0.06, 1 - u[0], u[2]], ["side", abs(gx) * 0.96, u[1], u[2]], ["top", gz * 0.92, u[0], u[1]], ["for", 0.02, u[0], u[2]], ["bag", 0.01, 1 - u[0], u[2]], ["side", 0.015, u[1], u[2]], ["top", 0, u[0], u[1]]].filter((q) => S[q[0]]).sort((a, b) => b[1] - a[1]); let c = null; for (const q of valg) if ((c = hent(q[0], q[2], q[3]))) break; if (!c) { V[i] = 1; continue; } let b = 0, bd = Infinity; P.forEach((p, j) => { const d = nuance(c, p); if (d < bd) { bd = d; b = j; } }); V[i] = b + 1;
  } for (let r = 0; r < 3; r++) { const Q = V.slice(), C = new Uint8Array(P.length + 1); for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { const i = x + nx * y + sz * z; if (!Q[i]) continue; C.fill(0); for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = Q[i + a + nx * b + sz * c]; if (v) C[v]++; } let m = V[i]; for (let q = 1; q < C.length; q++) if (C[q] > C[m] + (r ? 0 : 1)) m = q; V[i] = m; } }   // enlige pletter væk: printeren skal ikke skifte farve for ingenting
  return { pal: P.map(hex), n: [...g.n], lo: [...g.lo], h: g.h, size: [...W], v: V };
}
/** Farven i et punkt (nettets egne mål). Ren funktion. */
export function farveVed(f, x, y, z) { const [nx, ny, nz] = f.n, i = [x, y, z].map((v, j) => max(1, min(f.n[j] - 2, round((v - f.lo[j]) / f.h)))); for (let r = 0; r < 3; r++) for (let c = -r; c <= r; c++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { if (max(abs(a), abs(b), abs(c)) !== r) continue; const X = i[0] + a, Y = i[1] + b, Z = i[2] + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const v = f.v[X + nx * Y + nx * ny * Z]; if (v) return f.pal[v - 1]; } return f.pal[0]; }
/** Hvor godt passer modellen med billedet? Overlap mellem to omrids, 0-1. Ren funktion. */
export function overlap(a, b, n = 96) { const A = kasseOm(a), B = kasseOm(b); if (!A || !B) return 0; const fa = (A[2] - A[0] + 1) / (A[3] - A[1] + 1), G = gitterOmrids(a, n, n), H = gitterOmrids(b, n, n), fb = (B[2] - B[0] + 1) / (B[3] - B[1] + 1); let i = 0, u = 0; for (let k = 0; k < n * n; k++) { const x = G.M[k], y = H.M[k]; if (x && y) i++; if (x || y) u++; } return (i / u) * min(fa / fb, fb / fa); }

/** Modellens omrids set forfra, fra siden eller oppefra, så det kan sammenlignes med billedet. m = { pos, tri }. Ren funktion. */
export function silhuetAf(m, vinkel = "for", n = 128) {
  const [a, b] = { for: [0, 2], bag: [0, 2], side: [1, 2], top: [0, 1] }[vinkel] || [0, 2], f = vinkel === "bag" ? -1 : 1, P = m.pos, lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (let i = 0; i < P.length; i += 3) { const u = P[i + a] * f, v = P[i + b]; lo[0] = min(lo[0], u); hi[0] = max(hi[0], u); lo[1] = min(lo[1], v); hi[1] = max(hi[1], v); } const k = (n - 3) / max(hi[0] - lo[0], hi[1] - lo[1], 1e-6), w = ceil((hi[0] - lo[0]) * k) + 3, h = ceil((hi[1] - lo[1]) * k) + 3, mask = new Uint8Array(w * h);
  for (let t = 0; t < m.tri.length; t += 3) { const q = [0, 1, 2].map((j) => { const i = m.tri[t + j] * 3; return [(P[i + a] * f - lo[0]) * k + 1, h - 2 - (P[i + b] - lo[1]) * k]; }), y0 = max(0, floor(min(q[0][1], q[1][1], q[2][1]))), y1 = min(h - 1, ceil(max(q[0][1], q[1][1], q[2][1]))); for (let y = y0; y <= y1; y++) { let l = 1e9, r = -1e9; for (let j = 0; j < 3; j++) { const A = q[j], B = q[(j + 1) % 3]; for (const yy of [y, y + 0.5]) if (A[1] <= yy !== B[1] <= yy) { const x = A[0] + ((B[0] - A[0]) * (yy - A[1])) / (B[1] - A[1]); l = min(l, x); r = max(r, x); } } for (let x = max(0, floor(l + 0.5)); x <= min(w - 1, floor(r + 0.5)); x++) mask[y * w + x] = 1; } } return { mask, w, h };
}

// ---------- Kun i browseren ----------
/** Billed-adresse → { rgba, w, h } i højst px på den lange led. */
export async function pixels(url, px = 640) { const im = await new Promise((ok, no) => { const q = new Image(); q.onload = () => ok(q); q.onerror = () => no(new Error("Billedet kunne ikke læses")); q.src = url; }), r = min(1, px / max(im.width, im.height)), c = document.createElement("canvas"); c.width = max(1, round(im.width * r)); c.height = max(1, round(im.height * r)); const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, c.width, c.height); return { rgba: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; }
/** Alle billeder på ét ark med navn på siden, så AI'en kan se dem i ét kald. ekstra = [["Din model nu", url]]. */
export async function samletArk(F, ekstra = [], px = 1024) {
  const L = [...F.map((f) => [VINKLER[f.vinkel] && f.vinkel ? VINKLER[f.vinkel] : "Billede", f.stor]), ...ekstra]; if (L.length === 1) return L[0][1]; const I = await Promise.all(L.map(([, u]) => new Promise((ok, no) => { const q = new Image(); q.onload = () => ok(q); q.onerror = () => no(new Error("Billedet kunne ikke læses")); q.src = u; }))), k = ceil(sqrt(L.length)), r = ceil(L.length / k), s = floor(px / k), c = document.createElement("canvas"); c.width = k * s; c.height = r * s; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  I.forEach((im, i) => { const q = min(s / im.width, (s - 24) / im.height), X = (i % k) * s, Y = floor(i / k) * s; x.drawImage(im, X + (s - im.width * q) / 2, Y + 24 + (s - 24 - im.height * q) / 2, im.width * q, im.height * q); x.fillStyle = "#111"; x.fillRect(X, Y, s, 22); x.fillStyle = "#fff"; x.font = "600 15px system-ui, sans-serif"; x.fillText(L[i][0], X + 8, Y + 16); }); return c.toDataURL("image/jpeg", 0.82);
}
/** Dybden i ét billede, regnet ud på enheden af en åben model (Depth Anything V2, ca. 25 MB første gang). Billedet forlader ikke enheden. */
let dyb = null;
export async function dybdeAf(url, w, h, status = () => {}) {
  status("Henter dybdemodellen (ca. 25 MB, kun første gang)"); dyb ||= import(/* @vite-ignore */ "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3").then((T) => T.pipeline("depth-estimation", "onnx-community/depth-anything-v2-small", { dtype: "q8", progress_callback: (p) => p?.status === "progress" && p.total && status(`Henter dybdemodellen, ${round((p.loaded / p.total) * 100)} %`) })); let M; try { M = await dyb; } catch (e) { dyb = null; throw e; } status("Regner dybden ud"); const { depth: d } = await M(url), ud = new Float32Array(w * h), c = d.channels || 1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ud[y * w + x] = d.data[(min(d.height - 1, floor(((y + 0.5) / h) * d.height)) * d.width + min(d.width - 1, floor(((x + 0.5) / w) * d.width))) * c] / 255; return ud;
}
