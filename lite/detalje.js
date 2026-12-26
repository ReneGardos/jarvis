// Fri tegning oven på planen (som "detail lines", noter og skravering i Revit/BricsCAD), egne lag og egne komponenter.
// Alt ligger i m.detalje = [{ id, k, pts, r, tekst, lag, farve, stil, tyk, moenster, afst, flader, grp }] i mm (nord = større y)
// og m.lag = [{ navn, farve, vis, laas }]. Rene funktioner: hver ændring giver en ny tegning. Skærmen ligger i detalje-ui.js.
import { CATALOG, itemBox } from "./cad-items.js";

const clone = (x) => JSON.parse(JSON.stringify(x)), uid = () => Math.random().toString(36).slice(2, 9), r0 = (v) => Math.round(v);
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const STD_LAG = "Detaljer";
export const FARVER = { auto: ["Sort/hvid", null, 7], roed: ["Rød", "#e5484d", 1], blaa: ["Blå", "#3b82f6", 5], groen: ["Grøn", "#30a46c", 3], orange: ["Orange", "#f08c2e", 30], lilla: ["Lilla", "#a06be0", 6], graa: ["Grå", "#8b93a0", 8] };
export const STILE = { fuld: "Fuld", stiplet: "Stiplet", prik: "Prikket", streg: "Streg-prik" };
export const TYKKELSER = [0.18, 0.25, 0.35, 0.5, 0.7, 1];
export const MOENSTRE = { skraa: "Skrå", kryds: "Krydset", vandret: "Vandret", lodret: "Lodret", tern: "Tern/fliser", mursten: "Mursten", prikker: "Prikker (beton)", massiv: "Farvet flade" };
export const NAVN = { linje: "Linje", rekt: "Rektangel", cirkel: "Cirkel", bue: "Bue", note: "Note", skravering: "Skravering", sky: "Revisionssky", vinkel: "Vinkelmål", maal: "Mål" };
const DASH = { stiplet: [6, 4], prik: [1, 3], streg: [10, 3, 1, 3] };

export const lagAf = (m) => { const l = m?.lag || []; return l.some((q) => q.navn === STD_LAG) ? l : [{ navn: STD_LAG, farve: "auto", vis: true, laas: false }, ...l]; };
const lagInfo = (m, e) => lagAf(m).find((l) => l.navn === (e.lag || STD_LAG)) || { navn: e.lag, farve: "auto", vis: true };
export const synlige = (m) => (m?.detalje || []).filter((e) => lagInfo(m, e).vis !== false);
export const laast = (m, id) => { const e = (m?.detalje || []).find((q) => q.id === id); return !!e && !!lagInfo(m, e).laas; };

// ---------------- Lav og ret ----------------
export function tilfoej(m, e) { const n = clone(m); if (e.pts?.length > 1 && e.k !== "note" && Math.hypot(e.pts[0][0] - e.pts[1][0], e.pts[0][1] - e.pts[1][1]) < 5) throw new Error("Punkterne ligger oven i hinanden."); const ny = { id: uid(), lag: STD_LAG, ...e, pts: (e.pts || []).map((p) => p.map(r0)) }; (n.detalje ||= []).push(ny); return { m: n, id: ny.id }; }
const med = (m, id, fn) => { const n = clone(m), i = (n.detalje || []).findIndex((q) => q.id === id); if (i < 0) throw new Error("Den del findes ikke længere."); if (laast(m, id)) throw new Error(`Laget "${lagInfo(m, m.detalje[i]).navn}" er låst.`); fn(n.detalje[i], n, i); return n; };
export const forlaeng = (m, id, p) => med(m, id, (e) => { const s = e.pts[e.pts.length - 1]; if (Math.hypot(s[0] - p[0], s[1] - p[1]) >= 5) e.pts.push(p.map(r0)); });
export const retDetalje = (m, id, patch) => med(m, id, (e) => { for (const [k, v] of Object.entries(patch)) if (v === "" || v === null || v === undefined) delete e[k]; else e[k] = v; });
export const sletDetalje = (m, id) => med(m, id, (_, n, i) => n.detalje.splice(i, 1));
const flytE = (e, dx, dy) => { e.pts = e.pts.map(([x, y]) => [r0(x + dx), r0(y + dy)]); if (e.flader) e.flader = e.flader.map((f) => f.map(([x, y]) => [r0(x + dx), r0(y + dy)])); };
const drejE = (e, cx, cy) => { const r = ([x, y]) => [r0(cx - (y - cy)), r0(cy + (x - cx))]; e.pts = e.pts.map(r); if (e.flader) e.flader = e.flader.map((f) => f.map(r)); };
export const flytDetalje = (m, id, dx, dy) => med(m, id, (e) => flytE(e, dx, dy));
export const flytPunkt = (m, id, i, p) => med(m, id, (e) => { if (e.k === "cirkel" && i === 1) e.r = Math.max(10, r0(Math.hypot(p[0] - e.pts[0][0], p[1] - e.pts[0][1]))); else if (e.pts[i]) { e.pts[i] = p.map(r0); if (e.flader?.length === 1) e.flader = [clone(e.pts)]; } });
export const drejDetalje = (m, id) => med(m, id, (e) => { const b = boks(e); drejE(e, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2); });
export function kopierDetalje(m, id, d = 300) { const e = (m.detalje || []).find((q) => q.id === id); if (!e) throw new Error("Den del findes ikke længere."); const n = clone(m), k = { ...clone(e), id: uid() }; delete k.grp; flytE(k, d, -d); n.detalje.push(k); return { m: n, id: k.id }; }
export function boks(e) { const P = e.k === "bue" || e.k === "sky" || e.k === "vinkel" || e.k === "maal" ? kontur(e).flat() : [...(e.pts || []), ...(e.flader || []).flat()]; if (e.k === "cirkel") { const [x, y] = e.pts[0]; return { x0: x - e.r, y0: y - e.r, x1: x + e.r, y1: y + e.r }; } return { x0: Math.min(...P.map((p) => p[0])), y0: Math.min(...P.map((p) => p[1])), x1: Math.max(...P.map((p) => p[0])), y1: Math.max(...P.map((p) => p[1])) }; }
/** Linjens samlede længde og sidste vinkel (grader mod uret fra øst). */
export function linjeMaal(e) { let l = 0; for (let i = 1; i < e.pts.length; i++) l += Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]); const [a, b] = e.pts.slice(-2); return { l: r0(l), v: r0(((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 360) % 360) }; }
/** Ret længde og/eller vinkel på en linje med to punkter. */
export const saetLinje = (m, id, { l, v }) => med(m, id, (e) => { const nu = linjeMaal(e), L = Math.max(5, l ?? nu.l), a = ((v ?? nu.v) * Math.PI) / 180; e.pts[1] = [r0(e.pts[0][0] + Math.cos(a) * L), r0(e.pts[0][1] + Math.sin(a) * L)]; });
/** Skravér et helt rum: r fra detectRooms. */
export const skraverRum = (m, r, x = {}) => { const f = (r.rects?.length ? r.rects : [r.bbox]).map((q) => [[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1]].map((p) => p.map(r0))); return tilfoej(m, { k: "skravering", pts: f[0], flader: f, moenster: "skraa", afst: 200, ...x }); };
/** Punkter, man kan fange på: ender, hjørner, midter og centrum. */
export function fangPunkter(m) { return synlige(m).flatMap((e) => (e.k === "note" ? [] : e.k === "cirkel" ? [[...e.pts[0], "midpoint"], [e.pts[0][0] + e.r, e.pts[0][1], "endpoint"], [e.pts[0][0] - e.r, e.pts[0][1], "endpoint"], [e.pts[0][0], e.pts[0][1] + e.r, "endpoint"], [e.pts[0][0], e.pts[0][1] - e.r, "endpoint"]] : kontur(e).flatMap((l) => l.flatMap((p, i) => (i ? [[...p, "endpoint"], [(p[0] + l[i - 1][0]) / 2, (p[1] + l[i - 1][1]) / 2, "midpoint"]] : [[...p, "endpoint"]]))))); }
export function fang(m, [x, y], tol) { let best = null; for (const [px, py, kind] of fangPunkter(m)) { const d = Math.hypot(px - x, py - y) * (kind === "midpoint" ? 1.2 : 1); if (d <= tol && (!best || d < best.d)) best = { d, p: [px, py], kind }; } return best; }

// ---------------- Lag ----------------
export function nytLag(m, navn) { navn = String(navn || "").trim().slice(0, 40); if (!navn) throw new Error("Laget skal have et navn."); if (lagAf(m).some((l) => l.navn.toLowerCase() === navn.toLowerCase())) throw new Error("Det lag findes allerede."); return { ...clone(m), lag: [...clone(lagAf(m)), { navn, farve: "auto", vis: true, laas: false }] }; }
export const retLag = (m, navn, patch) => ({ ...clone(m), lag: clone(lagAf(m)).map((l) => (l.navn === navn ? { ...l, ...patch } : l)) });
export function sletLag(m, navn) { if (navn === STD_LAG) throw new Error("Laget Detaljer kan ikke slettes."); const n = clone(m); n.lag = lagAf(n).filter((l) => l.navn !== navn); for (const e of n.detalje || []) if (e.lag === navn) e.lag = STD_LAG; return n; }

// ---------------- Geometri til skærm, papir og DXF ----------------
/** Omrids som punktrækker (cirkler ikke med). */
export function kontur(e) { if (e.k === "bue") { const q = bueData(e); if (!q) return [[e.pts[0], e.pts[2]]]; const n = Math.max(8, Math.ceil(Math.abs(q.sw) / (Math.PI / 24))); return [Array.from({ length: n + 1 }, (_, i) => [q.c[0] + q.r * Math.cos(q.a0 + (q.sw * i) / n), q.c[1] + q.r * Math.sin(q.a0 + (q.sw * i) / n)])]; }
  if (e.k === "sky") return [skyPts(e)];
  if (e.k === "maal") return maalData(e).streger;
  if (e.k === "vinkel") { const q = vinkelMaal(e), n = Math.max(6, Math.ceil(Math.abs(q.sw) / (Math.PI / 24))), t = e.pts[0]; return [Array.from({ length: n + 1 }, (_, i) => [t[0] + q.r * Math.cos(q.a0 + (q.sw * i) / n), t[1] + q.r * Math.sin(q.a0 + (q.sw * i) / n)]), [e.pts[1], t, e.pts[2]]]; }
  if (e.k === "rekt") { const [a, b] = e.pts; return [[a, [b[0], a[1]], b, [a[0], b[1]], a]]; } if (e.k === "skravering") return (e.flader || [e.pts]).map((f) => [...f, f[0]]); if (e.k === "cirkel") return []; return [e.pts]; }
/** Bue gennem tre punkter (start, punkt på buen, slut) → { c, r, a0, sw } eller null, når punkterne ligger på linje. */
export function bueData(e) {
  const [a, m, b] = e.pts, d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])); if (Math.abs(d) < 1e-6) return null;
  const A = a[0] ** 2 + a[1] ** 2, M = m[0] ** 2 + m[1] ** 2, B = b[0] ** 2 + b[1] ** 2, cx = (A * (m[1] - b[1]) + M * (b[1] - a[1]) + B * (a[1] - m[1])) / d, cy = (A * (b[0] - m[0]) + M * (a[0] - b[0]) + B * (m[0] - a[0])) / d, r = Math.hypot(a[0] - cx, a[1] - cy); if (!(r < 5e6)) return null;
  const v = (p) => Math.atan2(p[1] - cy, p[0] - cx), T = 2 * Math.PI, n = (x) => ((x % T) + T) % T, a0 = v(a); let sw = n(v(b) - a0); if (n(v(m) - a0) > sw) sw -= T;   // den vej rundt, der går gennem midtpunktet
  return { c: [cx, cy], r, a0, sw, l: Math.abs(sw) * r };
}
/** Mållinje mellem to punkter (som DIMLINEAR): pts[2] er, hvor mållinjen ligger. Ligger den over eller under punkterne, måles vandret – ved siden af måles lodret. */
export function maalData(e) {
  const [a, b, p] = e.pts, uden = (v, q, r) => Math.max(Math.min(q, r) - v, v - Math.max(q, r), 0), dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]), vandret = dx < 5 ? false : dy < 5 ? true : uden(p[1], a[1], b[1]) >= uden(p[0], a[0], b[0]);
  const A = vandret ? [a[0], p[1]] : [p[0], a[1]], B = vandret ? [b[0], p[1]] : [p[0], b[1]], t = 60, l = Math.round(vandret ? dx : dy), ud = (q, Q) => { const L = Math.hypot(Q[0] - q[0], Q[1] - q[1]) || 1; return [[q[0] + ((Q[0] - q[0]) / L) * Math.min(80, L / 2), q[1] + ((Q[1] - q[1]) / L) * Math.min(80, L / 2)], [Q[0] + ((Q[0] - q[0]) / L) * 60, Q[1] + ((Q[1] - q[1]) / L) * 60]]; };
  return { l, vandret, midt: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], streger: [[A, B], ud(a, A), ud(b, B), [[A[0] - t, A[1] - t], [A[0] + t, A[1] + t]], [[B[0] - t, B[1] - t], [B[0] + t, B[1] + t]]] };
}
/** Vinkel mellem to ben fra toppunktet pts[0] → { grader, r, a0, sw } (den korte vej rundt). */
export function vinkelMaal(e) { const [t, p, q] = e.pts, a0 = Math.atan2(p[1] - t[1], p[0] - t[0]), T = 2 * Math.PI; let sw = (((Math.atan2(q[1] - t[1], q[0] - t[0]) - a0) % T) + T) % T; if (sw > Math.PI) sw -= T; return { grader: Math.round((Math.abs(sw) * 1800) / Math.PI) / 10, r: Math.max(150, Math.min(Math.hypot(p[0] - t[0], p[1] - t[1]), Math.hypot(q[0] - t[0], q[1] - t[1]), 3000) * 0.45), a0, sw }; }
/** Revisionssky: buer hele vejen rundt om firkanten mellem to hjørner. */
function skyPts(e) {
  const x0 = Math.min(e.pts[0][0], e.pts[1][0]), x1 = Math.max(e.pts[0][0], e.pts[1][0]), y0 = Math.min(e.pts[0][1], e.pts[1][1]), y1 = Math.max(e.pts[0][1], e.pts[1][1]), H = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], c = Math.max(120, Math.min(450, Math.min(x1 - x0, y1 - y0) / 2.5)), ud = [];
  for (let k = 0; k < 4; k++) { const a = H[k], b = H[(k + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = Math.max(1, Math.round(L / c)), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, r = L / n / 2;
    for (let i = 0; i < n; i++) { const mx = a[0] + ux * r * (2 * i + 1), my = a[1] + uy * r * (2 * i + 1); for (let j = 0; j < 6; j++) { const v = (Math.PI * j) / 6, co = Math.cos(v) * r, si = Math.sin(v) * r * 0.8; ud.push([mx - ux * co + uy * si, my - uy * co - ux * si]); } } }
  ud.push(ud[0]); return ud;
}
/** Teksten, der hører til en sky (revisionsbogstav) eller et vinkelmål. */
function maerke(e, fs = 250) { if (e.k === "maal") { const q = maalData(e); return { x: q.midt[0], y: q.midt[1], t: e.tekst || String(q.l), rot: q.vandret ? 0 : -90, dy: fs * 0.62 }; } if (e.k === "vinkel") { const q = vinkelMaal(e), v = q.a0 + q.sw / 2, d = q.r + 260; return { x: e.pts[0][0] + Math.cos(v) * d, y: e.pts[0][1] + Math.sin(v) * d, t: `${String(q.grader).replace(".", ",")}°` }; } if (e.k === "sky" && e.rev) return { x: Math.max(e.pts[0][0], e.pts[1][0]) + 260, y: Math.max(e.pts[0][1], e.pts[1][1]) + 260, t: e.rev }; return null; }
/** Fladens areal i m² (skravering, firkant, cirkel). */
export function areal(e) { if (e.k === "cirkel") return (Math.PI * e.r * e.r) / 1e6; if (e.k === "rekt") { const b = boks(e); return ((b.x1 - b.x0) * (b.y1 - b.y0)) / 1e6; } if (e.k !== "skravering") return 0; return (e.flader || [e.pts]).reduce((s, f) => s + Math.abs(f.reduce((a, p, i) => { const q = f[(i + 1) % f.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, 0) / 1e6; }

// ---------------- Noter og mål på snit og facader ----------------
/** m.noter = { "f:south": [...], "s:A": [...], "s:d1": [...] } i arkets egne mål (mm, y opad). Lægges på, hver gang arket tegnes – skærm, udskrift og tegningssæt. */
export function medNoter(svg, m, ark) {
  const L = m?.noter?.[ark]; if (!L?.length || typeof svg !== "string") return svg; const vb = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+)/.exec(svg), i = svg.lastIndexOf("</svg>"); if (!vb || i < 0) return svg;
  return svg.slice(0, i) + `<g class="ark-noter">${detaljeSVG({ detalje: L, lag: m.lag }, { papir: true, maalestok: arkSkala(+vb[3]) })}</g>` + svg.slice(i);
}
export const arkSkala = (bredde) => Math.max(4, Math.min(150, bredde / 170));
export function noterPaa(m, ark, fn) { const n = { ...m, noter: { ...(m.noter || {}) } }, r = fn(clone({ detalje: n.noter[ark] || [], lag: m.lag })); if (r.detalje?.length) n.noter[ark] = r.detalje; else delete n.noter[ark]; if (!Object.keys(n.noter).length) delete n.noter; return n; }
/** Den del, der ligger nærmest punktet (inden for tol mm) – teksten på en note tæller som en kasse. */
export function naerDel(m, [x, y], tol, fs = 250) {
  let bedst = null; const seg = (a, b) => { const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / L2)); return Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[1] + (b[1] - a[1]) * t - y); };
  for (const e of synlige(m)) { let d = Infinity; if (e.k === "cirkel") d = Math.abs(Math.hypot(x - e.pts[0][0], y - e.pts[0][1]) - e.r); else for (const l of kontur(e)) for (let i = 1; i < l.length; i++) d = Math.min(d, seg(l[i - 1], l[i]));
    if (e.k === "note") { const b = e.pts[e.pts.length - 1], ve = e.pts.length > 1 && e.pts[0][0] > b[0], L = String(e.tekst || "").split("\n"), w = Math.max(...L.map((t) => t.length)) * fs * 0.58 + fs * 0.5, h = L.length * fs * 0.75, x0 = ve ? b[0] - w : b[0]; if (x > x0 && x < x0 + w && Math.abs(y - b[1]) < h) d = 0; }
    if (d <= tol && (!bedst || d < bedst.d)) bedst = { d, id: e.id }; }
  return bedst?.id || "";
}

// ---------------- Kommandoer som i AutoCAD: parallel, spejl, række, skalér ----------------
const findE = (m, id) => { const e = (m.detalje || []).find((q) => q.id === id); if (!e) throw new Error("Den del findes ikke længere."); return e; };
const tilf = (m, k) => { const n = clone(m); delete k.grp; k.id = uid(); k.pts = k.pts.map((p) => p.map(r0)); n.detalje.push(k); return { m: n, id: k.id }; };
/** Parallel kopi i afstanden d (mm). Plus er udad for firkant, cirkel og bue, og til venstre for en linjes retning. */
export function parallel(m, id, d) {
  const e = findE(m, id), k = clone(e); if (!Number.isFinite(d) || !d) throw new Error("Skriv en afstand i mm.");
  if (e.k === "cirkel") { if (e.r + d < 10) throw new Error("Så lille kan cirklen ikke blive."); k.r = r0(e.r + d); }
  else if (e.k === "rekt") { const b = boks(e); if (b.x1 - b.x0 + 2 * d < 10 || b.y1 - b.y0 + 2 * d < 10) throw new Error("Så lille kan firkanten ikke blive."); k.pts = [[b.x0 - d, b.y0 - d], [b.x1 + d, b.y1 + d]]; }
  else if (e.k === "bue") { const q = bueData(e); if (!q || q.r + d < 10) throw new Error("Buen kan ikke flyttes så langt ind."); const f = (q.r + d) / q.r; k.pts = e.pts.map((p) => [q.c[0] + (p[0] - q.c[0]) * f, q.c[1] + (p[1] - q.c[1]) * f]); }
  else if (e.k === "linje") { const P = e.pts, N = P.slice(1).map((p, i) => { const L = Math.hypot(p[0] - P[i][0], p[1] - P[i][1]) || 1; return [(-(p[1] - P[i][1]) / L) * d, ((p[0] - P[i][0]) / L) * d]; });
    k.pts = P.map((p, i) => { const a = N[Math.max(0, i - 1)], b = N[Math.min(N.length - 1, i)]; if (i === 0 || i === P.length - 1) return [p[0] + (i ? a : b)[0], p[1] + (i ? a : b)[1]];
      const p0 = P[i - 1], p2 = P[i + 1], d1 = [p[0] - p0[0], p[1] - p0[1]], d2 = [p2[0] - p[0], p2[1] - p[1]], kr = d1[0] * d2[1] - d1[1] * d2[0]; if (Math.abs(kr) < 1e-6) return [p[0] + a[0], p[1] + a[1]];
      const t = ((p[0] + b[0] - p0[0] - a[0]) * d2[1] - (p[1] + b[1] - p0[1] - a[1]) * d2[0]) / kr; return [p0[0] + a[0] + d1[0] * t, p0[1] + a[1] + d1[1] * t]; }); }
  else throw new Error("Parallel virker på linjer, firkanter, cirkler og buer.");
  return tilf(m, k);
}
/** Spejlvend på stedet: akse "x" bytter venstre og højre, "y" bytter op og ned. */
export const spejl = (m, id, akse = "x") => med(m, id, (e) => { const b = boks(e), f = akse === "y" ? ([x, y]) => [x, r0(b.y0 + b.y1 - y)] : ([x, y]) => [r0(b.x0 + b.x1 - x), y]; e.pts = e.pts.map(f); if (e.flader) e.flader = e.flader.map((l) => l.map(f)); });
/** Række: antal i alt (med den første) og afstanden mellem dem. */
export function raekke(m, id, antal, dx, dy = 0) { const e = findE(m, id); antal = Math.round(antal); if (!(antal >= 2 && antal <= 50)) throw new Error("Antal skal være mellem 2 og 50."); if (!dx && !dy) throw new Error("Skriv en afstand i mm."); const n = clone(m), ids = []; for (let i = 1; i < antal; i++) { const k = { ...clone(e), id: uid() }; delete k.grp; flytE(k, dx * i, dy * i); n.detalje.push(k); ids.push(k.id); } return { m: n, ids }; }
/** Skalér om midten. */
export const skaler = (m, id, f) => { if (!(f > 0.01 && f < 100)) throw new Error("Faktoren skal være et tal over 0."); return med(m, id, (e) => { const b = boks(e), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, g = ([x, y]) => [r0(cx + (x - cx) * f), r0(cy + (y - cy) * f)]; e.pts = e.pts.map(g); if (e.flader) e.flader = e.flader.map((l) => l.map(g)); if (e.r) e.r = Math.max(5, r0(e.r * f)); }); };

// ---------------- Trim, forlæng og hjørne (TRIM, EXTEND og FILLET i AutoCAD) ----------------
/** Alle kanter, man kan klippe mod eller forlænge hen til: det, der er tegnet, og væggenes sider og ender. */
function kanter(m, undtagen) {
  const S = [];
  for (const e of synlige(m)) { if (e.id === undtagen || e.k === "note" || e.k === "vinkel") continue; const L = e.k === "cirkel" ? [Array.from({ length: 65 }, (_, i) => [e.pts[0][0] + e.r * Math.cos((i * Math.PI) / 32), e.pts[0][1] + e.r * Math.sin((i * Math.PI) / 32)])] : kontur(e); for (const l of L) for (let i = 1; i < l.length; i++) S.push([l[i - 1], l[i]]); }
  for (const w of m.walls || []) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) continue; const t = (w.thickness || 100) / 2, nx = (-(w.y2 - w.y1) / L) * t, ny = ((w.x2 - w.x1) / L) * t, H = [[w.x1 + nx, w.y1 + ny], [w.x2 + nx, w.y2 + ny], [w.x2 - nx, w.y2 - ny], [w.x1 - nx, w.y1 - ny]]; for (let i = 0; i < 4; i++) S.push([H[i], H[(i + 1) % 4]]); }
  return S;
}
/** Hvor på a→b (0 = a, 1 = b, også uden for) krydser linjen stykket c–d? null, når de ikke mødes. */
const kryds = (a, b, c, d, helt = false) => { const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], k = rx * sy - ry * sx; if (Math.abs(k) < 1e-9) return null; const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k; return helt || (u >= -1e-6 && u <= 1 + 1e-6) ? ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k : null; };
const laengde = (L) => L.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - L[i][0], p[1] - L[i][1]), 0);
/** Klip det stykke væk, der blev trykket på (p), mellem de nærmeste kryds med andre streger og vægge. */
export function trim(m, id, p) {
  const e = findE(m, id); if (laast(m, id)) throw new Error("Laget er låst."); if (e.k !== "linje" && e.k !== "rekt") throw new Error("Trim virker på linjer og firkanter.");
  const P = e.k === "rekt" ? kontur(e)[0] : e.pts, n1 = P.length - 1, lukket = P.length > 3 && Math.hypot(P[0][0] - P[n1][0], P[0][1] - P[n1][1]) < 1, K = kanter(m, id), G = [];
  let g0 = 0, bedst = Infinity; for (let i = 0; i < n1; i++) { const a = P[i], b = P[i + 1], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2)), d = Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1]); if (d < bedst) { bedst = d; g0 = i + t; }
    for (const [c, d2] of K) { const t2 = kryds(a, b, c, d2); if (t2 !== null && t2 >= -1e-6 && t2 <= 1 + 1e-6) G.push(i + Math.max(0, Math.min(1, t2))); } }
  const under = G.filter((g) => g < g0 - 1e-4), over = G.filter((g) => g > g0 + 1e-4); let lo = under.length ? Math.max(...under) : null, hi = over.length ? Math.min(...over) : null;
  if (lo === null && hi === null) throw new Error("Stregen krydser ikke noget her – brug Slet for at fjerne den helt.");
  const pkt = (g) => { const i = Math.min(n1 - 1, Math.floor(g)), t = g - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; };
  const del = (g1, g2) => { const ud = [pkt(g1)]; for (let i = Math.floor(g1) + 1; i < g2; i++) ud.push(P[i]); ud.push(pkt(g2)); return ud.filter((q, i) => !i || Math.hypot(q[0] - ud[i - 1][0], q[1] - ud[i - 1][1]) > 0.5); };
  let dele; if (lukket) { if (G.length < 2 || (lo === null && hi === null)) throw new Error("En lukket figur skal krydses to steder for at kunne klippes."); if (lo === null) lo = Math.max(...G); if (hi === null) hi = Math.min(...G); if (Math.abs(hi - lo) < 1e-4) throw new Error("En lukket figur skal krydses to steder for at kunne klippes."); dele = [hi > lo ? [...del(hi, n1), ...del(0, lo).slice(1)] : del(hi, lo)]; }
  else dele = [lo !== null ? del(0, lo) : null, hi !== null ? del(hi, n1) : null];
  dele = dele.filter((L) => L && L.length >= 2 && laengde(L) > 5);
  const n = clone(m), i = n.detalje.findIndex((q) => q.id === id), { flader, r, ...rest } = n.detalje[i]; void flader; void r;
  n.detalje.splice(i, 1, ...dele.map((L, j) => ({ ...clone(rest), k: "linje", id: j ? uid() : id, pts: L.map((q) => q.map(r0)) }))); return n;
}
/** Forlæng den ende, der er nærmest p, lige ud til det første, den rammer. */
export function forlaengTil(m, id, p) {
  const e = findE(m, id); if (e.k !== "linje") throw new Error("Forlæng virker på linjer."); const P = e.pts, sidst = Math.hypot(p[0] - P[0][0], p[1] - P[0][1]) > Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]), a = sidst ? P[P.length - 2] : P[1], b = sidst ? P[P.length - 1] : P[0];
  let t = Infinity; for (const [c, d] of kanter(m, id)) { const q = kryds(a, b, c, d); if (q !== null && q > 1 + 1e-6 && q < t) t = q; } if (!(t < Infinity)) throw new Error("Der er ikke noget at forlænge hen til i den retning.");
  return med(m, id, (x) => { x.pts[sidst ? x.pts.length - 1 : 0] = [r0(a[0] + (b[0] - a[0]) * t), r0(a[1] + (b[1] - a[1]) * t)]; });
}
/** Hjørne: to linjer forlænges eller klippes, så de mødes i ét punkt. p1 og p2 er, hvor der blev trykket (vælger enden på linjer med flere knæk). */
export function hjoerne(m, id1, id2, p1, p2) {
  if (id1 === id2) throw new Error("Tryk på to forskellige streger."); const e1 = findE(m, id1), e2 = findE(m, id2); if (e1.k !== "linje" || e2.k !== "linje") throw new Error("Hjørne virker på to linjer.");
  const ende = (e, p) => { const P = e.pts, n = P.length - 1; if (n === 1) return null; return Math.hypot(p[0] - P[0][0], p[1] - P[0][1]) > Math.hypot(p[0] - P[n][0], p[1] - P[n][1]); };
  const seg = (e, s) => (s ? [e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]] : [e.pts[1], e.pts[0]]), s1 = ende(e1, p1 || e1.pts[0]), s2 = ende(e2, p2 || e2.pts[0]), [a, b] = seg(e1, !!s1), [c, d] = seg(e2, !!s2), t = kryds(a, b, c, d, true);
  if (t === null) throw new Error("De to streger er parallelle og mødes aldrig."); const X = [r0(a[0] + (b[0] - a[0]) * t), r0(a[1] + (b[1] - a[1]) * t)];
  const saet = (x, s) => { const P = x.pts, n = P.length - 1, sidst = s === null ? Math.hypot(X[0] - P[0][0], X[1] - P[0][1]) > Math.hypot(X[0] - P[n][0], X[1] - P[n][1]) : s; P[sidst ? n : 0] = X; };
  return med(med(m, id1, (x) => saet(x, s1)), id2, (x) => saet(x, s2));
}

// ---------------- Revisioner (som i Revit): bogstav, dato og hvad der er ændret ----------------
export function nyRev(m, tekst = "", dato = new Date()) { const n = clone(m); if ((n.rev || []).length >= 26) throw new Error("Der er ikke flere bogstaver."); const b = String.fromCharCode(65 + (n.rev || []).length); (n.rev ||= []).push({ b, dato: dato.toISOString().slice(0, 10), tekst: String(tekst).slice(0, 120) }); return { m: n, b }; }
export const retRev = (m, b, tekst) => ({ ...clone(m), rev: (m.rev || []).map((r) => (r.b === b ? { ...r, tekst: String(tekst).slice(0, 120) } : r)) });

/** Skraveringens streger, klippet til fladen. Højst 1500 streger, så et stort areal med lille afstand ikke gør tegningen tung. */
export function skraveringLinjer(e) {
  const F = e.flader || [e.pts], b = boks(e), ud = [], prik = [], mo = e.moenster || "skraa"; if (mo === "massiv") return { linjer: [], prikker: [] };
  let a = Math.max(20, e.afst || 200); const D = Math.hypot(b.x1 - b.x0, b.y1 - b.y0); while (D / a > 1500) a *= 2;
  const klip = (px, py, ux, uy, t0 = -Infinity, t1 = Infinity) => { for (const f of F) { const T = []; for (let i = 0; i < f.length; i++) { const [x1, y1] = f[i], [x2, y2] = f[(i + 1) % f.length], d1 = (x1 - px) * -uy + (y1 - py) * ux, d2 = (x2 - px) * -uy + (y2 - py) * ux; if ((d1 > 0) === (d2 > 0)) continue; const k = d1 / (d1 - d2); T.push((x1 + (x2 - x1) * k - px) * ux + (y1 + (y2 - y1) * k - py) * uy); } T.sort((p, q) => p - q); for (let i = 0; i + 1 < T.length; i += 2) { const s = Math.max(T[i], t0), t = Math.min(T[i + 1], t1); if (t - s > 1) ud.push([[px + ux * s, py + uy * s], [px + ux * t, py + uy * t]]); } } };
  const vink = (g) => { const v = (g * Math.PI) / 180, ux = Math.cos(v), uy = Math.sin(v), c = [b.x0, b.x1].flatMap((x) => [b.y0, b.y1].map((y) => -x * uy + y * ux)), lo = Math.ceil(Math.min(...c) / a) * a, hi = Math.max(...c); for (let k = lo; k < hi; k += a) klip(-uy * k, ux * k, ux, uy); };
  if (mo === "skraa") vink(45); else if (mo === "kryds") { vink(45); vink(135); } else if (mo === "vandret") vink(0); else if (mo === "lodret") vink(90); else if (mo === "tern") { vink(0); vink(90); }
  else if (mo === "mursten") { vink(0); for (let y = Math.floor(b.y0 / a) * a, n = Math.floor(b.y0 / a); y < b.y1; y += a, n++) for (let x = Math.floor(b.x0 / (3 * a)) * 3 * a + (n % 2 ? 1.5 * a : 0); x < b.x1; x += 3 * a) klip(x, 0, 0, 1, y, y + a); }
  else if (mo === "prikker") { const inde = (x, y) => F.some((f) => { let c = false; for (let i = 0, j = f.length - 1; i < f.length; j = i++) if ((f[i][1] > y) !== (f[j][1] > y) && x < ((f[j][0] - f[i][0]) * (y - f[i][1])) / (f[j][1] - f[i][1]) + f[i][0]) c = !c; return c; }); let q = a; while (((b.x1 - b.x0) / q) * ((b.y1 - b.y0) / q) > 2500) q *= 1.5; const S = (n) => { const s = Math.sin(n * 127.1) * 43758.5; return s - Math.floor(s); }; let n = 1; for (let x = b.x0 + q / 2; x < b.x1; x += q) for (let y = b.y0 + q / 2; y < b.y1; y += q, n += 2) { const p = [x + (S(n) - 0.5) * q * 0.7, y + (S(n + 1) - 0.5) * q * 0.7]; if (inde(...p)) prik.push(p); } }
  return { linjer: ud, prikker: prik };
}
/** Opdel en streg i små streger (til DXF, som ikke har linjetyper her). */
function strejer(pts, stil, u = 25) { const D = DASH[stil]; if (!D) return pts.slice(1).map((p, i) => [pts[i], p]); const ud = []; let i = 0, rest = D[0] * u, til = true; for (let k = 1; k < pts.length; k++) { let [x, y] = pts[k - 1]; const [X, Y] = pts[k], L = Math.hypot(X - x, Y - y), ux = (X - x) / (L || 1), uy = (Y - y) / (L || 1); let t = 0; while (t < L - 0.5 && ud.length < 4000) { const s = Math.min(rest, L - t); if (til) ud.push([[x, y], [x + ux * s, y + uy * s]]); x += ux * s; y += uy * s; t += s; rest -= s; if (rest < 0.5) { i = (i + 1) % D.length; rest = D[i] * u; til = !til; } } } return ud; }
const farveAf = (m, e, papir) => { const f = FARVER[e.farve && e.farve !== "auto" ? e.farve : lagInfo(m, e).farve] || FARVER.auto; return f[1] || (papir ? "#1b1d21" : "var(--det, #e9eef5)"); };   /* --det skifter med lyst og mørkt papir */
/**
 * SVG for det frit tegnede. s = mm pr. skærmpixel (skærm) – på papir er s = 1 og tyk regnes i mm på papiret ved målestokken.
 * del: "flader" (skraveringer, under inventar og vægge) eller "streger". valgt = id, der fremhæves. hit = usynlige, brede streger til fingeren.
 */
export function detaljeSVG(m, { s = 10, papir = false, maalestok = 100, del = "alt", valgt = "", hit = false } = {}) {
  const Y = (p) => `${r0(p[0])},${r0(-p[1])}`, P = [];
  for (const e of synlige(m)) {
    const flade = e.k === "skravering"; if ((del === "flader") !== flade && del !== "alt") continue;
    const c = farveAf(m, e, papir), sw = papir ? (e.tyk || 0.25) * maalestok : Math.max(1, (e.tyk || 0.25) * 4.5) * s, u = papir ? maalestok * 0.35 : s * 1.6, d = DASH[e.stil] ? ` stroke-dasharray="${DASH[e.stil].map((v) => (v * u).toFixed(0)).join(" ")}"` : "", G = [];
    if (flade) { const { linjer, prikker } = skraveringLinjer(e), tyn = papir ? 0.13 * maalestok : 0.9 * s; const tegn = papir || (e.afst || 200) / s > 3;
      for (const f of e.flader || [e.pts]) G.push(`<polygon points="${f.map(Y).join(" ")}" fill="${c}" fill-opacity="${e.moenster === "massiv" ? 0.28 : tegn ? 0.04 : 0.16}" stroke="${e.kant === false ? "none" : c}" stroke-width="${sw}"${d}/>`);
      if (tegn && linjer.length) G.push(`<path d="${linjer.map(([a, b]) => `M${Y(a)}L${Y(b)}`).join("")}" stroke="${c}" stroke-width="${tyn}" stroke-opacity=".8" fill="none"/>`); if (tegn && prikker.length) G.push(`<path d="${prikker.map((p) => `M${Y(p)}h1`).join("")}" stroke="${c}" stroke-width="${tyn * 2.6}" stroke-linecap="round"/>`); }
    else if (e.k === "cirkel") G.push(`<circle cx="${e.pts[0][0]}" cy="${-e.pts[0][1]}" r="${e.r}" fill="none" stroke="${c}" stroke-width="${sw}"${d}/>`);
    else if (e.k === "note") { const [a, b] = e.pts.length > 1 ? e.pts : [null, e.pts[0]], fs = papir ? (e.fs || 2.5) * maalestok : Math.max(11 * s, (e.fs || 2.5) * 60), L = String(e.tekst || "Note").split("\n"), h = a && a[0] > b[0] ? "end" : "start", x = b[0] + (h === "end" ? -1 : 1) * fs * 0.3;
      if (a) { const v = Math.atan2(-(a[1] - b[1]), a[0] - b[0]), q = fs * 0.75, pil = [0.35, -0.35].map((w) => `${r0(a[0] - Math.cos(v + w) * q)},${r0(-a[1] - Math.sin(v + w) * q)}`); G.push(`<polyline points="${Y(b)} ${Y(a)}" fill="none" stroke="${c}" stroke-width="${sw}"/><polygon points="${Y(a)} ${pil.join(" ")}" fill="${c}"/>`); }
      G.push(...L.map((t, i) => `<text x="${r0(x)}" y="${r0(-b[1] + fs * 0.35 + (i - (L.length - 1) / 2) * fs * 1.25)}" font-size="${r0(fs)}" text-anchor="${h}" fill="${c}" font-family="Inter, Arial, sans-serif" paint-order="stroke" stroke="${papir ? "#fff" : "var(--det-bg, #10151d)"}" stroke-width="${(fs * 0.22).toFixed(1)}">${esc(t)}</text>`)); }
    else for (const l of kontur(e)) G.push(`<polyline points="${l.map(Y).join(" ")}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"${d}/>`);
    { const fs = papir ? 2.5 * maalestok : Math.max(11 * s, 150), T = maerke(e, fs); if (T) { const bg = papir ? "#fff" : "var(--det-bg, #10151d)"; G.push(`${e.k === "sky" ? `<polygon points="${[[0, 1.15], [-1.05, -0.65], [1.05, -0.65]].map(([dx, dy]) => `${r0(T.x + dx * fs)},${r0(-(T.y + dy * fs))}`).join(" ")}" fill="${bg}" stroke="${c}" stroke-width="${sw}"/>` : ""}<text ${T.dy ? `transform="translate(${r0(T.x)} ${r0(-T.y)}) rotate(${T.rot})" x="0" y="${r0(-T.dy * 0.6)}"` : `x="${r0(T.x)}" y="${r0(-T.y + fs * 0.35)}"`} font-size="${r0(fs)}" text-anchor="middle" fill="${c}" font-family="Inter, Arial, sans-serif" font-weight="600" paint-order="stroke" stroke="${bg}" stroke-width="${(fs * 0.22).toFixed(1)}">${esc(T.t)}</text>`); } }
    if (hit) { const w = 24 * s; if (e.k === "cirkel") G.push(`<circle cx="${e.pts[0][0]}" cy="${-e.pts[0][1]}" r="${e.r}" fill="none" stroke="transparent" stroke-width="${w}"/>`); else if (e.k === "note") { const b = e.pts[e.pts.length - 1], fs = Math.max(11 * s, (e.fs || 2.5) * 60), ve = e.pts.length > 1 && e.pts[0][0] > b[0], bw = Math.max(...String(e.tekst || "Note").split("\n").map((t) => t.length)) * fs * 0.58 + fs; G.push(`<rect x="${ve ? b[0] - bw : b[0]}" y="${-b[1] - Math.max(fs, 20 * s)}" width="${bw}" height="${2 * Math.max(fs, 20 * s)}" fill="transparent"/>`); } if (e.k !== "cirkel") for (const l of kontur(e)) G.push(`<polyline points="${l.map(Y).join(" ")}" fill="none" stroke="transparent" stroke-width="${w}"/>`); }
    if (valgt === e.id) { const b = boks(e), g = 6 * s; G.push(`<rect x="${b.x0 - g}" y="${-b.y1 - g}" width="${b.x1 - b.x0 + 2 * g}" height="${b.y1 - b.y0 + 2 * g}" fill="none" stroke="#40e0ff" stroke-width="${1.2 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`); }
    P.push(`<g data-det="${e.id}"${laast(m, e.id) ? ' data-laast="1"' : ""}>${G.join("")}</g>`);
  }
  return P.join("");
}
/** Til DXF: [{ navn, farve (ACI) }] og streger/tekster pr. lag. */
export function detaljeDXF(m) {
  const lag = lagAf(m).filter((l) => synlige(m).some((e) => (e.lag || STD_LAG) === l.navn)).map((l) => ({ navn: dxfLag(l.navn), farve: (FARVER[l.farve] || FARVER.auto)[2] })), linjer = [], cirkler = [], tekster = [];
  for (const e of synlige(m)) { const L = dxfLag(e.lag || STD_LAG);
    if (e.k === "cirkel") { cirkler.push({ x: e.pts[0][0], y: e.pts[0][1], r: e.r, lag: L }); continue; }
    if (e.k === "note") { const b = e.pts[e.pts.length - 1]; if (e.pts.length > 1) linjer.push({ a: b, b: e.pts[0], lag: L }); String(e.tekst || "").split("\n").forEach((t, i) => tekster.push({ x: b[0], y: b[1] - i * 300, t, h: (e.fs || 2.5) * 80, lag: L })); continue; }
    for (const l of kontur(e)) for (const [a, b] of strejer(l, e.stil)) linjer.push({ a, b, lag: L });
    { const T = maerke(e); if (T) tekster.push({ x: T.x, y: T.y, t: T.t.replace("°", "%%d"), h: 200, lag: L }); }
    if (e.k === "skravering") { const q = skraveringLinjer(e); for (const [a, b] of q.linjer) linjer.push({ a, b, lag: L }); for (const p of q.prikker) cirkler.push({ x: p[0], y: p[1], r: 6, lag: L }); }
  }
  return { lag, linjer, cirkler, tekster };
}
const dxfLag = (n) => String(n).toUpperCase().replace(/Æ/g, "AE").replace(/Ø/g, "OE").replace(/Å/g, "AA").replace(/[^A-Z0-9_-]+/g, "_").slice(0, 31) || "DETALJER";

// ---------------- Egne komponenter ----------------
/** Lav en komponent af det markerede: "w3" (væg), "i:id" (inventar), "d:id" (tegnet). Midten bliver komponentens nulpunkt. */
export function komponentAf(m, valgt, navn) {
  navn = String(navn || "").trim().slice(0, 40); if (!navn) throw new Error("Komponenten skal have et navn."); const K = [...valgt];
  const W = K.filter((k) => /^w\d/.test(k)).map((k) => clone(m.walls[+k.slice(1)])).filter(Boolean), I = K.filter((k) => k.startsWith("i:")).map((k) => clone((m.items || []).find((t) => t.id === k.slice(2)))).filter(Boolean), D = K.filter((k) => k.startsWith("d:")).map((k) => clone((m.detalje || []).find((t) => t.id === k.slice(2)))).filter(Boolean);
  if (!W.length && !I.length && !D.length) throw new Error("Markér noget først."); const B = [...W.map((w) => { const t = (w.thickness || 100) / 2; return { x0: Math.min(w.x1, w.x2) - t, x1: Math.max(w.x1, w.x2) + t, y0: Math.min(w.y1, w.y2) - t, y1: Math.max(w.y1, w.y2) + t }; }), ...I.map(itemBox), ...D.map(boks)];
  const x0 = Math.min(...B.map((b) => b.x0)), x1 = Math.max(...B.map((b) => b.x1)), y0 = Math.min(...B.map((b) => b.y0)), y1 = Math.max(...B.map((b) => b.y1)), cx = r0((x0 + x1) / 2), cy = r0((y0 + y1) / 2);
  for (const w of W) { w.x1 -= cx; w.x2 -= cx; w.y1 -= cy; w.y2 -= cy; } for (const t of I) { t.x -= cx; t.y -= cy; } for (const e of D) flytE(e, -cx, -cy);
  return { id: uid(), navn, w: r0(x1 - x0), d: r0(y1 - y0), vaegge: W, ting: I, streger: D };
}
/** En egen ting med mål – fx en brændeovn eller et skab, der ikke er i listen. */
export function egenTing({ navn, w, d, h, farve }) { navn = String(navn || "").trim().slice(0, 40); if (!navn) throw new Error("Tingen skal have et navn."); for (const [v, n] of [[w, "Bredden"], [d, "Dybden"], [h, "Højden"]]) if (!(v >= 10 && v <= 15000)) throw new Error(`${n} skal være mellem 1 cm og 15 m.`); return { id: uid(), navn, w: r0(w), d: r0(d), vaegge: [], ting: [{ type: "egen", navn, x: 0, y: 0, w: r0(w), d: r0(d), h: r0(h), rot: 0, ...(farve ? { farve } : {}) }], streger: [] }; }
/** Sæt en komponent ind med midten i pt, drejet 0/90/180/270. Delene får samme grp, så de kan markeres samlet. */
export function indsaetKomponent(m, k, [x, y], rot = 0) {
  const n = clone(m), grp = uid(), q = (((Math.round(rot / 90) % 4) + 4) % 4), r = (px, py) => { for (let i = 0; i < q; i++) [px, py] = [-py, px]; return [r0(px + x), r0(py + y)]; };
  for (const w0 of k.vaegge || []) { const w = clone(w0); [w.x1, w.y1] = r(w.x1, w.y1); [w.x2, w.y2] = r(w.x2, w.y2); n.walls.push({ ...w, grp }); }
  for (const t0 of k.ting || []) { const [tx, ty] = r(t0.x, t0.y); if (!CATALOG[t0.type]) continue; (n.items ||= []).push({ ...clone(t0), id: uid(), x: tx, y: ty, rot: ((t0.rot || 0) + q * 90) % 360, grp }); }
  for (const e0 of k.streger || []) { const e = { ...clone(e0), id: uid(), grp }, f = (p) => r(p[0], p[1]); e.pts = e.pts.map(f); if (e.flader) e.flader = e.flader.map((l) => l.map(f)); (n.detalje ||= []).push(e); }
  return { m: n, grp, valgt: gruppe(n, grp) };
}
/** Alle dele med samme grp som nøgler til markeringen. */
export const gruppe = (m, grp) => new Set(!grp ? [] : [...(m.walls || []).flatMap((w, i) => (w.grp === grp ? ["w" + i] : [])), ...(m.items || []).filter((t) => t.grp === grp).map((t) => "i:" + t.id), ...(m.detalje || []).filter((e) => e.grp === grp).map((e) => "d:" + e.id)]);
/** Flyt/drej/slet de markerede "d:"-dele i en kopi (kaldes af skema.js sammen med vægge og inventar). */
export const samlet = { flytE, drejE, boks };
