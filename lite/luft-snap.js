// Ret en markering ind efter bygningen på luftfotoet. Man sætter en løs kasse om huset (eller trykker på taget), og kanterne
// flyttes hen, hvor taget faktisk slutter. Rene funktioner på billedets pixels (ingen DOM, ingen AI) – testes i node.
// Omrids er punkter i billedpixels: [[x, y], …].
import { segmentHouse } from "./roof-segment.js";

export const ringArea = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
export const ringMid = (p) => p.reduce((q, a) => [q[0] + a[0] / p.length, q[1] + a[1] / p.length], [0, 0]);
export function inRing([x, y], p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
/** Hvor meget dækker to omrids hinanden (0–1)? */
export function overlap(a, b, n = 40) {
  const xs = [...a, ...b].map((p) => p[0]), ys = [...a, ...b].map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); let i = 0, u = 0;
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) { const q = [x0 + ((k + 0.5) * (x1 - x0)) / n, y0 + ((j + 0.5) * (y1 - y0)) / n], ia = inRing(q, a), ib = inRing(q, b); if (ia && ib) i++; if (ia || ib) u++; }
  return u ? i / u : 0;
}

const CAP = 46;   // så skarp en kant tæller fuldt; stærkere kanter (skygger) må ikke overdøve taget
/** Billedets kanter: for hver pixel den farvekanal, der skifter mest. { S, gx, gy } */
export function edgeMap(data, S) {
  const N = S * S, gx = new Float32Array(N), gy = new Float32Array(N), B = [0, 1, 2].map(() => new Float32Array(N));
  // let udglatning (3×3), så tagsten og støj ikke ligner kanter
  for (let ch = 0; ch < 3; ch++) { const o = B[ch]; for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += data[((y + j) * S + x + i) * 4 + ch]; o[y * S + x] = s / 9; } }
  for (let y = 3; y < S - 3; y++) for (let x = 3; x < S - 3; x++) { const k = y * S + x; let best = -1; for (const o of B) { const dx = o[k + 2] - o[k - 2], dy = o[k + 2 * S] - o[k - 2 * S], m = dx * dx + dy * dy; if (m > best) { best = m; gx[k] = dx; gy[k] = dy; } } }
  return { S, gx, gy, data };
}
/** Hvor godt følger linjestykket a→b en kant i billedet (0–1)? */
export function sideSupport(E, a, b) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 3) return 0;
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, n = Math.max(6, Math.min(90, Math.round(L / 1.5))); let s = 0;
  for (let i = 0; i < n; i++) { const t = L * (0.06 + (0.88 * (i + 0.5)) / n), x = Math.round(a[0] + ux * t), y = Math.round(a[1] + uy * t); if (x < 0 || y < 0 || x >= E.S || y >= E.S) continue; const k = y * E.S + x; s += Math.min(CAP, Math.abs(-E.gx[k] * uy + E.gy[k] * ux)); }
  return s / n / CAP;
}
/** Hele omridset: gennemsnit af siderne, trukket ned af den svageste. */
export function ringSupport(E, ring) { const s = ring.map((a, i) => sideSupport(E, a, ring[(i + 1) % ring.length])); return s.length ? 0.6 * (s.reduce((q, v) => q + v, 0) / s.length) + 0.4 * Math.min(...s) : 0; }

const cross = (p, d, q, e) => { const den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-6) return null; const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den; return [p[0] + d[0] * t, p[1] + d[1] * t]; };
const lines = (ring) => ring.map((a, i) => { const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { p: a, d: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] }; });
const corners = (ls, old) => ls.map((l, i) => { const q = ls[(i - 1 + ls.length) % ls.length]; return cross(q.p, q.d, l.p, l.d) || old[i]; });

/** Flyt hver side (parallelt) hen til den tydeligste kant inden for maxPx. only = kun disse sider. Formen og vinklerne bevares. */
export function nudgeRing(E, ring, maxPx, only = null) {
  let cur = ring.map((p) => [...p]); const start = ringArea(ring);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < cur.length; i++) {
    if (only && !only.includes(i)) continue;
    const a = cur[i], b = cur[(i + 1) % cur.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 4) continue;
    const n = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], reach = pass ? Math.min(3, maxPx) : maxPx; let best = 0, bs = sideSupport(E, a, b) + 0.02;
    for (let t = -reach; t <= reach; t += 0.5) { const s = sideSupport(E, [a[0] + n[0] * t, a[1] + n[1] * t], [b[0] + n[0] * t, b[1] + n[1] * t]) - (0.1 * Math.abs(t)) / maxPx; if (s > bs) { bs = s; best = t; } }
    if (best) { const ls = lines(cur); ls[i] = { ...ls[i], p: [a[0] + n[0] * best, a[1] + n[1] * best] }; const next = corners(ls, cur); if (ringArea(next) > start * 0.4 && ringArea(next) < start * 2.5) cur = next; }
  }
  return cur;
}
/** Drej omridset en smule (±deg) om midten og flyt siderne, så det passer bedst med billedet. */
export function fitRing(E, ring, maxPx, deg = 6) {
  const c = ringMid(ring); let best = null;
  for (let g = -deg; g <= deg; g += 1.5) { const r = (g * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r), t = nudgeRing(E, ring.map(([x, y]) => [c[0] + (x - c[0]) * co - (y - c[1]) * si, c[1] + (x - c[0]) * si + (y - c[1]) * co]), maxPx), s = ringSupport(E, t) - Math.abs(g) * 0.004; if (!best || s > best.s) best = { s, ring: t }; }
  return best.ring;
}

/**
 * Er farvetonen langs kanterne den samme som midt på? To tagflader har samme tone, selv om den ene er mørkere. Skygge på græs er
 * stadig grøn, og fliser er grå ved siden af et rødt tag – så dem skal kanten ikke have med. 0 = ens, større = forskellig.
 */
export function toneSpring(E, r) {
  if (r.length !== 4 || !E.data) return 0;
  const tone = (us, vs) => { const R = [], G = []; for (const u of us) for (const v of vs) { const x = Math.round((r[0][0] * (1 - u) + r[1][0] * u) * (1 - v) + (r[3][0] * (1 - u) + r[2][0] * u) * v), y = Math.round((r[0][1] * (1 - u) + r[1][1] * u) * (1 - v) + (r[3][1] * (1 - u) + r[2][1] * u) * v); if (x < 1 || y < 1 || x >= E.S - 1 || y >= E.S - 1) continue;
    let a = 0, b = 0, c = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) { const k = ((y + j) * E.S + x + i) * 4; a += E.data[k]; b += E.data[k + 1]; c += E.data[k + 2]; } const q = a + b + c + 1; R.push(a / q); G.push(b / q); }
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1] || 0; return [md(R), md(G)]; };
  const langs = [0.12, 0.25, 0.4, 0.55, 0.7, 0.88], m = tone([0.3, 0.42, 0.58, 0.7], [0.3, 0.42, 0.58, 0.7]);
  return Math.max(...[tone(langs, [0.05, 0.09]), tone(langs, [0.91, 0.95]), tone([0.05, 0.09], langs), tone([0.91, 0.95], langs)].map((t) => Math.abs(t[0] - m[0]) + Math.abs(t[1] - m[1])));
}
const straf = (E, r) => Math.min(0.6, Math.max(0, toneSpring(E, r) - 0.022) * 9);
// Over 0,78 er en kant tydelig nok. Så tæller størrelsen: ellers vandt den ene tagflade (rygningen er en skarp kant) over hele taget.
const godt = (s) => Math.min(0.78, s);
/** Find den firkant, der passer bedst på billedet inde i en løs kasse. Bygningen må gerne ligge skævt i kassen. null = ingen tydelig bygning. */
export function rectInBox(E, box, mpp) {
  const xs = box.map((p) => p[0]), ys = box.map((p) => p[1]), pad = Math.max(1.6 / mpp, 0.08 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));   // er markeringen sat for snævert, ses der lidt uden for den
  const x0 = Math.max(3, Math.floor(Math.min(...xs) - pad)), x1 = Math.min(E.S - 4, Math.ceil(Math.max(...xs) + pad)), y0 = Math.max(3, Math.floor(Math.min(...ys) - pad)), y1 = Math.min(E.S - 4, Math.ceil(Math.max(...ys) + pad));
  const W = x1 - x0, H = y1 - y0; if (W < 8 || H < 8) return null;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, step = Math.max(1, Math.round(Math.sqrt((W * H) / 14000))), R = Math.ceil(Math.hypot(W, H) / 2) + 2, minL = 2 / mpp, boxA = ringArea(box), ok = 0.06 * Math.max(W, H);
  let best = null;
  for (let deg = 0; deg < 90; deg += 3) {
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), Pu = new Float32Array(2 * R + 1), Pv = new Float32Array(2 * R + 1);
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) { const k = y * E.S + x, gx = E.gx[k], gy = E.gy[k], dx = x - cx, dy = y - cy, a = Math.abs(gx * c + gy * s), b = Math.abs(-gx * s + gy * c); Pu[Math.round(dx * c + dy * s) + R] += Math.min(CAP, a > b ? a : 0); Pv[Math.round(-dx * s + dy * c) + R] += Math.min(CAP, b > a ? b : 0); }
    const peaks = (P) => { const q = []; for (let i = 2; i < P.length - 2; i++) { const v = P[i - 1] + P[i] + P[i + 1]; q.push([v, i - R]); } q.sort((a, b) => b[0] - a[0]); const out = []; for (const [, i] of q) { if (out.every((o) => Math.abs(o - i) > 0.7 / mpp)) out.push(i); if (out.length >= 6) break; } return out.sort((a, b) => a - b); };
    const U = peaks(Pu), V = peaks(Pv), P = (u, v) => [cx + u * c - v * s, cy + u * s + v * c];
    for (let i = 0; i < U.length; i++) for (let j = i + 1; j < U.length; j++) { if (U[j] - U[i] < minL) continue; for (let k = 0; k < V.length; k++) for (let l = k + 1; l < V.length; l++) {
      if (V[l] - V[k] < minL) continue; const r = [P(U[i], V[k]), P(U[j], V[k]), P(U[j], V[l]), P(U[i], V[l])], A = (U[j] - U[i]) * (V[l] - V[k]); if (A < boxA * 0.18) continue;
      if (r.some(([x, y]) => x < x0 - ok || x > x1 + ok || y < y0 - ok || y > y1 + ok)) continue;
      const sc = godt(ringSupport(E, r)) + 0.3 * Math.min(1, A / (boxA * 0.55)); if (best && sc <= best.sc) continue; const sc2 = sc - straf(E, r); if (!best || sc2 > best.sc) best = { sc: sc2, ring: r };
    } }
  }
  if (!best) return null;
  const ring = fitRing(E, best.ring, Math.max(2, 0.6 / mpp), 2.25);
  return { ring, sikker: ringSupport(E, ring) };
}

/**
 * Brugerens markering → bygningen. img = { data (RGBA), S, E (edgeMap) }, box = løs kasse i pixels.
 * Returnerer { ring, sikker (0–1), rettet }. rettet = false: intet tydeligt tag, så markeringen bliver, som den blev sat.
 */
export function snapMark(img, mpp, box) {
  const { data, S, E } = img, cands = [], c = ringMid(box), A = ringArea(box) * mpp * mpp;
  try { const r = segmentHouse(data, S, mpp, c, { bbrArea: A * 0.75, searchM: Math.min(4, Math.sqrt(A) / 4) }); if (r) { const ring = fitRing(E, r.ringPx, 0.7 / mpp, 1.5); cands.push({ ring, bonus: 0.04 }); } } catch {}
  const q = rectInBox(E, box, mpp); if (q) cands.push({ ring: q.ring, bonus: 0 });
  const bw = [Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0])), Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1]))], tol = Math.max(2.4 / mpp, 0.15 * Math.max(bw[1] - bw[0], bw[3] - bw[2]));
  const best = cands.filter((k) => k.ring.every(([x, y]) => x > bw[0] - tol && x < bw[1] + tol && y > bw[2] - tol && y < bw[3] + tol)).map((k) => ({ ...k, s: ringSupport(E, k.ring), o: overlap(k.ring, box) })).filter((k) => (k.o > 0.2 && k.s > 0.3) || (k.o > 0.07 && k.s > 0.75)).sort((p, r) => godt(r.s) + r.bonus + r.o * 0.5 - straf(E, r.ring) - (godt(p.s) + p.bonus + p.o * 0.5 - straf(E, p.ring)))[0];
  return best ? { ring: best.ring, sikker: best.s, rettet: true } : { ring: box.map((p) => [...p]), sikker: 0, rettet: false };
}
/** Et tryk på taget → bygningen. null, hvis der ikke kan ses en bygning dér. */
export function snapTap(img, mpp, p) {
  const { data, S, E } = img, cands = [];
  try { const r = segmentHouse(data, S, mpp, p, { searchM: 2.5 }); if (r && inRing(p, r.ringPx)) cands.push(fitRing(E, r.ringPx, 0.7 / mpp, 1.5)); } catch {}
  for (const m of [3, 5, 9, 14]) { const h = m / mpp, q = rectInBox(E, [[p[0] - h, p[1] - h], [p[0] + h, p[1] - h], [p[0] + h, p[1] + h], [p[0] - h, p[1] + h]], mpp); if (q && inRing(p, q.ring)) cands.push(q.ring); }
  const best = cands.map((ring) => ({ ring, s: ringSupport(E, ring) })).filter((k) => k.s > 0.42 && ringArea(k.ring) * mpp * mpp >= 5).map((k) => ({ ...k, v: godt(k.s) + 0.06 * Math.log2(ringArea(k.ring) * mpp * mpp) - straf(E, k.ring) })).sort((a, b) => b.v - a.v)[0];
  return best ? { ring: best.ring, sikker: best.s, rettet: true } : null;
}

/** Træk et hjørne: de to sider, der mødes dér, følger med parallelt, så vinklerne holder. */
export function moveCorner(ring, i, p) { const ls = lines(ring), n = ring.length, h = (i - 1 + n) % n; ls[i] = { ...ls[i], p }; ls[h] = { ...ls[h], p }; const r = corners(ls, ring); return ringArea(r) > 4 ? r : ring; }
/** Træk en side ud eller ind (vinkelret). */
export function moveSide(ring, i, dx, dy) { const ls = lines(ring), d = ls[i].d, t = -dx * d[1] + dy * d[0], n = [-d[1], d[0]]; ls[i] = { ...ls[i], p: [ring[i][0] + n[0] * t, ring[i][1] + n[1] * t] }; const r = corners(ls, ring); return ringArea(r) > 4 ? r : ring; }
