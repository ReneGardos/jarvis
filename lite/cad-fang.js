// Fang, der rækker ud over ender og midter: skæringer mellem vægge, vinkelret fra startpunktet, og sporing
// (flugt med et hjørne et andet sted på tegningen – som objektsporing i de store tegneprogrammer).
// Ren geometri uden skærm, så det kan afprøves alene. Mål i mm.
import { wallGeom } from "./cad.js";

const r1 = (v) => Math.round(v * 10) / 10;
const seg = (w) => [[w.x1, w.y1], [w.x2, w.y2]];

/** Skæring mellem to linjestykker (centerlinjer). null, hvis de ikke mødes. */
export function skaer([a, b], [c, d]) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
  return [r1(a[0] + rx * t), r1(a[1] + ry * t)];
}

/** Alle steder, hvor to vægge krydser eller støder på hinanden (uden gentagelser). */
const husket = new WeakMap();   // tegningen kopieres ved hver ændring, så samme objekt = samme vægge
export function skaeringer(m) {
  if (m && typeof m === "object") { const h = husket.get(m); if (h) return h; const ud = regnSkaeringer(m); husket.set(m, ud); return ud; }
  return regnSkaeringer(m);
}
function regnSkaeringer(m) {
  const W = (m?.walls || []).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1), ud = [], set = new Set();
  for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) {
    const p = skaer(seg(W[i]), seg(W[j])); if (!p) continue;
    const k = Math.round(p[0]) + "," + Math.round(p[1]); if (!set.has(k)) { set.add(k); ud.push(p); }
  }
  return ud;
}

/** Hjørner og ender, man kan flugte med. */
export function hjoerner(m) {
  const set = new Map();
  for (const w of m?.walls || []) for (const p of seg(w)) set.set(Math.round(p[0]) + "," + Math.round(p[1]), p);
  return [...set.values()];
}

/**
 * Polar sporing: læg retningen fra `fra` til p på nærmeste hele vinkel (15° ad gangen), når den er tæt nok på; længden rundes til 10 mm.
 * Returnerer { p, vinkel (0–360, mod uret fra øst), laast }.
 */
export function polar(fra, p, { trin = 15, tol = 5 } = {}) {
  const dx = p[0] - fra[0], dy = p[1] - fra[1], l = Math.hypot(dx, dy); if (l < 1) return { p: [fra[0], fra[1]], vinkel: 0, laast: false };
  const v = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, n = Math.round(v / trin) * trin, af = Math.abs(v - n);
  if (af > tol) return { p: [Math.round(p[0]), Math.round(p[1])], vinkel: Math.round(v * 10) / 10, laast: false };
  const L = Math.max(10, Math.round(l / 10) * 10), a = (n * Math.PI) / 180;
  return { p: [r1(fra[0] + Math.cos(a) * L), r1(fra[1] + Math.sin(a) * L)], vinkel: n % 360, laast: true };
}

/**
 * Udvidet fang ved punktet p. Rækkefølge: skæring → vinkelret fra `fra` på en væg → sporing (flugt i x og/eller y).
 * Returnerer null, hvis intet er tæt nok, ellers { p, kind, spor: [[fra, til], ...] } hvor spor er hjælpelinjer, der kan tegnes.
 * kind: "kryds" (skæring), "vinkelret", "spor".
 */
export function fangMere(p, m, { tol = 250, fra = null, spor = true } = {}) {
  const [x, y] = p;
  // 1. Skæring mellem to vægge
  let best = null, bd = tol;
  for (const q of skaeringer(m)) { const d = Math.hypot(q[0] - x, q[1] - y); if (d <= bd) { bd = d; best = q; } }
  if (best) return { p: best, kind: "kryds", spor: [] };
  // 2. Vinkelret fra startpunktet ind på en væg
  if (fra) for (const w of m?.walls || []) {
    let g; try { g = wallGeom(w); } catch { continue; }
    const t = (fra[0] - w.x1) * g.ux + (fra[1] - w.y1) * g.uy; if (t < 0 || t > g.len) continue;
    const q = [r1(w.x1 + g.ux * t), r1(w.y1 + g.uy * t)], d = Math.hypot(q[0] - x, q[1] - y);
    if (d <= tol && Math.hypot(q[0] - fra[0], q[1] - fra[1]) > 50) return { p: q, kind: "vinkelret", spor: [[fra, q]] };
  }
  if (!spor) return null;
  // 3. Sporing: samme x eller y som et hjørne et andet sted
  let fx = null, fy = null, dx = tol, dy = tol;
  for (const h of hjoerner(m)) {
    const ax = Math.abs(h[0] - x), ay = Math.abs(h[1] - y);
    if (ax <= dx && ay > tol) { if (ax < dx || !fx || Math.abs(h[1] - y) < Math.abs(fx[1] - y)) { dx = ax; fx = h; } }
    if (ay <= dy && ax > tol) { if (ay < dy || !fy || Math.abs(h[0] - x) < Math.abs(fy[0] - x)) { dy = ay; fy = h; } }
  }
  if (!fx && !fy) return null;
  const q = [fx ? fx[0] : x, fy ? fy[1] : y];
  return { p: q, kind: "spor", spor: [fx && [fx, q], fy && [fy, q]].filter(Boolean) };
}
