// Tag pr. del af huset: hovedhuset får sit eget tag, fløje og tilbygninger får egne tage, der møder hovedtaget i en skotrende.
// Små fremspring (karnap, bryggers) får et ensidigt tag. Gavlene lukkes. Rene funktioner – bruges af 3D, hologram og tagareal.
import { rectangles } from "./footprint.js";
import { bygninger } from "./omrids.js";
import { roofThickness } from "./cad-build.js";
import { friLoop, friTag, gavlflader, harSkraa, polyAreal, strimler, tagKanter, trekanter } from "./fri-form.js";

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
/** Tagplan for et hus med skrå vægge: én del med sine egne flader (fri-form.js). Delens firkant er kun rammen om huset. */
function friPlan(m, tving = false) {
  const L = friLoop(m, tving); if (!L) return null; const X = L.pts.map((p) => p[0]), Y = L.pts.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), type = m.roof?.type || "flat", kind = type === "flat" ? "flat" : type === "hip" ? "hip" : /mono|shed|pult/.test(type) ? "mono" : "gable";
  const p = { x0, x1, y0, y1, i: 0, w: x1 - x0, d: y1 - y0, joins: {}, kind, axis: m.roof?.ridgeAxis || (x1 - x0 >= y1 - y0 ? "x" : "y") }, tag = friTag(m, partBase(m, p), roofOH(m), tving); return tag ? { fri: tag, poly: L.pts, areal: polyAreal(L.pts) / 1e6, parts: [p] } : null;
}
export function roofPlan(m) {
  if (harSkraa(m)) return friPlan(m);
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
  // En fløj, der er bredere end huset er dybt, bliver højere end hovedtaget, og dens gavl ville stå frit ude over tagfladen
  const hoejere = (p) => { if (!p.attach || p.kind === "mono" || p.kind === "flat") return false; const q = parts[p.joins[p.attach]?.to]; return !!q && q.i === 0 && q.axis !== p.axis && (p.axis === "x" ? p.d : p.w) > (q.axis === "x" ? q.d : q.w) + 300; };
  // En fløj på en fløj (Z-, S- og trappeform): to tagflader i hver sin højde ville stikke forbi hinanden. Så lægges taget som én samlet form, hvor alle flader mødes
  if (/gable|hip/.test(type) && !m.roofParts?.length && !m.roof?.ridgeAxis && parts.some((p) => p.i > 0 && (Object.values(p.joins).filter((j) => j.to !== p.i).length > 1 || hoejere(p)))) { const F = friPlan(m, true); if (F) return F; }
  // Målte rygninger (luftfoto/brugerens valg) vinder over reglen
  const ov = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  for (const r of m.roofParts || []) {
    if (!r.maalt || !r.ridgeAxis) continue;
    const p = parts.map((q) => [q, ov(q, r) / (q.w * q.d)]).sort((a, b) => b[1] - a[1])[0];
    if (p && p[1] > 0.5 && p[0].i > 0 && p[0].kind !== "flat") { p[0].axis = r.ridgeAxis; if (p[0].kind === "mono") p[0].kind = "gable"; }
  }
  // Tilbygninger (udestue, udhus) med eget fladt tag: en fløj, der for mere end halvdelen er dækket af tilbygningens rum, får fladt tag
  const flats = (m.roofParts || []).filter((r) => r.type === "flat" && r.tilbyg);
  if (flats.length) for (const p of parts) { if (p.i === 0) continue; const cov = flats.reduce((a, r) => a + ov(p, r), 0) / (p.w * p.d); if (cov > 0.5) { p.kind = "flat"; p.tilbyg = true; } }
  // Lave fløje på et hus med flere etager (roofParts med floej): egen tagform i stueetagens højde. Taget slutter mod husets mur (p.mur) i stedet for i en skotrende
  const lave = (m._stacked || (m.floors || 1) > 1) ? (m.roofParts || []).filter((r) => r.floej) : [];
  if (lave.length) {
    for (const p of parts) if (p.i > 0 && lave.reduce((a, r) => a + ov(p, r), 0) / (p.w * p.d) > 0.5) p.tilbyg = p.lav = true;
    for (const p of parts) for (const [sd, j] of Object.entries(p.joins)) if (!!p.lav !== !!parts[j.to].lav) { if (p.lav) (p.mur ||= {})[sd] = true; delete p.joins[sd]; }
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
/** Hvor langt inde rygningen slutter på et valmtag, målt fra tagfoden i gavlenden (samme mål som i buildRoof). */
const valmInd = (p, oh) => { const X = p.axis === "x", l = (X ? p.w : p.d) + 2 * oh; return Math.max(1, Math.min((X ? p.d : p.w) / 2 + oh, l / 2 - 1)); };
/** Valmens flade i de ender, der ikke støder op til en anden del – ellers Infinity. */
function valmZ(p, x, y, base, tanP, oh) {
  if (p.kind !== "hip") return Infinity; const X = p.axis === "x", ind = valmInd(p, oh), stig = (tanP * ((X ? p.d : p.w) / 2 + oh)) / ind; let z = Infinity;
  for (const [sd, s] of X ? [["x0", x - p.x0 + oh], ["x1", p.x1 + oh - x]] : [["y0", y - p.y0 + oh], ["y1", p.y1 + oh - y]]) if (!p.joins?.[sd] && !p.mur?.[sd]) z = Math.min(z, base + stig * s);
  return z;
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
/** Tagfodens højde for en del: udestuer/lette tilbygninger bliver i ét plan, selv om huset er stablet i flere etager. */
export const partBase = (m, p) => (p?.tilbyg && m?._stacked && m.floorHeight ? m.floorHeight : m?.wallHeight || 2600) + (p?.kind === "flat" ? (m?.build ? REM : 0) : roofLift(m));
/** Remmen løfter spærene 95 mm over muren (som i snittet). Tagfladen i modellen er spærenes underside; tykkelsen lægges ovenpå (cad-build.roofThickness). */
export const REM = 95;
export function roofLift(m) {
  if (!m?.build) return 0;
  if (!m.roof?.type || m.roof.type === "flat") return REM;
  return REM - Math.tan(((m.roof?.pitch ?? 30) * Math.PI) / 180) * (m.roof?.overhang ?? 400);   // fladen skal ramme remmen lige over murens yderside
}
/** Udhænget regnet fra væggenes midterlinje. Med valgt konstruktion måles det fra murens yderside, som på tegningen. */
export const roofOH = (m) => (m?.roof?.overhang ?? 400) + (m?.build ? ((m.walls || []).find((w) => w.type === "ext")?.thickness || 300) / 2 : 0);
export function buildRoof(m, plan, addV, quad, lines = null, marks = null) {
  const mk = (k, v) => marks && (marks[k] ||= []).push(v);
  const t2 = ((m.walls || []).find((w) => w.type === "ext")?.thickness || 300) / 2;
  const pitch = ((m.roof?.pitch ?? 30) * Math.PI) / 180, tanP = Math.tan(pitch), OH = roofOH(m);
  if (plan.fri) {
    let A = 0; const T = plan.fri, H = m.wallHeight || 2600, tre = (P, g) => { for (const [i, j, k] of trekanter(P)) { const a = addV(...P[i]), b = addV(...P[j]), c = addV(...P[k]); quad(a, b, c, c, g, false); } };
    for (const f of T.flader) { let nx = 0, ny = 0, nz = 0; f.pts.forEach((a, i) => { const b = f.pts[(i + 1) % f.pts.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }); A += Math.hypot(nx, ny, nz) / 2 / 1e6; tre(f.pts, "roof"); mk("facet", { pts: f.pts, del: 0 }); }
    for (const [k, L2] of Object.entries(tagKanter(T))) for (const e of L2) mk(k, e);
    for (const g of gavlflader(T, H)) { const P = g.top, n = P.length; for (let i = 0; i + 1 < n; i++) { const a = [P[i][0], P[i][1], H], b = [P[i + 1][0], P[i + 1][1], H], ids = [a, b, P[i + 1], P[i]].filter((p, z, W) => W.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1) === z); if (ids.length < 3) continue; const v = ids.map((p) => addV(...p)); quad(v[0], v[1], v[2], v[3] ?? v[2], "wall", false); } }
    return { area: Math.round(A * 10) / 10, dele: 1 };
  }
  let area = 0;
  const L = (a, b) => lines && lines.push([...a, ...b]);
  let curPart = 0;
  const face = (pts, g = "roof") => { const ids = pts.map((p) => addV(...p)); quad(ids[0], ids[1], ids[2], ids[3] ?? ids[2], g, g === "wall" && !!plan.parts[curPart]?.lav); if (g === "roof") mk("facet", { pts, del: curPart }); };
  const battens = (eA, eB, rA, rB) => { // lægter parallelt med tagfoden hver 35. cm op ad fladen
    if (!lines) return; const len = Math.hypot(rA[0] - eA[0], rA[1] - eA[1], rA[2] - eA[2]), n = Math.floor(len / 350);
    for (let k = 1; k < n; k++) { const t = k / n, a = eA.map((v, i) => v + (rA[i] - v) * t), b = eB.map((v, i) => v + (rB[i] - v) * t); L(a, b); }
  };
  for (const p of plan.parts) {
    curPart = p.i;
    const wb = p.tilbyg && m._stacked && m.floorHeight ? m.floorHeight : m.wallHeight || 2600, base = p.kind === "flat" ? wb + roofLift(m) : partBase(m, p);
    // ingen udhæng kun når (næsten) hele siden støder op til en anden del – ellers får den frie del af facaden sit udhæng
    const oh = (s) => (p.mur?.[s] ? 0 : p.joins[s] && p.joins[s].len >= 0.9 * (s[0] === "x" ? p.d : p.w) ? 0 : OH);
    const ex = { x0: p.x0 - oh("x0"), x1: p.x1 + oh("x1"), y0: p.y0 - oh("y0"), y1: p.y1 + oh("y1") };
    if (p.kind === "flat") {
      const base = partBase(m, p);   // en udestue i et hus med flere etager har sit tag i første sals højde
      face([[ex.x0, ex.y0, base], [ex.x1, ex.y0, base], [ex.x1, ex.y1, base], [ex.x0, ex.y1, base]]);
      for (const [sd, a, b] of [["y0", [ex.x0, ex.y0, base], [ex.x1, ex.y0, base]], ["y1", [ex.x0, ex.y1, base], [ex.x1, ex.y1, base]], ["x0", [ex.x0, ex.y0, base], [ex.x0, ex.y1, base]], ["x1", [ex.x1, ex.y0, base], [ex.x1, ex.y1, base]]]) if (p.mur?.[sd]) mk("inddaekning", { a, b }); else if (!p.joins[sd]) mk("kant", { a, b });
      area += ((ex.x1 - ex.x0) * (ex.y1 - ex.y0)) / 1e6; continue;
    }
    if (p.kind === "mono") {
      const z = (x, y) => monoZ(p, x, y, base, tanP, OH), c = [[ex.x0, ex.y0], [ex.x1, ex.y0], [ex.x1, ex.y1], [ex.x0, ex.y1]].map(([x, y]) => [x, y, z(x, y)]);
      { const low0 = p.lowSide || (p.axis === "x" ? "y0" : "x0"), z0 = base, o = { x0: [-1, 0], x1: [1, 0], y0: [0, -1], y1: [0, 1] }[low0];
        const e = low0[0] === "x" ? [[ex[low0], ex.y0, z0], [ex[low0], ex.y1, z0]] : [[ex.x0, ex[low0], z0], [ex.x1, ex[low0], z0]]; mk("eave", { a: e[0], b: e[1], out: o }); }
      { const low1 = p.lowSide || (p.axis === "x" ? "y0" : "x0"), E4 = low1[0] === "y" ? [[c[0], c[3]], [c[1], c[2]], low1 === "y0" ? [c[3], c[2]] : [c[0], c[1]]] : [[c[0], c[1]], [c[3], c[2]], low1 === "x0" ? [c[1], c[2]] : [c[0], c[3]]];
        mk("rake", { a: E4[0][0], b: E4[0][1] }); mk("rake", { a: E4[1][0], b: E4[1][1] }); mk(p.lowSide ? "inddaekning" : "kant", { a: E4[2][0], b: E4[2][1] }); }
      face(c); area += ((ex.x1 - ex.x0) * (ex.y1 - ex.y0)) / 1e6 / Math.cos(Math.atan(p.lowSide ? MONO_TAN : tanP));
      // trekantede sidevægge under den skrå flade (på vægmidten)
      const low = p.lowSide || (p.axis === "x" ? "y0" : "x0");
      const ya = p.y0 - t2, yb = p.y1 + t2, xa = p.x0 - t2, xb = p.x1 + t2;
      if (low[0] === "y") for (const [x, s2] of [[xa, "x0"], [xb, "x1"]]) { if (!p.joins[s2] && !p.mur?.[s2]) face([[x, ya, wb], [x, yb, wb], [x, yb, z(x, yb)], [x, ya, z(x, ya)]], "wall"); }
      else for (const [y, s2] of [[ya, "y0"], [yb, "y1"]]) { if (!p.joins[s2] && !p.mur?.[s2]) face([[xa, y, wb], [xb, y, wb], [xb, y, z(xb, y)], [xa, y, z(xa, y)]], "wall"); }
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
      } else if (p.mur?.[side]) { E[k] = { ru: wall, eu: wall, mur: true };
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
      if (e.hip) { const vA = xy(e.eu, v0, zAt(v0)), vB = xy(e.eu, v1, zAt(v1)), r = k === "0" ? rA : rB; face(dir < 0 ? [vB, vA, r] : [vA, vB, r]); mk("eave", { a: vA, b: vB, out: X ? [dir, 0] : [0, dir] }); mk("hip", { a: vA, b: r }); mk("hip", { a: vB, b: r }); area += (Math.abs(v1 - v0) * Math.hypot(Math.abs(e.ru - e.eu), ridge - zAt(v0))) / 2 / 1e6; if (lines) { L(vA, r); L(vB, r); } }
      else if (e.mur) { const r = k === "0" ? rA : rB; for (const v of [v0, v1]) { const a = xy(e.eu, v, zAt(v)); mk("inddaekning", { a, b: r }); if (lines) L(a, r); } }
      else if (e.gable) { // gavltrekant i facadens plan, lukket ned til murkronen
        const uw = e.wall + dir * t2, vw0 = (X ? p.y0 : p.x0) - t2, vw1 = (X ? p.y1 : p.x1) + t2, zw = zAt(vw0);
        if (p.lav) mk("gavl", { pts: [xy(uw, vw0, wb), xy(uw, vw1, wb), xy(uw, vw1, zw), xy(uw, c, ridge), xy(uw, vw0, zw)] });
        face([xy(uw, vw0, wb), xy(uw, vw1, wb), xy(uw, vw1, zw), xy(uw, vw0, zw)], "wall");
        face([xy(uw, vw0, zw), xy(uw, vw1, zw), xy(uw, c, ridge)], "wall");
        { const r = k === "0" ? rA : rB; mk("rake", { a: xy(e.eu, v0, zAt(v0)), b: r }); mk("rake", { a: xy(e.eu, v1, zAt(v1)), b: r }); }
      } else { const va = xy(e.eu, v0, zAt(v0)), vb = xy(e.eu, v1, zAt(v1)), r = xy(e.ru, c, ridge); mk("valley", { a: va, b: r }); mk("valley", { a: vb, b: r }); mk("cut", { pts: [va, vb, r], del: p.joins[k === "0" ? (X ? "x0" : "y0") : (X ? "x1" : "y1")].to }); if (lines) { L(va, r); L(vb, r); } } // skotrender
    }
  }
  return { area: Math.round(area * 10) / 10, dele: plan.parts.length };
}

/** Gulvpladen i husets rigtige form (ét rektangel pr. del) – ikke et rektangel over hele huset. */
export function slabRects(m) { const pl = roofPlan(m); if (pl?.fri) return strimler(pl.poly); if (!pl) { const D = roofModels(m); if (D.length === 1 && D[0] === m) return null; const R = D.map(slabRects); return R.every(Boolean) ? R.flat() : null; } return pl ? pl.parts.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })) : null; }

/**
 * Tagets overside over hele huset – også vinkelhuse og huse med ny tilbygning. → { dele, z(x, y) → mm over gulv | null, xs, ys } eller null.
 * xs/ys er de linjer, hvor taget knækker (rygninger og kanter), så den, der leder efter det højeste punkt, rammer kippen præcist.
 */
export function tagTop(m) {
  const M = roofModels(m).map((x) => ({ x, p: roofPlan(x), tv: roofThickness(x).v })).filter((q) => q.p); if (!M.length) return null;
  const D = M.flatMap((q) => q.p.parts), linjer = (a, b) => [...new Set(D.flatMap((p) => [p[a], p[b], (p[a] + p[b]) / 2]))];
  const valm = (k) => M.flatMap((q) => { const oh = roofOH(q.x); return q.p.parts.filter((p) => p.kind === "hip" && p.axis === k).flatMap((p) => { const i = valmInd(p, oh) - oh; return k === "x" ? [p.x0 + i, p.x1 - i] : [p.y0 + i, p.y1 - i]; }); });   // rygningens ender på valmtage
  const fp = (i) => M.flatMap((q) => (q.p.fri ? q.p.fri.flader.flatMap((f) => f.pts.map((p) => p[i])) : []));   // rygningens ender, når væggene er skrå
  return { dele: M.some((q) => q.p.fri) ? Math.max(2, D.length) : D.length, xs: [...new Set([...linjer("x0", "x1"), ...valm("x"), ...fp(0)])], ys: [...new Set([...linjer("y0", "y1"), ...valm("y"), ...fp(1)])], z: (x, y) => { let best = null; for (const q of M) { const z = roofHeightAt(q.x, q.p, x, y); if (z != null && (best == null || z + q.tv > best)) best = z + q.tv; } return best; } };
}
/** Tagets højde i et punkt (mm) – højeste tagflade over punktet, eller null hvis intet tag dækker. Bruges af snit. */
export function roofHeightAt(m, plan, x, y, kun = null) {
  const tanP = Math.tan(((m.roof?.pitch ?? 30) * Math.PI) / 180), OH = roofOH(m);
  if (plan.fri) return kun && !kun(plan.parts[0]) ? null : plan.fri.z(x, y);
  let best = null;
  for (const p of plan.parts) {
    if (kun && !kun(p)) continue;
    // delens tag rækker udhænget ud, og for en fløj også ind over naboen (indtil skotrenden)
    const ext = { x0: p.x0 - OH, x1: p.x1 + OH, y0: p.y0 - OH, y1: p.y1 + OH }, half = (p.axis === "x" ? p.d : p.w) / 2;
    for (const [sd, j] of Object.entries(p.joins)) if (j.to < p.i) { if (sd === "x0") ext.x0 = p.x0 - half; if (sd === "x1") ext.x1 = p.x1 + half; if (sd === "y0") ext.y0 = p.y0 - half; if (sd === "y1") ext.y1 = p.y1 + half; }
    for (const sd of Object.keys(p.mur || {})) ext[sd] = p[sd];
    if (x < ext.x0 || x > ext.x1 || y < ext.y0 || y > ext.y1) continue;
    const pb = partBase(m, p), z = p.kind === "flat" ? pb : Math.min(surfaceZ(p, x, y, pb, tanP, OH), valmZ(p, x, y, pb, tanP, OH));
    if (z >= pb - 1 && (best == null || z > best)) best = z;
  }
  return best;
}

// ---------------- Tagrapport (som de professionelle tagmålinger: flader, hældning, længder pr. kanttype, spild og materialer) ----------------
const len3 = (e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]) / 1000;
/** De smalle tagflader over en buet væg er én rund flade i rapporten: ét nummer og ét areal. dele: de enkelte stykker. */
function samlRunde(F) {
  const ud = [], naer = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 9, nabo = (f, g) => f.pts.filter((p) => g.pts.some((q) => naer(p, q))).length > 1;
  const smal = (f) => f.areal < 5 && F.some((g) => g !== f && g.areal < 5 && glatte(f, g) && nabo(f, g)), glatte = (f, g) => { const n = (z) => { let x = 0, y = 0, w = 0; z.pts.forEach((a, k) => { const b = z.pts[(k + 1) % z.pts.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); w += (a[0] - b[0]) * (a[1] + b[1]); }); const l = Math.hypot(x, y, w) || 1; return [x / l, y / l, w / l]; }, a = n(f), b = n(g); return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.988; };
  const S = F.filter(smal), set = new Set(); for (const f of F) { if (set.has(f)) continue; if (!S.includes(f)) { ud.push(f); continue; } const G = [f]; set.add(f); for (const g of G) for (const h of S) if (!set.has(h) && glatte(g, h) && nabo(g, h)) { set.add(h); G.push(h); } const m = G[Math.floor(G.length / 2)]; ud.push(G.length < 3 ? f : { ...m, areal: Math.round(G.reduce((s, q) => s + q.areal, 0) * 10) / 10, rund: true, dele: G.map((q) => q.pts) }); if (G.length === 2) ud.push(G[1]); }
  return ud;
}
const KOMPAS = ["N", "NØ", "Ø", "SØ", "S", "SV", "V", "NV"];
/**
 * Tagrapport for en model. north = nord i modellens plan (enhedsvektor).
 * Returnerer { areal, grundareal, flader:[{nr, areal, haeldning, retning}], kanter:{type:{navn, m, antal}}, linjer, spild_pct, spildtabel, materialer }.
 */
export function roofReport(m, { north = [0, 1], stenPrM2 = 10 } = {}) {
  const plan = roofPlan(m); if (!plan) return null;
  const marks = {}; buildRoof(m, plan, (x, y, z) => [x, y, z], () => {}, null, marks);
  const raa = (marks.facet || []).map((f) => {
    const p = f.pts.filter((q, k) => f.pts.findIndex((z) => z[0] === q[0] && z[1] === q[1] && z[2] === q[2]) === k); let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < p.length; k++) { const a = p[k], b = p[(k + 1) % p.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const A = Math.hypot(nx, ny, nz) / 2 / 1e6, sg = nz < 0 ? -1 : 1, hx = nx * sg, hy = ny * sg, haeld = (Math.atan2(Math.hypot(hx, hy), Math.abs(nz)) * 180) / Math.PI;
    let retning = "–"; if (haeld > 1.5) { const E = [north[1], -north[0]], az = ((Math.atan2(hx * E[0] + hy * E[1], hx * north[0] + hy * north[1]) * 180) / Math.PI + 360) % 360; retning = KOMPAS[Math.round(az / 45) % 8]; }
    return { del: f.del, areal: Math.round(A * 10) / 10, haeldning: Math.round(haeld), retning, pts: p };
  }).filter((f) => f.areal > 0.05);
  const flader = (plan.fri ? samlRunde(raa) : raa).map((f, i) => ({ nr: i + 1, ...f }));
  // Hvor en fløj skærer ind i hovedtaget, dækker fløjens tag en trekant af hovedtagets flade og et stykke af dets tagfod – trækkes fra
  let eaveCut = 0;
  for (const c of marks.cut || []) {
    const [a, b, r0] = c.pts, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [r0[0] - a[0], r0[1] - a[1], r0[2] - a[2]];
    const A = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2 / 1e6, mid = [(a[0] + b[0] + r0[0]) / 3, (a[1] + b[1] + r0[1]) / 3];
    const inside = (f) => { let cnt = false; const p = f.pts; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > mid[1]) !== (p[j][1] > mid[1]) && mid[0] < ((p[j][0] - p[i][0]) * (mid[1] - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) cnt = !cnt; return cnt; };
    const f = flader.find((x) => x.del === c.del && inside(x)); if (f) { f.areal = Math.round(Math.max(0, f.areal - A) * 10) / 10; eaveCut += Math.hypot(u[0], u[1]) / 1000; }
  }
  const NAVN = { ridge: "Rygning", hip: "Grat", valley: "Skotrende", eave: "Tagfod", rake: "Vindskede/gavlkant", kant: "Tagkant", inddaekning: "Inddækning mod mur" };
  const kanter = {}, linjer = [];
  for (const [t, navn] of Object.entries(NAVN)) for (const e of marks[t] || []) { const L = len3(e); if (L < 0.05) continue; (kanter[t] ||= { navn, m: 0, antal: 0 }); kanter[t].m += L; kanter[t].antal++; linjer.push({ type: t, a: e.a, b: e.b, m: Math.round(L * 100) / 100 }); }
  if (kanter.eave && eaveCut) kanter.eave.m = Math.max(0, kanter.eave.m - eaveCut);
  for (const k of Object.values(kanter)) k.m = Math.round(k.m * 10) / 10;
  const areal = Math.round(flader.reduce((q, f) => q + f.areal, 0) * 10) / 10, K = (t) => kanter[t]?.m || 0;
  const flat = flader.every((f) => f.haeldning < 6);
  const spild_pct = flat ? 5 : Math.min(22, 8 + (kanter.valley?.antal || 0) + (kanter.hip?.antal || 0) + (flader.length > 4 ? 2 : 0));
  const spildtabel = [0, 5, 10, 12, 15, 20].map((p) => ({ pct: p, areal: Math.round(areal * (1 + p / 100) * 10) / 10 }));
  const medSpild = areal * (1 + spild_pct / 100), nedloeb = Math.max(2, (marks.eave || []).filter((e) => len3(e) > 2.5).length);
  const materialer = flat ? [
    { post: "Tagpap/tagdug, 2 lag", maengde: Math.round(medSpild), enhed: "m²" }, { post: "Kantprofil/sternkapsel", maengde: Math.ceil(K("kant")), enhed: "m" }, { post: "Tagbrønde/nedløb", maengde: nedloeb, enhed: "stk" }]
    : [{ post: `Tagsten inkl. ${Math.round(spild_pct)} % spild (${stenPrM2} stk/m²)`, maengde: Math.ceil(medSpild * stenPrM2), enhed: "stk" }, { post: "Undertag", maengde: Math.ceil(areal * 1.1), enhed: "m²" },
      { post: "Lægter 38×73 (c/c ca. 33 cm)", maengde: Math.ceil((areal / 0.33) * 1.05), enhed: "m" }, { post: "Afstandslister 25×50", maengde: Math.ceil((areal / 0.9) * 1.05), enhed: "m" },
      { post: "Rygningssten (rygning + grater)", maengde: Math.ceil((K("ridge") + K("hip")) * 3), enhed: "stk" }, ...(K("valley") ? [{ post: "Skotrende (zink/alu)", maengde: Math.ceil(K("valley") * 1.1), enhed: "m" }] : []),
      { post: "Tagrende", maengde: Math.ceil(K("eave")), enhed: "m" }, { post: "Nedløbsrør", maengde: nedloeb, enhed: "stk" }, { post: "Rendejern (c/c 60 cm)", maengde: Math.ceil(K("eave") / 0.6), enhed: "stk" },
      { post: "Vindskeder/sternbrædder", maengde: Math.ceil(K("rake") + K("eave")), enhed: "m" }, { post: "Tagfodsblik", maengde: Math.ceil(K("eave")), enhed: "m" },
      ...(K("inddaekning") ? [{ post: "Inddækning mod mur", maengde: Math.ceil(K("inddaekning")), enhed: "m" }] : [])];
  const grundareal = plan.fri ? Math.round(plan.areal * 10) / 10 : Math.round(plan.parts.reduce((q, r) => q + ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6, 0) * 10) / 10;
  const hov = [...flader].sort((a, b) => b.areal - a.areal)[0];
  return { areal, grundareal, dele: plan.parts.length, hovedhaeldning: hov?.haeldning ?? 0, flader, kanter, linjer, spild_pct: Math.round(spild_pct), spildtabel, materialer, north };
}

const FARVE = { ridge: "#d62828", hip: "#f77f00", valley: "#1d6fd6", eave: "#2a9d4b", rake: "#7b2cbf", kant: "#555", inddaekning: "#b08900" };
/** Tagplan set oppefra: nummererede flader med areal og hældning, kanter farvet efter type med længde, signaturforklaring og nordpil. */
export function roofReportSVG(r, { title = "Tagplan" } = {}) {
  if (!r) return "";
  const P = r.flader.flatMap((f) => f.pts), x0 = Math.min(...P.map((p) => p[0])), x1 = Math.max(...P.map((p) => p[0])), y0 = Math.min(...P.map((p) => p[1])), y1 = Math.max(...P.map((p) => p[1]));
  const pad = 2600, W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad + 1800, X = (x) => x - x0 + pad, Y = (y) => y1 - y + pad + 900, fs = Math.max(300, Math.round(W / 38));
  const SH = ["#f3ead8", "#e8dcc2", "#f7f0e2", "#e2d6bb", "#efe6d2", "#e9e1cf"], dk = (v) => String(v).replace(".", ",");
  const lille = (f) => f.areal < 3 && !f.dele, smaa = r.flader.filter(lille), smaaTekst = smaa.length > 1 ? `<text x="${pad * 0.4}" y="${fs * 3.5}" font-size="${fs * 0.72}" fill="#555">Små flader: ${smaa.map((f) => `${f.nr}: ${dk(f.areal)} m²`).join(" · ")}</text>` : "";
  const fac = r.flader.map((f, i) => { const cx = f.pts.reduce((q, p) => q + p[0], 0) / f.pts.length, cy = f.pts.reduce((q, p) => q + p[1], 0) / f.pts.length;
    return `${(f.dele || [f.pts]).map((D) => `<polygon points="${D.map((p) => `${X(p[0]).toFixed(0)},${Y(p[1]).toFixed(0)}`).join(" ")}" fill="${SH[i % SH.length]}" stroke="${f.dele ? SH[i % SH.length] : "#bbb"}" stroke-width="12"/>`).join("")}${lille(f) ? `<text x="${X(cx).toFixed(0)}" y="${(Y(cy) + fs * 0.2).toFixed(0)}" font-size="${fs * 0.5}" font-weight="700" text-anchor="middle" fill="#333">${f.nr}</text>` : `<circle cx="${X(cx).toFixed(0)}" cy="${Y(cy).toFixed(0)}" r="${fs * 0.95}" fill="#fff" stroke="#333" stroke-width="14"/><text x="${X(cx).toFixed(0)}" y="${(Y(cy) + fs * 0.35).toFixed(0)}" font-size="${fs}" font-weight="700" text-anchor="middle">${f.nr}</text><text x="${X(cx).toFixed(0)}" y="${(Y(cy) + fs * 2.2).toFixed(0)}" font-size="${fs * 0.78}" text-anchor="middle" fill="#333">${dk(f.areal)} m² · ${f.haeldning}°</text>`}`; }).join("");
  const lin = r.linjer.map((l) => { const ax = X(l.a[0]), ay = Y(l.a[1]), bx = X(l.b[0]), by = Y(l.b[1]), mx = (ax + bx) / 2, my = (ay + by) / 2;
    return `<line x1="${ax.toFixed(0)}" y1="${ay.toFixed(0)}" x2="${bx.toFixed(0)}" y2="${by.toFixed(0)}" stroke="${FARVE[l.type]}" stroke-width="${l.type === "valley" ? 46 : 60}" stroke-linecap="round"${l.type === "valley" ? ' stroke-dasharray="160 110"' : ""}/>${l.m >= (smaa.length > 1 ? 1.8 : 1) ? `<text x="${mx.toFixed(0)}" y="${(my - fs * 0.3).toFixed(0)}" font-size="${fs * 0.72}" text-anchor="middle" fill="${FARVE[l.type]}" stroke="#fff" stroke-width="${fs * 0.22}" paint-order="stroke" font-weight="600">${dk(l.m.toFixed(1))}</text>` : ""}`; }).join("");
  const ks = Object.entries(r.kanter), leg = ks.map(([t, k], i) => `<g transform="translate(${(pad * 0.4 + (i * (W - pad * 0.8)) / Math.max(1, ks.length)).toFixed(0)},${H - 800})"><line x1="0" y1="0" x2="500" y2="0" stroke="${FARVE[t]}" stroke-width="60"/><text x="0" y="${fs * 1.3}" font-size="${fs * 0.66}">${k.navn} ${dk(k.m)} m</text></g>`).join("");
  const [nx, ny] = r.north, ang = (Math.atan2(nx, ny) * 180) / Math.PI;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="cad-roofplan" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${title}"><rect width="${W}" height="${H}" fill="#fff"/>
    <text x="${pad * 0.4}" y="${fs * 2}" font-size="${fs * 1.2}" font-weight="700">${title} – ${dk(r.areal)} m² tagflade</text>${smaaTekst}${fac}${lin}${leg}
    <g transform="translate(${W - pad * 0.6},${pad * 0.8}) rotate(${ang.toFixed(1)})"><path d="M0 -700 L260 300 L0 120 L-260 300 Z" fill="#c0392b"/><text x="0" y="-800" font-size="${fs}" font-weight="700" text-anchor="middle" fill="#c0392b">N</text></g></svg>`;
}

/**
 * Modellerne, taget bygges af: normalt huset selv. Med en ny tilbygning ("annex") er det huset uden tilbygning og tilbygningen for sig
 * (lukket mod huset med en hjælpevæg), så hver del får sit eget tag i stedet for ét tag over det hele.
 */
export function roofModels(m) {
  if (!m?.walls?.length || roofPlan(m)) return [m];
  if (!m.annex) { const B = bygninger(m); return B?.length && B.some((b) => roofPlan(b)) ? B : [m]; }   // flere bygninger eller et omrids med huller: ét tag pr. bygning, aldrig hen over det tomme
  const main = { ...m, annex: undefined, walls: m.walls.filter((w) => w.phase !== "ny") }, ny = m.walls.filter((w) => w.phase === "ny" && w.type !== "int"), a = m.annex, v = a.side === "E" || a.side === "W", k = { S: a.y1, N: a.y0, W: a.x1, E: a.x0 }[a.side];
  const luk = v ? { x1: k, y1: a.y0, x2: k, y2: a.y1 } : { x1: a.x0, y1: k, x2: a.x1, y2: k };
  return [main, { ...m, annex: undefined, roofParts: undefined, roof: a.roof || { type: "flat" }, walls: [...ny, { ...luk, type: "ext", thickness: ny[0]?.thickness || 300, openings: [] }] }];
}

/**
 * Tagets overside på huse med skrå og buede vægge: alle flader mødes helt tæt i rygning, grat, skotrende og runde flader.
 * op(p, n): punktet p på undersiden løftet til oversiden. delt(a, b): kanten ligger mellem to tagflader og har ingen sternkant.
 */
export function tagLoeft(me, tR) {
  const key = (p) => p.map((v) => Math.round(v / 5)).join(), F = (me.groups.roof || []).map((i) => me.faces[i].v.map((k) => me.vertices[k])), ved = new Map(), kant = new Map(), lav = Math.min(...F.flat().map((p) => p[2])) + 5;
  for (const f of F) { const p = f.filter((a, i) => f.findIndex((b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) === i); if (p.length < 3) continue; const u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]); let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n); if (l < 1) continue; n = n.map((v) => (v / l) * (n[2] < 0 ? -1 : 1)); p.forEach((a, i) => { const k = key(a), e = [k, key(p[(i + 1) % p.length])].sort().join("|"); if (!ved.has(k)) ved.set(k, []); if (!ved.get(k).some((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2] > 0.99999)) ved.get(k).push(n); kant.set(e, (kant.get(e) || 0) + 1); }); }
  return {
    op(p, n) { if (p[2] > lav) return [p[0], p[1], p[2] + tR / Math.max(0.2, n[2])]; const N = (ved.get(key(p)) || [n]).filter((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2] > 0.988), s = [0, 1, 2].map((i) => N.reduce((a, q) => a + q[i], 0)), d = (s[0] * n[0] + s[1] * n[1] + s[2] * n[2]) || 1; return p.map((v, i) => v + ((N.length ? s[i] : n[i]) / (N.length ? d : 1)) * tR); },
    delt: (a, b) => (kant.get([key(a), key(b)].sort().join("|")) || 0) > 1,
  };
}
