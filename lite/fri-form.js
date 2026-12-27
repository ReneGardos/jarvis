// Huse med skrå vægge: omrids, areal, tag, rum og hjørner i alle vinkler. Rene funktioner uden import, så kernen (cad.js, roof3d.js, cad-plan.js) kan bruge dem.
// Alt her træder kun i kraft, når en væg er skrå – retvinklede huse regnes præcis som før. Mål i mm, polygoner mod uret.
const TOL = 5, r1 = (v) => Math.round(v * 10) / 10, kryds = (a, b) => a[0] * b[1] - a[1] * b[0], pk = (a, b) => a[0] * b[0] + a[1] * b[1], minus = (a, b) => [a[0] - b[0], a[1] - b[1]], afst = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const enhed = (a, b) => { const d = minus(b, a), l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l]; }, venstre = (u) => [-u[1], u[0]];

export const erSkraa = (w) => Math.abs(w.x1 - w.x2) > TOL && Math.abs(w.y1 - w.y2) > TOL;
const erYder = (w) => w.type === "ext" || (w.type === undefined && (w.thickness || 0) >= 250);
/** Har huset en skrå ydervæg? */
export const harSkraa = (m) => (m?.walls || []).some((w) => erYder(w) && erSkraa(w));
/** Har planen en skrå væg, ude eller inde? */
export const harSkraaVaeg = (m) => (m?.walls || []).some(erSkraa);

export const polyAreal = (P) => P.reduce((s, a, i) => s + kryds(a, P[(i + 1) % P.length]), 0) / 2;
export function iPolygon(P, x, y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > y !== P[j][1] > y && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }
/** Flyt hver kant d mm udad (negativ = indad). Hjørnerne går i gering. d kan være én værdi eller én pr. kant. */
export function forskyd(P, d) {
  const n = P.length, D = Array.isArray(d) ? d : P.map(() => d), U = P.map((p, i) => enhed(p, P[(i + 1) % n])), ud = [];
  for (let i = 0; i < n; i++) { const h = (i + n - 1) % n, a = U[h], b = U[i], na = venstre(a), nb = venstre(b), k = kryds(a, b), pa = [P[i][0] - na[0] * D[h], P[i][1] - na[1] * D[h]], pb = [P[i][0] - nb[0] * D[i], P[i][1] - nb[1] * D[i]]; if (Math.abs(k) < 0.02) { ud.push(pa); if (Math.abs(D[h] - D[i]) > 1) ud.push(pb); continue; } const t = kryds(minus(pb, pa), b) / k; ud.push([pa[0] + a[0] * t, pa[1] + a[1] * t]); }
  return ud;
}
/** Omridset flyttet d ud. Korte kanter i et indadgående hjørne, som udhænget dækker helt, falder væk i stedet for at vende forkert. */
function udhaeng(P, d) {
  let L = P.map((p, i) => { const u = enhed(p, P[(i + 1) % P.length]), n = venstre(u); return { u, p: [p[0] - n[0] * d, p[1] - n[1] * d] }; }), K = forskyd(P, d); if (K.length !== P.length) return K;
  for (let gang = 0; gang < P.length; gang++) {
    const n = L.length, vendt = L.map((l, i) => [pk(minus(K[(i + 1) % n], K[i]), l.u), i]).filter((v) => v[0] < -1).sort((a, b) => a[0] - b[0])[0]; if (!vendt || n <= 3) break;
    L = L.filter((_, i) => i !== vendt[1]); K = L.map((b, i) => { const a = L[(i + L.length - 1) % L.length], k = kryds(a.u, b.u); if (Math.abs(k) < 0.02) return b.p; const t = kryds(minus(b.p, a.p), b.u) / k; return [a.p[0] + a.u[0] * t, a.p[1] + a.u[1] * t]; });
  }
  return K;
}
/** Trekanter i en enkel polygon (øreklipning). → [[i, j, k]] */
export function trekanter(P) {
  const n = P.length, I = polyAreal(P) >= 0 ? P.map((_, i) => i) : P.map((_, i) => n - 1 - i), ud = []; let vagt = 0;
  while (I.length > 3 && vagt++ < 5000) { let fundet = false; for (let q = 0; q < I.length; q++) { const i = I[(q + I.length - 1) % I.length], j = I[q], k = I[(q + 1) % I.length], a = P[i], b = P[j], c = P[k], ar = kryds(minus(b, a), minus(c, a)); if (ar <= 1e-6) { if (Math.abs(ar) <= 1e-6) { I.splice(q, 1); fundet = true; break; } continue; }
    if (I.some((z) => { if (z === i || z === j || z === k) return false; const p = P[z]; return kryds(minus(b, a), minus(p, a)) > 1e-6 && kryds(minus(c, b), minus(p, b)) > 1e-6 && kryds(minus(a, c), minus(p, c)) > 1e-6; })) continue; ud.push([i, j, k]); I.splice(q, 1); fundet = true; break; } if (!fundet) break; }
  if (I.length === 3) ud.push([...I]); return ud;
}

/** Ydervæggenes lukkede omrids i alle vinkler (midterlinjer, mod uret) → { pts, t: vægtykkelse pr. kant } eller null, når væggene ikke danner én ren løkke. */
export function friLoop(m, tving = false) {   // tving: også retvinklede huse
  if (!tving && !harSkraa(m)) return null; const W = m.walls.filter(erYder); if (W.length < 3) return null; const k10 = (v) => Math.round(v / 10) * 10, key = (p) => `${k10(p[0])},${k10(p[1])}`, adj = new Map();
  W.forEach((w, i) => { for (const p of [[w.x1, w.y1], [w.x2, w.y2]]) (adj.get(key(p)) || adj.set(key(p), []).get(key(p))).push(i); }); if ([...adj.values()].some((q) => q.length !== 2)) return null;
  const brugt = new Set(), pts = [], t = []; let i = 0, at = [W[0].x1, W[0].y1];
  for (let n = 0; n < W.length; n++) { const w = W[i]; brugt.add(i); pts.push(at); t.push(w.thickness || 300); at = key([w.x1, w.y1]) === key(at) ? [w.x2, w.y2] : [w.x1, w.y1]; const j = adj.get(key(at)).find((q) => !brugt.has(q)); if (j == null) break; i = j; }
  if (brugt.size !== W.length) return null; let P = pts, T = t; if (polyAreal(P) < 0) { P = [...P].reverse(); T = [...T].reverse(); T.push(T.shift()); }
  for (let q = 0; P.length > 3 && q < P.length; ) { const n = P.length, a = enhed(P[(q + n - 1) % n], P[q]), b = enhed(P[q], P[(q + 1) % n]); if (Math.abs(kryds(a, b)) < 0.004 && pk(a, b) > 0) { T.splice(q, 1); P.splice(q, 1); } else q++; }
  return P.length < 3 || enkelFejl(P) ? null : { pts: P, t: T };
}
/** Krydser polygonen sig selv? */
function enkelFejl(P) { const n = P.length, o = (a, b, c) => Math.sign(kryds(minus(b, a), minus(c, a))); for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const a = P[i], b = P[i + 1], c = P[j], d = P[(j + 1) % n]; if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true; } return false; }

/**
 * Lige skelet: alle kanter trækkes indad med samme fart, og hjørnernes spor er grater, skotrender og rygninger – sådan mødes tagflader med samme hældning.
 * → [{ kant, pts: [[x, y]] }] én flade pr. kant, begyndende med kantens to ender; null hvis det ikke går op.
 */
export function skelet(P0, stille = new Set()) {   // stille: kanter, der ikke bevæger sig (gavle) – taget løber helt ud til dem
  const V = P0.map((_, i) => (stille.has(i) ? 0 : 1)), n = P0.length, P = P0.map((p, i) => [p[0] + 0.31 * Math.sin(i * 12.9898 + 1), p[1] + 0.31 * Math.sin(i * 78.233 + 2)]);   // en tredjedel mm uorden, så to ting aldrig sker på nøjagtig samme tid
  const U = P.map((p, i) => enhed(p, P[(i + 1) % n])), N = U.map(venstre), C = P.map((p, i) => pk(N[i], p)), buer = [];
  const bane = (q) => { const a = N[q.l], b = N[q.r], k = kryds(a, b); if (Math.abs(k) < 1e-7) { const v = Math.max(V[q.l], V[q.r]); q.A = [q.p[0] - a[0] * v * q.t, q.p[1] - a[1] * v * q.t]; q.B = [a[0] * v, a[1] * v]; return q; } const los = (t) => { const x = C[q.l] + V[q.l] * t, y = C[q.r] + V[q.r] * t; return [(x * b[1] - y * a[1]) / k, (a[0] * y - b[0] * x) / k]; }; q.A = los(0); q.B = minus(los(1), q.A); return q; };
  const paa = (q, t) => [q.A[0] + q.B[0] * t, q.A[1] + q.B[1] * t], refleks = (q) => kryds(U[q.l], U[q.r]) < -1e-7, bue = (q, x) => buer.push({ a: q.p, b: x, k: [q.l, q.r] });
  let L = [P.map((p, i) => bane({ p, t: 0, l: (i + n - 1) % n, r: i }))], T = 0;
  for (let vagt = 0; L.length && vagt < 40 * n; vagt++) {
    let e = null;
    L.forEach((S, li) => S.forEach((a, i) => {
      const b = S[(i + 1) % S.length], u = U[a.r], l0 = pk(minus(b.A, a.A), u), l1 = pk(minus(b.B, a.B), u); if (l1 < -1e-12) { const t = Math.max(T, -l0 / l1); if (!e || t < e.t) e = { t, li, i, slags: "kant" }; }
      if (refleks(a)) S.forEach((c, j) => { const k = c.r; if (k === a.l || k === a.r) return; const v = V[k] - pk(N[k], a.B); if (Math.abs(v) < 1e-9) return; const t = (pk(N[k], a.A) - C[k]) / v; if (t < T - 1e-6 || (e && t >= e.t)) return; const x = paa(a, t), d = S[(j + 1) % S.length], s = pk(x, U[k]); if (s < pk(paa(c, t), U[k]) - 0.01 || s > pk(paa(d, t), U[k]) + 0.01) return; e = { t, li, i, j, slags: "del" }; });
    }));
    if (!e || !Number.isFinite(e.t)) return null; T = e.t; const S = L[e.li], a = S[e.i], nye = [];
    if (e.slags === "kant") { const ib = (e.i + 1) % S.length, b = S[ib], x = paa(Math.hypot(...a.B) < Math.hypot(...b.B) ? a : b, T); bue(a, x); bue(b, x); const q = { p: x, t: T, l: a.l, r: b.r }; const R = S.filter((_, z) => z !== e.i && z !== ib), pos = ib > e.i ? e.i : 0; if (ib > e.i) R.splice(pos, 0, q); else R.push(q); nye.push(R); }
    else { const x = paa(a, T); bue(a, x); const c = S[e.j], m = S.length, fra = (i, j) => { const ud = []; for (let z = i; ; z = (z + 1) % m) { ud.push(S[z]); if (z === j) break; } return ud; }; nye.push([{ p: x, t: T, l: a.l, r: c.r }, ...fra((e.j + 1) % m, (e.i + m - 1) % m)], [{ p: x, t: T, l: c.r, r: a.r }, ...fra((e.i + 1) % m, e.j)]); }
    L.splice(e.li, 1); for (const R of nye) { if (R.length === 2) { const [c, d] = R; if (afst(c.p, d.p) > 1e-6) buer.push({ a: c.p, b: d.p, k: [c.l, c.r] }); } else if (R.length > 2) L.push(R.map((q) => (q.A ? q : bane(q)))); }
  }
  if (L.length) return null; const F = [];
  for (let k = 0; k < n; k++) {
    const B = buer.filter((q) => q.k.includes(k)), pts = [P0[k], P0[(k + 1) % n]]; let at = P[(k + 1) % n]; const slut = P[k];
    while (B.length) { let best = null; B.forEach((q, i) => { for (const [a, b] of [[q.a, q.b], [q.b, q.a]]) { const d = afst(a, at); if (!best || d < best.d - 1e-9) best = { d, i, b }; } }); if (best.d > 6) return null; B.splice(best.i, 1); at = best.b; if (afst(at, slut) > 0.01) pts.push(at); }
    const Q = pts.map((p) => [r1(p[0]), r1(p[1])]).filter((p, i, A) => !i || afst(p, A[i - 1]) > 4); if (Q.length > 3 && afst(Q[Q.length - 1], Q[0]) <= 4) Q.pop(); if (Q.length < 3) { if (stille.has(k)) { F.push({ kant: k, pts: Q }); continue; } return null; } F.push({ kant: k, pts: Q });
  }
  const sum = F.reduce((s, f) => s + polyAreal(f.pts), 0), hel = polyAreal(P0); return Math.abs(sum - hel) / hel < 0.004 && F.every((f) => stille.has(f.kant) || polyAreal(f.pts) > 0) ? F : null;
}
/** Hvilke kanter er gavle på et sadeltag? Enderne, hvor huset er dybere, end kanten er lang, og siderne ved kanten løber hver sin vej. To gavle ligger aldrig ved siden af hinanden. */
function gavlkanter(P) {
  const n = P.length, U = P.map((p, i) => enhed(p, P[(i + 1) % n])), l = P.map((p, i) => afst(p, P[(i + 1) % n])), K = [];
  for (let k = 0; k < n; k++) { const v = (k + n - 1) % n, h = (k + 1) % n, N = venstre(U[k]), dyb = Math.max(...P.map((p) => pk(minus(p, P[k]), N))); if (kryds(U[v], U[k]) <= 0.2 || kryds(U[k], U[h]) <= 0.2 || pk(U[v], U[h]) > -0.8 || dyb < l[k] * 0.999 || Math.max(l[v], l[h]) < l[k] * 0.35) continue; K.push({ k, f: dyb / l[k] }); }
  const G = new Set(); for (const { k } of K.sort((a, b) => b.f - a.f)) if (!G.has((k + 1) % n) && !G.has((k + n - 1) % n)) G.add(k); return G;
}

/**
 * Taget på et hus med skrå vægge. base = højden ved tagkanten, OH = udhæng fra væggens midterlinje.
 * → { flader: [{ kant, pts: [[x, y, z]] }], gavle: Set(kanter), kant: omridset med udhæng, z(x, y) } eller null.
 */
export function friTag(m, base, OH, tving = false) {
  const L = friLoop(m, tving); if (!L) return null; const type = m.roof?.type || "flat", K = udhaeng(L.pts, OH); if (polyAreal(K) <= 0 || enkelFejl(K)) return null; const tan = Math.tan(((m.roof?.pitch ?? 30) * Math.PI) / 180), n = K.length, U = K.map((p, i) => enhed(p, K[(i + 1) % n])), N = U.map(venstre); let flader, gavle = new Set(), zAf;
  const fladt = () => { flader = [{ kant: 0, pts: K.map((p) => [r1(p[0]), r1(p[1]), base]) }]; zAf = () => base; };
  if (type === "flat") fladt();
  else if (type === "mono" || type === "shed" || type === "pult") { const X = K.map((p) => p[0]), Y = K.map((p) => p[1]), b = Math.max(...X) - Math.min(...X), d = Math.max(...Y) - Math.min(...Y), q = (m.roof?.ridgeAxis ? m.roof.ridgeAxis === "x" : b >= d) ? 1 : 0, lav = Math.min(...(q ? Y : X)); zAf = (_, p) => base + tan * (p[q] - lav); flader = [{ kant: 0, pts: K.map((p) => [r1(p[0]), r1(p[1]), r1(zAf(null, p))]) }]; }
  else { let F = null; if (type !== "hip") { gavle = gavlkanter(K); F = skelet(K, gavle); } if (!F) { gavle = new Set(); F = skelet(K); } if (!F) return null; zAf = (f, p) => base + tan * Math.max(0, pk(minus(p, K[f.kant]), N[f.kant])); flader = F.filter((f) => !gavle.has(f.kant)).map((f) => ({ kant: f.kant, pts: f.pts.map((p) => [p[0], p[1], r1(zAf(f, p))]) })); }
  const z = (x, y) => { let best = null; for (const f of flader) if (iPolygon(f.pts, x, y)) { const v = zAf(f, [x, y]); if (best == null || v > best) best = v; } if (best != null) return best; for (const f of flader) for (let i = 0; i < f.pts.length; i++) { const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length], l = afst(a, b); if (l < 1) continue; const u = enhed(a, b), s = pk([x - a[0], y - a[1]], u); if (s >= -2 && s <= l + 2 && Math.abs(kryds(u, [x - a[0], y - a[1]])) < 2) return zAf(f, [x, y]); } return null; };
  return { flader, gavle, kant: K, loop: L, type, z };
}
/** Tagets kanter efter slags → { ridge, hip, valley, eave, rake, kant: [{ a, b, out? }] } */
export function tagKanter(T) {
  const ud = {}, add = (k, v) => (ud[k] ||= []).push(v), S = T.flader.flatMap((f, fi) => f.pts.map((a, i) => ({ a, b: f.pts[(i + 1) % f.pts.length], fi, f }))).filter((s) => afst(s.a, s.b) > 20), K = T.kant, n = K.length, taet = (p, q) => afst(p, q) < 9;
  const nv = (f) => { let x = 0, y = 0, z = 0; f.pts.forEach((a, i) => { const b = f.pts[(i + 1) % f.pts.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }); const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }, glat = (f, g) => { const a = nv(f), b = nv(g); return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.988; };   // buede vægge giver en rund tagflade uden grater
  const refl = K.map((p, i) => kryds(enhed(K[(i + n - 1) % n], p), enhed(p, K[(i + 1) % n])) < 0), set = new Set();
  S.forEach((s, i) => { if (set.has(i)) return; const j = S.findIndex((q, z) => z !== i && !set.has(z) && q.fi !== s.fi && ((taet(q.a, s.b) && taet(q.b, s.a)) || (taet(q.a, s.a) && taet(q.b, s.b)))); set.add(i);
    if (j >= 0) { set.add(j); if (glat(s.f, S[j].f)) return; const dz = Math.abs(s.a[2] - s.b[2]) / afst(s.a, s.b), hj = K.findIndex((p) => taet(p, s.a) || taet(p, s.b)); add(hj >= 0 && refl[hj] ? "valley" : dz < 0.02 ? "ridge" : "hip", { a: s.a, b: s.b }); return; }
    const u = enhed(s.a, s.b), k = K.findIndex((p, z) => { const v = enhed(p, K[(z + 1) % n]); return Math.abs(kryds(v, u)) < 0.01 && Math.abs(kryds(v, minus(s.a, p))) < 12 && pk(minus([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], p), v) > -12 && pk(minus([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], K[(z + 1) % n]), v) < 12; }), o = k >= 0 ? venstre(enhed(K[k], K[(k + 1) % n])).map((v) => -v) : [0, 0]; add(T.type === "flat" ? "kant" : T.gavle.has(k) || Math.abs(s.a[2] - s.b[2]) > Math.max(5, afst(s.a, s.b) * 0.02) ? "rake" : "eave",   // en tagfod er altid vandret; to gavle kan stå på samme linje
      { a: s.a, b: s.b, out: o }); });
  return ud;
}
/** Væggen op under taget langs hver kant, i facadens plan: [[x, y, z] × 3–5]. Kun hvor taget er højere end væggen. */
export function gavlflader(T, H) {
  const F = forskyd(T.loop.pts, T.loop.t.map((t) => t / 2)), n = F.length, ud = []; if (F.length !== T.loop.pts.length || T.type === "flat") return ud;
  for (let k = 0; k < n; k++) { const a = F[k], b = F[(k + 1) % n], l = afst(a, b), u = enhed(a, b); if (l < 50) continue; const s = new Set([1, l - 1]); 
    // knæk: hvor kantlinjen krydser en grænse mellem to tagflader
    for (const f of T.flader) f.pts.forEach((p, i) => { const q = f.pts[(i + 1) % f.pts.length], d = minus(q, p), c = kryds(u, d); if (Math.abs(c) < 1e-6) return; const t = kryds(minus(p, a), d) / c, v = kryds(minus(p, a), u) / c; if (v > -0.001 && v < 1.001 && t > 5 && t < l - 5) s.add(t); });
    const pr = [...s].sort((x, y) => x - y).map((t) => { const p = [a[0] + u[0] * t, a[1] + u[1] * t]; return [p[0], p[1], T.z(p[0], p[1]) ?? H]; }).filter((p, i, A) => !i || i === A.length - 1 || afst(p, A[i - 1]) > 8); if (Math.max(...pr.map((p) => p[2])) < H + 3) continue; ud.push({ kant: k, bund: [[a[0], a[1], H], [b[0], b[1], H]], top: pr.map((p) => [r1(p[0]), r1(p[1]), Math.max(H, r1(p[2]))]) }); }
  return ud;
}
/** Omridset som smalle rektangler (til dæk og andet, der regner i rektangler). */
export function strimler(P, trin = 200) {
  // Der deles ved hvert hjørne, så strimlerne tilsammen har præcis samme areal som fladen
  const Y = [...new Set(P.map((p) => Math.round(p[1] * 10) / 10))].sort((a, b) => a - b), B = [], ud = [];
  for (let i = 1; i < Y.length; i++) { const n = Math.max(1, Math.ceil((Y[i] - Y[i - 1]) / trin)), h = (Y[i] - Y[i - 1]) / n; for (let k = 0; k < n; k++) B.push([Y[i - 1] + k * h, k === n - 1 ? Y[i] : Y[i - 1] + (k + 1) * h]); }
  for (const [a0, a1] of B) {
    const y = (a0 + a1) / 2, X = []; P.forEach((a, k) => { const b = P[(k + 1) % P.length]; if (a[1] > y !== b[1] > y) X.push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])); }); X.sort((a, b) => a - b);
    for (let k = 0; k + 1 < X.length; k += 2) if (X[k + 1] - X[k] > 1) { const f = ud.find((r) => Math.abs(r.y1 - a0) < 0.01 && Math.abs(r.x0 - X[k]) < 0.5 && Math.abs(r.x1 - X[k + 1]) < 0.5); if (f) f.y1 = a1; else ud.push({ x0: X[k], x1: X[k + 1], y0: a0, y1: a1 }); }
  }
  return ud;
}

/**
 * Gering i skrå hjørner. → [kStart, kSlut]: siden, der ligger o mm til venstre for væggens midterlinje, rækker k·o mm ud over enden. null, når begge hjørner er rette vinkler.
 */
export function gering(m, w) {
  const W = m?.walls || [], ens = (q) => (q.type === "int") === (w.type === "int") && !!q.facade === !!w.facade, u0 = enhed([w.x1, w.y1], [w.x2, w.y2]), t1 = w.thickness || (w.type === "int" ? 108 : 300); let skaev = false;
  const k = (p, u) => { const N = W.filter((q) => q !== w && ens(q)).flatMap((q) => [[q.x1, q.y1, q.x2, q.y2], [q.x2, q.y2, q.x1, q.y1]].filter((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 8).map((e) => ({ u: enhed([e[0], e[1]], [e[2], e[3]]), t: q.thickness || (q.type === "int" ? 108 : 300) }))); if (N.length !== 1) return null; const c = kryds(u, N[0].u), d = pk(u, N[0].u); if (Math.abs(c) < 0.05) return d > 0 ? 0 : null; if (Math.abs(d) > 0.01) skaev = true; return Math.max(-4, Math.min(4, (d - N[0].t / t1) / c)); };
  const e = k([w.x2, w.y2], u0), s = k([w.x1, w.y1], [-u0[0], -u0[1]]); return skaev || erSkraa(w) ? [s == null ? null : -s, e] : null;
}

/**
 * Rummene som præcise polygoner til væggenes inderside (væggene som en plan graf). → [{ poly, areal m² }]. Bruges, når planen har skrå vægge.
 */
export function rumPolygoner(m) {
  const W = (m?.walls || []).filter((w) => afst([w.x1, w.y1], [w.x2, w.y2]) > 50).map((w) => ({ a: [w.x1, w.y1], b: [w.x2, w.y2], h: (w.thickness || (w.type === "int" ? 108 : 300)) / 2 }));
  // En væg, der stopper ved siden af en anden, føres ind til dens midterlinje
  for (const w of W) for (const e of ["a", "b"]) { const p = w[e]; if (W.some((q) => q !== w && (afst(q.a, p) < 8 || afst(q.b, p) < 8))) continue; const u = enhed(w[e === "a" ? "b" : "a"], p); let best = null; for (const q of W) { if (q === w) continue; const v = enhed(q.a, q.b), c = kryds(u, v); if (Math.abs(c) < 0.1) continue; const t = kryds(minus(q.a, p), v) / c, s = kryds(minus(q.a, p), u) / c; if (Math.abs(t) <= q.h + 80 && s > -q.h - 20 && s < afst(q.a, q.b) + q.h + 20 && (best == null || Math.abs(t) < Math.abs(best))) best = t; } if (best) w[e] = [p[0] + u[0] * best, p[1] + u[1] * best]; }
  const N = [], id = (p) => { let i = N.findIndex((q) => afst(p, q) < 25); if (i < 0) i = N.push(p) - 1; return i; }, E = new Map();
  for (const w of W) { const u = enhed(w.a, w.b), l = afst(w.a, w.b), T = [0, l]; for (const q of W) { if (q === w) continue; const v = enhed(q.a, q.b), c = kryds(u, v); if (Math.abs(c) < 0.02) { for (const p of [q.a, q.b]) { const t = pk(minus(p, w.a), u); if (Math.abs(kryds(u, minus(p, w.a))) < 20 && t > 0 && t < l) T.push(t); } continue; } const t = kryds(minus(q.a, w.a), v) / c, s = kryds(minus(q.a, w.a), u) / c; if (t > -20 && t < l + 20 && s > -20 && s < afst(q.a, q.b) + 20) T.push(Math.max(0, Math.min(l, t))); }
    T.sort((a, b) => a - b); for (let i = 1; i < T.length; i++) { if (T[i] - T[i - 1] < 25) continue; const a = id([w.a[0] + u[0] * T[i - 1], w.a[1] + u[1] * T[i - 1]]), b = id([w.a[0] + u[0] * T[i], w.a[1] + u[1] * T[i]]); if (a !== b) { const k = Math.min(a, b) + "-" + Math.max(a, b); E.set(k, Math.max(E.get(k) || 0, w.h)); } } }
  const nabo = N.map(() => new Set()); for (const k of E.keys()) { const [a, b] = k.split("-").map(Number); nabo[a].add(b); nabo[b].add(a); } for (let i = 0, aendret = true; aendret && i < 999; i++) { aendret = false; nabo.forEach((s, a) => { if (s.size === 1) { const b = [...s][0]; s.clear(); nabo[b].delete(a); aendret = true; } }); }
  const set = new Set(), ud = [];
  nabo.forEach((s, a0) => { for (const b0 of s) { if (set.has(a0 + ">" + b0)) continue; const P = [], H = []; let a = a0, b = b0, vagt = 0; while (!set.has(a + ">" + b) && vagt++ < 2000) { set.add(a + ">" + b); P.push(N[a]); H.push(E.get(Math.min(a, b) + "-" + Math.max(a, b))); const bag = Math.atan2(N[a][1] - N[b][1], N[a][0] - N[b][0]); let best = null; for (const c of nabo[b]) { if (c === a && nabo[b].size > 1) continue; let v = bag - Math.atan2(N[c][1] - N[b][1], N[c][0] - N[b][0]); while (v <= 1e-9) v += 2 * Math.PI; if (!best || v < best.v) best = { v, c }; } a = b; b = best.c; }
    if (P.length < 3 || polyAreal(P) < 3e5) continue; const Q = forskyd(P, H.map((h) => -h)), A = polyAreal(Q); if (A > 3e5) ud.push({ poly: ret(Q).map((p) => [r1(p[0]), r1(p[1])]), areal: A / 1e6 }); } });
  return ud;
}
const ret = (P) => P.filter((p, i) => { const n = P.length, a = P[(i + n - 1) % n], b = P[(i + 1) % n]; return afst(a, p) > 0.5 && Math.abs(kryds(enhed(a, p), enhed(p, b))) > 0.002; });

/** Mål langs de skrå ydervægge, på ydersiden og fra hjørne til hjørne: [{ a, b, x, y, l, rot }]. afstand: hvor langt fra væggen linjen ligger. */
export function skraaMaal(m, afstand = 500) {
  const L = friLoop(m); if (!L) return []; const Y = forskyd(L.pts, L.t.map((t) => t / 2)), n = L.pts.length; if (Y.length !== n) return []; const ud = [];
  const iBue = (p, q) => m.walls.some((w) => w.bue && ((afst([w.x1, w.y1], p) < 12 && afst([w.x2, w.y2], q) < 12) || (afst([w.x1, w.y1], q) < 12 && afst([w.x2, w.y2], p) < 12)));   // buer får deres eget mål
  for (let i = 0; i < n; i++) { const a = Y[i], b = Y[(i + 1) % n], u = enhed(a, b), l = afst(a, b); if (iBue(L.pts[i], L.pts[(i + 1) % n])) continue; if (Math.abs(u[0]) > 0.9999 || Math.abs(u[1]) > 0.9999 || l < 400) continue; const o = [u[1] * afstand, -u[0] * afstand], A = [a[0] + o[0], a[1] + o[1]], B = [b[0] + o[0], b[1] + o[1]]; let rot = (Math.atan2(u[1], u[0]) * 180) / Math.PI; if (rot > 90) rot -= 180; if (rot <= -90) rot += 180; ud.push({ a: A, b: B, x: (A[0] + B[0]) / 2, y: (A[1] + B[1]) / 2, l: Math.round(l), rot }); }
  return ud;
}
