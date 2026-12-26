// Fælles grundlag for installationstegningerne (el, VVS, afløb, kloak): husets rigtige omrids, rum med type,
// frie vægstykker (uden døre), sanitet og en grå plan som underlag. Rene funktioner. Mål i mm, lokale koordinater som planen.
import { along, plan2d, wallGeom } from "./cad.js";
import { detectRooms, outerBox } from "./cad-plan.js";
import { itemBox } from "./cad-items.js";
import { laegRet } from "./inst-ret.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const dk = (v, d = 1) => (v == null || !Number.isFinite(+v) ? "–" : (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace(".", ","));
const tyk = (w) => w.thickness || (w.type === "int" ? 108 : 300);
const K = (n) => String(n || "").toLowerCase();

/** Rummets type ud fra navnet. */
export const rumType = (n) => (/alrum/.test(K(n)) ? "alrum" : /^køkken|^koekken|^kokken/.test(K(n)) ? "koekken" : /stue|ophold|spise/.test(K(n)) ? "stue" : /sove/.test(K(n)) ? "sove" : /værelse|vaerelse|kontor/.test(K(n)) ? "vaer" : /bad/.test(K(n)) ? "bad" : /toilet|wc/.test(K(n)) ? "toilet" : /bryggers|vask|teknik|grovk/.test(K(n)) ? "bryggers" : /entr|gang|fordeling|hall/.test(K(n)) ? "gang" : /garage|carport|skur|depot|udhus/.test(K(n)) ? "ude" : "andet");

/**
 * Rum i stueplanet: { name, kind, bbox, dele: [{ x0, y0, x1, y1 }], areal (m²), w, d, cx, cy }. Tager de optegnede rum; ellers rummene fra opslaget.
 * Et vinkelrum har flere dele (rektangler); cx/cy, w og d gælder den største del, så tekst og symboler altid står inde i rummet.
 */
export function rumAf(m) {
  let rs = [];
  try { rs = detectRooms(m).filter((r) => r.area > 0.8).map((r) => ({ name: r.name, bbox: r.bbox, areal: r.area, poly: r.poly, dele: (r.rects || []).filter((q) => Math.min(q.x1 - q.x0, q.y1 - q.y0) >= 800 && (q.x1 - q.x0) * (q.y1 - q.y0) >= 1.5e6) })); } catch { /* skrå vægge m.m. */ }
  if (!rs.length || rs.every((r) => r.name === "Rum" || r.name === "Gang")) { const mr = (m.meta?.rum || []).filter((r) => r.bbox); if (mr.length) rs = mr.map((r) => ({ name: r.name, bbox: r.bbox, areal: r.areal })); }
  let ud = rs.map((r) => { const dele = r.dele?.length ? r.dele.map((q) => ({ x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1 })) : [{ ...r.bbox }], st = dele.reduce((p, q) => ((q.x1 - q.x0) * (q.y1 - q.y0) > (p.x1 - p.x0) * (p.y1 - p.y0) ? q : p)); return { ...r, dele, kind: rumType(r.name), w: st.x1 - st.x0, d: st.y1 - st.y0, cx: (st.x0 + st.x1) / 2, cy: (st.y0 + st.y1) / 2, top: st.y1 }; });
  // Er der et særskilt køkken, er "alrummet" en opholdsstue – og et køkken over 22 m² er et køkken-alrum
  if (ud.some((r) => r.kind === "koekken")) ud = ud.map((r) => (r.kind === "alrum" ? { ...r, kind: "stue" } : r));
  return ud.map((r) => (r.kind === "koekken" && r.areal > 22 ? { ...r, kind: "alrum" } : r));
}
export const iRum = (r, x, y, luft = 0) => (r.poly && luft <= 60 ? iPoly(r.poly, [x, y]) : (r.dele || [r.bbox]).some((B) => x >= B.x0 - luft && x <= B.x1 + luft && y >= B.y0 - luft && y <= B.y1 + luft));

// ---------------- Husets omrids ----------------
const areal2 = (P) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
/** Forskyd en polygon (mod uret) d mm udad. */
export function forskyd(P, d) {
  const n = P.length, ud = [];
  for (let i = 0; i < n; i++) {
    const a = P[(i - 1 + n) % n], v = P[i], b = P[(i + 1) % n];
    const l1 = Math.hypot(v[0] - a[0], v[1] - a[1]) || 1, l2 = Math.hypot(b[0] - v[0], b[1] - v[1]) || 1;
    const n1 = [(v[1] - a[1]) / l1, -(v[0] - a[0]) / l1], n2 = [(b[1] - v[1]) / l2, -(b[0] - v[0]) / l2], det = n1[0] * n2[1] - n1[1] * n2[0];
    if (Math.abs(det) < 1e-6) { ud.push([v[0] + n1[0] * d, v[1] + n1[1] * d]); continue; }
    const c1 = v[0] * n1[0] + v[1] * n1[1] + d, c2 = v[0] * n2[0] + v[1] * n2[1] + d;
    ud.push([(c1 * n2[1] - c2 * n1[1]) / det, (n1[0] * c2 - n2[0] * c1) / det]);
  }
  return ud;
}
/**
 * Husets ydre omrids (murens yderside) som polygon mod uret. Følger ydervæggene rundt – også i vinkelhuse og med tilbygning.
 * Kan ringen ikke følges (åbne eller skrå ydervægge), bruges det omsluttende rektangel.
 */
export function omrids(m) {
  const ob = outerBox(m), kasse = [[ob.minX, ob.minY], [ob.maxX, ob.minY], [ob.maxX, ob.maxY], [ob.minX, ob.maxY]];
  const ext = (m.walls || []).filter((w) => w.type !== "int" && Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1); if (ext.length < 3) return kasse;
  const snap = (v) => Math.round(v / 50) * 50, key = (p) => `${snap(p[0])},${snap(p[1])}`, ender = ext.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]);
  const nabo = new Map(), pkt = new Map(), led = (a, b) => { const ka = key(a), kb = key(b); if (ka === kb) return; pkt.set(ka, [snap(a[0]), snap(a[1])]); pkt.set(kb, [snap(b[0]), snap(b[1])]); (nabo.get(ka) || nabo.set(ka, new Set()).get(ka)).add(kb); (nabo.get(kb) || nabo.set(kb, new Set()).get(kb)).add(ka); };
  for (const w of ext) {   // del væggen, hvor en anden ydervæg støder til (T-samling ved tilbygning)
    const g = wallGeom(w), ts = [0, g.len];
    for (const p of ender) { const t = (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy, a = Math.abs(-(p[0] - w.x1) * g.uy + (p[1] - w.y1) * g.ux); if (a < 60 && t > 60 && t < g.len - 60) ts.push(t); }
    ts.sort((a, b) => a - b); for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > 40) led(along(w, ts[i - 1], g), along(w, ts[i], g));
  }
  const start = [...pkt.entries()].sort((a, b) => a[1][1] - b[1][1] || a[1][0] - b[1][0])[0]; if (!start) return kasse;
  const P = []; let v = start[0], fra = [start[1][0] - 1000, start[1][1]], forrige = null;
  for (let i = 0; i < 400; i++) {
    const pv = pkt.get(v), bag = Math.atan2(fra[1] - pv[1], fra[0] - pv[0]); let best = null;
    for (const k of nabo.get(v) || []) { if (k === forrige && nabo.get(v).size > 1) continue; const q = pkt.get(k); let a = Math.atan2(q[1] - pv[1], q[0] - pv[0]) - bag; while (a <= 1e-9) a += Math.PI * 2; if (!best || a < best.a) best = { a, k }; }
    if (!best) return kasse; P.push(pv); fra = pv; forrige = v; v = best.k; if (v === start[0]) break;
    if (i === 399) return kasse;
  }
  // fjern punkter på lige linje
  const R = P.filter((p, i) => { const a = P[(i - 1 + P.length) % P.length], b = P[(i + 1) % P.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1; });
  if (R.length < 3 || areal2(R) <= 0) return kasse;
  return forskyd(R, Math.max(...ext.map(tyk)) / 2).map(([x, y]) => [Math.round(x), Math.round(y)]);
}
export const polyAreal = (P) => Math.abs(areal2(P)) / 2;
export const iPoly = (P, [x, y]) => { let inde = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inde = !inde; } return inde; };
/** Udadvendte hjørner (her sidder tagnedløb typisk). */
export const yderhjoerner = (P) => P.filter((v, i) => { const a = P[(i - 1 + P.length) % P.length], b = P[(i + 1) % P.length]; return (v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0]) > 0; });
/** Nærmeste punkt på polygonens kant: { p, d, n (udadvendt normal), i (kantens nummer) }. */
export function naermestKant(P, [x, y]) {
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l2)), p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d = Math.hypot(x - p[0], y - p[1]), l = Math.sqrt(l2);
    if (!best || d < best.d - 1) best = { p, d, i, n: [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] };
  }
  return best;
}
/** En lukket polygon som sti: t = afstand langs kanten. between(t0, t1) giver den korteste vej rundt, med hjørner. */
export function ringSti(P) {
  const L = P.map((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }), start = L.reduce((a, l, i) => (a.push(i ? a[i - 1] + L[i - 1] : 0), a), []), tot = L.reduce((a, b) => a + b, 0);
  const at = (t) => { t = ((t % tot) + tot) % tot; let k = P.length - 1; for (let i = 0; i < P.length; i++) if (t < start[i] + L[i]) { k = i; break; } const a = P[k], b = P[(k + 1) % P.length], f = L[k] ? (t - start[k]) / L[k] : 0; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  const tOf = (p) => { const n = naermestKant(P, p), a = P[n.i]; return start[n.i] + Math.hypot(n.p[0] - a[0], n.p[1] - a[1]); };
  const between = (t0, t1, vej = 0) => {
    const fw = (((t1 - t0) % tot) + tot) % tot, bw = tot - fw, dir = vej || (fw <= bw ? 1 : -1), len = dir > 0 ? fw : bw, ud = [at(t0)];
    const cs = start.map((c) => [(((dir > 0 ? c - t0 : t0 - c) % tot) + tot) % tot, c]).filter(([d]) => d > 1 && d < len - 1).sort((a, b) => a[0] - b[0]);
    for (const [, c] of cs) ud.push(at(c)); ud.push(at(t1)); return { pts: ud, len, dir };
  };
  return { at, tOf, between, tot };
}

// ---------------- Vægstykker i et rum ----------------
const fra = (ints, a, b) => ints.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, Math.min(q, a)], [Math.max(p, b), q]].filter(([u, v]) => v - u > 1)));
/**
 * Rummets fire sider med de vægstykker, der er fri for døre.
 * → [{ side: "S"|"N"|"W"|"E", c (linjens koordinat), vand (true = vandret), ind: [nx, ny] (ind i rummet), fri: [[a, b]], doere: [{ a, b, ude, w, o }], vinduer: [{ a, b, sill }] }]
 */
export const vaegSider = (m, r) => [...(r.dele || [r.bbox]).flatMap((B) => sideAf(m, B)), ...skraaSider(m, r)];
/**
 * Rummets skrå vægge (kun i planer med skrå vægge, hvor rummet har en polygon): samme felter som de lige sider,
 * men u måles langs væggen fra dens første hjørne. u(x, y) giver et punkts plads langs væggen.
 */
function skraaSider(m, r) {
  const P = r.poly; if (!P || P.length < 3) return []; const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length, ud = [];
  for (let i = 0; i < P.length; i++) {
    const A = P[i], B = P[(i + 1) % P.length], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy); if (L < 400 || Math.abs(dx) < 60 || Math.abs(dy) < 60) continue;
    const d = [dx / L, dy / L]; let n = [-d[1], d[0]]; if ((cx - A[0]) * n[0] + (cy - A[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const s = { side: Math.abs(n[0]) > Math.abs(n[1]) ? (n[0] > 0 ? "W" : "E") : n[1] > 0 ? "S" : "N", skraa: true, vand: Math.abs(d[0]) >= Math.abs(d[1]), a: 0, b: L, c: 0, ind: n, doere: [], vinduer: [], ydre: [], u: (x, y) => (x - A[0]) * d[0] + (y - A[1]) * d[1], punkt: (u, ind = 0) => [A[0] + d[0] * u + n[0] * ind, A[1] + d[1] * u + n[1] * ind] }; let daek = [];
    for (const w of m.walls || []) { let g; try { g = wallGeom(w); } catch { continue; } if (Math.abs(g.ux * d[1] - g.uy * d[0]) > 0.03) continue; const t = tyk(w) / 2, afst = Math.abs((w.x1 - A[0]) * n[0] + (w.y1 - A[1]) * n[1]); if (afst > t + 160) continue;
      const u1 = s.u(w.x1, w.y1), u2 = s.u(w.x2, w.y2), a = Math.max(0, Math.min(u1, u2) - t), b = Math.min(L, Math.max(u1, u2) + t); if (b - a < 50) continue; daek.push([a, b]); if (w.type !== "int") s.ydre.push([a, b]);
      for (const o of w.openings || []) { const c = along(w, o.pos, g), u = s.u(c[0], c[1]), oa = u - o.width / 2, ob = u + o.width / 2; if (ob < 0 || oa > L) continue; if (o.type === "door") s.doere.push({ a: oa, b: ob, ude: w.type !== "int", aaben: !!o.open, w, o }); else s.vinduer.push({ a: oa, b: ob, sill: o.sill ?? 900, h: o.height || 1200, ude: w.type !== "int" }); } }
    if (!daek.length) continue; daek.sort((p, q) => p[0] - q[0]); const saml = []; for (const q of daek) { const l = saml.at(-1); if (l && q[0] <= l[1] + 20) l[1] = Math.max(l[1], q[1]); else saml.push([...q]); }
    let fri = saml; for (const q of s.doere) fri = fra(fri, q.a - 150, q.b + 150); for (const v of s.vinduer) if (v.sill < 300) fri = fra(fri, v.a - 50, v.b + 50); s.fri = fri.filter(([a, b]) => b - a >= 250); ud.push(s);
  }
  return ud;
}
function sideAf(m, B) {
  const S = [{ side: "S", c: B.y0, vand: true, a: B.x0, b: B.x1, ind: [0, 1] }, { side: "N", c: B.y1, vand: true, a: B.x0, b: B.x1, ind: [0, -1] }, { side: "W", c: B.x0, vand: false, a: B.y0, b: B.y1, ind: [1, 0] }, { side: "E", c: B.x1, vand: false, a: B.y0, b: B.y1, ind: [-1, 0] }];
  for (const s of S) {
    let daek = []; s.doere = []; s.vinduer = []; s.ydre = [];
    for (const w of m.walls || []) {
      const vand = Math.abs(w.y1 - w.y2) < 1, lod = Math.abs(w.x1 - w.x2) < 1; if (s.vand ? !vand : !lod) continue;
      const pos = s.vand ? w.y1 : w.x1, t = tyk(w) / 2; if (Math.abs(pos - s.c) > t + 130) continue;
      const lo = Math.min(s.vand ? w.x1 : w.y1, s.vand ? w.x2 : w.y2), hi = Math.max(s.vand ? w.x1 : w.y1, s.vand ? w.x2 : w.y2), a = Math.max(s.a, lo - t), b = Math.min(s.b, hi + t); if (b - a < 50) continue;
      daek.push([a, b]); if (w.type !== "int") s.ydre.push([a, b]);
      for (const o of w.openings || []) {
        const c = along(w, o.pos), u = s.vand ? c[0] : c[1], oa = u - o.width / 2, ob = u + o.width / 2; if (ob < s.a || oa > s.b) continue;
        if (o.type === "door") s.doere.push({ a: oa, b: ob, ude: w.type !== "int", aaben: !!o.open, w, o }); else s.vinduer.push({ a: oa, b: ob, sill: o.sill ?? 900, h: o.height || 1200, ude: w.type !== "int" });
      }
    }
    daek.sort((p, q) => p[0] - q[0]); const saml = []; for (const d of daek) { const l = saml.at(-1); if (l && d[0] <= l[1] + 20) l[1] = Math.max(l[1], d[1]); else saml.push([...d]); }
    let fri = saml; for (const d of s.doere) fri = fra(fri, d.a - 150, d.b + 150); for (const v of s.vinduer) if (v.sill < 300) fri = fra(fri, v.a - 50, v.b + 50);
    s.fri = fri.filter(([a, b]) => b - a >= 250); s.punkt = (u, ind = 0) => (s.vand ? [u, s.c + s.ind[1] * ind] : [s.c + s.ind[0] * ind, u]); s.u = (x, y) => (s.vand ? x : y);
  }
  return S;
}
/** n punkter fordelt på de frie vægstykker, længste stykker først, mindst `afstand` mm fra hjørner. → [{ x, y, side, ind }] */
export function langsVaeg(sider, n, { afstand = 300, mindst = 900 } = {}) {
  const stk = sider.flatMap((s) => s.fri.map(([a, b]) => ({ s, a: a + afstand, b: b - afstand })).filter((q) => q.b - q.a >= 0)), tot = stk.reduce((q, x) => q + Math.max(mindst / 2, x.b - x.a), 0), ud = [];
  if (!stk.length || n <= 0) return ud;
  const del = stk.map((x) => ({ x, v: (Math.max(mindst / 2, x.b - x.a) / tot) * n, n: 0 })); let rest = n;
  for (const d of del) { d.n = Math.min(Math.floor(d.v), Math.max(1, Math.floor((d.x.b - d.x.a) / mindst) + 1)); rest -= d.n; }
  for (const d of [...del].sort((p, q) => q.v - q.n - (p.v - p.n))) { if (rest <= 0) break; if (d.n < Math.floor((d.x.b - d.x.a) / mindst) + 1) { d.n++; rest--; } }
  for (const d of del) for (let i = 0; i < d.n; i++) { const u = d.x.a + ((d.x.b - d.x.a) * (i + 0.5)) / d.n, [x, y] = d.x.s.punkt(u); ud.push({ x, y, side: d.x.s.side, ind: d.x.s.ind }); }
  return ud;
}

// ---------------- Sanitet ----------------
// qs = forudsat spildevandsstrøm (l/s), kv/vv = forudsat vandstrøm (l/s), afl = afløbets dimension. Normale værdier for boliger (DS 432 og DS 439).
export const SANITET = {
  wc: { navn: "WC", kort: "WC", afl: 110, qs: 1.8, kv: 0.1, vv: 0 }, hv: { navn: "Håndvask", kort: "HV", afl: 32, qs: 0.3, kv: 0.1, vv: 0.1 }, br: { navn: "Bruser", kort: "BR", afl: 50, qs: 0.4, kv: 0.2, vv: 0.2 },
  bk: { navn: "Badekar", kort: "BK", afl: 50, qs: 0.9, kv: 0.3, vv: 0.3 }, kv: { navn: "Køkkenvask", kort: "KV", afl: 50, qs: 0.6, kv: 0.2, vv: 0.2 }, om: { navn: "Opvaskemaskine", kort: "OM", afl: 50, qs: 0.6, kv: 0.2, vv: 0 },
  vm: { navn: "Vaskemaskine", kort: "VM", afl: 50, qs: 0.6, kv: 0.2, vv: 0 }, ga: { navn: "Gulvafløb", kort: "GA", afl: 75, qs: 0.9, kv: 0, vv: 0 }, uv: { navn: "Udslagsvask", kort: "UV", afl: 50, qs: 0.6, kv: 0.2, vv: 0.2 }, uk: { navn: "Udekran", kort: "UK", afl: 0, qs: 0, kv: 0.2, vv: 0 },
};
const TING = { toilet: "wc", haandvask: "hv", vaskeskab: "hv", bruser: "br", badekar: "bk", badekarfrit: "bk", vask: "vm", opvask: "om" };
/**
 * Alt, der bruger vand eller afløb i stueplanet. Tager de ting, der står på tegningen; mangler et vådt rum noget, foreslås det.
 * → [{ id, type, navn, kort, x, y, rum, afl, qs, kv, vv, forslag }]
 */
export function sanitet(m) {
  const rum = rumAf(m), ud = [], ting = m.items || [], iR = (r) => ting.filter((t) => iRum(r, t.x, t.y)), add = (type, x, y, r, forslag = false) => ud.push({ id: `${type}${ud.filter((q) => q.type === type).length + 1}`, type, ...SANITET[type], x: Math.round(x), y: Math.round(y), rum: r?.name || "", forslag });
  for (const t of ting) if (TING[t.type]) add(TING[t.type], t.x, t.y, rum.find((r) => iRum(r, t.x, t.y)));
  for (const r of rum) {
    const her = iR(r), har = (ty) => ud.some((q) => q.type === ty && q.rum === r.name && iRum(r, q.x, q.y)), B = r.bbox;
    if (r.kind === "koekken" || r.kind === "alrum") {
      const row = her.find((t) => t.type === "koekken") || her.find((t) => t.type === "koekkenoe");
      if (row || r.kind === "koekken") { const b = row ? itemBox(row) : null, lang = b ? b.x1 - b.x0 >= b.y1 - b.y0 : true, x = b ? (b.x0 + b.x1) / 2 : r.cx, y = b ? (b.y0 + b.y1) / 2 : B.y1 - 350; add("kv", x, y, r, !row); if (!har("om")) add("om", lang ? x + 700 : x, lang ? y : y + 700, r, true); }
    }
    if (r.kind === "bad") { if (!har("wc")) add("wc", B.x0 + 450, B.y0 + 400, r, true); if (!har("hv")) add("hv", B.x0 + 450, B.y1 - 300, r, true); if (!har("br") && !har("bk")) add("br", B.x1 - 500, B.y1 - 500, r, true); const br = ud.find((q) => (q.type === "br") && q.rum === r.name); add("ga", br ? br.x : r.cx, br ? br.y : r.cy, r, !br); }
    if (r.kind === "toilet") { if (!har("wc")) add("wc", r.cx, B.y1 - 400, r, true); if (!har("hv")) add("hv", r.cx, B.y0 + 300, r, true); }
    if (r.kind === "bryggers") { if (!har("vm")) add("vm", B.x0 + 400, B.y0 + 400, r, true); add("ga", r.cx, r.cy, r, true); }
  }
  // Rettelser med hånden (m.inst.vand). Gulvafløbet i brusenichen følger med bruseren, hvis det ikke selv er flyttet.
  let L = ud; const e = m.inst?.vand;
  if (e) {
    const plads = (p) => { const r = rum.find((x) => iRum(x, p.x, p.y)) || rum.find((x) => iRum(x, p.x, p.y, 350)); if (!r) { p.rum = "Ude"; return p.type === "uk"; } p.rum = r.name; const B = r.bbox; p.x = Math.round(Math.max(B.x0 + 60, Math.min(B.x1 - 60, p.x))); p.y = Math.round(Math.max(B.y0 + 60, Math.min(B.y1 - 60, p.y))); return true; };
    const med = {}; for (const b of ud) if (b.type === "br" && e.flyt?.[b.id]) { const g = ud.find((q) => q.type === "ga" && q.rum === b.rum && Math.hypot(q.x - b.x, q.y - b.y) < 50); if (g && !e.flyt[g.id]) med[g.id] = e.flyt[b.id]; }
    L = laegRet(ud, { ...e, flyt: { ...med, ...(e.flyt || {}) } }, { flyttet: plads, ny: (q) => { const p = { type: q.type, ...SANITET[q.type], x: q.x, y: q.y, rum: "", forslag: false }; return SANITET[q.type] && plads(p) ? p : null; } });
  }
  // bruseren har ikke sit eget afløb: gulvafløbet i brusenichen tager vandet
  return L.map((q) => (q.type === "br" && L.some((g) => g.type === "ga" && g.rum === q.rum && Math.hypot(g.x - q.x, g.y - q.y) < 50) ? { ...q, afl: 0, qs: 0 } : q));
}

// ---------------- Tegning: planen som gråt underlag ----------------
const Y = (y) => -y;
/** Planen (vægge med åbninger, døre, vinduer, rumnavne) som svag grå tegning i modellens mål (y vendt). */
export function underlag(m, { fs = 220, navne = true, farve = "#9aa1a9", fyld = "#e9ecef" } = {}) {
  let s = "";
  for (const w of m.walls || []) { let g; try { g = wallGeom(w); } catch { continue; } const h = tyk(w) / 2, ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos); let c = 0; const stk = (a, b) => { if (b - a < 5) return; const p = along(w, a, g), q = along(w, b, g); s += `<polygon points="${[[p[0] + g.nx * h, p[1] + g.ny * h], [q[0] + g.nx * h, q[1] + g.ny * h], [q[0] - g.nx * h, q[1] - g.ny * h], [p[0] - g.nx * h, p[1] - g.ny * h]].map((v) => `${v[0].toFixed(0)},${Y(v[1]).toFixed(0)}`).join(" ")}" fill="${w.phase === "ny" ? "#f3c9c4" : fyld}" stroke="${w.phase === "ny" ? "#c0392b" : farve}" stroke-width="14"/>`; }; for (const o of ops) { stk(c, o.pos - o.width / 2); c = o.pos + o.width / 2; } stk(c, g.len); }
  let L; try { L = plan2d(m); } catch { L = { doors: [], windows: [] }; }
  const linje = (P, w, dash = "") => `<polyline points="${P.map((v) => `${v[0].toFixed(0)},${Y(v[1]).toFixed(0)}`).join(" ")}" fill="none" stroke="${farve}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
  for (const d of L.doors) s += linje(d, 12); for (const v of L.windows) s += linje(v, 10);
  if (navne) for (const r of rumAf(m)) s += `<text x="${r.cx.toFixed(0)}" y="${(Y(r.top ?? r.bbox.y1) + fs * 1.25).toFixed(0)}" font-size="${fs * 0.8}" text-anchor="middle" fill="#7b828b">${esc(r.name)}</text>`;
  return s;
}
/** Polylinje i modellens mål. */
export const streg = (P, c, w, dash = "", ekstra = "") => `<polyline points="${P.map((v) => `${v[0].toFixed(0)},${Y(v[1]).toFixed(0)}`).join(" ")}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ""}${ekstra}/>`;
export const laengde = (P) => P.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0);
/** Vinkelret føring fra a til b (først langs x eller y). */
export const vinkel = (a, b, xFoerst = true) => (Math.abs(a[0] - b[0]) < 1 || Math.abs(a[1] - b[1]) < 1 ? [a, b] : xFoerst ? [a, [b[0], a[1]], b] : [a, [a[0], b[1]], b]);
/** Ramme om en tegning: viewBox, hvid bund, overskrift og en signaturforklaring til højre. sig: [{ svg (tegnet i 0..1 × 0..1 · fs), t }]. */
export function ark(m, krop, { titel = "", under = [], sig = [], fs = 220, ekstra = [], bredSig = 15 } = {}) {
  const ob = outerBox(m), pts = [[ob.minX, ob.minY], [ob.maxX, ob.maxY], ...ekstra], minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0])), minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  const pad = fs * 4.5, lx = maxX + pad, top = Y(maxY) - pad; let ly = Y(maxY) + fs, leg = "";
  if (sig.length) { leg += `<text x="${lx}" y="${ly}" font-size="${fs * 0.95}" font-weight="700" fill="#111">Signaturer</text>`; for (const g of sig) { if (g.h) { ly += fs * 1.9; leg += `<text x="${lx}" y="${ly}" font-size="${fs * 0.8}" font-weight="700" fill="#111">${esc(g.h)}</text>`; continue; } ly += fs * 1.45; leg += `<g transform="translate(${lx + fs * 0.9} ${ly - fs * 0.3})">${g.svg || ""}</g><text x="${lx + fs * 2.3}" y="${ly}" font-size="${fs * 0.72}" fill="#222">${esc(g.t)}</text>`; } }
  const bund = Y(minY) + pad * 0.5, noter = under.map((t, i) => `<text x="${minX - pad * 0.4}" y="${bund + fs * 1.35 * (i + 1)}" font-size="${fs * (i ? 0.72 : 0.78)}" fill="${i ? "#444" : "#111"}"${i ? "" : ' font-weight="600"'}>${esc(t)}</text>`).join("");
  const x0 = minX - pad, w = (sig.length ? lx + fs * bredSig : maxX + pad) - x0, h = Math.max(bund + fs * 1.35 * (under.length + 1), ly + fs * 2) - top;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0.toFixed(0)} ${top.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" font-family="Helvetica,Arial,sans-serif" role="img" aria-label="${esc(titel)}"><rect x="${x0.toFixed(0)}" y="${top.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="#fff"/>${titel ? `<text x="${minX - pad * 0.4}" y="${top + fs * 1.9}" font-size="${fs * 1.25}" font-weight="700" fill="#111">${esc(titel)}</text>` : ""}${krop}${leg}${noter}</svg>`;
}
