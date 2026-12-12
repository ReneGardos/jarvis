// Tag pr. del af huset: hovedhuset får sit eget tag, fløje og tilbygninger får egne tage, der møder hovedtaget i en skotrende.
// Små fremspring (karnap, bryggers) får et ensidigt tag. Gavlene lukkes. Rene funktioner – bruges af 3D, hologram og tagareal.
import { rectangles } from "./footprint.js";

const EPS = 60;
const k10 = (v) => Math.round(v / 10) * 10;

/** Ydervæggenes lukkede omrids (retvinklet polygon i mm), eller null hvis væggene ikke danner en ren løkke. */
export function extLoop(m) {
  const ext = (m?.walls || []).filter((w) => w.type === "ext" || w.type === undefined && (w.thickness || 0) >= 250);
  if (ext.length < 4) return null;
  if (ext.some((w) => Math.abs(w.x1 - w.x2) > 5 && Math.abs(w.y1 - w.y2) > 5)) return null; // skrå væg → ikke retvinklet
  const key = (x, y) => `${k10(x)},${k10(y)}`, adj = new Map();
  for (const [i, w] of ext.entries()) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) { const k = key(x, y); (adj.get(k) || adj.set(k, []).get(k)).push(i); }
  if ([...adj.values()].some((xs) => xs.length !== 2)) return null;
  const used = new Set(), pts = [];
  let i = 0, at = [ext[0].x1, ext[0].y1];
  for (let n = 0; n < ext.length; n++) {
    const w = ext[i]; used.add(i);
    const fwd = key(w.x1, w.y1) === key(...at), nxt = fwd ? [w.x2, w.y2] : [w.x1, w.y1];
    pts.push([k10(at[0]), k10(at[1])]); at = nxt;
    const j = adj.get(key(...at)).find((q) => q !== i && !used.has(q));
    if (j == null) break; i = j;
  }
  if (used.size !== ext.length) return null;
  // fjern punkter midt på en lige linje
  const out = pts.filter((p, k) => { const a = pts[(k - 1 + pts.length) % pts.length], b = pts[(k + 1) % pts.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])); });
  if (out.length < 4) return null;
  const s = out.reduce((q, a, k) => { const b = out[(k + 1) % out.length]; return q + a[0] * b[1] - b[0] * a[1]; }, 0);
  return s < 0 ? out.reverse() : out;
}

/** Hvordan grænser rektangel r op til rektangel q? Side og fælles længde. */
function touch(r, q) {
  const ox = Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0), oy = Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0);
  if (oy > 300 && Math.abs(r.x0 - q.x1) < EPS) return { side: "x0", len: oy };
  if (oy > 300 && Math.abs(r.x1 - q.x0) < EPS) return { side: "x1", len: oy };
  if (ox > 300 && Math.abs(r.y0 - q.y1) < EPS) return { side: "y0", len: ox };
  if (ox > 300 && Math.abs(r.y1 - q.y0) < EPS) return { side: "y1", len: ox };
  return null;
}

/**
 * Tagplan: én del pr. rektangel. kind: gable (sadeltag), hip (valm), mono (ensidigt), flat. axis: rygningens retning ("x"/"y").
 * Hver del ved, hvilke sider der støder op til en anden del (ingen udhæng, skotrende i stedet for gavl).
 */
export function roofPlan(m) {
  const loop = extLoop(m); if (!loop) return null;
  let rects = rectangles(loop).filter((r) => (r.x1 - r.x0) > 200 && (r.y1 - r.y0) > 200);
  if (!rects.length) return null;
  const type = m.roof?.type || "flat", main = rects[0], mw = main.x1 - main.x0, md = main.y1 - main.y0;
  const mainAxis = m.roof?.ridgeAxis === "x" || m.roof?.ridgeAxis === "y" ? m.roof.ridgeAxis : mw >= md ? "x" : "y";
  const parts = rects.map((r, i) => ({ ...r, i, w: r.x1 - r.x0, d: r.y1 - r.y0, joins: {} }));
  for (const p of parts) for (const q of parts) if (p !== q) { const t = touch(p, q); if (t && (!p.joins[t.side] || p.joins[t.side].len < t.len)) p.joins[t.side] = { to: q.i, len: t.len }; }
  for (const p of parts) {
    if (type === "flat") { p.kind = "flat"; p.axis = mainAxis; continue; }
    if (p.i === 0) { p.kind = type === "hip" ? "hip" : type === "mono" || type === "shed" || type === "pult" ? "mono" : "gable"; p.axis = mainAxis; continue; }
    // fløj: find den side, den hænger fast på (til en tidligere/større del)
    const att = Object.entries(p.joins).filter(([, j]) => j.to < p.i).sort((a, b) => b[1].len - a[1].len)[0];
    const side = att?.[0] || (p.w >= p.d ? "y0" : "x0");
    p.attach = side;
    const runAxis = side[0] === "x" ? "x" : "y";               // rygningen løber væk fra hovedhuset
    const run = runAxis === "x" ? p.w : p.d, width = runAxis === "x" ? p.d : p.w;
    const monoHouse = type === "mono" || type === "shed" || type === "pult";
    if (monoHouse || run < 2400 || width < 2600 || width > 1.4 * (parts[att?.[1].to ?? 0][runAxis === "x" ? "d" : "w"] || Infinity) && run < width * 0.6) { p.kind = "mono"; p.axis = runAxis === "x" ? "y" : "x"; p.lowSide = side.replace("0", "#").replace("1", "0").replace("#", "1"); }
    else { p.kind = type === "hip" ? "hip" : "gable"; p.axis = runAxis; }
  }
  // Målte rygninger (luftfoto/brugerens valg) vinder over reglen
  const ov = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  for (const r of m.roofParts || []) {
    if (!r.maalt || !r.ridgeAxis) continue;
    const p = parts.map((q) => [q, ov(q, r) / (q.w * q.d)]).sort((a, b) => b[1] - a[1])[0];
    if (p && p[1] > 0.5 && p[0].i > 0 && p[0].kind !== "flat") { p[0].axis = r.ridgeAxis; if (p[0].kind === "mono") p[0].kind = "gable"; }
  }
  return { parts, mainAxis, type };
}

/** Højden på en dels tagflade i punktet (x,y) – bruges til skotrender. */
function surfaceZ(p, x, y, base, tanP, oh) {
  if (p.kind === "flat") return base;
  if (p.kind === "mono") return monoZ(p, x, y, base, tanP, oh);
  const c = p.axis === "x" ? (p.y0 + p.y1) / 2 : (p.x0 + p.x1) / 2, half = (p.axis === "x" ? p.d : p.w) / 2;
  const ridge = base + tanP * (half + oh), dist = Math.abs((p.axis === "x" ? y : x) - c);
  return ridge - tanP * dist;
}
const MONO_TAN = Math.tan((12 * Math.PI) / 180);
function monoZ(p, x, y, base, tanP, oh) {
  // høj side mod den side, delen hænger fast på (lowSide er modsat); for hovedtag: høj mod +akse
  const low = p.lowSide || (p.axis === "x" ? "y0" : "x0"), t = p.lowSide ? MONO_TAN : tanP;
  const e = { x0: p.x0 - oh, x1: p.x1 + oh, y0: p.y0 - oh, y1: p.y1 + oh }[low], v = low[0] === "x" ? x : y;
  return base + t * Math.abs(v - e);
}

/**
 * Byg taget som flader. addV(x,y,z) → id, quad(a,b,c,d,gruppe) (c===d giver en trekant). lines: valgfri liste til tagsten/lægter.
 * Returnerer tagets areal (m²) og antal dele.
 */
export function buildRoof(m, plan, addV, quad, lines = null, marks = null) {
  const mk = (k, v) => marks && (marks[k] ||= []).push(v);
  const t2 = ((m.walls || []).find((w) => w.type === "ext")?.thickness || 300) / 2;
  const base = m.wallHeight || 2600, pitch = ((m.roof?.pitch ?? 30) * Math.PI) / 180, tanP = Math.tan(pitch), OH = m.roof?.overhang ?? 400;
  let area = 0;
  const L = (a, b) => lines && lines.push([...a, ...b]);
  const face = (pts, g = "roof") => { const ids = pts.map((p) => addV(...p)); quad(ids[0], ids[1], ids[2], ids[3] ?? ids[2], g); };
  const battens = (eA, eB, rA, rB) => { // lægter parallelt med tagfoden hver 35. cm op ad fladen
    if (!lines) return; const len = Math.hypot(rA[0] - eA[0], rA[1] - eA[1], rA[2] - eA[2]), n = Math.floor(len / 350);
    for (let k = 1; k < n; k++) { const t = k / n, a = eA.map((v, i) => v + (rA[i] - v) * t), b = eB.map((v, i) => v + (rB[i] - v) * t); L(a, b); }
  };
  for (const p of plan.parts) {
    // ingen udhæng kun når (næsten) hele siden støder op til en anden del – ellers får den frie del af facaden sit udhæng
    const oh = (s) => (p.joins[s] && p.joins[s].len >= 0.9 * (s[0] === "x" ? p.d : p.w) ? 0 : OH);
    const ex = { x0: p.x0 - oh("x0"), x1: p.x1 + oh("x1"), y0: p.y0 - oh("y0"), y1: p.y1 + oh("y1") };
    if (p.kind === "flat") {
      face([[ex.x0, ex.y0, base], [ex.x1, ex.y0, base], [ex.x1, ex.y1, base], [ex.x0, ex.y1, base]]);
      area += ((ex.x1 - ex.x0) * (ex.y1 - ex.y0)) / 1e6; continue;
    }
    if (p.kind === "mono") {
      const z = (x, y) => monoZ(p, x, y, base, tanP, OH), c = [[ex.x0, ex.y0], [ex.x1, ex.y0], [ex.x1, ex.y1], [ex.x0, ex.y1]].map(([x, y]) => [x, y, z(x, y)]);
      { const low0 = p.lowSide || (p.axis === "x" ? "y0" : "x0"), z0 = base, o = { x0: [-1, 0], x1: [1, 0], y0: [0, -1], y1: [0, 1] }[low0];
        const e = low0[0] === "x" ? [[ex[low0], ex.y0, z0], [ex[low0], ex.y1, z0]] : [[ex.x0, ex[low0], z0], [ex.x1, ex[low0], z0]]; mk("eave", { a: e[0], b: e[1], out: o }); }
      face(c); area += ((ex.x1 - ex.x0) * (ex.y1 - ex.y0)) / 1e6 / Math.cos(Math.atan(p.lowSide ? MONO_TAN : tanP));
      // trekantede sidevægge under den skrå flade (på vægmidten)
      const low = p.lowSide || (p.axis === "x" ? "y0" : "x0");
      const ya = p.y0 - t2, yb = p.y1 + t2, xa = p.x0 - t2, xb = p.x1 + t2;
      if (low[0] === "y") for (const [x, s2] of [[xa, "x0"], [xb, "x1"]]) { if (!p.joins[s2]) face([[x, ya, base], [x, yb, base], [x, yb, z(x, yb)], [x, ya, z(x, ya)]], "wall"); }
      else for (const [y, s2] of [[ya, "y0"], [yb, "y1"]]) { if (!p.joins[s2]) face([[xa, y, base], [xb, y, base], [xb, y, z(xb, y)], [xa, y, z(xa, y)]], "wall"); }
      continue;
    }
    // Sadel-/valmtag. u = langs rygningen, v = på tværs. Byg i (u,v) og vend til (x,y).
    const X = p.axis === "x", xy = (u, v, z) => (X ? [u, v, z] : [v, u, z]);
    const u0 = X ? ex.x0 : ex.y0, u1 = X ? ex.x1 : ex.y1, v0 = X ? ex.y0 : ex.x0, v1 = X ? ex.y1 : ex.x1;
    const w0 = X ? p.x0 : p.y0, w1 = X ? p.x1 : p.y1, c = X ? (p.y0 + p.y1) / 2 : (p.x0 + p.x1) / 2, half = (X ? p.d : p.w) / 2;
    const ridge = base + tanP * (half + OH), zAt = (v) => ridge - tanP * Math.abs(v - c);
    const ends = [["0", X ? "x0" : "y0", -1], ["1", X ? "x1" : "y1", 1]];
    // for hver ende: hvor slutter rygningen (ru) og hvor slutter tagfoden (eu), og skal der gavl?
    const E = {};
    for (const [k, side, dir] of ends) {
      const j = p.joins[side], wall = k === "0" ? w0 : w1, edge = k === "0" ? u0 : u1;
      const q = j ? plan.parts[j.to] : null;
      if (q && q.kind !== "flat" && q.kind !== "mono" && q.axis !== p.axis) {
        // skotrende: følg naboens tagflade ind til rygningen møder den
        const zq = (s) => surfaceZ(q, ...(X ? [wall + dir * s, c] : [c, wall + dir * s]), base, tanP, OH);
        const hEdge = zq(0), qHalf = (q.axis === "x" ? q.d : q.w) / 2;
        const sR = Math.max(0, Math.min(qHalf, (ridge - hEdge) / tanP)), sE = (base - tanP * 0 - hEdge) / tanP; // negativ: tagfoden stopper før væggen
        E[k] = { ru: wall + dir * sR, eu: wall + dir * Math.max(-OH, Math.min(0, sE)), gable: false };
      } else if (p.kind === "hip" && !j) {
        const inset = half + OH; E[k] = { ru: edge - dir * Math.min(inset, (u1 - u0) / 2 - 1), eu: edge, gable: false, hip: true };
      } else E[k] = { ru: edge, eu: edge, gable: true, wall };
    }
    const rA = xy(E["0"].ru, c, ridge), rB = xy(E["1"].ru, c, ridge);
    for (const [vE, sgn] of [[v0, -1], [v1, 1]]) {
      const zE = zAt(vE), a = xy(E["0"].eu, vE, zE), b = xy(E["1"].eu, vE, zE);
      face(sgn < 0 ? [a, b, rB, rA] : [b, a, rA, rB]); battens(a, b, rA, rB);
      if (lines) L(a, b); // tagfod
      mk("eave", { a, b, out: X ? [0, sgn] : [sgn, 0] });
      area += (Math.abs(E["1"].eu - E["0"].eu + (E["1"].ru - E["0"].ru)) / 2 * Math.hypot(Math.abs(vE - c), ridge - zE)) / 1e6;
    }
    if (lines) L(rA, rB); // rygning
    if (Math.hypot(rA[0] - rB[0], rA[1] - rB[1]) > 50) mk("ridge", { a: rA, b: rB });
    for (const [k, , dir] of ends) {
      const e = E[k];
      if (e.hip) { const vA = xy(e.eu, v0, zAt(v0)), vB = xy(e.eu, v1, zAt(v1)), r = k === "0" ? rA : rB; face(dir < 0 ? [vB, vA, r] : [vA, vB, r]); mk("eave", { a: vA, b: vB, out: X ? [dir, 0] : [0, dir] }); mk("ridge", { a: vA, b: r }); mk("ridge", { a: vB, b: r }); area += (Math.abs(v1 - v0) * Math.hypot(Math.abs(e.ru - e.eu), ridge - zAt(v0))) / 2 / 1e6; if (lines) { L(vA, r); L(vB, r); } }
      else if (e.gable) { // gavltrekant i facadens plan, lukket ned til murkronen
        const uw = e.wall + dir * t2, vw0 = (X ? p.y0 : p.x0) - t2, vw1 = (X ? p.y1 : p.x1) + t2, zw = zAt(vw0);
        face([xy(uw, vw0, base), xy(uw, vw1, base), xy(uw, vw1, zw), xy(uw, vw0, zw)], "wall");
        face([xy(uw, vw0, zw), xy(uw, vw1, zw), xy(uw, c, ridge)], "wall");
      } else if (lines) { L(xy(e.eu, v0, zAt(v0)), xy(e.ru, c, ridge)); L(xy(e.eu, v1, zAt(v1)), xy(e.ru, c, ridge)); } // skotrender
    }
  }
  return { area: Math.round(area * 10) / 10, dele: plan.parts.length };
}

/** Gulvpladen i husets rigtige form (ét rektangel pr. del) – ikke et rektangel over hele huset. */
export function slabRects(m) { const pl = roofPlan(m); return pl ? pl.parts.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })) : null; }

/** Tagets højde i et punkt (mm) – højeste tagflade over punktet, eller null hvis intet tag dækker. Bruges af snit. */
export function roofHeightAt(m, plan, x, y) {
  const base = m.wallHeight || 2600, tanP = Math.tan(((m.roof?.pitch ?? 30) * Math.PI) / 180), OH = m.roof?.overhang ?? 400;
  let best = null;
  for (const p of plan.parts) {
    // delens tag rækker udhænget ud, og for en fløj også ind over naboen (indtil skotrenden)
    const ext = { x0: p.x0 - OH, x1: p.x1 + OH, y0: p.y0 - OH, y1: p.y1 + OH }, half = (p.axis === "x" ? p.d : p.w) / 2;
    for (const [sd, j] of Object.entries(p.joins)) if (j.to < p.i) { if (sd === "x0") ext.x0 = p.x0 - half; if (sd === "x1") ext.x1 = p.x1 + half; if (sd === "y0") ext.y0 = p.y0 - half; if (sd === "y1") ext.y1 = p.y1 + half; }
    if (x < ext.x0 || x > ext.x1 || y < ext.y0 || y > ext.y1) continue;
    const z = surfaceZ(p, x, y, base, tanP, OH);
    if (z >= base - 1 && (best == null || z > best)) best = z;
  }
  return best;
}
