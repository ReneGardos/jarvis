// Nabohuse: fra kortet (når huset er tegnet fra en adresse) og dem, man selv sætter ind under Omgivelser. Bruges til skygge i Analyse og som
// tynde omrids på situationsplanen. Kortet kender ikke højden, så den er et skøn, man selv kan vælge. Rene funktioner (ingen DOM).
import { TING } from "./omgivelser.js";

const ringMid = (p) => p.reduce((q, a) => [q[0] + a[0] / p.length, q[1] + a[1] / p.length], [0, 0]), ringArea = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const RAEK = 60000, MAX = 40, r0 = Math.round;
/** Højden på nabohuse fra kortet: h i mm, midt mellem tagfod og kip for skrå tage. */
export const NABOHOEJDE = { et: { navn: "Ét plan", h: 4300 }, halvanden: { navn: "1½ plan", h: 5600 }, to: { navn: "To plan", h: 7300 }, etage: { navn: "Etagehuse", h: 13000 } };
export const hoejdeAf = (m) => (NABOHOEJDE[m.analyse?.nabohoejde] ? m.analyse.nabohoejde : "et");

/** Læg nabohusene ind i tegningens mål: m.site.naboer = [{ pts, areal }]. Uden kortets ramme eller uden naboer returneres m uændret. */
export function medNaboer(m, ringe) {
  const f = m?.site?.frame || m?.site?.fotoFrame; if (!f || !Number.isFinite(f.cx) || !ringe?.length) return m; const c = Math.cos(-f.theta), s = Math.sin(-f.theta), T = ([x, y]) => { const a = x - f.cx, b = y - f.cy; return [r0((a * c - b * s) * 1000 - f.sx), r0((a * s + b * c) * 1000 - f.sy)]; };
  const X = (m.walls || []).flatMap((w) => [w.x1, w.x2]), Y = (m.walls || []).flatMap((w) => [w.y1, w.y2]), P = m.site.grundPts || [], mid = X.length ? [(Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2] : P.length ? ringMid(P) : [0, 0];
  const L = ringe.map((r) => ({ pts: r.map(T), areal: r0(Math.abs(ringArea(r))) })).filter((n) => n.areal >= 8).map((n) => ({ n, a: Math.hypot(...ringMid(n.pts).map((v, i) => v - mid[i])) })).filter((q) => q.a < RAEK).sort((p, q) => p.a - q.a).slice(0, MAX).map((q) => q.n);
  return L.length ? { ...m, site: { ...m.site, naboer: L } } : m;
}
/** Alt om huset, der kan skygge: [{ pts (mm), h (mm over jorden), kort }]. */
export function nabohuse(m) {
  const H = NABOHOEJDE[hoejdeAf(m)].h, ud = (m.site?.naboer || []).filter((n) => n.pts?.length > 2).map((n) => ({ pts: n.pts, h: n.areal < 45 ? 2600 : H, kort: true }));
  for (const t of Array.isArray(m.omg?.ting) ? m.omg.ting : []) {
    if (!["nabo", "blok", "haek"].includes(t?.t) || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue; const s = t.s || 1, w = ((t.w || TING[t.t].w) * s) / 2, d = ((t.d || TING[t.t].d) * s) / 2, a = ((t.r || 0) * Math.PI) / 180, c = Math.cos(a), q = Math.sin(a);
    ud.push({ pts: [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => [r0(t.x + x * c - y * q), r0(t.y + x * q + y * c)]), h: (t.t === "blok" ? (t.h || 4) * 3100 + 500 : t.t === "nabo" ? 2700 + d * 0.36 / s + 180 : 1450) * s, kort: false });
  }
  return ud;
}
/** Klip en flade til kortets kant (Sutherland-Hodgman). */
export function klip(P, b) { for (const [i, v, s] of [[0, b.x0, 1], [0, b.x1, -1], [1, b.y0, 1], [1, b.y1, -1]]) { const ud = []; P.forEach((p, k) => { const q = P[(k + 1) % P.length], a = (p[i] - v) * s, c = (q[i] - v) * s; if (a >= 0) ud.push(p); if (a >= 0 !== c >= 0) { const t = a / (a - c); ud.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); P = ud; } return P; }
