// Engineering Lab – adskillelse. Rækkefølge og retninger findes ud fra delenes rigtige geometri: en del kan trækkes ud i en retning,
// når intet af det, der er tilbage, ligger i vejen for den (dybdekort langs hver akse). Samme svar giver samlevejledning, eksploderet
// tegning, tidslinjen i 3D og en kontrol af, om konstruktionen overhovedet kan samles.
import { flyt, iMaterialet, ret, sub, dot } from "./lab-geo.js";
const { min, max, abs, floor, ceil } = Math;
export const RET = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FRA = ["fra højre", "fra venstre", "bagfra", "forfra", "ovenfra", "nedefra"];

function verdensNet(s, k) { const d = s.dele[k.del], ud = []; for (const l of d.legemer) { const p = l.net.pos; for (let i = 0; i < p.length; i += 3) ud.push(...flyt(k.M, k.at, [p[i], p[i + 1], p[i + 2]])); } return new Float32Array(ud); }
/** Dybdekort: mindste og største højde langs aksen for hvert felt i vinduet. */
function dybde(P, ax, W) {
  const [u, v] = [[1, 2], [2, 0], [0, 1]][ax], { x0, y0, px, nx, ny } = W, lo = new Float32Array(nx * ny).fill(1e9), hi = new Float32Array(nx * ny).fill(-1e9);
  for (let i = 0; i < P.length; i += 9) {
    const ax0 = (P[i + u] - x0) / px, ay0 = (P[i + v] - y0) / px, bx = (P[i + 3 + u] - x0) / px, by = (P[i + 3 + v] - y0) / px, cx = (P[i + 6 + u] - x0) / px, cy = (P[i + 6 + v] - y0) / px, D = (bx - ax0) * (cy - ay0) - (cx - ax0) * (by - ay0); if (abs(D) < 1e-9) continue;
    const i0 = max(0, ceil(min(ax0, bx, cx) - 0.5)), i1 = min(nx - 1, floor(max(ax0, bx, cx) - 0.5)), j0 = max(0, ceil(min(ay0, by, cy) - 0.5)), j1 = min(ny - 1, floor(max(ay0, by, cy) - 0.5)), za = P[i + ax], zb = P[i + 3 + ax], zc = P[i + 6 + ax];
    for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) { const x = q + 0.5 - ax0, y = j + 0.5 - ay0, s = (x * (cy - ay0) - (cx - ax0) * y) / D, t = ((bx - ax0) * y - x * (by - ay0)) / D; if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue; const z = za + s * (zb - za) + t * (zc - za), k = j * nx + q; if (z < lo[k]) lo[k] = z; if (z > hi[k]) hi[k] = z; }
  }
  return { lo, hi };
}
/** For hver del og retning: hvilke andre dele ligger i vejen? → vej[komp][retning] = Set(komp-indeks) */
export function spaerringer(s, { felt = 44 } = {}) {
  const K = s.komp, N = K.map((k) => verdensNet(s, k)), vej = K.map(() => RET.map(() => new Set())), tol = 0.12;
  K.forEach((k, a) => { for (const ax of [0, 1, 2]) {
    const [u, v] = [[1, 2], [2, 0], [0, 1]][ax], bu = k.hi[u] - k.lo[u], bv = k.hi[v] - k.lo[v], px = max(bu, bv) / felt, W = { x0: k.lo[u], y0: k.lo[v], px, nx: max(1, ceil(bu / px)), ny: max(1, ceil(bv / px)) }, P = dybde(N[a], ax, W), i0 = [];
    for (let j = 0; j < W.ny; j++) for (let i = 0; i < W.nx; i++) { const q = j * W.nx + i; if (P.hi[q] < -1e8) continue; const kant = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => { const X = i + x, Y = j + y; return X < 0 || Y < 0 || X >= W.nx || Y >= W.ny || P.hi[Y * W.nx + X] < -1e8; }); if (!kant) i0.push(q); }
    const brug = i0.length > 3 ? i0 : [...P.hi.keys()].filter((q) => P.hi[q] > -1e8), graense = i0.length > 3 ? max(1, brug.length * 0.015) : brug.length * 0.4;
    K.forEach((m, b) => { if (a === b || m.lo[u] > k.hi[u] || m.hi[u] < k.lo[u] || m.lo[v] > k.hi[v] || m.hi[v] < k.lo[v]) return; const Q = dybde(N[b], ax, W); let op = 0, ned = 0; for (const q of brug) { if (Q.hi[q] < -1e8) continue; if (Q.hi[q] > P.lo[q] + tol) op++; if (Q.lo[q] < P.hi[q] - tol) ned++; } if (op > graense) vej[a][ax * 2].add(b); if (ned > graense) vej[a][ax * 2 + 1].add(b); });
  } });
  return vej;
}
/**
 * Hele adskillelsen: { trin: [{ retning, komp, rest, gruppe? }], laast: [idx], flyt: idx → [{ trin, v }], offset: [[x,y,z]], bund }.
 * Sidder nogle dele fast i hinanden (aksel + kile inde i et hus), tages de ud samlet og skilles ad bagefter.
 */
export function adskil(s, opt) {
  const K = s.komp, vej = spaerringer(s, opt), trin = [], laast = [], rum = (k) => (k.hi[0] - k.lo[0]) * (k.hi[1] - k.lo[1]) * (k.hi[2] - k.lo[2]), fast = (i) => !!s.dele[K[i].del].fast;
  const stoerst = (M) => { const v = [...M].filter((i) => K[i].del === s.bund); if (v.length) return v[0]; const A = [...M].filter((i) => !fast(i)); return (A.length ? A : [...M]).sort((a, b) => rum(K[b]) - rum(K[a]))[0]; };
  const ud = (i, r) => { const ax = r >> 1; return (r % 2 ? K[i].hi[ax] - s.lo[ax] : s.hi[ax] - K[i].lo[ax]) * (r === 4 ? 0.5 : 1); };
  const loes = (til) => {
    const bund = stoerst(til), fri = (i) => RET.map((_, r) => r).filter((r) => ![...vej[i][r]].some((q) => til.has(q))), tag = (t) => { t.komp.forEach((i) => til.delete(i)); t.rest = [...til]; trin.push(t); };
    while (til.size > 1) {
      const kand = [...til].filter((i) => i !== bund).map((i) => ({ i, r: fri(i) })).filter((q) => q.r.length);
      if (!kand.length) {   // ingen enkelt del kan ud: find den mindste gruppe, der kan flyttes samlet
        let G = null; for (const i of til) if (i !== bund) for (let r = 0; r < 6; r++) { const C = new Set([i]), koe = [i]; while (koe.length && !C.has(bund)) for (const q of vej[koe.pop()][r]) if (til.has(q) && !C.has(q)) { C.add(q); koe.push(q); } if (!C.has(bund) && (!G || C.size < G.C.size || (C.size === G.C.size && ud(i, r) < G.u))) G = { C, r, u: ud(i, r) }; }
        if (!G) { const komp = [...til].filter((i) => i !== bund); laast.push(...komp); tag({ retning: 4, komp, laast: true }); break; } tag({ retning: G.r, komp: [...G.C], gruppe: true }); loes(new Set(G.C)); continue;
      }
      // en fastgørelse trækkes ud ad sin egen akse, når det kan lade sig gøre
      const vaelg = (q) => { const ax = K[q.i].M[2], egen = fast(q.i) ? q.r.filter((r) => abs(dot(ax, RET[r])) > 0.9) : []; return (egen.length ? egen : q.r).sort((a, b) => ud(q.i, a) - ud(q.i, b))[0]; }, F = kand.filter((q) => fast(q.i));
      if (F.length) { const g = new Map(); for (const q of F) { const r = vaelg(q), k = `${r}|${K[q.i].del}`; (g.get(k) || g.set(k, { retning: r, komp: [] }).get(k)).komp.push(q.i); } tag([...g.values()].sort((a, b) => b.komp.length - a.komp.length)[0]); continue; }
      const spaer = (i, r) => [...til].filter((q) => q !== i && vej[q][r].has(i)).length, B = kand.map((q) => { const r = vaelg(q); return { i: q.i, r, v: spaer(q.i, r) * 1000 - ud(q.i, r) }; }).sort((a, b) => b.v - a.v)[0]; tag({ retning: B.r, komp: [B.i] });
    }
    return bund;
  };
  const bund = loes(new Set(K.keys())), diag = Math.hypot(...sub(s.hi, s.lo)), offset = K.map(() => [0, 0, 0]), flytning = K.map(() => []);
  // afstande: bagfra gennem rækkefølgen, så hver del står fri af alt det, der tages af senere
  for (let t = trin.length - 1; t >= 0; t--) { const { retning: r, komp, rest } = trin[t], ax = r >> 1, f = r % 2 ? -1 : 1, [u, v] = [[1, 2], [2, 0], [0, 1]][ax]; let d = 0;
    for (const i of komp) { const k = K[i], e = offset[i], luft = max(diag * 0.02, min(diag * 0.05, (k.hi[ax] - k.lo[ax]) * 0.6)); d = max(d, luft); for (const q of rest) { const m = K[q], o = offset[q]; if (m.lo[u] + o[u] > k.hi[u] + e[u] || m.hi[u] + o[u] < k.lo[u] + e[u] || m.lo[v] + o[v] > k.hi[v] + e[v] || m.hi[v] + o[v] < k.lo[v] + e[v]) continue; d = max(d, (f > 0 ? m.hi[ax] + o[ax] - k.lo[ax] - e[ax] : k.hi[ax] + e[ax] - m.lo[ax] - o[ax]) + luft); } }
    for (const i of komp) { offset[i][ax] += f * d; flytning[i].unshift({ trin: t, v: RET[r].map((x) => x * d) }); } }
  return { trin, laast, offset, flyt: flytning, bund };
}
const blid = (x) => x * x * (3 - 2 * x);
/** Hvor langt er trin nr. r ved tiden t (0 = samlet, 1 = skilt helt ad)? Trinnene tages i rækkefølge med lidt overlap. */
export function andel(A, r, t) { const n = A.trin.length, br = min(1, 2.2 / n), st = n > 1 ? ((1 - br) * r) / (n - 1) : 0; return blid(min(1, max(0, (t - st) / br))); }
/** Komponent i's forskydning ved tiden t. */
export const forskydning = (A, i, t) => A.flyt[i].reduce((o, m) => { const a = andel(A, m.trin, t); return [o[0] + m.v[0] * a, o[1] + m.v[1] * a, o[2] + m.v[2] * a]; }, [0, 0, 0]);
/** Samlevejledning: adskillelsen baglæns, i ord. */
export function samlevejledning(s, A) {
  const nv = (i) => s.dele[s.komp[i].del].navn, ud = [], klar = new Set(), G = A.trin.filter((t) => t.gruppe), laeg = (i) => { if (!klar.has(i)) { klar.add(i); ud.push({ tekst: `Læg ${s.komp[i].navn} klar.`, komp: [i] }); } };
  const T = [...A.trin].reverse(); if (!T.length || !T[0].rest.length || T[0].rest.includes(A.bund)) laeg(A.bund);
  T.forEach((t) => {
    if (t.laast) return ud.push({ tekst: `Kan ikke samles i denne rækkefølge: ${[...new Set(t.komp.map(nv))].join(", ")}.`, komp: t.komp, fejl: true });
    if (t.rest.length === 1) laeg(t.rest[0]); if (t.gruppe) laeg(A.bund);
    const n = t.komp.length, inde = G.find((g) => !t.gruppe && t.komp.every((i) => g.komp.includes(i)) && t.rest.every((i) => g.komp.includes(i))), paa = inde && t.rest.length ? ` på ${nv(t.rest[0])}` : " på";
    ud.push({ tekst: t.gruppe ? `Sæt ${[...new Set(t.komp.map(nv))].join(" med ")} samlet ind ${FRA[t.retning]}.` : n > 1 ? `Monter ${n} stk. ${nv(t.komp[0])} ${FRA[t.retning]}.` : `Sæt ${s.komp[t.komp[0]].navn}${paa} ${FRA[t.retning]}.`, komp: t.komp });
  }); return ud;
}
/** Kollisionskontrol: ligger et hjørnepunkt fra den ene del mere end `slip` mm inde i materialet på en anden? */
export function kollisioner(s, { slip = 0.06 } = {}) {
  const K = s.komp, ud = [], lokal = (k, p) => { const d = sub(p, k.at); return [dot(d, k.M[0]), dot(d, k.M[1]), dot(d, k.M[2])]; };
  const punkt = K.map((k) => { const S = new Map(); for (const l of s.dele[k.del].legemer) { const { pos, nor } = l.net; for (let i = 0; i < pos.length; i += 3) { const key = `${Math.round(pos[i] * 50)},${Math.round(pos[i + 1] * 50)},${Math.round(pos[i + 2] * 50)}`, e = S.get(key); if (e) { if (!e.n.some((n) => n[0] * nor[i] + n[1] * nor[i + 1] + n[2] * nor[i + 2] > 0.95)) e.n.push([nor[i], nor[i + 1], nor[i + 2]]); } else S.set(key, { p: [pos[i], pos[i + 1], pos[i + 2]], n: [[nor[i], nor[i + 1], nor[i + 2]]] }); } }
    return [...S.values()].map((e) => { const q = [...e.p]; for (const n of e.n.slice(0, 3)) for (let j = 0; j < 3; j++) q[j] -= n[j] * slip; return flyt(k.M, k.at, q); }); });
  for (let a = 0; a < K.length; a++) for (let b = 0; b < K.length; b++) { if (a === b || [0, 1, 2].some((i) => K[a].lo[i] > K[b].hi[i] - slip || K[a].hi[i] < K[b].lo[i] + slip)) continue; if (ud.some((q) => q.a === b && q.b === a)) continue; let n = 0; for (const p of punkt[a]) { if ([0, 1, 2].some((i) => p[i] < K[b].lo[i] || p[i] > K[b].hi[i])) continue; const q = lokal(K[b], p); if (s.dele[K[b].del].legemer.some((l) => iMaterialet(l, q))) { n++; if (n > 2) break; } } if (n > 0) ud.push({ a, b, n }); }
  return ud;
}
export { ret };
