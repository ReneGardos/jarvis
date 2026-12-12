// Husets omrids direkte fra luftfotoets pixels (ingen AI): find taget ved adressen, vokse regionen ud efter tagets farve,
// rens den, find husets hovedretning og lav en retvinklet grundplan (også L- og T-huse). Ren funktion på RGBA-data.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * data = RGBA (Uint8ClampedArray, S×S), mpp = meter pr. pixel, seed = [px, py] (adressepunktet), bbrArea = bebygget areal (m²) eller null.
 * Returnerer { ringPx: [[x,y],…] (retvinklet, mod uret i billedkoordinater), area, fill, conf, theta, why[] } eller null.
 */
/**
 * Find tomme hjørner i husets omskrevne rektangel (i det drejede gitter). Et hjørne tæller som "hak", når et tomt felt på mindst
 * 1,2 m × 1,2 m og 4 m² ligger i hjørnet – kanternes støj (få celler) tæller ikke. Returnerer polygonen (u,v i celler) eller null.
 */
export function cornerNotches(M, N, c, s, u0, v0, u1, v1, m) {
  const U = Math.round(u1 - u0), V = Math.round(v1 - v0); if (U < 8 || V < 8) return null;
  const G = new Uint8Array(U * V);
  for (let iv = 0; iv < V; iv++) for (let iu = 0; iu < U; iu++) {
    const u = u0 + iu + 0.5, v = v0 + iv + 0.5, x = Math.round(u * c - v * s - 0.5), y = Math.round(u * s + v * c - 0.5);
    G[iv * U + iu] = x >= 0 && y >= 0 && x < N && y < N ? M[y * N + x] : 0;
  }
  const minS = Math.ceil(1.2 / m), minA = 4 / (m * m), occ = (iu, iv) => G[iv * U + iu];
  // største tomme rektangel i hjørnet: kolonner fra hjørnet, højden = tomme celler fra kanten (tolerer 1 fyldt celle pr. kolonne som støj)
  const corner = (fu, fv) => {
    let best = null, minH = Infinity;
    for (let i = 0; i < U - minS; i++) {
      const iu = fu ? U - 1 - i : i; let h = 0, hit = 0;
      for (let j = 0; j < V; j++) { const iv = fv ? V - 1 - j : j; if (occ(iu, iv)) { if (++hit > 1) break; } h++; }
      h = Math.max(0, h - hit); minH = Math.min(minH, h); if (minH < minS) break;
      const a = (i + 1) * minH; if ((i + 1) >= minS && a >= minA && (!best || a > best.a * 1.02)) best = { a, du: i + 1, dv: minH };
    }
    return best;
  };
  const n = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
  if (!n.some(Boolean)) return null;
  // to hak på samme side må ikke mødes (så er det bare et for stort rektangel) – behold det største
  const fix = (i, j, k) => { if (n[i] && n[j] && n[i][k] + n[j][k] >= (k === "du" ? U : V) - minS) { if (n[i].a >= n[j].a) n[j] = null; else n[i] = null; } };
  fix(0, 1, "du"); fix(3, 2, "du"); fix(0, 3, "dv"); fix(1, 2, "dv");
  if (!n.some(Boolean)) return null;
  const P = (iu, iv) => [u0 + iu, v0 + iv], out = [];
  n[0] ? out.push(P(0, n[0].dv), P(n[0].du, n[0].dv), P(n[0].du, 0)) : out.push(P(0, 0));
  n[1] ? out.push(P(U - n[1].du, 0), P(U - n[1].du, n[1].dv), P(U, n[1].dv)) : out.push(P(U, 0));
  n[2] ? out.push(P(U, V - n[2].dv), P(U - n[2].du, V - n[2].dv), P(U - n[2].du, V)) : out.push(P(U, V));
  n[3] ? out.push(P(n[3].du, V), P(n[3].du, V - n[3].dv), P(0, V - n[3].dv)) : out.push(P(0, V));
  return out;
}

export function segmentHouse(data, S, mpp, seed, { bbrArea = null, searchM = 14, tol = 0.032, step: stepMax = 0.22 } = {}) {
  // 1) nedskaler til ca. 0,2 m/px og glat let
  const f = Math.max(1, Math.round(0.2 / mpp)), N = Math.floor(S / f), m = mpp * f;
  const R = new Float32Array(N * N), G = new Float32Array(N * N), B = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const o = ((y * f + j) * S + (x * f + i)) * 4; r += data[o]; g += data[o + 1]; b += data[o + 2]; c++; }
    R[y * N + x] = r / c; G[y * N + x] = g / c; B[y * N + x] = b / c;
  }
  const blur = (A) => { const o = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0, c = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < N && yy < N) { s += A[yy * N + xx]; c++; } } o[y * N + x] = s / c; } return o; };
  const r = blur(R), g = blur(G), b = blur(B);
  const L = new Float32Array(N * N), cr = new Float32Array(N * N), cg = new Float32Array(N * N), veg = new Uint8Array(N * N);
  for (let k = 0; k < N * N; k++) {
    const s = r[k] + g[k] + b[k] + 1; L[k] = s / 765; cr[k] = r[k] / s; cg[k] = g[k] / s;
    // vegetation: tydeligt grønnere end rød og blå (græs, hæk, træer)
    veg[k] = (2 * g[k] - r[k] - b[k]) > 18 && g[k] > r[k] ? 1 : 0;
  }
  const sx = Math.round(seed[0] / f), sy = Math.round(seed[1] / f), rad = Math.round(searchM / m), maxPx = Math.round(900 / (m * m)), minPx = Math.round(22 / (m * m));

  // 2) region-vækst fra et startpunkt: samme farvetone (kromaticitet), lysstyrke inden for et bredt bånd (to tagflader), ikke vegetation
  const dead = new Uint8Array(N * N);
  const grow = (x0, y0) => {
    const k0 = y0 * N + x0; if (veg[k0]) return null;
    const inR = new Uint8Array(N * N), q = [k0]; inR[k0] = 1;
    let n = 1, mr = cr[k0], mg = cg[k0], mL = L[k0];
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % N, y = (k - x) / N;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        const kk = yy * N + xx; if (inR[kk] || veg[kk]) continue;
        const dc = Math.abs(cr[kk] - mr) + Math.abs(cg[kk] - mg), dL = Math.abs(L[kk] - mL) / (mL + 0.05);
        const step = Math.abs(L[kk] - L[k]) / (L[k] + 0.05);
        if (dc < tol && dL < 0.55 && step < stepMax) {
          inR[kk] = 1; q.push(kk); n++;
          if (n < 4000) { mr += (cr[kk] - mr) / n; mg += (cg[kk] - mg) / n; mL += (L[kk] - mL) / n; }
          if (n > maxPx) { for (const kq of q) dead[kq] = 1; return null; } // flød ud (vej, gårdsplads) – spring disse pixels over fremover
        }
      }
    }
    return n >= minPx ? inR : null;
  };

  // 3) rens: luk huller, åbn tynde forbindelser, behold komponenten ved startpunktet
  const morph = (M, op, it = 1) => { let A = M; for (let t = 0; t < it; t++) { const O = new Uint8Array(N * N); for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const k = y * N + x, v = A[k - 1] + A[k + 1] + A[k - N] + A[k + N] + A[k]; O[k] = op === "e" ? (v === 5 ? 1 : 0) : (v > 0 ? 1 : 0); } A = O; } return A; };
  const fillHoles = (M) => { const out = new Uint8Array(N * N).fill(1), q = []; for (let i = 0; i < N; i++) for (const k of [i, (N - 1) * N + i, i * N, i * N + N - 1]) if (!M[k] && out[k]) { out[k] = 0; q.push(k); } for (let h = 0; h < q.length; h++) { const k = q[h], x = k % N; for (const kk of [x > 0 ? k - 1 : -1, x < N - 1 ? k + 1 : -1, k - N, k + N]) if (kk >= 0 && kk < N * N && !M[kk] && out[kk]) { out[kk] = 0; q.push(kk); } } return out; };
  const keep = (M, k0) => { if (!M[k0]) { let best = -1, bd = 1e9; for (let k = 0; k < N * N; k++) if (M[k]) { const d = Math.hypot(k % N - k0 % N, Math.floor(k / N) - Math.floor(k0 / N)); if (d < bd) { bd = d; best = k; } } if (best < 0) return M; k0 = best; } const O = new Uint8Array(N * N), q = [k0]; O[k0] = 1; for (let h = 0; h < q.length; h++) { const k = q[h], x = k % N; for (const kk of [x > 0 ? k - 1 : -1, x < N - 1 ? k + 1 : -1, k - N, k + N]) if (kk >= 0 && kk < N * N && M[kk] && !O[kk]) { O[kk] = 1; q.push(kk); } } return O; };

  // 4) husets retning: histogram over kantretninger (mod 90°) langs regionens kant
  const orient = (M) => {
    // mindste omskrevne rektangel over kantpixels (robust for både rektangler og L/T-huse)
    const P = [];
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const k = y * N + x; if (M[k] && !(M[k - 1] && M[k + 1] && M[k - N] && M[k + N])) P.push([x, y]); }
    let best = 0, bA = Infinity;
    const test = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s2 = Math.sin(a); let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity; for (const [x, y] of P) { const u = x * c + y * s2, v = -x * s2 + y * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; } return (u1 - u0) * (v1 - v0); };
    for (let d = 0; d < 90; d += 1) { const A = test(d); if (A < bA) { bA = A; best = d; } }
    for (let d = best - 1; d <= best + 1; d += 0.2) { const A = test(d); if (A < bA) { bA = A; best = d; } }
    return (best * Math.PI) / 180;
  };

  // 5) retvinklet omrids: celler på 0,5 m i husets retning, belagt hvis halvt fyldt; kanter kædes sammen
  const outline = (M, th) => {
    const c = Math.cos(th), s = Math.sin(th), pts = [];
    for (let k = 0; k < N * N; k++) if (M[k]) { const x = k % N, y = (k - x) / N; pts.push([x * c + y * s, -x * s + y * c]); }
    const cell = 0.5 / m, us = pts.map((p) => p[0]), vs = pts.map((p) => p[1]), u0 = Math.min(...us), v0 = Math.min(...vs);
    const W = Math.ceil((Math.max(...us) - u0) / cell) + 3, Hh = Math.ceil((Math.max(...vs) - v0) / cell) + 3, cnt = new Float32Array(W * Hh);
    for (const [u, v] of pts) cnt[(Math.floor((v - v0) / cell) + 1) * W + Math.floor((u - u0) / cell) + 1]++;
    const need = cell * cell * 0.38, occ = new Uint8Array(W * Hh); for (let k = 0; k < W * Hh; k++) occ[k] = cnt[k] >= need ? 1 : 0;
    // glat kanten: luk og åbn med 3×3 (fjerner hak og knopper under ca. 1 m, bevarer rette hjørner)
    const gm = (A, dil) => { const O = new Uint8Array(W * Hh); for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) { let any = 0, all = 1; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const v = A[(y + j) * W + x + i]; any |= v; all &= v; } O[y * W + x] = dil ? any : all; } return O; };
    let og = occ; og = gm(gm(og, 1), 0); og = gm(gm(og, 0), 1); og = gm(gm(og, 1), 0);
    for (let k = 0; k < W * Hh; k++) occ[k] = og[k];
    const edges = new Map(), key = (x, y) => x + "," + y, on = (x, y) => x >= 0 && y >= 0 && x < W && y < Hh && occ[y * W + x];
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (on(x, y)) {
      if (!on(x, y - 1)) edges.set(key(x, y), [x + 1, y]);
      if (!on(x + 1, y)) edges.set(key(x + 1, y), [x + 1, y + 1]);
      if (!on(x, y + 1)) edges.set(key(x + 1, y + 1), [x, y + 1]);
      if (!on(x - 1, y)) edges.set(key(x, y + 1), [x, y]);
    }
    let best = null;
    const seen = new Set();
    for (const [k0] of edges) {
      if (seen.has(k0)) continue;
      const ring = []; let k = k0, guard = 0;
      while (!seen.has(k) && guard++ < 20000) { seen.add(k); ring.push(k.split(",").map(Number)); const nx = edges.get(k); if (!nx) break; k = key(nx[0], nx[1]); }
      const clean = ring.filter((p, i) => { const a = ring[(i - 1 + ring.length) % ring.length], bq = ring[(i + 1) % ring.length]; return !((a[0] === p[0] && p[0] === bq[0]) || (a[1] === p[1] && p[1] === bq[1])); });
      const A = Math.abs(clean.reduce((sum, p, i) => { const q2 = clean[(i + 1) % clean.length]; return sum + p[0] * q2[1] - q2[0] * p[1]; }, 0)) / 2;
      if (clean.length >= 4 && (!best || A > best.A)) best = { ring: clean, A };
    }
    if (!best) return null;
    // tilbage til billedkoordinater (fulde pixels)
    const toImg = ([cx, cy]) => { const u = u0 + (cx - 1) * cell, v = v0 + (cy - 1) * cell; return [(u * c - v * s) * f, (u * s + v * c) * f]; };
    return { ring: best.ring.map(toImg), cellsA: best.A * 0.25, occFill: best.A / ((Math.max(...best.ring.map((p) => p[0])) - Math.min(...best.ring.map((p) => p[0]))) * (Math.max(...best.ring.map((p) => p[1])) - Math.min(...best.ring.map((p) => p[1]))) || 1) };
  };

  // 6) prøv flere startpunkter omkring adressen og vælg den mest husagtige region
  const cands = [];
  const step = Math.max(2, Math.round(1.6 / m));
  for (let dy = -rad; dy <= rad; dy += step) for (let dx = -rad; dx <= rad; dx += step) {
    if (dx * dx + dy * dy > rad * rad) continue;
    const x = clamp(sx + dx, 1, N - 2), y = clamp(sy + dy, 1, N - 2), k = y * N + x;
    if (veg[k] || dead[k] || cands.some((c2) => c2.M[k])) continue;
    if (cands.length >= 24) break;
    let M = grow(x, y); if (!M) continue;
    M = keep(morph(morph(fillHoles(M), "e", 2), "d", 3), k); // +1 px: kanten blev blødt op af udglatningen
    const n = M.reduce((s2, v) => s2 + v, 0); if (n < minPx) continue;
    const th = orient(M), o = outline(M, th); if (!o) continue;
    const area = n * m * m;
    let cx = 0, cy = 0; for (let kk = 0; kk < N * N; kk++) if (M[kk]) { cx += kk % N; cy += Math.floor(kk / N); }
    cx /= n; cy /= n;
    const dist = Math.hypot(cx - sx, cy - sy) * m, containsSeed = M[sy * N + sx] === 1;
    // husagtighed: retvinklet fyld, størrelse, nær adressen, BBR-areal
    const bbrFit = bbrArea ? Math.exp(-Math.abs(Math.log(area / bbrArea)) * 2) : 0.6;
    const score = o.occFill * 1.2 + bbrFit * 1.5 + (containsSeed ? 0.6 : 0) - dist / 18 + (area > 60 && area < 400 ? 0.3 : 0);
    cands.push({ M, th, o, area, dist, score, bbrFit, containsSeed });
  }
  if (!cands.length) return null;
  const best = cands.sort((a, b2) => b2.score - a.score)[0];
  // Næsten rektangulært: brug det mindste omskrevne rektangel direkte. Ellers skaleres cellernes omrids til regionens areal.
  {
    const c = Math.cos(best.th), s2 = Math.sin(best.th); let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, n = 0;
    for (let k = 0; k < N * N; k++) if (best.M[k]) { const x = k % N, y = (k - x) / N, u = x * c + y * s2, v = -x * s2 + y * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u + 1); v0 = Math.min(v0, v); v1 = Math.max(v1, v + 1); n++; }
    const rectFill = n / ((u1 - u0) * (v1 - v0));
    const toImg = (u, v) => [(u * c - v * s2) * f, (u * s2 + v * c) * f];
    // Mangler der et hjørne (L-hus, karnap, fløj)? Så tegnes huset med hakket – ikke som en perfekt firkant.
    const notch = rectFill < 0.985 ? cornerNotches(best.M, N, c, s2, u0, v0, u1, v1, m) : null;
    if (notch) { best.o = { ...best.o, ring: notch.map(([u, v]) => toImg(u, v)), occFill: Math.min(0.99, rectFill + 0.08), notched: true }; }
    else if (rectFill >= 0.88) { best.o = { ...best.o, ring: [toImg(u0, v0), toImg(u1, v0), toImg(u1, v1), toImg(u0, v1)], occFill: rectFill }; }
    else {
      const ring = best.o.ring, Ar = Math.abs(ring.reduce((sum, p, i) => { const q2 = ring[(i + 1) % ring.length]; return sum + p[0] * q2[1] - q2[0] * p[1]; }, 0)) / 2, Areg = n * f * f;
      const k2 = Math.sqrt(Areg / (Ar || 1));
      if (k2 > 0.8 && k2 < 1.25) { const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length; best.o = { ...best.o, ring: ring.map(([x, y]) => [cx + (x - cx) * k2, cy + (y - cy) * k2]) }; }
    }
  }
  const why = [`${Math.round(best.area)} m² tagflade fundet ${best.containsSeed ? "ved adressepunktet" : `${best.dist.toFixed(0)} m fra adressepunktet`}`, `retvinklet fyld ${Math.round(best.o.occFill * 100)} %`];
  if (bbrArea) why.push(`BBR ${bbrArea} m² (${Math.round((best.area / bbrArea) * 100)} %)`);
  const conf = clamp(0.25 + best.o.occFill * 0.35 + best.bbrFit * 0.35 + (best.containsSeed ? 0.1 : 0) - best.dist / 60, 0, 0.97);
  return { ringPx: best.o.ring, area: Math.round(best.area), fill: Math.round(best.o.occFill * 100) / 100, conf: Math.round(conf * 100) / 100, theta: best.th, why };
}
