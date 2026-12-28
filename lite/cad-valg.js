// Vælg i planen som i AutoCAD og BricsCAD: ramme, lasso, streg eller rum – med filter på, hvad der må komme med. Rene funktioner.
// Nøgler som i flere.js: "w3" væg, "o3:1" dør/vindue, "i:abc" møbel, "d:abc" streg.
import { wallGeom } from "./cad.js";
import { iPolygon } from "./fri-form.js";
import { boks, kontur, laast, synlige } from "./detalje.js";
import { laast as moebelLaast, synlige as synligeMoebler } from "./moebel-lag.js";

const geo = (w) => { try { return wallGeom(w); } catch { return null; } };
export const MAADER = [["ramme", "Ramme"], ["lasso", "Lasso"], ["streg", "Streg"], ["rum", "Rum"]];
export const HVAD = [["yder", "Ydervægge"], ["inder", "Indervægge"], ["doere", "Døre"], ["vinduer", "Vinduer"], ["moebler", "Møbler"], ["streger", "Streger og noter"]];
/** hvad = Set af slags; tom eller null = alt. Døre og vinduer følger deres væg og vælges kun for sig, når man beder om dem. */
const med = (hvad, k) => (!hvad?.size ? k !== "doere" && k !== "vinduer" : hvad.has(k));

/** Alt, der kan vælges, med omrids: [{ k, P (hjørner), ender? (væggens midterlinje), aaben? (streg uden flade) }] */
export function emner(m, hvad = null) {
  const ud = [], kvad = (w, g, a, b) => { const t = (w.thickness || 300) / 2, q = (s, n) => [w.x1 + g.ux * s + g.nx * n, w.y1 + g.uy * s + g.ny * n]; return [q(a, -t), q(b, -t), q(b, t), q(a, t)]; };
  (m.walls || []).forEach((w, i) => { const g = geo(w); if (!g) return; if (med(hvad, w.type === "int" ? "inder" : "yder")) ud.push({ k: "w" + i, P: kvad(w, g, 0, g.len), ender: [[w.x1, w.y1], [w.x2, w.y2]] });
    (w.openings || []).forEach((o, j) => { if (med(hvad, o.type === "door" ? "doere" : "vinduer")) ud.push({ k: `o${i}:${j}`, P: kvad(w, g, o.pos - o.width / 2, o.pos + o.width / 2) }); }); });
  if (med(hvad, "moebler")) for (const t of synligeMoebler(m)) { if (moebelLaast(m, t)) continue; const a = ((t.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), h = (t.w || 100) / 2, d = (t.d || 100) / 2; ud.push({ k: "i:" + t.id, P: [[-h, -d], [h, -d], [h, d], [-h, d]].map(([x, y]) => [t.x + x * c - y * s, t.y + x * s + y * c]) }); }
  if (med(hvad, "streger")) for (const e of synlige(m)) { if (laast(m, e.id)) continue; const b = boks(e), K = e.k === "linje" || e.k === "bue" ? kontur(e)[0] : null; ud.push(K ? { k: "d:" + e.id, P: K, aaben: true } : { k: "d:" + e.id, P: [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]] }); }
  return ud;
}
const vend = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const kryds = (a, b, c, d) => { const p = vend(a, b, c), q = vend(a, b, d), r = vend(c, d, a), s = vend(c, d, b); return p * q <= 0 && r * s <= 0 && (p || q || r || s) !== 0; };
const kanter = (P, aaben) => P.slice(0, aaben ? -1 : undefined).map((p, i) => [p, P[(i + 1) % P.length]]);
export const firkant = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
/** Som i AutoCAD: trukket mod højre = kun det, der er helt inde. Trukket mod venstre = alt, der røres. En lasso følger den vej, man begynder. */
export function roerer(pts) { const a = pts[0]; if (pts.length === 2) return pts[1][0] < a[0]; const sp = Math.max(...pts.map((p) => Math.abs(p[0] - a[0]))); const f = pts.find((p) => Math.abs(p[0] - a[0]) > sp * 0.15); return f ? f[0] < a[0] : false; }

/** Alt i fladen P (hjørner i mm). alt = false: kun det, der er helt inde. */
export function iFlade(m, P, { roerer = false, hvad = null } = {}) {
  const ud = new Set(); if (P.length < 3) return ud; const F = kanter(P), x0 = Math.min(...P.map((p) => p[0])), x1 = Math.max(...P.map((p) => p[0])), y0 = Math.min(...P.map((p) => p[1])), y1 = Math.max(...P.map((p) => p[1]));
  for (const e of emner(m, hvad)) {
    if (e.P.every((p) => p[0] < x0) || e.P.every((p) => p[0] > x1) || e.P.every((p) => p[1] < y0) || e.P.every((p) => p[1] > y1)) continue;
    const K = e.ender || e.P, inde = K.every((p) => iPolygon(P, p[0], p[1])), skaerer = () => kanter(e.P, e.aaben).some(([a, b]) => F.some(([c, d]) => kryds(a, b, c, d)));
    if (roerer ? e.P.some((p) => iPolygon(P, p[0], p[1])) || (!e.aaben && P.some((p) => iPolygon(e.P, p[0], p[1]))) || skaerer() : inde && !(e.ender ? F.some(([c, d]) => kryds(...e.ender, c, d)) : skaerer())) ud.add(e.k);
  }
  return ud;
}
/** Alt, som stregen gennem punkterne går over. */
export function langsStreg(m, pts, { hvad = null } = {}) { const S = kanter(pts, true), ud = new Set(); for (const e of emner(m, hvad)) if (S.some(([a, b]) => kanter(e.P, e.aaben).some(([c, d]) => kryds(a, b, c, d)) || (!e.aaben && iPolygon(e.P, a[0], a[1])))) ud.add(e.k); return ud; }
const iRum = (r, x, y) => (r.poly?.length ? iPolygon(r.poly, x, y) : (r.rects?.length ? r.rects : [r.bbox]).some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1));
/** Hele rummet r (fra detectRooms): det, der står i det, og væggene omkring det. */
export function iRummet(m, r, { hvad = null } = {}) {
  const ud = new Set(), ved = (w, g, s) => [1, -1].some((n) => { const t = ((w.thickness || 300) / 2 + 90) * n; return iRum(r, w.x1 + g.ux * s + g.nx * t, w.y1 + g.uy * s + g.ny * t); });
  for (const e of emner(m, hvad)) {
    if (e.k[0] === "w" || e.k[0] === "o") { const [i, j] = e.k.slice(1).split(":").map(Number), w = m.walls[i], g = geo(w); if (e.k[0] === "o") { if (ved(w, g, w.openings[j].pos)) ud.add(e.k); continue; } let n = 0; for (let s = 50; s < g.len; s += 100) if (ved(w, g, s) && ++n >= 3) { ud.add(e.k); break; } }
    else { const c = [0, 1].map((a) => (Math.min(...e.P.map((p) => p[a])) + Math.max(...e.P.map((p) => p[a]))) / 2); if (iRum(r, c[0], c[1])) ud.add(e.k); }
  }
  return ud;
}
/** Vægge i forlængelse af de valgte, så man får hele væglinjen med ét tryk. */
export function vaeglinje(m, valgt) {
  const ud = new Set(valgt), W = m.walls || []; let mere = true;
  while (mere) { mere = false; for (const k of [...ud]) { if (k[0] !== "w") continue; const a = W[+k.slice(1)], g = a && geo(a); if (!g) continue; W.forEach((b, i) => { if (ud.has("w" + i)) return; const h = geo(b); if (!h || Math.abs(g.ux * h.uy - g.uy * h.ux) > 0.01) return; const s = (x, y) => (x - a.x1) * g.ux + (y - a.y1) * g.uy, d = Math.abs((b.x1 - a.x1) * g.nx + (b.y1 - a.y1) * g.ny), lo = Math.min(s(b.x1, b.y1), s(b.x2, b.y2)), hi = Math.max(s(b.x1, b.y1), s(b.x2, b.y2)); if (d < 20 && lo < g.len + 200 && hi > -200) { ud.add("w" + i); mere = true; } }); } }
  return ud;
}
/** Læg til, tag fra eller begynd forfra. */
export function saml(foer, nye, maade = "til") { if (maade === "ny") return new Set(nye); const ud = new Set(foer); for (const k of nye) maade === "fra" ? ud.delete(k) : ud.add(k); return ud; }
