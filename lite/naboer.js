// Nabohuse: fra kortet (når huset er tegnet fra en adresse) og dem, man selv sætter ind under Omgivelser. Bruges til skygge i Analyse og som
// tynde omrids på situationsplanen. Højden måles i Danmarks Højdemodel (laser fra fly). Kan den ikke måles, er den et skøn, man selv kan vælge. Rene funktioner (ingen DOM).
import { heightAt } from "./dsm.js";
import { TING } from "./omgivelser.js";

const ringMid = (p) => p.reduce((q, a) => [q[0] + a[0] / p.length, q[1] + a[1] / p.length], [0, 0]), ringArea = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const RAEK = 60000, MAX = 40, r0 = Math.round;
/** Højden på nabohuse fra kortet: h i mm, midt mellem tagfod og kip for skrå tage. */
export const NABOHOEJDE = { et: { navn: "Ét plan", h: 4300 }, halvanden: { navn: "1½ plan", h: 5600 }, to: { navn: "To plan", h: 7300 }, etage: { navn: "Etagehuse", h: 13000 } };
export const hoejdeAf = (m) => (NABOHOEJDE[m.analyse?.nabohoejde] ? m.analyse.nabohoejde : "et");

/**
 * Bygningens højde i mm ud fra højdemodellen (overflade minus terræn): den højde, 70 % af taget ligger under – mellem midten og kippen, så skyggen ikke bliver for kort.
 * ring i UTM. null, når mindre end 60 % af bygningen er målt, eller når der ingen bygning var, da der blev målt.
 */
export function maalHoejde(g, ring) {
  if (!g?.H || !(ring?.length > 2)) return null; const X = ring.map((p) => p[0]), Y = ring.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), trin = Math.max(0.4, Math.min(g.cell, Math.min(x1 - x0, y1 - y0) / 6)), Z = []; let n = 0;
  const inde = (x, y) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [p, q] = ring[j]; if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c; } return c; }, fri = Math.min(0.8, Math.min(x1 - x0, y1 - y0) / 5);   // uden om tagkanten, hvor målingen rammer både tag og jord
  for (let x = x0 + trin / 2; x < x1; x += trin) for (let y = y0 + trin / 2; y < y1; y += trin) { if (![[0, 0], [fri, 0], [-fri, 0], [0, fri], [0, -fri]].every(([a, b]) => inde(x + a, y + b))) continue; n++; const z = heightAt(g, x, y); if (Number.isFinite(z)) Z.push(z); }
  if (Z.length < 4 || Z.length < n * 0.6) return null; Z.sort((a, b) => a - b); return Z[Z.length >> 1] < 1.8 ? null : r0(Z[Math.floor((Z.length - 1) * 0.7)] * 10) * 100;
}
/** Læg nabohusene ind i tegningens mål: m.site.naboer = [{ pts, areal, h? }] (h i mm, når den er målt i højdemodellen g). Uden kortets ramme eller uden naboer returneres m uændret. */
export function medNaboer(m, ringe, g = null) {
  const f = m?.site?.frame || m?.site?.fotoFrame; if (!f || !Number.isFinite(f.cx) || !ringe?.length) return m; const c = Math.cos(-f.theta), s = Math.sin(-f.theta), T = ([x, y]) => { const a = x - f.cx, b = y - f.cy; return [r0((a * c - b * s) * 1000 - f.sx), r0((a * s + b * c) * 1000 - f.sy)]; };
  const X = (m.walls || []).flatMap((w) => [w.x1, w.x2]), Y = (m.walls || []).flatMap((w) => [w.y1, w.y2]), P = m.site.grundPts || [], mid = X.length ? [(Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2] : P.length ? ringMid(P) : [0, 0];
  const L = ringe.map((r) => ({ pts: r.map(T), areal: r0(Math.abs(ringArea(r))), ring: r })).filter((n) => n.areal >= 8).map((n) => ({ n, a: Math.hypot(...ringMid(n.pts).map((v, i) => v - mid[i])) })).filter((q) => q.a < RAEK).sort((p, q) => p.a - q.a).slice(0, MAX).map(({ n: { ring, ...n } }) => { const h = maalHoejde(g, ring); return h ? { ...n, h } : n; });
  return L.length ? { ...m, site: { ...m.site, naboer: L } } : m;
}
/** Alt om huset, der kan skygge: [{ pts (mm), h (mm over jorden), kort }]. */
export function nabohuse(m) {
  const H = NABOHOEJDE[hoejdeAf(m)].h, ud = (m.site?.naboer || []).filter((n) => n.pts?.length > 2).map((n) => ({ pts: n.pts, h: n.h || (n.areal < 45 ? 2600 : H), kort: true, maalt: !!n.h }));
  for (const t of Array.isArray(m.omg?.ting) ? m.omg.ting : []) {
    if (!["nabo", "blok", "haek"].includes(t?.t) || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue; const s = t.s || 1, w = ((t.w || TING[t.t].w) * s) / 2, d = ((t.d || TING[t.t].d) * s) / 2, a = ((t.r || 0) * Math.PI) / 180, c = Math.cos(a), q = Math.sin(a);
    ud.push({ pts: [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => [r0(t.x + x * c - y * q), r0(t.y + x * q + y * c)]), h: (t.t === "blok" ? (t.h || 4) * 3100 + 500 : t.t === "nabo" ? 2700 + d * 0.36 / s + 180 : 1450) * s, kort: false });
  }
  return ud;
}
/** Klip en flade til kortets kant (Sutherland-Hodgman). */
export function klip(P, b) { for (const [i, v, s] of [[0, b.x0, 1], [0, b.x1, -1], [1, b.y0, 1], [1, b.y1, -1]]) { const ud = []; P.forEach((p, k) => { const q = P[(k + 1) % P.length], a = (p[i] - v) * s, c = (q[i] - v) * s; if (a >= 0) ud.push(p); if (a >= 0 !== c >= 0) { const t = a / (a - c); ud.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); P = ud; } return P; }
